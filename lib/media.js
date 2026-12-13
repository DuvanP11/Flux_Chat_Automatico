import { one, run } from "./db.js";

// Archivos de los chats (audios, fotos, videos y documentos). Se guardan en la base de datos (SQLite o Turso) para no
// depender de un disco: en Vercel el disco se borra en cada despliegue. Vercel acepta como máximo 4,5 MB por petición,
// así que el tope por archivo es 4 MB (FLUX_MAX_UPLOAD_MB para cambiarlo donde no aplique ese límite).
export const MAX_BYTES = Math.max(1, Number(process.env.FLUX_MAX_UPLOAD_MB) || 4) * 1024 * 1024;
export const MAX_INBOUND_BYTES = 16 * 1024 * 1024; // lo que llega por WhatsApp (se descarga del servidor de Meta)

// Tipos que el navegador puede mostrar sin riesgo dentro de Flux. Todo lo demás se descarga como archivo.
const INLINE = /^(image\/(jpeg|png|webp|gif)|audio\/(ogg|mpeg|mp4|aac|webm|wav|x-m4a|amr)|video\/(mp4|webm|3gpp|quicktime)|application\/pdf)$/;
export const inlineSafe = (mime) => INLINE.test(String(mime).split(";")[0].trim());

/** Tipo de mensaje según el archivo: audio, imagen, video o documento. */
export function kindOf(mime) {
  const m = String(mime || "").toLowerCase();
  if (m.startsWith("audio/")) return "audio";
  if (/^image\/(jpeg|png|webp|gif)$/.test(m)) return "image";
  if (/^video\/(mp4|webm|3gpp|quicktime)$/.test(m)) return "video";
  return "document";
}

const toBuffer = (d) => (Buffer.isBuffer(d) ? d : d instanceof ArrayBuffer ? Buffer.from(d) : Buffer.from(d.buffer, d.byteOffset, d.byteLength));
const cleanName = (n) => String(n || "").replace(/[\u0000-\u001f\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 140) || null;

export async function saveMedia(convId, data, mime, name) {
  const buf = toBuffer(data);
  const m = String(mime || "application/octet-stream").split(";")[0].trim().toLowerCase().slice(0, 100);
  const r = await run("INSERT INTO media (conv_id, mime, name, size, data) VALUES (?, ?, ?, ?, ?)", Number(convId), m, cleanName(name), buf.length, buf);
  return { id: r.lastInsertRowid, mime: m, name: cleanName(name), size: buf.length };
}

export async function getMedia(id) {
  const r = await one("SELECT id, conv_id, mime, name, size, data FROM media WHERE id = ?", Number(id));
  return r ? { ...r, data: toBuffer(r.data) } : null;
}

export const deleteMediaOf = (convId) => run("DELETE FROM media WHERE conv_id = ?", Number(convId));

const dur = (s) => { s = Math.round(Number(s) || 0); return s > 0 ? ` (${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")})` : ""; };
/** Texto corto para la lista de chats y para el agente (no ve archivos). */
export function previewText(type, meta = {}, caption = "") {
  const c = String(caption || "").trim();
  switch (type) {
    case "audio": return `🎤 Audio${dur(meta.duration)}`;
    case "image": return c ? `📷 ${c}` : "📷 Foto";
    case "video": return c ? `🎥 ${c}` : `🎥 Video${dur(meta.duration)}`;
    case "document": return `📄 ${meta.name || "Documento"}${c ? ` · ${c}` : ""}`;
    case "location": return `📍 ${meta.name || meta.address || "Ubicación"}`;
    case "live_location": return "📍 Ubicación en tiempo real";
    default: return c;
  }
}
