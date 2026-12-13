"use client";
import { useEffect, useRef, useState } from "react";

// Gráficas en SVG, sin librerías. Colores por serie: --s-flux (Flux) y --s-human (asesor), validados para
// daltonismo en cada paleta. Cada barra muestra su detalle al pasar el mouse o al enfocarla con el teclado.

function useWidth(min = 200) {
  const ref = useRef(null), [w, setW] = useState(0);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(min, Math.floor(e.contentRect.width))));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, [min]);
  return [ref, w];
}

/** Valor «bonito» para el tope del eje (1, 2, 5 × 10ⁿ). */
function niceMax(v) {
  if (!(v > 0)) return 1;
  const p = 10 ** Math.floor(Math.log10(v)), f = v / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p;
}

// Escala de tiempo: topes redondos (30 s, 1 min, 5 min, 1 h…) y etiquetas cortas para el eje.
const TIME_STEPS = [10, 20, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 14400, 28800, 86400, 172800, 604800];
const niceTime = (v) => TIME_STEPS.find((s) => s >= v) ?? niceMax(v);
export const shortDur = (s) => (s < 60 ? `${Math.round(s)} s` : s < 3600 ? `${+(s / 60).toFixed(1)} min` : s < 86400 ? `${+(s / 3600).toFixed(1)} h` : `${+(s / 86400).toFixed(1)} d`).replace(".", ",");

/**
 * Barras (apiladas si hay varias series).
 *  data:   [{ label, tip?, values: { [serie]: número } }]
 *  series: [{ key, name, color }]
 *  line:   { value, label } línea de referencia (p. ej. la meta del ANS)
 *  fmt:    formato de los valores (eje y detalle)
 */
export function Bars({ data, series, height = 180, fmt = (v) => String(Math.round(v)), line, labelEvery, ariaLabel, max: fixedMax, onPick, time }) {
  const [ref, w] = useWidth();
  const [hover, setHover] = useState(null);
  const pad = { l: 46, r: 8, t: 12, b: 24 };
  const totals = data.map((d) => series.reduce((s, x) => s + (d.values[x.key] || 0), 0));
  const top = Math.max(line?.value ?? 0, ...totals, 0);
  const max = fixedMax ?? (time ? niceTime(top) : niceMax(top));
  const axisFmt = time ? shortDur : fmt;
  const iw = Math.max(10, w - pad.l - pad.r), ih = height - pad.t - pad.b;
  const slot = data.length ? iw / data.length : iw, bw = Math.max(2, Math.min(36, slot * 0.68));
  const y = (v) => pad.t + ih - (Math.min(v, max) / max) * ih;
  const every = labelEvery ?? Math.max(1, Math.ceil(data.length / Math.max(1, Math.floor(iw / 54))));
  const h = hover != null ? data[hover] : null;

  return (
    <div className="chart" ref={ref}>
      {w > 0 && (
        <svg width={w} height={height} role="img" aria-label={ariaLabel} onMouseLeave={() => setHover(null)}>
          {[0, 0.5, 1].map((f) => (
            <g key={f}>
              <line x1={pad.l} x2={w - pad.r} y1={y(max * f)} y2={y(max * f)} className="grid" />
              <text x={pad.l - 8} y={y(max * f)} dy="0.32em" textAnchor="end" className="axis">{axisFmt(max * f)}</text>
            </g>
          ))}
          {data.map((d, i) => {
            const x = pad.l + i * slot + (slot - bw) / 2;
            let acc = 0;
            const segs = series.map((s) => { const v = d.values[s.key] || 0; const seg = { s, v, y0: acc, y1: acc + v }; acc += v; return seg; }).filter((g) => g.v > 0);
            return (
              <g key={i} tabIndex={0} role="button" aria-label={`${d.label}: ${series.map((s) => `${s.name} ${fmt(d.values[s.key] || 0)}`).join(", ")}`}
                onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} onBlur={() => setHover(null)} onClick={() => onPick?.(d, i)} className="barhit">
                <rect x={pad.l + i * slot} y={pad.t} width={slot} height={ih} fill="transparent" />
                {hover === i && <rect x={pad.l + i * slot} y={pad.t} width={slot} height={ih} className="hoverband" />}
                {segs.map((g, k) => {
                  const top = y(g.y1), bot = y(g.y0), last = k === segs.length - 1;
                  const hh = Math.max(2, bot - top - (k > 0 ? 2 : 0)); // 2 px de separación entre segmentos
                  const r = last ? Math.min(4, bw / 2, hh) : 0;
                  return <path key={g.s.key} fill={g.s.color} d={`M${x},${top + hh} V${top + r} Q${x},${top} ${x + r},${top} H${x + bw - r} Q${x + bw},${top} ${x + bw},${top + r} V${top + hh} Z`} />;
                })}
                {i % every === 0 && <text x={pad.l + i * slot + slot / 2} y={height - 6} textAnchor="middle" className="axis">{d.label}</text>}
              </g>
            );
          })}
          <line x1={pad.l} x2={w - pad.r} y1={pad.t + ih} y2={pad.t + ih} className="base" />
          {line && line.value <= max && (
            <g>
              <line x1={pad.l} x2={w - pad.r} y1={y(line.value)} y2={y(line.value)} className="ref" />
              <text x={w - pad.r} y={y(line.value) - 5} textAnchor="end" className="reflabel">{line.label}</text>
            </g>
          )}
        </svg>
      )}
      {h && (
        <div className="tip" style={{ left: Math.min(Math.max(pad.l + hover * slot + slot / 2, 80), w - 80) }}>
          <b>{h.tip ?? h.label}</b>
          {series.map((s) => (h.values[s.key] != null || series.length === 1) && (
            <span key={s.key}><i style={{ background: s.color }} />{s.name}: {fmt(h.values[s.key] || 0)}</span>
          ))}
          {h.extra && <span className="muted">{h.extra}</span>}
        </div>
      )}
    </div>
  );
}

export function Legend({ series }) {
  return <div className="legend">{series.map((s) => <span key={s.key}><i style={{ background: s.color }} />{s.name}</span>)}</div>;
}

/** Medidor del ANS: % dentro de la meta frente al objetivo (80 %). */
export function Gauge({ value, goal = 80 }) {
  const v = value == null ? 0 : Math.max(0, Math.min(100, value));
  const ok = value != null && value >= goal;
  return (
    <div className="gauge" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={value ?? undefined} aria-label="Cumplimiento del ANS">
      <div className={`gauge-fill ${value == null ? "" : ok ? "ok" : "bad"}`} style={{ width: `${v}%` }} />
      <div className="gauge-goal" style={{ left: `${goal}%` }} title={`Objetivo ${goal} %`} />
    </div>
  );
}

export const SERIES = {
  flux: { key: "flux", name: "Flux", color: "var(--s-flux)" },
  human: { key: "human", name: "Asesor", color: "var(--s-human)" },
};
