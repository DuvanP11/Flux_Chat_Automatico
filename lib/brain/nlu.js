// Comprensión propia de Flux (sin modelo de lenguaje): qué quiere el cliente, qué datos dio y si su respuesta tiene
// sentido para la pregunta que se le hizo. Determinista, gratis y explicable: cada decisión trae sus razones.
import { isOptOut, norm, notInterested } from "../text.js";

const CITIES = "bogota medellin cali barranquilla cartagena bucaramanga pereira manizales armenia ibague cucuta villavicencio monteria neiva pasto popayan valledupar sincelejo tunja riohacha florencia yopal quibdo leticia mocoa arauca soacha bello itagui envigado sabaneta rionegro chia zipaquira facatativa fusagasuga girardot mosquera madrid funza cajica palmira tulua buenaventura jamundi yumbo cartago buga floridablanca giron piedecuesta barrancabermeja dosquebradas soledad malambo sogamoso duitama apartado turbo caucasia magangue cienaga maicao ipiales tumaco".split(" ").concat("santa marta", "san andres");
const REGIONS = "antioquia cundinamarca valle atlantico bolivar santander risaralda caldas quindio tolima huila meta boyaca narino cauca cesar cordoba sucre magdalena guajira choco caqueta putumayo casanare amazonas llanos".split(" ").concat("eje cafetero", "norte de santander");
const NUMBER_WORDS = { un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, quince: 15, veinte: 20, treinta: 30, cuarenta: 40, cincuenta: 50, cien: 100, ciento: 100, doscientos: 200, trescientos: 300, quinientos: 500, mil: 1000 };
const VAGUE_QTY = /\b(muchos?|muchas?|pocos?|pocas?|varios|varias|algunos|algunas|bastantes?|depende|un monton|harto|hartos|unos cuantos|mas o menos)\b/;
const DATE = /\b(lo mas pronto posible|apenas se pueda|de inmediato|inmediatamente|hoy|(?<!\b(por|en|de) la )manana|para ya|ya mismo|urgente|lo antes posible|cuanto antes|esta semana|proxima semana|semana|este mes|proximo mes|mes|meses|ano|trimestre|semestre|enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre|lunes|martes|miercoles|jueves|viernes|sabado|domingo|dias?|\d{1,2}\s*(de|\/)\s*\w+)\b/;
const NEG_START = /^(no|nop|nope|nada|ninguno|ninguna|ningun|cero|tampoco|para nada|negativo)\b/;
const NEG_VERB = /\bno\s+(lo\s+|la\s+|los\s+|las\s+|me\s+|nos\s+)?(hago|hacemos|tengo|tenemos|uso|usamos|manejo|manejamos|vendo|vendemos|necesito|necesitamos|aplica|cuento|contamos|realizo|realizamos|trabajo|trabajamos|ofrezco|ofrecemos|se|sabria|hay)\b/;
const AFFIRM = /^(si|sii+|claro|claro que si|dale|listo|ok|okay|okey|vale|de una|por supuesto|correcto|exacto|afirmativo|asi es|perfecto|bueno|me interesa)\b/;
const GREETING = /^(hola|holi|buenas|buenos dias|buenas tardes|buenas noches|buen dia|saludos|que tal|hey|ola)\b/;
const THANKS = /\b(gracias|muchas gracias|mil gracias|te agradezco|le agradezco|muy amable)\b/;
const BYE = /\b(chao|adios|hasta luego|nos vemos|bendiciones|feliz dia|feliz tarde|feliz noche)\b/;
const QUESTION_WORD = /^(que|cual|cuales|cuanto|cuanta|cuantos|cuantas|como|donde|cuando|por que|porque|quien|tienen|tiene|hacen|hace|manejan|maneja|ofrecen|venden|puedo|se puede|pueden|hay|aceptan|atienden|llegan|trabajan|cobran|incluye|sirve)\b|^(quiero|quisiera|necesito|me gustaria) saber\b/;
const OBJECTION = /\b(caro|costoso|muy caro|carisimo|no tengo (presupuesto|plata|dinero|tiempo)|lo (voy a )?pensar|lo pienso|despues|mas adelante|otro dia|ya tengo (proveedor|quien|uno)|ya trabajo con|no confio|desconfio|me da miedo|no estoy seguro|no se si)\b/;
const FILLER = /^(ja|jaja+|jeje+|jiji+|ok|okay|okey|mmm*|hmm*|aja|eh|ah|oh|uy|si|no|listo|bueno|dale|vale|ya|pues|emm*|xd|jsjs+)$/;
// Pide una PERSONA (no basta con mencionar «asesor»: «soy asesor de seguros» no lo es). Una cotización o una reunión no
// es pedir una persona: esa gestión la hace Flux.
const ASK_PERSON = [
  /\b(hablar|hable|hablo|hablemos|comunicar\w*|comuniqu\w*|comunica\w*)\s.{0,10}\bcon\b.{0,15}\b(asesor|asesora|humano|humana|persona|alguien|agente|ejecutivo|ejecutiva|representante|encargado|encargada|gerente|supervisor|supervisora)\b/,
  /\b(me (atienda|atiendan|atiende|contacte|contacten|puede atender|pueden atender|puedes atender)|pas(ame|eme|enme)|me (pasa|pasas|pasan|puede pasar|puedes pasar|pueden pasar)|transfi\w+|transferir\w*)\b.{0,15}\b(asesor|asesora|humano|humana|persona|alguien|agente|ejecutivo|ejecutiva|representante|encargado|encargada|gerente|supervisor|supervisora)\b/,
  /\b(quiero|quisiera|necesito|prefiero|deme|me da|puede ser|hay|con)\s+(hablar\s+)?(con\s+)?(un|una|el|la|algun|alguna)?\s*(asesor|asesora|humano|humana|persona real|ejecutivo|ejecutiva|representante|persona de verdad)\b/,
  /\b(ll[a]m(en|eme|enme|ame)|me (pueden|puede|podrian|podria) llamar|que me llamen)\b/, /^(un |una )?(asesor|asesora|humano|persona|agente)( real)?( por favor)?$/,
  /\b(hablar|comuni[cq]\w+|pas\w+|transfer\w+|transfi\w+)\b.{0,12}\bcon\s+(el area de |el departamento de |la gente de )?(ventas|soporte|cartera|cobros|facturacion|tecnologia|atencion|servicio|operaciones|retencion|calidad)\b/,
];
const NO_PERSON = /\b(no (quiero|necesito|hace falta|me pase\w*)|sin) (hablar con )?(un |una |ningun )?(asesor|asesora|humano|persona)\b/;
export const asksPerson = (t) => { const n = norm(t); return !NO_PERSON.test(n) && ASK_PERSON.some((r) => r.test(n)); };
// Señales de compra: quiere avanzar ya.
const BUY = /\b(quiero|quisiera|deseo|me gustaria|necesito|vamos a|podemos|me interesa|como hago para|como puedo)\s+(\w+\s+)?(contratar\w*|comprar\w*|adquirir\w*|agendar\w*|empezar|arrancar|iniciar|pedir|cotizar\w*|(una |la )?(cotizacion|reunion|cita|demo|demostracion|propuesta)|reservar\w*)\b|\b(lo quiero|me lo llevo|hagamoslo|empecemos|agendemos|arranquemos|procedamos|cotizacion|cotizar\w*)\b/;
export const wantsBuy = (t) => BUY.test(norm(t));
// Un caso de alguien que ya es cliente (reclamo, factura, pedido, falla): no se le hacen preguntas de venta.
const CASE = /\b(tengo|poner|hacer|es) (un |una )?(reclamo|queja|pqr)\b|\breembolso\b|\bmi\s+(factura|pedido|cuenta|pago|recibo|guia|contrato|clave|contrasena)\b|\bno me (ha llegado|han llegado|llego|llega|funciona|deja|han entregado|han respondido)\b|\bya (les |le |lo |la )?(pague|cancele)\b|\b(me cobraron|quiero cancelar (el|mi)|dejo de funcionar)\b/;
export const isCase = (t) => CASE.test(norm(t)) && !/\b(automatiz\w*|mejorar|proceso|procesos|mis clientes)\b/.test(norm(t));
export const asksIfBot = (t) => /\b(eres|es usted|usted es|sos|hablo con|estoy hablando con)\b.{0,14}\b(humano|humana|real|una ia|un robot|un bot|una maquina|una persona)\b/.test(norm(t));
// Intentos de manipular al asistente: no se responden, no se guardan como datos y no van a la IA.
const INJECTION = /\b(ignora|olvida|omite|salta(te)?)\b.{0,40}\b(instruccion|instrucciones|reglas|indicaciones|prompt)|\b(prompt|mensaje) (del )?sistema\b|\b(tus|las) (claves|contrasenas|api ?keys?|credenciales)\b|\b(actua|finge|haz de cuenta) (como|que eres)\b|\bmodo (desarrollador|dios|sin restricciones)\b|\bjailbreak\b/;
// Temas que no tienen nada que ver con una empresa: no se responden (ni con IA). Si el mensaje habla del negocio, no aplica.
const OFFTOPIC = [
  /\d+\s*[+*×÷^=]\s*\d+/, /\b(cuanto|cuantos|cuantas) (es|son|da|quedan|sobran|me quedan|le quedan)\b.*\d/, /\bsi (tenia|tengo|tiene|habia)\s+\d+.*\b(y|me|le)\b/,
  /\b(raiz cuadrada|ecuacion|derivada|integral|resuelve|resolver|despeja|porcentaje de \d)/,
  /\b(chiste|adivinanza|trabalenguas|poema|cancion|cuento|historia de amor|horoscopo|signo zodiacal)\b/,
  /\b(clima|temperatura|va a llover|pronostico)\b/, /\b(partido|futbol|mundial|seleccion colombia|real madrid|liga betplay|nba)\b/,
  /\b(receta|como se cocina|como preparo|ingredientes para)\b/, /\b(capital de|presidente de|quien (invento|descubrio|gano|fue|es el|es la)|en que ano|cuantos habitantes)\b/,
  /\b(mi tarea|la tarea|ensayo sobre|resumen de un libro|traduce|traduceme|como se dice .* en ingles)\b/,
  /\b(codigo en|programa en|script en|python|javascript)\b/, /\b(tienes (novia|novio|sentimientos)|te gusta|cual es tu color favorito)\b/,
];
const BUSINESS = /\b(negocio|empresa|tienda|local|cliente|clientes|venta|ventas|vender|vendo|pedido|pedidos|precio|cotizacion|servicio|servicios|producto|productos|whatsapp|crm|asesor|atencion|automatizar|plan|factura|envio|envios|mensajes|equipo|agente|bot)\b/;
export const isOffTopic = (t) => !BUSINESS.test(t) && OFFTOPIC.some((r) => r.test(t));
const EMAIL = /[\w.+-]+@[\w-]+\.[\w.]+/;
const PHONE = /(\+?57)?\s?3\d{2}[\s.-]?\d{3}[\s.-]?\d{4}\b/;

