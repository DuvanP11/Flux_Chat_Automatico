// A qué área de FluxLink va cada chat. Se decide con el nombre del área, su descripción («qué atiende», en FluxLink) y
// el vocabulario típico de cada tipo de área. Si la IA propone un área, se usa solo si existe.
import { all } from "../db.js";
import { norm } from "../text.js";
import { companyId } from "../tenant.js";
import { runTool } from "./tools.js";

// [cómo suele llamarse el área, palabras con las que un cliente habla de eso]
const KINDS = [
  ["ventas", /\b(venta|ventas|comercial|comerciales)\b/, /\b(comprar|compra|contratar|cotizacion|cotizar|precio|precios|valor|cuesta|costo|plan|planes|adquirir|demostracion|demo|diagnostico|propuesta|interesa|automatizar|venta|ventas|comercial)\b/g],
  ["cobros", /\b(cobro|cobros|cobranza|cartera|facturacion|pagos|tesoreria|contabilidad)\b/, /\b(factura|facturas|facturacion|pago|pagos|pague|pagar|cobro|cobros|cobraron|cobranza|cartera|saldo|deuda|mora|recibo|comprobante|reembolso)\b/g],
  ["soporte", /\b(soporte|tecnologia|tecnico|tecnica|sistemas|ti|mesa de ayuda)\b/, /\b(error|errores|falla|fallas|fallando|danado|danada|soporte|tecnico|tecnica|contrasena|clave|acceso|ingresar|funciona|servia|sirve|caido|caida|bloqueado|bloqueada|configurar|instalacion)\b/g],
  ["retencion", /\b(retencion|fidelizacion|cancelaciones)\b/, /\b(cancelar|cancelacion|retirarme|retirar|desvincular|terminar el contrato|renovar|renovacion)\b/g],
  ["operaciones", /\b(operacion|operaciones|logistica|despachos|envios|produccion)\b/, /\b(envio|envios|despacho|entrega|entregaron|guia|transportadora|pedido|pedidos|llego|llegado|retraso|demorado)\b/g],
  ["atencion", /\b(atencion|servicio al cliente|cliente|clientes|calidad|pqr|pqrs)\b/, /\b(queja|quejas|reclamo|reclamos|peticion|garantia|devolucion|devolver|cambio|inconformidad|molesto|molesta|pesimo|ayuda)\b/g],
];
const kindOf = (team) => KINDS.find(([, name]) => name.test(norm(team.name)))?.[0] ?? null;
const words = (s) => new Set(norm(s).split(" ").filter((w) => w.length >= 4).map((w) => w.replace(/(es|s)$/, "")));

export const listAreas = () => all("SELECT id, name, about FROM teams WHERE company_id = ? ORDER BY id", companyId());

/** El área que el cliente (o la IA) nombró, o null. */
export function areaByName(text, teams) {
  const t = ` ${norm(text)} `;
  const short = t.trim().split(" ").length <= 6;
  return teams.find((x) => norm(x.name) && (short ? t.includes(` ${norm(x.name)} `) : new RegExp(`\\b(con|a|al|area de|departamento de|equipo de)\\s+(el |la )?(area de |departamento de |equipo de )?${norm(x.name)}\\b`).test(t)))
    ?? teams.find((x) => { const k = KINDS.find(([id]) => id === kindOf(x)); return k && new RegExp(`\\b(con|a|al|area de|departamento de|alguien de)\\s+(el |la |los |las )?(area de |departamento de |equipo de )?${k[1].source}`).test(t.trim()); })
    ?? null;
}

/** Tipo de gestión del que habla un texto («ventas», «cobros»…) o null. */
export function topicOf(text) {
  const t = norm(text);
  const best = KINDS.map(([id, , re]) => [id, (t.match(re) ?? []).length]).sort((a, b) => b[1] - a[1])[0];
  return best[1] ? best[0] : null;
}

/**
 * Elige el área. last = lo último que dijo el cliente (pesa más), context = lo anterior, prefer = tipo si nada lo aclara
 * («ventas» cuando es una oportunidad). Devuelve { team, why } o null si la empresa no tiene áreas o ninguna corresponde.
 */
export function chooseArea({ teams, last = "", context = "", named = null, prefer = null, current = null }) {
  if (!teams.length) return null;
  const exact = named && teams.find((x) => norm(x.name) === norm(named));
  if (exact) return { team: exact, why: "la IA la eligió por el tema del chat" };
  const asked = areaByName(last, teams);
  if (asked) return { team: asked, why: "el cliente la nombró" };
  const topic = topicOf(last), wl = words(last), wc = words(context);
  const scored = teams.map((team) => {
    let s = 0;
    for (const w of words(team.about)) s += (wl.has(w) ? 2 : 0) + (wc.has(w) ? 0.5 : 0);
    if (topic && kindOf(team) === topic) s += 3;
    return { team, s };
  }).sort((a, b) => b.s - a.s);
  if (scored[0].s >= 2) return { team: scored[0].team, why: "por el tema de lo que escribió" };
  for (const k of [prefer, "atencion"]) {
    const team = k && teams.find((x) => kindOf(x) === k);
    if (team) return { team, why: k === prefer ? "es una oportunidad comercial" : "área general de atención" };
  }
  const here = teams.find((x) => x.id === current) ?? (teams.length === 1 ? teams[0] : null);
  return here ? { team: here, why: "es el área del chat" } : null;
}

/** Deja el chat en el área que corresponde (herramienta transferir_area, con su nivel de autonomía). Devuelve { name, why } o null. */
export async function routeArea(conv, pick, ctx) {
  const teams = await listAreas(), r = chooseArea({ teams, current: conv.team_id, ...pick });
  if (!r) return null;
  if (r.team.id !== conv.team_id) {
    const done = await runTool("transferir_area", { area: r.team.name }, ctx);
    if (done.status !== "ok") return null; // queda sugerida o por aprobar: no se le anuncia al cliente
  }
  return { name: r.team.name, why: r.why };
}
