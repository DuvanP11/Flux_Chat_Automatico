// Prueba de punta a punta de FluxLink y las acciones de chats contra el servidor local.
const B = process.env.FLUX_BASE || "http://localhost:3000";
const jar = () => ({ c: "" });
async function call(j, method, path, body) {
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(B + path, { method, headers: { "content-type": "application/json", origin: B, cookie: j.c }, body: body ? JSON.stringify(body) : undefined, redirect: "manual" });
      const sc = r.headers.getSetCookie?.() || [];
      for (const s of sc) { const kv = s.split(";")[0]; const [k] = kv.split("="); j.c = [...j.c.split("; ").filter((x) => x && !x.startsWith(k + "=")), kv].join("; "); }
      const t = await r.text(); let d; try { d = JSON.parse(t); } catch { d = t.slice(0, 120); }
      return { s: r.status, d };
    } catch (e) { await new Promise((r) => setTimeout(r, 1500)); }
  }
  throw new Error("servidor no responde");
}
const ok = (cond, msg) => console.log(cond ? "  OK " : "  FALLA", msg);
const admin = jar(), ana = jar(), beto = jar(), lia = jar();

let r = await call(admin, "POST", "/api/equipos", { action: "create", names: ["Prueba Ventas", "Prueba Cobros"] });
ok(r.s === 200, "admin crea áreas");
r = await call(admin, "GET", "/api/equipos");
const ventas = r.d.teams.find((t) => t.name === "Prueba Ventas"), cobros = r.d.teams.find((t) => t.name === "Prueba Cobros");
ok(ventas && cobros, "áreas listadas; lan=" + JSON.stringify(r.d.lan));
r = await call(admin, "POST", "/api/equipos", { action: "link", team_id: ventas.id, role: "agente", minutes: 5 });
const tok = r.d.token; ok(!!tok, "QR temporal de Ventas");
r = await call(ana, "GET", "/api/unirse?t=" + tok); ok(r.s === 200 && r.d.team === "Prueba Ventas", "abrir QR muestra el área");
r = await call(ana, "POST", "/api/unirse", { t: tok, name: "Ana Agente" }); ok(r.s === 200 && /^FX-/.test(r.d.agent.code), "Ana se une: " + r.d.agent?.code);
const anaCode = r.d.agent.code;
r = await call(beto, "POST", "/api/unirse", { t: tok, name: "Beto Agente" }); ok(r.s === 200, "Beto se une con el mismo QR");
const betoCode = r.d.agent.code;
r = await call(admin, "POST", "/api/equipos", { action: "link", team_id: ventas.id, role: "team_leader", minutes: 5 });
r = await call(lia, "POST", "/api/unirse", { t: r.d.token, name: "Lía Líder" }); ok(r.s === 200, "Lía entra como Team Leader");
r = await call(admin, "GET", "/api/unirse?t=tokenfalso"); ok(r.s === 410, "QR falso rechazado");

