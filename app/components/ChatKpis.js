"use client";
import { useEffect, useState } from "react";
import { ansLabel, chatKpis, DEFAULT_ANS, fmtDur } from "@/lib/kpi.js";
import { Bars, Gauge, Legend, SERIES } from "./charts";
import { Icon } from "./Icon";

/** Ficha del chat: cuánto tardó cada respuesta (mensaje recibido → respondido) y los KPI de esta conversación. */
export default function ChatKpis({ messages, ansSecs = DEFAULT_ANS }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const k = chatKpis(messages, ansSecs, now);
  if (!k.msgsIn) return (
    <section className="ck">
      <h2 className="ck-title"><Icon name="clock" size={16} />Tiempos del chat</h2>
      <p className="small muted" style={{ margin: 0 }}>Cuando el cliente escriba, aquí verás cuánto tardó cada respuesta.</p>
    </section>
  );
  const turns = k.turns.slice(-24);
  const offset = k.turns.length - turns.length;
  const data = turns.map((t, i) => ({
    label: String(offset + i + 1),
    tip: `Mensaje ${offset + i + 1} · ${new Date(t.at).toLocaleTimeString("es-CO", { hour: "2-digit", minute: "2-digit" })}`,
    values: t.waiting ? { wait: t.secs } : { [t.by]: t.secs },
    extra: t.waiting ? "Sin responder todavía" : t.secs <= ansSecs ? "Dentro de la meta" : "Fuera de la meta",
  }));
  const series = [SERIES.flux, SERIES.human, { key: "wait", name: "Esperando", color: "var(--s-wait)" }];
  const used = series.filter((s) => turns.some((t) => (t.waiting ? "wait" : t.by) === s.key));

  return (
    <section className="ck" aria-label="KPI de este chat">
      <h2 className="ck-title"><Icon name="clock" size={16} />Tiempos del chat</h2>
      {k.waiting != null && (
        <p className={`notice ${k.breached ? "bad" : ""}`} role="status" style={{ margin: 0 }}>
          {k.breached ? "Fuera del ANS: " : "Esperando respuesta: "}el cliente lleva <b>{fmtDur(k.waiting)}</b> sin respuesta.
        </p>
      )}
      <div className="ck-grid">
        <div className="ck-stat"><span><em>TPR</em>Primera respuesta</span><b>{fmtDur(k.tpr)}</b></div>
        <div className="ck-stat"><span><em>TMR</em>Respuesta promedio</span><b>{fmtDur(k.tmr)}</b></div>
        <div className="ck-stat"><span><em>TMO</em>Duración del chat</span><b>{fmtDur(k.tmo)}</b></div>
        <div className="ck-stat"><span><em>Máx.</em>Respuesta más lenta</span><b>{fmtDur(k.max)}</b></div>
      </div>
      <div className="ck-ans">
        <div className="ck-row"><span className="muted">ANS · meta {ansLabel(ansSecs)}</span><b>{k.ans == null ? "—" : `${String(k.ans).replace(".", ",")} %`}</b></div>
        <Gauge value={k.ans} />
        <span className="small muted">{k.answered ? `${k.within} de ${k.answered} respuestas a tiempo · objetivo 80 %` : "Aún sin respuestas"}</span>
      </div>
      {data.length > 0 && (
        <div>
          <div className="ck-row"><span className="small muted">Tiempo de cada respuesta</span>{used.length > 1 && <Legend series={used} />}</div>
          <Bars data={data} series={series} height={150} time fmt={(v) => fmtDur(v)} line={{ value: ansSecs, label: `Meta ${ansLabel(ansSecs)}` }} labelEvery={turns.length > 12 ? 3 : 1}
            ariaLabel="Tiempo de respuesta de cada mensaje del cliente" />
        </div>
      )}
      <div className="ck-row small"><span className="muted">Mensajes</span><span>{k.msgsIn} del cliente · {k.msgsOut} respuestas</span></div>
      <div className="ck-row small"><span className="muted">Respondió</span><span>Flux {k.byFlux} · Asesor {k.byHuman}</span></div>
    </section>
  );
}
