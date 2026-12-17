import { fail, getViewer, staffOnly, withTenant } from "@/lib/access.js";
import { aiStatus } from "@/lib/ai.js";
import { all, getSetting, one, run, setSetting } from "@/lib/db.js";
import { getTraining, saveTraining } from "@/lib/flux.js";
import { LABELS, listTemplates } from "@/lib/brain/templates.js";
import { embedConfig } from "@/lib/brain/knowledge.js";
import { autonomy, decidePending, LEVELS, TOOLS } from "@/lib/brain/tools.js";
import { COMPANY_COOKIE, companyId, DEFAULT_COMPANY } from "@/lib/tenant.js";

export const dynamic = "force-dynamic";
const KINDS = ["info", "politica", "precio", "producto", "documento"];
const bad = (error, status = 400) => Response.json({ error }, { status });

/** Todo lo del Cerebro Flux de la empresa actual: mejoras pendientes, acciones por aprobar, conocimiento, ajustes. */
async function getHandler(req) {
  const no = await staffOnly(req); if (no) return no;
  const v = await getViewer(req), cid = companyId();
  const [improvements, pending, knowledge, runs, opportunities] = await Promise.all([
    all("SELECT * FROM improvements WHERE company_id = ? AND status = 'pendiente' ORDER BY hits DESC, id DESC LIMIT 50", cid),
    all("SELECT r.*, c.name AS conv_name FROM tool_runs r LEFT JOIN conversations c ON c.id = r.conv_id WHERE r.company_id = ? AND r.status = 'pendiente' ORDER BY r.id DESC LIMIT 50", cid),
    all("SELECT * FROM knowledge WHERE company_id = ? ORDER BY id DESC", cid),
    all("SELECT id, conv_id, tool, status, actor, created_at FROM tool_runs WHERE company_id = ? ORDER BY id DESC LIMIT 30", cid),
    all("SELECT o.*, c.name AS conv_name FROM opportunities o LEFT JOIN conversations c ON c.id = o.conv_id WHERE o.company_id = ? ORDER BY o.updated_at DESC LIMIT 30", cid),
  ]);
  const companies = v.admin ? await all("SELECT id, name, wa_phone_id, active FROM companies ORDER BY id") : [];
  return Response.json({
    company: await one("SELECT id, name, wa_phone_id FROM companies WHERE id = ?", cid), companies,
    templates: (await listTemplates()).map((x) => ({ ...x, label: LABELS[x.key] ?? x.key })),
    improvements, pending, knowledge, runs, opportunities,
    settings: { brain: (await getSetting("brain", true)) !== false, autonomy: await autonomy(), ai_cap: await getSetting("ai_cap", null) },
    tools: Object.fromEntries(Object.entries(TOOLS).map(([k, t]) => [k, t.desc])), levels: LEVELS, kinds: KINDS,
    ai: await aiStatus(), embeddings: embedConfig() ? embedConfig().model : null,
  });
}

/**
 * Acciones (las de empresas y ajustes, solo el administrador):
 *  improve {id, decision: "aprobar"|"descartar", answer}   aprobar = la respuesta queda como pregunta frecuente
 *  tool {id, approve}                                       aprueba o rechaza una acción pendiente
 *  kb_add {kind, title, text} · kb_update {id, ...} · kb_delete {id}
 *  tpl {id, active?} (activar o pausar)                      plantillas que Flux aprende
 *  settings {brain, autonomy, ai_cap}
 *  company_add {name} · company_update {id, name, wa_phone_id, active} · company_switch {id}
 */
