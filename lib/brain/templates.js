// Plantillas que mejoran solas: frases con las que Flux reacciona a lo que cuenta el cliente y responde objeciones, sin IA.
//  - Empieza con las de fábrica (SEEDS).
//  - Cuando la IA responde algo, también propone una versión reutilizable; si pasa la revisión, queda como plantilla nueva.
//  - Cada plantilla lleva la cuenta de en cuántos chats se usó y en cuántos se cerró la venta: se prefieren las que más
//    cierran, sin dejar de probar las nuevas.
// Solo se aprenden solas las FORMAS de decir las cosas. Los datos (precios, plazos, respuestas) siempre los aprueba una
// persona en el Laboratorio.
import { all, one, run } from "../db.js";
import { inventedClaims, norm, promisesHuman } from "../text.js";
import { companyId } from "../tenant.js";
import { redact, understand } from "./nlu.js";

/** Situaciones: [clave, cómo se reconoce en lo que dijo el cliente, frases de fábrica]. La primera que coincide manda. */
const REACTIONS = [
  ["perdida", /\b(pierd\w*|perd(i|emos|ido|iendo)\w*|olvid\w*|se (me |nos )?(van|va|escapa\w*|pasa\w*)|no alcanz\w*|sin (contestar|responder)|(contest|respond)\w* (muy )?tarde)\b/, ["Entiendo, y eso termina costando clientes.", "Claro, cada uno que se escapa es una venta menos.", "Eso duele, sobre todo cuando el cliente ya estaba interesado."]],
  ["tiempo", /\b(quita|toda la (tarde|manana|noche)|todo el dia|horas?|demora\w*|tard(a|an|o|amos|ando|anza)|no (me |nos )?(da|queda) tiempo|minutos?)\b/, ["Es bastante tiempo que podría dedicarle a otras cosas.", "Entiendo, ese tiempo se siente al final del día.", "Claro, eso le resta tiempo para lo importante."]],
  ["manual", /\b(a mano|manual\w*|cuaderno|libreta|papel|excel|anot\w*|copi\w* y peg\w*)\b/, ["Entiendo, hacerlo a mano funciona hasta que el volumen crece.", "Claro, a mano es fácil que algo se pase.", "Ya veo, todo depende de que alguien lo anote."]],
  ["urgente", /\b(urgente|ya mismo|cuanto antes|lo antes posible|lo mas pronto|inmediat\w*|esta semana|de una)\b/, ["Entiendo, entonces vamos a lo concreto.", "Listo, tengo presente que es para pronto.", "Claro, avancemos sin demoras."]],
  ["decide", /\b(yo solo|yo sola|yo mismo|yo misma|lo decido yo|yo decido|soy el dueno|soy la duena|la tomo yo|es mi negocio|solo yo)\b/, ["Perfecto, así lo definimos directamente con usted.", "Muy bien, eso hace todo más ágil.", "Excelente, entonces lo vemos de una vez con usted."]],
  ["consulta", /\b(mi (socio|socia|jefe|jefa|esposo|esposa|gerente)|con mi equipo|la junta|lo consulto|entre varios)\b/, ["Claro, es bueno que lo revisen juntos.", "Entiendo, le dejo todo claro para que lo puedan conversar.", "Muy bien, así deciden con toda la información."]],
  ["volumen", /\b\d{2,}\b|\b(muchos|muchisimos|bastantes|un monton|cientos|miles)\b/, ["Es un volumen importante.", "Entiendo, con esa cantidad conviene tenerlo bien organizado.", "Ya me hago una idea del movimiento que maneja."]],
  ["general", /./, ["Entiendo, gracias por contarme.", "Muy bien, eso me ayuda a ubicarme en su caso.", "Claro, ya lo tengo presente.", "Gracias, voy entendiendo mejor.", "Perfecto, queda anotado."]],
];
const OBJECTIONS = [
  ["obj:precio", /\b(caro|costoso|carisimo|presupuesto|plata|dinero)\b/, ["Le entiendo, el costo importa. ¿Lo está comparando con otra opción o con un presupuesto que ya tiene definido?"]],
  ["obj:proveedor", /\b(proveedor|ya tengo (quien|uno)|ya trabajo con)\b/, ["Entiendo que ya tiene con quién. ¿Hay algo que le gustaría que funcionara mejor?"]],
  ["obj:confianza", /\b(confio|desconfio|miedo|seguro)\b/, ["Es normal tener dudas. ¿Qué es lo que más le preocupa?"]],
  ["obj:tiempo", /./, ["Claro, sin afán. ¿Qué le gustaría tener claro para decidirse?"]],
];
export const LABELS = { perdida: "Pierde clientes o pedidos", tiempo: "Le quita tiempo", manual: "Lo hace a mano", urgente: "Es urgente", decide: "Decide solo", consulta: "Lo consulta con alguien", volumen: "Maneja volumen", general: "Cualquier respuesta", "obj:precio": "Objeción: precio", "obj:proveedor": "Objeción: ya tiene proveedor", "obj:confianza": "Objeción: confianza", "obj:tiempo": "Objeción: lo quiere pensar" };
const MAX_PER_KEY = 8, LEARNED_ENOUGH = 2;

