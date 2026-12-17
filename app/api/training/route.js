import { companyId } from "@/lib/tenant.js";
import { staffOnly, withTenant } from "@/lib/access.js";
import { run } from "@/lib/db.js";
import { addLesson, getTraining, listLessons, saveTraining } from "@/lib/flux.js";

export const dynamic = "force-dynamic";

async function getHandler(req) {
  const no = await staffOnly(req); if (no) return no;
  return Response.json({ training: await getTraining(), lessons: await listLessons() });
}

async function putHandler(req) {
  const no = await staffOnly(req); if (no) return no;
  const b = await req.json().catch(() => null);
  if (!b || typeof b !== "object") return Response.json({ error: "Datos inválidos." }, { status: 400 });
  return Response.json({ training: await saveTraining(b) });
}

/** Lecciones: { action: "add", text } | { action: "toggle", id, active } | { action: "delete", id } */
async function postHandler(req) {
  const no = await staffOnly(req); if (no) return no;
  const b = await req.json().catch(() => ({}));
  try {
    if (b.action === "add") await addLesson(b.text);
    else if (b.action === "toggle") await run("UPDATE lessons SET active = ? WHERE id = ? AND company_id = ?", b.active ? 1 : 0, Number(b.id), companyId());
    else if (b.action === "delete") await run("DELETE FROM lessons WHERE id = ? AND company_id = ?", Number(b.id), companyId());
    else return Response.json({ error: "Acción no válida." }, { status: 400 });
  } catch (e) { return Response.json({ error: e.message }, { status: 400 }); }
  return Response.json({ lessons: await listLessons() });
}

export const GET = withTenant(getHandler);
export const PUT = withTenant(putHandler);
export const POST = withTenant(postHandler);
