"use client";
import { useEffect, useState } from "react";
import { api } from "../components/chat-ui";
import { Icon } from "../components/Icon";
import { CerebroKnowledge } from "../components/Cerebro";

const TEXT_FIELDS = [
  ["empresa", "Quiénes somos", "Qué es la empresa, a qué se dedica, dónde atiende y cómo trabaja.", 5],
  ["productos", "Productos y servicios", "Qué vendes, qué incluye cada cosa y qué no. Una línea por producto o servicio.", 7],
  ["cliente", "Cliente objetivo", "Qué negocios o personas sí convienen y cuáles no (rubro, tamaño, necesidad).", 4],
  ["tono", "Tono", "Cómo debe sonar Flux: cercano, formal, trato de «usted», emojis…", 2],
  ["evitar", "Qué evitar", "Promesas, temas o palabras que Flux nunca debe usar.", 3],
];

/** Lista editable de preguntas. */
function QList({ items, max, label, onChange }) {
  return (<>
    {items.map((p, i) => (
      <div key={i} style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <span className="muted" style={{ width: 20 }}>{i + 1}.</span>
        <input className="input" aria-label={`${label} ${i + 1}`} maxLength={200} value={p} onChange={(e) => onChange(items.map((x, j) => (j === i ? e.target.value : x)))} />
        <button className="icon-btn" aria-label={`Quitar: ${label} ${i + 1}`} onClick={() => onChange(items.filter((_, j) => j !== i))}><Icon name="trash" size={18} /></button>
      </div>
    ))}
    {items.length < max && <button className="btn" style={{ alignSelf: "flex-start" }} onClick={() => onChange([...items, ""])}><Icon name="plus" size={16} />Agregar</button>}
  </>);
}

