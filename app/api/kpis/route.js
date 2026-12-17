import { fail, getViewer, scope, withTenant } from "@/lib/access.js";
import { all, getSetting, setSetting } from "@/lib/db.js";
import { ANS_OPTIONS, boardKpis } from "@/lib/kpi.js";
import { getAns } from "@/lib/kpi-settings.js";

export const dynamic = "force-dynamic";

const RANGES = { 1: 1, 7: 7, 30: 30, 90: 90 };


/** Tablero de KPI. ?days=1|7|30|90 &scope=all|real|test &tz=<getTimezoneOffset del navegador> */
async function getHandler(req) {
  let v; try { v = await getViewer(req); } catch (e) { return fail(e); }
  const s = scope(v); // FluxLink: cada quien ve los KPI de los chats que puede ver (el líder, los de su área)
  const u = new URL(req.url);
  const days = RANGES[u.searchParams.get("days")] ?? 7;
  const kind = ["real", "test"].includes(u.searchParams.get("scope")) ? u.searchParams.get("scope") : "all";
  const tz = Math.max(-840, Math.min(840, Number(u.searchParams.get("tz")) || 0));
  const now = Date.now();
  // «Hoy» y los demás periodos empiezan a la medianoche local.
  const midnight = new Date(now - tz * 60_000); midnight.setUTCHours(0, 0, 0, 0);
  const from = midnight.getTime() + tz * 60_000 - (days - 1) * 86_400_000;
  const kinds = kind === "all" ? ["real", "test"] : [kind];
  const ph = kinds.map(() => "?").join(",");
  const convs = await all(`SELECT id, name, kind, mode, status FROM conversations c WHERE c.kind IN (${ph}) AND c.updated_at >= ? AND ${s.sql}`, ...kinds, new Date(from - 86_400_000).toISOString().slice(0, 19).replace("T", " "), ...s.args);
  let msgs = [];
  if (convs.length) {
    const ids = convs.map((c) => c.id);
    msgs = await all(`SELECT conv_id, id, role, created_at FROM messages WHERE conv_id IN (${ids.map(() => "?").join(",")}) ORDER BY conv_id, id LIMIT 50000`, ...ids);
  }
  const ansSecs = await getAns();
  return Response.json({ days, scope: kind, ...boardKpis({ convs, msgs, ansSecs, from, to: now, tzMin: tz, now }) });
}

/** Cambia la meta del ANS (segundos). */
async function postHandler(req) {
  try { if (!(await getViewer(req)).admin) return Response.json({ error: "Solo el administrador cambia la meta del ANS." }, { status: 403 }); } catch (e) { return fail(e); }
  const b = await req.json().catch(() => ({}));
  const ans = Number(b.ans);
  if (!ANS_OPTIONS.includes(ans)) return Response.json({ error: "Meta no válida." }, { status: 400 });
  await setSetting("kpi", { ...(await getSetting("kpi", {})), ans });
  return Response.json({ ok: true, ans });
}

export const GET = withTenant(getHandler);
export const POST = withTenant(postHandler);
