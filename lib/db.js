import { companyId, DEFAULT_COMPANY } from "./tenant.js";
// Base de datos de Flux.
//  - En la nube (Vercel u otro): Turso, si existe TURSO_DATABASE_URL. Los datos no se pierden al reiniciar.
//  - En tu computador: un archivo SQLite en data/flux.db, con el SQLite que trae Node.
// Ambas hablan el mismo SQL; el resto del código solo usa all / one / run (asíncronas).

const SCHEMA = `
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS conversations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL DEFAULT 'real',
  name TEXT NOT NULL,
  company TEXT,
  phone TEXT,
  mode TEXT NOT NULL DEFAULT 'flux',
  status TEXT NOT NULL DEFAULT 'nuevo',
  stage TEXT NOT NULL DEFAULT 'saludo',
  interest INTEGER,
  answers TEXT NOT NULL DEFAULT '[]',
  step INTEGER NOT NULL DEFAULT 0,
  unread INTEGER NOT NULL DEFAULT 0,
  last_text TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS conv_kind_idx ON conversations(kind, updated_at);
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conv_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  role TEXT NOT NULL,
  text TEXT NOT NULL,
  source TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  original TEXT,
  wa_id TEXT UNIQUE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%d %H:%M:%f','now'))
);
CREATE INDEX IF NOT EXISTS msg_conv_idx ON messages(conv_id, id);
CREATE TABLE IF NOT EXISTS media (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conv_id INTEGER NOT NULL,
  mime TEXT NOT NULL,
  name TEXT,
  size INTEGER NOT NULL,
  data BLOB NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS media_conv_idx ON media(conv_id);
CREATE TABLE IF NOT EXISTS lessons (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  text TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
-- FluxLink: áreas de la operación (Ventas, Cobros…), las personas que se conectan con el QR del área y lo que comparten.
CREATE TABLE IF NOT EXISTS teams (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS agents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'agente',
  team_id INTEGER,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS team_links (
  token TEXT PRIMARY KEY,
  team_id INTEGER NOT NULL,
  role TEXT NOT NULL DEFAULT 'agente',
  expires_at INTEGER NOT NULL,
  uses INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS shares (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id INTEGER NOT NULL,
  to_agent INTEGER,
  to_team INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
-- Preferencias de cada persona sobre cada chat (como en WhatsApp: fijar, archivar, silenciar… son de quien lo hace).
-- viewer = id del agente; 0 = administrador.
CREATE TABLE IF NOT EXISTS chat_prefs (
  viewer INTEGER NOT NULL,
  conv_id INTEGER NOT NULL,
  pinned_at TEXT,
  archived INTEGER NOT NULL DEFAULT 0,
  muted_until TEXT,
  favorite INTEGER NOT NULL DEFAULT 0,
  list TEXT,
  hidden_mid INTEGER,
  cleared_mid INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (viewer, conv_id)
);
-- Multiempresa: cada empresa con su entrenamiento, chats, equipos, memoria y consumo. La 1 es la empresa original.
CREATE TABLE IF NOT EXISTS companies (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  wa_phone_id TEXT UNIQUE,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
-- Cerebro Flux: conocimiento aprobado (documentos, políticas, precios…), su índice semántico opcional y lo que se aprende.
CREATE TABLE IF NOT EXISTS knowledge (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company_id INTEGER NOT NULL DEFAULT 1,
  kind TEXT NOT NULL DEFAULT 'info',
  title TEXT NOT NULL,
  text TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS knowledge_company_idx ON knowledge(company_id, active);
CREATE TABLE IF NOT EXISTS kb_vectors (
  company_id INTEGER NOT NULL,
  hash TEXT NOT NULL,
  model TEXT NOT NULL,
  vec TEXT NOT NULL,
  PRIMARY KEY (company_id, hash, model)
);
-- Memoria de largo plazo de cada cliente (por empresa y teléfono).
CREATE TABLE IF NOT EXISTS contacts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company_id INTEGER NOT NULL,
  phone TEXT NOT NULL,
  name TEXT,
  facts TEXT NOT NULL DEFAULT '{}',
  summary TEXT,
  chats INTEGER NOT NULL DEFAULT 0,
  last_seen TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (company_id, phone)
);
-- Laboratorio: preguntas sin respuesta, respuestas de la IA y traspasos que esperan revisión humana.
CREATE TABLE IF NOT EXISTS improvements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company_id INTEGER NOT NULL,
  conv_id INTEGER,
  kind TEXT NOT NULL,
  question TEXT NOT NULL,
  qnorm TEXT NOT NULL,
  suggestion TEXT,
  hits INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'pendiente',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS improvements_idx ON improvements(company_id, status, kind);
-- Herramientas: cada ejecución (o propuesta pendiente de aprobación) queda registrada.
CREATE TABLE IF NOT EXISTS tool_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company_id INTEGER NOT NULL,
  conv_id INTEGER,
  tool TEXT NOT NULL,
  args TEXT NOT NULL DEFAULT '{}',
  idem TEXT,
  status TEXT NOT NULL,
  result TEXT,
  actor TEXT NOT NULL DEFAULT 'flux',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS tool_runs_idx ON tool_runs(company_id, conv_id, tool);
CREATE TABLE IF NOT EXISTS opportunities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company_id INTEGER NOT NULL,
  conv_id INTEGER NOT NULL,
  need TEXT,
  summary TEXT,
  interest INTEGER,
  status TEXT NOT NULL DEFAULT 'abierta',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
-- Plantillas de Flux: cómo reacciona y responde objeciones sin IA. Aprende nuevas y prefiere las que más cierran.
CREATE TABLE IF NOT EXISTS templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company_id INTEGER NOT NULL,
  key TEXT NOT NULL,
  text TEXT NOT NULL,
  qnorm TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'ia',
  uses INTEGER NOT NULL DEFAULT 0,
  wins INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (company_id, key, qnorm)
);
-- Por qué Flux respondió lo que respondió (intención, datos, fuentes y decisión), para auditar.
CREATE TABLE IF NOT EXISTS decisions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company_id INTEGER NOT NULL,
  conv_id INTEGER NOT NULL,
  msg_id INTEGER,
  engine TEXT NOT NULL,
  data TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS decisions_idx ON decisions(conv_id, id);
`;

