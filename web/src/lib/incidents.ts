import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, ApiError } from './api';
import { getSocket } from './socket';
import { setServerTime } from './time';
import type { Incident, Meta } from './types';

/**
 * Incidents and reference data, kept live over the socket.
 * Used by the dashboard and the board so both pages show the same numbers.
 */
export function useIncidentData() {
  const [incidents, setIncidents] = useState<Incident[] | null>(null);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [flashIds, setFlashIds] = useState<Set<string>>(new Set());

  const load = useCallback(async () => {
    try {
      const [list, m] = await Promise.all([
        api.get<{ incidents: Incident[]; serverTime: string }>('/api/incidents'),
        api.get<Meta>('/api/meta'),
      ]);
      setServerTime(list.serverTime);
      setIncidents(list.incidents);
      setMeta(m);
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof ApiError ? err.message : 'Could not load incidents.');
    }
  }, []);

  const flash = useCallback((id: string) => {
    setFlashIds((prev) => new Set(prev).add(id));
    setTimeout(() => setFlashIds((prev) => { const next = new Set(prev); next.delete(id); return next; }), 1500);
  }, []);

  const upsert = useCallback((incident: Incident) => {
    setIncidents((prev) => {
      if (!prev) return prev;
      const i = prev.findIndex((x) => x.id === incident.id);
      if (i === -1) return [incident, ...prev];
      // Ignore an older copy that arrives after a newer one.
      if (new Date(prev[i].updatedAt) > new Date(incident.updatedAt)) return prev;
      const next = [...prev];
      next[i] = incident;
      return next;
    });
  }, []);

  useEffect(() => {
    void load();
    const socket = getSocket();
    const onChange = (incident: Incident) => { upsert(incident); flash(incident.id); };
    // After a reconnect, fetch everything again so nothing missed while offline is lost.
    const onReconnect = () => void load();
    socket.on('incident:created', onChange);
    socket.on('incident:updated', onChange);
    socket.io.on('reconnect', onReconnect);
    return () => {
      socket.off('incident:created', onChange);
      socket.off('incident:updated', onChange);
      socket.io.off('reconnect', onReconnect);
    };
  }, [load, upsert, flash]);

  const warnBySeverity = useMemo(() => {
    const map: Record<string, number> = {};
    for (const p of meta?.slaPolicies ?? []) map[p.severity] = p.warnPercent;
    return map;
  }, [meta]);

  return { incidents, meta, loadError, load, upsert, flash, flashIds, warnBySeverity };
}
