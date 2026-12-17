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
Object.assign(process.env, { AI_PROVIDERS: "compat", AI_BASE_URL: `http://127.0.0.1:${srv.address().port}/v1`, AI_MODEL: "falso", AI_DAILY_CAP: "50" });
const root = path.resolve(import.meta.dirname, "..");
process.chdir(mkdtempSync(path.join(tmpdir(), "flux-ia-")));
const imp = (p) => import(pathToFileURL(path.join(root, p)).href);
const flux = await imp("lib/flux.js"), db = await imp("lib/db.js"), { runAs } = await imp("lib/tenant.js");
const T = { nombre: "Calzado Pepito", empresa: "Calzado de cuero.", productos: "Botas", preguntas: ["¿En qué ciudad está su negocio?"], faqs: [{ q: "precio botas", a: "Desde $180.000." }] };
const base = { interest: 40, answers: [], close_answers: [], need: null, closing: "no", handoff: "no", handoff_reason: null, area: null, not_interested: false };
const say = (c, t) => runAs(1, async () => { await flux.addMessage(c.id, "client", t); return flux.respond(c.id); });

test("pregunta aprobada: responde sin llamar a la IA", async () => {
  const c = await runAs(1, async () => { await flux.saveTraining(T); return flux.createConv({ kind: "test", name: "A" }); });
  await say(c, "hola"); seen.length = 0;
  const m = await say(c, "cuanto cuestan las botas?");
  assert.equal(m.source, "faq"); assert.equal(seen.length, 0);
});

test("pregunta difícil: llama a la IA, sin datos personales, y registra la necesidad", async () => {
  const c = await runAs(1, () => flux.createConv({ kind: "test", name: "B" }));
  await say(c, "hola"); seen.length = 0;
  reply = { ...base, reply: "Las tallas las revisamos según su pedido. ¿En qué ciudad está su negocio?", need: "botas para su tienda" };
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
  assert.notEqual(m.source, "ia"); assert.match(m.text, /ciudad/);
});

test("la IA sondea y cierra: el código valida el cierre, los datos y el área", async () => {
  await runAs(1, () => db.run("INSERT INTO teams (name, company_id) VALUES ('Ventas', 1), ('Soporte', 1)"));
  const c = await runAs(1, () => flux.createConv({ kind: "test", name: "E" }));
  const conv = () => runAs(1, () => flux.getConv(c.id));
  await say(c, "hola");
  reply = { ...base, reply: "Cali es buena plaza. ¿Qué tipo de calzado vende más en su tienda?", answers: [{ n: 1, a: "Cali" }, { n: 9, a: "inventada" }] };
  await say(c, "estamos en Cali, tengo una tienda");
  assert.deepEqual(JSON.parse((await conv()).answers), [{ q: "¿En qué ciudad está su negocio?", a: "Cali" }]);
  // La IA dice que hubo cierre sin haber propuesto nada: no se registra ninguna venta.
  reply = { ...base, reply: "Entonces avancemos con su solicitud, ¿le parece?", closing: "aceptada", close_answers: [{ n: 1, a: "Ana" }, { n: 2, a: "jueves" }] };
  await say(c, "vendo sobre todo botas, me llamo Ana y puedo el jueves");
  assert.notEqual((await conv()).status, "ganado");
  reply = { ...base, reply: "Perfecto.", closing: "aceptada" };
  const m = await say(c, "sí, de una");
  assert.equal((await conv()).status, "ganado"); assert.match(m.text, /Listo, Ana/); assert.match(m.text, /jueves/);
  assert.equal((await runAs(1, async () => db.one("SELECT name FROM teams WHERE id = ?", (await conv()).team_id))).name, "Ventas");
});

test("dar el nombre y la hora después de la propuesta es aceptar, aunque la IA no lo marque", async () => {
  const c = await runAs(1, () => flux.createConv({ kind: "test", name: "G" }));
  await say(c, "hola");
  reply = { ...base, reply: "Con gusto. ¿Le parece si registramos su solicitud?", closing: "propuesta" };
  await say(c, "unas botas en Cali");
  reply = { ...base, reply: "Gracias. ¿Cuántos pares vende?", close_answers: [{ n: 1, a: "Ana Ruiz" }] };
  await say(c, "Ana Ruiz");
  reply = { ...base, reply: "Tomo nota. ¿Cuántos pares vende?", close_answers: [{ n: 2, a: "el lunes" }] };
  const m = await say(c, "el lunes");
  assert.match(m.text, /Listo, Ana/); assert.equal((await runAs(1, () => flux.getConv(c.id))).status, "ganado");
});