export const DEFAULT_TRAINING = {
  nombre: "Fluxa",
  // Página web: Flux la comparte al despedirse y antes de pasar el chat a una persona.
  sitio: "https://fluxa-ia.com",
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
  // Sondeo: lo que un buen asesor también averigua antes de proponer.
  sondeo: [
    "¿Cuántos mensajes, pedidos o casos maneja al día, más o menos?",
    "¿Qué herramientas usan hoy: WhatsApp, Excel, un CRM u otro sistema?",
    "¿Qué es lo que más le afecta de hacerlo así: el tiempo, los errores, clientes que se pierden?",
    "¿Esta decisión la toma usted o la revisa con alguien más?",
  ],
  // Cierre: lo que Flux propone (en infinitivo) y los datos que pide cuando el cliente acepta.
  cierre: "agendar su diagnóstico",
  cierre_datos: ["¿A nombre de quién lo registro?", "¿Qué día y a qué hora le queda mejor?"],
  faqs: [
    { q: "¿Cuánto cuesta? | precio | valor | tarifa | cotización", a: "El valor depende del proceso y del alcance. Un asesor le da la cotización después de entender su caso." },
    { q: "¿Qué hacen? | servicios | a qué se dedican", a: "En Fluxa automatizamos procesos, creamos agentes de IA, integramos WhatsApp con el CRM, conectamos sistemas por API, hacemos tableros de indicadores y desarrollo a medida." },
  ],
};

export const usingCloudDb = () => !!process.env.TURSO_DATABASE_URL?.trim();

/** Turso (libSQL). */
async function openCloud() {
  const { createClient } = await import("@libsql/client");
  const client = createClient({ url: process.env.TURSO_DATABASE_URL.trim(), authToken: process.env.TURSO_AUTH_TOKEN?.trim() || undefined });
  await client.executeMultiple(SCHEMA);
  const plain = (rs) => rs.rows.map((r) => Object.fromEntries(rs.columns.map((c, i) => [c, r[i]])));
  return {
    all: async (sql, p) => plain(await client.execute({ sql, args: p })),
    run: async (sql, p) => { const rs = await client.execute({ sql, args: p }); return { changes: rs.rowsAffected, lastInsertRowid: rs.lastInsertRowid == null ? null : Number(rs.lastInsertRowid) }; },
  };
}

/** Archivo local data/flux.db (SQLite integrado en Node; se pide en tiempo de ejecución para que el empaquetador no lo toque). */
async function openLocal() {
  const fs = await import("node:fs"), path = await import("node:path");
  const { DatabaseSync } = process.getBuiltinModule("node:sqlite");
  const dir = path.join(process.cwd(), "data");
  fs.mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(path.join(dir, "flux.db"));
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
  db.exec(SCHEMA);
  return {
    all: async (sql, p) => db.prepare(sql).all(...p),
    run: async (sql, p) => { const r = db.prepare(sql).run(...p); return { changes: Number(r.changes), lastInsertRowid: Number(r.lastInsertRowid) }; },
  };
}