export const situationOf = (text) => REACTIONS.find(([, re]) => re.test(norm(text)))[0];
export const objectionOf = (text) => OBJECTIONS.find(([, re]) => re.test(norm(text)))[0];

async function seed() {
  if (await one("SELECT 1 AS x FROM templates WHERE company_id = ? LIMIT 1", companyId())) return;
  for (const [key, , texts] of [...REACTIONS, ...OBJECTIONS]) for (const t of texts)
    await run("INSERT INTO templates (company_id, key, text, qnorm, source) VALUES (?, ?, ?, ?, 'fabrica') ON CONFLICT DO NOTHING", companyId(), key, t, norm(t));
}
export async function listTemplates() { await seed(); return all("SELECT * FROM templates WHERE company_id = ? ORDER BY key, wins DESC, uses DESC, id", companyId()); }

// Tasa de cierre con un margen para las que se han usado poco (así las nuevas tienen oportunidad de demostrar si sirven).
const value = (t) => (t.wins + 1) / (t.uses + 2) + 0.3 / Math.sqrt(t.uses + 1);

/** La mejor plantilla para una situación que no se haya usado ya en este chat, o null. La anota en la memoria del chat. */
export async function pickTemplate(keys, mem) {
  await seed();
  mem.tpl ??= [];
  for (const key of [].concat(keys)) {
    const list = (await all("SELECT * FROM templates WHERE company_id = ? AND key = ? AND active = 1", companyId(), key)).filter((t) => !mem.tpl.includes(t.id));
    const best = list.sort((a, b) => value(b) - value(a) || a.id - b.id)[0];
    if (!best) continue;
    mem.tpl.push(best.id);
    await run("UPDATE templates SET uses = uses + 1 WHERE id = ?", best.id);
    return best;
  }
  return null;
}
/** Para reaccionar a una respuesta: primero según la situación y, si ya se usaron todas en este chat, una general. */
export function reactionKeys(text) {
  return [...new Set([situationOf(text), "general"])];
}
/** Se cerró la venta: suma a favor de cada plantilla usada en el chat. */
export async function rewardTemplates(mem) {
  for (const id of new Set(mem.tpl ?? [])) await run("UPDATE templates SET wins = wins + 1 WHERE id = ? AND company_id = ?", id, companyId());
}
/** ¿Ya aprendió suficientes respuestas para esta objeción como para no necesitar la IA? */
export async function knowsObjection(text) {
  await seed();
  return Number((await one("SELECT count(*) AS n FROM templates WHERE company_id = ? AND key = ? AND active = 1 AND source <> 'fabrica'", companyId(), objectionOf(text))).n) >= LEARNED_ENOUGH;
}

