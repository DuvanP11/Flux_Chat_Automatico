// Indicadores de chat center, calculados con la hora de cada mensaje. Sin dependencias: se usa en el servidor
// (tablero de KPI) y en el navegador (ficha del chat).
//
//  Turno: empieza con el primer mensaje del cliente que llega después de una respuesta (o al abrir el chat) y termina
//  con la primera respuesta (de Flux o de un asesor). Si el cliente manda varios mensajes seguidos, cuenta desde el primero.
//
//  TPR  Tiempo de primera respuesta: del primer mensaje del cliente a la primera respuesta.
//  TMR  Tiempo medio de respuesta: promedio de todos los turnos respondidos.
//  TMO  Tiempo medio de operación (atención): del primer al último mensaje de la conversación.
//  ANS  Acuerdo de nivel de servicio: % de turnos respondidos dentro de la meta (p. ej. 60 s).
//  Sin responder: turnos que siguen esperando más allá de la meta.

export const ANS_OPTIONS = [30, 60, 120, 300, 900];
export const DEFAULT_ANS = 60;

export const parseTs = (s) => {
  if (!s) return NaN;
  const t = String(s);
  return Date.parse(t.includes("T") ? t : t.replace(" ", "T") + (/[zZ]|[+-]\d\d:?\d\d$/.test(t) ? "" : "Z"));
};

/** Turnos de una conversación (mensajes en orden). now: para medir los que siguen esperando. */
export function turnsOf(msgs, now = Date.now()) {
  const out = [];
  let open = null;
  for (const m of msgs) {
    const at = parseTs(m.created_at);
    if (!Number.isFinite(at)) continue;
    if (m.role === "client") { if (!open) open = { at, msgId: m.id }; continue; }
    if (open && (m.role === "flux" || m.role === "human")) {
      out.push({ at: open.at, replyAt: at, secs: Math.max(0, (at - open.at) / 1000), by: m.role, msgId: open.msgId });
      open = null;
    }
  }
  if (open) out.push({ at: open.at, replyAt: null, secs: Math.max(0, (now - open.at) / 1000), by: null, waiting: true, msgId: open.msgId });
  return out;
}

const avg = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
const pct = (n, d) => (d ? Math.round((n / d) * 1000) / 10 : null);
function median(a) {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y), h = s.length >> 1;
  return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2;
}

/** KPI de un solo chat (ficha lateral). */
export function chatKpis(msgs, ansSecs = DEFAULT_ANS, now = Date.now()) {
  const turns = turnsOf(msgs, now);
  const answered = turns.filter((t) => !t.waiting);
  const times = msgs.map((m) => parseTs(m.created_at)).filter(Number.isFinite);
  const firstClient = msgs.find((m) => m.role === "client");
  const within = answered.filter((t) => t.secs <= ansSecs).length;
  const waiting = turns.find((t) => t.waiting) || null;
  return {
    turns,
    tpr: answered.length && firstClient ? answered[0].secs : null,
    tmr: avg(answered.map((t) => t.secs)),
    max: answered.length ? Math.max(...answered.map((t) => t.secs)) : null,
    tmo: times.length > 1 ? (Math.max(...times) - Math.min(...times)) / 1000 : null,
    ans: pct(within, answered.length),
    within, answered: answered.length,
    waiting: waiting ? waiting.secs : null,
    breached: !!waiting && waiting.secs > ansSecs,
    msgsIn: msgs.filter((m) => m.role === "client").length,
    msgsOut: msgs.filter((m) => m.role === "flux" || m.role === "human").length,
    byFlux: answered.filter((t) => t.by === "flux").length,
    byHuman: answered.filter((t) => t.by === "human").length,
  };
}

/**
 * Tablero general. convs: [{ id, name, kind, mode, status }], msgs: todos sus mensajes (con conv_id), ordenados.
 * from/to: milisegundos del periodo. tzMin: desfase del navegador (getTimezoneOffset) para agrupar por día y hora local.
 */
