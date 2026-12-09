import { authEnabled, authMissing, checkLogin, COOKIE, createSession, MAX_AGE } from "@/lib/session.js";

export const dynamic = "force-dynamic";

const cookie = (value, maxAge) => ({ name: COOKIE, value, httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge });

/** Estado: si hace falta iniciar sesión y si la contraseña está configurada. */
export async function GET() {
  return Response.json({ enabled: authEnabled(), missing: authMissing() });
}

/** Iniciar sesión: { user, password }. */
export async function POST(req) {
  if (authMissing()) return Response.json({ error: "Falta configurar FLUX_PASSWORD en las variables del servidor." }, { status: 503 });
  const b = await req.json().catch(() => ({}));
  if (!(await checkLogin(b.user, b.password))) {
    await new Promise((r) => setTimeout(r, 700)); // frena los intentos por fuerza bruta
    return Response.json({ error: "Usuario o contraseña incorrectos." }, { status: 401 });
  }
  const res = Response.json({ ok: true });
  const c = cookie(await createSession(), MAX_AGE);
  res.headers.append("set-cookie", `${c.name}=${c.value}; Path=/; Max-Age=${c.maxAge}; HttpOnly; SameSite=Lax${c.secure ? "; Secure" : ""}`);
  return res;
}

/** Cerrar sesión. */
export async function DELETE() {
  const res = Response.json({ ok: true });
  res.headers.append("set-cookie", `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${process.env.NODE_ENV === "production" ? "; Secure" : ""}`);
  return res;
}