const SECTOR = /\b(\w{3,}erias?|restaurantes?|tiendas?|clinicas?|consultorios?|hotel(es)?|colegios?|gimnasios?|talleres|taller|almacen(es)?|salon(es)?|inmobiliarias?|spa|bar|cafe|farmacias?|repuestos|ropa|zapatos|pan|comida|pacientes?|alumnos?|huespedes|pedidos?|cotizacion(es)?|citas?|reservas?)\b/;
// Afirmaciones sobre lo que ofrece la empresa: eso es información y la aprueba una persona.
const CLAIM = /\b((valor|costo|inversion) (depende|varia|es)|asistente|sistema|nuestr[oa]s?|diagnostico|servicios?|incluye|ofrece\w*|integra\w*|automatiz\w*|responde solo|podemos|podremos|puede(n)? (liberar|corregir)|se puede)\b/;
const COMMON = new Set(["whatsapp", "excel", "crm", "ia", "flux"]);
/** Por qué una frase NO sirve como plantilla, o null si sirve: nada de datos del cliente, cifras, promesas ni rubros. */
export function badTemplate(text, { isObjection = false, personal = [], said = "" } = {}) {
  const t = String(text ?? "").trim(), n = norm(t);
  if (t.length < 15 || t.length > 180) return "largo";
  if (/\d|[[\]{}<>\n]/.test(t) || inventedClaims(t, "").length) return "trae cifras o promesas";
  if (promisesHuman(t)) return "promete un asesor";
  if (isObjection ? (t.match(/\?/g) ?? []).length !== 1 || !/\?$/.test(t) : /[?¿]/.test(t)) return isObjection ? "debe terminar en una pregunta" : "trae una pregunta";
  if (SECTOR.test(n) || /\b(manana|lunes|martes|miercoles|jueves|viernes|sabado|domingo|precio|cuesta|cotizacion)\b/.test(n)) return "es de un caso particular";
  if (CLAIM.test(n)) return "afirma algo sobre la empresa";
  // Palabras propias de lo que contó este cliente (por la raíz), salvo las que sirven para cualquiera.
  const own = new Set(norm(said).split(" ").filter((w) => w.length >= 5 && !/^(tiemp|mensaj|whats|client|negoci|ayuda|mucho|hacer|entien|traba|equip|importa|decid|gracias|costo|caro|preci|presup|inversi|momento)/.test(w)).map((w) => w.slice(0, 5)));
  if (n.split(" ").some((w) => w.length >= 5 && own.has(w.slice(0, 5)))) return "usa palabras de este cliente";
  for (const p of personal) for (const w of norm(p).split(" ")) if (w.length >= 3 && ` ${n} `.includes(` ${w} `)) return "nombra al cliente";
  // Una mayúscula en mitad de la frase suele ser un nombre propio.
  for (const m of t.matchAll(/[\p{L},;]\s+(\p{Lu}\p{L}+)/gu)) if (!COMMON.has(norm(m[1]))) return "trae un nombre propio";
  return null;
}
/** Quita de una respuesta a una objeción las frases con datos de la empresa; conserva la reacción y la pregunta. */
export const withoutClaims = (text) => {
  const parts = String(text ?? "").replace(/;\s*/g, ". ").match(/[^.?!]+[.?!]+/g) ?? [];
  return parts.map((s) => s.trim()).filter((s) => !CLAIM.test(norm(s)) && !/\b(asesor|cotiz\w*)\b/.test(norm(s))).map((s) => s.replace(/^(¿?)(\p{Ll})/u, (_, q, c) => q + c.toUpperCase())).join(" ");
};
/** Guarda la versión reutilizable de una respuesta de la IA. Devuelve true si quedó como plantilla. */
export async function learnTemplate(clientText, text, { isObjection = false, personal = [], said = clientText } = {}) {
  if (isObjection) text = withoutClaims(text);
  const why = text ? badTemplate(text, { isObjection, personal, said }) : "sin propuesta";
  if (why) return false;
  await seed();
  const key = isObjection ? objectionOf(clientText) : situationOf(clientText), list = await all("SELECT * FROM templates WHERE company_id = ? AND key = ?", companyId(), key);
  if (list.some((x) => x.qnorm === norm(text))) return false; // incluye las que una persona pausó: no vuelven solas
  const on = list.filter((x) => x.active);
  if (on.length >= MAX_PER_KEY) { // sale la que peor ha funcionado, si ya tuvo su oportunidad
    const worst = on.filter((x) => x.uses >= 10).sort((a, b) => a.wins / a.uses - b.wins / b.uses)[0];
    if (!worst) return false;
    await run("UPDATE templates SET active = 0 WHERE id = ?", worst.id);
  }
  await run("INSERT INTO templates (company_id, key, text, qnorm, source) VALUES (?, ?, ?, ?, 'ia') ON CONFLICT DO NOTHING", companyId(), key, text.trim(), norm(text));
  return true;
}

/**
 * Aprende de los asesores: si el cliente preguntó algo y una persona se lo respondió, queda en el Laboratorio con esa
 * respuesta lista para aprobar. Al aprobarla, Flux la usa en todos los chats sin gastar IA.
 */
export async function learnFromHuman(conv, reply) {
  const a = redact(reply).trim();
  if (a.length < 20 || /\?\s*$/.test(a) || a.includes("[")) return false;
  const before = await one("SELECT text FROM messages WHERE conv_id = ? AND role = 'client' ORDER BY id DESC LIMIT 1", conv.id);
  let q = null; try { q = JSON.parse(conv.handoff || "null")?.pregunta_pendiente ?? null; } catch {}
  if (before && understand(before.text).intent === "pregunta") q = before.text;
  if (!q || String(q).length > 300) return false;
  const qn = norm(q).slice(0, 200), cid = companyId();
  if (!qn || (await one("SELECT 1 AS x FROM improvements WHERE company_id = ? AND qnorm = ? AND kind = 'asesor'", cid, qn))) return false;
  const prev = await one("SELECT id FROM improvements WHERE company_id = ? AND qnorm = ? AND status = 'pendiente'", cid, qn);
  if (prev) await run("UPDATE improvements SET suggestion = ?, kind = 'asesor' WHERE id = ?", a.slice(0, 1500), prev.id); // la de una persona vale más que la de la IA
  else await run("INSERT INTO improvements (company_id, conv_id, kind, question, qnorm, suggestion) VALUES (?, ?, 'asesor', ?, ?, ?)", cid, conv.id, redact(q), qn, a.slice(0, 1500));
  return true;
}