export default function Entrenador() {
  const [t, setT] = useState(null);
  const [lessons, setLessons] = useState([]);
  const [tab, setTab] = useState("conocimiento");
  const [msg, setMsg] = useState(null);
  const [saving, setSaving] = useState(false);
  const [newLesson, setNewLesson] = useState("");

  useEffect(() => { api("/api/training").then((j) => { setT(j.training); setLessons(j.lessons); }); }, []);
  if (!t) return <main className="page"><p className="muted">Cargando…</p></main>;

  const set = (k, v) => setT({ ...t, [k]: v });
  async function save() {
    setSaving(true); setMsg(null);
    try { const j = await api("/api/training", { method: "PUT", body: t }); setT(j.training); setMsg({ ok: "Guardado. Flux ya usa esta información en todas las conversaciones." }); }
    catch (e) { setMsg({ error: e.message }); }
    setSaving(false);
  }
  const lessonAction = (body) => api("/api/training", { method: "POST", body }).then((j) => setLessons(j.lessons)).catch((e) => setMsg({ error: e.message }));
  const filled = [t.nombre, t.empresa, t.productos, t.cliente, t.tono, t.evitar].filter((x) => x?.trim()).length + (t.preguntas.length ? 1 : 0) + (t.faqs.length ? 1 : 0);

  return (
    <main className="page">
      <div className="page-inner">
        <header style={{ display: "flex", flexWrap: "wrap", gap: 16, alignItems: "flex-end", justifyContent: "space-between" }}>
          <div><h1 style={{ fontSize: 26 }}>Entrenador IA</h1><p className="muted" style={{ margin: "4px 0 0", maxWidth: 680 }}>Todo lo que escribas aquí es lo que Flux sabe al conversar. Pruébalo en el Laboratorio y corrígelo: cada corrección queda guardada y Flux la aplica desde ese momento.</p></div>
          <div className="kpis"><div className="kpi"><span className="small muted">Conocimiento completo</span><b>{filled} de 8</b></div><div className="kpi"><span className="small muted">Lecciones activas</span><b>{lessons.filter((l) => l.active).length}</b></div><div className="kpi"><span className="small muted">Preguntas frecuentes</span><b>{t.faqs.length}</b></div></div>
        </header>

        <div role="tablist" style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          {[["conocimiento", "Conocimiento"], ["guion", "Preguntas y cierre"], ["faqs", "Preguntas frecuentes"], ["lecciones", "Lecciones"]].map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={`chip ${tab === k ? "on" : ""}`} onClick={() => setTab(k)}>{l}</button>)}
        </div>
        {msg?.ok && <p className="notice" role="status">{msg.ok}</p>}
        {msg?.error && <p className="notice bad" role="alert">{msg.error}</p>}

        {tab === "conocimiento" && (
          <section className="card" style={{ display: "flex", flexDirection: "column", gap: 18 }}>
            <div className="field"><label htmlFor="f-nombre">Nombre de la empresa</label><input id="f-nombre" className="input" value={t.nombre} onChange={(e) => set("nombre", e.target.value)} maxLength={80} /></div>
            <div className="field"><label htmlFor="f-sitio">Página web</label><span className="small muted">Flux la comparte al despedirse y antes de pasar el chat a una persona. Déjala vacía si no quieres que la comparta.</span><input id="f-sitio" className="input" type="url" inputMode="url" placeholder="https://tu-empresa.com" value={t.sitio ?? ""} onChange={(e) => set("sitio", e.target.value)} maxLength={200} /></div>
            {TEXT_FIELDS.map(([k, label, help, rows]) => (
              <div className="field" key={k}><label htmlFor={`f-${k}`}>{label}</label><span className="small muted">{help}</span><textarea id={`f-${k}`} className="textarea" rows={rows} value={t[k]} onChange={(e) => set(k, e.target.value)} /></div>
            ))}
            <p className="small muted" style={{ margin: 0 }}>Escribe solo información cierta y aprobada: Flux no afirma nada que no esté aquí, y nunca da precios, plazos ni descuentos que no escribas.</p>
          </section>
        )}

        {tab === "guion" && (
          <section className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div><h2 style={{ fontSize: 17 }}>Preguntas filtro</h2><p className="small muted" style={{ margin: "4px 0 0" }}>Lo indispensable para entender al cliente. Flux las hace una por una y adapta la conversación a lo que le responden. Cuando ya entiende el caso, propone y cierra: no pasa el chat a una persona por haberlas completado.</p></div>
            {t.preguntas.map((p, i) => (
              <div key={i} style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <span className="muted" style={{ width: 20 }}>{i + 1}.</span>
                <input className="input" aria-label={`Pregunta ${i + 1}`} value={p} onChange={(e) => set("preguntas", t.preguntas.map((x, j) => (j === i ? e.target.value : x)))} />
                <button className="icon-btn" aria-label={`Quitar pregunta ${i + 1}`} onClick={() => set("preguntas", t.preguntas.filter((_, j) => j !== i))}><Icon name="trash" size={18} /></button>
              </div>
            ))}
            {t.preguntas.length < 8 && <button className="btn" style={{ alignSelf: "flex-start" }} onClick={() => set("preguntas", [...t.preguntas, ""])}><Icon name="plus" size={16} />Agregar pregunta</button>}

            <div style={{ borderTop: "1px solid var(--line)", paddingTop: 14 }}><h2 style={{ fontSize: 17 }}>Preguntas de sondeo</h2><p className="small muted" style={{ margin: "4px 0 0" }}>Lo que un buen asesor también averigua: volumen, herramientas, qué le duele, quién decide… Si el cliente ya quiere avanzar, Flux no lo frena con ellas.</p></div>
            <QList items={t.sondeo ?? []} max={8} label="Pregunta de sondeo" onChange={(v) => set("sondeo", v)} />

            <div style={{ borderTop: "1px solid var(--line)", paddingTop: 14 }}><h2 style={{ fontSize: 17 }}>Cierre</h2><p className="small muted" style={{ margin: "4px 0 0" }}>Qué propone Flux para cerrar. Cuando el cliente acepta y da los datos, la venta queda registrada y el chat pasa solo al área de Ventas.</p></div>
            <div className="field"><label htmlFor="f-cierre">Flux propone…</label><span className="small muted">Empieza con un verbo, porque Flux pregunta «¿Le gustaría…?». Por ejemplo: agendar su diagnóstico, hacer su pedido, reservar su cita.</span><input id="f-cierre" className="input" maxLength={160} placeholder="dejar registrada su solicitud" value={t.cierre ?? ""} onChange={(e) => set("cierre", e.target.value)} /></div>
            <div className="field"><span style={{ fontWeight: 500 }}>Datos que pide al cerrar</span></div>
            <QList items={t.cierre_datos ?? []} max={5} label="Dato de cierre" onChange={(v) => set("cierre_datos", v)} />
          </section>
        )}

        {tab === "faqs" && (
          <section className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div><h2 style={{ fontSize: 17 }}>Preguntas frecuentes</h2><p className="small muted" style={{ margin: "4px 0 0" }}>Respuestas aprobadas. Flux las usa tal cual, también sin IA (no gastan tokens). En «pregunta» puedes poner variantes separadas por «|», por ejemplo: <i>¿Cuánto cuesta? | precio | tarifa</i>.</p></div>
            {t.faqs.map((f, i) => (
              <div key={i} style={{ display: "flex", flexDirection: "column", gap: 8, padding: 14, borderRadius: 14, background: "var(--raised)" }}>
                <div style={{ display: "flex", gap: 8 }}><input className="input" aria-label={`Pregunta frecuente ${i + 1}`} placeholder="Pregunta del cliente (y variantes con |)" value={f.q} onChange={(e) => set("faqs", t.faqs.map((x, j) => (j === i ? { ...x, q: e.target.value } : x)))} style={{ background: "var(--panel)" }} />
                  <button className="icon-btn" aria-label={`Quitar pregunta frecuente ${i + 1}`} onClick={() => set("faqs", t.faqs.filter((_, j) => j !== i))}><Icon name="trash" size={18} /></button></div>
                <textarea className="textarea" rows={2} aria-label={`Respuesta ${i + 1}`} placeholder="Respuesta aprobada" value={f.a} onChange={(e) => set("faqs", t.faqs.map((x, j) => (j === i ? { ...x, a: e.target.value } : x)))} style={{ background: "var(--panel)" }} />
              </div>
            ))}
            <button className="btn" style={{ alignSelf: "flex-start" }} onClick={() => set("faqs", [...t.faqs, { q: "", a: "" }])}><Icon name="plus" size={16} />Agregar pregunta frecuente</button>
          </section>
        )}

        {tab === "lecciones" && (
          <section className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div><h2 style={{ fontSize: 17 }}>Lecciones aprendidas</h2><p className="small muted" style={{ margin: "4px 0 0" }}>Reglas que Flux cumple siempre cuando razona con IA. Se crean al corregirlo en el Laboratorio, o puedes escribirlas aquí.</p></div>
            <form style={{ display: "flex", gap: 8 }} onSubmit={(e) => { e.preventDefault(); if (newLesson.trim()) lessonAction({ action: "add", text: newLesson }).then(() => setNewLesson("")); }}>
              <input className="input" aria-label="Nueva lección" placeholder="Ej.: Si preguntan por precios, ofrece una llamada con un asesor." value={newLesson} onChange={(e) => setNewLesson(e.target.value)} maxLength={300} />
              <button className="btn primary">Agregar</button>
            </form>
            {lessons.length === 0 && <p className="muted small" style={{ margin: 0 }}>Aún no hay lecciones.</p>}
            {lessons.map((l) => (
              <div className="lesson" key={l.id}>
                <span className={`dot ${l.active ? "" : "off"}`} />
                <div style={{ flex: 1, minWidth: 0, opacity: l.active ? 1 : 0.6 }}>{l.text}</div>
                <button className="btn sm" onClick={() => lessonAction({ action: "toggle", id: l.id, active: !l.active })}>{l.active ? "Desactivar" : "Activar"}</button>
                <button className="icon-btn" aria-label="Borrar lección" onClick={() => lessonAction({ action: "delete", id: l.id })}><Icon name="trash" size={18} /></button>
              </div>
            ))}
          </section>
        )}

        <div style={{ margin: "16px 0" }}><CerebroKnowledge /></div>

        {tab !== "lecciones" && <div style={{ position: "sticky", bottom: 0, padding: "12px 0", background: "linear-gradient(transparent, var(--bg) 40%)" }}><button className="btn primary" onClick={save} disabled={saving}>{saving ? "Guardando…" : "Guardar cambios"}</button></div>}
      </div>
    </main>
  );
}
