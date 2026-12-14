import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AlertOctagon, CheckCircle2, CircleDot, Eye, Inbox, Radio, Search, Wrench, X, type LucideIcon } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useIncidentData } from '../lib/incidents';
import { DAY } from '../lib/metrics';
import { incidentClocks } from '../lib/sla';
import { useNow } from '../lib/time';
import type { Incident, IncidentStatus, Severity } from '../lib/types';
import { SEVERITIES, STATUSES, STATUS_LABEL } from '../lib/types';
import { Avatar } from '../components/Avatar';
import { IncidentCard } from '../components/IncidentCard';
import { useShell } from '../components/Layout';

const STATUS_ICON: Record<IncidentStatus, LucideIcon> = {
  OPEN: CircleDot,
  ACKNOWLEDGED: Eye,
  MITIGATING: Wrench,
  RESOLVED: CheckCircle2,
};

/** The Resolved column shows only recent work; older incidents are still found by searching. */
const RESOLVED_DAYS = 7;

/** Most urgent first: highest severity, then the oldest. Resolved: most recent first. */
function byUrgency(a: Incident, b: Incident) {
  if (a.status === 'RESOLVED') return new Date(b.resolvedAt ?? 0).getTime() - new Date(a.resolvedAt ?? 0).getTime();
  if (a.severity !== b.severity) return a.severity.localeCompare(b.severity);
  return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
}

const EMPTY_TEXT: Record<IncidentStatus, string> = {
  OPEN: 'No open incidents. All quiet.',
  ACKNOWLEDGED: 'Nothing waiting to be worked on.',
  MITIGATING: 'No incidents being mitigated.',
  RESOLVED: `Nothing resolved in the last ${RESOLVED_DAYS} days.`,
};

