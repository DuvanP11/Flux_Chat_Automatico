import { getSetting } from "./db.js";
import { ANS_OPTIONS, DEFAULT_ANS } from "./kpi.js";

/** Meta del ANS en segundos (se cambia en el tablero de KPI). */
export async function getAns() { const v = Number((await getSetting("kpi", {}))?.ans); return ANS_OPTIONS.includes(v) ? v : DEFAULT_ANS; }
