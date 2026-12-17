// Herramientas de Flux: funciones fijas y validadas (nunca SQL libre). Antes de ejecutar cada una se comprueba:
// empresa del chat, nivel de autonomía de la empresa para esa herramienta, topes por conversación y por día,
// e idempotencia (la misma acción con los mismos datos no se repite). Todo queda en tool_runs.
import { all, getSetting, one, run } from "../db.js";
import { companyId } from "../tenant.js";

// Niveles: off (apagada) · sugerir (solo se registra como sugerencia) · aprobar (queda pendiente de una persona) · auto.
export const LEVELS = ["off", "sugerir", "aprobar", "auto"];
export const DEFAULT_AUTONOMY = {
  ai_off: false, // interruptor: apaga la IA al instante (Flux sigue con su comprensión propia)
  max_per_conv: 8, max_per_day: 300,
  ai_per_conv: 4, // respuestas con IA por chat: se reservan para lo que las plantillas no resuelven
  tools: { consultar_conocimiento: "auto", consultar_estado: "auto", registrar_necesidad: "auto", crear_oportunidad: "auto", registrar_venta: "auto", solicitar_asesor: "auto", transferir_area: "auto" },
};
export async function autonomy() {
  const a = await getSetting("autonomy", {});
  return { ...DEFAULT_AUTONOMY, ...a, tools: { ...DEFAULT_AUTONOMY.tools, ...(a.tools ?? {}) } };
}

const str = (max) => (v) => typeof v === "string" && v.trim().length > 0 && v.length <= max;
const int = (min, max) => (v) => Number.isInteger(v) && v >= min && v <= max;

/** Catálogo. `run(args, ctx)` recibe el chat ya validado como de la empresa actual. */
export const TOOLS = {
  consultar_conocimiento: {
    desc: "Busca en el conocimiento aprobado de la empresa. args: {consulta}",
    args: { consulta: str(300) },
    run: async ({ consulta }, ctx) => (await ctx.search(consulta)).map((r) => ({ fuente: r.source, puntaje: r.score, texto: r.text.slice(0, 400) })),
  },
  consultar_estado: {
    desc: "Estado del chat: etapa, interés y si lo atiende una persona. args: {}",
    args: {},
    run: async (_, { conv }) => ({ etapa: conv.stage, estado: conv.status, modo: conv.mode, interes: conv.interest }),
  },
  registrar_necesidad: {
    desc: "Guarda la necesidad del cliente en su ficha. args: {necesidad}",
    args: { necesidad: str(300) },
    run: async ({ necesidad }, ctx) => { ctx.mem.need = necesidad.trim(); return { ok: true }; },
  },
  crear_oportunidad: {
    desc: "Crea o actualiza la oportunidad comercial del chat. args: {resumen, interes}",
    args: { resumen: str(600), interes: int(0, 100) },
    run: async ({ resumen, interes }, { conv, mem }) => {
      const o = await one("SELECT id FROM opportunities WHERE company_id = ? AND conv_id = ? AND status = 'abierta'", companyId(), conv.id);
      if (o) await run("UPDATE opportunities SET summary = ?, interest = ?, need = ?, updated_at = datetime('now') WHERE id = ?", resumen, interes, mem?.need ?? null, o.id);
      else await run("INSERT INTO opportunities (company_id, conv_id, need, summary, interest) VALUES (?, ?, ?, ?, ?)", companyId(), conv.id, mem?.need ?? null, resumen, interes);
      return { ok: true, oportunidad: o ? "actualizada" : "creada" };
    },
  },
  registrar_venta: {
    desc: "Registra la venta que Flux cerró (oportunidad ganada). args: {resumen}",
    args: { resumen: str(1000) },
    run: async ({ resumen }, { conv, mem }) => {
      const o = await one("SELECT id FROM opportunities WHERE company_id = ? AND conv_id = ? AND status = 'abierta'", companyId(), conv.id);
      if (o) await run("UPDATE opportunities SET summary = ?, interest = 100, need = coalesce(?, need), status = 'ganada', updated_at = datetime('now') WHERE id = ?", resumen, mem?.need ?? null, o.id);
      else await run("INSERT INTO opportunities (company_id, conv_id, need, summary, interest, status) VALUES (?, ?, ?, ?, 100, 'ganada')", companyId(), conv.id, mem?.need ?? null, resumen);
      await run("UPDATE conversations SET status = 'ganado' WHERE id = ? AND company_id = ?", conv.id, companyId());
      return { ok: true };
    },
  },
  solicitar_asesor: {
    desc: "Pasa el chat a un asesor humano con la ficha de traspaso. args: {motivo}",
    args: { motivo: str(200) },
    run: async ({ motivo }, ctx) => { ctx.handoffReason = motivo; return { ok: true }; },
  },
  transferir_area: {
    desc: "Pasa el chat a un área de FluxLink (Ventas, Cobros…). args: {area}",
    args: { area: str(60) },
    run: async ({ area }, { conv }) => {
      const teams = await all("SELECT id, name FROM teams WHERE company_id = ?", companyId());
      const t = teams.find((x) => x.name.toLowerCase() === area.trim().toLowerCase()) ?? teams.find((x) => x.name.toLowerCase().includes(area.trim().toLowerCase()));
      if (!t) return { ok: false, error: `No existe el área «${area}».` };
      await run("UPDATE conversations SET team_id = ?, agent_id = NULL WHERE id = ? AND company_id = ?", t.id, conv.id, companyId());
      return { ok: true, area: t.name };
    },
  },
};

