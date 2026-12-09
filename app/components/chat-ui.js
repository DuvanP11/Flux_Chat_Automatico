"use client";

const HUES = ["#22d3ee", "#a855f7", "#2dd4bf", "#f59e0b", "#67b7ff", "#f472b6"];
export const initials = (n) => String(n || "?").trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
export function Avatar({ id, name, size = 48 }) {
  const h = HUES[Number(id) % HUES.length];
  return <div className="avatar" aria-hidden="true" style={{ width: size, height: size, fontSize: Math.round(size / 2.8), background: h + "26", borderColor: h }}>{initials(name)}</div>;
}
export const toDate = (s) => (s ? new Date(String(s).replace(" ", "T") + (String(s).endsWith("Z") ? "" : "Z")) : null);
export function shortTime(s) {
  const d = toDate(s); if (!d) return "";
  const now = new Date();
  return d.toDateString() === now.toDateString() ? d.toLocaleTimeString("es-CO", { hour: "2-digit", minute: "2-digit" }) : d.toLocaleDateString("es-CO", { day: "2-digit", month: "short" });
}
export const STAGE = { saludo: "Saludo", filtro: "Preguntas filtro", presentacion: "Presentación", cierre: "Cierre" };
export function tagOf(c) {
  if (c.status === "no_interesado") return ["No interesado", "no"];
  if (c.status === "interesado") return ["Pasó a un asesor", "human"];
  if (c.mode === "human") return ["Atiende una persona", "human"];
  if (c.status === "nuevo") return ["Nuevo", "flux"];
  return ["Flux atendiendo", "flux"];
}
const SOURCE = { ia: "IA", faq: "pregunta frecuente", guion: "guion", sistema: "automático" };

export function Bubble({ m, children }) {
  const out = m.role !== "client";
  return (
    <div className={`bubble-wrap ${out ? "out" : "in"}`}>
      <div className={`bubble ${m.role}`}>
        {m.role === "flux" && <div className="who flux">Flux{m.source ? ` · ${SOURCE[m.source] ?? m.source}` : ""}</div>}
        {m.role === "human" && <div className="who human">Asesor</div>}
        {m.text}
        <div className="time">{shortTime(m.created_at)}</div>
      </div>
      {children}
    </div>
  );
}

export async function api(url, opts = {}) {
  const res = await fetch(url, { ...opts, headers: { "content-type": "application/json", ...(opts.headers ?? {}) }, body: opts.body ? JSON.stringify(opts.body) : undefined, cache: "no-store" });
  if (res.status === 401) { location.assign(`/login?next=${encodeURIComponent(location.pathname)}`); throw new Error("Sesión vencida."); }
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error || `Error ${res.status}`);
  return j;
}
