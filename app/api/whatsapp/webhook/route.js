import { after } from "next/server";
import { one } from "@/lib/db.js";
import { addMessage, createConv, respond } from "@/lib/flux.js";
import { parseInbound, verifySignature } from "@/lib/whatsapp.js";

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
  const msgs = parseInbound(body);
  after(async () => {
    for (const m of msgs) {
      try {
        const phone = m.from.replace(/\D/g, "");
        const c = (await one("SELECT * FROM conversations WHERE kind = 'real' AND phone = ?", phone)) ?? (await createConv({ kind: "real", name: m.name || `+${phone}`, phone }));
        if (await addMessage(c.id, "client", m.text, null, m.id)) await respond(c.id);
      } catch (e) { console.error("[whatsapp]", e); }
    }
  });
  return Response.json({ ok: true });
}
