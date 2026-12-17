import { isLeaderRole, newCode, ROLES } from "@/lib/access.js";
import { one, run } from "@/lib/db.js";
import { AGENT_COOKIE, AGENT_MAX_AGE, agentCookie, agentFromCookie, createAgentSession } from "@/lib/session.js";

export const dynamic = "force-dynamic";

// FluxLink: a esta ruta llega quien leyó el QR temporal de un área. El código del QR es la llave (vence en minutos).
const link = (t) => one("SELECT l.*, t.name AS team_name, t.company_id FROM team_links l JOIN teams t ON t.id = l.team_id WHERE l.token = ?", String(t ?? "").slice(0, 40));
const current = async (req) => {
  const id = await agentFromCookie(req.cookies.get(AGENT_COOKIE)?.value);
  return id ? one("SELECT a.id, a.name, a.code, a.role, t.name AS team_name FROM agents a LEFT JOIN teams t ON t.id = a.team_id WHERE a.id = ? AND a.active = 1", id) : null;
};

export async function GET(req) {
  const l = await link(new URL(req.url).searchParams.get("t"));
  const me = await current(req);
  if (!l || l.expires_at < Date.now()) return Response.json({ error: "Este QR ya venció o no es válido. Pide a tu líder uno nuevo.", me }, { status: 410 });
  return Response.json({ team: l.team_name, role: l.role, roleName: ROLES[l.role], leader: isLeaderRole(l.role), expires_at: l.expires_at, me });
}

/** { t, name } → conecta este dispositivo al área. Si ya estaba conectado, conserva su ID y cambia de área. */
export async function POST(req) {
  const b = await req.json().catch(() => ({}));
  const l = await link(b.t);
  if (!l || l.expires_at < Date.now()) return Response.json({ error: "Este QR ya venció. Pide a tu líder uno nuevo." }, { status: 410 });
  const name = String(b.name ?? "").trim().replace(/\s+/g, " ").slice(0, 60);
  const me = await current(req);
  let id;
  if (me) {
    id = me.id;
    await run("UPDATE agents SET team_id = ?, role = ?, name = ?, company_id = ? WHERE id = ?", l.team_id, l.role, name || me.name, l.company_id, id);
    // Sus chats lo acompañan si sigue en la misma empresa; si pasa a otra, vuelven a la fila de su área.
    const prev = Number((await one("SELECT company_id FROM conversations WHERE agent_id = ? LIMIT 1", id))?.company_id ?? l.company_id);
    if (prev === Number(l.company_id)) await run("UPDATE conversations SET team_id = ? WHERE agent_id = ?", l.team_id, id);
    else { await run("UPDATE conversations SET agent_id = NULL WHERE agent_id = ?", id); await run("DELETE FROM shares WHERE owner_id = ? OR to_agent = ?", id, id); }
  } else {
    if (name.length < 2) return Response.json({ error: "Escribe tu nombre." }, { status: 400 });
    for (let i = 0; i < 5 && !id; i++) {
      try { id = (await run("INSERT INTO agents (code, name, role, team_id, company_id) VALUES (?, ?, ?, ?, ?)", newCode(), name, l.role, l.team_id, l.company_id)).lastInsertRowid; }
      catch (e) { if (!/unique/i.test(String(e?.message))) throw e; } // ID repetido (muy raro): se intenta con otro
    }
  }
  await run("UPDATE team_links SET uses = uses + 1 WHERE token = ?", l.token);
  const a = await one("SELECT code, name, role FROM agents WHERE id = ?", id);
  const res = Response.json({ ok: true, agent: a, team: l.team_name });
  res.headers.append("set-cookie", agentCookie(await createAgentSession(id), AGENT_MAX_AGE));
  return res;
}

/** Salir de FluxLink en este dispositivo. */
export async function DELETE() {
  const res = Response.json({ ok: true });
  res.headers.append("set-cookie", agentCookie("", 0));
  return res;
}
