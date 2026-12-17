// El plan comercial de Flux: qué debe averiguar (preguntas filtro + sondeo), qué propone para cerrar y qué datos pide al
// cerrar. Lo comparten el razonamiento propio y la IA, así ambos siguen el mismo proceso.
import { norm } from "../text.js";
import { questionType } from "./nlu.js";

export const GENERIC_CLOSE = "dejar registrada su solicitud";
export const closeGoal = (t) => t.cierre?.trim() || GENERIC_CLOSE;
export const closeQuestions = (t) => (t.cierre_datos ?? []).filter(Boolean);

/** Preguntas en orden natural: primero las filtro, luego las de sondeo y al final la de «¿para cuándo?». */
export function planQuestions(t) {
  const main = (t.preguntas ?? []).filter(Boolean), extra = (t.sondeo ?? []).filter((q) => q && !main.some((m) => norm(m) === norm(q)));
  if (!extra.length) return main;
  const isDate = (q) => questionType(q) === "fecha";
  return [...main.filter((q) => !isDate(q)), ...extra, ...main.filter(isDate)];
}
export const missingOf = (qs, answers) => qs.filter((q) => !answers.some((a) => norm(a.q) === norm(q)));

/** Estado del cierre: null → "propuesta" (Flux propuso) → "datos" (el cliente aceptó) → "hecho" (venta registrada). */
export const closeOf = (mem) => (mem.close ??= { state: null, data: [], rejected: 0 });
export const missingClose = (t, mem) => missingOf(closeQuestions(t), closeOf(mem).data)
  .filter((q) => !(questionType(q) === "nombre" && mem.slots?.nombre));
