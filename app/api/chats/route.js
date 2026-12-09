import { all } from "@/lib/db.js";
import { createConv } from "@/lib/flux.js";

export const dynamic = "force-dynamic";

/** Bandeja: chats reales de WhatsApp y chats de prueba (el laboratorio va aparte). */
export async function GET() {
  const rows = await all("SELECT id, kind, name, company, phone, mode, status, stage, interest, unread, last_text, updated_at FROM conversations WHERE kind IN ('real','test') ORDER BY updated_at DESC, id DESC LIMIT 300");
  return Response.json({ chats: rows });
}

/** Crea un chat de prueba: tú escribes como si fueras el cliente y Flux responde de verdad. */
export async function POST(req) {
  const b = await req.json().catch(() => ({}));
  const c = await createConv({ kind: "test", name: b.name || "Cliente de prueba", company: b.company });
  return Response.json({ chat: c });
}