// Chats
r = await call(ana, "POST", "/api/chats", { name: "Cliente de Ana" }); const cAna = r.d.chat.id;
r = await call(beto, "POST", "/api/chats", { name: "Cliente de Beto" }); const cBeto = r.d.chat.id;
r = await call(ana, "GET", "/api/chats"); ok(r.d.chats.some((c) => c.id === cAna) && !r.d.chats.some((c) => c.id === cBeto), "Ana ve el suyo y NO el de Beto");
r = await call(ana, "GET", `/api/chats/${cBeto}`); ok(r.s === 404, "Ana no puede abrir el chat de Beto (404)");
r = await call(lia, "GET", "/api/chats"); ok(r.d.chats.some((c) => c.id === cAna) && r.d.chats.some((c) => c.id === cBeto), "Líder ve los dos chats de su área");
r = await call(ana, "GET", "/api/entrenador".replace("entrenador", "training")); ok(r.s === 403, "Agente no entra al Entrenador");
// Compartir
r = await call(beto, "POST", "/api/compartir", { code: anaCode }); ok(r.s === 200, "Beto comparte sus chats con Ana");
r = await call(ana, "GET", "/api/chats"); ok(r.d.chats.some((c) => c.id === cBeto), "Ahora Ana ve el chat de Beto");
r = await call(beto, "POST", "/api/chats/actions", { ids: [cBeto], action: "restrict" }); ok(r.s === 200, "Beto restringe su chat");
r = await call(ana, "GET", "/api/chats"); ok(!r.d.chats.some((c) => c.id === cBeto), "Restringido: Ana ya no lo ve");
r = await call(lia, "GET", `/api/chats/${cBeto}`); ok(r.s === 200, "La líder sí lo ve (auditoría)");
// Transferir
r = await call(ana, "PATCH", `/api/chats/${cAna}`, { transfer: { team_id: cobros.id } }); ok(r.s === 200, "Ana transfiere su chat a Cobros");
r = await call(ana, "GET", `/api/chats/${cAna}`); ok(r.s === 404, "Tras transferir, Ana ya no lo ve");
r = await call(admin, "PATCH", `/api/chats/${cAna}`, { transfer: { code: anaCode } }); ok(r.s === 200, "Admin se lo transfiere a Ana por ID");
// Acciones
const ids = [];
for (let i = 0; i < 4; i++) ids.push((await call(ana, "POST", "/api/chats", { name: "Fijar " + i })).d.chat.id);
r = await call(ana, "POST", "/api/chats/actions", { ids: ids.slice(0, 3), action: "pin" }); ok(r.s === 200, "Fija 3");
r = await call(ana, "POST", "/api/chats/actions", { ids: [ids[3]], action: "pin" }); ok(r.s === 402 && r.d.paywall, "El 4.º pide plan Pro (402)");
r = await call(ana, "POST", "/api/chats/actions", { ids: [ids[3]], action: "archive" });
r = await call(ana, "POST", "/api/chats/actions", { ids: [ids[2]], action: "mute", value: "8h" });
r = await call(ana, "POST", "/api/chats/actions", { ids: [ids[1]], action: "favorite" });
r = await call(ana, "POST", "/api/chats/actions", { ids: [ids[1]], action: "list", value: "VIP" });
r = await call(ana, "POST", "/api/chats/actions", { ids: [ids[0]], action: "block" });
r = await call(ana, "GET", "/api/chats"); const m = Object.fromEntries(r.d.chats.map((c) => [c.id, c]));
ok(m[ids[3]].archived && m[ids[2]].muted && m[ids[1]].favorite && m[ids[1]].list === "VIP" && m[ids[0]].blocked, "archivar, silenciar, favorito, lista y bloquear");
r = await call(ana, "POST", `/api/chats/${ids[0]}/messages`, { as: "client", text: "hola" }); ok(r.s === 400, "Chat bloqueado no recibe mensajes");
r = await call(ana, "POST", `/api/chats/${ids[1]}/messages`, { as: "client", text: "hola" });
r = await call(ana, "POST", "/api/chats/actions", { ids: [ids[1]], action: "clear" });
r = await call(ana, "GET", `/api/chats/${ids[1]}`); ok(r.d.messages.length === 0, "Vaciar chat");
r = await call(beto, "POST", "/api/chats/actions", { ids: [cAna], action: "pin" }); ok(r.s === 404, "Beto no puede tocar chats ajenos");
// Desconectar
r = await call(admin, "GET", "/api/equipos"); const beto2 = r.d.teams.find((t) => t.id === ventas.id).members.find((x) => x.code === betoCode);
r = await call(lia, "POST", "/api/equipos", { action: "remove", id: beto2.id }); ok(r.s === 200, "La líder desconecta a Beto");
r = await call(beto, "GET", "/api/chats"); ok(r.s === 403 && r.d.revoked, "Beto queda sin acceso");

// Limpieza de los datos de prueba
const all = (await call(admin, "GET", "/api/chats")).d.chats.filter((c) => c.kind === "test" && (/^Fijar |Cliente de (Ana|Beto)/.test(c.name))).map((c) => c.id);
await call(admin, "POST", "/api/chats/actions", { ids: all, action: "delete" });
r = await call(admin, "GET", "/api/equipos");
for (const t of r.d.teams.filter((t) => t.name.startsWith("Prueba "))) {
  for (const x of t.members) await call(admin, "POST", "/api/equipos", { action: "remove", id: x.id });
  await call(admin, "POST", "/api/equipos", { action: "delete", id: t.id });
}
console.log("limpieza hecha");
