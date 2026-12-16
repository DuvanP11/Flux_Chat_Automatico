// Sesión de Flux: una cookie firmada (HMAC-SHA256) con la fecha de vencimiento. Sin base de datos.
// Solo usa Web Crypto, así que sirve tanto en el middleware como en las rutas.
// Variables: FLUX_USER, FLUX_PASSWORD y (opcional) AUTH_SECRET. Sin FLUX_PASSWORD no se pide inicio de sesión,
// salvo en Vercel, donde Flux queda bloqueado hasta configurarla (para no publicar los chats sin clave).

export const COOKIE = "flux_session";
export const MAX_AGE = 30 * 24 * 3600; // 30 días

/** Cabecera Set-Cookie de la sesión. En producción va SameSite=None; Secure; Partitioned para que el ingreso
 *  también funcione dentro de la ventana emergente del panel de Fluxa (iframe en otro sitio). La protección CSRF
 *  que antes daba SameSite=Lax la da ahora el middleware (solo acepta cambios con Origin propio). */
export function sessionCookie(value, maxAge) {
  const prod = process.env.NODE_ENV === "production";
  return `${COOKIE}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; ${prod ? "SameSite=None; Secure; Partitioned" : "SameSite=Lax"}`;
}

export const authEnabled = () => !!process.env.FLUX_PASSWORD;
export const authMissing = () => !authEnabled() && !!process.env.VERCEL;
const secret = () => process.env.AUTH_SECRET || `flux:${process.env.FLUX_USER ?? ""}:${process.env.FLUX_PASSWORD ?? ""}`;

const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
async function sign(data) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret()), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64url(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data)));
}
function sameText(a, b) {
  if (a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

export async function createSession() {
  const exp = Math.floor(Date.now() / 1000) + MAX_AGE;
  return `${exp}.${await sign(`session:${exp}`)}`;
}
export async function validSession(value) {
  const [exp, sig] = String(value ?? "").split(".");
  if (!exp || !sig || !/^\d+$/.test(exp) || Number(exp) < Date.now() / 1000) return false;
  return sameText(sig, await sign(`session:${exp}`));
}

// ── FluxLink: sesión de una persona del equipo (entra leyendo el QR de su área, sin la contraseña del administrador) ──
export const AGENT_COOKIE = "flux_agent";
export const AGENT_MAX_AGE = 90 * 24 * 3600; // 90 días
export function agentCookie(value, maxAge) {
  const prod = process.env.NODE_ENV === "production";
  return `${AGENT_COOKIE}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; ${prod ? "SameSite=None; Secure; Partitioned" : "SameSite=Lax"}`;
}
export async function createAgentSession(agentId) {
  const exp = Math.floor(Date.now() / 1000) + AGENT_MAX_AGE;
  return `${Number(agentId)}.${exp}.${await sign(`agent:${Number(agentId)}:${exp}`)}`;
}
/** Id del agente si la cookie es válida y no ha vencido; si no, null. (Que siga activo lo revisa lib/access.js.) */
export async function agentFromCookie(value) {
  const [id, exp, sig] = String(value ?? "").split(".");
  if (!/^\d+$/.test(id || "") || !/^\d+$/.test(exp || "") || !sig || Number(exp) < Date.now() / 1000) return null;
  return sameText(sig, await sign(`agent:${id}:${exp}`)) ? Number(id) : null;
}

/** Compara usuario y contraseña sin filtrar por el tiempo de respuesta cuál parte falló. */
export async function checkLogin(user, password) {
  const h = async (s) => b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(s ?? ""))));
  const userOk = sameText(await h(String(user ?? "").trim().toLowerCase()), await h(String(process.env.FLUX_USER ?? "").trim().toLowerCase()));
  const passOk = sameText(await h(password), await h(process.env.FLUX_PASSWORD));
  return authEnabled() && passOk && (!process.env.FLUX_USER || userOk);
}
