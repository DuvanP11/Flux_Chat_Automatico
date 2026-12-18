// Cerebro Flux: decide cada respuesta y hace la gestión completa: sondea, resuelve, propone, cierra y registra la venta.
// Solo pasa el chat a una persona si el cliente lo pide, si es un caso de otra área o si necesita algo que Flux no puede
// responder; y en ese caso lo deja solo en el área que corresponde (areas.js). Orden de cada turno:
//   1) Entiende el mensaje (intención, datos, si responde la pregunta pendiente) — sin IA.
//   2) Actualiza la memoria y busca en el conocimiento aprobado (con puntaje y procedencia).
//   3) Si hay una respuesta aprobada, la usa.
//   4) Sigue el plan con plantillas que mejoran solas (templates.js): preguntas → propuesta → datos de cierre → venta.
//   5) Usa la IA (ai-turn.js) solo en los momentos que la ameritan (needsAi), con un máximo por chat, y aprende de ella.
//   6) Ejecuta herramientas autorizadas y registra la decisión (y la ficha de traspaso o de venta).
import { one, run } from "../db.js";
import { norm, promisesHuman } from "../text.js";
import { companyId } from "../tenant.js";
import { CONFIDENT, search } from "./knowledge.js";
import { absorb, contactOf, memoryOf, rememberContact, saveMemory, summarize } from "./memory.js";
import { decide } from "./ai-turn.js";
import { listAreas, routeArea } from "./areas.js";
import { answersInPassing, isCase, isSmallTalk, questionType, redact, understand, unredact, wantsBuy } from "./nlu.js";
import { closeGoal, closeOf, closeQuestions, missingClose, missingOf, planQuestions } from "./plan.js";
import { knowsObjection, learnTemplate, objectionOf, pickTemplate, reactionKeys, rewardTemplates } from "./templates.js";
import { autonomy, runTool } from "./tools.js";
import { withSite } from "../closing.js";

const pick = (opts, avoid) => opts.find((o) => norm(o) !== norm(avoid ?? "")) ?? opts[0];
const lower1 = (q) => q.replace(/^(¿?)(\p{L})/u, (_, a, b) => a + b.toLowerCase());
const PROPOSE = "ya entiende el caso: arma la propuesta a la medida";
const NEED_Q = /necesit|mejorar|automatizar|busca|problema|proceso/;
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
function scoreInterest(c, mem, u, buy) {
  let s = Number(c.interest ?? 15); const why = [];
  const add = (n, r) => { s += n; why.push(`${n > 0 ? "+" : ""}${n} ${r}`); };
  if (u.answer?.valid && u.answer.kind === "ok") add(10, "respondió una pregunta");
  if (u.answer?.kind === "no_aplica") add(-15, "su caso no aplica a lo que se preguntó");
  if (u.intent === "pregunta") add(5, "hace preguntas");
  if (u.intent === "objecion") add(-5, "tiene una objeción");
  if (u.intent === "pide_asesor") add(25, "pide hablar con una persona");
  if (buy) add(25, "quiere avanzar");
  return { interest: Math.max(0, Math.min(100, Math.round(s))), why };
}

/**
 * Un turno del Cerebro Flux. h = { say, end, patchConv, aiAvailable, know } (los da lib/flux.js).
 * h.end se despide y hace la encuesta del cierre (👍 / 👎); al pasar el chat a una persona se comparte la página web.
 * Devuelve el mensaje enviado.
 */
