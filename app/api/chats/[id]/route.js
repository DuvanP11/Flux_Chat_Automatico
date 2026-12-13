import { run } from "@/lib/db.js";
import { getAns } from "@/lib/kpi-settings.js";
import { deleteConv, getConv, listMessages, patchConv, respond } from "@/lib/flux.js";

export const dynamic = "force-dynamic";

export async function GET(_req, { params }) {
  const { id } = await params;
  const c = await getConv(id);
  if (!c) return Response.json({ error: "Chat no encontrado." }, { status: 404 });
  if (c.unread) await run("UPDATE conversations SET unread = 0 WHERE id = ?", c.id);
  return Response.json({ chat: { ...c, unread: 0, answers: JSON.parse(c.answers || "[]") }, messages: await listMessages(c.id), ansSecs: await getAns() });
}

/** Cambia quién atiende: «flux» (Flux responde) o «human» (una persona). Al devolverlo a Flux, contesta si quedó algo pendiente. */
export async function PATCH(req, { params }) {
  const { id } = await params;
  const c = await getConv(id);
  if (!c) return Response.json({ error: "Chat no encontrado." }, { status: 404 });
  const b = await req.json().catch(() => ({}));
  if (b.mode === "flux" || b.mode === "human") {
    // Devolverlo a Flux reabre una conversación que se había pasado a un asesor.
    await patchConv(c.id, b.mode === "flux" && c.status === "interesado" ? { mode: "flux", status: "conversando" } : { mode: b.mode });
    if (b.mode === "flux") await respond(c.id).catch((e) => console.warn("[flux]", e.message));
  }
  return Response.json({ ok: true });
}

export async function DELETE(_req, { params }) {
  const { id } = await params;
  const c = await getConv(id);
  if (!c || c.kind === "real") return Response.json({ error: "Solo se pueden borrar chats de prueba." }, { status: 400 });
  await deleteConv(c.id);
  return Response.json({ ok: true });
}
