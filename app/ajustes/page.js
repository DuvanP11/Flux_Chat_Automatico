"use client";
import { useEffect, useState } from "react";
import { api } from "../components/chat-ui";
import { Icon } from "../components/Icon";
import { CerebroAjustes } from "../components/Cerebro";
import QR from "../components/QR";

const PALETTES = [
  { k: "grafito", name: "Grafito", desc: "Gris neutro con acentos Fluxa", sw: ["#0e0f12", "#1e2027", "#22d3ee"], bar: "#0e0f12" },
  { k: "fluxa", name: "Fluxa noche", desc: "El azul de la marca", sw: ["#070629", "#14125a", "#22d3ee"], bar: "#070629" },
  { k: "claro", name: "Claro", desc: "Fondo blanco, ideal de día", sw: ["#f4f5f7", "#ffffff", "#4f46e5"], bar: "#f4f5f7" },
  { k: "violeta", name: "Violeta", desc: "Oscuro con acento violeta", sw: ["#110d18", "#221a31", "#c084fc"], bar: "#110d18" },
];
const scrollToShare = () => setTimeout(() => document.getElementById("compartir")?.scrollIntoView({ behavior: "smooth" }), 300);

export default function Ajustes() {
  const [theme, setTheme] = useState("grafito");
  const [status, setStatus] = useState(null);
  const [installEvt, setInstallEvt] = useState(null);
  const [installed, setInstalled] = useState(false);
  // FluxLink: compartir mis chats con una persona (por su ID) o con un área
  const [sh, setSh] = useState(null);
  const [code, setCode] = useState(""), [team, setTeam] = useState(""), [shMsg, setShMsg] = useState(""), [showQr, setShowQr] = useState(false);
  const loadSh = () => api("/api/compartir").then(setSh).catch(() => {});

  useEffect(() => {
    setTheme(document.documentElement.dataset.theme || "grafito");
    api("/api/status").then(setStatus).catch(() => {});
    loadSh();
    const pre = new URLSearchParams(location.search).get("compartir"); // llegó escaneando el QR de un compañero
    if (pre) { setCode(pre.toUpperCase()); scrollToShare(); } else if (location.hash === "#compartir") scrollToShare();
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
  const admin = !sh || sh.me.admin;
  async function share(body) {
    setShMsg("");
    try { const j = await api("/api/compartir", { method: "POST", body }); setShMsg(`Listo: compartes tus chats con ${j.to}.`); setCode(""); setTeam(""); loadSh(); }
    catch (e) { setShMsg(e.message); }
  }
  async function unshare(id) { await api(`/api/compartir?id=${id}`, { method: "DELETE" }).catch(() => {}); loadSh(); }
  async function leave() {
    if (!confirm("¿Salir de FluxLink en este dispositivo? Para volver a entrar necesitarás un QR nuevo de tu área.")) return;
    await fetch("/api/unirse", { method: "DELETE" }); location.replace("/unirse");
  }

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

        <section id="compartir" className="card" style={{ display: "flex", flexDirection: "column", gap: 14, scrollMarginTop: 20 }}>
          <h2 style={{ fontSize: 17, display: "flex", alignItems: "center", gap: 8 }}><Icon name="share" size={18} />Compartir con equipo o con alguna persona</h2>
          {admin ? (
            <p className="small muted" style={{ margin: 0 }}>Como administrador ves todos los chats. Cada persona que entra con <a href="/equipos" className="lnk">FluxLink</a> tiene su propio ID (y su QR) para que le transfieran chats, y desde aquí comparte los suyos con un compañero o con un área. Los chats restringidos nunca se comparten.</p>
          ) : (<>
            <div className="sh-me">
              <div className="fl-code"><span className="small muted">Tu ID</span><b>{sh.me.code}</b></div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button className="btn sm" onClick={() => navigator.clipboard?.writeText(sh.me.code).then(() => setShMsg("ID copiado.")).catch(() => {})}><Icon name="copy" size={14} />Copiar ID</button>
                <button className="btn sm" onClick={() => setShowQr(!showQr)} aria-expanded={showQr}><Icon name="qr" size={14} />{showQr ? "Ocultar mi QR" : "Mostrar mi QR"}</button>
              </div>
              <p className="small muted" style={{ margin: 0, flexBasis: "100%" }}>El ID es lo más liviano: dicta o pega «{sh.me.code}» para que te transfieran un chat. Tu QR lleva a esta misma opción: al escanearlo, tu compañero comparte sus chats contigo con un toque.</p>
              {showQr && <QR value={`${location.origin}/ajustes?compartir=${sh.me.code}`} size={180} />}
            </div>
            <div className="sh-form">
              <b style={{ fontSize: 14 }}>Compartir mis chats con…</b>
              <form className="tr-row" onSubmit={(e) => { e.preventDefault(); share({ code }); }}>
                <input className="input" placeholder="ID de la persona: FX-XXXXXX" aria-label="ID de la persona" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} />
                <button className="btn" disabled={code.replace(/[^A-Z0-9]/gi, "").length < 6}>Compartir</button>
              </form>
              <div className="tr-row">
                <select className="select" aria-label="Área" value={team} onChange={(e) => setTeam(e.target.value)}>
                  <option value="">…o con toda un área</option>
                  {sh.teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
                <button className="btn" disabled={!team} onClick={() => share({ team_id: Number(team) })}>Compartir</button>
              </div>
              {shMsg && <p className="small" role="status" style={{ margin: 0 }}>{shMsg}</p>}
            </div>
            {sh.mine.length > 0 && (
              <div><b style={{ fontSize: 13 }}>Compartes con</b>
                <ul className="sh-list">{sh.mine.map((x) => <li key={x.id}><Icon name={x.to_team ? "users" : "user"} size={16} /><span>{x.to_team ? `Área ${x.team_name}` : `${x.agent_name} · ${x.agent_code}`}</span><button className="btn sm ghost" onClick={() => unshare(x.id)}>Dejar de compartir</button></li>)}</ul>
              </div>
            )}
            {sh.withMe.length > 0 && (
              <div><b style={{ fontSize: 13 }}>Te comparten sus chats</b>
                <ul className="sh-list">{sh.withMe.map((x) => <li key={x.id}><Icon name="user" size={16} /><span>{x.owner_name} · {x.owner_code}{x.to_team ? " (a tu área)" : ""}</span></li>)}</ul>
              </div>
            )}
          </>)}
        </section>

        <section className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <h2 style={{ fontSize: 17 }}>Instalar como app</h2>
          {installed ? <p className="notice">Flux ya está instalado en este dispositivo.</p> : installEvt
            ? <button className="btn primary" style={{ alignSelf: "flex-start" }} onClick={async () => { installEvt.prompt(); await installEvt.userChoice; setInstallEvt(null); }}>Instalar Flux</button>
            : <p className="small muted" style={{ margin: 0 }}>En computador (Chrome o Edge): ícono de instalar en la barra de direcciones. En Android: menú ⋮ → «Instalar app». En iPhone o iPad (Safari): Compartir → «Agregar a inicio».</p>}
        </section>

        {admin && (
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
        )}

        {admin && (
          <section className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <h2 style={{ fontSize: 17 }}>WhatsApp Business</h2>
            {wa?.configured ? <p className="notice">Conectado. Los mensajes llegan por <code>/api/whatsapp/webhook</code>.</p>
              : <p className="small muted" style={{ margin: 0 }}>Aún no conectado. Mientras tanto, prueba a Flux con los <b>chats de prueba</b> y el <b>Laboratorio</b>. Para conectarlo se necesita una app de Meta con WhatsApp Cloud API y que Flux esté publicado en internet con HTTPS (el webhook no funciona en localhost).</p>}
          </section>
        )}
        <section className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <h2 style={{ fontSize: 17 }}>Datos y sesión</h2>
          {!admin && <p style={{ margin: 0 }}>Conectado con <b className="fl-brand">FluxLink</b> como <b>{sh.me.name}</b> · {sh.me.team_name || "sin área"}.</p>}
          <p className="small muted" style={{ margin: 0 }}>
            {status?.db === "turso" ? "Los chats y el entrenamiento se guardan en la nube (Turso)." : "Los chats y el entrenamiento se guardan en este computador (data/flux.db)."}
          </p>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {!admin && <button className="btn" onClick={leave}><Icon name="logout" size={16} />Salir de FluxLink en este dispositivo</button>}
            {admin && status?.login && <button className="btn" onClick={async () => { await fetch("/api/auth", { method: "DELETE" }); location.replace("/login"); }}>Cerrar sesión</button>}
          </div>
        </section>
        {(admin || (sh?.me?.role && sh.me.role !== "agente")) && <CerebroAjustes />}
        <p className="small muted" style={{ display: "flex", gap: 6, alignItems: "center" }}><Icon name="check" size={14} />Flux · {status?.db === "turso" ? "en la nube" : "versión local"}</p>
      </div>
    </main>
  );
}
