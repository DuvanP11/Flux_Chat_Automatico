"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, Bubble, shortTime } from "../components/chat-ui";
import { Icon } from "../components/Icon";
import { CerebroLab, CerebroPlantillas } from "../components/Cerebro";

export default function Laboratorio() {
  const [convs, setConvs] = useState([]);
  const [stats, setStats] = useState(null);
  const [status, setStatus] = useState(null);
  const [cur, setCur] = useState(null);
  const [name, setName] = useState("Panadería La Espiga"), [company, setCompany] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(null);
  const [fixing, setFixing] = useState(null);
  const [fix, setFix] = useState({ reply: "", rule: "", saveFaq: true });
  const end = useRef(null);

  const loadList = useCallback(() => api("/api/lab").then((j) => { setConvs(j.convs); setStats(j.stats); }), []);
  const open = useCallback((id) => api(`/api/chats/${id}`).then(setCur), []);
  useEffect(() => { loadList(); api("/api/status").then(setStatus).catch(() => {}); }, [loadList]);
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [cur?.messages?.length, busy]);

  async function start(e) {
    e.preventDefault(); setNote(null);
    const j = await api("/api/lab", { method: "POST", body: { action: "start", name, company } });
    await open(j.conv.id); loadList();
  }
  async function send(e, picked = null) {
    e?.preventDefault();
    const t = (picked ?? text).trim(); if (!t || !cur) return;
    if (!picked) setText("");
    setBusy(true); setNote(null);
    try { await api(`/api/chats/${cur.chat.id}/messages`, { method: "POST", body: { as: "client", text: t } }); }
    catch (x) { setNote({ error: x.message }); }
    await open(cur.chat.id); setBusy(false); loadList();
  }
  async function markOk(id) { await api("/api/lab", { method: "POST", body: { action: "ok", msgId: id } }); open(cur.chat.id); loadList(); }
  async function applyFix(e) {
    e.preventDefault();
    try {
      const j = await api("/api/lab", { method: "POST", body: { action: "correct", msgId: fixing, ...fix } });
      setNote({ ok: `Corregido${j.learned?.length ? `: ${j.learned.join(" y ")}` : ""}. Flux lo aplicará desde ahora.` }); setFixing(null);
    } catch (x) { setNote({ error: x.message }); }
    open(cur.chat.id); loadList();
  }
  // Mientras Flux espera la respuesta a la encuesta del cierre (👍 / 👎 o el asesor), el chat sigue abierto.
  const closed = cur && (cur.chat.status === "interesado" || cur.chat.status === "no_interesado") && !["csat", "asesor"].includes(cur.chat.survey);
  const ai = status?.ai;

  return (
    <main className="page">
      <div className="page-inner">
        <header style={{ display: "flex", flexWrap: "wrap", gap: 16, alignItems: "flex-end", justifyContent: "space-between" }}>
          <div><h1 style={{ fontSize: 26 }}>Laboratorio</h1><p className="muted" style={{ margin: "4px 0 0", maxWidth: 680 }}>Tú haces de cliente y Flux responde exactamente como lo haría por WhatsApp. Cuando se equivoque, corrígelo: aprende para la próxima. Nada de aquí se envía a clientes reales.</p></div>
          <div className="kpis">
            <div className="kpi"><span className="small muted">Acierto de Flux</span><b>{stats?.accuracy == null ? "—" : `${stats.accuracy} %`}</b></div>
            <div className="kpi"><span className="small muted">Revisados</span><b>{(stats?.ok ?? 0) + (stats?.corrected ?? 0)}</b></div>
            <div className="kpi"><span className="small muted">Correcciones</span><b>{stats?.corrected ?? 0}</b></div>
          </div>
        </header>
        {ai && <p className={`notice ${ai.configured ? "" : "warn"}`}>{ai.configured ? `Flux razona con IA (${ai.model}). Hoy: ${ai.calls} de ${ai.cap} llamadas.` : "Flux está en modo guion: responde con las preguntas frecuentes y las preguntas filtro del Entrenador, sin IA y sin gastar tokens. Conecta una IA en Ajustes para que razone y converse con más naturalidad."}</p>}

        <div className="cols">
          <section className="card" style={{ flex: "1 1 300px", maxWidth: 380, display: "flex", flexDirection: "column", gap: 14 }}>
            <h2 style={{ fontSize: 17 }}>1. Empieza una prueba</h2>
            <form onSubmit={start} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <div className="field"><label htmlFor="l-n">Cliente de prueba</label><input id="l-n" className="input" value={name} onChange={(e) => setName(e.target.value)} required /></div>
              <div className="field"><label htmlFor="l-c">Empresa (opcional)</label><input id="l-c" className="input" value={company} onChange={(e) => setCompany(e.target.value)} /></div>
              <button className="btn primary">{cur ? "Empezar otra conversación" : "Empezar conversación"}</button>
            </form>
            {convs.length > 0 && <div><h3 style={{ fontSize: 14, marginBottom: 6 }}>Pruebas anteriores</h3>
              {convs.map((x) => <button key={x.id} className={`row ${cur?.chat.id === x.id ? "on" : ""}`} style={{ padding: "8px 10px" }} onClick={() => { setFixing(null); open(x.id); }}><div style={{ minWidth: 0 }}><div className="ellipsis" style={{ fontWeight: 500 }}>{x.name}</div><div className="small muted">{x.n} mensajes · {shortTime(x.created_at)}</div></div></button>)}</div>}
          </section>

          <section className="card" style={{ padding: 0, overflow: "hidden", display: "flex", flexDirection: "column", minHeight: 520 }}>
            <div style={{ padding: "16px 20px", borderBottom: "1px solid var(--line)" }}><h2 style={{ fontSize: 17 }}>2. Conversa y corrige</h2>{cur && <span className="small muted">{cur.chat.name}{cur.chat.company ? ` · ${cur.chat.company}` : ""}</span>}</div>
            <div className="log" role="log" style={{ background: "var(--bg)", minHeight: 360 }}>
              {!cur && <p className="muted" style={{ textAlign: "center", margin: "auto" }}>Empieza una conversación y escribe el primer mensaje como lo haría un cliente, por ejemplo: «Hola, quiero información».</p>}
              {cur?.messages.map((m, i) => (
                <Bubble key={m.id} m={m} onPick={!busy && i === cur.messages.length - 1 ? (b) => send(null, b) : undefined}>
                  {m.role === "flux" && (
                    <div style={{ display: "flex", gap: 8, marginTop: 6, flexWrap: "wrap", alignItems: "center" }}>
                      {m.status === "ok" && <span className="tag flux"><Icon name="check" size={12} /> Está bien</span>}
                      {m.status === "corrected" && <span className="tag human">Corregido</span>}
                      {m.status === "pending" && <button className="btn sm" onClick={() => markOk(m.id)}>Está bien</button>}
                      <button className="btn sm" onClick={() => { setFixing(fixing === m.id ? null : m.id); setFix({ reply: m.text, rule: "", saveFaq: true }); }}>Corregir</button>
                      {m.original && <details className="small muted"><summary style={{ cursor: "pointer" }}>Antes decía</summary>{m.original}</details>}
                    </div>)}
                  {fixing === m.id && (
                    <form onSubmit={applyFix} className="card" style={{ marginTop: 8, padding: 14, width: "min(520px, 100%)", display: "flex", flexDirection: "column", gap: 10, borderColor: "var(--hum-line)" }}>
                      <div className="field"><label htmlFor="fx-r">¿Qué debió responder Flux?</label><textarea id="fx-r" className="textarea" rows={3} value={fix.reply} onChange={(e) => setFix({ ...fix, reply: e.target.value })} /></div>
                      <div className="field"><label htmlFor="fx-l">Regla para siempre (opcional)</label><input id="fx-l" className="input" maxLength={300} placeholder="Ej.: Haz una sola pregunta por mensaje." value={fix.rule} onChange={(e) => setFix({ ...fix, rule: e.target.value })} /></div>
                      <label className="small" style={{ display: "flex", gap: 8, alignItems: "center" }}><input type="checkbox" checked={fix.saveFaq} onChange={(e) => setFix({ ...fix, saveFaq: e.target.checked })} /> Guardar como pregunta frecuente (lo que dijo el cliente → esta respuesta)</label>
                      <div style={{ display: "flex", gap: 8 }}><button className="btn primary sm">Aplicar corrección</button><button type="button" className="btn sm ghost" onClick={() => setFixing(null)}>Cancelar</button></div>
                    </form>)}
                </Bubble>
              ))}
              {busy && <span className="typing">Flux está escribiendo…</span>}
              {closed && <p className="notice" style={{ alignSelf: "center" }}>{cur.chat.status === "interesado" ? "Flux pasó la conversación a un asesor. Empieza otra para seguir probando." : "El cliente no está interesado: Flux cerró la conversación."}</p>}
              <div ref={end} />
            </div>
            {note?.ok && <p className="notice" role="status" style={{ margin: "8px 16px 0" }}>{note.ok}</p>}
            {note?.error && <p className="notice bad" role="alert" style={{ margin: "8px 16px 0" }}>{note.error}</p>}
            {cur && !closed && (
              <form className="composer" onSubmit={send}>
                <label className="box"><input aria-label="Tu mensaje como cliente" value={text} onChange={(e) => setText(e.target.value)} placeholder="Escribe como el cliente…" disabled={busy} /></label>
                <button className="send" aria-label="Enviar" disabled={busy || !text.trim()}><Icon name="send" size={20} /></button>
              </form>)}
          </section>
        </div>
        <div style={{ marginTop: 16 }}><CerebroLab /></div>
        <div style={{ marginTop: 16 }}><CerebroPlantillas /></div>
      </div>
    </main>
  );
}
