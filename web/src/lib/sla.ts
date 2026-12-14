import type { Incident, SlaState } from './types';

export interface ClockView {
  state: SlaState;
  /** How much of the allowed time is used, 0 to 100. */
  percent: number;
  /** Milliseconds left (negative when over). Null when the clock has stopped. */
  remainingMs: number | null;
}

/**
 * Live view of one SLA clock, using the same rules as the server (server/src/sla/sla.ts).
 * A breach the server has recorded always wins over the live calculation.
 */
export function clockView(
  createdAt: string,
  dueAt: string,
  stoppedAt: string | null,
  serverState: SlaState,
  warnPercent: number,
  now: number,
): ClockView {
  const start = new Date(createdAt).getTime();
  const due = new Date(dueAt).getTime();
  const span = Math.max(1, due - start);

  if (stoppedAt) {
    const stop = new Date(stoppedAt).getTime();
    const state: SlaState = stop <= due ? 'MET' : 'BREACHED';
    return { state, percent: Math.min(100, ((stop - start) / span) * 100), remainingMs: null };
  }

  const percent = Math.min(100, Math.max(0, ((now - start) / span) * 100));
  let state: SlaState = now >= due ? 'BREACHED' : percent >= warnPercent ? 'WARNING' : 'ON_TRACK';
  if (serverState === 'BREACHED') state = 'BREACHED';
  return { state, percent, remainingMs: due - now };
}

export function incidentClocks(incident: Incident, warnPercent: number, now: number) {
  return {
    ack: clockView(incident.createdAt, incident.ackDueAt, incident.acknowledgedAt ?? incident.resolvedAt, incident.sla.ack, warnPercent, now),
    resolve: clockView(incident.createdAt, incident.resolveDueAt, incident.resolvedAt, incident.sla.resolve, warnPercent, now),
  };
}
