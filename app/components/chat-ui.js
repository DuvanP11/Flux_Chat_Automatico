"use client";
import { useEffect, useRef, useState } from "react";
import { Icon } from "./Icon";

const HUES = ["#22d3ee", "#a855f7", "#2dd4bf", "#f59e0b", "#67b7ff", "#f472b6"];
export const initials = (n) => String(n || "?").trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
export function Avatar({ id, name, size = 48 }) {
  const h = HUES[Number(id) % HUES.length];
  return <div className="avatar" aria-hidden="true" style={{ width: size, height: size, fontSize: Math.round(size / 2.8), background: h + "26", borderColor: h }}>{initials(name)}</div>;
}
export const toDate = (s) => (s ? new Date(String(s).replace(" ", "T") + (String(s).endsWith("Z") ? "" : "Z")) : null);
export function shortTime(s) {
  const d = toDate(s); if (!d) return "";
  const now = new Date();
  return d.toDateString() === now.toDateString() ? d.toLocaleTimeString("es-CO", { hour: "2-digit", minute: "2-digit" }) : d.toLocaleDateString("es-CO", { day: "2-digit", month: "short" });
}
export const STAGE = { saludo: "Saludo", filtro: "Sondeo", presentacion: "Propuesta", cierre: "Cierre" };
export function tagOf(c) {
  if (c.status === "no_interesado") return ["No interesado", "no"];
  if (c.status === "ganado" && c.mode !== "human") return ["Venta cerrada", "won"];
  if (c.status === "interesado") return ["Pasó a un asesor", "human"];
  if (c.mode === "human") return ["Atiende una persona", "human"];
  if (c.status === "nuevo") return ["Nuevo", "flux"];
  return ["Flux atendiendo", "flux"];
}
const SOURCE = { cola: "fila de espera", ia: "IA", faq: "pregunta frecuente", guion: "guion", sistema: "automático" };