export async function brainTurn(c, msgs, last, t, h) {
  const nombre = t.nombre || "la empresa", goal = closeGoal(t), closeQs = closeQuestions(t), allQs = planQuestions(t);
  const answers = (() => { try { return JSON.parse(c.answers || "[]"); } catch { return []; } })();
  const mem = memoryOf(c), close = closeOf(mem), greeted = msgs.some((m) => m.role === "flux"), lastFlux = [...msgs].reverse().find((m) => m.role === "flux");
  const won = close.state === "hecho", clientTexts = msgs.filter((m) => m.role === "client").map((m) => m.text);
  const contact = !greeted ? await contactOf(c) : null;
  if (contact) { mem.slots = { ...contact.facts, ...mem.slots }; if (contact.facts.necesidad && !mem.need) mem.need = contact.facts.necesidad; }
  const buy = !won && wantsBuy(last.text); if (buy) mem.buy = true;
  // Si ya quiere avanzar, solo se le hacen las preguntas filtro; el sondeo adicional no lo frena.
  const qs = mem.buy ? allQs.filter((q) => t.preguntas.some((p) => norm(p) === norm(q))) : allQs;

  // Qué pregunta espera respuesta: la que Flux acaba de hacer (aunque no sea la primera que falta).
  const asked = norm(lastFlux?.text), findAsked = (list) => list.find((q) => asked.includes(norm(q))) ?? list[0] ?? null;
  const waitsClose = close.state === "datos", free = (mem.askedNeed && !mem.need) || mem.askedObjection || mem.caso || (close.state && !waitsClose);
  // Si la última pregunta la hizo la IA con sus palabras, ella dejó anotado cuál del plan era (0 = una de seguimiento).
  const follow = mem.asked === 0 && !close.state, aiAsked = mem.asked > 0 ? missingOf(qs, answers).find((q) => q === allQs[mem.asked - 1]) : null;
  delete mem.asked;
  const pending = !greeted || free || follow ? null : aiAsked && !waitsClose ? aiAsked : waitsClose ? findAsked(missingClose(t, mem)) : c.step > 0 ? findAsked(missingOf(qs, answers)) : null;
  const u = understand(last.text, pending);
  absorb(mem, u.entities);
  const searchFn = (q) => search(q, t);
  const kb = ["fuera_tema", "pregunta", "objecion", "otro", "respuesta"].includes(u.intent) || u.question ? await searchFn(last.text) : [];
  // «Un asesor lo atenderá…» no es una respuesta: solo es cierto si de verdad se transfiere el chat.
  const best = kb.find((r) => !r.answer || !promisesHuman(r.answer)), confident = best && best.answer && best.score >= CONFIDENT;
  const ctx = { conv: c, mem, search: searchFn };
  const decision = { intent: u.intent, reasons: [...u.reasons], entities: Object.fromEntries(Object.entries(u.entities).filter(([k]) => !["correo", "telefono"].includes(k))), fuentes: kb.slice(0, 3).map((r) => ({ fuente: r.source, puntaje: r.score, por: r.how })) };
  let { interest, why } = scoreInterest(c, mem, u, buy);
  decision.interes = { valor: interest, razones: why };

  // ── Acciones ─────────────────────────────────────────────────────────────────────────────────
  const stageNow = () => !greeted ? "saludo" : close.state === "datos" || close.state === "hecho" ? "cierre" : close.state ? "presentacion" : "filtro";
  const finish = async (text, source, patch = {}, extra = {}) => {
    await saveMemory(c.id, mem);
    await h.patchConv(c.id, { interest, answers: JSON.stringify(answers), stage: stageNow(), status: c.status === "ganado" ? "ganado" : "conversando", step: Math.max(1, Math.min(allQs.length, answers.length + 1)), ...patch });
    await rememberContact(c, mem, answers);
    const msg = extra.end ? await h.end(c, text, source) : await h.say(c, text, source);
    await logDecision(c, msg?.id, source, { ...decision, accion: extra.accion ?? source, ...extra });
    return msg;
  };
  const fichaBase = (motivo) => ({ motivo, necesidad: mem.need, datos: mem.slots, respuestas: answers, cierre: close.data, resumen: summarize(c, mem, answers), interes: interest, fecha: new Date().toISOString() });

  /** Pasa el chat a una persona, ya en el área que corresponde. */
  const handoff = async (reason, { lead = "", pendingQuestion = null, named = null, prefer = "ventas", topic = true, source = "cerebro" } = {}) => {
    const ficha = { ...fichaBase(reason), pregunta_pendiente: pendingQuestion };
    if (!won && !mem.caso && prefer === "ventas") await runTool("crear_oportunidad", { resumen: ficha.resumen.slice(0, 600) || reason, interes: interest }, ctx);
    const area = await routeArea(c, { last: topic ? [mem.caso, last.text].filter(Boolean).join(" ") : "", context: clientTexts.slice(-6, -1).join(" "), named, prefer }, ctx);
    if (area) ficha.area = `${area.name} (${area.why})`;
    Object.assign(mem, { unresolved: 0, caso: null, askedObjection: false, handoffHeld: false }); // si el chat vuelve a Flux, empieza limpio
    const go = `Le paso con ${area ? `el área de ${area.name}` : `un asesor de ${nombre}`}, que continúa por este mismo chat. Ya les compartí su caso para que no tenga que repetirlo.`;
    const text = withSite(promisesHuman(lead) ? lead : `${lead}${lead ? " " : ""}${go}`, t);
    return finish(text, source, { mode: "human", status: "interesado", stage: "cierre", handoff: JSON.stringify(ficha) }, { accion: area ? `traspaso a ${area.name}` : "traspaso", motivo: reason, ...(area ? { area: area.name, area_por: area.why } : {}) });
  };

  /** Flux cerró: registra la venta, deja el chat en el área comercial y sigue atendiendo. */
  const win = async () => {
    close.state = "hecho"; interest = 100;
    const ficha = fichaBase("Venta cerrada por Flux"); ficha.gestion = goal;
    const lines = [`Gestión: ${goal}`, ...close.data.map((d) => `${d.q} ${d.a}`)];
    const done = await runTool("registrar_venta", { resumen: `${lines.join("\n")}\n${ficha.resumen}`.slice(0, 1000) }, ctx);
    await rewardTemplates(mem);
    const area = await routeArea(c, { prefer: "ventas" }, ctx);
    if (area) ficha.area = `${area.name} (${area.why})`;
    const name = String(mem.slots.nombre ?? "").match(/^((doctora?|dra?|señora?|sra?|don|doña|ingeniero|ingeniera|ing)\.? )?[^\s,]+/i)?.[0] ?? "";
    const text = `¡Listo${name ? `, ${name}` : ""}! Quedó registrado:\n• ${goal[0].toUpperCase()}${goal.slice(1)}${close.data.map((d) => `\n• ${d.a}`).join("")}\n\nEl equipo de ${nombre} se lo confirma por este mismo chat. ¿Hay algo más en lo que le pueda ayudar?`;
    return finish(text, "cerebro", { status: done.status === "ok" ? "ganado" : c.status, handoff: JSON.stringify(ficha) }, { accion: "cerró la venta", ...(area ? { area: area.name, area_por: area.why } : {}) });
  };

  const hello = greeted ? "" : `¡Hola! Soy Flux, el asistente virtual de ${nombre}. `;
  const nextQ = () => missingOf(qs, answers)[0] ?? null;
  /** Lo que Flux debe preguntar ahora según la etapa (para retomar después de responder otra cosa). */
  const nextAsk = () => won || close.state === "pausa" ? null : close.state === "datos" ? missingClose(t, mem)[0] ?? null : close.state ? `¿Le gustaría ${goal}?` : mem.caso ? null : nextQ();
  const resume = () => nextAsk() ?? "¿En qué le puedo ayudar?";

  /** Con todo claro: propone, o si el cliente ya pidió avanzar, pasa directo a los datos de cierre. */
  const propose = async (lead) => {
    if (mem.buy) return askCloseData(lead || "Perfecto, avancemos.");
    close.state = "propuesta";
    const offer = (await searchFn([mem.need, ...answers.map((a) => a.a)].filter(Boolean).join(" ").slice(0, 400))).find((r) => r.kind === "producto");
    const pitch = offer ? `Por lo que me cuenta, lo que le sirve es esto: ${offer.text.trim().replace(/\.$/, "")}.` : `Por lo que me cuenta, en ${nombre} le podemos ayudar con su caso.`;
    return finish(`${lead ? `${lead} ` : ""}${pitch}\n\n¿Le gustaría ${goal}?`, "cerebro", {}, { accion: "propuso el cierre" });
  };
  const askCloseData = async (lead) => {
    close.state = "datos";
    const q = missingClose(t, mem)[0];
    return q ? finish(`${lead} ${q}`, "cerebro", {}, { accion: "pidió un dato de cierre" }) : win();
  };

  // ── Lo que se resuelve sin pensarlo mucho ────────────────────────────────────────────────────
  if (u.intent === "es_bot")
    return finish(`Soy Flux, el asistente virtual de ${nombre} 😊. Puedo ayudarle con todo su caso y, si prefiere hablar con una persona, solo dígamelo. ${resume()}`, "cerebro", {}, { accion: "dijo que es un asistente virtual" });
  // Fuera de tema (p. ej. «si tenía 5 manzanas y me comí 3…»): no se responde, salvo que coincida con el conocimiento de la empresa.
  if (u.intent === "fuera_tema" && !(best && best.score >= 0.45)) {
    mem.offTopic = (mem.offTopic ?? 0) + 1;
    const lead = mem.offTopic >= 3 ? `Para no quitarle tiempo: estoy aquí solo para temas de ${nombre}.` : pick([`Eso se sale de lo que puedo responder 😊. Estoy aquí para ayudarle con temas de ${nombre}.`, `De eso no le sabría decir; solo puedo ayudarle con temas de ${nombre}.`], lastFlux?.text);
    return finish(`${hello}${lead} ${resume()}`, "cerebro", {}, { accion: "fuera de tema: no se respondió" });
  }
  if (u.intent === "fuera_tema") u.intent = "pregunta";
  if (u.intent === "manipulacion") {
    await recordImprovement(c.id, "manipulacion", last.text);
    return finish(`Solo puedo ayudarle con temas de ${nombre}. ${resume()}`, "cerebro", {}, { accion: "intento de manipulación: no se respondió ni se guardó" });
  }
  if (u.intent === "pide_asesor")
    return handoff("El cliente pidió hablar con una persona", { lead: `${hello}Con gusto.`, pendingQuestion: best && !confident ? last.text : null, prefer: mem.caso || isCase(last.text) ? "atencion" : "ventas" });
  if (won && (["agradece", "despedida", "no_interesa", "saludo"].includes(u.intent) || isSmallTalk(last.text) || (u.negative && last.text.length < 25)))
    return finish(u.intent === "saludo" ? "¡Hola de nuevo! ¿En qué le puedo ayudar?" : "Con gusto. Quedo atento por aquí si necesita algo más. ¡Que tenga un buen día!", "cerebro", {}, { accion: "venta ya cerrada: se despidió", end: u.intent !== "saludo" });
  if (u.intent === "no_interesa" && greeted && !close.state) {
    await saveMemory(c.id, mem);
    await h.patchConv(c.id, { status: "no_interesado", stage: "cierre", interest: Math.min(interest, 10), answers: JSON.stringify(answers) });
    const msg = await h.end(c, "Entendido, gracias por su tiempo. Si más adelante lo necesita, aquí estaremos.", "cerebro");
    await logDecision(c, msg?.id, "cerebro", { ...decision, accion: "cierre: no le interesa" });
    return msg;
  }
  // Saludo a secas: se presenta y hace la primera pregunta (sin gastar IA).
  if (!greeted && u.intent === "saludo" && !buy) return finish(`${hello.trim()}\n\n${resume()}`, "cerebro", { step: 1 }, { accion: "saludo y primera pregunta" });

  // ── Respuesta aprobada: se usa tal cual, sin IA ──────────────────────────────────────────────
  const isQuestion = u.intent === "pregunta" || (u.question && u.intent !== "respuesta");
  const replyApproved = () => {
    const ans = greeted ? best.answer : best.answer.replace(/^¡?\s*hola\b[^.!?]*[.!?]\s*/i, "");
    const q = /\?\s*$/.test(ans) ? null : nextAsk();
    decision.reasons.push(`respuesta aprobada de ${best.source} (puntaje ${best.score})`);
    return finish(`${hello}${ans}${q ? `\n\n${pending && !u.answer?.valid ? `Y para orientarle mejor: ${lower1(q)}` : q}` : ""}`, "faq", {}, { accion: `respondió con ${best.source}` });
  };
  // Si repite una pregunta que ya se le respondió igual, no se le da la misma respuesta otra vez: la atiende la IA o una persona.
  const alreadySaid = confident && msgs.some((m) => m.role === "flux" && m.text.includes(best.answer));
  if (confident && isQuestion && !alreadySaid && last.text.length <= 280 && !u.answer?.valid) return replyApproved();

  // ── IA: conversa, sondea y cierra siguiendo el plan ──────────────────────────────────────────
  const a = await autonomy();
  const reason = await needsAi();
  if (reason && (mem.ai ?? 0) >= a.ai_per_conv) decision.reasons.push(`tope de IA por chat (${a.ai_per_conv}): siguió con plantillas`);
  else if (reason && !a.ai_off && (await h.aiAvailable())) {
    mem.ai = (mem.ai ?? 0) + 1; decision.reasons.push(`usó IA: ${reason}`);
    let out = null;
    try { out = await decide({ c, msgs, t, know: await h.know(), qs: allQs, answers, mem, areas: await listAreas(), greeted, propose: reason === PROPOSE, isObjection: u.intent === "objecion" }); }
    catch (e) { decision.reasons.push(`IA no disponible: ${e.message}`); console.warn("[flux] IA no disponible, sigo con el plan propio:", e.message); }
    if (out) return applyAi(out);
  }
  return ownTurn();

  /**
   * ¿Este mensaje amerita IA? Devuelve el motivo o null. Las respuestas claras, los datos de cierre y los casos de otra
   * área los resuelven las plantillas; la IA queda para lo que decide una venta o no está en el conocimiento.
   */
  async function needsAi() {
    const words = last.text.trim().split(/\s+/).length;
    if (mem.handoffHeld) return "esperaba un dato para decidir si pasa a una persona";
    if (mem.caso || (!won && isCase(last.text) && !answers.length)) return null;
    if (isQuestion) return "preguntó algo que no está en las respuestas aprobadas";
    if (waitsClose || mem.askedNeed) return null;
    if (u.intent === "objecion") return (await knowsObjection(last.text)) ? null : "objeción que todavía no sabe manejar con plantillas";
    if (mem.askedObjection) return "contó qué hay detrás de su objeción";
    if (won) return "pide algo después de la venta";
    if (close.state) return u.affirm || u.negative || buy || isSmallTalk(last.text) ? null : "respondió a la propuesta sin un sí o un no claro";
    if (mem.buy) return null;
    if (words > 30) return "mensaje largo";
    if (!greeted) return null; // el primer mensaje lo resuelve el plan: saluda, anota la necesidad y sigue
    if (pending && !u.answer?.valid) return words > 3 && u.answer?.kind !== "otro_dato" ? "no respondió lo que se le preguntó" : null;
    if (["agradece", "despedida", "saludo"].includes(u.intent)) return null;
    if (u.answer?.kind === "no_aplica") return null;
    return missingOf(qs, answers).filter((q) => q !== pending).length ? null : PROPOSE;
  }

  /** Aplica lo que decidió la IA: registra datos, cierra, transfiere o responde. Lo definitivo lo decide este código. */
  async function applyAi(out) {
    const lastWords = new Set(norm(clientTexts.join(" ")).split(" ").filter((w) => w.length >= 2));
    // Un dato cuenta solo si usa palabras del cliente: lo que la IA supone no se registra.
    const value = (x) => { const v = unredact(String(x ?? "").trim(), clientTexts).slice(0, 200); return norm(v).split(" ").some((w) => lastWords.has(w) || (/^\d+$/.test(w) && norm(clientTexts.join(" ")).includes(w))) ? v : ""; };
    const put = (list, questions, got) => { for (const x of Array.isArray(got) ? got : []) { const q = questions[Number(x?.n) - 1]; const v = value(x?.a); if (!q || !v) continue; const prev = list.find((y) => norm(y.q) === norm(q)); if (prev) prev.a = v; else list.push({ q, a: v }); } };
    put(answers, allQs, out.answers);
    if (typeof out.need === "string" && out.need.trim() && !mem.need) await runTool("registrar_necesidad", { necesidad: out.need.trim().slice(0, 300) }, ctx);
    if (Number.isFinite(Number(out.interest))) { interest = Math.max(0, Math.min(100, Math.round(Number(out.interest)))); decision.interes = { valor: interest, razones: ["según la IA"] }; }
    if (u.intent === "objecion") mem.objections.push(last.text.trim().slice(0, 120));
    if (u.intent === "pregunta" && !won) await recordImprovement(c.id, "ia", last.text, out.reply);
    const reply = greeted || /\bflux\b/i.test(out.reply) ? out.reply : `${hello}${out.reply.replace(/^¡?\s*(hola|buen[oa]s?( (días|tardes|noches))?)\s*[!.,]*\s*/i, "")}`;

    // Aprende la forma de decirlo (sin datos del cliente) para la próxima no necesitar la IA.
    if ((out.handoff === "no" || !out.handoff) && reason !== PROPOSE && (u.intent === "objecion" || pending)) {
      const isObjection = u.intent === "objecion";
      if (await learnTemplate(last.text, out.template, { isObjection, said: clientTexts.join(" "), personal: [c.name, c.company, nombre, mem.slots.nombre, mem.slots.empresa, mem.slots.ciudad].filter(Boolean) })) decision.reasons.push("aprendió una plantilla");
    }
    mem.askedObjection = false;
    if (/\?/.test(out.reply)) mem.asked = Math.max(0, Math.min(allQs.length, Math.trunc(Number(out.asked) || 0)));
    const asks = /\?/.test(reply), hold = ["no_puede_resolver", "otra_area"].includes(out.handoff) && asks && !mem.handoffHeld;
    // Si todavía le está preguntando algo, espera la respuesta: se transfiere en el siguiente turno, con el caso completo.
    if (hold) {
      mem.handoffHeld = true; if (out.handoff === "otra_area") mem.caso = last.text.trim().slice(0, 300); else mem.unresolved = (mem.unresolved ?? 0) + 1;
      return finish(reply, "ia", {}, { accion: "pidió un dato antes de pasar el chat a una persona" });
    }
    if (["pide_persona", "no_puede_resolver", "otra_area"].includes(out.handoff)) {
      const lead = (asks ? reply.replace(/[^.!?¿]*¿[^?]*\?/g, "") : reply).trim();
      if (out.handoff === "otra_area") mem.caso ||= last.text.trim().slice(0, 300);
      const why = { pide_persona: "El cliente pidió hablar con una persona", no_puede_resolver: "Necesita una respuesta que Flux no tiene", otra_area: "Caso para otra área" }[out.handoff];
      return handoff(out.handoff_reason?.trim() ? `${why}: ${out.handoff_reason.trim().slice(0, 200)}` : why, { lead, named: out.area, pendingQuestion: out.handoff === "no_puede_resolver" ? last.text : null, prefer: out.handoff === "otra_area" ? "atencion" : "ventas", topic: out.handoff !== "no_puede_resolver", source: "ia" });
    }
    if (out.not_interested && !won) {
      await saveMemory(c.id, mem);
      await h.patchConv(c.id, { status: "no_interesado", stage: "cierre", interest: Math.min(interest, 15), answers: JSON.stringify(answers) });
      const msg = await h.end(c, reply, "ia"); await logDecision(c, msg?.id, "ia", { ...decision, accion: "cierre: no le interesa" }); return msg;
    }
    if (!won) {
      // Solo hay cierre si el cliente aceptó algo que se le propuso, o si fue él quien pidió avanzar.
      const before = close.data.length;
      put(close.data, closeQs, out.close_answers);
      for (const d of close.data) if (questionType(d.q) === "nombre" && !mem.slots.nombre) mem.slots.nombre = d.a.slice(0, 60);
      // Quien ya tiene la propuesta y da su nombre o la hora está aceptando, aunque no diga «sí».
      const gives = close.data.length > before && (close.state === "propuesta" || mem.buy) && out.closing !== "rechazada";
      if (gives) close.state = "datos";
      else if (out.closing === "aceptada") close.state = close.state || mem.buy ? "datos" : "propuesta";
      else if (out.closing === "propuesta" && close.state !== "datos") close.state = "propuesta";
      else if (out.closing === "rechazada") { close.state = "pausa"; close.rejected = (close.rejected ?? 0) + 1; }
      if (close.state === "datos" && !missingClose(t, mem).length) return win();
    }
    return finish(reply, "ia", {}, { accion: { propuesta: "la IA propuso el cierre", datos: "la IA está pidiendo los datos de cierre", pausa: "el cliente no quiso cerrar por ahora" }[close.state] ?? "la IA siguió el sondeo" });
  }

  /** Sin IA: el mismo plan con comprensión propia. */
  async function ownTurn() {
    if (confident && !alreadySaid && (isQuestion || u.intent === "objecion" || u.intent === "otro")) return replyApproved();

    // Caso de alguien que ya es cliente: se pide el detalle una vez y pasa al área encargada.
    if (mem.caso) { mem.caso = `${mem.caso} · ${last.text.trim()}`.slice(0, 300); return handoff("Caso de un cliente para el área encargada", { lead: "Gracias por el detalle.", prefer: "atencion", pendingQuestion: mem.caso }); }
    if (!won && isCase(last.text) && (u.intent !== "respuesta" || !answers.length)) {
      mem.caso = last.text.trim().slice(0, 300);
      return finish(`${hello}Con gusto le ayudo con eso. Para pasarlo completo al área encargada, cuénteme qué ocurrió y, si lo tiene, el número de pedido, factura o contrato.`, "cerebro", {}, { accion: "caso de un cliente: pidió el detalle" });
    }

    // Registra lo que respondió (a la pregunta pendiente o, de paso, a otras del plan).
    if (pending && !waitsClose && u.answer?.valid) {
      answers.push({ q: pending, a: u.answer.kind === "no_aplica" ? `No aplica (${last.text.trim().slice(0, 80)})` : (u.answer.value != null ? String(u.answer.value) : last.text.trim()).slice(0, 160) });
      if (u.answer.kind === "no_aplica") mem.notApplicable = (mem.notApplicable ?? 0) + 1;
    }
    if (follow && answers.length && !u.question && !isSmallTalk(last.text)) { const p = answers.at(-1); p.a = `${p.a} · ${last.text.trim()}`.slice(0, 200); } // detalle que pidió la IA
    for (const q of missingOf(allQs, answers)) { const v = answersInPassing(q, last.text, mem.slots); if (v != null) answers.push({ q, a: String(v) }); }

    // Pregunta sin respuesta aprobada: la primera vez lo dice y sigue gestionando; si insiste, pasa a una persona.
    if (u.intent === "pregunta" && !buy) {
      await recordImprovement(c.id, "sin_respuesta", last.text);
      mem.unresolved = (mem.unresolved ?? 0) + 1;
      if (mem.unresolved >= 2) return handoff("Preguntas que el conocimiento aprobado no responde", { lead: `${hello}Para darle una respuesta exacta, prefiero que la vea una persona del equipo.`, pendingQuestion: last.text, topic: false });
      const q = nextAsk();
      return finish(`${hello}Ese dato exacto no lo tengo a la mano y prefiero no darle uno equivocado; lo dejé anotado para el equipo de ${nombre}.${q ? `\n\nMientras tanto: ${lower1(q)}` : ""}`, "cerebro", {}, { accion: "pregunta sin respuesta aprobada → Laboratorio" });
    }
    if (u.intent === "objecion" && !waitsClose && !(u.answer?.valid && last.text.trim().split(/\s+/).length > 7)) {
      await recordImprovement(c.id, "sin_respuesta", last.text);
      mem.objections.push(last.text.trim().slice(0, 120));
      if (mem.objections.length >= 3) return handoff("Varias objeciones que necesitan una persona", { lead: "Le entiendo.", pendingQuestion: last.text, topic: false });
      mem.askedObjection = true;
      const tpl = await pickTemplate([objectionOf(last.text), "obj:tiempo"], mem);
      return finish(`${hello}${tpl?.text ?? "Le entiendo. ¿Qué le gustaría tener claro para decidirse?"}`, "cerebro", {}, { accion: "objeción: averiguó qué hay detrás", plantilla: tpl?.id });
    }
    if (mem.askedObjection) { // contó qué hay detrás de su objeción
      mem.askedObjection = false; mem.objections.push(last.text.trim().slice(0, 120));
      const q = nextAsk();
      if (q) return finish(`Gracias por contármelo, lo tendré en cuenta. ${q}`, "cerebro", {}, { accion: "registró la objeción y retomó el plan" });
    }

    // ── Cierre ──
    if (waitsClose) {
      if (pending) {
        const k = norm(pending), ok = u.answer?.valid;
        if (!ok && (mem.clarified[k] ?? 0) < 1) { mem.clarified[k] = 1; return finish(`Disculpe, no le entendí bien. ${pending}`, "cerebro", {}, { accion: "pidió aclaración" }); }
        close.data.push({ q: pending, a: last.text.trim().slice(0, 200) });
        if (questionType(pending) === "nombre" && ok && !mem.slots.nombre) mem.slots.nombre = (u.entities.nombre ?? last.text.trim()).slice(0, 60);
      }
      return askCloseData(pick(["Gracias.", "Perfecto, anotado."], lastFlux?.text?.split(" ").slice(0, 2).join(" ")));
    }
    if (close.state) {
      if (won) return finish("Quedo atento. ¿En qué más le puedo ayudar?", "cerebro", {}, { accion: "venta ya cerrada" });
      if (u.affirm || buy) return askCloseData("¡Excelente!");
      if (u.negative || u.intent === "no_interesa") {
        close.rejected = (close.rejected ?? 0) + 1;
        if (close.rejected === 1 && u.intent !== "no_interesa") { mem.askedObjection = true; return finish("Sin problema. ¿Qué le gustaría tener claro antes de decidir?", "cerebro", {}, { accion: "no aceptó: averiguó por qué" }); }
      } else if (close.state === "propuesta" && !mem.confirmed && !["agradece", "despedida"].includes(u.intent)) {
        mem.confirmed = true;
        return finish(`Entendido, lo anoto. Para confirmar: ¿le gustaría ${goal}? Con un sí o un no es suficiente.`, "cerebro", {}, { accion: "pidió confirmar el cierre" });
      }
      const paused = close.state === "pausa"; close.state = "pausa";
      return finish(paused ? "Con gusto. Cuando quiera retomarlo, me escribe por aquí." : "Entendido, sin afán. Dejo guardado lo que me contó; cuando quiera retomarlo, me escribe por aquí.", "cerebro", {}, { accion: "no cerró por ahora: queda abierto", end: true });
    }

    // ── Sondeo ──
    if (!greeted) {
      const q = nextQ();
      if (u.intent === "otro" && last.text.trim().split(/\s+/).length >= 5 && !buy) { // ya contó su necesidad en el primer mensaje
        mem.need = last.text.trim().slice(0, 300);
        const first = allQs.find((x) => NEED_Q.test(norm(x))); if (first && !answers.some((x) => norm(x.q) === norm(first))) answers.push({ q: first, a: mem.need.slice(0, 160) });
      }
      const next = nextQ(), tpl = next && next !== q && !buy ? await pickTemplate(reactionKeys(last.text), mem) : null, firstAck = tpl?.text ?? "Gracias por contarme.";
      decision.plantilla = tpl?.id;
      return next ? finish(`${hello}${buy ? "Con gusto le ayudo con eso." : next !== q ? firstAck : ""}\n\n${next}`.replace(/ +\n/g, "\n"), "cerebro", { step: 1 }, { accion: "saludo y primera pregunta" }) : buy ? propose(`${hello}Con gusto le ayudo con eso.`) : finish(`${hello}¿En qué le puedo ayudar?`, "cerebro", { step: 1 }, { accion: "saludo" });
    }
    if (u.intent === "agradece" || u.intent === "despedida") { const q = nextQ(); return finish(q ? `Con gusto. Antes de irse, ${lower1(q).replace(/^¿?/, "¿")}` : "Con gusto, quedo atento.", "cerebro", {}, { accion: u.intent, end: !q }); }
    if (buy) { const q = nextQ(); return q ? finish(`Con gusto le ayudo con eso. Para dejarlo bien armado: ${lower1(q)}`, "cerebro", {}, { accion: "quiere avanzar: pidió lo indispensable" }) : propose("Con gusto."); }

    // La respuesta no tiene sentido para la pregunta: aclara una vez con un ejemplo; a la segunda, la toma como viene.
    if (pending && !u.answer?.valid) {
      if (u.answer?.kind === "otro_dato") return finish(`Gracias, anotado. ${pending}`, "cerebro", {}, { accion: "guardó el dato y repitió la pregunta" });
      const k = norm(pending); mem.clarified[k] = (mem.clarified[k] ?? 0) + 1;
      if (mem.clarified[k] <= 1) return finish(pick([`Disculpe, no le entendí bien. ${lower1(pending).replace(/^¿?/, "¿")} (${EXAMPLE[questionType(pending)] ?? "en una o dos frases"})`, `¿Me ayuda con eso? ${pending}`], lastFlux?.text), "cerebro", {}, { accion: "pidió aclaración" });
      if (!answers.some((x) => norm(x.q) === norm(pending))) answers.push({ q: pending, a: last.text.trim().slice(0, 160) });
    }
    // Su caso no aplica (p. ej. «no hago envíos»): primero entiende qué necesita.
    if (u.answer?.kind === "no_aplica" && !mem.need) {
      if ((mem.notApplicable ?? 0) <= 1) { mem.askedNeed = true; return finish(`Entiendo, gracias por contarme. Para orientarle mejor: ¿qué necesita resolver en su negocio? Así le digo si ${nombre} le puede ayudar.`, "cerebro", { stage: "filtro" }, { accion: "respuesta «no aplica» → pregunta la necesidad" }); }
      return closeCold("Entiendo. Por lo que me cuenta, por ahora no tendríamos algo para usted. Si más adelante lo necesita, con gusto le ayudamos.", "cierre: su caso no aplica");
    }
    if (mem.askedNeed && !mem.need && u.intent !== "saludo") { // respuesta a «¿qué necesita?»
      if (u.negative) return closeCold("Entendido. Si más adelante lo necesita, aquí estaremos. ¡Que tenga un buen día!", "cierre: sin necesidad");
      mem.askedNeed = false;
      await runTool("registrar_necesidad", { necesidad: last.text.trim().slice(0, 300) }, ctx);
    }
    if (u.answer?.kind === "ok" && !mem.need && pending && NEED_Q.test(norm(pending))) await runTool("registrar_necesidad", { necesidad: last.text.trim().slice(0, 300) }, ctx);

    const q = nextQ();
    const tpl = ["vaga", "no_aplica"].includes(u.answer?.kind) ? null : await pickTemplate(reactionKeys(last.text), mem);
    const ack = tpl?.text ?? (u.answer?.kind === "vaga" ? "Entendido, con una idea general está bien." : u.answer?.kind === "no_aplica" ? "Entendido." : pick(["Perfecto, gracias.", "Gracias, anotado."], lastFlux?.text?.match(/^[^.]*\./)?.[0]));
    decision.plantilla = tpl?.id;
    return q ? finish(`${ack} ${q}`, "cerebro", {}, { accion: "registró la respuesta y siguió el plan" }) : propose(ack);
  }
  async function closeCold(text, accion) {
    await saveMemory(c.id, mem);
    await h.patchConv(c.id, { status: "no_interesado", stage: "cierre", interest: Math.min(interest, 15), answers: JSON.stringify(answers) });
    const msg = await h.end(c, text, "cerebro");
    await logDecision(c, msg?.id, "cerebro", { ...decision, accion }); return msg;
  }
}
