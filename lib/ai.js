import { getSetting, setSetting } from "./db.js";

/** Proveedor de IA compatible con OpenAI (/chat/completions). La clave vive solo en las variables de entorno, nunca en la base. */
export function aiConfig() {
  const baseUrl = process.env.AI_BASE_URL?.trim().replace(/\/+$/, ""), model = process.env.AI_MODEL?.trim(), apiKey = process.env.AI_API_KEY?.trim() ?? "";
  if (!baseUrl || !model || !/^https?:\/\//.test(baseUrl)) return null;
  if (!apiKey && !/localhost|127\.0\.0\.1/.test(baseUrl)) return null;
  return { baseUrl, model, apiKey };
}

export const dailyCap = () => Math.max(0, Number(process.env.AI_DAILY_CAP ?? 300) || 0);
const today = () => new Date(Date.now() - 5 * 3600_000).toISOString().slice(0, 10); // día en Colombia

export async function usage() {
  const u = await getSetting("ai_usage", { day: today(), calls: 0, tokens: 0 });
  return u.day === today() ? u : { day: today(), calls: 0, tokens: 0 };
}
async function addUsage(tokens) {
  const u = await usage();
  await setSetting("ai_usage", { day: u.day, calls: u.calls + 1, tokens: u.tokens + (tokens || 0) });
}

export async function aiStatus() {
  const cfg = aiConfig(), u = await usage();
  return { configured: !!cfg, model: cfg?.model ?? null, host: cfg ? new URL(cfg.baseUrl).host : null, calls: u.calls, tokens: u.tokens, cap: dailyCap(), available: !!cfg && u.calls < dailyCap() };
}

/** Llama al modelo. Lanza un Error con mensaje en español si falla; el motor de Flux cae al guion. */
export async function complete(system, user) {
  const cfg = aiConfig();
  if (!cfg) throw new Error("La IA no está configurada.");
  if ((await usage()).calls >= dailyCap()) throw new Error("Se alcanzó el tope diario de llamadas a la IA.");
  let res;
  try {
    res = await fetch(`${cfg.baseUrl}/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(cfg.apiKey ? { authorization: `Bearer ${cfg.apiKey}` } : {}) },
      body: JSON.stringify({ model: cfg.model, temperature: 0.3, max_tokens: 400, messages: [{ role: "system", content: system }, { role: "user", content: user }] }),
      signal: AbortSignal.timeout(30_000),
    });
  } catch { throw new Error("No se pudo conectar con el proveedor de IA."); }
  if (res.status === 401 || res.status === 403) throw new Error("El proveedor de IA rechazó la clave.");
  if (res.status === 429) throw new Error("El proveedor de IA pidió esperar (límite de uso).");
  if (!res.ok) throw new Error(`El proveedor de IA respondió ${res.status}.`);
  const data = await res.json().catch(() => null);
  const text = data?.choices?.[0]?.message?.content;
  await addUsage((data?.usage?.prompt_tokens ?? 0) + (data?.usage?.completion_tokens ?? 0));
  if (typeof text !== "string" || !text.trim()) throw new Error("El proveedor de IA devolvió una respuesta vacía.");
  return text;
}
