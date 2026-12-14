/**
 * SLA rules as pure functions: no database, no clock of their own.
 * Every result is computed from stored timestamps and a given "now",
 * which is why timers survive a server restart and are easy to test.
 */

export interface SlaPolicyLike {
  ackMinutes: number;
  resolveMinutes: number;
  warnPercent: number;
}

export interface SlaIncidentLike {
  createdAt: Date;
  acknowledgedAt: Date | null;
  resolvedAt: Date | null;
  ackDueAt: Date;
  resolveDueAt: Date;
}

export type SlaState = 'MET' | 'ON_TRACK' | 'WARNING' | 'BREACHED';

const MINUTE = 60_000;

/** Deadlines for a new incident, counted from the moment it was created. */
export function computeDueDates(createdAt: Date, policy: SlaPolicyLike) {
  return {
    ackDueAt: new Date(createdAt.getTime() + policy.ackMinutes * MINUTE),
    resolveDueAt: new Date(createdAt.getTime() + policy.resolveMinutes * MINUTE),
  };
}

/** The moment a warning should be raised: warnPercent of the way from start to deadline. */
export function warningTime(start: Date, due: Date, warnPercent: number): Date {
  const span = due.getTime() - start.getTime();
  return new Date(start.getTime() + Math.floor((span * warnPercent) / 100));
}

/**
 * State of one SLA clock.
 * - stoppedAt set: the clock stopped; MET if it stopped in time, otherwise BREACHED.
 * - still running: BREACHED after the deadline, WARNING after the warning time, else ON_TRACK.
 */
export function clockState(
  start: Date,
  due: Date,
  stoppedAt: Date | null,
  now: Date,
  warnPercent: number,
): SlaState {
  if (stoppedAt) return stoppedAt.getTime() <= due.getTime() ? 'MET' : 'BREACHED';
  if (now.getTime() >= due.getTime()) return 'BREACHED';
  if (now.getTime() >= warningTime(start, due, warnPercent).getTime()) return 'WARNING';
  return 'ON_TRACK';
}

/** Both SLA clocks for an incident. Resolving also stops the acknowledge clock. */
export function slaStatus(incident: SlaIncidentLike, now: Date, warnPercent: number) {
  const ackStoppedAt = incident.acknowledgedAt ?? incident.resolvedAt;
  return {
    ack: clockState(incident.createdAt, incident.ackDueAt, ackStoppedAt, now, warnPercent),
    resolve: clockState(incident.createdAt, incident.resolveDueAt, incident.resolvedAt, now, warnPercent),
  };
}

/** Milliseconds between two moments, or null if the second has not happened. */
export function durationMs(from: Date, to: Date | null): number | null {
  return to ? to.getTime() - from.getTime() : null;
}
