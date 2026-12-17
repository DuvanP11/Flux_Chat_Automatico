// Conexión del Cerebro con la IA usando un proveedor falso en 127.0.0.1 (no gasta tokens).
// Verifica la tubería: cuándo llama a la IA, que no le envía teléfonos ni correos, herramientas pedidas por la IA,
// interruptor de apagado, tope diario y respaldo sin IA cuando el proveedor falla. Las pruebas con Claude real van aparte.
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";

let reply = null, fail = false; const seen = [];
const srv = createServer((req, res) => {
  let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => {
    seen.push(JSON.parse(b));
    if (fail) { res.writeHead(500); return res.end("{}"); }
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(reply) } }], usage: { prompt_tokens: 100, completion_tokens: 20 } }));
  });
}).listen(0, "127.0.0.1");
await new Promise((r) => srv.once("listening", r));
for (const k of ["ANTHROPIC_API_KEY", "EMBED_BASE_URL", "TURSO_DATABASE_URL", "WHATSAPP_TOKEN"]) delete process.env[k];
Object.assign(process.env, { AI_PROVIDERS: "compat", AI_BASE_URL: `http://127.0.0.1:${srv.address().port}/v1`, AI_MODEL: "falso", AI_DAILY_CAP: "5" });
const root = path.resolve(import.meta.dirname, "..");
process.chdir(mkdtempSync(path.join(tmpdir(), "flux-ia-")));
const imp = (p) => import(pathToFileURL(path.join(root, p)).href);
const flux = await imp("lib/flux.js"), db = await imp("lib/db.js"), { runAs } = await imp("lib/tenant.js");
const T = { nombre: "Calzado Pepito", empresa: "Calzado de cuero.", productos: "Botas", preguntas: ["¿En qué ciudad está su negocio?"], faqs: [{ q: "precio botas", a: "Desde $180.000." }] };
const base = { stage: "filtro", interest: 40, answer: null, handoff: false, not_interested: false, need: null, tool: null };
const say = (c, t) => runAs(1, async () => { await flux.addMessage(c.id, "client", t); return flux.respond(c.id); });

test("pregunta aprobada: responde sin llamar a la IA", async () => {
  const c = await runAs(1, async () => { await flux.saveTraining(T); return flux.createConv({ kind: "test", name: "A" }); });
  await say(c, "hola"); seen.length = 0;
  const m = await say(c, "cuanto cuestan las botas?");
  assert.equal(m.source, "faq"); assert.equal(seen.length, 0);
});

test("pregunta difícil: llama a la IA, sin datos personales, y ejecuta la herramienta pedida", async () => {
  const c = await runAs(1, () => flux.createConv({ kind: "test", name: "B" }));
  await say(c, "hola"); seen.length = 0;
  reply = { ...base, reply: "Con gusto: un asesor le confirma las tallas disponibles. ¿En qué ciudad está su negocio?", need: "botas para su tienda", tool: { name: "registrar_necesidad", args: { necesidad: "botas para su tienda", resumen: null, interes: null, motivo: null, area: null } } };
  const m = await say(c, "¿qué tallas manejan? mi cel es 3001234567");
  assert.equal(m.source, "ia"); assert.equal(seen.length, 1);
  assert.doesNotMatch(JSON.stringify(seen[0]), /3001234567/);
  const conv = await runAs(1, () => flux.getConv(c.id));
  assert.equal(JSON.parse(conv.memory).need, "botas para su tienda");
  assert.equal((await runAs(1, () => db.one("SELECT status FROM tool_runs WHERE conv_id = ? AND tool = 'registrar_necesidad'", c.id))).status, "ok");
});

test("proveedor caído: sigue con su razonamiento propio", async () => {
  const c = await runAs(1, () => flux.createConv({ kind: "test", name: "C" }));
  await say(c, "hola"); fail = true;
  const m = await say(c, "¿tienen sede en Japón?");
  fail = false;
  assert.notEqual(m.source, "ia"); assert.match(m.text, /asesor/);
});

test("interruptor y tope diario: no llama a la IA", async () => {
  await runAs(1, () => db.setSetting("autonomy", { ai_off: true }));
  const c = await runAs(1, () => flux.createConv({ kind: "test", name: "D" }));
  await say(c, "hola"); seen.length = 0;
  await say(c, "¿hacen zapatos ortopédicos?");
  assert.equal(seen.length, 0);
  await runAs(1, () => db.setSetting("autonomy", { ai_off: false }));
  await runAs(1, () => db.setSetting("ai_usage", { day: new Date(Date.now() - 5 * 3600_000).toISOString().slice(0, 10), calls: 5, tokens: 0 }));
  await say(c, "¿y sandalias para niños?");
  assert.equal(seen.length, 0);
  srv.close();
});
