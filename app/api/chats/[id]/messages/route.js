import { addMessage, getConv, patchConv, respond } from "@/lib/flux.js";
import { sendText, waConfig } from "@/lib/whatsapp.js";

export const dynamic = "force-dynamic";

/**
 * as = "client": (solo chats de prueba y laboratorio) escribes como el cliente y Flux responde.
 * as = "human":  escribe el asesor; Flux queda en pausa en ese chat.
 */
export async function POST(req, { params }) {
  const { id } = await params;
  const c = await getConv(id);
  if (!c) return Response.json({ error: "Chat no encontrado." }, { status: 404 });
  const b = await req.json().catch(() => ({}));
  const text = String(b.text ?? "").trim().slice(0, 2000);
  if (!text) return Response.json({ error: "Escribe un mensaje." }, { status: 400 });

  if (b.as === "client") {
    if (c.kind === "real") return Response.json({ error: "En un chat real solo escribe el cliente desde WhatsApp." }, { status: 400 });
    await addMessage(c.id, "client", text, "manual");
    const reply = await respond(c.id).catch((e) => { console.error("[flux]", e); return null; });
    return Response.json({ ok: true, reply });
  }

  let waId = null;
  if (c.kind === "real" && c.phone && waConfig()) {
    try { waId = await sendText(c.phone, text); }
    catch (e) { return Response.json({ error: e.message }, { status: 502 }); }
  }
  await addMessage(c.id, "human", text, "manual", waId);
  if (c.mode !== "human") await patchConv(c.id, { mode: "human" });
  return Response.json({ ok: true });
}