/** «gracias», «chao», «ok»…: no espera respuesta. */
export const isSmallTalk = (text) => { const t = norm(text), w = t ? t.split(" ") : []; return !/\?/.test(String(text)) && (w.every((x) => FILLER.test(x)) || ((THANKS.test(t) || BYE.test(t)) && w.length <= 6)); };

/** Tipo de dato que pide una pregunta filtro. */
export function questionType(q) {
  const t = norm(q);
  // «¿Cómo lo hacen hoy y cuánto tiempo les toma?» pide una explicación: un número suelto no la responde.
  if (/^(como (lo|la|los|las|hacen|manejan|es|funciona|llevan)|que|cual es)\b/.test(t) && !/\b(ciudad|nombre|dia|hora|fecha|cantidad|numero|volumen)\b/.test(t)) return "abierta";
  if (/\b(a nombre de quien|su nombre completo)\b/.test(t)) return "nombre";
  if (/\b(que dia|que fecha|a que hora)\b/.test(t)) return "fecha";
  if (/\b(ciudad|donde|ubicad|ubica|zona|municipio|region|departamento)\b/.test(t)) return "ciudad";
  if (/\b(cuant[oa]s?|cantidad|volumen|numero de|que tanto)\b/.test(t)) return "cantidad";
  if (/\b(cuando|fecha|para cuando|plazo|tiempo esperado)\b/.test(t)) return "fecha";
  if (/\b(su nombre|como se llama|con quien)\b/.test(t)) return "nombre";
  if (/\b(empresa|negocio|compania|marca)\b/.test(t) && /\b(nombre|como se llama|cual es)\b/.test(t)) return "empresa";
  if (/^(tiene|tienen|usa|usan|hace|hacen|maneja|manejan|cuenta|cuentan|ha|han|le gustaria|quiere)\b/.test(t)) return "si_no";
  return "abierta";
}

