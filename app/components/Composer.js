"use client";
import { useEffect, useRef, useState } from "react";
import { fmtSize } from "./chat-ui";
import { Icon } from "./Icon";

// Caja para escribir al estilo WhatsApp: texto, nota de voz (micrófono), adjuntos (documentos, fotos y videos, cámara)
// y ubicación (actual o en tiempo real). El servidor acepta hasta 4 MB por archivo; las fotos se comprimen antes.
export const MAX_UPLOAD = 4 * 1024 * 1024;
const LIVE = [[15, "15 minutos"], [60, "1 hora"], [480, "8 horas"]];

// Formato de grabación: OGG/Opus o MP4 primero (los acepta WhatsApp); WebM solo si el navegador no tiene otro.
const REC_TYPES = ["audio/ogg;codecs=opus", "audio/mp4", "audio/webm;codecs=opus", "audio/webm"];
const pickRecType = () => (typeof MediaRecorder === "undefined" ? null : REC_TYPES.find((t) => MediaRecorder.isTypeSupported?.(t)) ?? "");
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/** Fotos grandes: se reducen a 1600 px y JPEG para que suban rápido (como hace WhatsApp). */
async function compressImage(file) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 900 * 1024) return file;
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const cv = document.createElement("canvas");
    cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k);
    cv.getContext("2d").drawImage(bmp, 0, 0, cv.width, cv.height);
    const blob = await new Promise((r) => cv.toBlob(r, "image/jpeg", 0.82));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" });
  } catch { return file; }
}

function getPosition() {
  return new Promise((ok, fail) => {
    if (!navigator.geolocation) return fail(new Error("Este navegador no permite compartir la ubicación."));
    navigator.geolocation.getCurrentPosition((p) => ok(p.coords), (e) => fail(new Error(e.code === 1 ? "Permite el acceso a la ubicación para compartirla." : "No se pudo obtener la ubicación.")), { enableHighAccuracy: true, timeout: 15000, maximumAge: 10000 });
  });
}

