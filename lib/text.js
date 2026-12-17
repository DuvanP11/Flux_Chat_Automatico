// Utilidades de texto: normalizar, comparar con preguntas frecuentes, detectar bajas y revisar lo que responde la IA.

export const norm = (s) => String(s ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9ñ\s]/g, " ").replace(/\s+/g, " ").trim();

const STOP = new Set("que de la el los las un una unos unas y o a en con por para es son se su sus lo le les me mi mis tu te ya al del como cual cuales hay hola buenas buenos dias tardes noches gracias favor quiero quisiera saber puede pueden podria ustedes usted tienen tiene esto eso esta este estos estas ser hacer hacen hace tienen ofrecen venden necesito informacion info ayuda muy mas pero si no".split(" "));
const tokens = (s) => norm(s).split(" ").filter((w) => w.length >= 3 && !STOP.has(w)).map((w) => w.replace(/(es|s)$/, ""));

/**
 * Busca la pregunta frecuente que mejor coincide. Cada pregunta puede traer variantes separadas por «|».
 * Devuelve la FAQ y su puntaje, o null si ninguna coincide lo suficiente.
 */
export function matchFaq(text, faqs) {
  const t = new Set(tokens(text));
  if (!t.size) return null;
  let best = null;
  for (const f of faqs ?? []) {
    if (!f?.q?.trim() || !f?.a?.trim()) continue;
    for (const variant of f.q.split("|")) {
      const v = tokens(variant);
      if (!v.length) continue;
      const hit = v.filter((w) => t.has(w)).length;
      const score = hit / v.length;
      // Variantes de una palabra («precio») cuentan si aparece; las largas necesitan la mayoría de sus palabras.
      if (hit && (v.length === 1 || score >= 0.6) && (!best || score > best.score)) best = { faq: f, score };
    }
  }
  return best;
}

const OPT_OUT = /\b(no me (escriban|escriba|contacten|contacte|llamen|molesten)|dejen de (escribir|molestar|contactar)|no quiero (recibir|m[aá]s mensajes)|no m[aá]s mensajes|stop|desuscrib\w+|darme de baja)\b/i;
export const isOptOut = (t) => OPT_OUT.test(t);
const WANTS_HUMAN = /\b(asesor|humano|persona real|una persona|ll[aá]m(en|eme|ame)|hablar con alguien|cotizaci[oó]n|cotizar|reuni[oó]n)\b/i;
export const wantsHuman = (t) => WANTS_HUMAN.test(t);
// Frases que anuncian que una persona va a atender el chat (solo son ciertas si de verdad se transfiere).
const PROMISES_HUMAN = /\b((un|una|nuestro|nuestra) asesora?( de( \w+){1,4}| del equipo)? (lo|la|le|te|se) (va a )?(atender|contactar|escribir|comunicar|llamar|hablar)\w*|(le|lo|la|te) (paso|comunico|transfiero|conecto|remito) (con|a|al)\b|(voy a|vamos a) (pasar|transferir|comunicar|conectar)(lo|la|le|te)\b)/;
export const promisesHuman = (t) => PROMISES_HUMAN.test(norm(t));
const NOT_INTERESTED = /\b(no (me )?interesa|no gracias|no por ahora|no necesito|no estoy interesad\w)\b/i;
export const notInterested = (t) => NOT_INTERESTED.test(t);

/** Cifras, precios, enlaces y promesas que la IA escribió y NO están en la fuente permitida (entrenamiento + conversación). */
export function inventedClaims(output, allowed) {
  const src = norm(allowed);
  const found = [];
  for (const m of output.match(/\d[\d.,]*\s?%?/g) ?? []) if (!src.includes(norm(m))) found.push(`cifra «${m.trim()}»`);
  if (/https?:\/\/|www\.|wa\.me/i.test(output)) found.push("un enlace");
  const free = norm(output).match(/\b(sin (ningun )?(costo|compromiso|cobro)|no (tiene|tendria|genera) (ningun )?(costo|compromiso|cobro)|no (le )?(cuesta|cobramos))\b/);
  if (free && !src.includes(free[0])) found.push(`la promesa «${free[0]}»`);
  const promise = output.match(/\b(garantiz\w*|gratis|gratuit\w*|descuento\w*|promoci[oó]n\w*|100 ?%)/i);
  if (promise && !src.includes(norm(promise[0]))) found.push(`la promesa «${promise[0]}»`);
  return found;
}

/** Lee JSON de la respuesta del modelo (quita ```json, <think>… y toma lo que hay entre llaves). */
export function parseJson(raw) {
  let t = String(raw ?? "").replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  t = t.replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
  try { return JSON.parse(t); } catch {}
  const a = t.indexOf("{"), b = t.lastIndexOf("}");
  if (a !== -1 && b > a) { try { return JSON.parse(t.slice(a, b + 1)); } catch {} }
  return null;
}