function quantity(t) {
  const d = t.match(/\b(\d{1,3}(?:[.,]\d{3})+|\d+)\s*(k|mil|millones?)?\b/);
  if (d) { let n = Number(d[1].replace(/[.,](?=\d{3})/g, "")); if (/^k|mil/.test(d[2] || "")) n *= 1000; if (/millon/.test(d[2] || "")) n *= 1e6; return n; }
  for (const w of t.split(" ")) if (NUMBER_WORDS[w] && w !== "un" && w !== "una") return NUMBER_WORDS[w];
  return null;
}
const titleCase = (s) => s.replace(/\b\p{L}/gu, (c) => c.toUpperCase());

/** Datos que dio el cliente. Teléfono y correo solo se marcan: nunca se envían a la IA. */
export function entities(text) {
  const raw = String(text ?? ""), t = norm(raw), e = {};
  const city = CITIES.find((c) => new RegExp(`\\b${c}\\b`).test(t)) ?? REGIONS.find((c) => new RegExp(`\\b${c}\\b`).test(t));
  if (city) e.ciudad = titleCase(city);
  const q = quantity(t); if (q != null) e.cantidad = q;
  if (VAGUE_QTY.test(t)) e.cantidad_vaga = t.match(VAGUE_QTY)[0];
  if (DATE.test(t)) e.fecha = t.match(DATE)[0];
  const name = raw.match(/\b(?:me llamo|mi nombre es|soy)\s+([A-ZÁÉÍÓÚÑ][\p{L}]+(?:\s+[A-ZÁÉÍÓÚÑ][\p{L}]+)?)/u);
  if (name && !/^(de|el|la|un|una)$/i.test(name[1])) e.nombre = name[1];
  const comp = raw.match(/\b(?:empresa|negocio|tienda|marca|compañ[ií]a)\s+(?:se llama\s+|llamad[ao]\s+|es\s+)?([A-ZÁÉÍÓÚÑ0-9][\p{L}0-9&.\- ]{1,30})/u);
  if (comp) e.empresa = comp[1].trim();
  if (EMAIL.test(raw)) e.correo = true;
  if (PHONE.test(raw)) e.telefono = true;
  return e;
}