// Íconos del menú de adjuntos (con una pequeña animación al pasar el mouse).
const DocIco = () => (
  <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M7 3.75H13.5L18.25 8.5V19c0 .97-.78 1.75-1.75 1.75H7c-.97 0-1.75-.78-1.75-1.75V5.5c0-.97.78-1.75 1.75-1.75Z" stroke="#A855F7" strokeWidth="1.8" strokeLinejoin="round" />
    <path d="M13.25 3.75V8.75H18.25" stroke="#2CF2D6" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    <path className="ai-line" d="M8.5 12.5H15" stroke="#E9D5FF" strokeWidth="1.7" strokeLinecap="round" />
    <path className="ai-line" d="M8.5 16H13" stroke="#2CF2D6" strokeWidth="1.7" strokeLinecap="round" />
  </svg>
);
const MediaIco = () => (
  <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <rect x="3.5" y="4.5" width="17" height="15" rx="3.5" stroke="#2CF2D6" strokeWidth="1.8" />
    <circle className="ai-sun" cx="8.75" cy="9.25" r="1.65" fill="#A855F7" />
    <path d="M4.5 16.5l4.7-4.3c.6-.55 1.52-.52 2.08.06l2.22 2.29 2.1-1.8c.58-.5 1.44-.47 1.98.07l2.22 2.23" stroke="#F4F4F8" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
const CamIco = () => (
  <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M4 8.5c0-1.1.9-2 2-2h1.6c.55 0 1.07-.27 1.38-.72l.74-1.06c.31-.45.83-.72 1.38-.72h1.8c.55 0 1.07.27 1.38.72l.74 1.06c.31.45.83.72 1.38.72H18c1.1 0 2 .9 2 2v9c0 1.1-.9 2-2 2H6c-1.1 0-2-.9-2-2v-9Z" stroke="#E879F9" strokeWidth="1.8" strokeLinejoin="round" />
    <circle className="ai-lens" cx="12" cy="13" r="3.4" stroke="#2CF2D6" strokeWidth="1.8" />
    <circle cx="17.2" cy="9.2" r=".9" fill="#2CF2D6" />
  </svg>
);
const PinIco = () => (
  <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <g className="ai-pin">
      <path d="M12 20.5s6-5.6 6-10.7a6 6 0 0 0-12 0c0 5.1 6 10.7 6 10.7Z" stroke="#2CF2D6" strokeWidth="1.8" strokeLinejoin="round" />
      <circle cx="12" cy="9.8" r="2.3" fill="#A855F7" />
    </g>
  </svg>
);
const LiveIco = () => (
  <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <circle className="ai-ring" cx="12" cy="12" r="7.5" stroke="#2CF2D6" strokeWidth="1.5" />
    <path d="M6.8 6.8c-2.7 2.7-2.7 7.7 0 10.4M17.2 6.8c2.7 2.7 2.7 7.7 0 10.4" stroke="#8B5CF6" strokeWidth="1.8" strokeLinecap="round" />
    <circle cx="12" cy="12" r="2.8" fill="#2CF2D6" />
  </svg>
);
function Item({ tone, icon, title, sub, badge, onClick }) {
  return (
    <button type="button" role="menuitem" className={`am-item ${tone}`} onClick={onClick}>
      <span className="am-badge">{icon}</span>
      <span className="am-txt"><b>{title}</b><small>{sub}</small></span>
      {badge && <span className="am-live">{badge}</span>}
    </button>
  );
}

export default function Composer({ prefix, placeholder, busy, onText, onFile, onLocation, onError }) {
  const [text, setText] = useState("");
  const [menu, setMenu] = useState(false), [liveMenu, setLiveMenu] = useState(false);
  const [preview, setPreview] = useState(null); // { file, url, kind, caption }
  const [rec, setRec] = useState(null); // { secs }
  const [locBusy, setLocBusy] = useState(false);
  const recRef = useRef(null), docIn = useRef(null), mediaIn = useRef(null), camIn = useRef(null), menuRef = useRef(null);

  useEffect(() => {
    if (!menu) return;
    const close = (e) => { if (!menuRef.current?.contains(e.target)) { setMenu(false); setLiveMenu(false); } };
    const esc = (e) => e.key === "Escape" && (setMenu(false), setLiveMenu(false));
    document.addEventListener("pointerdown", close); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", close); document.removeEventListener("keydown", esc); };
  }, [menu]);
  useEffect(() => () => { recRef.current?.cancel(); }, []);
  useEffect(() => () => { if (preview?.url) URL.revokeObjectURL(preview.url); }, [preview]);

  const fail = (msg) => onError?.(msg);

  async function pickFiles(list, asDocument) {
    setMenu(false);
    const f = list?.[0]; if (!f) return;
    const file = asDocument ? f : await compressImage(f);
    if (file.size > MAX_UPLOAD) return fail(`«${f.name}» pesa ${fmtSize(file.size)}. El máximo por archivo es ${fmtSize(MAX_UPLOAD)}.`);
    const kind = asDocument ? "document" : file.type.startsWith("image/") ? "image" : file.type.startsWith("video/") ? "video" : file.type.startsWith("audio/") ? "audio" : "document";
    setPreview({ file, kind, caption: "", url: kind === "image" || kind === "video" ? URL.createObjectURL(file) : null });
  }
  async function sendPreview(e) {
    e?.preventDefault();
    const p = preview; if (!p) return;
    setPreview(null);
    await onFile(p.file, { caption: p.caption.trim(), kind: p.kind === "document" ? "document" : undefined });
  }

  // ── Nota de voz ──
  async function startRec() {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") return fail("Este navegador no permite grabar audio.");
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
    catch (e) { return fail(e?.name === "NotAllowedError" ? "Permite el acceso al micrófono para grabar notas de voz." : "No se encontró un micrófono."); }
    const type = pickRecType();
    const mr = new MediaRecorder(stream, type ? { mimeType: type, audioBitsPerSecond: 32000 } : undefined);
    const chunks = [], t0 = Date.now();
    let cancelled = false, timer = null;
    const stopAll = () => { clearInterval(timer); stream.getTracks().forEach((t) => t.stop()); recRef.current = null; setRec(null); };
    mr.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    mr.onstop = async () => {
      const secs = (Date.now() - t0) / 1000;
      stopAll();
      if (cancelled || secs < 0.8) return;
      const mime = (mr.mimeType || type || "audio/webm").split(";")[0];
      const blob = new Blob(chunks, { type: mime });
      if (blob.size > MAX_UPLOAD) return fail("La nota de voz es demasiado larga (máximo 4 MB).");
      const extn = mime.includes("ogg") ? "ogg" : mime.includes("mp4") ? "m4a" : "webm";
      await onFile(new File([blob], `nota-de-voz-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.${extn}`, { type: mime }), { duration: Math.round(secs), voice: true });
    };
    recRef.current = { stop: () => mr.state !== "inactive" && mr.stop(), cancel: () => { cancelled = true; if (mr.state !== "inactive") mr.stop(); else stopAll(); } };
    mr.start(250);
    setRec({ secs: 0 });
    timer = setInterval(() => {
      const s = (Date.now() - t0) / 1000;
      setRec({ secs: s });
      if (s >= 15 * 60) recRef.current?.stop(); // tope de 15 min (como WhatsApp)
    }, 250);
  }

  // ── Ubicación ──
  async function shareLocation(minutes) {
    setMenu(false); setLiveMenu(false); setLocBusy(true);
    try {
      const c = await getPosition();
      await onLocation({ type: minutes ? "live_location" : "location", lat: c.latitude, lng: c.longitude, accuracy: c.accuracy, minutes });
    } catch (e) { fail(e.message); }
    finally { setLocBusy(false); }
  }

  function submit(e) {
    e.preventDefault();
    const t = text.trim(); if (!t) return;
    setText("");
    Promise.resolve(onText(t)).then((ok) => { if (ok === false) setText(t); });
  }

  if (rec) return (
    <div className="composer rec" role="group" aria-label="Grabando nota de voz">
      <button type="button" className="icon-btn" onClick={() => recRef.current?.cancel()} aria-label="Cancelar grabación" title="Cancelar"><Icon name="trash" size={20} /></button>
      <div className="rec-box"><span className="rec-dot" aria-hidden="true" /><span className="rec-time" aria-live="off">{clock(rec.secs)}</span><span className="muted small">Grabando nota de voz…</span><span className="rec-wave" aria-hidden="true">{Array.from({ length: 24 }, (_, i) => <i key={i} style={{ animationDelay: `${(i % 8) * 0.09}s` }} />)}</span></div>
      <button type="button" className="send" onClick={() => recRef.current?.stop()} aria-label="Enviar nota de voz" title="Enviar"><Icon name="send" size={20} /></button>
    </div>
  );

  return (
    <>
      {preview && (
        <form className="attach-preview" onSubmit={sendPreview} aria-label="Vista previa del archivo">
          <div className="attach-head"><b>{preview.kind === "document" ? "Enviar documento" : preview.kind === "video" ? "Enviar video" : preview.kind === "audio" ? "Enviar audio" : "Enviar foto"}</b>
            <button type="button" className="icon-btn" onClick={() => setPreview(null)} aria-label="Descartar"><Icon name="x" size={20} /></button></div>
          <div className="attach-body">
            {preview.kind === "image" && <img src={preview.url} alt="Vista previa" />}
            {preview.kind === "video" && <video src={preview.url} controls playsInline />}
            {(preview.kind === "document" || preview.kind === "audio") && <div className="attach-doc"><Icon name="doc" size={40} /><b>{preview.file.name}</b><span className="small muted">{fmtSize(preview.file.size)}</span></div>}
          </div>
          <div className="attach-foot">
            {preview.kind !== "audio" && <label className="box"><input autoFocus aria-label="Comentario" placeholder="Añade un comentario…" value={preview.caption} maxLength={1000} onChange={(e) => setPreview({ ...preview, caption: e.target.value })} /></label>}
            <span className="small muted">{fmtSize(preview.file.size)}</span>
            <button className="send" aria-label="Enviar archivo" disabled={busy}><Icon name="send" size={20} /></button>
          </div>
        </form>
      )}
      <form className="composer" onSubmit={submit}>
        {prefix}
        <div className="attach" ref={menuRef}>
          <button type="button" className="icon-btn" aria-label="Adjuntar" title="Adjuntar" aria-expanded={menu} aria-haspopup="menu" onClick={() => { setMenu(!menu); setLiveMenu(false); }} disabled={busy || locBusy}><Icon name="clip" size={22} /></button>
          {menu && (
            <div className="attach-menu" role="menu" aria-label="Adjuntar">
              {!liveMenu ? (<>
                <div className="am-head"><span>Compartir en FluxChat</span><i aria-hidden="true" /></div>
                <Item tone="doc" icon={<DocIco />} title="Documento" sub="PDF, hojas de cálculo y archivos" onClick={() => { setMenu(false); docIn.current?.click(); }} />
                <Item tone="media" icon={<MediaIco />} title="Fotos y videos" sub="Galería de fotos y videos" onClick={() => { setMenu(false); mediaIn.current?.click(); }} />
                <Item tone="cam" icon={<CamIco />} title="Cámara" sub="Tomar una foto al instante" onClick={() => { setMenu(false); camIn.current?.click(); }} />
                <div className="am-sep" role="separator" />
                <Item tone="loc" icon={<PinIco />} title="Ubicación actual" sub="Enviar el punto exacto en el mapa" onClick={() => shareLocation(0)} />
                <Item tone="live" icon={<LiveIco />} title="Ubicación en tiempo real" sub="Compartir el recorrido en vivo" badge="LIVE" onClick={() => setLiveMenu(true)} />
              </>) : (<>
                <div className="am-head"><button type="button" className="am-back" onClick={() => setLiveMenu(false)} aria-label="Atrás"><Icon name="back" size={16} /></button><span>Tiempo real durante…</span><i aria-hidden="true" /></div>
                {LIVE.map(([m, l]) => <Item key={m} tone="live" icon={<Icon name="clock" size={19} />} title={l} sub={m === 15 ? "Ideal para una entrega cercana" : m === 60 ? "Un desplazamiento o una visita" : "Toda la jornada"} onClick={() => shareLocation(m)} />)}
                <p className="am-note">La posición se actualiza mientras esta ventana siga abierta.</p>
              </>)}
            </div>
          )}
          <input ref={docIn} type="file" hidden onChange={(e) => { pickFiles(e.target.files, true); e.target.value = ""; }} />
          <input ref={mediaIn} type="file" hidden accept="image/*,video/*" onChange={(e) => { pickFiles(e.target.files, false); e.target.value = ""; }} />
          <input ref={camIn} type="file" hidden accept="image/*" capture="environment" onChange={(e) => { pickFiles(e.target.files, false); e.target.value = ""; }} />
        </div>
        <label className="box"><input aria-label="Mensaje" value={text} onChange={(e) => setText(e.target.value)} placeholder={locBusy ? "Obteniendo ubicación…" : placeholder} /></label>
        {text.trim()
          ? <button className="send" aria-label="Enviar" disabled={busy}><Icon name="send" size={20} /></button>
          : <button type="button" className="send" aria-label="Grabar nota de voz" title="Grabar nota de voz" disabled={busy} onClick={startRec}><Icon name="mic" size={21} /></button>}
      </form>
    </>
  );
}
