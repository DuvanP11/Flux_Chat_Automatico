import { createHmac, timingSafeEqual } from "node:crypto";
import { companyId, companyWaPhone, DEFAULT_COMPANY } from "./tenant.js";

/** WhatsApp Business (Meta Cloud API). Sin las variables de entorno no envía nada. */
const GRAPH = "https://graph.facebook.com/v25.0";
export function waConfig() {
  // Cada empresa usa su propio número (Ajustes → Empresas); la empresa principal puede usar el de las variables de entorno.
  const token = process.env.WHATSAPP_TOKEN?.trim(), phoneId = companyWaPhone() || (companyId() === DEFAULT_COMPANY ? process.env.WHATSAPP_PHONE_ID?.trim() : null);
  return token && phoneId ? { token, phoneId } : null;
}
export const waStatus = () => ({ configured: !!waConfig() && !!process.env.WHATSAPP_APP_SECRET?.trim() && !!process.env.WHATSAPP_VERIFY_TOKEN?.trim() });

export async function sendText(to, body) {
  const cfg = waConfig(); if (!cfg) throw new Error("WhatsApp no está configurado.");
  const res = await fetch(`${GRAPH}/${cfg.phoneId}/messages`, {
    method: "POST", headers: { authorization: `Bearer ${cfg.token}`, "content-type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", to: String(to).replace(/\D/g, ""), type: "text", text: { body } }), signal: AbortSignal.timeout(20_000),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || !j.messages?.[0]?.id) throw new Error(`WhatsApp respondió ${res.status} (código ${j.error?.code ?? "?"}).`);
  return j.messages[0].id;
}

export function verifySignature(raw, header) {
  const secret = process.env.WHATSAPP_APP_SECRET?.trim();
  if (!secret || !header?.startsWith("sha256=")) return false;
  const good = createHmac("sha256", secret).update(raw).digest(), given = Buffer.from(header.slice(7), "hex");
  return given.length === good.length && timingSafeEqual(given, good);
}

/**
 * Mensajes entrantes del webhook: texto, botones, audios, fotos, videos, documentos, stickers y ubicaciones.
 * Los archivos llegan como un id de Meta: se descargan aparte (downloadMedia).
 */
export function parseInbound(body) {
  const out = [];
  for (const e of body?.entry ?? []) for (const ch of e?.changes ?? []) {
    const v = ch?.value; const names = Object.fromEntries((v?.contacts ?? []).map((c) => [c.wa_id, c.profile?.name]));
    for (const m of v?.messages ?? []) {
      if (!m.from || !m.id) continue;
      const base = { from: m.from, id: m.id, name: names[m.from] ?? null, phoneId: v?.metadata?.phone_number_id ?? null };
      const text = m.type === "text" ? m.text?.body : m.type === "button" ? m.button?.text : m.type === "interactive" ? (m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title) : null;
      if (text?.trim()) { out.push({ ...base, type: "text", text: text.trim().slice(0, 2000) }); continue; }
      const med = ["image", "audio", "video", "document", "sticker"].includes(m.type) ? m[m.type] : null;
      if (med?.id) {
        out.push({ ...base, type: m.type === "sticker" ? "image" : m.type, text: String(med.caption ?? "").trim().slice(0, 2000),
          media: { id: med.id, mime: med.mime_type || "application/octet-stream", filename: med.filename || null, voice: !!med.voice } });
        continue;
      }
      if (m.type === "location" && m.location) {
        const l = m.location;
        out.push({ ...base, type: "location", text: "", meta: { lat: Number(l.latitude), lng: Number(l.longitude), name: l.name || null, address: l.address || null } });
      }
    }
  }
  return out;
}

/** Confirmaciones de lectura del webhook: { id del mensaje en WhatsApp, estado: sent | delivered | read | failed }. */
export function parseStatuses(body) {
  const out = [];
  for (const e of body?.entry ?? []) for (const ch of e?.changes ?? [])
    for (const s of ch?.value?.statuses ?? [])
      if (s?.id && ["sent", "delivered", "read", "failed"].includes(s.status)) out.push({ id: String(s.id), status: s.status });
  return out;
}

