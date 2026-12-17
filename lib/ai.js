import { getSetting, setSetting } from "./db.js";

// Proveedores de IA, en cadena: si uno falla, pide esperar o rechaza la clave, se intenta el siguiente.
//  - claude: API de Anthropic con su librería oficial (ANTHROPIC_API_KEY; modelo en CLAUDE_MODEL).
//  - compat: cualquier API compatible con OpenAI (/chat/completions): AI_BASE_URL, AI_MODEL, AI_API_KEY.
// Orden con AI_PROVIDERS (por defecto «claude,compat»). Las claves viven solo en las variables de entorno.

/** Proveedor compatible con OpenAI (el de siempre). */
export function aiConfig() {
  const baseUrl = process.env.AI_BASE_URL?.trim().replace(/\/+$/, ""), model = process.env.AI_MODEL?.trim(), apiKey = process.env.AI_API_KEY?.trim() ?? "";
  if (!baseUrl || !model || !/^https?:\/\//.test(baseUrl)) return null;
  if (!apiKey && !/localhost|127\.0\.0\.1/.test(baseUrl)) return null;
  return { baseUrl, model, apiKey };
}
const claudeConfig = () => (process.env.ANTHROPIC_API_KEY?.trim() ? { model: process.env.CLAUDE_MODEL?.trim() || "claude-haiku-5-5" } : null);

function providers() {
  const order = (process.env.AI_PROVIDERS ?? "claude,compat").split(",").map((s) => s.trim().toLowerCase());
  const list = [];
  for (const p of order) {
    if (p === "claude" && claudeConfig()) list.push({ id: "claude", model: claudeConfig().model, host: "api.anthropic.com", call: callClaude });
    if (p === "compat" && aiConfig()) { const c = aiConfig(); list.push({ id: "compat", model: c.model, host: new URL(c.baseUrl).host, call: callCompat }); }
  }
  return list;
}

/** Tope diario por empresa: el de la empresa (Ajustes) o AI_DAILY_CAP (300 por defecto). */
export async function dailyCap() {
  const own = await getSetting("ai_cap", null);
  return Math.max(0, Number(own ?? process.env.AI_DAILY_CAP ?? 300) || 0);
}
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
  const list = providers(), u = await usage(), cap = await dailyCap();
  return { configured: list.length > 0, model: list[0]?.model ?? null, host: list[0]?.host ?? null, chain: list.map((p) => `${p.id}:${p.model}`), calls: u.calls, tokens: u.tokens, cap, available: list.length > 0 && u.calls < cap };
}

// Forma de la respuesta que pide Flux. Con Claude se exige con salida estructurada (siempre JSON válido).
const nul = (type) => ({ type: [type, "null"] });
export const FLUX_SCHEMA = {
  type: "object", additionalProperties: false,
  required: ["reply", "stage", "interest", "answer", "handoff", "not_interested", "need", "tool"],
  properties: {
    reply: { type: "string" },
    stage: { type: "string", enum: ["saludo", "filtro", "presentacion", "cierre"] },
    interest: { type: "integer" },
    answer: { anyOf: [{ type: "null" }, { type: "object", additionalProperties: false, required: ["q", "a"], properties: { q: { type: "string" }, a: { type: "string" } } }] },
    handoff: { type: "boolean" },
    not_interested: { type: "boolean" },
    need: nul("string"),
    tool: { anyOf: [{ type: "null" }, { type: "object", additionalProperties: false, required: ["name", "args"], properties: {
      name: { type: "string" },
      args: { type: "object", additionalProperties: false, required: ["necesidad", "resumen", "interes", "motivo", "area"],
        properties: { necesidad: nul("string"), resumen: nul("string"), interes: nul("integer"), motivo: nul("string"), area: nul("string") } },
    } }] },
  },
};

let anthropic = null;
async function callClaude(system, user) {
  const { default: Anthropic } = await import("@anthropic-ai/sdk");
  anthropic ??= new Anthropic({ timeout: 30_000, maxRetries: 1 });
  let r;
  try {
    r = await anthropic.messages.create({
      model: claudeConfig().model,
      max_tokens: 2000, // incluye el razonamiento interno del modelo
      cache_control: { type: "ephemeral" }, // el entrenamiento se repite en cada mensaje: se cobra más barato en caché
      system,
      messages: [{ role: "user", content: user }],
      output_config: { effort: "low", format: { type: "json_schema", schema: FLUX_SCHEMA } },
    });
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) throw new Error("Claude rechazó la clave.");
    if (e instanceof Anthropic.RateLimitError) throw new Error("Claude pidió esperar (límite de uso).");
    if (e instanceof Anthropic.APIError && /credit balance/i.test(e.message)) throw new Error("La cuenta de Claude no tiene saldo (Consola → Billing).");
    if (e instanceof Anthropic.APIError) throw new Error(`Claude respondió ${e.status ?? "con un error"}.`);
    throw new Error("No se pudo conectar con Claude.");
  }
  if (r.stop_reason === "refusal") throw new Error("Claude no quiso responder ese mensaje.");
  const text = r.content.filter((b) => b.type === "text").map((b) => b.text).join("");
  const u = r.usage ?? {};
  return { text, tokens: (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.output_tokens ?? 0) };
}

async function callCompat(system, user) {
  const cfg = aiConfig();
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
  return { text: data?.choices?.[0]?.message?.content, tokens: (data?.usage?.prompt_tokens ?? 0) + (data?.usage?.completion_tokens ?? 0) };
}

/** Llama a la IA (cadena de proveedores). Lanza un Error en español si todos fallan; el motor de Flux sigue sin IA. */
export async function complete(system, user) {
  const list = providers();
  if (!list.length) throw new Error("La IA no está configurada.");
  if ((await usage()).calls >= (await dailyCap())) throw new Error("Se alcanzó el tope diario de llamadas a la IA.");
  const errors = [];
  for (const p of list) {
    try {
      const { text, tokens } = await p.call(system, user);
      await addUsage(tokens);
      if (typeof text !== "string" || !text.trim()) throw new Error("respuesta vacía");
      return text;
    } catch (e) { errors.push(`${p.id}: ${e.message}`); }
  }
  throw new Error(`Ningún proveedor de IA respondió (${errors.join(" · ")}).`);
}
