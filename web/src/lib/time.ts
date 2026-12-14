import { useEffect, useState } from 'react';

/**
 * Difference between the server clock and this computer's clock.
 * Countdowns use server time, so a wrong PC clock does not show wrong deadlines.
 */
let serverOffsetMs = 0;
export function setServerTime(serverIso: string) {
  serverOffsetMs = new Date(serverIso).getTime() - Date.now();
}
export const serverNow = () => Date.now() + serverOffsetMs;

/** Re-renders every `ms` milliseconds and returns the current server time. */
export function useNow(ms = 1000): number {
  const [now, setNow] = useState(serverNow);
  useEffect(() => {
    const id = setInterval(() => setNow(serverNow()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}

/** 1h 05m, 12m 30s, 45s */
export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.round(Math.abs(ms) / 1000));
  const d = Math.floor(total / 86400);
  const h = Math.floor((total % 86400) / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m`;
  if (m > 0) return `${m}m ${String(s).padStart(2, '0')}s`;
  return `${s}s`;
}

export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

export function timeAgo(iso: string, now: number): string {
  const diff = now - new Date(iso).getTime();
  if (diff < 60_000) return 'just now';
  return `${formatDuration(diff).split(' ')[0]} ago`;
}