async function graph(path, init = {}) {
  const cfg = waConfig(); if (!cfg) throw new Error("WhatsApp no está configurado.");
  const res = await fetch(`${GRAPH}/${path}`, { ...init, headers: { authorization: `Bearer ${cfg.token}`, ...(init.headers ?? {}) }, signal: AbortSignal.timeout(30_000) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`WhatsApp respondió ${res.status} (código ${j.error?.code ?? "?"}${j.error?.message ? `: ${j.error.message}` : ""}).`);
  return j;
}
async function sendPayload(to, payload) {
  const cfg = waConfig(); if (!cfg) throw new Error("WhatsApp no está configurado.");
  const j = await graph(`${cfg.phoneId}/messages`, { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", to: String(to).replace(/\D/g, ""), ...payload }) });
  if (!j.messages?.[0]?.id) throw new Error("WhatsApp no confirmó el envío.");
  return j.messages[0].id;
}

// Formatos que acepta WhatsApp para audio (los audios WebM de Chrome no entran: hay que grabarlos en OGG o MP4).
const WA_AUDIO = /^audio\/(aac|amr|mpeg|mp4|ogg)$/;
/** Sube el archivo a Meta y lo envía. kind: audio | image | video | document. */
export async function sendMedia(to, { kind, data, mime, name, caption }) {
  const cfg = waConfig(); if (!cfg) throw new Error("WhatsApp no está configurado.");
  const m = String(mime).split(";")[0];
  if (kind === "audio" && !WA_AUDIO.test(m)) throw new Error("WhatsApp no acepta audios en este formato. Graba desde Chrome o Edge actualizados, Firefox o Safari.");
  const form = new FormData();
  form.append("messaging_product", "whatsapp");
  form.append("type", m);
  form.append("file", new Blob([data], { type: m }), name || `archivo.${m.split("/")[1] || "bin"}`);
  const up = await graph(`${cfg.phoneId}/media`, { method: "POST", body: form });
  const obj = { id: up.id };
  if (caption && kind !== "audio") obj.caption = String(caption).slice(0, 1000);
  if (kind === "document" && name) obj.filename = name;
  return sendPayload(to, { type: kind, [kind]: obj });
}
/** Mensaje con hasta 3 botones de respuesta rápida (el cliente toca uno y llega como texto). */
export const sendButtons = (to, body, buttons) =>
  sendPayload(to, { type: "interactive", interactive: { type: "button", body: { text: String(body).slice(0, 1024) },
    action: { buttons: buttons.slice(0, 3).map((title, i) => ({ type: "reply", reply: { id: `b${i + 1}`, title: String(title).slice(0, 20) } })) } } });
export const sendLocation = (to, { lat, lng, name, address }) =>
  sendPayload(to, { type: "location", location: { latitude: lat, longitude: lng, ...(name ? { name } : {}), ...(address ? { address } : {}) } });

/** Descarga un archivo recibido por WhatsApp (primero se pide la dirección temporal y luego el contenido). */
export async function downloadMedia(mediaId, maxBytes) {
  const cfg = waConfig(); if (!cfg) throw new Error("WhatsApp no está configurado.");
  const info = await graph(encodeURIComponent(mediaId));
  if (!info.url) throw new Error("Meta no entregó la dirección del archivo.");
  if (info.file_size && Number(info.file_size) > maxBytes) throw new Error("El archivo supera el tamaño máximo.");
  const res = await fetch(info.url, { headers: { authorization: `Bearer ${cfg.token}` }, signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`No se pudo descargar el archivo (${res.status}).`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > maxBytes) throw new Error("El archivo supera el tamaño máximo.");
  return { data: buf, mime: info.mime_type || res.headers.get("content-type") || "application/octet-stream" };
}
