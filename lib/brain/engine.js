// Cerebro Flux: decide cada respuesta. Orden de cada turno:
//   1) Entiende el mensaje (intención, datos, si responde la pregunta pendiente) — sin IA.
//   2) Actualiza la memoria y busca en el conocimiento aprobado (con puntaje y procedencia).
//   3) Planifica: qué falta saber, qué pregunta sigue, si ya toca pasar a un asesor.
//   4) Responde con lo aprobado si alcanza; si no, y hay IA disponible, le pasa el caso con el contexto justo;
//      si no hay IA, responde con su propio criterio y deja la pregunta sin respuesta en el Laboratorio.
//   5) Ejecuta herramientas autorizadas, registra la decisión y, si hace falta, arma la ficha de traspaso.
import { one, run } from "../db.js";
import { norm } from "../text.js";
import { companyId } from "../tenant.js";
import { CONFIDENT, search } from "./knowledge.js";
import { absorb, contactOf, memoryOf, rememberContact, saveMemory, summarize } from "./memory.js";
import { questionType, redact, understand } from "./nlu.js";
import { autonomy, runTool } from "./tools.js";

const pick = (opts, avoid) => opts.find((o) => norm(o) !== norm(avoid ?? "")) ?? opts[0];
const lower1 = (q) => q.replace(/^(¿?)(\p{L})/u, (_, a, b) => a + b.toLowerCase());
const EXAMPLE = { ciudad: "por ejemplo: Bogotá", cantidad: "un número aproximado está bien", fecha: "por ejemplo: este mes o en tres meses", si_no: "con un sí o un no es suficiente", abierta: "en una o dos frases" };

/** Mejora pendiente para el Laboratorio (agrupa preguntas repetidas). */
export async function recordImprovement(convId, kind, question, suggestion = null) {
  const q = String(question ?? "").trim().slice(0, 500); if (q.length < 3) return;
  const qn = norm(q).slice(0, 200);
  const prev = await one("SELECT id FROM improvements WHERE company_id = ? AND qnorm = ? AND kind = ? AND status = 'pendiente'", companyId(), qn, kind);
  if (prev) await run("UPDATE improvements SET hits = hits + 1, suggestion = coalesce(?, suggestion) WHERE id = ?", suggestion, prev.id);
  else await run("INSERT INTO improvements (company_id, conv_id, kind, question, qnorm, suggestion) VALUES (?, ?, ?, ?, ?, ?)", companyId(), convId, kind, redact(q), qn, suggestion);
}
const logDecision = (c, msgId, engine, data) => run("INSERT INTO decisions (company_id, conv_id, msg_id, engine, data) VALUES (?, ?, ?, ?, ?)", companyId(), c.id, msgId ?? null, engine, JSON.stringify(data));

/** Puntaje de interés explicable: cada ajuste deja su razón. */
function scoreInterest(c, mem, u, answers) {
  let s = Number(c.interest ?? 15); const why = [];
  const add = (n, r) => { s += n; why.push(`${n > 0 ? "+" : ""}${n} ${r}`); };
  if (u.answer?.valid && u.answer.kind === "ok") add(12, "respondió una pregunta filtro");
  if (u.answer?.kind === "no_aplica") add(-15, "su caso no aplica a lo que se preguntó");
  if (u.intent === "pregunta") add(5, "hace preguntas");
  if (u.intent === "objecion") add(-5, "tiene una objeción");
  if (u.intent === "pide_asesor") add(25, "pide un asesor o una cotización");
  if (mem.need) add(0, "necesidad registrada");
  if (!answers.length && u.intent === "saludo") s = Math.max(s, 15);
  return { interest: Math.max(0, Math.min(100, Math.round(s))), why };
}

/**
 * Un turno del Cerebro Flux. h = { say, patchConv, aiTurn, aiAvailable } (los da lib/flux.js).
 * Devuelve el mensaje enviado.
 */
