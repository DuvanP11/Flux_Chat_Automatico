// Fila de espera: cuando Flux pasa un chat a un asesor, el cliente sabe en qué turno va y cuánto falta, y recibe
// avisos mientras nadie lo atiende (cada minuto al principio, luego más espaciados, sin saturar). La espera termina
// cuando una persona escribe en el chat o lo devuelve a Flux.
import { all, getSetting, one, run, setSetting } from "./db.js";
import { companyId, runAs } from "./tenant.js";

const MIN = 60_000;
// Minutos entre avisos según cuántos se han mandado: 1, 1, 1, 3, 3, 5, 5, 10 y luego se detiene.
const GAPS = [1, 1, 1, 3, 3, 5, 5, 10];
const DEFAULT_AVG = 3; // minutos que tarda un asesor en responder, mientras no haya historial

export const isWaiting = (c) => c?.mode === "human" && c.wait_since != null;

/** Turno del chat en la fila de su empresa (y de su área, si tiene). */
export async function position(c) {
  const r = await one(`SELECT count(*) AS n FROM conversations WHERE company_id = ? AND mode = 'human' AND wait_since IS NOT NULL
    AND wait_since <= ? AND (? IS NULL OR team_id = ?)`, companyId(), c.wait_since, c.team_id ?? null, c.team_id ?? null);
  const total = await one(`SELECT count(*) AS n FROM conversations WHERE company_id = ? AND mode = 'human' AND wait_since IS NOT NULL
    AND (? IS NULL OR team_id = ?)`, companyId(), c.team_id ?? null, c.team_id ?? null);
  return { pos: Math.max(1, Number(r?.n ?? 1)), total: Math.max(1, Number(total?.n ?? 1)) };
}

/** Minutos promedio que tardan los asesores en atender (de las últimas esperas de la empresa). */
async function avgMinutes() {
  const s = await getSetting("queue_stats", { n: 0, avg: DEFAULT_AVG });
  return s.n >= 3 ? Math.max(1, s.avg) : DEFAULT_AVG;
}
async function estimate(c, pos) {
  const left = (await avgMinutes()) * pos - (Date.now() - c.wait_since) / MIN;
  return left <= 0.5 ? "en cualquier momento" : `unos ${Math.max(1, Math.round(left))} ${Math.round(left) === 1 ? "minuto" : "minutos"}`;
}
const turno = (pos, total) => total > 1 ? `turno ${pos} de ${total}` : "turno 1 (es el siguiente)";

async function text(c, kind) {
  const { pos, total } = await position(c), eta = await estimate(c, pos);
  const mins = Math.round((Date.now() - c.wait_since) / MIN);
  switch (kind) {
    case "inicio": return `📋 Ya está en la fila de atención: ${turno(pos, total)}. Tiempo estimado: ${eta}. Le iré avisando por aquí.`;
    case "pregunta": return `⏳ Sigue en la fila: ${turno(pos, total)}. Tiempo estimado: ${eta}. Ya le compartí su caso al asesor, así no tendrá que repetirlo.`;
    case "final": return `Seguimos pendientes de usted. Todos los asesores están ocupados en este momento; su caso quedó registrado y le escribirán por aquí apenas se libere uno.`;
    default: return pos === 1
      ? `⏳ Es el siguiente en la fila (espera: ${mins} min). Tiempo estimado: ${eta}. Gracias por su paciencia.`
      : `⏳ Avanza en la fila: ${turno(pos, total)} (espera: ${mins} min). Tiempo estimado: ${eta}.`;
  }
}

/** Lo llama patchConv: al pasar a un asesor empieza la espera; al volver a Flux termina. */
export function waitPatch(p, now = Date.now()) {
  if (p.mode === "human" && p.status === "interesado" && !("wait_since" in p)) return { ...p, wait_since: now, wait_last: now, wait_pings: 0 };
  if (p.mode === "flux") return { ...p, wait_since: null };
  return p;
}

/** Una persona escribió en el chat: termina la espera y se guarda cuánto tardó (para estimar mejor). */
export async function endWait(c) {
  if (c?.wait_since == null) return;
  const r = await run("UPDATE conversations SET wait_since = NULL WHERE id = ? AND wait_since IS NOT NULL", c.id);
  if (!r.changes) return;
  const mins = Math.min(120, (Date.now() - c.wait_since) / MIN), s = await getSetting("queue_stats", { n: 0, avg: DEFAULT_AVG });
  // Promedio de las últimas ~50 esperas (las más recientes pesan más).
  const k = Math.min(s.n, 49);
  await setSetting("queue_stats", { n: s.n + 1, avg: s.n ? (s.avg * k + mins) / (k + 1) : mins });
}

/** Manda un aviso si le toca (solo uno a la vez aunque varios lo pidan al mismo tiempo). */
async function ping(c, say, kind) {
  const now = Date.now();
  const r = await run("UPDATE conversations SET wait_last = ?, wait_pings = wait_pings + 1 WHERE id = ? AND wait_last IS ? AND wait_since IS NOT NULL", now, c.id, c.wait_last);
  if (!r.changes) return null;
  return say(c, await text(c, kind), "cola");
}

/** Mensaje al empezar la espera (justo después del mensaje de traspaso). */
export const queueStart = (c, say) => ping(c, say, "inicio");

/** El cliente escribió mientras espera («nadie me atendió»): le dice su turno, como mucho una vez cada 30 s. */
export async function queueReply(c, say) {
  if (Date.now() - (c.wait_last ?? 0) < 30_000) return null;
  return ping(c, say, "pregunta");
}

/** Revisa la fila de la empresa actual y manda los avisos que tocan. */
export async function queueTick(say) {
  const now = Date.now();
  const rows = await all("SELECT * FROM conversations WHERE company_id = ? AND mode = 'human' AND wait_since IS NOT NULL AND blocked = 0 AND wait_pings <= ? LIMIT 200", companyId(), GAPS.length);
  for (const c of rows) {
    const gap = GAPS[Math.max(0, c.wait_pings - 1)];
    if (c.wait_pings > GAPS.length || gap == null || now - (c.wait_last ?? 0) < gap * MIN) continue;
    try { await ping(c, say, c.wait_pings >= GAPS.length ? "final" : "aviso"); } catch (e) { console.warn("[fila]", e.message); }
  }
}

// Las páginas de Flux consultan cada pocos segundos: la fila se revisa como mucho cada 15 s por empresa.
const last = (globalThis.__fluxQueueTick ??= new Map());
export async function queueTickThrottled(say) {
  const k = companyId(), now = Date.now();
  if (now - (last.get(k) ?? 0) < 15_000) return;
  last.set(k, now);
  await queueTick(say);
}
/** Todas las empresas con chats esperando (desde el webhook o un cron). */
export async function queueTickAll(say) {
  const rows = await all(`SELECT DISTINCT c.company_id, co.wa_phone_id FROM conversations c LEFT JOIN companies co ON co.id = c.company_id
    WHERE c.mode = 'human' AND c.wait_since IS NOT NULL`);
  for (const r of rows) await runAs(r.company_id, () => queueTickThrottled(say), r.wa_phone_id ?? null);
}
