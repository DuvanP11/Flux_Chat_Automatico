import { companyId } from "@/lib/tenant.js";
import { canManage, fail, getViewer, scope, withTenant } from "@/lib/access.js";
import { all, one, run } from "@/lib/db.js";
import { deleteConv } from "@/lib/flux.js";
import { deleteMediaOf } from "@/lib/media.js";

export const dynamic = "force-dynamic";

const PIN_LIMIT = 3; // más de 3 fijados será parte del plan Pro (aún sin pagos)
const MUTE = { "8h": 8 * 3600e3, "1w": 7 * 86400e3, always: null };

/** Guarda (o crea) la preferencia de esta persona sobre un chat. */
async function pref(viewer, convId, set) {
  const keys = Object.keys(set);
  await run(`INSERT INTO chat_prefs (viewer, conv_id, ${keys.join(", ")}) VALUES (?, ?, ${keys.map(() => "?").join(", ")})
    ON CONFLICT(viewer, conv_id) DO UPDATE SET ${keys.map((k) => `${k} = excluded.${k}`).join(", ")}`, viewer, convId, ...keys.map((k) => set[k]));
}
const lastMid = async (id) => Number((await one("SELECT max(id) AS m FROM messages WHERE conv_id = ?", id))?.m ?? 0);

/**
 * Acciones sobre uno o varios chats (selección al mantener oprimido, como en WhatsApp).
 * { ids: [..], action, value? }
 *   pin | unpin | archive | unarchive | mute (value: 8h|1w|always) | unmute | favorite | unfavorite
 *   list (value: nombre, o vacío para quitar) | read | unread | delete | clear | restrict | unrestrict | block | unblock
 * Fijar, archivar, silenciar, favoritos, listas, eliminar y vaciar son de cada persona; leído, restringir y bloquear son del chat.
 */
async function postHandler(req) {
  try {
    const v = await getViewer(req);
    const b = await req.json().catch(() => ({}));
    const ids = [...new Set((Array.isArray(b.ids) ? b.ids : []).map(Number).filter((n) => n > 0))].slice(0, 300);
    if (!ids.length) return Response.json({ error: "Elige al menos un chat." }, { status: 400 });
    const s = scope(v);
    const convs = await all(`SELECT c.* FROM conversations c WHERE c.kind IN ('real','test') AND c.id IN (${ids.map(() => "?").join(",")}) AND ${s.sql}`, ...ids, ...s.args);
    if (!convs.length) return Response.json({ error: "Chat no encontrado." }, { status: 404 });
    const now = new Date().toISOString();

    switch (b.action) {
      case "pin": {
        const pinned = await all("SELECT p.conv_id FROM chat_prefs p JOIN conversations c ON c.id = p.conv_id WHERE p.viewer = ? AND p.pinned_at IS NOT NULL AND c.company_id = ?", v.id, companyId());
        const already = new Set(pinned.map((p) => p.conv_id));
        const adding = convs.filter((c) => !already.has(c.id));
        if (already.size + adding.length > PIN_LIMIT)
          return Response.json({ error: `Puedes anclar hasta ${PIN_LIMIT} chats.`, paywall: true, limit: PIN_LIMIT, pinned: already.size }, { status: 402 });
        for (const c of adding) await pref(v.id, c.id, { pinned_at: now, archived: 0 });
        break;
      }
      case "unpin": for (const c of convs) await pref(v.id, c.id, { pinned_at: null }); break;
      case "archive": for (const c of convs) await pref(v.id, c.id, { archived: 1, pinned_at: null }); break;
      case "unarchive": for (const c of convs) await pref(v.id, c.id, { archived: 0 }); break;
      case "mute": {
        if (!(b.value in MUTE)) return Response.json({ error: "Elige por cuánto tiempo." }, { status: 400 });
        const until = MUTE[b.value] == null ? "9999-12-31T00:00:00.000Z" : new Date(Date.now() + MUTE[b.value]).toISOString();
        for (const c of convs) await pref(v.id, c.id, { muted_until: until });
        break;
      }
      case "unmute": for (const c of convs) await pref(v.id, c.id, { muted_until: null }); break;
      case "favorite": for (const c of convs) await pref(v.id, c.id, { favorite: 1 }); break;
      case "unfavorite": for (const c of convs) await pref(v.id, c.id, { favorite: 0 }); break;
      case "list": {
        const name = String(b.value ?? "").trim().replace(/\s+/g, " ").slice(0, 30) || null;
        for (const c of convs) await pref(v.id, c.id, { list: name });
        break;
      }
      case "read": for (const c of convs) await run("UPDATE conversations SET unread = 0 WHERE id = ?", c.id); break;
      case "unread": for (const c of convs) await run("UPDATE conversations SET unread = max(unread, 1) WHERE id = ?", c.id); break;
      case "restrict": case "unrestrict": {
        const bad = convs.filter((c) => !canManage(v, c) && !(c.agent_id == null && c.team_id === v.team_id));
        if (bad.length) return Response.json({ error: "Solo quien atiende el chat, su líder o el administrador pueden restringirlo." }, { status: 403 });
        for (const c of convs) await run("UPDATE conversations SET restricted = ? WHERE id = ?", b.action === "restrict" ? 1 : 0, c.id);
        break;
      }
      case "block": case "unblock":
        for (const c of convs) await run("UPDATE conversations SET blocked = ?, mode = CASE WHEN ? = 1 THEN 'human' ELSE mode END WHERE id = ?", b.action === "block" ? 1 : 0, b.action === "block" ? 1 : 0, c.id);
        break;
      case "clear":
        // Prueba: se borran los mensajes y el chat vuelve a empezar. WhatsApp real: solo se vacía la vista de esta persona
        // (el historial queda para la auditoría del área).
        for (const c of convs) {
          if (c.kind === "test") {
            await run("DELETE FROM messages WHERE conv_id = ?", c.id); await deleteMediaOf(c.id);
            await run("UPDATE conversations SET last_text = NULL, unread = 0, step = 0, answers = '[]', stage = 'saludo', status = 'nuevo', interest = NULL, mode = 'flux' WHERE id = ?", c.id);
          } else await pref(v.id, c.id, { cleared_mid: await lastMid(c.id) });
        }
        break;
      case "delete":
        // Prueba: se borra del todo. WhatsApp real: desaparece de tu lista (vuelve si el cliente escribe de nuevo).
        for (const c of convs) {
          if (c.kind === "test") { await deleteConv(c.id); await run("DELETE FROM chat_prefs WHERE conv_id = ?", c.id); }
          else { const m = await lastMid(c.id); await pref(v.id, c.id, { hidden_mid: m, cleared_mid: m, pinned_at: null, archived: 0 }); }
        }
        break;
      default: return Response.json({ error: "Acción no válida." }, { status: 400 });
    }
    return Response.json({ ok: true, n: convs.length });
  } catch (e) { return fail(e); }
}

export const POST = withTenant(postHandler);