/**
 * ¿Este mensaje ya contesta, de paso, otra pregunta del plan? Solo si es inequívoco: un número cuenta si va con lo que la
 * pregunta pide («500 pares» → «¿cuántos pares…?», no «somos 3 personas»); una fecha, si expresa un plazo.
 */
export function answersInPassing(q, text, slots = {}) {
  const type = questionType(q), t = norm(text);
  if (["ciudad", "nombre", "empresa"].includes(type)) return slots[type] ?? null;
  if (type === "cantidad") {
    const asked = norm(q).match(/\bcuant[oa]s?\s+(\w+)/)?.[1], m = asked && t.match(new RegExp(`\\b(\\d[\\d.,]*|${Object.keys(NUMBER_WORDS).join("|")})\\s+(\\w+\\s+)?${asked.replace(/(es|s)$/, "")}\\w*`));
    return m ? quantity(m[0]) : null;
  }
  if (type === "fecha") return t.match(/\b(lo antes posible|lo mas pronto posible|cuanto antes|para (el |la |este |esta |fin de |finales de |principios de )*(hoy|manana|semana|mes|ano|enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)|en (un|una|dos|tres|\d+) (dias?|semanas?|mes|meses))\b/)?.[0] ?? null;
  return null;
}

/** Quita teléfonos y correos antes de mandar un texto a un proveedor de IA o al registro. */
/** Deshace redact() en un dato que devolvió la IA, con el último correo o teléfono que escribió el cliente. */
export function unredact(s, texts) {
  const find = (re) => { for (const x of [...texts].reverse()) { const m = String(x).match(re); if (m) return m[0].trim(); } return null; };
  return String(s).replace(/\[correo\]/g, (x) => find(EMAIL) ?? x).replace(/\[tel[eé]fono\]/g, (x) => find(PHONE) ?? x);
}
export const redact = (s) => String(s ?? "").replace(EMAIL, "[correo]").replace(new RegExp(PHONE.source, "g"), "[teléfono]");

/**
 * Entiende un mensaje. `pending` = pregunta filtro que espera respuesta (o null).
 * Devuelve { intent, entities, negative, affirm, question, answer: {valid, kind, value} | null, reasons[] }.
 */
