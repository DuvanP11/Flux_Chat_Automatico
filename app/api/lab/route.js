import { companyId } from "@/lib/tenant.js";
import { staffOnly, withTenant } from "@/lib/access.js";
import { all, one, run } from "@/lib/db.js";
import { addLesson, createConv, getTraining, saveTraining } from "@/lib/flux.js";

export const dynamic = "force-dynamic";

async function getHandler(req) {
  const no = await staffOnly(req); if (no) return no;
  const convs = await all("SELECT c.id, c.name, c.company, c.status, c.created_at, (SELECT count(*) FROM messages m WHERE m.conv_id = c.id) AS n FROM conversations c WHERE kind = 'lab' AND c.company_id = ? ORDER BY id DESC LIMIT 20", companyId());
  const s = (await one(`SELECT sum(m.status = 'ok') AS ok, sum(m.status = 'corrected') AS corrected, sum(m.status = 'pending') AS pending
    FROM messages m JOIN conversations c ON c.id = m.conv_id WHERE c.kind = 'lab' AND m.role = 'flux' AND c.company_id = ?`, companyId())) ?? {};
  const ok = Number(s.ok ?? 0), corrected = Number(s.corrected ?? 0);
  return Response.json({ convs, stats: { ok, corrected, pending: Number(s.pending ?? 0), accuracy: ok + corrected ? Math.round((ok / (ok + corrected)) * 100) : null } });
}

/**
 * { action: "start", name, company }               → nueva conversación de prueba
 * { action: "ok", msgId }                           → el mensaje de Flux estuvo bien
 * { action: "correct", msgId, reply, rule, saveFaq } → corrige: reescribe el mensaje, guarda la regla como lección y,
 *                                                     si se pide, guarda «lo que dijo el cliente → respuesta correcta» como pregunta frecuente
 *                                                     (así Flux lo aprende también sin IA).
 */
async function postHandler(req) {
  const no = await staffOnly(req); if (no) return no;
  const b = await req.json().catch(() => ({}));
  try {
    if (b.action === "start") return Response.json({ conv: await createConv({ kind: "lab", name: b.name || "Cliente de prueba", company: b.company }) });
    const m = await one("SELECT m.*, c.kind FROM messages m JOIN conversations c ON c.id = m.conv_id WHERE m.id = ? AND c.company_id = ?", Number(b.msgId), companyId());
    if (!m || m.kind !== "lab" || m.role !== "flux") return Response.json({ error: "Mensaje no encontrado." }, { status: 404 });
    if (b.action === "ok") { await run("UPDATE messages SET status = 'ok' WHERE id = ?", m.id); return Response.json({ ok: true }); }
    if (b.action === "correct") {
      const reply = String(b.reply ?? "").trim().slice(0, 1500), rule = String(b.rule ?? "").trim();
      if (!reply && !rule) return Response.json({ error: "Escribe la respuesta correcta, una regla, o ambas." }, { status: 400 });
      const learned = [];
      if (reply && reply !== m.text) await run("UPDATE messages SET text = ?, original = coalesce(original, ?), status = 'corrected' WHERE id = ?", reply, m.text, m.id);
      else await run("UPDATE messages SET status = 'corrected' WHERE id = ?", m.id);
      // Si ese mensaje salió de una plantilla y lo corrigieron, la plantilla deja de usarse.
      const d = reply && reply !== m.text ? await one("SELECT data FROM decisions WHERE msg_id = ? AND company_id = ?", m.id, companyId()) : null;
      const tpl = d && JSON.parse(d.data).plantilla;
      if (tpl) { await run("UPDATE templates SET active = 0 WHERE id = ? AND company_id = ?", tpl, companyId()); learned.push("esa plantilla quedó en pausa"); }
      if (rule) { await addLesson(rule); learned.push("la regla quedó como lección"); }
      if (b.saveFaq && reply) {
        const prev = await one("SELECT text FROM messages WHERE conv_id = ? AND id < ? AND role = 'client' ORDER BY id DESC LIMIT 1", m.conv_id, m.id);
        if (prev) {
          const t = await getTraining();
          await saveTraining({ ...t, faqs: [{ q: prev.text.slice(0, 300), a: reply }, ...t.faqs] });
          learned.push("la respuesta quedó como pregunta frecuente");
        }
      }
      return Response.json({ ok: true, learned });
    }
    return Response.json({ error: "Acción no válida." }, { status: 400 });
  } catch (e) { return Response.json({ error: e.message }, { status: 400 }); }
}

export const GET = withTenant(getHandler);
export const POST = withTenant(postHandler);