export function boardKpis({ convs, msgs, ansSecs = DEFAULT_ANS, from, to, tzMin = 0, now = Date.now() }) {
  const byConv = new Map(convs.map((c) => [c.id, { c, msgs: [] }]));
  for (const m of msgs) byConv.get(m.conv_id)?.msgs.push(m);
  const local = (ms) => new Date(ms - tzMin * 60_000); // se leen sus campos UTC como hora local
  const dayKey = (ms) => local(ms).toISOString().slice(0, 10);

  // Días del periodo (para que los días sin chats aparezcan en cero).
  const days = new Map();
  for (let d = local(from); d <= local(Math.min(to, now)); d = new Date(d.getTime() + 86_400_000)) {
    const k = d.toISOString().slice(0, 10);
    days.set(k, { day: k, chats: 0, msgsIn: 0, turns: 0, within: 0, sum: 0, fluxTurns: 0, humanTurns: 0 });
  }
  const hours = Array.from({ length: 24 }, (_, h) => ({ hour: h, msgsIn: 0 }));
  const all = [], tprs = [], tmos = [], perChat = [];
  let waitingNow = 0, breachedNow = 0, msgsIn = 0, msgsOut = 0, handoffs = 0, won = 0, activeChats = 0;
  const by = { flux: [], human: [] };

  for (const { c, msgs: ms } of byConv.values()) {
    const inRange = ms.filter((m) => { const t = parseTs(m.created_at); return t >= from && t <= to; });
    if (!inRange.length) continue;
    activeChats++;
    if (c.status === "interesado") handoffs++;
    if (c.status === "ganado") won++;
    const first = parseTs(inRange[0].created_at);
    if (days.has(dayKey(first))) days.get(dayKey(first)).chats++;
    for (const m of inRange) {
      const t = parseTs(m.created_at);
      if (m.role === "client") {
        msgsIn++; hours[local(t).getUTCHours()].msgsIn++;
        const d = days.get(dayKey(t)); if (d) d.msgsIn++;
      } else if (m.role === "flux" || m.role === "human") msgsOut++;
    }
    const k = chatKpis(inRange, ansSecs, now);
    // TPR del chat: solo si la conversación empezó dentro del periodo (si no, su primer mensaje quedó por fuera).
    const startedHere = parseTs(ms[0].created_at) >= from;
    if (startedHere && k.tpr != null) tprs.push(k.tpr);
    if (k.tmo != null) tmos.push(k.tmo);
    for (const t of k.turns) {
      if (t.waiting) { waitingNow++; if (t.secs > ansSecs) breachedNow++; continue; }
      all.push(t); by[t.by]?.push(t.secs);
      const d = days.get(dayKey(t.at));
      if (d) { d.turns++; d.sum += t.secs; if (t.secs <= ansSecs) d.within++; if (t.by === "flux") d.fluxTurns++; else d.humanTurns++; }
    }
    perChat.push({ id: c.id, name: c.name, kind: c.kind, mode: c.mode, tpr: k.tpr, tmr: k.tmr, tmo: k.tmo, ans: k.ans, turns: k.answered, waiting: k.waiting, breached: k.breached, last: parseTs(ms[ms.length - 1].created_at) });
  }

  const secsAll = all.map((t) => t.secs), within = all.filter((t) => t.secs <= ansSecs).length;
  // Distribución de los tiempos de respuesta por tramos.
  const edges = [[0, 10, "< 10 s"], [10, 30, "10–30 s"], [30, 60, "30–60 s"], [60, 300, "1–5 min"], [300, 900, "5–15 min"], [900, 3600, "15–60 min"], [3600, Infinity, "> 1 h"]];
  const buckets = edges.map(([a, b, label]) => ({ label, from: a, to: b, flux: all.filter((t) => t.by === "flux" && t.secs >= a && t.secs < b).length, human: all.filter((t) => t.by === "human" && t.secs >= a && t.secs < b).length }));

  return {
    ansSecs,
    totals: {
      chats: activeChats, msgsIn, msgsOut, turns: all.length,
      tpr: avg(tprs), tmr: avg(secsAll), median: median(secsAll), tmo: avg(tmos),
      ans: pct(within, all.length), within,
      waitingNow, breachedNow,
      abandon: pct(breachedNow, all.length + breachedNow),
      handoffs, handoffRate: pct(handoffs, activeChats), won, wonRate: pct(won, activeChats),
      fluxShare: pct(by.flux.length, all.length),
      flux: { turns: by.flux.length, tmr: avg(by.flux), ans: pct(by.flux.filter((s) => s <= ansSecs).length, by.flux.length) },
      human: { turns: by.human.length, tmr: avg(by.human), ans: pct(by.human.filter((s) => s <= ansSecs).length, by.human.length) },
    },
    days: [...days.values()].map((d) => ({ ...d, tmr: d.turns ? d.sum / d.turns : null, ans: pct(d.within, d.turns) })),
    hours, buckets,
    chats: perChat.sort((a, b) => b.last - a.last).slice(0, 100),
  };
}

/** 75 → «1 min 15 s»; 7300 → «2 h 2 min». */
export function fmtDur(s) {
  if (s == null || !Number.isFinite(s)) return "—";
  s = Math.round(s);
  if (s < 60) return `${s} s`;
  if (s < 3600) { const m = Math.floor(s / 60), r = s % 60; return r ? `${m} min ${r} s` : `${m} min`; }
  if (s < 86400) { const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); return m ? `${h} h ${m} min` : `${h} h`; }
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600);
  return h ? `${d} d ${h} h` : `${d} d`;
}
export const ansLabel = (s) => (s < 60 ? `${s} s` : `${s / 60} min`);
