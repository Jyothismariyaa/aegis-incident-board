import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../auth/middleware.js';
import { prisma } from '../db.js';
import { slaStatus } from '../sla/sla.js';

/**
 * Team performance for the metrics page.
 * MTTA = mean time to acknowledge, MTTR = mean time to resolve, both in minutes,
 * for incidents declared in the chosen period.
 */
export const metricsRouter = Router();
metricsRouter.use(requireAuth);

const querySchema = z.object({ days: z.coerce.number().int().refine((d) => [7, 30, 90].includes(d), 'days must be 7, 30 or 90').default(30) });

interface Row {
  createdAt: Date;
  acknowledgedAt: Date | null;
  resolvedAt: Date | null;
  ackDueAt: Date;
  resolveDueAt: Date;
  warn: number;
}

const avgMinutes = (values: number[]) =>
  values.length ? Math.round((values.reduce((a, b) => a + b, 0) / values.length / 60_000) * 10) / 10 : null;

/** Summary numbers for a group of incidents. Compliance only counts clocks that have a result (met or breached). */
export function summarise(rows: Row[], now = new Date()) {
  const ackTimes: number[] = [];
  const resolveTimes: number[] = [];
  let ackMet = 0, ackBreached = 0, resolveMet = 0, resolveBreached = 0;
  for (const r of rows) {
    if (r.acknowledgedAt) ackTimes.push(r.acknowledgedAt.getTime() - r.createdAt.getTime());
    if (r.resolvedAt) resolveTimes.push(r.resolvedAt.getTime() - r.createdAt.getTime());
    const s = slaStatus(r, now, r.warn);
    if (s.ack === 'MET') ackMet++;
    if (s.ack === 'BREACHED') ackBreached++;
    if (s.resolve === 'MET') resolveMet++;
    if (s.resolve === 'BREACHED') resolveBreached++;
  }
  const pct = (met: number, breached: number) => (met + breached ? Math.round((met / (met + breached)) * 100) : null);
  return {
    total: rows.length,
    resolved: resolveTimes.length,
    open: rows.length - resolveTimes.length,
    mttaMinutes: avgMinutes(ackTimes),
    mttrMinutes: avgMinutes(resolveTimes),
    ackCompliance: pct(ackMet, ackBreached),
    resolveCompliance: pct(resolveMet, resolveBreached),
    breaches: ackBreached + resolveBreached,
  };
}

metricsRouter.get('/', async (req, res) => {
  const { days } = querySchema.parse(req.query);
  const since = new Date(Date.now() - days * 86_400_000);
  const [incidents, policies] = await Promise.all([
    prisma.incident.findMany({
      where: { createdAt: { gte: since } },
      select: {
        severity: true, createdAt: true, acknowledgedAt: true, resolvedAt: true, ackDueAt: true, resolveDueAt: true,
        client: { select: { id: true, name: true } },
      },
    }),
    prisma.slaPolicy.findMany({ orderBy: { severity: 'asc' } }),
  ]);
  const warnBy = new Map(policies.map((p) => [p.severity, p.warnPercent]));
  const rows = incidents.map((i) => ({ ...i, warn: warnBy.get(i.severity) ?? 75 }));

  const bySeverity = policies.map((p) => ({
    severity: p.severity,
    targetAckMinutes: p.ackMinutes,
    targetResolveMinutes: p.resolveMinutes,
    ...summarise(rows.filter((r) => r.severity === p.severity)),
  }));

  const clients = new Map<string, { id: string; name: string }>();
  for (const r of rows) clients.set(r.client.id, r.client);
  const byClient = [...clients.values()]
    .map((c) => ({ client: c, ...summarise(rows.filter((r) => r.client.id === c.id)) }))
    .sort((a, b) => b.total - a.total);

  res.json({ days, since: since.toISOString(), overall: summarise(rows), bySeverity, byClient });
});
