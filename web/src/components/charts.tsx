import { useEffect, useId, useRef, useState } from 'react';

/** Smooth line through points (Catmull-Rom converted to cubic Bézier curves). */
function smoothPath(pts: [number, number][], minY: number, maxY: number): string {
  if (pts.length === 0) return '';
  if (pts.length === 1) return `M${pts[0][0]},${pts[0][1]}`;
  const clamp = (y: number) => Math.min(maxY, Math.max(minY, y));
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2] ?? p2;
    const c1x = p1[0] + (p2[0] - p0[0]) / 6;
    const c1y = clamp(p1[1] + (p2[1] - p0[1]) / 6);
    const c2x = p2[0] - (p3[0] - p1[0]) / 6;
    const c2y = clamp(p2[1] - (p3[1] - p1[1]) / 6);
    d += ` C${c1x},${c1y} ${c2x},${c2y} ${p2[0]},${p2[1]}`;
  }
  return d;
}

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(600);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(200, e.contentRect.width)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

/** Tiny trend line for the KPI cards. */
export function Sparkline({ values, color }: { values: number[]; color: string }) {
  const id = useId().replace(/:/g, '');
  const w = 96;
  const h = 40;
  const vals = values.map((v) => (Number.isFinite(v) ? v : 0));
  const max = Math.max(...vals, 1);
  const min = Math.min(...vals, 0);
  const pts = vals.map((v, i) => [(i / Math.max(1, vals.length - 1)) * w, h - 4 - ((v - min) / (max - min || 1)) * (h - 8)] as [number, number]);
  const line = smoothPath(pts, 2, h - 2);
  return (
    <svg className="sparkline" width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
      <defs>
        <linearGradient id={`sg${id}`} x1="0" x2="1">
          <stop offset="0" stopColor={color} stopOpacity="0.35" />
          <stop offset="1" stopColor={color} />
        </linearGradient>
      </defs>
      <path d={line} fill="none" stroke={`url(#sg${id})`} strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  );
}

export interface Series { name: string; color: string; values: number[] }

/** Smooth two-series area chart with a hover tooltip. */
export function AreaChart({ series, labels, height = 250 }: { series: Series[]; labels: string[]; height?: number }) {
  const id = useId().replace(/:/g, '');
  const [wrapRef, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const pad = { l: 34, r: 12, t: 14, b: 28 };
  const innerW = width - pad.l - pad.r;
  const innerH = height - pad.t - pad.b;
  const n = labels.length;

  const rawMax = Math.max(1, ...series.flatMap((s) => s.values));
  const step = Math.max(1, Math.ceil(rawMax / 4));
  const max = step * 4;
  const x = (i: number) => pad.l + (n <= 1 ? 0 : (i / (n - 1)) * innerW);
  const y = (v: number) => pad.t + innerH - (v / max) * innerH;
  const every = Math.ceil(n / 8);

  function onMove(e: React.MouseEvent<SVGSVGElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const i = Math.round(((e.clientX - rect.left - pad.l) / innerW) * (n - 1));
    setHover(i >= 0 && i < n ? i : null);
  }

  return (
    <div className="area-chart" ref={wrapRef}>
      <svg width={width} height={height} onMouseMove={onMove} onMouseLeave={() => setHover(null)} role="img"
        aria-label={series.map((s) => `${s.name}: ${s.values.reduce((a, b) => a + b, 0)} in total`).join(', ')}>
        <defs>
          {series.map((s, k) => (
            <linearGradient key={s.name} id={`ag${id}${k}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor={s.color} stopOpacity="0.32" />
              <stop offset="1" stopColor={s.color} stopOpacity="0" />
            </linearGradient>
          ))}
        </defs>
        {[0, 1, 2, 3, 4].map((k) => (
          <g key={k}>
            <line className="grid-line" x1={pad.l} x2={width - pad.r} y1={y(k * step)} y2={y(k * step)} />
            <text className="axis-text" x={pad.l - 8} y={y(k * step)} textAnchor="end" dominantBaseline="middle">{k * step}</text>
          </g>
        ))}
        {labels.map((l, i) => (i % every === 0 || i === n - 1) && (
          <text key={i} className="axis-text" x={x(i)} y={height - 8} textAnchor="middle">{l}</text>
        ))}
        {series.map((s, k) => {
          const pts = s.values.map((v, i) => [x(i), y(v)] as [number, number]);
          const line = smoothPath(pts, pad.t, pad.t + innerH);
          return (
            <g key={s.name}>
              <path d={`${line} L${x(n - 1)},${pad.t + innerH} L${x(0)},${pad.t + innerH} Z`} fill={`url(#ag${id}${k})`} />
              <path d={line} fill="none" stroke={s.color} strokeWidth="2.5" strokeLinecap="round" />
            </g>
          );
        })}
        {hover !== null && (
          <g>
            <line className="hover-line" x1={x(hover)} x2={x(hover)} y1={pad.t} y2={pad.t + innerH} />
            {series.map((s) => (
              <circle key={s.name} cx={x(hover)} cy={y(s.values[hover])} r="5" fill={s.color} className="hover-dot" />
            ))}
          </g>
        )}
      </svg>
      {hover !== null && (
        <div className="chart-tip" style={{ left: Math.min(width - 150, Math.max(0, x(hover) - 70)), top: 4 }}>
          <div className="chart-tip-title">{labels[hover]}</div>
          {series.map((s) => (
            <div key={s.name} className="chart-tip-row">
              <span className="dot" style={{ background: s.color }} />{s.name}<b>{s.values[hover]}</b>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
