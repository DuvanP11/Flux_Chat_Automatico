import { authEnabled, COOKIE, createSession, MAX_AGE } from "@/lib/session.js";

// Inicio de sesión único desde el panel de Fluxa (módulo Chat).
// Fluxa firma un pase de corta vida con FLUX_SSO_SECRET (el mismo valor en Fluxa y en Flux):
//   t = base64url(JSON {exp, u}) + "." + base64url(HMAC-SHA256(secret, "flux-sso:" + payload))
// Si es válido, Flux abre su sesión y lleva a `next`. Sin contraseña configurada (local), solo redirige.
export const dynamic = "force-dynamic";

const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromB64url = (s) => atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
function sameText(a, b) {
  if (a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

async function validTicket(t) {
  const secret = process.env.FLUX_SSO_SECRET;
  const [payload, sig] = String(t ?? "").split(".");
  if (!secret || secret.length < 32 || !payload || !sig) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const good = b64url(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode("flux-sso:" + payload)));
  if (!sameText(sig, good)) return false;
  try {
    const { exp } = JSON.parse(fromB64url(payload));
    const now = Date.now() / 1000;
    return Number.isFinite(exp) && exp > now && exp < now + 120; // vida máxima: 2 minutos
  } catch { return false; }
}

export async function GET(req) {
  const url = new URL(req.url);
  const next = url.searchParams.get("next") || "/chats";
  const dest = new URL(next.startsWith("/") && !next.startsWith("//") ? next : "/chats", req.url);
  if (!authEnabled()) return Response.redirect(dest, 303);
  if (!(await validTicket(url.searchParams.get("t")))) {
    return new Response("Pase de acceso inválido o vencido. Vuelve a abrir el chat desde el panel de Fluxa.", {
      status: 401, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
  }
  // Dentro del iframe de Fluxa la cookie puede viajar entre sitios: en producción va SameSite=None; Secure.
  const prod = process.env.NODE_ENV === "production";
  const res = new Response(null, { status: 303, headers: { location: dest.toString(), "cache-control": "no-store" } });
  res.headers.append("set-cookie", `${COOKIE}=${await createSession()}; Path=/; Max-Age=${MAX_AGE}; HttpOnly; ${prod ? "SameSite=None; Secure" : "SameSite=Lax"}`);
  return res;
}
