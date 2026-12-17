import { companyId } from "@/lib/tenant.js";
import { fail, getViewer, isLeaderRole, ROLES, withTenant } from "@/lib/access.js";
import { all, getSetting, one, run, setSetting } from "@/lib/db.js";

export const dynamic = "force-dynamic";

const LINK_MINUTES = [5, 10, 30, 60];
const err = (msg, status = 400) => Object.assign(new Error(msg), { status });
const cleanName = (s) => String(s ?? "").trim().replace(/\s+/g, " ").slice(0, 40);

/** Direcciones de este computador en la red local: en desarrollo, para que el QR se pueda abrir desde el celular. */
async function lanOrigins(req) {
  if (process.env.NODE_ENV === "production") return [];
  const os = await import("node:os");
  const port = new URL(req.url).port || "3000";
  return Object.values(os.networkInterfaces()).flat()
    .filter((i) => i && i.family === "IPv4" && !i.internal && !/^169\.254\./.test(i.address))
    .map((i) => `http://${i.address}:${port}`);
}

/** FluxLink: áreas, sus personas y la fila de chats de cada una. El administrador ve todas; un líder, la suya. */
async function getHandler(req) {
  try {
    const v = await getViewer(req);
    const teams = v.admin ? await all("SELECT * FROM teams WHERE company_id = ? ORDER BY name", companyId()) : v.team_id ? await all("SELECT * FROM teams WHERE id = ? AND company_id = ?", v.team_id, companyId()) : [];
    const out = [];
    for (const t of teams) {
      const members = v.admin || v.leader ? await all("SELECT id, code, name, role, created_at FROM agents WHERE team_id = ? AND active = 1 AND company_id = ? ORDER BY role = 'agente', name", t.id, companyId()) : [];
      const n = await one("SELECT count(*) AS chats, sum(agent_id IS NULL) AS queue FROM conversations WHERE team_id = ? AND kind IN ('real','test') AND company_id = ?", t.id, companyId());
      out.push({ ...t, members, chats: Number(n?.chats ?? 0), queue: Number(n?.queue ?? 0) });
    }
    const unassigned = v.admin ? Number((await one("SELECT count(*) AS n FROM conversations WHERE team_id IS NULL AND kind IN ('real','test') AND company_id = ?", companyId()))?.n ?? 0) : 0;
    return Response.json({
      me: { id: v.id, admin: v.admin, leader: v.leader, role: v.role, name: v.name, code: v.code, team_id: v.team_id, team_name: v.team_name },
      teams: out, roles: ROLES, inbox: Number(await getSetting("inbox_team", 0)) || null, unassigned, minutes: LINK_MINUTES, lan: await lanOrigins(req),
    });
  } catch (e) { return fail(e); }
}

/**
 * { action: "create", names: [..] }                 crea áreas (administrador)
 * { action: "about", id, about }                     qué atiende el área (con esto Flux decide a cuál transferir)
 * { action: "rename", id, name } | { action: "delete", id }
 * { action: "link", team_id, role, minutes }         QR temporal del área (administrador, o líder de esa área para agentes)
 * { action: "member", id, role?, team_id? }          cambia el rol o el área de una persona (administrador)
 * { action: "remove", id }                           desconecta a una persona (administrador, o su líder si es agente)
 * { action: "inbox", team_id }                       área a la que llegan los chats nuevos de WhatsApp (administrador)
 */
