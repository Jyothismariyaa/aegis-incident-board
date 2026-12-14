import type { ClockView } from '../lib/sla';
import { formatDuration } from '../lib/time';

function clockText(clock: ClockView): string {
  if (clock.remainingMs === null) return clock.state === 'MET' ? 'Met' : 'Missed';
  if (clock.remainingMs < 0) return `${formatDuration(-clock.remainingMs)} over`;
  return `${formatDuration(clock.remainingMs)} left`;
}

/** One SLA clock as a labelled progress bar: green, amber near the deadline, red when breached. */
function SlaRow({ name, clock, dueAt }: { name: string; clock: ClockView; dueAt: string }) {
  const width = clock.remainingMs === null ? 100 : clock.percent;
  return (
    <div className="sla-row" title={`${name} due ${new Date(dueAt).toLocaleString()}`}>
      <span className="sla-name">{name}</span>
      <div className="sla-track" role="progressbar" aria-label={`${name} SLA`} aria-valuenow={Math.round(clock.percent)} aria-valuemin={0} aria-valuemax={100}>
        <div className={`sla-fill fill-${clock.state}`} style={{ width: `${width}%` }} />
      </div>
      <span className={`sla-text text-${clock.state}`}>{clockText(clock)}</span>
    </div>
  );
}

export function SlaMeter({ ack, resolve, ackDueAt, resolveDueAt }: { ack: ClockView; resolve: ClockView; ackDueAt: string; resolveDueAt: string }) {
  return (
    <div className="sla">
      <SlaRow name="Ack" clock={ack} dueAt={ackDueAt} />
      <SlaRow name="Resolve" clock={resolve} dueAt={resolveDueAt} />
    </div>
  );
}
