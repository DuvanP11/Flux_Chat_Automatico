"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { Icon } from "./Icon";

const NAV = [
  { href: "/chats", label: "Chats", icon: "chat" },
  { href: "/kpis", label: "KPI", icon: "chart" },
  { href: "/entrenador", label: "Entrenador", icon: "star" },
  { href: "/laboratorio", label: "Laboratorio", icon: "flask" },
  { href: "/ajustes", label: "Ajustes", icon: "gear" },
];

export default function Shell({ children }) {
  const path = usePathname();
  useEffect(() => {
    // Instalable como app (PWA): el service worker guarda la interfaz para abrirla rápido.
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
  }, []);
  const on = (h) => path === h || path.startsWith(h + "/");
  if (path === "/login") return children; // la pantalla de ingreso va sin menú
  return (
    <div className="app">
      <nav className="rail" aria-label="Módulos">
        <Link href="/chats" className="logo-link" aria-label="Inicio" onClick={() => { if (path === "/chats") window.dispatchEvent(new Event("flux:home")); }}>
          <img className="logo" src="/logo.svg" alt="" width={44} height={41} />
          <span className="rtip" aria-hidden="true">Inicio</span>
        </Link>
        {NAV.slice(0, 4).map((n) => (
          <Link key={n.href} href={n.href} aria-label={n.label} className={`navlink ${on(n.href) ? "on" : ""}`}><Icon name={n.icon} /><span className="rtip" aria-hidden="true">{n.label}</span></Link>
        ))}
        <div style={{ flexGrow: 1 }} />
        <Link href="/ajustes" aria-label="Ajustes" className={`navlink ${on("/ajustes") ? "on" : ""}`}><Icon name="gear" /><span className="rtip" aria-hidden="true">Ajustes</span></Link>
      </nav>
      {children}
      <nav className="tabbar" aria-label="Módulos">
        {NAV.map((n) => <Link key={n.href} href={n.href} className={on(n.href) ? "on" : ""}><Icon name={n.icon} />{n.label}</Link>)}
      </nav>
    </div>
  );
}