test("la IA no puede anunciar un asesor sin transferir; si transfiere, llega al área", async () => {
  const c = await runAs(1, () => flux.createConv({ kind: "test", name: "F" }));
  await say(c, "hola"); seen.length = 0;
  reply = { ...base, reply: "Gracias. Un asesor lo atenderá en breve por este mismo chat." };
  let m = await say(c, "vendemos en dos locales del centro");
  assert.equal(seen.length, 2, "se le pide corregir una vez"); assert.notEqual(m.source, "ia"); assert.doesNotMatch(m.text, /atenderá/);
  reply = { ...base, reply: "Qué pena. ¿Qué mensaje le aparece?", handoff: "otra_area", area: "Soporte" };
  await say(c, "la plataforma que compré se quedó pegada");
  assert.equal((await runAs(1, () => flux.getConv(c.id))).mode, "flux", "si todavía pregunta algo, espera la respuesta");
  reply = { ...base, reply: "Lamento el inconveniente con su plataforma.", handoff: "otra_area", handoff_reason: "No puede entrar", area: "Soporte" };
  m = await say(c, "dice que no puede entrar");
  const conv = await runAs(1, () => flux.getConv(c.id));
  assert.equal(conv.mode, "human"); assert.equal((await runAs(1, () => db.one("SELECT name FROM teams WHERE id = ?", conv.team_id))).name, "Soporte");
  assert.match(m.text, /área de Soporte/); assert.match(JSON.parse(conv.handoff).motivo, /No puede entrar/);
});

test("poca IA: las respuestas claras van con plantillas, y hay un máximo por chat", async () => {
  const P = ["¿Qué proceso le gustaría mejorar?", "¿Cómo lo hacen hoy?", "¿Qué herramientas usan?", "¿Quién toma la decisión?"];
  const c = await runAs(1, async () => { await flux.saveTraining({ ...T, preguntas: P }); return flux.createConv({ kind: "test", name: "H" }); });
  seen.length = 0;
  for (const x of ["hola", "se nos pierden pedidos de los clientes", "los anotamos a mano en papel", "solo usamos whatsapp normal"]) await say(c, x);
  assert.equal(seen.length, 0, "el sondeo claro no gasta IA");
  reply = { ...base, reply: "Lo que necesita es ordenar sus pedidos. ¿Le parece si registramos su solicitud?", closing: "propuesta", answers: [{ n: 4, a: "yo solo" }] };
  const m = await say(c, "la decisión la tomo yo solo");
  assert.equal(seen.length, 1, "la propuesta sí usa IA"); assert.equal(m.source, "ia");
  await say(c, "sí"); await say(c, "Ana Ruiz"); await say(c, "el lunes");
  assert.equal(seen.length, 1, "los datos de cierre no gastan IA");
  assert.equal((await runAs(1, () => flux.getConv(c.id))).status, "ganado");
  // Las plantillas usadas en un chat que cerró suman una venta.
  const tpl = await runAs(1, () => db.all("SELECT key, uses, wins FROM templates WHERE company_id = 1 AND wins > 0"));
  assert.ok(tpl.length >= 2); assert.ok(tpl.some((t) => t.key === "perdida"));

  await runAs(1, () => db.setSetting("autonomy", { ai_per_conv: 1 }));
  const c2 = await runAs(1, () => flux.createConv({ kind: "test", name: "I" })); await say(c2, "hola"); seen.length = 0;
  reply = { ...base, reply: "Eso lo revisamos con su caso. ¿Qué proceso le gustaría mejorar?" };
  await say(c2, "¿trabajan con moldes italianos?"); await say(c2, "¿y tienen sede en Lima?");
  assert.equal(seen.length, 1, "respeta el máximo por chat");
  await runAs(1, async () => { await db.setSetting("autonomy", {}); await flux.saveTraining(T); });
});

test("aprende de la IA: guarda la frase reutilizable y luego maneja la objeción sin IA", async () => {
  const obj = async (template) => { const c = await runAs(1, () => flux.createConv({ kind: "test", name: "Marta" })); await say(c, "hola"); seen.length = 0; reply = { ...base, reply: "Entiendo lo del costo. ¿Qué presupuesto había pensado?", template }; const m = await say(c, "me parece muy caro"); return { m, calls: seen.length }; };
  assert.equal((await obj("Es una inversión que conviene pensar bien. ¿Qué resultado esperaría para que valiera la pena?")).calls, 1);
  assert.equal((await obj("Marta, lo entiendo, cuesta 200. ¿Le sirve?")).calls, 1, "una con nombre y cifras no se guarda");
  assert.equal((await obj("Tiene razón en mirarlo con cuidado. ¿Con qué lo está comparando hoy?")).calls, 1);
  const r = await obj(null);
  assert.equal(r.calls, 0, "ya aprendió: no necesita la IA"); assert.notEqual(r.m.source, "ia"); assert.match(r.m.text, /\?$/);
  const list = await runAs(1, () => db.all("SELECT text FROM templates WHERE source = 'ia' AND key = 'obj:precio'"));
  assert.equal(list.length, 2); assert.ok(!list.some((t) => /Marta|200/.test(t.text)));
});

test("interruptor y tope diario: no llama a la IA", async () => {
  await runAs(1, () => db.setSetting("autonomy", { ai_off: true }));
  const c = await runAs(1, () => flux.createConv({ kind: "test", name: "D" }));
  await say(c, "hola"); seen.length = 0;
  await say(c, "¿hacen zapatos ortopédicos?");
  assert.equal(seen.length, 0);
  await runAs(1, () => db.setSetting("autonomy", { ai_off: false }));
  await runAs(1, () => db.setSetting("ai_usage", { day: new Date(Date.now() - 5 * 3600_000).toISOString().slice(0, 10), calls: 50, tokens: 0 }));
  await say(c, "¿y sandalias para niños?");
  assert.equal(seen.length, 0);
  srv.close();
});