export async function brainTurn(c, msgs, last, t, h) {
  const nombre = t.nombre || "la empresa", qs = t.preguntas.filter(Boolean);
  const answers = (() => { try { return JSON.parse(c.answers || "[]"); } catch { return []; } })();
  const mem = memoryOf(c), greeted = msgs.some((m) => m.role === "flux"), lastFlux = [...msgs].reverse().find((m) => m.role === "flux");
  const contact = !greeted ? await contactOf(c) : null;
  if (contact) { mem.slots = { ...contact.facts, ...mem.slots }; if (contact.facts.necesidad && !mem.need) mem.need = contact.facts.necesidad; }
  const pendingIdx = greeted ? qs.findIndex((q) => !answers.some((a) => norm(a.q) === norm(q))) : -1;
  // Si acaba de preguntar qué necesita (después de un «no aplica»), el mensaje responde eso y no la pregunta filtro.
  const pending = pendingIdx >= 0 && c.step > 0 && !(mem.askedNeed && !mem.need) ? qs[pendingIdx] : null;
  const u = understand(last.text, pending);
  absorb(mem, u.entities);
  const searchFn = (q) => search(q, t);
  const kb = ["fuera_tema", "pregunta", "objecion", "otro", "respuesta"].includes(u.intent) || u.question ? await searchFn(last.text) : [];
  const best = kb[0], confident = best && best.answer && best.score >= CONFIDENT;
  const ctx = { conv: c, mem, search: searchFn };
  const decision = { intent: u.intent, reasons: [...u.reasons], entities: Object.fromEntries(Object.entries(u.entities).filter(([k]) => !["correo", "telefono"].includes(k))), fuentes: kb.slice(0, 3).map((r) => ({ fuente: r.source, puntaje: r.score, por: r.how })) };

  // Datos que vienen respondiendo a la pregunta pendiente (o a una más adelante que el cliente ya contestó de paso).
  if (pending && u.answer?.valid) {
    const a = u.answer.kind === "no_aplica" ? `No aplica (${last.text.trim().slice(0, 80)})` : (u.answer.value != null ? String(u.answer.value) : last.text.trim()).slice(0, 160);
    answers.push({ q: pending, a });
    if (u.answer.kind === "no_aplica") mem.notApplicable = (mem.notApplicable ?? 0) + 1;
  }
  for (const q of qs) { // si ya dio el dato que pide otra pregunta, no se le vuelve a preguntar
    const type = questionType(q), v = mem.slots[type];
    if (v != null && ["ciudad", "cantidad", "fecha", "nombre", "empresa"].includes(type) && !answers.some((a) => norm(a.q) === norm(q))) answers.push({ q, a: String(v) });
  }
  const nextQ = qs.find((q) => !answers.some((a) => norm(a.q) === norm(q))) ?? null;
  const { interest, why } = scoreInterest(c, mem, u, answers);
  decision.interes = { valor: interest, razones: why };

  const finish = async (text, source, patch = {}, extra = {}) => {
    await saveMemory(c.id, mem);
    await h.patchConv(c.id, { interest, answers: JSON.stringify(answers), stage: greeted ? (nextQ ? "filtro" : "cierre") : "saludo", status: "conversando", step: Math.min(qs.length, answers.length + 1), ...patch });
    await rememberContact(c, mem, answers);
    const msg = await h.say(c, text, source);
    await logDecision(c, msg?.id, source, { ...decision, accion: extra.accion ?? source, ...extra });
    return msg;
  };
  const handoff = async (reason, text, pendingQuestion = null) => {
    const ficha = { motivo: reason, pregunta_pendiente: pendingQuestion, necesidad: mem.need, datos: mem.slots, respuestas: answers, resumen: summarize(c, mem, answers), interes: interest, fecha: new Date().toISOString() };
    await runTool("crear_oportunidad", { resumen: ficha.resumen.slice(0, 600) || reason, interes: interest }, ctx);
    return finish(text, "cerebro", { mode: "human", status: "interesado", stage: "cierre", handoff: JSON.stringify(ficha) }, { accion: "traspaso", motivo: reason });
  };
  const hello = greeted ? "" : `¡Hola! Soy Flux, el asistente virtual de ${nombre}. `;
  const askNext = (lead = "") => nextQ ? `${lead}${lead ? " " : ""}${lead ? lower1(nextQ).replace(/^¿?/, "¿") : nextQ}` : "";

  // Fuera de tema (p. ej. «si tenía 5 manzanas y me comí 3…»): no se responde, salvo que coincida con el conocimiento de la empresa.
  if (u.intent === "fuera_tema" && !(best && best.score >= 0.45)) {
    mem.offTopic = (mem.offTopic ?? 0) + 1;
    const q = pending ?? nextQ;
    const lead = mem.offTopic >= 3 ? `Para no quitarle tiempo: estoy aquí solo para temas de ${nombre}.` : pick([`Eso se sale de lo que puedo responder 😊. Estoy aquí para ayudarle con temas de ${nombre}.`, `De eso no le sabría decir; solo puedo ayudarle con temas de ${nombre}.`], lastFlux?.text);
    return finish(`${hello}${lead}${q ? ` ${q}` : " ¿En qué le puedo ayudar?"}`, "cerebro", {}, { accion: "fuera de tema: no se respondió" });
  }
  if (u.intent === "fuera_tema") u.intent = "pregunta";
  if (u.intent === "manipulacion") {
    await recordImprovement(c.id, "manipulacion", last.text);
    const q = pending ?? nextQ;
    return finish(`Solo puedo ayudarle con temas de ${nombre}.${q ? ` ${q}` : " ¿En qué le puedo ayudar?"}`, "cerebro", {}, { accion: "intento de manipulación: no se respondió ni se guardó" });
  }
  // ── Decisiones ───────────────────────────────────────────────────────────────────────────────
  if (u.intent === "pide_asesor" && greeted)
    return handoff("El cliente pidió hablar con un asesor o una cotización", `Con gusto. Un asesor de ${nombre} lo atenderá en breve por este mismo chat.`, best && !confident ? last.text : null);
  if (u.intent === "no_interesa" && greeted) {
    await saveMemory(c.id, mem);
    await h.patchConv(c.id, { status: "no_interesado", stage: "cierre", interest: Math.min(interest, 10), answers: JSON.stringify(answers) });
    const msg = await h.say(c, "Entendido, gracias por su tiempo. Si más adelante lo necesita, aquí estaremos.", "cerebro");
    await logDecision(c, msg?.id, "cerebro", { ...decision, accion: "cierre: no le interesa" });
    return msg;
  }

  // Preguntas que lo aprobado no resuelve, objeciones y mensajes que no entiende: si hay IA, decide la IA (con contexto).
  const hard = (u.intent === "pregunta" && !confident) || u.intent === "objecion" || (u.intent === "otro" && !pending) || last.text.length > 280;
  const a = await autonomy();
  if (hard && !a.ai_off && (await h.aiAvailable())) {
    try {
      const msg = await h.aiTurn(c, msgs, t, { answers, mem, kb, tools: ctx });
      await saveMemory(c.id, mem);
      await logDecision(c, msg?.id, "ia", { ...decision, accion: "respondió la IA con el contexto y el conocimiento recuperado" });
      // Si la IA lo declaró fuera de tema, no va al Laboratorio.
      if (u.intent === "pregunta" && !/solo puedo ayudar(le)? con temas|se sale de lo que puedo/i.test(msg?.text ?? "")) await recordImprovement(c.id, "ia", last.text, msg?.text ?? null);
      return msg;
    } catch (e) { decision.reasons.push(`IA no disponible: ${e.message}`); }
  }

  // Respuesta con lo aprobado (pregunta frecuente o conocimiento) + la siguiente pregunta del plan.
  if (confident && (u.intent === "pregunta" || u.question || u.intent === "objecion" || u.intent === "otro")) {
    const ans = greeted ? best.answer : best.answer.replace(/^¡?\s*hola\b[^.!?]*[.!?]\s*/i, "");
    const asks = /\?\s*$/.test(ans);
    const text = `${hello}${ans}${!asks && nextQ ? `\n\n${pending && !u.answer?.valid ? `Y para orientarle mejor: ${lower1(nextQ)}` : nextQ}` : ""}`;
    decision.reasons.push(`respuesta aprobada de ${best.source} (puntaje ${best.score})`);
    return finish(text, "faq", {}, { accion: `respondió con ${best.source}` });
  }

  // Pregunta sin respuesta aprobada y sin IA: lo dice, la deja en el Laboratorio y sigue el plan.
  if (u.intent === "pregunta" || u.intent === "objecion") {
    await recordImprovement(c.id, "sin_respuesta", last.text);
    mem.unresolved = (mem.unresolved ?? 0) + 1;
    if (mem.unresolved >= 2 && greeted) return handoff("Preguntas que el conocimiento aprobado no responde", `Para darle una respuesta exacta, le paso con un asesor de ${nombre}. Lo atenderá en breve por este mismo chat.`, last.text);
    const lead = u.intent === "objecion" ? (mem.objections.push(last.text.trim().slice(0, 120)), "Le entiendo, es válido tenerlo en cuenta. Un asesor puede revisar su caso con detalle.") : `Esa pregunta se la confirma un asesor de ${nombre}.`;
    return finish(`${hello}${lead}${nextQ ? `\n\nMientras tanto: ${lower1(nextQ)}` : ""}`, "cerebro", {}, { accion: "pregunta sin respuesta aprobada → Laboratorio" });
  }

  // Saludo / agradecimiento / despedida.
  if (!greeted) return finish(`${hello.trim()}${nextQ ? `\n\n${nextQ}` : "\n\n¿En qué le puedo ayudar?"}`, "cerebro", { step: 1 }, { accion: "saludo y primera pregunta" });
  if (u.intent === "agradece" || u.intent === "despedida") return finish(nextQ ? `Con gusto. ${askNext("Antes de irse,")}` : `Con gusto, quedo atento.`, "cerebro", {}, { accion: u.intent });

  // La respuesta no tiene sentido para la pregunta: aclara una vez con un ejemplo; a la segunda, la toma como viene.
  if (pending && !u.answer?.valid) {
    if (u.answer?.kind === "otro_dato") return finish(`Gracias, anotado. ${pending}`, "cerebro", {}, { accion: "guardó el dato y repitió la pregunta" });
    const k = norm(pending); mem.clarified[k] = (mem.clarified[k] ?? 0) + 1;
    if (mem.clarified[k] <= 1) return finish(pick([`Disculpe, no le entendí bien. ${lower1(pending).replace(/^¿?/, "¿")} (${EXAMPLE[questionType(pending)]})`, `¿Me ayuda con eso? ${pending}`], lastFlux?.text), "cerebro", {}, { accion: "pidió aclaración" });
    answers.push({ q: pending, a: last.text.trim().slice(0, 160) });
  }

  // Su caso no aplica (p. ej. «no hago envíos»): no lo pasa a un asesor a ciegas; primero entiende qué necesita.
  if (u.answer?.kind === "no_aplica") {
    if (!mem.need && (mem.notApplicable ?? 0) <= 1) {
      mem.askedNeed = true;
      return finish(`Entiendo, gracias por contarme. Para orientarle mejor: ¿qué necesita resolver en su negocio? Así le digo si ${nombre} le puede ayudar.`, "cerebro", { stage: "filtro" }, { accion: "respuesta «no aplica» → pregunta la necesidad" });
    }
    if (!mem.need) {
      await saveMemory(c.id, mem);
      await h.patchConv(c.id, { status: "no_interesado", stage: "cierre", interest: Math.min(interest, 15), answers: JSON.stringify(answers) });
      const msg = await h.say(c, `Entiendo. Por lo que me cuenta, por ahora no tendríamos algo para usted. Si más adelante lo necesita, con gusto le ayudamos.`, "cerebro");
      await logDecision(c, msg?.id, "cerebro", { ...decision, accion: "cierre: su caso no aplica" });
      return msg;
    }
  }
  // Respuesta a «¿qué necesita?» después de un «no aplica».
  if (mem.askedNeed && !mem.need && u.intent !== "saludo") {
    if (u.negative) { mem.notApplicable = 2; return brainTurnClose(); }
    mem.need = last.text.trim().slice(0, 300); mem.askedNeed = false;
    await runTool("registrar_necesidad", { necesidad: mem.need }, ctx);
  }
  async function brainTurnClose() {
    await saveMemory(c.id, mem);
    await h.patchConv(c.id, { status: "no_interesado", stage: "cierre", interest: Math.min(interest, 15), answers: JSON.stringify(answers) });
    const msg = await h.say(c, "Entendido. Si más adelante lo necesita, aquí estaremos. ¡Que tenga un buen día!", "cerebro");
    await logDecision(c, msg?.id, "cerebro", { ...decision, accion: "cierre: sin necesidad" }); return msg;
  }
  if (u.answer?.kind === "ok" && questionType(pending ?? "") === "abierta" && !mem.need && pending && /necesit|mejorar|automatizar|buscando|problema|proceso/.test(norm(pending)))
    { mem.need = last.text.trim().slice(0, 300); await runTool("registrar_necesidad", { necesidad: mem.need }, ctx); }

  // Plan: siguiente pregunta, o traspaso con la ficha completa cuando ya tiene lo necesario.
  const remaining = qs.find((q) => !answers.some((a) => norm(a.q) === norm(q)));
  if (!remaining) return handoff("Completó las preguntas filtro", `¡Gracias! Con esto ya tengo lo necesario. Un asesor de ${nombre} lo atenderá en breve por este mismo chat.`);
  const ack = u.answer?.kind === "vaga" ? "Entendido, con una idea general está bien." : u.answer?.kind === "no_aplica" ? "Entendido." : pick(["Perfecto, gracias.", "Muy bien, gracias.", "Gracias, anotado."], lastFlux?.text?.split("\n")[0]);
  return finish(`${ack} ${remaining}`, "cerebro", {}, { accion: "registró la respuesta y siguió el plan" });
}
