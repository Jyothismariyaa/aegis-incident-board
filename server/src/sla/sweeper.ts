import type { Prisma, Severity } from '@prisma/client';
import { prisma } from '../db.js';
import { logger } from '../logger.js';
import { notify } from '../notifications/service.js';
import { broadcastIncident, getIncident, incidentKey } from '../incidents/service.js';
import { dueMarkers, type SlaMarker } from './sla.js';

/**
 * The SLA sweeper. Every few seconds it looks at open incidents and stores any
 * warning or breach marker that has become due, adds it to the timeline and
 * notifies the owner (or every team lead when nobody owns the incident).
 *
 * Nothing is kept in memory: the deadlines and markers live in the database, and
 * each marker is written with "only if still empty", so a restart, a slow sweep or
 * a second server can never record the same warning twice.
 */

const MARKER_INFO: Record<SlaMarker, { clock: 'ack' | 'resolve'; kind: 'SLA_WARNING' | 'SLA_BREACH' }> = {
  ackWarnedAt: { clock: 'ack', kind: 'SLA_WARNING' },
  resolveWarnedAt: { clock: 'resolve', kind: 'SLA_WARNING' },
  ackBreachedAt: { clock: 'ack', kind: 'SLA_BREACH' },
  resolveBreachedAt: { clock: 'resolve', kind: 'SLA_BREACH' },
};

const CLOCK_NAME = { ack: 'acknowledge', resolve: 'resolve' } as const;

function minutesLeft(due: Date, now: Date) {
  const m = Math.max(1, Math.round((due.getTime() - now.getTime()) / 60_000));
  return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`;
}

/** Plain-language message for the notification list and email. */
export function markerMessage(marker: SlaMarker, key: string, title: string, due: Date, now: Date) {
  const { clock, kind } = MARKER_INFO[marker];
  return kind === 'SLA_WARNING'
    ? `${key} must be ${clock === 'ack' ? 'acknowledged' : 'resolved'} within ${minutesLeft(due, now)}: ${title}`
    : `${key} missed its ${CLOCK_NAME[clock]} deadline: ${title}`;
}

/** One pass over open incidents. Returns how many markers were stored. */
export async function sweepOnce(now = new Date()): Promise<number> {
  const [incidents, policies, leads] = await Promise.all([
    prisma.incident.findMany({
      where: {
        OR: [
          { status: { not: 'RESOLVED' }, OR: [{ ackBreachedAt: null }, { resolveBreachedAt: null }] },
          // Resolved late but the breach was never stored (for example the server was down).
          { status: 'RESOLVED', OR: [{ ackBreachedAt: null }, { resolveBreachedAt: null }], updatedAt: { gte: new Date(now.getTime() - 86_400_000) } },
        ],
      },
      include: { client: { select: { name: true } } },
    }),
    prisma.slaPolicy.findMany(),
    prisma.user.findMany({ where: { role: 'LEAD' }, select: { id: true } }),
  ]);
  const warnBySeverity = new Map<Severity, number>(policies.map((p) => [p.severity, p.warnPercent]));

  let stored = 0;
  for (const incident of incidents) {
    const markers = dueMarkers(incident, now, warnBySeverity.get(incident.severity) ?? 75);
    if (markers.length === 0) continue;

    const key = incidentKey(incident.number);
    const recipients = incident.ownerId ? [incident.ownerId] : leads.map((l) => l.id);
    const toNotify: { kind: 'SLA_WARNING' | 'SLA_BREACH'; message: string }[] = [];
    let changed = false;

    for (const marker of markers) {
      const { clock, kind } = MARKER_INFO[marker];
      const due = clock === 'ack' ? incident.ackDueAt : incident.resolveDueAt;
      // A breach happened at the deadline, even if we only notice it now.
      const at = kind === 'SLA_BREACH' ? due : now;
      const message = markerMessage(marker, key, incident.title, due, now);

      const wrote = await prisma.$transaction(async (tx) => {
        const res = await tx.incident.updateMany({
          where: { id: incident.id, [marker]: null } as Prisma.IncidentWhereInput,
          data: { [marker]: at },
        });
        if (res.count === 0) return false; // someone else stored it first
        await tx.incidentEvent.create({
          data: { incidentId: incident.id, type: kind, createdAt: at, data: { clock, dueAt: due.toISOString() } },
        });
        return true;
      });

      if (wrote) {
        changed = true;
        // Only alert people about clocks that are still running; a late resolve needs no alarm.
        const running = clock === 'ack' ? !incident.acknowledgedAt && !incident.resolvedAt : !incident.resolvedAt;
        if (running) toNotify.push({ kind, message });
        stored++;
        logger.info({ incidentId: incident.id, key, marker }, kind === 'SLA_BREACH' ? 'SLA breached' : 'SLA warning raised');
      }
    }

    if (changed) {
      broadcastIncident('incident:updated', await getIncident(incident.id));
      for (const n of toNotify) {
        await notify({ userIds: recipients, incident: { id: incident.id, key, title: incident.title }, type: n.kind, message: n.message });
      }
    }
  }
  return stored;
}

let timer: NodeJS.Timeout | null = null;
/** When the last pass finished, for the status page. */
export const sweeperStatus = { lastRunAt: null as Date | null, lastError: null as string | null, intervalSeconds: 0 };
let running = false;

/** Starts the sweeper. The first pass runs at once, so markers missed while the server was down are stored on startup. */
export function startSweeper(intervalSeconds: number) {
  const tick = async () => {
    if (running) return; // never overlap two passes
    running = true;
    try {
      await sweepOnce();
      sweeperStatus.lastRunAt = new Date();
      sweeperStatus.lastError = null;
    } catch (err) {
      sweeperStatus.lastError = err instanceof Error ? err.message : String(err);
      logger.error({ err }, 'SLA sweep failed; it will retry on the next pass');
    } finally {
      running = false;
    }
  };
  sweeperStatus.intervalSeconds = intervalSeconds;
  void tick();
  timer = setInterval(() => void tick(), intervalSeconds * 1000);
  logger.info({ intervalSeconds }, 'SLA sweeper started');
}

export function stopSweeper() {
  if (timer) clearInterval(timer);
  timer = null;
}