function validate(def, args) {
  if (!args || typeof args !== "object" || Array.isArray(args)) return "los datos deben ser un objeto";
  for (const k of Object.keys(args)) if (!def.args[k]) return `dato no permitido «${k}»`;
  for (const [k, ok] of Object.entries(def.args)) if (!ok(args[k])) return `dato inválido o faltante «${k}»`;
  return null;
}
const FINAL = new Set(["registrar_venta", "crear_oportunidad", "transferir_area"]);
const stable = (o) => JSON.stringify(Object.keys(o ?? {}).sort().reduce((a, k) => ((a[k] = o[k]), a), {}));

/**
 * Ejecuta una herramienta para un chat. ctx: { conv, mem, search, actor }.
 * Devuelve { status: "ok"|"sugerida"|"pendiente"|"bloqueada"|"error", result?, error? }.
 */
export async function runTool(name, args, ctx) {
  const cid = companyId(), def = TOOLS[name], actor = ctx.actor ?? "flux";
  const log = async (status, result) => (await run("INSERT INTO tool_runs (company_id, conv_id, tool, args, idem, status, result, actor) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    cid, ctx.conv?.id ?? null, String(name).slice(0, 40), stable(args).slice(0, 2000), `${name}:${ctx.conv?.id}:${stable(args)}`.slice(0, 300), status, result == null ? null : JSON.stringify(result).slice(0, 4000), actor)).lastInsertRowid;
  const deny = async (error) => { await log("bloqueada", { error }); return { status: "bloqueada", error }; };
  if (!def) return deny(`herramienta desconocida «${name}»`);
  if (!ctx.conv || Number(ctx.conv.company_id) !== cid) return deny("el chat no es de esta empresa");
  const bad = validate(def, args ?? {}); if (bad) return deny(bad);
  const a = await autonomy(), level = a.tools[name] ?? "off";
  if (level === "off") return deny("herramienta apagada para esta empresa");
  if (actor === "flux") {
    const n = (await one("SELECT count(*) AS n FROM tool_runs WHERE company_id = ? AND conv_id = ? AND status = 'ok'", cid, ctx.conv.id)).n;
    // Cerrar o transferir nunca se queda a medias por el tope: son las acciones finales del chat.
    if (n >= a.max_per_conv && !FINAL.has(name)) return deny("tope de acciones por conversación");
    const d = (await one("SELECT count(*) AS n FROM tool_runs WHERE company_id = ? AND status = 'ok' AND created_at >= datetime('now', '-1 day')", cid)).n;
    if (d >= a.max_per_day) return deny("tope de acciones por día");
    if (level === "sugerir") { await log("sugerida"); return { status: "sugerida" }; }
    if (level === "aprobar") { await log("pendiente"); return { status: "pendiente" }; }
  }
  const idem = `${name}:${ctx.conv.id}:${stable(args)}`.slice(0, 300);
  const prev = !["consultar_conocimiento", "consultar_estado"].includes(name) && await one("SELECT result FROM tool_runs WHERE company_id = ? AND idem = ? AND status = 'ok' AND created_at >= datetime('now', '-10 minutes')", cid, idem);
  if (prev) return { status: "ok", result: JSON.parse(prev.result ?? "null"), repeated: true };
  try { const result = await def.run(args ?? {}, ctx); await log(result?.ok === false ? "error" : "ok", result); return { status: result?.ok === false ? "error" : "ok", result }; }
  catch (e) { await log("error", { error: e.message }); return { status: "error", error: e.message }; }
}

/** Una persona aprueba (ejecuta) o rechaza una acción pendiente. */
export async function decidePending(id, approve, ctx) {
  const r = await one("SELECT * FROM tool_runs WHERE id = ? AND company_id = ? AND status = 'pendiente'", Number(id), companyId());
  if (!r) throw new Error("Acción no encontrada o ya decidida.");
  await run("UPDATE tool_runs SET status = ? WHERE id = ?", approve ? "aprobada" : "rechazada", r.id);
  if (!approve) return { status: "rechazada" };
  const conv = await one("SELECT * FROM conversations WHERE id = ? AND company_id = ?", r.conv_id, companyId());
  return runTool(r.tool, JSON.parse(r.args), { ...ctx, conv, actor: ctx.actor ?? "persona" });
}
