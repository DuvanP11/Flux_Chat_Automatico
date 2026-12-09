import { run } from "@/lib/db.js";
import { addLesson, getTraining, listLessons, saveTraining } from "@/lib/flux.js";

export const dynamic = "force-dynamic";

export async function GET() {
  return Response.json({ training: getTraining(), lessons: listLessons() });
}

export async function PUT(req) {
  const b = await req.json().catch(() => null);
  if (!b || typeof b !== "object") return Response.json({ error: "Datos inválidos." }, { status: 400 });
  return Response.json({ training: saveTraining(b) });
}

/** Lecciones: { action: "add", text } | { action: "toggle", id, active } | { action: "delete", id } */
export async function POST(req) {
  const b = await req.json().catch(() => ({}));
  try {
    if (b.action === "add") addLesson(b.text);
    else if (b.action === "toggle") run("UPDATE lessons SET active = ? WHERE id = ?", b.active ? 1 : 0, Number(b.id));
    else if (b.action === "delete") run("DELETE FROM lessons WHERE id = ?", Number(b.id));
    else return Response.json({ error: "Acción no válida." }, { status: 400 });
  } catch (e) { return Response.json({ error: e.message }, { status: 400 }); }
  return Response.json({ lessons: listLessons() });
}
