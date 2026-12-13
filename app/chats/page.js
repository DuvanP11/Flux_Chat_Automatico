"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, Avatar, Bubble, shortTime, STAGE, tagOf } from "../components/chat-ui";
import ChatKpis from "../components/ChatKpis";
import Composer from "../components/Composer";
import { Icon } from "../components/Icon";

const FILTERS = [["todos", "Todos"], ["flux", "Flux"], ["humano", "Persona"], ["noleidos", "No leídos"]];

export default function ChatsPage() {
  const [chats, setChats] = useState([]);
  const [filter, setFilter] = useState("todos");
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(null);
  const [detail, setDetail] = useState(null);
  const [asClient, setAsClient] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [creating, setCreating] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false); // celular y tablet: la ficha se abre al tocar la foto de perfil
  const [newName, setNewName] = useState(""), [newCompany, setNewCompany] = useState("");
  useEffect(() => {
    // Logo de Flux = inicio: si ya estás en Chats, cierra el chat abierto y limpia búsqueda y filtros.
    const home = () => { setSel(null); setDetail(null); setFilter("todos"); setQ(""); setCreating(false); setErr(""); setInfoOpen(false); };
    window.addEventListener("flux:home", home);
    return () => window.removeEventListener("flux:home", home);
  }, []);
  const logEnd = useRef(null);
  useEffect(() => { setInfoOpen(false); }, [sel]);
  useEffect(() => {
    if (!infoOpen) return;
    const esc = (e) => e.key === "Escape" && setInfoOpen(false);
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [infoOpen]);
  // Ubicaciones en tiempo real que comparte esta ventana: id del mensaje → seguimiento del GPS.
  const watchers = useRef(new Map());
  const [sharing, setSharing] = useState([]);
  useEffect(() => {
    const id = Number(new URLSearchParams(location.search).get("c")); // enlace desde el tablero de KPI
    if (id) setSel(id);
    const w = watchers.current;
    return () => { for (const x of w.values()) x.stop(false); };
  }, []);

  const loadList = useCallback(() => api("/api/chats").then((j) => setChats(j.chats)).catch(() => {}), []);
  const loadDetail = useCallback((id) => id && api(`/api/chats/${id}`).then(setDetail).catch(() => setDetail(null)), []);
  useEffect(() => { loadList(); const t = setInterval(loadList, 3000); return () => clearInterval(t); }, [loadList]);
  useEffect(() => { if (!sel) return; loadDetail(sel); const t = setInterval(() => loadDetail(sel), 2000); return () => clearInterval(t); }, [sel, loadDetail]);
  useEffect(() => { logEnd.current?.scrollIntoView({ block: "end" }); }, [detail?.messages?.length, busy]);

  const shown = chats.filter((c) => {
    if (q && !`${c.name} ${c.company ?? ""} ${c.phone ?? ""}`.toLowerCase().includes(q.toLowerCase())) return false;
    if (filter === "flux") return c.mode === "flux";
    if (filter === "humano") return c.mode === "human";
    if (filter === "noleidos") return c.unread > 0;
    return true;
  });
  const c = detail?.chat;
  const isTest = c?.kind === "test";
  const writeAsClient = isTest && asClient;

  const as = writeAsClient ? "client" : "human";
  // Chulos: en WhatsApp vienen de Meta (enviado, entregado, leído, fallido). En los chats de prueba, un mensaje
  // queda «leído» cuando el cliente escribe después de él y «entregado» mientras tanto.
  const lastClientId = detail?.messages?.reduce((a, m) => (m.role === "client" ? m.id : a), 0) ?? 0;
  function tickOf(m) {
    if (m.role === "client") return null;
    if (["sent", "delivered", "read", "failed"].includes(m.status)) return m.status;
    if (c?.kind === "real") return "sent";
    return m.id < lastClientId ? "read" : "delivered";
  }
  async function post(body) {
    if (!c) return null;
    setErr(""); setBusy(true);
    try { return await api(`/api/chats/${c.id}/messages`, { method: "POST", body }); }
    catch (x) { setErr(x.message); return null; }
    finally { setBusy(false); loadDetail(c.id); loadList(); }
  }
  const sendText = async (t) => !!(await post({ as, text: t }));
  function sendFile(file, o = {}) {
    const f = new FormData();
    f.append("as", as); f.append("file", file, file.name);
    if (o.caption) f.append("caption", o.caption);
    if (o.kind) f.append("kind", o.kind);
    if (o.duration) f.append("duration", String(o.duration));
    if (o.voice) f.append("voice", "1");
    return post(f);
  }
  async function sendLocation(loc) {
    const j = await post({ as, ...loc });
    if (loc.type === "live_location" && j?.message) startLive(c.id, j.message.id, loc.minutes);
  }
  function startLive(convId, mid, minutes) {
    let last = 0;
    const url = `/api/chats/${convId}/messages/${mid}`;
    const watch = navigator.geolocation.watchPosition((p) => {
      if (Date.now() - last < 8000) return; // como mucho una actualización cada 8 s
      last = Date.now();
      api(url, { method: "PATCH", body: { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy } })
        .then((j) => { if (j.ended) stop(false); }).catch(() => {});
    }, () => {}, { enableHighAccuracy: true, maximumAge: 5000 });
    const timer = setTimeout(() => stop(false), minutes * 60_000 + 1000);
    function stop(tell = true) {
      navigator.geolocation.clearWatch(watch); clearTimeout(timer);
      watchers.current.delete(mid); setSharing([...watchers.current.keys()]);
      if (tell) api(url, { method: "PATCH", body: { stop: true } }).catch(() => {}).finally(() => loadDetail(convId));
    }
    watchers.current.set(mid, { stop });
    setSharing([...watchers.current.keys()]);
  }
  const stopLive = (m) => watchers.current.get(m.id)?.stop(true);
  async function setMode(mode) { setBusy(true); try { await api(`/api/chats/${c.id}`, { method: "PATCH", body: { mode } }); } catch (x) { setErr(x.message); } setBusy(false); loadDetail(c.id); loadList(); }
  async function createTest(e) {
    e.preventDefault();
    const j = await api("/api/chats", { method: "POST", body: { name: newName, company: newCompany } });
    setCreating(false); setNewName(""); setNewCompany(""); setAsClient(true); await loadList(); setSel(j.chat.id);
  }
  async function removeTest() {
    if (!confirm("¿Borrar este chat de prueba?")) return;
    await api(`/api/chats/${c.id}`, { method: "DELETE" }); setSel(null); setDetail(null); loadList();
  }

  return (
    <main className="main" data-open={sel ? "1" : "0"}>
      <section className="list" aria-label="Lista de chats">
        <div className="list-head">
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
            <h1 style={{ fontSize: 22 }}>Chats</h1>
            <button className="btn sm" onClick={() => setCreating(!creating)} aria-expanded={creating}><Icon name="plus" size={16} />Chat de prueba</button>
          </div>
          {creating && (
            <form onSubmit={createTest} className="card" style={{ padding: 14, display: "flex", flexDirection: "column", gap: 10 }}>
              <p className="small muted" style={{ margin: 0 }}>Simula a un cliente que le escribe al negocio: tú escribes como el cliente y Flux responde de verdad.</p>
              <input className="input" aria-label="Nombre del cliente" placeholder="Nombre del cliente" value={newName} onChange={(e) => setNewName(e.target.value)} />
              <input className="input" aria-label="Empresa" placeholder="Empresa (opcional)" value={newCompany} onChange={(e) => setNewCompany(e.target.value)} />
              <button className="btn primary">Crear chat</button>
            </form>
          )}
          <label className="search"><Icon name="search" size={18} /><input aria-label="Buscar chat" placeholder="Buscar por nombre o empresa" value={q} onChange={(e) => setQ(e.target.value)} /></label>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            {FILTERS.map(([k, l]) => <button key={k} className={`chip ${filter === k ? "on" : ""}`} onClick={() => setFilter(k)}>{l}</button>)}
          </div>
        </div>
        <div className="rows">
          {shown.length === 0 && <p className="muted" style={{ padding: "8px 18px" }}>{chats.length ? "Ningún chat coincide." : "Aún no hay chats. Cuando un cliente escriba por WhatsApp aparecerá aquí. Mientras tanto, crea un chat de prueba."}</p>}
          {shown.map((x) => { const [tl, tc] = tagOf(x); const on = x.id === sel; return (
            <button key={x.id} className={`row ${on ? "on" : ""}`} onClick={() => { setSel(x.id); setErr(""); }}>
              <Avatar id={x.id} name={x.name} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}><span className="ellipsis" style={{ fontWeight: 600 }}>{x.name}</span><span className="small muted" style={{ flexShrink: 0 }}>{shortTime(x.updated_at)}</span></div>
                <div className="ellipsis muted" style={{ fontSize: 13 }}>{x.last_text || "Sin mensajes"}</div>
                <div style={{ display: "flex", gap: 6, marginTop: 6, alignItems: "center" }}><span className={`tag ${tc}`}>{tl}</span>{x.kind === "test" && <span className="tag">Prueba</span>}{x.unread > 0 && !on && <span className="badge">{x.unread}</span>}</div>
              </div>
            </button>); })}
        </div>
      </section>

      <section className="conv" aria-label="Conversación">
        {!c ? <div className="empty"><img src="/logo.svg" alt="" width={64} height={60} /><h2 style={{ color: "var(--text)" }}>Flux atiende tus chats</h2><p style={{ maxWidth: 420, margin: 0 }}>Elige un chat de la lista. Flux responde solo a cada cliente; puedes tomar cualquier chat cuando quieras y devolvérselo después.</p></div> : (<>
          <header className="conv-head">
            <button className="icon-btn only-mobile" onClick={() => { setSel(null); setDetail(null); }} aria-label="Volver a los chats"><Icon name="back" /></button>
            <button type="button" className="conv-who" onClick={() => setInfoOpen(true)} aria-label={`Ver la ficha y los tiempos de ${c.name}`} title="Ver ficha del cliente">
              <Avatar id={c.id} name={c.name} size={42} />
              <span className="conv-who-txt"><span className="ellipsis" style={{ fontWeight: 600, fontSize: 16 }}>{c.name}</span><span className="small muted ellipsis">{[c.company, c.phone && `+${c.phone}`, isTest && "chat de prueba"].filter(Boolean).join(" · ")}<span className="conv-who-hint"> · toca para ver la ficha</span></span></span>
            </button>
            <span className={`tag mode-tag ${c.mode === "human" ? "human" : "flux"}`} style={{ fontSize: 12, padding: "6px 12px" }}>{c.mode === "human" ? "Atiende una persona" : "Flux responde"}</span>
            <button className="btn mode-btn" disabled={busy} onClick={() => setMode(c.mode === "human" ? "flux" : "human")}>{c.mode === "human" ? "Devolver a Flux" : "Tomar el chat"}</button>
          </header>
          <div className="log" role="log" aria-live="polite">
            {detail.messages.length === 0 && <p className="muted" style={{ alignSelf: "center", textAlign: "center", maxWidth: 380 }}>{isTest ? "Escribe abajo como si fueras el cliente. Flux le responderá como lo haría por WhatsApp." : "Aún no hay mensajes."}</p>}
            {detail.messages.map((m) => <Bubble key={m.id} m={m} sharing={sharing.includes(m.id)} onStopLive={stopLive} tick={tickOf(m)} />)}
            {busy && writeAsClient && <span className="typing">Flux está escribiendo…</span>}
            <div ref={logEnd} />
          </div>
          {err && <p className="notice bad" role="alert" style={{ margin: "0 20px 8px" }}>{err}</p>}
          <Composer key={c.id} busy={busy} onText={sendText} onFile={sendFile} onLocation={sendLocation} onError={setErr}
            placeholder={writeAsClient ? "Escribe como el cliente…" : c.mode === "human" ? "Escribe tu respuesta al cliente" : "Escribe para intervenir (Flux se pausa en este chat)"}
            prefix={isTest && (
              <select className="select as-select" aria-label="Escribir como" title="Escribir como" value={asClient ? "client" : "human"} onChange={(e) => setAsClient(e.target.value === "client")}>
                <option value="client">Cliente</option><option value="human">Asesor</option>
              </select>
            )} />
        </>)}
      </section>

      {c && (
        <aside className={`info ${infoOpen ? "open" : ""}`} aria-label="Ficha del cliente">
          <div className="info-bar">
            <button type="button" className="icon-btn" onClick={() => setInfoOpen(false)} aria-label="Volver al chat"><Icon name="back" /></button>
            <b>Ficha del cliente</b>
          </div>
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 8, textAlign: "center" }}>
            <Avatar id={c.id} name={c.name} size={72} />
            <div style={{ fontWeight: 600, fontSize: 16 }}>{c.name}</div>
            {c.company && <div className="muted" style={{ fontSize: 13 }}>{c.company}</div>}
          </div>
          <div className="card" style={{ padding: 16, display: "flex", flexDirection: "column", gap: 10, background: "var(--raised)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13 }}><span className="muted">Interés</span><b>{c.interest == null ? "Sin datos aún" : `${c.interest >= 70 ? "Alto" : c.interest >= 40 ? "Medio" : "Bajo"} · ${c.interest}/100`}</b></div>
            <div className="bar"><div style={{ width: `${c.interest ?? 0}%` }} /></div>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13 }}><span className="muted">Etapa</span><span>{STAGE[c.stage] ?? c.stage}</span></div>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13 }}><span className="muted">Atiende</span><span>{c.mode === "human" ? "Una persona" : "Flux"}</span></div>
          </div>
          <ChatKpis messages={detail.messages} ansSecs={detail.ansSecs} />
          <div>
            <h2 style={{ fontSize: 14, marginBottom: 6 }}>Respuestas filtro</h2>
            {c.answers.length === 0 ? <p className="small muted" style={{ margin: 0 }}>Flux las irá registrando mientras conversa.</p> :
              c.answers.map((a, i) => <div key={i} style={{ padding: "10px 0", borderBottom: "1px solid var(--line)" }}><div className="small muted">{a.q}</div><div style={{ fontSize: 13 }}>{a.a}</div></div>)}
          </div>
          {isTest && <button className="btn ghost" onClick={removeTest}><Icon name="trash" size={16} />Borrar chat de prueba</button>}
        </aside>
      )}
    </main>
  );
}
