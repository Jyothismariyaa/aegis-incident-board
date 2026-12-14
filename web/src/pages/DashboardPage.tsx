import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertOctagon, ArrowDown, ArrowRight, ArrowUp, ChevronRight, Clock, Flame, ShieldCheck, Siren, Zap,
  type LucideIcon,
} from 'lucide-react';
import { useAuth } from '../lib/auth';
import { useIncidentData } from '../lib/incidents';
import {
  DAY, buckets, change, compliancePer, createdPer, mean, mttaPer, openAt, resolvedPer, startOfDay, sum,
} from '../lib/metrics';
import { incidentClocks } from '../lib/sla';
import { formatDuration, useNow } from '../lib/time';
import type { Incident, Severity } from '../lib/types';
import { STATUS_LABEL } from '../lib/types';
import { AreaChart, Sparkline } from '../components/charts';
import { Avatar } from '../components/Avatar';
import { HeroArt } from '../components/HeroArt';
import { MiniCalendar } from '../components/MiniCalendar';
import { SeverityIcon } from '../components/SeverityIcon';

const SEVERITY_NAME: Record<Severity, string> = { SEV1: 'Critical', SEV2: 'High', SEV3: 'Medium', SEV4: 'Low' };
type Range = '24h' | '7d' | '30d';
const RANGE_LABEL: Record<Range, string> = { '24h': 'Last 24 hours', '7d': 'Last 7 days', '30d': 'Last 30 days' };

/** 87m, or 3.4h for longer spans, so the KPI value stays short. */
function compactMinutes(min: number) {
  return min < 120 ? `${Math.round(min)}m` : `${(min / 60).toFixed(1)}h`;
}

