import type { Severity } from '../lib/types';

const LEVEL: Record<Severity, number> = { SEV1: 4, SEV2: 3, SEV3: 2, SEV4: 1 };
const NAME: Record<Severity, string> = { SEV1: 'Critical', SEV2: 'High', SEV3: 'Medium', SEV4: 'Low' };

/** Signal-strength bars: more filled bars = more severe. Colour comes from the severity class. */
export function SeverityIcon({ severity, showLabel = true }: { severity: Severity; showLabel?: boolean }) {
  const level = LEVEL[severity];
  return (
    <span className={`sev-signal sev-${severity}`} title={`${severity} · ${NAME[severity]}`}>
      <svg viewBox="0 0 16 14" width="14" height="12" aria-hidden="true">
        {[0, 1, 2, 3].map((i) => (
          <rect key={i} x={i * 4} y={10 - i * 3} width="3" height={4 + i * 3} rx="1"
            fill="currentColor" opacity={i < level ? 1 : 0.22} />
        ))}
      </svg>
      {showLabel && <span>{severity}</span>}
    </span>
  );
}
