// Conocimiento aprobado de la empresa: preguntas frecuentes, productos, políticas, documentos y precios aprobados.
// Búsqueda propia (sinónimos, raíces y tolerancia a errores de ortografía) y, si hay un proveedor de embeddings,
// búsqueda por significado. Cada resultado trae su puntaje y su procedencia («faq:2», «conocimiento:7»…).
import { all, run } from "../db.js";
import { norm } from "../text.js";
import { companyId } from "../tenant.js";

const STOP = new Set("que de la el los las un una unos unas y o a en con por para es son se su sus lo le les me mi mis tu te ya al del como cual cuales hay hola buenas buenos dias tardes noches gracias favor quiero quisiera saber puede pueden podria ustedes usted tiene esto eso esta este estos estas ser hacer hace ofrecen necesito informacion info ayuda muy mas pero si no tienen hacen".split(" "));
// Grupos de sinónimos: cualquier palabra del grupo cuenta como el grupo entero.
const SYN = [
  "precio valor costo cuesta cuestan vale valen tarifa cobran cobro cotizacion cotizar plata inversion presupuesto",
  "envio envios domicilio domicilios despacho despachan entrega entregas entregan llegan llega mensajeria",
  "horario horarios hora horas atienden abren cierran abierto disponibles",
  "ubicacion direccion donde quedan sede sedes local oficina tienda",
  "pago pagos pagar pagan tarjeta efectivo transferencia nequi daviplata credito contado cuotas",
  "garantia garantias devolucion devoluciones cambio cambios reembolso",
  "automatizar automatizacion automatico automatizado automatizan",
  "whatsapp chat mensajes",
  "servicio servicios ofrecen hacen dedican producto productos portafolio",
  "demora demoran tarda tardan tiempo plazo cuanto tiempo",
  "factura facturacion facturar rut",
  "descuento descuentos promocion promociones oferta ofertas",
].map((g) => g.split(" "));
const stem = (w) => w.length > 4 ? w.replace(/(aciones|acion|amente|mente|ciones|cion|idades|idad|es|s)$/, "") : w;
const SYN_OF = new Map();
SYN.forEach((g, i) => g.forEach((w) => { SYN_OF.set(w, `#${i}`); SYN_OF.set(stem(w), `#${i}`); }));
export const terms = (s) => [...new Set(norm(s).split(" ").filter((w) => w.length >= 3 && !STOP.has(w)).map((w) => SYN_OF.get(w) ?? SYN_OF.get(stem(w)) ?? stem(w)))];

function lev(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]; let best = i;
    for (let j = 1; j <= b.length; j++) { cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); best = Math.min(best, cur[j]); }
    if (best > max) return max + 1; prev = cur;
  }
  return prev[b.length];
}
// Coincidencia de una palabra del cliente con una del conocimiento: exacta, por sinónimo o con 1-2 errores de tipeo.
const near = (q, d) => q === d ? 1 : q[0] === "#" || d[0] === "#" ? 0 : q.length >= 4 && d.length >= 4 && lev(q, d, q.length >= 8 ? 2 : 1) <= (q.length >= 8 ? 2 : 1) ? 0.8 : 0;

/** Fragmentos de conocimiento de la empresa actual: entrenamiento + tabla de conocimiento. */
export async function chunks(t) {
  const out = [];
  (t.faqs ?? []).forEach((f, i) => { if (f?.q?.trim() && f?.a?.trim()) out.push({ source: `faq:${i + 1}`, kind: "faq", title: f.q.split("|")[0].trim(), match: f.q.split("|"), text: f.a, answer: f.a }); });
  String(t.productos ?? "").split("\n").map((l) => l.trim()).filter(Boolean).forEach((l, i) => out.push({ source: `producto:${i + 1}`, kind: "producto", title: l.split(":")[0], match: [l], text: l }));
  if (t.empresa?.trim()) out.push({ source: "empresa", kind: "empresa", title: "Quiénes somos", match: [t.empresa], text: t.empresa });
  if (t.evitar?.trim()) out.push({ source: "politica:evitar", kind: "politica", title: "Qué evitar", match: [t.evitar], text: t.evitar });
  for (const k of await all("SELECT id, kind, title, text FROM knowledge WHERE company_id = ? AND active = 1 ORDER BY id", companyId()))
    out.push({ source: `conocimiento:${k.id}`, kind: k.kind, title: k.title, match: [k.title, k.text], text: k.text, answer: ["precio", "politica", "info"].includes(k.kind) && k.text.length <= 600 ? k.text : undefined });
  return out;
}

