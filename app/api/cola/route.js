import { timingSafeEqual } from "node:crypto";
import { tickAllQueues } from "@/lib/flux.js";

export const dynamic = "force-dynamic";

/**
 * Avisos de la fila de espera aunque nadie tenga Flux abierto: un cron externo (p. ej. cron-job.org cada minuto)
 * llama GET /api/cola con el encabezado «Authorization: Bearer <CRON_SECRET>». Sin CRON_SECRET, la ruta no hace nada.
 */
export async function GET(req) {
  const secret = process.env.CRON_SECRET?.trim(), given = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  const ok = secret && given.length === secret.length && timingSafeEqual(Buffer.from(given), Buffer.from(secret));
  if (!ok) return new Response("Forbidden", { status: 403 });
  await tickAllQueues();
  return Response.json({ ok: true });
}
