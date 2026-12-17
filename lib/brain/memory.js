// Memoria de Flux, siempre dentro de la empresa actual:
//  - de trabajo: lo que ya se sabe en esta conversación (datos, necesidad, objeciones, aclaraciones pedidas);
//  - de largo plazo: lo que se sabe del cliente (mismo teléfono) de conversaciones anteriores;
//  - resumen: cuando la conversación es larga, un resumen corto reemplaza los mensajes viejos en el contexto.
import { one, run } from "../db.js";
const cut = (s, n) => String(s ?? "").trim().slice(0, n);
import { companyId } from "../tenant.js";

const parse = (s, d) => { try { return JSON.parse(s || "") ?? d; } catch { return d; } };
export const emptyMemory = () => ({ slots: {}, need: null, objections: [], clarified: {}, unresolved: 0, reasons: [] });
export const memoryOf = (c) => ({ ...emptyMemory(), ...parse(c?.memory, {}) });

export async function saveMemory(convId, mem) {
  mem.objections = (mem.objections ?? []).slice(-5); mem.reasons = (mem.reasons ?? []).slice(-8);
  await run("UPDATE conversations SET memory = ? WHERE id = ? AND company_id = ?", JSON.stringify(mem), Number(convId), companyId());
}

/** Datos del cliente (teléfono, correo) nunca se guardan en la memoria que va a la IA. */
export function absorb(mem, entities) {
  for (const k of ["ciudad", "cantidad", "fecha", "nombre", "empresa"]) if (entities[k] != null && mem.slots[k] == null) mem.slots[k] = entities[k];
  return mem;
}

/** Memoria de largo plazo del cliente de un chat real. */
export async function contactOf(c) {
  if (c.kind !== "real" || !c.phone) return null;
  const r = await one("SELECT * FROM contacts WHERE company_id = ? AND phone = ?", companyId(), c.phone);
  return r ? { ...r, facts: parse(r.facts, {}) } : null;
}
export async function rememberContact(c, mem, answers) {
  if (c.kind !== "real" || !c.phone) return;
  const facts = { ...mem.slots, ...(mem.need ? { necesidad: mem.need } : {}) };
  const summary = summarize(c, mem, answers);
  await run(`INSERT INTO contacts (company_id, phone, name, facts, summary, chats) VALUES (?, ?, ?, ?, ?, 1)
    ON CONFLICT(company_id, phone) DO UPDATE SET name = excluded.name, facts = excluded.facts, summary = excluded.summary, last_seen = datetime('now')`,
    companyId(), c.phone, c.name, JSON.stringify(facts), summary);
}

/** Resumen corto, sin IA: datos, necesidad, respuestas y objeciones. Se usa en el contexto y en la ficha de traspaso. */
export function summarize(c, mem, answers = []) {
  const s = mem.slots, parts = [];
  if (s.nombre || c?.name) parts.push(`Cliente: ${s.nombre || c.name}${s.empresa ? ` (${s.empresa})` : c?.company ? ` (${c.company})` : ""}`);
  if (s.ciudad) parts.push(`Ciudad: ${s.ciudad}`);
  if (mem.need) parts.push(`Necesidad: ${mem.need}`);
  for (const a of answers) parts.push(`${a.q} → ${a.a}`);
  if (mem.objections?.length) parts.push(`Objeciones: ${mem.objections.join("; ")}`);
  return cut(parts.join("\n"), 1200);
}