/** Puntaje léxico 0–1: qué parte de lo que preguntó el cliente está en el fragmento (mejor variante). */
function lexical(qt, chunk, query = "") {
  // Preguntas cortas hechas solo de palabras comunes («¿qué hacen?»): cuentan si vienen casi tal cual.
  const n = norm(query);
  if (chunk.kind === "faq" && chunk.match.some((m) => { const v = norm(m), k = v.split(" ").length; return k >= 2 && ` ${n} `.includes(` ${v} `) && n.split(" ").length <= k + 2; })) return 0.95;
  if (!qt.length) return 0;
  let best = 0;
  for (const m of chunk.match) {
    const dt = terms(m); if (!dt.length) continue;
    let hit = 0;
    for (const q of qt) hit += Math.max(0, ...dt.map((d) => near(q, d)));
    // Cubre lo que preguntó el cliente y, en variantes cortas (preguntas frecuentes), lo que pide la variante.
    const cover = hit / qt.length, precision = Math.min(1, hit / dt.length);
    best = Math.max(best, chunk.kind === "faq" ? 0.6 * cover + 0.4 * precision : cover * 0.9);
  }
  return best;
}

// ── Embeddings opcionales (cualquier API compatible con OpenAI /embeddings: Gemini, OpenAI…) ──────────────────
export function embedConfig() {
  const baseUrl = process.env.EMBED_BASE_URL?.trim().replace(/\/+$/, ""), model = process.env.EMBED_MODEL?.trim();
  return baseUrl && model && /^https?:\/\//.test(baseUrl) ? { baseUrl, model, apiKey: process.env.EMBED_API_KEY?.trim() ?? "" } : null;
}
async function embed(cfg, texts) {
  const res = await fetch(`${cfg.baseUrl}/embeddings`, { method: "POST", signal: AbortSignal.timeout(15_000),
    headers: { "content-type": "application/json", ...(cfg.apiKey ? { authorization: `Bearer ${cfg.apiKey}` } : {}) },
    body: JSON.stringify({ model: cfg.model, input: texts }) });
  if (!res.ok) throw new Error(`embeddings ${res.status}`);
  return (await res.json()).data.map((d) => d.embedding);
}
const hash = (s) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.codePointAt(0), 16777619) >>> 0; return h.toString(36) + s.length.toString(36); };
const cos = (a, b) => { let d = 0, x = 0, y = 0; for (let i = 0; i < a.length; i++) { d += a[i] * b[i]; x += a[i] * a[i]; y += b[i] * b[i]; } return d / (Math.sqrt(x * y) || 1); };
async function semantic(query, list) {
  const cfg = embedConfig(); if (!cfg || !list.length) return null;
  const keyed = list.map((c) => ({ c, text: `${c.title}\n${c.match.join(" | ")}\n${c.text}`.slice(0, 2000) })).map((x) => ({ ...x, h: hash(x.text) }));
  const have = new Map((await all(`SELECT hash, vec FROM kb_vectors WHERE company_id = ? AND model = ?`, companyId(), cfg.model)).map((r) => [r.hash, JSON.parse(r.vec)]));
  const missing = keyed.filter((x) => !have.has(x.h));
  for (let i = 0; i < missing.length; i += 64) {
    const part = missing.slice(i, i + 64), vecs = await embed(cfg, part.map((x) => x.text));
    for (let j = 0; j < part.length; j++) { have.set(part[j].h, vecs[j]); await run("INSERT OR REPLACE INTO kb_vectors (company_id, hash, model, vec) VALUES (?, ?, ?, ?)", companyId(), part[j].h, cfg.model, JSON.stringify(vecs[j])); }
  }
  const [qv] = await embed(cfg, [query]);
  return new Map(keyed.map((x) => [x.c.source, cos(qv, have.get(x.h))]));
}

/**
 * Busca en el conocimiento. Devuelve [{ source, kind, title, text, answer, score, how }] ordenados por puntaje.
 * `how`: «palabras» o «significado». Si los embeddings fallan, sigue solo con la búsqueda propia.
 */
export async function search(query, t, k = 5) {
  const list = await chunks(t), qt = terms(query);
  let sem = null;
  try { sem = await semantic(query, list); } catch (e) { console.warn("[flux] búsqueda por significado no disponible:", e.message); }
  return list.map((c) => {
    const lex = lexical(qt, c, query), s = sem?.get(c.source);
    // El coseno de los embeddings suele ir de ~0,2 (nada que ver) a ~0,9: se reescala a 0–1.
    const semScore = s == null ? 0 : Math.max(0, Math.min(1, (s - 0.35) / 0.5));
    const score = sem ? Math.max(lex, 0.4 * lex + 0.6 * semScore) : lex;
    return { source: c.source, kind: c.kind, title: c.title, text: c.text, answer: c.answer, score: Math.round(score * 100) / 100, how: semScore > lex ? "significado" : "palabras" };
  }).filter((r) => r.score > 0.15).sort((a, b) => b.score - a.score).slice(0, k);
}

/** Umbral para responder con una respuesta aprobada sin llamar a la IA. */
export const CONFIDENT = 0.62;
