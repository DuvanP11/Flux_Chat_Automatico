import { NextResponse } from "next/server";
import { authEnabled, authMissing, COOKIE, validSession } from "./lib/session.js";

// Rutas abiertas: la pantalla de ingreso, su API y el webhook de WhatsApp (ese lo protege la firma de Meta).
const OPEN = ["/login", "/api/auth", "/api/whatsapp/webhook"];

export async function middleware(req) {
  const { pathname, search } = req.nextUrl;
  if (OPEN.some((p) => pathname === p || pathname.startsWith(p + "/"))) return NextResponse.next();
  const isApi = pathname.startsWith("/api/");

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
