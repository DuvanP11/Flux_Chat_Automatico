import { run } from "@/lib/db.js";
import { convFor, fail, getViewer, withTenant } from "@/lib/access.js";
import { addMessage, patchConv, respond } from "@/lib/flux.js";
import { learnFromHuman } from "@/lib/brain/templates.js";
import { endWait } from "@/lib/queue.js";
import { kindOf, MAX_BYTES, saveMedia } from "@/lib/media.js";
import { sendLocation, sendMedia, sendText, waConfig } from "@/lib/whatsapp.js";

export const dynamic = "force-dynamic";

const LIVE_MINUTES = [15, 60, 480]; // ubicación en tiempo real: 15 min, 1 h u 8 h (como WhatsApp)
const coord = (v, max) => { const n = Number(v); return Number.isFinite(n) && Math.abs(n) <= max ? Math.round(n * 1e6) / 1e6 : null; };
const bad = (error, status = 400) => Response.json({ error }, { status });

/**
 * Envía un mensaje al chat.
 *  - JSON { as, text }                         texto
 *  - JSON { as, type: "location", lat, lng, name?, address? }
 *  - JSON { as, type: "live_location", lat, lng, minutes }  ubicación en tiempo real (se actualiza con PATCH)
 *  - multipart: as, file, caption?, duration?  audio, foto, video o documento
 * as = "client": (solo chats de prueba) escribes como el cliente y Flux responde. as = "human": escribe el asesor.
 */
async function postHandler(req, { params }) {
  const { id } = await params;
  let v, c;
  try { v = await getViewer(req); c = await convFor(v, id); } catch (e) { return fail(e); }
  if (c.blocked) return bad("Este chat está bloqueado. Desbloquéalo para escribir.");

  const multipart = (req.headers.get("content-type") || "").startsWith("multipart/form-data");
  let b, file = null;
  if (multipart) {
    const len = Number(req.headers.get("content-length") || 0);
    if (len > MAX_BYTES + 64 * 1024) return bad(`El archivo supera el máximo de ${Math.round(MAX_BYTES / 1048576)} MB.`, 413);
    const form = await req.formData().catch(() => null);
    if (!form) return bad("No se pudo leer el archivo.");
    b = Object.fromEntries([...form.entries()].filter(([, v]) => typeof v === "string"));
    file = form.get("file");
    if (!file || typeof file === "string" || !file.size) return bad("Adjunta un archivo.");
    if (file.size > MAX_BYTES) return bad(`El archivo supera el máximo de ${Math.round(MAX_BYTES / 1048576)} MB.`, 413);
  } else b = await req.json().catch(() => ({}));

  const as = b.as === "client" ? "client" : "human";
  if (as === "client" && c.kind === "real") return bad("En un chat real solo escribe el cliente desde WhatsApp.");
  const text = String(b.text ?? b.caption ?? "").trim().slice(0, 2000);
  const toWa = as === "human" && c.kind === "real" && c.phone && waConfig();

  // ── Qué se envía ──
  let extra = {}, waSend = null;
  if (file) {
    const data = Buffer.from(await file.arrayBuffer());
    const mime = file.type || "application/octet-stream";
    const kind = b.kind === "document" ? "document" : kindOf(mime);
    const name = file.name && file.name !== "blob" ? file.name : null;
    const duration = Number(b.duration) > 0 ? Math.round(Number(b.duration)) : undefined;
    if (toWa) waSend = () => sendMedia(c.phone, { kind, data, mime, name, caption: text });
    const saved = await saveMedia(c.id, data, mime, name);
    extra = { type: kind, mediaId: saved.id, meta: { name: saved.name, size: saved.size, mime: saved.mime, duration, voice: kind === "audio" && b.voice === "1" ? true : undefined } };
  } else if (b.type === "location" || b.type === "live_location") {
    const lat = coord(b.lat, 90), lng = coord(b.lng, 180);
    if (lat == null || lng == null) return bad("Ubicación no válida.");
    const meta = { lat, lng, accuracy: Number(b.accuracy) > 0 ? Math.round(Number(b.accuracy)) : undefined, name: String(b.name || "").slice(0, 120) || undefined, address: String(b.address || "").slice(0, 200) || undefined };
    if (b.type === "live_location") {
      const minutes = LIVE_MINUTES.includes(Number(b.minutes)) ? Number(b.minutes) : 15;
      const now = Date.now();
      Object.assign(meta, { live: true, started_at: new Date(now).toISOString(), until: new Date(now + minutes * 60_000).toISOString(), updated_at: new Date(now).toISOString() });
    }
    extra = { type: b.type, meta };
    // La API de WhatsApp Business no permite compartir ubicación en tiempo real: al cliente le llega la ubicación actual.
    if (toWa) waSend = () => sendLocation(c.phone, { lat, lng, name: meta.name || (b.type === "live_location" ? "Ubicación en tiempo real" : undefined), address: meta.address });
  } else if (!text) return bad("Escribe un mensaje.");
  else if (toWa) waSend = () => sendText(c.phone, text);

  if (as === "client") {
    const message = await addMessage(c.id, "client", text, "manual", null, extra);
    const reply = await respond(c.id).catch((e) => { console.error("[flux]", e); return null; });
    return Response.json({ ok: true, message, reply });
  }

  let waId = null;
  if (waSend) {
    try { waId = await waSend(); }
    catch (e) {
      if (extra.mediaId) await run("DELETE FROM media WHERE id = ?", extra.mediaId); // no quedó enviado: no se guarda
      return bad(e.message, 502);
    }
  }
  const m = await addMessage(c.id, "human", text, "manual", waId, extra);
  if (text) await learnFromHuman(c, text).catch((e) => console.warn("[aprender]", e.message)); // queda por aprobar en el Laboratorio
  await endWait(c); // una persona ya lo atiende: sale de la fila de espera
  // Escribirle al cliente es tomar el chat: si nadie lo tenía, queda a nombre de quien respondió (FluxLink).
  const take = !v.admin && c.agent_id == null ? { agent_id: v.id, team_id: c.team_id ?? v.team_id } : {};
  if (c.mode !== "human" || take.agent_id) await patchConv(c.id, { mode: "human", ...take });
  return Response.json({ ok: true, message: m });
}

export const POST = withTenant(postHandler);