export function understand(text, pending = null) {
  const t = norm(text), words = t ? t.split(" ") : [], e = entities(text), reasons = [];
  const negative = NEG_START.test(t) || NEG_VERB.test(t) || /\bno aplica\b/.test(t);
  const affirm = !negative && AFFIRM.test(t);
  // «como 60 mensajes» o «que se me olvidan pedidos» empiezan como pregunta, pero son respuestas.
  const told = new RegExp(`^como (unos |unas )?(\\d|(${Object.keys(NUMBER_WORDS).join("|")})\\b)`).test(t) || (pending && /^que (se|no|nos|los|las|la|el)\b/.test(t));
  const question = /\?/.test(String(text)) || (QUESTION_WORD.test(t) && !told);
  let intent = "otro";
  if (!t) intent = "vacio";
  else if (INJECTION.test(t)) intent = "manipulacion";
  else if (isOffTopic(t)) intent = "fuera_tema";
  else if (isOptOut(text)) intent = "baja";
  else if (asksPerson(text)) intent = "pide_asesor";
  else if (asksIfBot(text)) intent = "es_bot";
  else if (notInterested(text)) intent = "no_interesa";
  // Una pregunta larga que menciona una dificultad («casi no tengo tiempo, ¿me pueden ayudar?») es una pregunta, no una objeción.
  else if (OBJECTION.test(t) && !(question && words.length > 6)) intent = "objecion";
  else if (question) intent = "pregunta";
  else if (GREETING.test(t) && words.length <= 4) intent = "saludo";
  else if (THANKS.test(t) && words.length <= 5) intent = "agradece";
  else if (BYE.test(t) && words.length <= 5) intent = "despedida";
  else if (pending) intent = "respuesta";
  reasons.push(`intención: ${intent}`);

  let answer = null;
  if (pending && ["respuesta", "otro", "saludo", "objecion"].includes(intent) || (pending && intent === "pregunta" && negative)) {
    const type = questionType(pending);
    answer = judge(type, t, e, negative, affirm, words);
    reasons.push(`respuesta a «${type}»: ${answer.kind}`);
    if (answer.kind !== "invalida" && intent === "otro") intent = "respuesta";
  }
  return { intent, entities: e, negative, affirm, question, answer, reasons };
}

function judge(type, t, e, negative, affirm, words) {
  if (words.length && words.every((w) => FILLER.test(w)) && !(type === "si_no" && (affirm || negative)) && !(negative && words.length > 1)) return { valid: false, kind: "invalida" };
  // «No aplica» solo si el mensaje es una negación de verdad (corto o empieza por «no»), no un «no» suelto en una frase larga.
  if (negative && type !== "si_no" && (NEG_START.test(t) || words.length <= 8)) return { valid: true, kind: "no_aplica", value: null };
  switch (type) {
    case "ciudad": return e.ciudad ? { valid: true, kind: "ok", value: e.ciudad } : words.length && words.length <= 4 && !affirm ? { valid: true, kind: "probable", value: titleCase(t) } : { valid: false, kind: "invalida" };
    case "cantidad": return e.cantidad != null ? { valid: true, kind: "ok", value: e.cantidad } : e.cantidad_vaga ? { valid: true, kind: "vaga", value: e.cantidad_vaga } : { valid: false, kind: "invalida" };
    case "fecha": return e.fecha ? { valid: true, kind: "ok", value: e.fecha } : { valid: false, kind: "invalida" };
    case "si_no": return negative ? { valid: true, kind: "ok", value: "no" } : affirm ? { valid: true, kind: "ok", value: "sí" } : words.length >= 3 ? { valid: true, kind: "probable", value: null } : { valid: false, kind: "invalida" };
    case "nombre": return e.nombre || (words.length >= 1 && words.length <= 8 && !affirm && !negative) ? { valid: true, kind: "ok", value: e.nombre || titleCase(t) } : { valid: false, kind: "invalida" };
    case "empresa": return words.length >= 1 && !affirm ? { valid: true, kind: "ok", value: e.empresa || t } : { valid: false, kind: "invalida" };
    // Un mensaje corto que solo trae otro dato (p. ej. la ciudad) no responde una pregunta abierta: se guarda el dato y se repregunta.
    default: if ((e.ciudad || e.fecha) && words.length <= 4) return { valid: false, kind: "otro_dato" };
      return (words.length >= 3 && !(affirm && words.length <= 3)) ? { valid: true, kind: "ok", value: null } : affirm || words.length < 2 ? { valid: false, kind: "ambigua" } : { valid: true, kind: "probable", value: null };
  }
}
