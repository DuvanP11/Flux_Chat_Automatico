import { NextResponse } from "next/server";
import { agentFromCookie, AGENT_COOKIE, authEnabled, authMissing, COOKIE, validSession } from "./lib/session.js";

// Rutas abiertas: la pantalla de ingreso, su API, el webhook de WhatsApp (ese lo protege la firma de Meta)
// y FluxLink: la página a la que lleva el QR de un área (el código temporal es la llave).
const OPEN = ["/login", "/api/auth", "/api/whatsapp/webhook", "/api/cola", "/unirse", "/api/unirse"];

export async function middleware(req) {
  const { pathname, search } = req.nextUrl;
  const isApi = pathname.startsWith("/api/");
  // CSRF: la cookie de sesión viaja también entre sitios (SameSite=None, para la ventana de Fluxa), así que todo
  // cambio debe venir de la propia página de Flux. El webhook de WhatsApp queda fuera: lo protege la firma de Meta.
  if (isApi && !["GET", "HEAD", "OPTIONS"].includes(req.method) && !pathname.startsWith("/api/whatsapp/webhook")) {
    const origin = req.headers.get("origin");
    let host = "";
    try { host = origin ? new URL(origin).host : ""; } catch { host = "?"; }
    if (host !== req.headers.get("host")) return NextResponse.json({ error: "Origen no permitido." }, { status: 403 });
  }
  if (OPEN.some((p) => pathname === p || pathname.startsWith(p + "/"))) return NextResponse.next();
  // Persona del equipo conectada con FluxLink: entra con su propia sesión (lo que puede ver lo decide lib/access.js).
  if (await agentFromCookie(req.cookies.get(AGENT_COOKIE)?.value)) return NextResponse.next();

  if (authMissing()) {
    if (isApi) return NextResponse.json({ error: "Flux no tiene contraseña configurada (FLUX_PASSWORD)." }, { status: 503 });
    return NextResponse.redirect(new URL("/login", req.url));
  }
  if (!authEnabled() || (await validSession(req.cookies.get(COOKIE)?.value))) return NextResponse.next();

  if (isApi) return NextResponse.json({ error: "Inicia sesión para continuar." }, { status: 401 });
  const to = new URL("/login", req.url);
  if (pathname !== "/") to.searchParams.set("next", pathname + search);
  return NextResponse.redirect(to);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|icons/|logo\\.svg|manifest\\.webmanifest|sw\\.js|favicon\\.ico).*)"],
};
