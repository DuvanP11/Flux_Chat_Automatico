// Quién está usando Flux y qué chats puede ver (FluxLink).
//  - Administrador: quien entra con la contraseña de Flux (o cualquiera en local sin contraseña). Ve todo.
//  - Persona del equipo: entró leyendo el QR temporal de su área. Tiene un ID corto (FX-XXXXXX).
//      · agente: ve sus chats, los de su área que aún nadie atiende y los que otros le compartan.
//      · Team Leader, Coordinador, Torre de control, Líder directo: ven todos los chats de su área (auditoría).
//  - Un chat «restringido» no se comparte ni queda en la fila del área: solo quien lo atiende, sus líderes y el administrador.
import { getSetting, one } from "./db.js";
import { agentFromCookie, AGENT_COOKIE } from "./session.js";
import { COMPANY_COOKIE, companyId, DEFAULT_COMPANY, runAs } from "./tenant.js";

/**
 * Empresa de la petición: la de la persona del equipo (FluxLink) o, para el administrador, la que eligió en Ajustes.
 * Una persona del equipo nunca puede cambiar de empresa.
 */
export async function resolveCompany(req) {
  const cookie = req?.cookies?.get?.(AGENT_COOKIE)?.value;
  const id = cookie && (await agentFromCookie(cookie));
  if (id) return Number((await one("SELECT company_id FROM agents WHERE id = ?", id))?.company_id) || DEFAULT_COMPANY;
  const want = Number(req?.cookies?.get?.(COMPANY_COOKIE)?.value) || DEFAULT_COMPANY;
  return (await one("SELECT id FROM companies WHERE id = ? AND active = 1", want)) ? want : DEFAULT_COMPANY;
}
/** Envuelve una ruta para que todo lo que haga quede dentro de la empresa de quien la llama. */
export const withTenant = (handler) => async (req, ctx) => {
  const id = await resolveCompany(req);
  const wa = (await one("SELECT wa_phone_id FROM companies WHERE id = ?", id))?.wa_phone_id ?? null;
  return runAs(id, () => handler(req, ctx), wa);
};

export const ROLES = {
  agente: "Agente",
  team_leader: "Team Leader",
  coordinador: "Coordinador",
  torre: "Torre de control",
  lider: "Líder directo",
};
export const isLeaderRole = (r) => !!ROLES[r] && r !== "agente";
export const ADMIN = Object.freeze({ id: 0, admin: true, leader: true, role: "admin", name: "Administrador", code: null, team_id: null, team_name: null });

const ALPHA = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // sin 0/O ni 1/I, para dictarlo sin errores
export function newCode() {
  const b = crypto.getRandomValues(new Uint8Array(6));
  return "FX-" + [...b].map((x) => ALPHA[x % ALPHA.length]).join("");
}
export const normCode = (s) => {
  const t = String(s ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  return t ? `FX-${t.replace(/^FX/, "")}` : "";
};

/** Quién hace la petición. Lanza { status, error } si su acceso al equipo fue retirado. */
export async function getViewer(req) {
  const cookie = req?.cookies?.get?.(AGENT_COOKIE)?.value;
  if (!cookie) return ADMIN; // el middleware ya exigió la sesión de administrador
  const id = await agentFromCookie(cookie);
  const a = id && (await one("SELECT a.*, t.name AS team_name FROM agents a LEFT JOIN teams t ON t.id = a.team_id WHERE a.id = ? AND a.company_id = ?", id, companyId()));
  if (!a || !a.active) throw Object.assign(new Error("Tu acceso a FluxLink fue retirado. Pide a tu líder un QR nuevo."), { status: 403, revoked: true });
  return { id: a.id, admin: false, leader: isLeaderRole(a.role), role: a.role, name: a.name, code: a.code, team_id: a.team_id, team_name: a.team_name };
}

/** Respuesta de error para las rutas (usa el status del error si lo trae). */
export const fail = (e) => Response.json({ error: e.message, revoked: e.revoked || undefined }, { status: e.status || 400 });

/** Condición SQL de los chats que ve `v` (alias de conversations = c). */
export function scope(v, c = "c") {
  const own = scopeOwn(v, c);
  return { sql: `${c}.company_id = ? AND ${own.sql}`, args: [companyId(), ...own.args] };
}
function scopeOwn(v, c) {
  if (v.admin) return { sql: "1 = 1", args: [] };
  const shared = `(${c}.restricted = 0 AND ${c}.agent_id IN (SELECT owner_id FROM shares WHERE to_agent = ? OR (to_team IS NOT NULL AND to_team = ?)))`;
  if (v.leader) return { sql: `(${c}.team_id = ? OR ${c}.agent_id = ? OR ${shared})`, args: [v.team_id ?? -1, v.id, v.id, v.team_id ?? -1] };
  return {
    sql: `(${c}.agent_id = ? OR (${c}.agent_id IS NULL AND ${c}.restricted = 0 AND ${c}.team_id = ?) OR ${shared})`,
    args: [v.id, v.team_id ?? -1, v.id, v.team_id ?? -1],
  };
}

/** El chat si `v` puede verlo; si no, lanza 404 (no se revela que existe). */
export async function convFor(v, id) {
  const s = scope(v);
  const c = await one(`SELECT c.* FROM conversations c WHERE c.id = ? AND ${s.sql}`, Number(id), ...s.args);
  if (!c) throw Object.assign(new Error("Chat no encontrado."), { status: 404 });
  return c;
}

/** Puede transferir el chat: administrador, líder del área del chat o quien lo atiende. */
export const canManage = (v, c) => v.admin || (v.leader && c.team_id === v.team_id) || (c.agent_id != null && c.agent_id === v.id);

/** Entrenador y Laboratorio: solo el administrador y los líderes. Devuelve una respuesta de error o null. */
export async function staffOnly(req) {
  try {
    const v = await getViewer(req);
    return v.admin || v.leader ? null : Response.json({ error: "Esta sección es del administrador y los líderes del equipo." }, { status: 403 });
  } catch (e) { return fail(e); }
}

/** Área a la que llegan los chats nuevos de WhatsApp (Ajustes de FluxLink). */
export async function inboxTeam() {
  const id = Number(await getSetting("inbox_team", 0)) || null;
  return id && (await one("SELECT id FROM teams WHERE id = ? AND company_id = ?", id, companyId())) ? id : null;
}

/** Área de la empresa actual (o null si no existe o es de otra empresa). */
export const teamOf = (id) => one("SELECT * FROM teams WHERE id = ? AND company_id = ?", Number(id), companyId());