function greeting(now: number) {
  const h = new Date(now).getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

interface Kpi {
  label: string;
  value: string;
  icon: LucideIcon;
  tone: string;
  spark: number[];
  delta: number | null;
  /** True when a rising number is good news (compliance), false when it is bad (incidents, MTTA). */
  upIsGood: boolean;
  deltaUnit?: string;
}

export function DashboardPage() {
  const { user } = useAuth();
  const { incidents, meta, loadError, load, warnBySeverity } = useIncidentData();
  const now = useNow(1000);
  const [range, setRange] = useState<Range>('7d');
  const minute = Math.floor(now / 60_000); // charts only need to change once a minute

  const kpis = useMemo<Kpi[]>(() => {
    if (!incidents) return [];
    const t = minute * 60_000;
    const week = buckets('7d', t);
    const prevWeek = week.map((b) => ({ ...b, start: b.start - 7 * DAY, end: b.end - 7 * DAY }));
    const active = incidents.filter((i) => i.status !== 'RESOLVED').length;
    const openSeries = openAt(incidents, week);
    const created = createdPer(incidents, week);
    const createdPrev = createdPer(incidents, prevWeek);
    const mtta = mttaPer(incidents, week);
    const mttaPrev = mttaPer(incidents, prevWeek);
    const comp = compliancePer(incidents, week);
    const compPrev = compliancePer(incidents, prevWeek);
    const compNow = mean(comp.map((c) => (Number.isFinite(c) ? c : 0)));
    const compBefore = mean(compPrev.map((c) => (Number.isFinite(c) ? c : 0)));
    const mttaNow = mean(mtta);
    return [
      { label: 'Active incidents', value: String(active), icon: Flame, tone: 'blue', spark: openSeries,
        delta: active - (openAt(incidents, prevWeek).at(-1) ?? 0), upIsGood: false, deltaUnit: '' },
      { label: 'Declared, 7 days', value: String(sum(created)), icon: Siren, tone: 'violet', spark: created,
        delta: sum(created) - sum(createdPrev), upIsGood: false, deltaUnit: '' },
      { label: 'Mean time to ack', value: mttaNow ? compactMinutes(mttaNow) : '—', icon: Zap, tone: 'indigo', spark: mtta,
        delta: change(mean(mttaPrev), mttaNow), upIsGood: false },
      { label: 'SLA compliance', value: `${Math.round(compNow)}%`, icon: ShieldCheck, tone: 'green', spark: comp.map((c) => (Number.isFinite(c) ? c : compNow)),
        delta: compBefore ? compNow - compBefore : null, upIsGood: true, deltaUnit: ' pts' },
    ];
  }, [incidents, minute]);

  const chart = useMemo(() => {
    if (!incidents) return null;
    const bs = buckets(range, minute * 60_000);
    return {
      labels: bs.map((b) => b.label),
      series: [
        { name: 'Declared', color: '#6d8bff', values: createdPer(incidents, bs) },
        { name: 'Resolved', color: '#a78bfa', values: resolvedPer(incidents, bs) },
      ],
    };
  }, [incidents, range, minute]);

  if (loadError && !incidents) {
    return (
      <div className="center-msg">
        <AlertOctagon size={30} />
        <p>{loadError}</p>
        <button className="btn" onClick={() => void load()}>Try again</button>
      </div>
    );
  }
  if (!incidents || !meta || !chart) {
    return <div className="center-msg"><div className="spinner" />Loading the dashboard…</div>;
  }

  const warn = (i: Incident) => warnBySeverity[i.severity] ?? 75;
  const active = incidents.filter((i) => i.status !== 'RESOLVED');

  // Next deadline for each open incident: the ack clock until acknowledged, then the resolve clock.
  const upcoming = active
    .map((i) => {
      const c = incidentClocks(i, warn(i), now);
      const clock = c.ack.remainingMs !== null ? c.ack : c.resolve;
      return { incident: i, clock, which: c.ack.remainingMs !== null ? 'Ack' : 'Resolve' };
    })
    .sort((a, b) => (a.clock.remainingMs ?? 0) - (b.clock.remainingMs ?? 0))
    .slice(0, 5);
  const needAttention = upcoming.filter((u) => u.clock.state === 'WARNING' || u.clock.state === 'BREACHED').length;

  // Latest real activity on each incident: declared, acknowledged or resolved.
  const lastActivity = (i: Incident) =>
    Math.max(...[i.createdAt, i.acknowledgedAt, i.resolvedAt].filter(Boolean).map((d) => new Date(d!).getTime()));
  const recent = [...incidents].sort((a, b) => lastActivity(b) - lastActivity(a)).slice(0, 6);
  const clientNames = meta.clients.map((c) => c.name);

  return (
    <div className="dashboard">
      <section className="hero panel">
        <div className="hero-copy">
          <p className="hero-hello">{greeting(now)}, {user?.name.split(' ')[0]} 👋</p>
          <h1>Let’s keep every SLA green today.</h1>
          <p className="hero-sub">
            {needAttention > 0
              ? `${needAttention} ${needAttention === 1 ? 'incident needs' : 'incidents need'} attention before a deadline is missed.`
              : `All clear across ${clientNames.slice(0, -1).join(', ')} and ${clientNames.at(-1)}.`}
          </p>
        </div>
        <HeroArt />
        <blockquote className="hero-quote">
          “Every incident has an owner, a clock and a timeline.”
          <span />
        </blockquote>
      </section>

      <section className="kpis">
        {kpis.map((k) => {
          const Icon = k.icon;
          const good = k.delta === null || k.delta === 0 ? null : (k.delta > 0) === k.upIsGood;
          return (
            <div key={k.label} className="kpi panel">
              <span className={`kpi-icon tone-${k.tone}`}><Icon /></span>
              <div className="kpi-body">
                <span className="kpi-label">{k.label}</span>
                <strong className="kpi-value">{k.value}</strong>
                <span className={`kpi-delta ${good === null ? '' : good ? 'good' : 'bad'}`}>
                  {k.delta === null ? 'No data last week' : k.delta === 0 ? 'Same as last week' : (
                    <>
                      {k.delta >= 0 ? <ArrowUp /> : <ArrowDown />}
                      {Math.abs(Math.round(k.delta))}{k.deltaUnit ?? '%'} <em>vs last week</em>
                    </>
                  )}
                </span>
              </div>
              <Sparkline values={k.spark} color={good === false ? '#f87171' : k.tone === 'green' ? '#34d399' : '#8b9bff'} />
            </div>
          );
        })}
      </section>

      <section className="dash-row">
        <div className="panel chart-panel">
          <div className="panel-head">
            <div>
              <h2>Incident activity</h2>
              <p>Incidents declared vs. resolved over time</p>
            </div>
            <div className="panel-tools">
              {chart.series.map((s) => (
                <span key={s.name} className="legend"><span className="dot" style={{ background: s.color }} />{s.name}</span>
              ))}
              <select aria-label="Time range" value={range} onChange={(e) => setRange(e.target.value as Range)}>
                {(Object.keys(RANGE_LABEL) as Range[]).map((r) => <option key={r} value={r}>{RANGE_LABEL[r]}</option>)}
              </select>
            </div>
          </div>
          <AreaChart labels={chart.labels} series={chart.series} />
        </div>

        <div className="panel list-panel">
          <div className="panel-head">
            <h2>Upcoming deadlines</h2>
            <Link to="/board" className="view-all">View all <ArrowRight /></Link>
          </div>
          {upcoming.length === 0 && <p className="panel-empty">No open incidents. Nothing is due.</p>}
          <ul className="task-list">
            {upcoming.map(({ incident: i, clock, which }) => {
              const over = (clock.remainingMs ?? 0) < 0;
              return (
                <li key={i.id}>
                  <Link to={`/incidents/${i.id}`} className="task-link" title={`${i.key} · ${i.client.name} · ${i.title}`}>
                    <span className={`task-clock text-${clock.state}`} aria-hidden="true"><Clock /></span>
                    <div className="task-text">
                      <strong>{i.title}</strong>
                      <small>
                        {i.key} · <span className={`text-${clock.state}`}>
                          {which} {over ? `overdue ${formatDuration(-(clock.remainingMs ?? 0))}` : `due in ${formatDuration(clock.remainingMs ?? 0)}`}
                        </span>
                      </small>
                    </div>
                    <span className={`prio prio-${i.severity}`}>{SEVERITY_NAME[i.severity]}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      </section>

      <section className="dash-row">
        <div className="panel table-panel">
          <div className="panel-head">
            <h2>Recent incidents</h2>
            <Link to="/board" className="view-all">View all <ArrowRight /></Link>
          </div>
          <div className="table-scroll">
            <table className="table">
              <colgroup><col /><col className="c-status" /><col className="c-sla" /><col className="c-owner" /><col className="c-due" /><col className="c-act" /></colgroup>
              <thead>
                <tr><th>Incident</th><th>Status</th><th>Time to resolve</th><th>Owner</th><th>Resolve by</th><th aria-label="Open" /></tr>
              </thead>
              <tbody>
                {recent.map((i) => {
                  const c = incidentClocks(i, warn(i), now).resolve;
                  const pct = c.remainingMs === null ? 100 : Math.round(c.percent);
                  return (
                    <tr key={i.id}>
                      <td>
                        <div className="cell-main">
                          <span className={`cell-icon sevbg-${i.severity}`}><SeverityIcon severity={i.severity} showLabel={false} /></span>
                          <div><Link to={`/incidents/${i.id}`} className="row-link"><strong>{i.title}</strong></Link><small>{i.key} · {i.client.name}</small></div>
                        </div>
                      </td>
                      <td><span className={`status status-${i.status}`}>{STATUS_LABEL[i.status]}</span></td>
                      <td>
                        <div className="cell-progress">
                          <span className={`text-${c.state}`} title={`${pct}% of the allowed time used`}>
                            {c.remainingMs === null ? (c.state === 'MET' ? 'Met' : 'Missed') : c.remainingMs < 0 ? `${formatDuration(-c.remainingMs)} over` : `${formatDuration(c.remainingMs)} left`}
                          </span>
                          <div className="sla-track"><div className={`sla-fill fill-${c.state}`} style={{ width: `${pct}%` }} /></div>
                        </div>
                      </td>
                      <td>{i.owner ? <span className="owner-cell"><Avatar user={i.owner} size="sm" /><span>{i.owner.name.split(' ')[0]}</span></span> : <span className="muted">Unassigned</span>}</td>
                      <td className="cell-date">{new Date(i.resolveDueAt).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</td>
                      <td><Link to={`/incidents/${i.id}`} className="icon-btn" aria-label={`Open ${i.key}`} title="Open incident"><ChevronRight /></Link></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        <div className="panel cal-panel">
          <div className="panel-head">
            <h2>Calendar</h2>
            <span className="panel-note"><Clock /> {incidents.filter((i) => new Date(i.createdAt).getTime() >= startOfDay(now)).length} today</span>
          </div>
          <MiniCalendar incidents={incidents} now={now} />
        </div>
      </section>
    </div>
  );
}
