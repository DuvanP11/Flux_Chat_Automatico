"use client";
// Pantallas del Cerebro Flux: mejoras y aprobaciones (Laboratorio), conocimiento (Entrenador), empresas y autonomía (Ajustes).
import { useCallback, useEffect, useState } from "react";
import { api } from "./chat-ui";

function useCerebro() {
  const [d, setD] = useState(null), [err, setErr] = useState(null);
  const load = useCallback(() => api("/api/cerebro").then(setD).catch((e) => setErr(e.message)), []);
  useEffect(() => { load(); }, [load]);
  const act = async (body) => { setErr(null); try { const j = await api("/api/cerebro", { method: "POST", body }); await load(); return j; } catch (e) { setErr(e.message); return null; } };
  return { d, err, act, load };
}
const Err = ({ err }) => err ? <p className="small" role="alert" style={{ color: "var(--danger, #e5484d)", margin: 0 }}>{err}</p> : null;
const card = { padding: 16, display: "grid", gap: 10 };

/** Laboratorio: preguntas que Flux no supo responder (o que respondió la IA) para aprobar, y acciones por aprobar. */
export function CerebroLab() {
  const { d, err, act } = useCerebro();
  const [answers, setAnswers] = useState({});
  if (!d) return <Err err={err} />;
  return (
    <section className="card" style={card}>
      <h2 style={{ fontSize: 16, margin: 0 }}>Mejoras para aprobar <span className="muted small">· {d.improvements.length}</span></h2>
      <p className="small muted" style={{ margin: 0 }}>Preguntas reales que el conocimiento aprobado no respondía. Al aprobar, la respuesta queda como pregunta frecuente y Flux la usa sin gastar IA. Los datos nunca se agregan solos.</p>
      {d.improvements.length === 0 && <p className="small muted" style={{ margin: 0 }}>No hay mejoras pendientes.</p>}
      {d.improvements.map((it) => (
        <div key={it.id} style={{ borderTop: "1px solid var(--line)", paddingTop: 10, display: "grid", gap: 6 }}>
          <div style={{ fontSize: 14 }}><b>«{it.question}»</b> <span className="muted small">· {it.hits} {it.hits === 1 ? "vez" : "veces"} · {it.kind === "asesor" ? "la respondió un asesor" : it.kind === "ia" ? "la respondió la IA" : "sin respuesta"}</span></div>
          <textarea className="input" rows={2} placeholder="Respuesta aprobada…" value={answers[it.id] ?? it.suggestion ?? ""} onChange={(e) => setAnswers({ ...answers, [it.id]: e.target.value })} />
          <div style={{ display: "flex", gap: 8 }}>
            <button className="btn sm primary" onClick={() => act({ action: "improve", id: it.id, decision: "aprobar", answer: answers[it.id] ?? it.suggestion })}>Aprobar</button>
            <button className="btn sm ghost" onClick={() => act({ action: "improve", id: it.id, decision: "descartar" })}>Descartar</button>
          </div>
        </div>
      ))}
      {d.pending.length > 0 && <>
        <h2 style={{ fontSize: 16, margin: "8px 0 0" }}>Acciones por aprobar</h2>
        {d.pending.map((r) => (
          <div key={r.id} style={{ borderTop: "1px solid var(--line)", paddingTop: 10, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <span style={{ fontSize: 14, flex: 1 }}><b>{r.tool}</b> {r.args} <span className="muted small">· {r.conv_name}</span></span>
            <button className="btn sm primary" onClick={() => act({ action: "tool", id: r.id, approve: true })}>Aprobar</button>
            <button className="btn sm ghost" onClick={() => act({ action: "tool", id: r.id, approve: false })}>Rechazar</button>
          </div>
        ))}
      </>}
      <Err err={err} />
    </section>
  );
}

/** Laboratorio: plantillas que Flux va aprendiendo, con qué tanto cierran. */
export function CerebroPlantillas() {
  const { d, err, act } = useCerebro();
  const [only, setOnly] = useState(true);
  if (!d) return <Err err={err} />;
  const learned = d.templates.filter((t) => t.source !== "fabrica"), list = only ? learned : d.templates;
  return (
    <section className="card" style={card}>
      <h2 style={{ fontSize: 16, margin: 0 }}>Plantillas que Flux ha aprendido <span className="muted small">· {learned.length}</span></h2>
      <p className="small muted" style={{ margin: 0 }}>Frases que Flux usa sin gastar IA. Las aprende de las conversaciones y prefiere las que más terminan en venta. Pausa las que no te gusten: no vuelven a aparecer solas.</p>
      <label className="small" style={{ display: "flex", gap: 8, alignItems: "center" }}><input type="checkbox" checked={!only} onChange={(e) => setOnly(!e.target.checked)} /> Mostrar también las de fábrica</label>
      {list.length === 0 && <p className="small muted" style={{ margin: 0 }}>Todavía no hay: aparecen a medida que Flux conversa con IA.</p>}
      {list.map((t) => (
        <div key={t.id} style={{ borderTop: "1px solid var(--line)", paddingTop: 8, display: "flex", gap: 8, alignItems: "start" }}>
          <div style={{ flex: 1, opacity: t.active ? 1 : 0.5 }}><span style={{ fontSize: 14 }}>{t.text}</span><div className="small muted">{t.label} · usada en {t.uses} {t.uses === 1 ? "chat" : "chats"} · {t.wins} {t.wins === 1 ? "venta" : "ventas"}</div></div>
          <button className="btn sm ghost" onClick={() => act({ action: "tpl", id: t.id, active: !t.active })}>{t.active ? "Pausar" : "Activar"}</button>
        </div>
      ))}
      <Err err={err} />
    </section>
  );
}

/** Entrenador: documentos, políticas y precios aprobados (además de las preguntas frecuentes). */
export function CerebroKnowledge() {
  const { d, err, act } = useCerebro();
  const empty = { kind: "info", title: "", text: "" };
  const [f, setF] = useState(empty);
  if (!d) return <Err err={err} />;
  const label = { info: "Información", politica: "Política", precio: "Precio aprobado", producto: "Producto", documento: "Documento" };
  return (
    <section className="card" style={card}>
      <h2 style={{ fontSize: 16, margin: 0 }}>Conocimiento aprobado</h2>
      <p className="small muted" style={{ margin: 0 }}>Documentos, políticas y precios que Flux puede citar. Busca por palabras (con sinónimos y errores de ortografía){d.embeddings ? ` y por significado (${d.embeddings})` : ""}. Cada respuesta guarda de qué fuente salió.</p>
      <form onSubmit={async (e) => { e.preventDefault(); if (await act({ action: f.id ? "kb_update" : "kb_add", ...f })) setF(empty); }} style={{ display: "grid", gap: 6 }}>
        <div style={{ display: "flex", gap: 6 }}>
          <select className="input" style={{ maxWidth: 170 }} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>{d.kinds.map((k) => <option key={k} value={k}>{label[k]}</option>)}</select>
          <input className="input" placeholder="Título (p. ej. Política de envíos)" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
        </div>
        <textarea className="input" rows={4} placeholder="Contenido…" value={f.text} onChange={(e) => setF({ ...f, text: e.target.value })} />
        <div style={{ display: "flex", gap: 8 }}><button className="btn sm primary">{f.id ? "Guardar" : "Agregar"}</button>{f.id && <button type="button" className="btn sm ghost" onClick={() => setF(empty)}>Cancelar</button>}</div>
      </form>
      {d.knowledge.map((k) => (
        <div key={k.id} style={{ borderTop: "1px solid var(--line)", paddingTop: 8, display: "flex", gap: 8, alignItems: "start" }}>
          <div style={{ flex: 1, opacity: k.active ? 1 : 0.5 }}><b style={{ fontSize: 14 }}>{k.title}</b> <span className="muted small">· {label[k.kind] ?? k.kind}</span><div className="small muted" style={{ whiteSpace: "pre-wrap" }}>{k.text.slice(0, 220)}{k.text.length > 220 ? "…" : ""}</div></div>
          <button className="btn sm ghost" onClick={() => setF(k)}>Editar</button>
          <button className="btn sm ghost" onClick={() => act({ action: "kb_update", ...k, active: !k.active })}>{k.active ? "Pausar" : "Activar"}</button>
          <button className="btn sm ghost" onClick={() => confirm("¿Borrar este conocimiento?") && act({ action: "kb_delete", id: k.id })}>Borrar</button>
        </div>
      ))}
      <Err err={err} />
    </section>
  );
}

/** Ajustes: empresas (aisladas entre sí), cerebro, autonomía por herramienta, interruptor de IA y tope. */
export function CerebroAjustes() {
  const { d, err, act } = useCerebro();
  const [name, setName] = useState(""), [wa, setWa] = useState(null);
  if (!d) return <Err err={err} />;
  const a = d.settings.autonomy, levelName = { off: "Apagada", sugerir: "Solo sugerir", aprobar: "Pedir aprobación", auto: "Automática" };
  const isAdmin = d.companies.length > 0;
  return (
    <section className="card" style={card}>
      <h2 style={{ fontSize: 16, margin: 0 }}>Cerebro Flux · {d.company?.name}</h2>
      {isAdmin && <>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <span className="small muted">Empresa:</span>
          <select className="input" style={{ maxWidth: 240 }} value={d.company?.id} onChange={async (e) => { if (await act({ action: "company_switch", id: Number(e.target.value) })) location.reload(); }}>
            {d.companies.filter((c) => c.active).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <form onSubmit={async (e) => { e.preventDefault(); if (await act({ action: "company_add", name })) setName(""); }} style={{ display: "flex", gap: 6 }}>
            <input className="input" placeholder="Nueva empresa" value={name} onChange={(e) => setName(e.target.value)} />
            <button className="btn sm">Crear</button>
          </form>
        </div>
        <p className="small muted" style={{ margin: 0 }}>Cada empresa tiene sus propios chats, entrenamiento, conocimiento, equipos, memoria y ajustes; nada se cruza entre empresas.</p>
        <form onSubmit={(e) => { e.preventDefault(); act({ action: "company_update", id: d.company.id, wa_phone_id: wa ?? d.company.wa_phone_id ?? "" }); }} style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
          <span className="small muted">ID del número de WhatsApp de esta empresa:</span>
          <input className="input" style={{ maxWidth: 220 }} placeholder={d.company?.id === 1 ? "el de las variables de entorno" : "phone_number_id de Meta"} value={wa ?? d.company?.wa_phone_id ?? ""} onChange={(e) => setWa(e.target.value)} />
          <button className="btn sm">Guardar</button>
        </form>
      </>}
      <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 14 }}>
        <input type="checkbox" checked={d.settings.brain} disabled={!isAdmin} onChange={(e) => act({ action: "settings", brain: e.target.checked })} />
        Usar el Cerebro Flux (comprensión propia, memoria y conocimiento). Si se apaga, Flux vuelve al guion de antes.
      </label>
      <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 14 }}>
        <input type="checkbox" checked={a.ai_off} disabled={!isAdmin} onChange={(e) => act({ action: "settings", autonomy: { ai_off: e.target.checked } })} />
        Apagar la IA ya (interruptor de emergencia). Flux sigue respondiendo con su razonamiento propio.
      </label>
      <div className="small muted">IA: {d.ai.configured ? `${d.ai.chain.join(" → ")} · hoy ${d.ai.calls}/${d.ai.cap} llamadas` : "sin configurar (Flux trabaja sin IA)"}</div>
      {isAdmin && <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
        <span className="small muted">Tope diario de IA para esta empresa:</span>
        <input className="input" style={{ maxWidth: 110 }} type="number" min="0" defaultValue={d.settings.ai_cap ?? ""} placeholder={String(d.ai.cap)} onBlur={(e) => act({ action: "settings", ai_cap: e.target.value === "" ? null : Number(e.target.value) })} />
      </div>}
      {isAdmin && <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
        <span className="small muted">Respuestas con IA por chat (lo demás lo resuelve con plantillas):</span>
        <input className="input" style={{ maxWidth: 110 }} type="number" min="0" max="50" defaultValue={a.ai_per_conv} onBlur={(e) => e.target.value !== "" && act({ action: "settings", autonomy: { ai_per_conv: Number(e.target.value) } })} />
      </div>}
      <h3 style={{ fontSize: 14, margin: "6px 0 0" }}>Autonomía por herramienta</h3>
      {Object.entries(d.tools).map(([k, desc]) => (
        <div key={k} style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <span style={{ flex: 1, minWidth: 200, fontSize: 13 }}><b>{k}</b> <span className="muted">— {desc.split(". args")[0]}</span></span>
          <select className="input" style={{ maxWidth: 190 }} disabled={!isAdmin} value={a.tools[k]} onChange={(e) => act({ action: "settings", autonomy: { tools: { [k]: e.target.value } } })}>
            {d.levels.map((l) => <option key={l} value={l}>{levelName[l]}</option>)}
          </select>
        </div>
      ))}
      <div className="small muted">Máximo {a.max_per_conv} acciones por chat y {a.max_per_day} por día. Todas quedan registradas.</div>
      <Err err={err} />
    </section>
  );
}
