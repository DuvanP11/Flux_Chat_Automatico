import { fail, getViewer, scope, withTenant } from "@/lib/access.js";
import { all } from "@/lib/db.js";
import { createConv, tickQueue } from "@/lib/flux.js";

export const dynamic = "force-dynamic";

/**
 * Bandeja: chats reales de WhatsApp y chats de prueba que esta persona puede ver (el laboratorio va aparte),
 * con sus preferencias (fijado, archivado, silenciado, favorito, lista). Los que eliminó vuelven si llega algo nuevo.
 */
async function getHandler(req) {
  try {
    const v = await getViewer(req);
    await tickQueue(); // avisos de la fila de espera (como mucho cada 15 s)
    const s = scope(v);
    const rows = await all(`
      SELECT c.id, c.kind, c.name, c.company, c.phone, c.mode, c.status, c.stage, c.interest, c.unread, c.last_text, c.updated_at,
             c.team_id, c.agent_id, c.restricted, c.blocked, t.name AS team_name, a.name AS agent_name,
             p.pinned_at, coalesce(p.archived, 0) AS archived, p.muted_until, coalesce(p.favorite, 0) AS favorite, p.list,
             coalesce(p.cleared_mid, 0) AS cleared_mid, (SELECT max(m.id) FROM messages m WHERE m.conv_id = c.id) AS last_mid
      FROM conversations c
      LEFT JOIN chat_prefs p ON p.viewer = ? AND p.conv_id = c.id
      LEFT JOIN teams t ON t.id = c.team_id
      LEFT JOIN agents a ON a.id = c.agent_id
      WHERE c.kind IN ('real','test') AND ${s.sql}
        AND (p.hidden_mid IS NULL OR coalesce((SELECT max(m.id) FROM messages m WHERE m.conv_id = c.id), 0) > p.hidden_mid)
      ORDER BY c.updated_at DESC, c.id DESC LIMIT 300`, v.id, ...s.args);
    const now = new Date().toISOString();
    const chats = rows.map((r) => ({
      ...r,
      muted: !!r.muted_until && r.muted_until > now,
      archived: !!r.archived, favorite: !!r.favorite, restricted: !!r.restricted, blocked: !!r.blocked,
      // «Vaciar chat» deja la vista sin mensajes para esta persona hasta que llegue uno nuevo.
      last_text: r.last_mid && r.last_mid > r.cleared_mid ? r.last_text : "",
      mine: r.agent_id != null && r.agent_id === v.id,
    }));
    return Response.json({ chats, me: { id: v.id, admin: v.admin, leader: v.leader } });
  } catch (e) { return fail(e); }
}

/** Crea un chat de prueba: tú escribes como si fueras el cliente y Flux responde de verdad. Queda en tu área y a tu nombre. */
async function postHandler(req) {
  try {
    const v = await getViewer(req);
    const b = await req.json().catch(() => ({}));
    const c = await createConv({ kind: "test", name: b.name || "Cliente de prueba", company: b.company, teamId: v.team_id, agentId: v.admin ? null : v.id });
    return Response.json({ chat: c });
  } catch (e) { return fail(e); }
}

export const GET = withTenant(getHandler);
export const POST = withTenant(postHandler);
