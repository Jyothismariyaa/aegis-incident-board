import { describe, expect, it } from 'vitest';
import { clockState, computeDueDates, dueMarkers, slaStatus, warningTime, type SlaMarkersLike } from '../src/sla/sla.js';

const MIN = 60_000;
const t0 = new Date('2026-12-15T10:00:00Z');
const at = (minutes: number) => new Date(t0.getTime() + minutes * MIN);

/** SEV1-style policy: acknowledge in 15 minutes, resolve in 4 hours, warn at 75%. */
const policy = { ackMinutes: 15, resolveMinutes: 240, warnPercent: 75 };

function incident(overrides: Partial<SlaMarkersLike> = {}): SlaMarkersLike {
  return {
    createdAt: t0,
    ...computeDueDates(t0, policy),
    acknowledgedAt: null,
    resolvedAt: null,
    ackWarnedAt: null,
    resolveWarnedAt: null,
    ackBreachedAt: null,
    resolveBreachedAt: null,
    ...overrides,
  };
}

describe('computeDueDates', () => {
  it('counts both deadlines from the moment the incident was created', () => {
    const due = computeDueDates(t0, policy);
    expect(due.ackDueAt).toEqual(at(15));
    expect(due.resolveDueAt).toEqual(at(240));
  });
});

describe('warningTime', () => {
  it('is the given percentage of the way to the deadline', () => {
    expect(warningTime(t0, at(100), 75)).toEqual(at(75));
  });
});

describe('clockState', () => {
  const due = at(15);
  it('is ON_TRACK before the warning time', () => {
    expect(clockState(t0, due, null, at(5), 75)).toBe('ON_TRACK');
  });
  it('is WARNING from the warning time until the deadline', () => {
    expect(clockState(t0, due, null, at(11.25), 75)).toBe('WARNING');
    expect(clockState(t0, due, null, at(14.9), 75)).toBe('WARNING');
  });
  it('is BREACHED from the deadline on', () => {
    expect(clockState(t0, due, null, at(15), 75)).toBe('BREACHED');
    expect(clockState(t0, due, null, at(600), 75)).toBe('BREACHED');
  });
  it('is MET when the clock stopped in time, whatever the time now', () => {
    expect(clockState(t0, due, at(14), at(600), 75)).toBe('MET');
  });
  it('stays BREACHED when the clock stopped late', () => {
    expect(clockState(t0, due, at(16), at(16), 75)).toBe('BREACHED');
  });
});

describe('slaStatus', () => {
  it('stops the acknowledge clock when an incident is resolved without being acknowledged', () => {
    const s = slaStatus(incident({ resolvedAt: at(10) }), at(500), 75);
    expect(s).toEqual({ ack: 'MET', resolve: 'MET' });
  });

  it('gives the same answer after a restart because it only reads stored timestamps', () => {
    const stored = incident({ acknowledgedAt: at(20) });
    const beforeRestart = slaStatus(stored, at(200), 75);
    const afterRestart = slaStatus(JSON.parse(JSON.stringify(stored), (_k, v) => (typeof v === 'string' ? new Date(v) : v)), at(200), 75);
    expect(afterRestart).toEqual(beforeRestart);
    expect(beforeRestart).toEqual({ ack: 'BREACHED', resolve: 'WARNING' });
  });
});

describe('dueMarkers', () => {
  it('returns nothing while both clocks are on track', () => {
    expect(dueMarkers(incident(), at(5), 75)).toEqual([]);
  });

  it('asks for an acknowledge warning once the warning time has passed', () => {
    expect(dueMarkers(incident(), at(12), 75)).toEqual(['ackWarnedAt']);
  });

  it('does not repeat a warning that is already stored', () => {
    expect(dueMarkers(incident({ ackWarnedAt: at(12) }), at(13), 75)).toEqual([]);
  });

  it('asks for a breach after the deadline, even if the warning was never stored', () => {
    // For example the server was down during the warning window.
    expect(dueMarkers(incident(), at(20), 75)).toEqual(['ackBreachedAt']);
  });

  it('records a breach when the incident was acknowledged after the deadline', () => {
    expect(dueMarkers(incident({ acknowledgedAt: at(18) }), at(19), 75)).toEqual(['ackBreachedAt']);
  });

  it('records nothing for a clock that stopped in time', () => {
    expect(dueMarkers(incident({ acknowledgedAt: at(10) }), at(30), 75)).toEqual([]);
  });

  it('can raise markers for both clocks in one pass', () => {
    expect(dueMarkers(incident(), at(250), 75)).toEqual(['ackBreachedAt', 'resolveBreachedAt']);
  });

  it('returns nothing once every marker that applies is stored', () => {
    const done = incident({ ackBreachedAt: at(15), resolveBreachedAt: at(240) });
    expect(dueMarkers(done, at(300), 75)).toEqual([]);
  });
});
