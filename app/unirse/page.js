"use client";
import { useEffect, useState } from "react";
import { Icon } from "../components/Icon";

// FluxLink: aquí llega quien escanea el QR temporal de un área.
export default function Unirse() {
  const [t, setT] = useState(null);
  const [info, setInfo] = useState(null);
  const [err, setErr] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);
  const [left, setLeft] = useState(false);

  useEffect(() => {
    const p = new URLSearchParams(location.search);
    setLeft(p.get("salio") === "1");
    const tok = p.get("t") || "";
    setT(tok);
    if (!tok) return;
    fetch(`/api/unirse?t=${encodeURIComponent(tok)}`, { cache: "no-store" }).then(async (r) => {
      const j = await r.json().catch(() => ({}));
      if (!r.ok) setErr(j.error || "Este QR no es válido."); else { setInfo(j); if (j.me) setName(j.me.name); }
    }).catch(() => setErr("No hay conexión con Flux."));
  }, []);

  async function join(e) {
    e.preventDefault(); setBusy(true); setErr("");
    try {
      const r = await fetch("/api/unirse", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ t, name }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "No se pudo conectar.");
      setDone(j);
    } catch (x) { setErr(x.message); }
    setBusy(false);
  }

  return (
    <main className="login">
      <div className="card login-card join">
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <img src="/logo.svg" alt="" width={44} height={41} />
          <div><h1 style={{ fontSize: 20 }}><span className="fl-brand">FluxLink</span></h1><span className="small muted">Conecta tu equipo a Flux</span></div>
        </div>
        {done ? (<>
          <p className="notice" style={{ margin: 0 }}>¡Listo, {done.agent.name}! Quedaste en <b>{done.team}</b>.</p>
          <div className="fl-code big"><span className="small muted">Tu ID (para que te transfieran o compartan chats)</span><b>{done.agent.code}</b></div>
          <a className="btn primary" href="/chats">Ir a mis chats</a>
        </>) : t === null ? <p className="muted">Cargando…</p> : !t ? (
          <p className="muted" style={{ margin: 0 }}>{left ? "Tu acceso a FluxLink se cerró en este dispositivo. " : ""}Para entrar, escanea el QR de tu área que te muestre tu líder o el administrador.</p>
        ) : err && !info ? (
          <p className="notice bad" style={{ margin: 0 }}>{err}</p>
        ) : !info ? <p className="muted">Verificando el QR…</p> : (
          <form onSubmit={join} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div className="join-team"><Icon name="users" size={20} /><span>Te conectarás al área <b>{info.team}</b> como <b>{info.roleName}</b>.</span></div>
            {info.me && <p className="small muted" style={{ margin: 0 }}>Este dispositivo ya está conectado como <b>{info.me.name}</b> ({info.me.team_name || "sin área"}). Si continúas, pasas a {info.team} y conservas tu ID {info.me.code}.</p>}
            <div className="field"><label htmlFor="jn">Tu nombre</label><input id="jn" className="input" autoComplete="name" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} placeholder="Nombre y apellido" autoFocus /></div>
            {err && <p className="notice bad" role="alert" style={{ margin: 0 }}>{err}</p>}
            <button className="btn primary" disabled={busy || name.trim().length < 2}>{busy ? "Conectando…" : "Conectarme"}</button>
            <p className="small muted" style={{ margin: 0 }}>{info.leader ? "Como líder verás todos los chats de tu área." : "Verás tus chats y los que lleguen a tu área. Tus compañeros no ven los tuyos, salvo que los compartas."}</p>
          </form>
        )}
      </div>
    </main>
  );
}
