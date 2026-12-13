import { authEnabled, authMissing, checkLogin, createSession, MAX_AGE, sessionCookie } from "@/lib/session.js";

export const dynamic = "force-dynamic";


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
  res.headers.append("set-cookie", sessionCookie(await createSession(), MAX_AGE));
  return res;
}

/** Cerrar sesión. */
export async function DELETE() {
  const res = Response.json({ ok: true });
  res.headers.append("set-cookie", sessionCookie("", 0));
  return res;
}
