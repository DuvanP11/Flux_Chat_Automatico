"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Bars, Gauge, Legend, SERIES } from "../components/charts";
import { api } from "../components/chat-ui";
import { Icon } from "../components/Icon";
import { ANS_OPTIONS, ansLabel, fmtDur } from "@/lib/kpi.js";

const RANGES = [[1, "Hoy"], [7, "7 días"], [30, "30 días"], [90, "90 días"]];
const SCOPES = [["all", "Todos"], ["real", "WhatsApp"], ["test", "Pruebas"]];
const pctTxt = (v) => (v == null ? "—" : `${String(v).replace(".", ",")} %`);
const dayLbl = (k, long) => new Date(k + "T12:00:00").toLocaleDateString("es-CO", long ? { weekday: "long", day: "numeric", month: "long" } : { day: "2-digit", month: "short" });

function Stat({ label, value, hint, abbr, tone }) {
  return (
    <div className={`kstat ${tone || ""}`}>
      <span className="kstat-l">{label}{abbr && <abbr title={hint}>{abbr}</abbr>}</span>
      <b>{value}</b>
      {hint && <small className="muted">{hint}</small>}
    </div>
  );
}

export default function KpisPage() {
  const [days, setDays] = useState(7), [scope, setScope] = useState("all");
  const [d, setD] = useState(null), [err, setErr] = useState(""), [saving, setSaving] = useState(false);
  const load = useCallback(() => api(`/api/kpis?days=${days}&scope=${scope}&tz=${new Date().getTimezoneOffset()}`).then((j) => { setD(j); setErr(""); }).catch((e) => setErr(e.message)), [days, scope]);
  useEffect(() => { load(); const t = setInterval(load, 15000); return () => clearInterval(t); }, [load]);
  async function setAns(v) { setSaving(true); try { await api("/api/kpis", { method: "POST", body: { ans: v } }); await load(); } catch (e) { setErr(e.message); } setSaving(false); }

  const t = d?.totals, ans = d?.ansSecs;
  const two = [SERIES.flux, SERIES.human];
  const daily = (d?.days ?? []).map((x) => ({ label: dayLbl(x.day), tip: dayLbl(x.day, true), values: { flux: x.fluxTurns, human: x.humanTurns }, extra: `${x.chats} chats nuevos · ${x.msgsIn} mensajes recibidos` }));
  const dailyTmr = (d?.days ?? []).map((x) => ({ label: dayLbl(x.day), tip: dayLbl(x.day, true), values: { tmr: x.tmr ?? 0 }, extra: x.turns ? `ANS ${pctTxt(x.ans)} · ${x.turns} respuestas` : "Sin respuestas" }));
  const hours = (d?.hours ?? []).map((h) => ({ label: `${h.hour}`, tip: `${String(h.hour).padStart(2, "0")}:00 – ${String(h.hour).padStart(2, "0")}:59`, values: { n: h.msgsIn } }));
  const buckets = (d?.buckets ?? []).map((b) => ({ label: b.label, values: { flux: b.flux, human: b.human } }));
  const peak = d?.hours?.reduce((a, b) => (b.msgsIn > a.msgsIn ? b : a), { hour: null, msgsIn: 0 });

  return (
    <main className="page">
      <div className="page-inner">
        <div className="k-head">
          <div>
            <h1 style={{ fontSize: 26 }}>KPI del chat center</h1>
            <p className="small muted" style={{ margin: "4px 0 0" }}>Se calculan con la hora de cada mensaje: cuándo escribió el cliente y cuándo se le respondió. Se actualiza solo.</p>
          </div>
          <div className="k-filters" role="toolbar" aria-label="Filtros">
            <div className="seg" role="group" aria-label="Periodo">{RANGES.map(([v, l]) => <button key={v} className={`chip ${days === v ? "on" : ""}`} aria-pressed={days === v} onClick={() => setDays(v)}>{l}</button>)}</div>
            <div className="seg" role="group" aria-label="Chats">{SCOPES.map(([v, l]) => <button key={v} className={`chip ${scope === v ? "on" : ""}`} aria-pressed={scope === v} onClick={() => setScope(v)}>{l}</button>)}</div>
            <label className="k-ans"><span className="small muted">Meta ANS</span>
              <select className="select" value={ans ?? 60} disabled={saving || !d} onChange={(e) => setAns(Number(e.target.value))}>{ANS_OPTIONS.map((v) => <option key={v} value={v}>{ansLabel(v)}</option>)}</select>
            </label>
          </div>
        </div>
        {err && <p className="notice bad" role="alert">{err}</p>}
        {!d ? <p className="muted">Cargando indicadores…</p> : (<>
          <section className="kgrid" aria-label="Indicadores principales">
            <Stat label="Tiempo de primera respuesta " abbr="TPR" value={fmtDur(t.tpr)} hint="Del primer mensaje del cliente a la primera respuesta" />
            <Stat label="Tiempo medio de respuesta " abbr="TMR" value={fmtDur(t.tmr)} hint={`Mediana ${fmtDur(t.median)} · ${t.turns} respuestas`} />
            <Stat label="Tiempo medio de operación " abbr="TMO" value={fmtDur(t.tmo)} hint="Duración promedio de cada conversación" />
            <div className="kstat">
              <span className="kstat-l">Nivel de servicio <abbr title="Acuerdo de nivel de servicio">ANS</abbr></span>
              <b>{pctTxt(t.ans)}</b>
              <Gauge value={t.ans} />
              <small className="muted">{t.within} de {t.turns} respondidas en menos de {ansLabel(ans)} · objetivo 80 %</small>
            </div>
            <Stat label="Chats atendidos" value={t.chats} hint={`${t.msgsIn} mensajes recibidos · ${t.msgsOut} enviados`} />
            <Stat label="Sin responder ahora" value={t.waitingNow} hint={t.breachedNow ? `${t.breachedNow} fuera del ANS (${pctTxt(t.abandon)})` : "Ninguno fuera del ANS"} tone={t.breachedNow ? "bad" : ""} />
            <Stat label="Resuelto por Flux" value={pctTxt(t.fluxShare)} hint={`${t.flux.turns} respuestas de Flux · ${t.human.turns} de asesores`} />
            <Stat label="Pasaron a un asesor" value={pctTxt(t.handoffRate)} hint={`${t.handoffs} de ${t.chats} chats`} />
            <Stat label="Ventas cerradas por Flux" value={t.won} hint={`${pctTxt(t.wonRate)} de ${t.chats} chats`} />
          </section>

          <div className="kcharts">
            <section className="card kchart">
              <div className="kchart-h"><h2>Respuestas por día</h2><Legend series={two} /></div>
              <Bars data={daily} series={two} height={210} ariaLabel="Respuestas por día, de Flux y de asesores" />
            </section>
            <section className="card kchart">
              <div className="kchart-h"><h2>Tiempo medio de respuesta por día</h2></div>
              <Bars data={dailyTmr} series={[{ key: "tmr", name: "TMR", color: "var(--s-flux)" }]} height={210} time fmt={fmtDur} line={{ value: ans, label: `Meta ${ansLabel(ans)}` }} ariaLabel="Tiempo medio de respuesta por día" />
            </section>
            <section className="card kchart">
              <div className="kchart-h"><h2>¿Qué tan rápido se responde?</h2><Legend series={two} /></div>
              <Bars data={buckets} series={two} height={210} labelEvery={1} ariaLabel="Cantidad de respuestas por rango de tiempo" />
            </section>
            <section className="card kchart">
              <div className="kchart-h"><h2>Mensajes recibidos por hora</h2>{peak?.msgsIn > 0 && <span className="small muted">Hora pico: {peak.hour}:00</span>}</div>
              <Bars data={hours} series={[{ key: "n", name: "Mensajes", color: "var(--s-flux)" }]} height={210} labelEvery={3} ariaLabel="Mensajes recibidos por hora del día" />
            </section>
          </div>

          <section className="card">
            <h2 style={{ fontSize: 17, marginBottom: 12 }}>Flux frente a asesores</h2>
            <div className="tbl-wrap"><table className="tbl">
              <thead><tr><th scope="col">Quién responde</th><th scope="col">Respuestas</th><th scope="col">TMR</th><th scope="col">ANS</th></tr></thead>
              <tbody>
                <tr><th scope="row"><i className="sw" style={{ background: "var(--s-flux)" }} />Flux</th><td>{t.flux.turns}</td><td>{fmtDur(t.flux.tmr)}</td><td>{pctTxt(t.flux.ans)}</td></tr>
                <tr><th scope="row"><i className="sw" style={{ background: "var(--s-human)" }} />Asesores</th><td>{t.human.turns}</td><td>{fmtDur(t.human.tmr)}</td><td>{pctTxt(t.human.ans)}</td></tr>
              </tbody>
            </table></div>
          </section>

          <section className="card">
            <h2 style={{ fontSize: 17, marginBottom: 12 }}>Detalle por chat</h2>
            {d.chats.length === 0 ? <p className="muted" style={{ margin: 0 }}>No hubo chats en este periodo.</p> : (
              <div className="tbl-wrap"><table className="tbl">
                <thead><tr><th scope="col">Chat</th><th scope="col">TPR</th><th scope="col">TMR</th><th scope="col">TMO</th><th scope="col">ANS</th><th scope="col">Estado</th></tr></thead>
                <tbody>{d.chats.map((c) => (
                  <tr key={c.id}>
                    <th scope="row"><Link href={`/chats?c=${c.id}`}>{c.name}</Link>{c.kind === "test" && <span className="tag" style={{ marginLeft: 6 }}>Prueba</span>}</th>
                    <td>{fmtDur(c.tpr)}</td><td>{fmtDur(c.tmr)}</td><td>{fmtDur(c.tmo)}</td><td>{pctTxt(c.ans)}</td>
                    <td>{c.waiting != null ? <span className={`tag ${c.breached ? "no" : "human"}`}>{c.breached ? "Fuera del ANS" : "Esperando"} · {fmtDur(c.waiting)}</span> : <span className="tag flux">Respondido</span>}</td>
                  </tr>))}</tbody>
              </table></div>
            )}
          </section>

          <details className="card k-help">
            <summary>¿Qué significa cada indicador?</summary>
            <dl>
              <dt>TPR · Tiempo de primera respuesta</dt><dd>Cuánto esperó el cliente desde su primer mensaje hasta la primera respuesta.</dd>
              <dt>TMR · Tiempo medio de respuesta</dt><dd>Promedio de espera en cada mensaje: desde que el cliente escribe (si manda varios seguidos, desde el primero) hasta que Flux o un asesor responde.</dd>
              <dt>TMO · Tiempo medio de operación</dt><dd>Lo que dura en promedio una conversación, del primer al último mensaje.</dd>
              <dt>ANS · Acuerdo de nivel de servicio</dt><dd>Porcentaje de respuestas enviadas dentro de la meta ({ansLabel(ans)}). Lo usual en un chat center es buscar 80 % o más.</dd>
              <dt>Sin responder</dt><dd>Clientes cuyo último mensaje sigue sin respuesta. Los que superan la meta cuentan como abandono si nadie los atiende.</dd>
            </dl>
          </details>
        </>)}
      </div>
    </main>
  );
}