async function postHandler(req) {
  const no = await staffOnly(req); if (no) return no;
  const v = await getViewer(req), cid = companyId(), b = await req.json().catch(() => ({}));
  try {
    switch (b.action) {
      case "improve": {
        const it = await one("SELECT * FROM improvements WHERE id = ? AND company_id = ? AND status = 'pendiente'", Number(b.id), cid);
        if (!it) return bad("Mejora no encontrada.", 404);
        if (b.decision === "aprobar") {
          const answer = String(b.answer ?? it.suggestion ?? "").trim().slice(0, 1500);
          if (answer.length < 3) return bad("Escribe la respuesta aprobada.");
          const t = await getTraining();
          await saveTraining({ ...t, faqs: [{ q: it.question.slice(0, 300), a: answer }, ...t.faqs] });
          await run("UPDATE improvements SET status = 'aprobada', suggestion = ? WHERE id = ?", answer, it.id);
        } else await run("UPDATE improvements SET status = 'descartada' WHERE id = ?", it.id);
        return Response.json({ ok: true });
      }
      case "tool": return Response.json(await decidePending(b.id, !!b.approve, { actor: v.admin ? "admin" : v.name }));
      case "kb_add": case "kb_update": {
        const kind = KINDS.includes(b.kind) ? b.kind : "info", title = String(b.title ?? "").trim().slice(0, 120), text = String(b.text ?? "").trim().slice(0, 20000);
        if (title.length < 2 || text.length < 3) return bad("Escribe un título y el contenido.");
        if (b.action === "kb_add") await run("INSERT INTO knowledge (company_id, kind, title, text) VALUES (?, ?, ?, ?)", cid, kind, title, text);
        else await run("UPDATE knowledge SET kind = ?, title = ?, text = ?, active = ? WHERE id = ? AND company_id = ?", kind, title, text, b.active === false ? 0 : 1, Number(b.id), cid);
        return Response.json({ ok: true });
      }
      case "tpl": await run("UPDATE templates SET active = ? WHERE id = ? AND company_id = ?", b.active ? 1 : 0, Number(b.id), cid); return Response.json({ ok: true });
      case "kb_delete": await run("DELETE FROM knowledge WHERE id = ? AND company_id = ?", Number(b.id), cid); return Response.json({ ok: true });
    }
    if (!v.admin) return bad("Solo el administrador puede cambiar esto.", 403);
    switch (b.action) {
      case "settings": {
        if (typeof b.brain === "boolean") await setSetting("brain", b.brain);
        if (b.autonomy && typeof b.autonomy === "object") {
          const cur = await autonomy(), a = b.autonomy, tools = { ...cur.tools };
          for (const [k, lv] of Object.entries(a.tools ?? {})) if (TOOLS[k] && LEVELS.includes(lv)) tools[k] = lv;
          const n = (x, d, max) => (Number.isInteger(Number(x)) && Number(x) >= 0 ? Math.min(max, Number(x)) : d);
          await setSetting("autonomy", { ai_off: typeof a.ai_off === "boolean" ? a.ai_off : cur.ai_off, ai_per_conv: n(a.ai_per_conv, cur.ai_per_conv, 50), max_per_conv: n(a.max_per_conv, cur.max_per_conv, 100), max_per_day: n(a.max_per_day, cur.max_per_day, 100000), tools });
        }
        if (b.ai_cap !== undefined) await setSetting("ai_cap", b.ai_cap === null || b.ai_cap === "" ? null : Math.max(0, Math.min(100000, Number(b.ai_cap) || 0)));
        return Response.json({ ok: true });
      }
      case "company_add": {
        const name = String(b.name ?? "").trim().slice(0, 80);
        if (name.length < 2) return bad("Escribe el nombre de la empresa.");
        const id = (await run("INSERT INTO companies (name) VALUES (?)", name)).lastInsertRowid;
        return Response.json({ ok: true, id: Number(id) });
      }
      case "company_update": {
        const id = Number(b.id), c = await one("SELECT * FROM companies WHERE id = ?", id);
        if (!c) return bad("Empresa no encontrada.", 404);
        const wa = b.wa_phone_id === undefined ? c.wa_phone_id : String(b.wa_phone_id ?? "").replace(/\D/g, "").slice(0, 30) || null;
        if (wa && (await one("SELECT 1 AS x FROM companies WHERE wa_phone_id = ? AND id <> ?", wa, id))) return bad("Ese número de WhatsApp ya es de otra empresa.");
        const active = id === DEFAULT_COMPANY ? 1 : b.active === false ? 0 : 1;
        await run("UPDATE companies SET name = ?, wa_phone_id = ?, active = ? WHERE id = ?", String(b.name ?? c.name).trim().slice(0, 80) || c.name, wa, active, id);
        return Response.json({ ok: true });
      }
      case "company_switch": {
        const id = Number(b.id);
        if (!(await one("SELECT 1 AS x FROM companies WHERE id = ? AND active = 1", id))) return bad("Empresa no encontrada.", 404);
        const res = Response.json({ ok: true });
        res.headers.append("set-cookie", `${COMPANY_COOKIE}=${id}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000${process.env.NODE_ENV === "production" ? "; Secure" : ""}`);
        return res;
      }
    }
    return bad("Acción no válida.");
  } catch (e) { return fail(e); }
}

export const GET = withTenant(getHandler);
export const POST = withTenant(postHandler);