const metaOf = (m) => { if (m.meta && typeof m.meta === "object") return m.meta; try { return JSON.parse(m.meta || "{}") || {}; } catch { return {}; } };
const fmtClock = (s) => { s = Math.max(0, Math.round(Number(s) || 0)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
export const fmtSize = (b) => (b >= 1048576 ? `${(b / 1048576).toFixed(1).replace(".", ",")} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
const ext = (name, mime) => (String(name || "").match(/\.([a-z0-9]{1,5})$/i)?.[1] || String(mime || "").split("/")[1] || "archivo").toUpperCase().slice(0, 5);

/** Nota de voz al estilo WhatsApp: reproducir, barra de avance y duración. */
function AudioMsg({ src, duration }) {
  const a = useRef(null);
  const [playing, setPlaying] = useState(false), [t, setT] = useState(0), [d, setD] = useState(Number(duration) || 0), [rate, setRate] = useState(1);
  useEffect(() => {
    const el = a.current; if (!el) return;
    const upd = () => { setT(el.currentTime); if (Number.isFinite(el.duration) && el.duration > 0) setD(el.duration); };
    const end = () => { setPlaying(false); setT(0); };
    el.addEventListener("timeupdate", upd); el.addEventListener("loadedmetadata", upd); el.addEventListener("ended", end); el.addEventListener("pause", () => setPlaying(false)); el.addEventListener("play", () => setPlaying(true));
    return () => { el.removeEventListener("timeupdate", upd); el.removeEventListener("loadedmetadata", upd); el.removeEventListener("ended", end); };
  }, []);
  const toggle = () => { const el = a.current; if (!el) return; if (el.paused) { document.querySelectorAll("audio").forEach((x) => x !== el && x.pause()); el.play().catch(() => {}); } else el.pause(); };
  const speed = () => { const r = rate === 1 ? 1.5 : rate === 1.5 ? 2 : 1; setRate(r); if (a.current) a.current.playbackRate = r; };
  return (
    <div className="voice">
      <audio ref={a} src={src} preload="metadata" />
      <button type="button" className="voice-play" onClick={toggle} aria-label={playing ? "Pausar audio" : "Reproducir audio"}><Icon name={playing ? "pause" : "play"} size={18} /></button>
      <input type="range" className="voice-bar" min={0} max={d || 1} step={0.1} value={Math.min(t, d || 1)} aria-label="Avance del audio"
        onChange={(e) => { if (a.current) { a.current.currentTime = Number(e.target.value); setT(Number(e.target.value)); } }} style={{ "--p": `${d ? (t / d) * 100 : 0}%` }} />
      <span className="voice-time">{fmtClock(playing || t ? t : d)}</span>
      <button type="button" className="voice-rate" onClick={speed} aria-label="Velocidad de reproducción">{rate}×</button>
    </div>
  );
}

// Mapa con mosaicos de OpenStreetMap (sin claves ni librerías): 3 × 2 mosaicos centrados en el punto.
const TILE = 256, Z = 15;
function MapView({ lat, lng }) {
  const n = 2 ** Z, x = ((lng + 180) / 360) * n, r = (lat * Math.PI) / 180, y = ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n;
  const W = 280, H = 150, px = x * TILE, py = y * TILE, left = px - W / 2, top = py - H / 2;
  const tiles = [];
  for (let tx = Math.floor(left / TILE); tx <= Math.floor((left + W) / TILE); tx++)
    for (let ty = Math.floor(top / TILE); ty <= Math.floor((top + H) / TILE); ty++)
      if (ty >= 0 && ty < n) tiles.push({ tx: ((tx % n) + n) % n, ty, l: tx * TILE - left, t: ty * TILE - top });
  return (
    <div className="map" style={{ width: W, height: H }}>
      {tiles.map((t) => <img key={`${t.tx}-${t.ty}`} alt="" draggable={false} referrerPolicy="strict-origin-when-cross-origin" src={`https://tile.openstreetmap.org/${Z}/${t.tx}/${t.ty}.png`} style={{ left: t.l, top: t.t }} />)}
      <span className="map-pin"><Icon name="pin" size={30} /></span>
      <span className="map-osm">© OpenStreetMap</span>
    </div>
  );
}

function ago(iso) {
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  return s < 45 ? "hace un momento" : s < 3600 ? `hace ${Math.round(s / 60)} min` : `hace ${Math.round(s / 3600)} h`;
}
function LocationMsg({ m, meta, onStopLive, sharing }) {
  const live = m.type === "live_location", active = live && meta.live && Date.parse(meta.until) > Date.now();
  const gmaps = `https://www.google.com/maps/search/?api=1&query=${meta.lat},${meta.lng}`;
  return (
    <div className="loc">
      <a href={gmaps} target="_blank" rel="noopener noreferrer" aria-label="Abrir la ubicación en Google Maps"><MapView lat={meta.lat} lng={meta.lng} /></a>
      <div className="loc-info">
        {live ? (
          <>
            <b className={active ? "live-on" : ""}><Icon name="live" size={16} />{active ? "Ubicación en tiempo real" : "Ubicación en tiempo real finalizada"}</b>
            <span className="small muted">{active ? `Hasta las ${new Date(meta.until).toLocaleTimeString("es-CO", { hour: "2-digit", minute: "2-digit" })} · actualizada ${ago(meta.updated_at)}` : `Última posición ${meta.updated_at ? ago(meta.updated_at) : ""}`}</span>
            {active && sharing && <button type="button" className="btn sm loc-stop" onClick={() => onStopLive?.(m)}>Dejar de compartir</button>}
          </>
        ) : (
          <>
            <b><Icon name="pin" size={16} />{meta.name || "Ubicación"}</b>
            <span className="small muted">{meta.address || `${meta.lat.toFixed(5)}, ${meta.lng.toFixed(5)}`}{meta.accuracy ? ` · precisión ${meta.accuracy} m` : ""}</span>
          </>
        )}
      </div>
    </div>
  );
}

function MediaContent({ m, meta, onStopLive, sharing }) {
  if (m.type === "location" || m.type === "live_location") return Number.isFinite(meta.lat) ? <LocationMsg m={m} meta={meta} onStopLive={onStopLive} sharing={sharing} /> : null;
  if (!m.media_id) return <div className="small muted">{meta.missing ? "No se pudo descargar el archivo de WhatsApp." : "Archivo no disponible."}</div>;
  const src = `/api/media/${m.media_id}`;
  if (m.type === "audio") return <AudioMsg src={src} duration={meta.duration} />;
  if (m.type === "image") return <a href={src} target="_blank" rel="noopener" className="media-img"><img src={src} alt={m.text || "Foto"} loading="lazy" /></a>;
  if (m.type === "video") return <video className="media-video" src={src} controls preload="metadata" playsInline />;
  return (
    <a className="docmsg" href={`${src}?dl=1`} download={meta.name || undefined}>
      <span className="docmsg-ico"><Icon name="doc" size={22} /><small>{ext(meta.name, meta.mime)}</small></span>
      <span className="docmsg-name"><b className="ellipsis">{meta.name || "Documento"}</b><span className="small muted">{[meta.size && fmtSize(meta.size), ext(meta.name, meta.mime)].filter(Boolean).join(" · ")}</span></span>
      <Icon name="download" size={18} />
    </a>
  );
}

// Chulos de entrega, como en WhatsApp.
const TICK = { sent: "Enviado", delivered: "Entregado", read: "Leído", failed: "No se pudo enviar", pending: "Enviando…" };
export function Tick({ status }) {
  const label = TICK[status] ?? TICK.sent;
  if (status === "failed") return <span className="tick failed" title={label} aria-label={label} role="img"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><circle cx="12" cy="12" r="9" /><path d="M12 7.5v5.5M12 16.5v.01" /></svg></span>;
  if (status === "pending") return <span className="tick pending" title={label} aria-label={label} role="img"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></svg></span>;
  const double = status === "delivered" || status === "read";
  return (
    <span className={`tick ${status === "read" ? "read" : double ? "delivered" : "sent"}`} title={label} aria-label={label} role="img">
      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth={double ? 2.2 : 2.4} strokeLinecap="round" strokeLinejoin="round">
        {double ? <><path d="M2 13l4 4L16 7" /><path d="M8 13l4 4L22 7" /></> : <path d="M5 13l4 4L19 7" />}
      </svg>
    </span>
  );
}

/** onPick: si se da, los botones de respuesta rápida de Flux se pueden tocar (en los chats de prueba, como el cliente). */
export function Bubble({ m, children, onStopLive, sharing, tick, onPick }) {
  const out = m.role !== "client";
  const meta = metaOf(m), type = m.type || "text";
  return (
    <div className={`bubble-wrap ${out ? "out" : "in"}`}>
      <div className={`bubble ${m.role} ${type !== "text" ? `media ${type}` : ""}`}>
        {m.role === "flux" && <div className="who flux">Flux{m.source ? ` · ${SOURCE[m.source] ?? m.source}` : ""}</div>}
        {m.role === "human" && <div className="who human">Asesor</div>}
        {type !== "text" && <MediaContent m={m} meta={meta} onStopLive={onStopLive} sharing={sharing} />}
        {m.text && <div className={type !== "text" ? "caption" : undefined}>{m.text}</div>}
        <div className="time">{shortTime(m.created_at)}{out && tick && <Tick status={tick} />}</div>
      </div>
      {Array.isArray(meta.buttons) && meta.buttons.length > 0 && (
        <div className="quick-btns" role="group" aria-label="Opciones de respuesta">
          {meta.buttons.map((b) => <button key={b} type="button" className="quick-btn" disabled={!onPick} onClick={() => onPick?.(b)} title={onPick ? "Responder como el cliente" : "El cliente lo ve como un botón en WhatsApp"}>{b}</button>)}
        </div>
      )}
      {children}
    </div>
  );
}

export async function api(url, opts = {}) {
  const form = typeof FormData !== "undefined" && opts.body instanceof FormData; // archivos: el navegador arma el multipart
  const res = await fetch(url, { ...opts, headers: { ...(form ? {} : { "content-type": "application/json" }), ...(opts.headers ?? {}) }, body: opts.body ? (form ? opts.body : JSON.stringify(opts.body)) : undefined, cache: "no-store" });
  if (res.status === 401) { location.assign(`/login?next=${encodeURIComponent(location.pathname)}`); throw new Error("Sesión vencida."); }
  const j = await res.json().catch(() => ({}));
  // FluxLink: si el líder desconectó a esta persona, vuelve a la pantalla de conectarse.
  if (res.status === 403 && j.revoked) { location.assign("/unirse?salio=1"); throw new Error(j.error); }
  if (!res.ok) throw Object.assign(new Error(j.error || `Error ${res.status}`), { status: res.status, data: j });
  return j;
}
