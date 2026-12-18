// Cierre de la conversación: el mensaje final con la página web de la empresa y la encuesta «¿Logramos resolver su consulta?».
// Flujo: Flux se despide y pregunta (👍 / 👎) → 👍: agradece con la página web → 👎: ofrece un asesor humano (Sí / No).
// El estado vive en conversations.survey: «csat» y «asesor» esperan respuesta; «si» y «no» es lo que contestó el cliente.
import { norm } from "./text.js";

export const SURVEY_Q = "¿Logramos resolver su consulta?";
export const SURVEY_BTNS = ["👍", "👎"];
export const HUMAN_Q = "¿Desea que lo comunique con un asesor humano?";
export const HUMAN_BTNS = ["Sí, por favor", "No, gracias"];
export const PENDING = ["csat", "asesor"];

/** La invitación a la página web (vacía si la empresa no la configuró en el Entrenador). */
export const siteLine = (t) => (t?.sitio ? `Le invitamos a visitar nuestra página: ${t.sitio}` : "");
/** Agrega la invitación a la página al final de un mensaje. */
export const withSite = (text, t) => [String(text ?? "").trim(), siteLine(t)].filter(Boolean).join("\n\n");

const YES = /^(si|claro|listo|resuelto|resuelta|si se resolvio|perfecto|excelente|todo bien|muy bien|bien|ok|okay|vale|de una|por favor|si por favor|si gracias|me sirvio|me ayudo|correcto)\b/;
const NO = /^(no|nada|para nada|todavia no|aun no|tampoco|mal|no del todo|no se resolvio|no me sirvio|no me ayudo)\b/;
/** Lo que respondió a la encuesta o a la oferta de asesor: «si», «no» o null si escribió otra cosa. */
export function surveyAnswer(text) {
  const raw = String(text ?? "").trim();
  if (/👍|👌|✅|🙌|😊|🙂/u.test(raw) && !/👎/u.test(raw)) return "si";
  if (/👎|❌|😞|😕|🙁/u.test(raw)) return "no";
  const n = norm(raw);
  if (!n || n.split(" ").length > 8) return null;
  return NO.test(n) ? "no" : YES.test(n) ? "si" : null;
}

/** Una pregunta con botones se ve igual en WhatsApp y en la app: el texto termina en la pregunta. */
export const surveyText = (farewell) => [String(farewell ?? "").trim(), SURVEY_Q].filter(Boolean).join("\n\n");
