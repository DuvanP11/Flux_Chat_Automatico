import { companyId } from "@/lib/tenant.js";
import { fail, getViewer, normCode, withTenant } from "@/lib/access.js";
import { all, one, run } from "@/lib/db.js";

export const dynamic = "force-dynamic";
const err = (msg, status = 400) => Object.assign(new Error(msg), { status });

/** «Compartir con equipo o con alguna persona»: qué compartes tú, qué te comparten y tu ID. */
async function getHandler(req) {
  try {
    const v = await getViewer(req);
    const teams = await all("SELECT id, name FROM teams WHERE company_id = ? ORDER BY name", companyId());
    if (v.admin) return Response.json({ me: { admin: true }, teams, mine: [], withMe: [] });
    const mine = await all(`SELECT s.id, s.to_agent, s.to_team, a.name AS agent_name, a.code AS agent_code, t.name AS team_name
      FROM shares s LEFT JOIN agents a ON a.id = s.to_agent LEFT JOIN teams t ON t.id = s.to_team WHERE s.owner_id = ? ORDER BY s.id DESC`, v.id);
    const withMe = await all(`SELECT s.id, s.to_team, o.name AS owner_name, o.code AS owner_code, t.name AS team_name
      FROM shares s JOIN agents o ON o.id = s.owner_id AND o.active = 1 LEFT JOIN teams t ON t.id = s.to_team
      WHERE s.to_agent = ? OR (s.to_team IS NOT NULL AND s.to_team = ?) ORDER BY s.id DESC`, v.id, v.team_id ?? -1);
    return Response.json({ me: { admin: false, name: v.name, code: v.code, role: v.role, team_name: v.team_name }, teams, mine, withMe });
  } catch (e) { return fail(e); }
}

/** { code } comparte tus chats con una persona (por su ID) · { team_id } con toda un área. Los chats restringidos no se comparten. */
async function postHandler(req) {
  try {
    const v = await getViewer(req);
    if (v.admin) throw err("El administrador ya ve todos los chats; compartir es para las personas del equipo.");
    const b = await req.json().catch(() => ({}));
    if (b.code) {
      const to = await one("SELECT id, name FROM agents WHERE code = ? AND active = 1 AND company_id = ?", normCode(b.code), companyId());
      if (!to) throw err("No hay ninguna persona con ese ID.", 404);
      if (to.id === v.id) throw err("Ese es tu propio ID.");
      if (!(await one("SELECT 1 AS x FROM shares WHERE owner_id = ? AND to_agent = ?", v.id, to.id))) await run("INSERT INTO shares (owner_id, to_agent) VALUES (?, ?)", v.id, to.id);
      return Response.json({ ok: true, to: to.name });
    }
    const t = await one("SELECT id, name FROM teams WHERE id = ? AND company_id = ?", Number(b.team_id), companyId());
    if (!t) throw err("Escribe un ID o elige un área.");
    if (!(await one("SELECT 1 AS x FROM shares WHERE owner_id = ? AND to_team = ?", v.id, t.id))) await run("INSERT INTO shares (owner_id, to_team) VALUES (?, ?)", v.id, t.id);
    return Response.json({ ok: true, to: t.name });
  } catch (e) { return fail(e); }
}

/** ?id= deja de compartir. */
async function deleteHandler(req) {
  try {
    const v = await getViewer(req);
    const id = Number(new URL(req.url).searchParams.get("id"));
    await run("DELETE FROM shares WHERE id = ? AND (owner_id = ? OR ? = 1)", id, v.id, v.admin ? 1 : 0);
    return Response.json({ ok: true });
  } catch (e) { return fail(e); }
}

export const GET = withTenant(getHandler);
export const POST = withTenant(postHandler);
export const DELETE = withTenant(deleteHandler);
