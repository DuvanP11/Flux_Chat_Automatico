"use client";
import { useEffect, useState } from "react";
import { api } from "../components/chat-ui";
import { Icon } from "../components/Icon";

const PALETTES = [
  { k: "grafito", name: "Grafito", desc: "Gris neutro con acentos Fluxa", sw: ["#0e0f12", "#1e2027", "#22d3ee"], bar: "#0e0f12" },
  { k: "fluxa", name: "Fluxa noche", desc: "El azul de la marca", sw: ["#070629", "#14125a", "#22d3ee"], bar: "#070629" },
  { k: "claro", name: "Claro", desc: "Fondo blanco, ideal de día", sw: ["#f4f5f7", "#ffffff", "#4f46e5"], bar: "#f4f5f7" },
  { k: "violeta", name: "Violeta", desc: "Oscuro con acento violeta", sw: ["#110d18", "#221a31", "#c084fc"], bar: "#110d18" },
];

export default function Ajustes() {
  const [theme, setTheme] = useState("grafito");
  const [status, setStatus] = useState(null);
  const [installEvt, setInstallEvt] = useState(null);
  const [installed, setInstalled] = useState(false);

  useEffect(() => {
    setTheme(document.documentElement.dataset.theme || "grafito");
    api("/api/status").then(setStatus).catch(() => {});
    setInstalled(window.matchMedia("(display-mode: standalone)").matches);
    const h = (e) => { e.preventDefault(); setInstallEvt(e); };
    window.addEventListener("beforeinstallprompt", h);
    return () => window.removeEventListener("beforeinstallprompt", h);
  }, []);
  function pick(p) {
    document.documentElement.dataset.theme = p.k;
    try { localStorage.setItem("flux-theme", p.k); } catch {}
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", p.bar);
    setTheme(p.k);
  }
  const ai = status?.ai, wa = status?.whatsapp;

  return (
    <main className="page">
      <div className="page-inner" style={{ maxWidth: 900 }}>
        <h1 style={{ fontSize: 26 }}>Ajustes</h1>

        <section className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <h2 style={{ fontSize: 17 }}>Apariencia</h2>
          <p className="small muted" style={{ margin: 0 }}>Elige los colores de Flux. Se guardan en este dispositivo.</p>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))", gap: 10 }}>
            {PALETTES.map((p) => (
              <button key={p.k} onClick={() => pick(p)} aria-pressed={theme === p.k} style={{ display: "flex", gap: 12, alignItems: "center", padding: "12px 14px", borderRadius: 14, textAlign: "left", border: `1px solid ${theme === p.k ? "var(--acc)" : "var(--line)"}`, background: theme === p.k ? "var(--acc-soft)" : "transparent" }}>
                <span style={{ display: "flex" }}>{p.sw.map((c, i) => <span key={i} style={{ width: 24, height: 24, borderRadius: 999, background: c, border: "2px solid var(--panel)", marginLeft: i ? -7 : 0 }} />)}</span>
                <span><b style={{ display: "block", fontSize: 14 }}>{p.name}</b><span className="small muted">{p.desc}</span></span>
              </button>
            ))}
          </div>
        </section>

        <section className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <h2 style={{ fontSize: 17 }}>Instalar como app</h2>
          {installed ? <p className="notice">Flux ya está instalado en este dispositivo.</p> : installEvt
            ? <button className="btn primary" style={{ alignSelf: "flex-start" }} onClick={async () => { installEvt.prompt(); await installEvt.userChoice; setInstallEvt(null); }}>Instalar Flux</button>
            : <p className="small muted" style={{ margin: 0 }}>En computador (Chrome o Edge): ícono de instalar en la barra de direcciones. En Android: menú ⋮ → «Instalar app». En iPhone o iPad (Safari): Compartir → «Agregar a inicio».</p>}
        </section>

        <section className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <h2 style={{ fontSize: 17 }}>Inteligencia artificial</h2>
          {!ai ? <p className="muted">Consultando…</p> : ai.configured ? (<>
            <p className="notice">Conectada: {ai.model} ({ai.host}).</p>
            <p style={{ margin: 0 }}>Hoy: <b>{ai.calls}</b> de {ai.cap} llamadas · {ai.tokens.toLocaleString("es-CO")} tokens. Al llegar al tope, Flux sigue con el guion sin gastar más.</p>
          </>) : (<>
            <p className="notice warn">Sin IA: Flux responde con las preguntas frecuentes y el guion de preguntas filtro. Funciona, pero no razona.</p>
            <p className="small muted" style={{ margin: 0 }}>Para conectarla, crea el archivo <code>.env.local</code> en la carpeta del proyecto con <code>AI_BASE_URL</code>, <code>AI_MODEL</code> y <code>AI_API_KEY</code> (ver <code>.env.example</code>) y reinicia Flux. Recomendado para empezar: Gemini Flash en su plan gratuito.</p>
          </>)}
        </section>

        <section className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <h2 style={{ fontSize: 17 }}>WhatsApp Business</h2>
          {wa?.configured ? <p className="notice">Conectado. Los mensajes llegan por <code>/api/whatsapp/webhook</code>.</p>
            : <p className="small muted" style={{ margin: 0 }}>Aún no conectado. Mientras tanto, prueba a Flux con los <b>chats de prueba</b> y el <b>Laboratorio</b>. Para conectarlo se necesita una app de Meta con WhatsApp Cloud API y que Flux esté publicado en internet con HTTPS (el webhook no funciona en localhost).</p>}
        </section>
        <section className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <h2 style={{ fontSize: 17 }}>Datos y sesión</h2>
          <p className="small muted" style={{ margin: 0 }}>
            {status?.db === "turso" ? "Los chats y el entrenamiento se guardan en la nube (Turso)." : "Los chats y el entrenamiento se guardan en este computador (data/flux.db)."}
          </p>
          {status?.login && <button className="btn" style={{ alignSelf: "flex-start" }} onClick={async () => { await fetch("/api/auth", { method: "DELETE" }); location.replace("/login"); }}>Cerrar sesión</button>}
        </section>
        <p className="small muted" style={{ display: "flex", gap: 6, alignItems: "center" }}><Icon name="check" size={14} />Flux · {status?.db === "turso" ? "en la nube" : "versión local"}</p>
      </div>
    </main>
  );
}
