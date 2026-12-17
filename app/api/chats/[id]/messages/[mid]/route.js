import { convFor, fail, getViewer, withTenant } from "@/lib/access.js";
import { one, run } from "@/lib/db.js";

export const dynamic = "force-dynamic";

const coord = (v, max) => { const n = Number(v); return Number.isFinite(n) && Math.abs(n) <= max ? Math.round(n * 1e6) / 1e6 : null; };

/**
 * Ubicación en tiempo real: el navegador que la compartió envía la posición nueva cada pocos segundos
 * ({ lat, lng, accuracy }) o la detiene ({ stop: true }). Vencido el plazo ya no se actualiza.
 */
async function patchHandler(req, { params }) {
  const { id, mid } = await params;
  try { await convFor(await getViewer(req), id); } catch (e) { return fail(e); }
  const m = await one("SELECT id, type, meta FROM messages WHERE id = ? AND conv_id = ?", Number(mid), Number(id));
  if (!m || m.type !== "live_location") return Response.json({ error: "Mensaje no encontrado." }, { status: 404 });
  let meta; try { meta = JSON.parse(m.meta || "{}"); } catch { meta = {}; }
  const b = await req.json().catch(() => ({}));
  const now = new Date();
  if (!meta.live || new Date(meta.until) <= now) return Response.json({ ok: true, ended: true, meta: { ...meta, live: false } });
  if (b.stop) Object.assign(meta, { live: false, ended_at: now.toISOString() });
  else {
    const lat = coord(b.lat, 90), lng = coord(b.lng, 180);
    if (lat == null || lng == null) return Response.json({ error: "Ubicación no válida." }, { status: 400 });
    Object.assign(meta, { lat, lng, accuracy: Number(b.accuracy) > 0 ? Math.round(Number(b.accuracy)) : meta.accuracy, updated_at: now.toISOString() });
  }
  await run("UPDATE messages SET meta = ? WHERE id = ?", JSON.stringify(meta), m.id);
  return Response.json({ ok: true, meta });
}

export const PATCH = withTenant(patchHandler);
