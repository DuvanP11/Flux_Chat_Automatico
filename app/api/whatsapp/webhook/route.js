import { after } from "next/server";
import { inboxTeam } from "@/lib/access.js";
import { one, run } from "@/lib/db.js";
import { addMessage, createConv, respond } from "@/lib/flux.js";
import { kindOf, MAX_INBOUND_BYTES, saveMedia } from "@/lib/media.js";
import { downloadMedia, parseInbound, parseStatuses, verifySignature } from "@/lib/whatsapp.js";

export const dynamic = "force-dynamic";

/** Verificación que pide Meta al registrar el webhook. */
export async function GET(req) {
  const u = new URL(req.url), token = process.env.WHATSAPP_VERIFY_TOKEN?.trim();
  if (token && u.searchParams.get("hub.mode") === "subscribe" && u.searchParams.get("hub.verify_token") === token)
    return new Response(u.searchParams.get("hub.challenge") ?? "", { headers: { "content-type": "text/plain" } });
  return new Response("Forbidden", { status: 403 });
}

/** Mensajes entrantes. La autenticidad se prueba con la firma de Meta. Cada número nuevo abre un chat; Flux responde. */
export async function POST(req) {
  const raw = await req.text();
  if (!verifySignature(raw, req.headers.get("x-hub-signature-256"))) return new Response("Forbidden", { status: 403 });
  let body; try { body = JSON.parse(raw); } catch { return new Response("Bad request", { status: 400 }); }
  const msgs = parseInbound(body), statuses = parseStatuses(body);
  after(async () => {
    // Chulos: el estado solo avanza (enviado → entregado → leído); «fallido» se marca siempre.
    for (const s of statuses) {
      try {
        await run(`UPDATE messages SET status = ? WHERE wa_id = ? AND (? = 'failed' OR
          (CASE status WHEN 'read' THEN 3 WHEN 'delivered' THEN 2 WHEN 'sent' THEN 1 ELSE 0 END) <
          (CASE ? WHEN 'read' THEN 3 WHEN 'delivered' THEN 2 WHEN 'sent' THEN 1 ELSE 0 END))`, s.status, s.id, s.status, s.status);
      } catch (e) { console.error("[whatsapp] estado", e); }
    }
    for (const m of msgs) {
      try {
        const phone = m.from.replace(/\D/g, "");
        // Los chats nuevos llegan al área elegida en FluxLink (sin persona asignada: los toma quien primero responda).
        const c = (await one("SELECT * FROM conversations WHERE kind = 'real' AND phone = ?", phone)) ?? (await createConv({ kind: "real", name: m.name || `+${phone}`, phone, teamId: await inboxTeam() }));
        if (c.blocked) continue; // bloqueado: no se guarda ni se responde (como en WhatsApp)
        let extra = {};
        if (m.media) {
          // Audios, fotos, videos y documentos: se descargan de Meta y quedan guardados en el chat.
          try {
            const f = await downloadMedia(m.media.id, MAX_INBOUND_BYTES);
            const saved = await saveMedia(c.id, f.data, f.mime || m.media.mime, m.media.filename);
            const type = m.type === "document" ? "document" : kindOf(saved.mime) === "document" ? "document" : m.type;
            extra = { type, mediaId: saved.id, meta: { name: saved.name, size: saved.size, mime: saved.mime, voice: m.media.voice || undefined } };
          } catch (e) {
            console.warn("[whatsapp] archivo no descargado:", e.message);
            extra = { type: m.type, meta: { missing: true, mime: m.media.mime, name: m.media.filename } };
          }
        } else if (m.type === "location") extra = { type: "location", meta: m.meta };
        if (await addMessage(c.id, "client", m.text, null, m.id, extra)) await respond(c.id);
      } catch (e) { console.error("[whatsapp]", e); }
    }
  });
  return Response.json({ ok: true });
}
