import type { Incident } from './types';

export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;

const t = (iso: string | null) => (iso ? new Date(iso).getTime() : null);

export interface Bucket { start: number; end: number; label: string }

/** Equal time buckets ending now: hourly for 24 hours, daily otherwise. */
export function buckets(range: '24h' | '7d' | '30d', now: number): Bucket[] {
  const hourly = range === '24h';
  const step = hourly ? HOUR : DAY;
  const count = range === '24h' ? 24 : range === '7d' ? 7 : 30;
  const end = hourly ? Math.ceil(now / HOUR) * HOUR : startOfDay(now) + DAY;
  return Array.from({ length: count }, (_, i) => {
    const start = end - (count - i) * step;
    const d = new Date(start);
    const label = hourly
      ? d.toLocaleTimeString(undefined, { hour: 'numeric' })
      : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
    return { start, end: start + step, label };
  });
}

export function startOfDay(ms: number) {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

const inBucket = (ms: number | null, b: Bucket) => ms !== null && ms >= b.start && ms < b.end;

export const createdPer = (list: Incident[], bs: Bucket[]) => bs.map((b) => list.filter((i) => inBucket(t(i.createdAt), b)).length);
export const resolvedPer = (list: Incident[], bs: Bucket[]) => bs.map((b) => list.filter((i) => inBucket(t(i.resolvedAt), b)).length);

/** How many incidents were open at the end of each bucket. */
export const openAt = (list: Incident[], bs: Bucket[]) =>
  bs.map((b) => list.filter((i) => t(i.createdAt)! < b.end && (t(i.resolvedAt) ?? Infinity) >= b.end).length);

/** Mean minutes from creation to acknowledgement, for incidents acknowledged in each bucket. */
export const mttaPer = (list: Incident[], bs: Bucket[]) =>
  bs.map((b) => {
    const acked = list.filter((i) => inBucket(t(i.acknowledgedAt), b));
    if (acked.length === 0) return 0;
    return acked.reduce((sum, i) => sum + (t(i.acknowledgedAt)! - t(i.createdAt)!), 0) / acked.length / 60_000;
  });

/** Share of SLA clocks (ack and resolve) that stopped before their deadline, per bucket. */
export const compliancePer = (list: Incident[], bs: Bucket[]) =>
  bs.map((b) => {
    let met = 0;
    let total = 0;
    for (const i of list) {
      const ack = t(i.acknowledgedAt);
      if (inBucket(ack, b)) { total++; if (ack! <= t(i.ackDueAt)!) met++; }
      const res = t(i.resolvedAt);
      if (inBucket(res, b)) { total++; if (res! <= t(i.resolveDueAt)!) met++; }
    }
    return total ? (met / total) * 100 : NaN;
  });

export const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
export function mean(xs: number[]) {
  const ok = xs.filter((x) => Number.isFinite(x) && x > 0);
  return ok.length ? sum(ok) / ok.length : 0;
}

/** Percentage change from `before` to `after`, or null when there is nothing to compare. */
export function change(before: number, after: number): number | null {
  if (!before) return null;
  return ((after - before) / before) * 100;
}
