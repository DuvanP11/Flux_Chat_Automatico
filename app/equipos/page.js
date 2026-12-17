"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api } from "../components/chat-ui";
import { Icon } from "../components/Icon";
import Modal from "../components/Modal";
import QR from "../components/QR";

// Áreas típicas de una operación: un toque y quedan creadas.
const PRESETS = ["Tecnología", "Operaciones", "Atención al cliente", "Retención", "Cobros", "Fidelización", "Ventas", "Calidad"];
const isLocal = (h) => h === "localhost" || h === "127.0.0.1" || h === "[::1]";
const clock = (ms) => { const s = Math.max(0, Math.round(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };

export default function FluxLink() {
  const [d, setD] = useState(null);
  const [err, setErr] = useState("");
  const [other, setOther] = useState("");
  const [qr, setQr] = useState(null); // { team, role, minutes, link? }
  const [now, setNow] = useState(Date.now());
  const [base, setBase] = useState("");
  const [copied, setCopied] = useState(false);

  const load = useCallback(() => api("/api/equipos").then(setD).catch((e) => setErr(e.message)), []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { // mientras el QR está abierto: reloj y lista de quienes se van conectando
    if (!qr) return;
    const t = setInterval(() => setNow(Date.now()), 1000), r = setInterval(load, 4000);
    return () => { clearInterval(t); clearInterval(r); };
  }, [qr, load]);
  useEffect(() => {
    if (!d || base) return;
    // En local, el QR apunta a la IP de este computador en la red para que el celular lo pueda abrir.
    setBase(isLocal(location.hostname) && d.lan?.length ? d.lan[0] : location.origin);
  }, [d, base]);

  async function post(body) {
    setErr("");
    try { const j = await api("/api/equipos", { method: "POST", body }); await load(); return j; } catch (e) { setErr(e.message); return null; }
  }
  async function genLink(o = qr) {
    const j = await post({ action: "link", team_id: o.team.id, role: o.role, minutes: o.minutes });
    if (j) setQr({ ...o, link: j }); setCopied(false); setNow(Date.now());
  }
  function openQr(team) { const o = { team, role: "agente", minutes: 10 }; setQr(o); genLink(o); }

  if (!d) return <main className="page"><div className="page-inner"><p className="muted">{err || "Cargando FluxLink…"}</p></div></main>;
  const me = d.me;
  const url = qr?.link ? `${base}/unirse?t=${qr.link.token}` : "";
  const left = qr?.link ? qr.link.expires_at - now : 0;
  const missing = PRESETS.filter((p) => !d.teams.some((t) => t.name.toLowerCase() === p.toLowerCase()));

  return (
    <main className="page">
      <div className="page-inner" style={{ maxWidth: 1100 }}>
        <header className="fl-hero">
          <span className="fl-badge"><Icon name="qr" size={26} /></span>
          <div>
            <h1><span className="fl-brand">FluxLink</span> · Conecta tu equipo</h1>
            <p className="muted" style={{ margin: "4px 0 0", maxWidth: 720 }}>Cada área tiene su propio <b>QR único y temporal</b>. Quien lo escanea queda conectado a esa área, recibe solo los chats que le llegan a ella y nunca ve los chats de sus compañeros, salvo que se los compartan. Los líderes ven todos los chats de su área para la auditoría.</p>
          </div>
        </header>
        {err && <p className="notice bad" role="alert">{err}</p>}

        {!me.admin && (
          <section className="card fl-me">
            <div><span className="small muted">Estás conectado como</span><h2 style={{ fontSize: 18 }}>{me.name}</h2><span className="muted">{d.roles[me.role]} · {me.team_name || "sin área"}</span></div>
            <div className="fl-code"><span className="small muted">Tu ID</span><b>{me.code}</b></div>
            <Link href="/ajustes#compartir" className="btn"><Icon name="share" size={16} />Compartir con equipo o persona</Link>
          </section>
        )}

        {me.admin && (
          <section className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <h2 style={{ fontSize: 17 }}>Áreas de la operación</h2>
            {missing.length > 0 && (<>
              <p className="small muted" style={{ margin: 0 }}>Toca para crear las que uses:</p>
              <div className="chips">{missing.map((p) => <button key={p} className="chip add" onClick={() => post({ action: "create", names: [p] })}><Icon name="plus" size={13} />{p}</button>)}</div>
            </>)}
            <form className="tr-row" onSubmit={async (e) => { e.preventDefault(); if (await post({ action: "create", names: [other] })) setOther(""); }}>
              <input className="input" maxLength={40} placeholder="Otra área (p. ej. Cartera, Soporte N2…)" aria-label="Nombre de otra área" value={other} onChange={(e) => setOther(e.target.value)} />
              <button className="btn primary" disabled={!other.trim()}>Crear área</button>
            </form>
            <label className="fl-inbox">
              <span><b>Los chats nuevos de WhatsApp llegan a</b><small className="muted">Quedan en la fila del área: los toma quien responda primero.</small></span>
              <select className="select" value={d.inbox ?? ""} onChange={(e) => post({ action: "inbox", team_id: Number(e.target.value) || 0 })}>
                <option value="">Sin área (solo el administrador)</option>
                {d.teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </label>
            {d.unassigned > 0 && <p className="small muted" style={{ margin: 0 }}>{d.unassigned} chat(s) sin área: solo tú los ves. Ábrelos y usa «Transferir chat» en la ficha para enviarlos a un área. Los que Flux cierre o pase a una persona de ahora en adelante llegan solos al área que corresponde.</p>}
          </section>
        )}

        {d.teams.length === 0 && me.admin && <p className="muted">Aún no hay áreas. Crea la primera arriba y genera su QR.</p>}
        <div className="fl-grid">
          {d.teams.map((t) => {
            const canQr = me.admin || (me.leader && me.team_id === t.id);
            return (
              <section key={t.id} className="card fl-team">
                <div className="fl-team-h">
                  <span className="fl-dot" aria-hidden="true" />
                  <h3>{t.name}</h3>
                  {me.admin && <button className="icon-btn sm-ib" aria-label={`Renombrar ${t.name}`} title="Renombrar" onClick={() => { const n = prompt("Nuevo nombre del área", t.name); if (n && n.trim() !== t.name) post({ action: "rename", id: t.id, name: n }); }}><Icon name="edit" size={16} /></button>}
                  {me.admin && <button className="icon-btn sm-ib" aria-label={`Eliminar ${t.name}`} title="Eliminar área" onClick={() => { if (confirm(`¿Eliminar el área «${t.name}»? Sus personas y chats quedan sin área (tú los sigues viendo).`)) post({ action: "delete", id: t.id }); }}><Icon name="trash" size={16} /></button>}
                </div>
                <div className="fl-stats">
                  <span><b>{t.members.length}</b> personas</span><span><b>{t.chats}</b> chats</span><span><b>{t.queue}</b> en fila</span>
                  {d.inbox === t.id && <span className="tag flux">Recibe WhatsApp</span>}
                </div>
                {me.admin
                  ? <label className="field"><span className="small muted">Qué atiende (Flux lo usa para transferir solo)</span>
                      <textarea className="textarea" rows={2} maxLength={300} key={t.about ?? ""} defaultValue={t.about ?? ""} placeholder="Ej.: facturas, pagos, acuerdos de pago y paz y salvo" onBlur={(e) => { if (e.target.value.trim() !== (t.about ?? "")) post({ action: "about", id: t.id, about: e.target.value }); }} /></label>
                  : t.about && <p className="small muted" style={{ margin: 0 }}>{t.about}</p>}
                {canQr && <button className="btn primary" onClick={() => openQr(t)}><Icon name="qr" size={17} />Generar QR del área</button>}
                {(me.admin || me.leader) && (
                  <ul className="fl-members">
                    {t.members.length === 0 && <li className="small muted">Nadie conectado todavía.</li>}
                    {t.members.map((m) => (
                      <li key={m.id}>
                        <span className="fl-av" aria-hidden="true">{m.name.slice(0, 1).toUpperCase()}</span>
                        <span className="fl-mn"><b className="ellipsis">{m.name}</b><small className="muted">{m.code}</small></span>
                        {me.admin
                          ? <select className="select fl-role" aria-label={`Rol de ${m.name}`} value={m.role} onChange={(e) => post({ action: "member", id: m.id, role: e.target.value })}>{Object.entries(d.roles).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
                          : <span className="tag">{d.roles[m.role]}</span>}
                        {(me.admin || m.role === "agente") && m.id !== me.id && <button className="icon-btn sm-ib" aria-label={`Desconectar a ${m.name}`} title="Desconectar" onClick={() => { if (confirm(`¿Desconectar a ${m.name}? Sus chats vuelven a la fila del área.`)) post({ action: "remove", id: m.id }); }}><Icon name="x" size={16} /></button>}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            );
          })}
        </div>
      </div>

      {qr && (
        <Modal title={`QR de ${qr.team.name}`} icon="qr" wide onClose={() => setQr(null)}>
          <div className="fl-qr">
            <div className="fl-qr-l">
              <QR value={url || "https://fluxa-ia.com"} size={230} expired={!url || left <= 0} />
              {url && left > 0 ? <span className="fl-timer" aria-live="off">Vence en <b>{clock(left)}</b></span>
                : <button className="btn" onClick={() => genLink()}><Icon name="refresh" size={16} />{url ? "Venció · Generar otro" : "Generando…"}</button>}
            </div>
            <div className="fl-qr-r">
              <p style={{ marginTop: 0 }}>Que cada persona de <b>{qr.team.name}</b> lo escanee con la cámara del celular (o abra el enlace en su computador) y escriba su nombre. Sirve para todo el equipo mientras esté vigente; después vence solo.</p>
              <div className="tr-row">
                <label className="field" style={{ flex: 1 }}><span className="small muted">Entran como</span>
                  <select className="select" value={qr.role} onChange={(e) => { const o = { ...qr, role: e.target.value }; setQr(o); genLink(o); }}>
                    {Object.entries(d.roles).filter(([k]) => me.admin || k === "agente").map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                  </select>
                </label>
                <label className="field" style={{ flex: 1 }}><span className="small muted">Vigencia</span>
                  <select className="select" value={qr.minutes} onChange={(e) => { const o = { ...qr, minutes: Number(e.target.value) }; setQr(o); genLink(o); }}>
                    {d.minutes.map((m) => <option key={m} value={m}>{m < 60 ? `${m} minutos` : "1 hora"}</option>)}
                  </select>
                </label>
              </div>
              {d.lan?.length > 0 && isLocal(location.hostname) && (
                <label className="field"><span className="small muted">Dirección (versión local: el celular debe estar en la misma red Wi-Fi)</span>
                  <select className="select" value={base} onChange={(e) => setBase(e.target.value)}>
                    {[...d.lan, location.origin].map((o) => <option key={o} value={o}>{o}</option>)}
                  </select>
                </label>
              )}
              {url && (
                <div className="fl-link">
                  <code className="ellipsis">{url}</code>
                  <button className="btn sm" onClick={async () => { try { await navigator.clipboard.writeText(url); setCopied(true); } catch {} }}><Icon name={copied ? "check" : "copy"} size={14} />{copied ? "Copiado" : "Copiar"}</button>
                </div>
              )}
              <p className="small muted" style={{ margin: 0 }}>Conectados en {qr.team.name}: <b>{d.teams.find((t) => t.id === qr.team.id)?.members.length ?? 0}</b></p>
            </div>
          </div>
        </Modal>
      )}
    </main>
  );
}