// Columnas que se agregaron después (bases ya creadas): tipo de mensaje, archivo adjunto y datos extra (JSON).
const MIGRATIONS = [
  "ALTER TABLE messages ADD COLUMN type TEXT NOT NULL DEFAULT 'text'",
  "ALTER TABLE messages ADD COLUMN media_id INTEGER",
  "ALTER TABLE messages ADD COLUMN meta TEXT",
  // FluxLink: área y persona que atiende el chat; restringido (no se comparte) y bloqueado.
  "ALTER TABLE conversations ADD COLUMN team_id INTEGER",
  "ALTER TABLE conversations ADD COLUMN agent_id INTEGER",
  "ALTER TABLE conversations ADD COLUMN restricted INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE conversations ADD COLUMN blocked INTEGER NOT NULL DEFAULT 0",
  // Multiempresa: todo lo existente queda en la empresa 1. El teléfono del cliente es único por empresa.
  "ALTER TABLE conversations ADD COLUMN company_id INTEGER NOT NULL DEFAULT 1",
  "ALTER TABLE lessons ADD COLUMN company_id INTEGER NOT NULL DEFAULT 1",
  "ALTER TABLE teams ADD COLUMN company_id INTEGER NOT NULL DEFAULT 1",
  "ALTER TABLE agents ADD COLUMN company_id INTEGER NOT NULL DEFAULT 1",
  "DROP INDEX IF EXISTS conv_phone_uq",
  "CREATE UNIQUE INDEX IF NOT EXISTS conv_company_phone_uq ON conversations(company_id, phone) WHERE kind = 'real'",
  "CREATE INDEX IF NOT EXISTS conv_company_idx ON conversations(company_id, kind, updated_at)",
  // Cerebro Flux: memoria de trabajo de la conversación y ficha de traspaso al asesor (JSON).
  "ALTER TABLE conversations ADD COLUMN memory TEXT NOT NULL DEFAULT '{}'",
  // Fila de espera para hablar con un asesor (milisegundos).
  "ALTER TABLE conversations ADD COLUMN wait_since INTEGER",
  "ALTER TABLE conversations ADD COLUMN wait_last INTEGER",
  "ALTER TABLE conversations ADD COLUMN wait_pings INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE conversations ADD COLUMN handoff TEXT",
  // Qué atiende cada área: con esto Flux decide a cuál transferir cada chat.
  "ALTER TABLE teams ADD COLUMN about TEXT",
  // Encuesta al cerrar el chat: csat | asesor (esperando respuesta) · si | no (lo que contestó el cliente).
  "ALTER TABLE conversations ADD COLUMN survey TEXT",
];
async function migrate(db) {
  for (const sql of MIGRATIONS) {
    try { await db.run(sql, []); } catch (e) { if (!/duplicate column/i.test(String(e?.message))) throw e; }
  }
}

function getDb() {
  // Una sola conexión por proceso (en desarrollo el módulo se recarga y se reutiliza).
  globalThis.__fluxDb ??= (async () => {
    const db = usingCloudDb() ? await openCloud() : await openLocal();
    await migrate(db);
    if (!(await db.all("SELECT 1 FROM companies WHERE id = 1", [])).length) await db.run("INSERT INTO companies (id, name) VALUES (1, ?)", [process.env.FLUX_COMPANY_NAME?.trim() || "Mi empresa"]);
    const has = await db.all("SELECT 1 FROM settings WHERE key = 'training'", []);
    if (!has.length) await db.run("INSERT INTO settings (key, value) VALUES ('training', ?) ON CONFLICT(key) DO NOTHING", [JSON.stringify(DEFAULT_TRAINING)]);
    return db;
  })().catch((e) => { globalThis.__fluxDb = null; throw e; });
  return globalThis.__fluxDb;
}

export const all = async (sql, ...p) => (await getDb()).all(sql, p);
export const one = async (sql, ...p) => (await all(sql, ...p))[0];
export const run = async (sql, ...p) => (await getDb()).run(sql, p);

const skey = (key) => (companyId() === DEFAULT_COMPANY ? key : `${key}@${companyId()}`);
export async function getSetting(key, fallback) {
  const r = await one("SELECT value FROM settings WHERE key = ?", skey(key));
  if (!r) return fallback;
  try { return JSON.parse(r.value); } catch { return fallback; }
}
export async function setSetting(key, value) {
  await run("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", skey(key), JSON.stringify(value));
}
