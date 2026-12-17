import { companyId } from "@/lib/tenant.js";
import { canManage, convFor, fail, getViewer, normCode, withTenant } from "@/lib/access.js";
import { all, one, run } from "@/lib/db.js";
import { getAns } from "@/lib/kpi-settings.js";
import { deleteConv, patchConv, respond } from "@/lib/flux.js";

export const dynamic = "force-dynamic";

async function getHandler(req, { params }) {
  try {
    const v = await getViewer(req);
    const { id } = await params;
    const c = await convFor(v, id);
    if (c.unread) await run("UPDATE conversations SET unread = 0 WHERE id = ?", c.id);
    const pref = await one("SELECT cleared_mid FROM chat_prefs WHERE viewer = ? AND conv_id = ?", v.id, c.id);
    const messages = await all("SELECT * FROM messages WHERE conv_id = ? AND id > ? ORDER BY id", c.id, pref?.cleared_mid ?? 0);
    const team = c.team_id ? await one("SELECT id, name FROM teams WHERE id = ? AND company_id = ?", c.team_id, companyId()) : null;
    const agent = c.agent_id ? await one("SELECT id, name, code FROM agents WHERE id = ? AND company_id = ?", c.agent_id, companyId()) : null;
    return Response.json({
      // Cerebro Flux: memoria del chat, ficha de traspaso y por qué respondió así (últimas decisiones).
      brain: {
        memory: (() => { try { return JSON.parse(c.memory || "{}"); } catch { return {}; } })(),
        handoff: (() => { try { return c.handoff ? JSON.parse(c.handoff) : null; } catch { return null; } })(),
        decisions: (await all("SELECT msg_id, engine, data, created_at FROM decisions WHERE conv_id = ? AND company_id = ? ORDER BY id DESC LIMIT 20", c.id, companyId())).map((d) => ({ ...d, data: JSON.parse(d.data) })),
      },
      chat: { ...c, unread: 0, answers: JSON.parse(c.answers || "[]"), restricted: !!c.restricted, blocked: !!c.blocked, team, agent, canManage: canManage(v, c) },
      messages, ansSecs: await getAns(),
    });
  } catch (e) { return fail(e); }
}

/**
 * { mode: "flux"|"human" }  quién atiende. Tomarlo («human») lo deja a nombre de quien lo tomó si nadie lo tenía.
 * { transfer: { team_id } | { code } }  transfiere el chat a un área (queda en su fila) o a una persona por su ID.
 */
async function patchHandler(req, { params }) {
  try {
    const v = await getViewer(req);
    const { id } = await params;
    const c = await convFor(v, id);
    const b = await req.json().catch(() => ({}));
    if (b.mode === "flux" || b.mode === "human") {
      if (c.blocked) return fail(Object.assign(new Error("Desbloquea el chat primero."), { status: 400 }));
      const p = b.mode === "flux" && c.status === "interesado" ? { mode: "flux", status: "conversando" } : { mode: b.mode };
      if (b.mode === "human" && !v.admin && c.agent_id == null) Object.assign(p, { agent_id: v.id, team_id: c.team_id ?? v.team_id });
      await patchConv(c.id, p);
      if (b.mode === "flux") await respond(c.id).catch((e) => console.warn("[flux]", e.message));
    }
    if (b.transfer) {
      if (!canManage(v, c)) return fail(Object.assign(new Error("Solo quien atiende el chat, su líder o el administrador pueden transferirlo."), { status: 403 }));
      if (b.transfer.code) {
        const to = await one("SELECT a.id, a.name, a.team_id, t.name AS team_name FROM agents a LEFT JOIN teams t ON t.id = a.team_id WHERE a.code = ? AND a.active = 1 AND a.company_id = ?", normCode(b.transfer.code), companyId());
        if (!to) return fail(Object.assign(new Error("No hay ninguna persona con ese ID."), { status: 404 }));
        await run("UPDATE conversations SET agent_id = ?, team_id = ? WHERE id = ?", to.id, to.team_id, c.id);
        return Response.json({ ok: true, to: `${to.name}${to.team_name ? ` (${to.team_name})` : ""}` });
      }
      const t = await one("SELECT id, name FROM teams WHERE id = ? AND company_id = ?", Number(b.transfer.team_id), companyId());
      if (!t) return fail(Object.assign(new Error("Elige un área."), { status: 400 }));
      await run("UPDATE conversations SET team_id = ?, agent_id = NULL WHERE id = ?", t.id, c.id);
      return Response.json({ ok: true, to: t.name });
    }
    return Response.json({ ok: true });
  } catch (e) { return fail(e); }
}

async function deleteHandler(req, { params }) {
  try {
    const v = await getViewer(req);
    const { id } = await params;
    const c = await convFor(v, id);
    if (c.kind === "real") return Response.json({ error: "Solo se pueden borrar chats de prueba." }, { status: 400 });
    await deleteConv(c.id);
    return Response.json({ ok: true });
  } catch (e) { return fail(e); }
}

export const GET = withTenant(getHandler);
export const PATCH = withTenant(patchHandler);
export const DELETE = withTenant(deleteHandler);