export function BoardPage() {
  const { user } = useAuth();
  const { viewers } = useShell();
  const { incidents, meta, loadError, load, upsert, flashIds, warnBySeverity } = useIncidentData();
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [params, setParams] = useSearchParams();
  const now = useNow(1000);
  const minute = Math.floor(now / 60_000);

  const clientFilter = params.get('client') ?? '';
  const severityFilter = (params.get('severity') ?? '') as Severity | '';
  const mineOnly = params.get('mine') === '1';
  const query = params.get('q') ?? '';

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const cutoff = minute * 60_000 - RESOLVED_DAYS * DAY;
    return (incidents ?? []).filter(
      (i) =>
        (i.status !== 'RESOLVED' || q || new Date(i.resolvedAt ?? 0).getTime() >= cutoff) &&
        (!clientFilter || i.client.id === clientFilter) &&
        (!severityFilter || i.severity === severityFilter) &&
        (!mineOnly || i.owner?.id === user?.id) &&
        (!q ||
          i.title.toLowerCase().includes(q) ||
          i.key.toLowerCase().includes(q) ||
          i.client.name.toLowerCase().includes(q) ||
          i.affectedSystems.some((s) => s.toLowerCase().includes(q))),
    );
  }, [incidents, clientFilter, severityFilter, mineOnly, query, user?.id, minute]);

  const counts = useMemo(() => {
    let breached = 0;
    let atRisk = 0;
    for (const i of incidents ?? []) {
      if (i.status === 'RESOLVED') continue;
      const c = incidentClocks(i, warnBySeverity[i.severity] ?? 75, now);
      if (c.ack.state === 'BREACHED' || c.resolve.state === 'BREACHED') breached++;
      else if (c.ack.state === 'WARNING' || c.resolve.state === 'WARNING') atRisk++;
    }
    return { breached, atRisk };
  }, [incidents, warnBySeverity, now]);

  function setParam(key: string, value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  }

  async function changeStatus(incident: Incident, status: IncidentStatus) {
    setBusyId(incident.id);
    setActionError(null);
    try {
      const r = await api.post<{ incident: Incident }>(`/api/incidents/${incident.id}/status`, { status });
      upsert(r.incident);
    } catch (err) {
      setActionError(`${incident.key}: ${err instanceof ApiError ? err.message : 'the status could not be changed.'}`);
    } finally {
      setBusyId(null);
    }
  }

  if (loadError && !incidents) {
    return (
      <div className="center-msg">
        <AlertOctagon size={30} />
        <p>{loadError}</p>
        <button className="btn" onClick={() => void load()}>Try again</button>
      </div>
    );
  }
  if (!incidents || !meta) {
    return <div className="center-msg"><div className="spinner" />Loading the board…</div>;
  }

  const filtersOn = Boolean(clientFilter || severityFilter || mineOnly || query);

  return (
    <>
      <div className="board-head">
        <div className="board-title">
          <h1>Incident board</h1>
          <div className="board-stats">
            <span className="stat-pill bad"><b>{counts.breached}</b> breached</span>
            <span className="stat-pill warn"><b>{counts.atRisk}</b> at risk</span>
            <span className="stat-pill"><b>{visible.filter((i) => i.status !== 'RESOLVED').length}</b> open</span>
          </div>
        </div>
        <div className="presence" aria-label="People viewing the board">
          <div className="avatars">{viewers.slice(0, 4).map((v) => <Avatar key={v.id} user={v} size="sm" />)}</div>
          <span><span className="live-dot" />{viewers.length} viewing live</span>
        </div>
      </div>

      <div className="toolbar panel">
        <div className="search">
          <Search />
          <input aria-label="Filter incidents" placeholder="Filter by title, INC number, client or system"
            value={query} onChange={(e) => setParam('q', e.target.value)} />
        </div>
        <select aria-label="Filter by client" value={clientFilter} onChange={(e) => setParam('client', e.target.value)}>
          <option value="">All clients</option>
          {meta.clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <div className="segmented" role="group" aria-label="Filter by severity">
          {SEVERITIES.map((s) => (
            <button key={s} className={severityFilter === s ? 'on' : ''} aria-pressed={severityFilter === s}
              onClick={() => setParam('severity', severityFilter === s ? '' : s)}>
              <span className="dot" style={{ background: `var(--${s.toLowerCase()})` }} />
              {s}
            </button>
          ))}
        </div>
        <button className={`chip${mineOnly ? ' on' : ''}`} aria-pressed={mineOnly} onClick={() => setParam('mine', mineOnly ? '' : '1')}>
          Mine
        </button>
        {filtersOn && (
          <button className="btn btn-sm btn-ghost" onClick={() => setParams({}, { replace: true })}><X /> Clear</button>
        )}
      </div>

      <div className="board-legend" aria-label="What the colours mean">
        <span>Click a card to open it.</span>
        <span><i className="lg lg-ok" /> On time</span>
        <span><i className="lg lg-warn" /> Deadline close</span>
        <span><i className="lg lg-bad" /> Deadline missed</span>
        <span><Radio className="lg-icon" /> Came from a monitoring alert</span>
      </div>

      {actionError && (
        <div className="alert alert-error" role="alert"><AlertOctagon /> {actionError}</div>
      )}

      <div className="board">
        {STATUSES.map((status) => {
          const items = visible.filter((i) => i.status === status).sort(byUrgency);
          const Icon = STATUS_ICON[status];
          return (
            <section key={status} className="column panel" aria-label={STATUS_LABEL[status]}>
              <div className="column-head">
                <span className={`column-icon st-${status}`}><Icon /></span>
                {STATUS_LABEL[status]}
                {status === 'RESOLVED' && !query && <small className="column-note">last {RESOLVED_DAYS} days</small>}
                <span className="column-count">{items.length}</span>
              </div>
              <div className="column-cards">
                {items.length === 0 && (
                  <div className="column-empty">
                    <Inbox />
                    {filtersOn ? 'No incidents match these filters.' : EMPTY_TEXT[status]}
                  </div>
                )}
                {items.map((incident) => (
                  <IncidentCard
                    key={incident.id}
                    incident={incident}
                    now={now}
                    warnPercent={warnBySeverity[incident.severity] ?? 75}
                    flash={flashIds.has(incident.id)}
                    busy={busyId === incident.id}
                    onStatusChange={(s) => void changeStatus(incident, s)}
                  />
                ))}
              </div>
            </section>
          );
        })}
      </div>
    </>
  );
}
