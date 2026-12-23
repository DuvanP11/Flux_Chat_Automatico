"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Icon } from "./Icon";

// tip = la burbuja que aparece al pasar el mouse por el menú lateral; short = nombre en la barra del celular.
// staff = solo administrador y líderes (las personas del equipo no entrenan a Flux).
const NAV = [
  { href: "/chats", label: "Chats", icon: "chat" },
  { href: "/kpis", label: "KPI", icon: "chart" },
  { href: "/entrenador", label: "Entrenador", icon: "star", staff: true },
  { href: "/laboratorio", label: "Laboratorio", short: "Lab", icon: "flask", staff: true },
  { href: "/equipos", label: "FluxLink", tip: "FluxLink · Conecta tu equipo", icon: "qr", fancy: true },
  { href: "/ajustes", label: "Ajustes", icon: "gear" },
];

export default function Shell({ children }) {
  const path = usePathname();
  const [me, setMe] = useState(null);
  useEffect(() => {
    // Instalable como app (PWA): el service worker guarda la interfaz para abrirla rápido.
    // En desarrollo no: guardaría los archivos de la versión anterior y no se verían los cambios.
    if (!("serviceWorker" in navigator)) return;
    if (process.env.NODE_ENV === "production") navigator.serviceWorker.register("/sw.js").catch(() => {});
    else navigator.serviceWorker.getRegistrations().then((rs) => rs.forEach((r) => r.unregister())).catch(() => {});
  }, []);
  const bare = path === "/login" || path.startsWith("/unirse"); // ingreso y FluxLink van sin menú
  useEffect(() => { if (!bare) fetch("/api/me", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then(setMe).catch(() => {}); }, [bare]);
  const on = (h) => path === h || path.startsWith(h + "/");
  if (bare) return children;
  const nav = NAV.filter((n) => !n.staff || !me || me.admin || me.leader);
  const side = nav.filter((n) => n.href !== "/ajustes");
  return (
    <div className="app">
      <nav className="rail" aria-label="Módulos">
        <Link href="/chats" className="logo-link" aria-label="Inicio" onClick={() => { if (path === "/chats") window.dispatchEvent(new Event("flux:home")); }}>
          <img className="logo" src="/logo.svg" alt="" width={44} height={41} />
          <span className="rtip" aria-hidden="true">Inicio</span>
        </Link>
        {side.map((n) => (
          <Link key={n.href} href={n.href} aria-label={n.tip || n.label} className={`navlink ${n.fancy ? "fancy" : ""} ${on(n.href) ? "on" : ""}`}><Icon name={n.icon} /><span className="rtip" aria-hidden="true">{n.fancy ? <><b className="rtip-brand">FluxLink</b> · Conecta tu equipo</> : n.tip || n.label}</span></Link>
        ))}
        <div style={{ flexGrow: 1 }} />
        <Link href="/ajustes" aria-label="Ajustes" className={`navlink ${on("/ajustes") ? "on" : ""}`}><Icon name="gear" /><span className="rtip" aria-hidden="true">Ajustes</span></Link>
      </nav>
      {children}
      <nav className="tabbar" aria-label="Módulos">
        {nav.map((n) => <Link key={n.href} href={n.href} className={on(n.href) ? "on" : ""} aria-label={n.tip || n.label}><Icon name={n.icon} />{n.short || n.label}</Link>)}
      </nav>
    </div>
  );
}
