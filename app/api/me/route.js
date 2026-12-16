import { fail, getViewer, ROLES } from "@/lib/access.js";

export const dynamic = "force-dynamic";

/** Quién está usando Flux en este dispositivo (administrador o persona del equipo conectada con FluxLink). */
export async function GET(req) {
  try {
    const v = await getViewer(req);
    return Response.json({ id: v.id, admin: v.admin, leader: v.leader, role: v.role, roleName: ROLES[v.role] ?? "Administrador", name: v.name, code: v.code, team_id: v.team_id, team_name: v.team_name });
  } catch (e) { return fail(e); }
}
