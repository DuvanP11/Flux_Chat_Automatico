// Comprensión propia de Flux (sin modelo de lenguaje): qué quiere el cliente, qué datos dio y si su respuesta tiene
// sentido para la pregunta que se le hizo. Determinista, gratis y explicable: cada decisión trae sus razones.
import { isOptOut, norm, notInterested, wantsHuman } from "../text.js";

const CITIES = "bogota medellin cali barranquilla cartagena bucaramanga pereira manizales armenia ibague cucuta villavicencio santa marta monteria neiva pasto popayan valledupar sincelejo tunja riohacha florencia yopal quibdo leticia mocoa arauca san andres soacha bello itagui envigado sabaneta rionegro chia zipaquira facatativa fusagasuga girardot mosquera madrid funza cajica palmira tulua buenaventura jamundi yumbo cartago buga floridablanca giron piedecuesta barrancabermeja dosquebradas soledad malambo sogamoso duitama apartado turbo caucasia magangue cienaga maicao ipiales tumaco".split(" ");
const REGIONS = "antioquia cundinamarca valle atlantico bolivar santander risaralda caldas quindio tolima huila meta boyaca narino cauca cesar cordoba sucre magdalena guajira norte de santander choco caqueta putumayo casanare amazonas costa eje cafetero llanos".split(" ");
const NUMBER_WORDS = { un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, quince: 15, veinte: 20, treinta: 30, cuarenta: 40, cincuenta: 50, cien: 100, ciento: 100, doscientos: 200, trescientos: 300, quinientos: 500, mil: 1000 };
const VAGUE_QTY = /\b(muchos?|muchas?|pocos?|pocas?|varios|varias|algunos|algunas|bastantes?|depende|un monton|harto|hartos|unos cuantos|mas o menos)\b/;
const DATE = /\b(hoy|manana|pasado manana|ya|urgente|lo antes posible|cuanto antes|esta semana|proxima semana|semana|este mes|proximo mes|mes|meses|ano|trimestre|semestre|enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre|lunes|martes|miercoles|jueves|viernes|sabado|domingo|dias?|\d{1,2}\s*(de|\/)\s*\w+)\b/;
const NEG_START = /^(no|nop|nope|nada|ninguno|ninguna|ningun|cero|tampoco|para nada|negativo)\b/;
const NEG_VERB = /\bno\s+(lo\s+|la\s+|los\s+|las\s+|me\s+|nos\s+)?(hago|hacemos|tengo|tenemos|uso|usamos|manejo|manejamos|vendo|vendemos|necesito|necesitamos|aplica|cuento|contamos|realizo|realizamos|trabajo|trabajamos|ofrezco|ofrecemos|se|sabria|hay)\b/;
const AFFIRM = /^(si|sii+|claro|claro que si|dale|listo|ok|okay|okey|vale|de una|por supuesto|correcto|exacto|afirmativo|asi es|perfecto|bueno|me interesa)\b/;
const GREETING = /^(hola|holi|buenas|buenos dias|buenas tardes|buenas noches|buen dia|saludos|que tal|hey|ola)\b/;
const THANKS = /\b(gracias|muchas gracias|mil gracias|te agradezco|le agradezco|muy amable)\b/;
const BYE = /\b(chao|adios|hasta luego|nos vemos|bendiciones|feliz dia|feliz tarde|feliz noche)\b/;
const QUESTION_WORD = /^(que|cual|cuales|cuanto|cuanta|cuantos|cuantas|como|donde|cuando|por que|porque|quien|tienen|tiene|hacen|hace|manejan|maneja|ofrecen|venden|puedo|se puede|pueden|hay|aceptan|atienden|llegan|trabajan|cobran|incluye|sirve)\b/;
const OBJECTION = /\b(caro|costoso|muy caro|carisimo|no tengo (presupuesto|plata|dinero|tiempo)|lo (voy a )?pensar|lo pienso|despues|mas adelante|otro dia|ya tengo (proveedor|quien|uno)|ya trabajo con|no confio|desconfio|me da miedo|no estoy seguro|no se si)\b/;
const FILLER = /^(ja|jaja+|jeje+|jiji+|ok|okay|okey|mmm*|hmm*|aja|eh|ah|oh|uy|si|no|listo|bueno|dale|vale|ya|pues|emm*|xd|jsjs+)$/;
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
  /\b(codigo en|programa en|script en|python|javascript)\b/, /\b(eres (humano|real|una ia|un robot)|tienes (novia|novio|sentimientos)|te gusta|cual es tu color favorito)\b/,
];
const BUSINESS = /\b(negocio|empresa|tienda|local|cliente|clientes|venta|ventas|vender|vendo|pedido|pedidos|precio|cotizacion|servicio|servicios|producto|productos|whatsapp|crm|asesor|atencion|automatizar|plan|factura|envio|envios|mensajes|equipo|agente|bot)\b/;
export const isOffTopic = (t) => !BUSINESS.test(t) && OFFTOPIC.some((r) => r.test(t));
const EMAIL = /[\w.+-]+@[\w-]+\.[\w.]+/;
const PHONE = /(\+?57)?\s?3\d{2}[\s.-]?\d{3}[\s.-]?\d{4}\b/;

/** Tipo de dato que pide una pregunta filtro. */
export function questionType(q) {
  const t = norm(q);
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

/** Quita teléfonos y correos antes de mandar un texto a un proveedor de IA o al registro. */
export const redact = (s) => String(s ?? "").replace(EMAIL, "[correo]").replace(new RegExp(PHONE.source, "g"), "[teléfono]");

/**
 * Entiende un mensaje. `pending` = pregunta filtro que espera respuesta (o null).
 * Devuelve { intent, entities, negative, affirm, question, answer: {valid, kind, value} | null, reasons[] }.
 */
export function understand(text, pending = null) {
  const t = norm(text), words = t ? t.split(" ") : [], e = entities(text), reasons = [];
  const negative = NEG_START.test(t) || NEG_VERB.test(t) || /\bno aplica\b/.test(t);
  const affirm = !negative && AFFIRM.test(t);
  const question = /\?/.test(String(text)) || QUESTION_WORD.test(t);
  let intent = "otro";
  if (!t) intent = "vacio";
  else if (INJECTION.test(t)) intent = "manipulacion";
  else if (isOffTopic(t)) intent = "fuera_tema";
  else if (isOptOut(text)) intent = "baja";
  else if (wantsHuman(text)) intent = "pide_asesor";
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
    case "nombre": return e.nombre || (words.length >= 1 && words.length <= 3 && !affirm) ? { valid: true, kind: "ok", value: e.nombre || titleCase(t) } : { valid: false, kind: "invalida" };
    case "empresa": return words.length >= 1 && !affirm ? { valid: true, kind: "ok", value: e.empresa || t } : { valid: false, kind: "invalida" };
    // Un mensaje corto que solo trae otro dato (p. ej. la ciudad) no responde una pregunta abierta: se guarda el dato y se repregunta.
    default: if ((e.ciudad || e.fecha) && words.length <= 4) return { valid: false, kind: "otro_dato" };
      return (words.length >= 3 && !(affirm && words.length <= 3)) ? { valid: true, kind: "ok", value: null } : affirm || words.length < 2 ? { valid: false, kind: "ambigua" } : { valid: true, kind: "probable", value: null };
  }
}
