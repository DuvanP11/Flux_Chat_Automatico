import fs from "node:fs";
import path from "node:path";

// SQLite que trae Node (sin dependencias nativas). Se pide en tiempo de ejecución para que el empaquetador no lo toque.
const { DatabaseSync } = process.getBuiltinModule("node:sqlite");

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS conversations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL DEFAULT 'real',          -- real (WhatsApp) | test (chat de prueba) | lab (laboratorio)
  name TEXT NOT NULL,
  company TEXT,
  phone TEXT,
  mode TEXT NOT NULL DEFAULT 'flux',          -- flux (responde Flux) | human (atiende una persona)
  status TEXT NOT NULL DEFAULT 'nuevo',       -- nuevo | conversando | interesado | no_interesado
  stage TEXT NOT NULL DEFAULT 'saludo',
  interest INTEGER,
  answers TEXT NOT NULL DEFAULT '[]',
  step INTEGER NOT NULL DEFAULT 0,            -- cuántas preguntas filtro del guion ya hizo Flux
  unread INTEGER NOT NULL DEFAULT 0,
  last_text TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS conv_kind_idx ON conversations(kind, updated_at);
CREATE UNIQUE INDEX IF NOT EXISTS conv_phone_uq ON conversations(phone) WHERE kind = 'real';
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conv_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  role TEXT NOT NULL,                          -- client | flux | human
  text TEXT NOT NULL,
  source TEXT,                                 -- ia | faq | guion | sistema | manual
  status TEXT NOT NULL DEFAULT 'pending',      -- solo laboratorio: pending | ok | corrected
  original TEXT,
  wa_id TEXT UNIQUE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%d %H:%M:%f','now'))
);
CREATE INDEX IF NOT EXISTS msg_conv_idx ON messages(conv_id, id);
CREATE TABLE IF NOT EXISTS lessons (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  text TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`;

export const DEFAULT_TRAINING = {
  nombre: "Fluxa",
  empresa: "Fluxa es una empresa de automatización e inteligencia artificial para negocios. Primero entendemos el proceso actual, el volumen, las fricciones y el costo, y después proponemos tecnología. Entregamos por etapas: alcance, piloto, criterios de aceptación y fecha objetivo.",
  productos: "Automatización de procesos: eliminamos tareas manuales y repetitivas.\nAgentes de IA: asistentes entrenados con el conocimiento y las reglas de la empresa.\nWhatsApp y CRM: atención y seguimiento de clientes integrados con WhatsApp Business y el CRM.\nIntegraciones API: conectamos sistemas para que la información fluya sin copiar y pegar.\nAnalítica y tableros: indicadores claros para decidir con datos.\nDesarrollo a medida: software construido para la operación del negocio.",
  cliente: "",
  tono: "Cercano y profesional. Mensajes cortos. Trata de «usted». Pocos emojis.",
  evitar: "No dar precios cerrados ni prometer tiempos de entrega: eso lo define un asesor después del diagnóstico.",
  preguntas: [
    "¿Qué proceso de su negocio le gustaría mejorar o automatizar?",
    "¿Cómo lo hacen hoy y cuánto tiempo les toma?",
    "¿Para cuándo le gustaría tenerlo funcionando?",
  ],
  faqs: [
    { q: "¿Cuánto cuesta? | precio | valor | tarifa | cotización", a: "El valor depende del proceso y del alcance. Un asesor le da la cotización después de entender su caso." },
    { q: "¿Qué hacen? | servicios | a qué se dedican", a: "En Fluxa automatizamos procesos, creamos agentes de IA, integramos WhatsApp con el CRM, conectamos sistemas por API, hacemos tableros de indicadores y desarrollo a medida." },
  ],
};

function seed(db) {
  const has = db.prepare("SELECT 1 FROM settings WHERE key = 'training'").get();
  if (!has) db.prepare("INSERT INTO settings (key, value) VALUES ('training', ?)").run(JSON.stringify(DEFAULT_TRAINING));
}

export function getDb() {
  // En desarrollo el módulo se recarga: se reutiliza la misma conexión.
  if (globalThis.__fluxDb) return globalThis.__fluxDb;
  const dir = path.join(process.cwd(), "data");
  fs.mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(path.join(dir, "flux.db"));
  db.exec(SCHEMA);
  seed(db);
  globalThis.__fluxDb = db;
  return db;
}

export const all = (sql, ...p) => getDb().prepare(sql).all(...p);
export const one = (sql, ...p) => getDb().prepare(sql).get(...p);
export const run = (sql, ...p) => getDb().prepare(sql).run(...p);

export function getSetting(key, fallback) {
  const r = one("SELECT value FROM settings WHERE key = ?", key);
  if (!r) return fallback;
  try { return JSON.parse(r.value); } catch { return fallback; }
}
export function setSetting(key, value) {
  run("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", key, JSON.stringify(value));
}
