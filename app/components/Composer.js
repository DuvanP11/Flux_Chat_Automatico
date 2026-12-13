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
            <div className="attach-menu" role="menu">
              {!liveMenu ? (<>
                <button type="button" role="menuitem" onClick={() => docIn.current?.click()}><span className="am-ico doc"><Icon name="doc" size={18} /></span>Documento</button>
                <button type="button" role="menuitem" onClick={() => mediaIn.current?.click()}><span className="am-ico media"><Icon name="image" size={18} /></span>Fotos y videos</button>
                <button type="button" role="menuitem" onClick={() => camIn.current?.click()}><span className="am-ico cam"><Icon name="camera" size={18} /></span>Cámara</button>
                <button type="button" role="menuitem" onClick={() => shareLocation(0)}><span className="am-ico loc"><Icon name="pin" size={18} /></span>Ubicación actual</button>
                <button type="button" role="menuitem" onClick={() => setLiveMenu(true)}><span className="am-ico live"><Icon name="live" size={18} /></span>Ubicación en tiempo real</button>
              </>) : (<>
                <div className="am-title"><button type="button" className="icon-btn" onClick={() => setLiveMenu(false)} aria-label="Atrás"><Icon name="back" size={18} /></button>Compartir en tiempo real durante…</div>
                {LIVE.map(([m, l]) => <button key={m} type="button" role="menuitem" onClick={() => shareLocation(m)}><span className="am-ico live"><Icon name="clock" size={18} /></span>{l}</button>)}
                <p className="small muted am-note">La posición se actualiza mientras esta ventana siga abierta.</p>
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
