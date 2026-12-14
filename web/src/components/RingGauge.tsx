/** Small circular gauge showing a percentage, used in the stat tiles. */
export function RingGauge({ percent, label }: { percent: number; label: string }) {
  const value = Math.max(0, Math.min(100, Math.round(percent)));
  const r = 20;
  const circumference = 2 * Math.PI * r;
  return (
    <svg className="ring" viewBox="0 0 52 52" width="52" height="52" role="img" aria-label={`${label}: ${value}%`}>
      <circle cx="26" cy="26" r={r} className="ring-track" />
      <circle
        cx="26" cy="26" r={r} className="ring-value"
        strokeDasharray={circumference}
        strokeDashoffset={circumference * (1 - value / 100)}
        transform="rotate(-90 26 26)"
      />
      <text x="26" y="26" dominantBaseline="central" textAnchor="middle" className="ring-text">{value}%</text>
    </svg>
  );
}