async function postHandler(req) {
  try {
    const v = await getViewer(req);
    const b = await req.json().catch(() => ({}));
    const adminOnly = () => { if (!v.admin) throw err("Solo el administrador puede hacer esto.", 403); };
    const team = async (id) => { const t = await one("SELECT * FROM teams WHERE id = ? AND company_id = ?", Number(id), companyId()); if (!t) throw err("Área no encontrada.", 404); return t; };

    if (b.action === "create") {
      adminOnly();
      const names = (Array.isArray(b.names) ? b.names : [b.name]).map(cleanName).filter(Boolean).slice(0, 20);
      if (!names.length) throw err("Escribe el nombre del área.");
      const have = new Set((await all("SELECT name FROM teams WHERE company_id = ?", companyId())).map((t) => t.name.toLowerCase()));
      for (const n of names) if (!have.has(n.toLowerCase())) { await run("INSERT INTO teams (name, company_id) VALUES (?, ?)", n, companyId()); have.add(n.toLowerCase()); }
      return Response.json({ ok: true });
    }
    if (b.action === "rename") {
      adminOnly(); const t = await team(b.id); const n = cleanName(b.name);
      if (!n) throw err("Escribe el nombre del área.");
      await run("UPDATE teams SET name = ? WHERE id = ?", n, t.id);
      return Response.json({ ok: true });
    }
    if (b.action === "about") {
      adminOnly(); const t = await team(b.id);
      await run("UPDATE teams SET about = ? WHERE id = ?", String(b.about ?? "").trim().slice(0, 300) || null, t.id);
      return Response.json({ ok: true });
    }
    if (b.action === "delete") {
      adminOnly(); const t = await team(b.id);
      // Las personas y los chats del área quedan sin área (el administrador los sigue viendo y puede reasignarlos).
      await run("UPDATE agents SET team_id = NULL WHERE team_id = ?", t.id);
      await run("UPDATE conversations SET team_id = NULL WHERE team_id = ? AND company_id = ?", t.id, companyId());
      await run("DELETE FROM team_links WHERE team_id = ?", t.id);
      await run("DELETE FROM shares WHERE to_team = ?", t.id);
      await run("DELETE FROM teams WHERE id = ?", t.id);
      if (Number(await getSetting("inbox_team", 0)) === t.id) await setSetting("inbox_team", 0);
      return Response.json({ ok: true });
    }
    if (b.action === "link") {
      const t = await team(b.team_id);
      const role = ROLES[b.role] ? b.role : "agente";
      if (!v.admin && !(v.leader && v.team_id === t.id)) throw err("Solo el administrador o un líder de esta área pueden generar su QR.", 403);
      if (!v.admin && role !== "agente") throw err("Los QR de líderes los genera el administrador.", 403);
      const minutes = LINK_MINUTES.includes(Number(b.minutes)) ? Number(b.minutes) : 10;
      const token = Buffer.from(crypto.getRandomValues(new Uint8Array(12))).toString("base64url");
      const expires = Date.now() + minutes * 60_000;
      await run("DELETE FROM team_links WHERE expires_at < ?", Date.now()); // limpia los vencidos
      await run("INSERT INTO team_links (token, team_id, role, expires_at) VALUES (?, ?, ?, ?)", token, t.id, role, expires);
      return Response.json({ token, expires_at: expires, team: t.name, role });
    }
    if (b.action === "member") {
      adminOnly();
      const a = await one("SELECT * FROM agents WHERE id = ? AND active = 1 AND company_id = ?", Number(b.id), companyId());
      if (!a) throw err("Persona no encontrada.", 404);
      if (b.role !== undefined) { if (!ROLES[b.role]) throw err("Rol no válido."); await run("UPDATE agents SET role = ? WHERE id = ?", b.role, a.id); }
      if (b.team_id !== undefined) {
        const t = await team(b.team_id);
        await run("UPDATE agents SET team_id = ? WHERE id = ?", t.id, a.id);
        await run("UPDATE conversations SET team_id = ? WHERE agent_id = ?", t.id, a.id); // sus chats lo acompañan
      }
      return Response.json({ ok: true });
    }
    if (b.action === "remove") {
      const a = await one("SELECT * FROM agents WHERE id = ? AND active = 1 AND company_id = ?", Number(b.id), companyId());
      if (!a) throw err("Persona no encontrada.", 404);
      if (!v.admin && !(v.leader && a.team_id === v.team_id && !isLeaderRole(a.role))) throw err("No puedes desconectar a esta persona.", 403);
      await run("UPDATE agents SET active = 0 WHERE id = ?", a.id);
      await run("UPDATE conversations SET agent_id = NULL WHERE agent_id = ?", a.id); // sus chats vuelven a la fila del área
      await run("DELETE FROM shares WHERE owner_id = ? OR to_agent = ?", a.id, a.id);
      return Response.json({ ok: true });
    }
    if (b.action === "inbox") {
      adminOnly();
      const id = Number(b.team_id) || 0;
      if (id) await team(id);
      await setSetting("inbox_team", id);
      return Response.json({ ok: true });
    }
    throw err("Acción no válida.");
  } catch (e) { return fail(e); }
}

export const GET = withTenant(getHandler);
export const POST = withTenant(postHandler);
