import { useEffect, useState } from 'react';
import { AlertOctagon, Clock, Gauge, ShieldCheck, Timer, TriangleAlert } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import type { Severity } from '../lib/types';

interface Summary {
  total: number;
  resolved: number;
  open: number;
  mttaMinutes: number | null;
  mttrMinutes: number | null;
  ackCompliance: number | null;
  resolveCompliance: number | null;
  breaches: number;
}
interface MetricsResponse {
  days: number;
  overall: Summary;
  bySeverity: (Summary & { severity: Severity; targetAckMinutes: number; targetResolveMinutes: number })[];
  byClient: (Summary & { client: { id: string; name: string } })[];
}

const SEVERITY_NAME = { SEV1: 'Critical', SEV2: 'High', SEV3: 'Medium', SEV4: 'Low' } as const;

/** 45m, 3.2h, 2.5d */
export function minutes(m: number | null): string {
  if (m === null) return '—';
  if (m < 60) return `${Math.round(m)}m`;
  if (m < 60 * 24) return `${+(m / 60).toFixed(1)}h`;
  return `${+(m / 60 / 24).toFixed(1)}d`;
}
const pct = (v: number | null) => (v === null ? '—' : `${v}%`);
const tone = (v: number | null) => (v === null ? '' : v >= 90 ? 'text-MET' : v >= 70 ? 'text-WARNING' : 'text-BREACHED');
/** Green when the average is inside the target, red when it is over. */
const vsTarget = (actual: number | null, target: number) => (actual === null ? '' : actual <= target ? 'text-MET' : 'text-BREACHED');

export function MetricsPage() {
  const [days, setDays] = useState(30);
  const [data, setData] = useState<MetricsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setError(null);
    api.get<MetricsResponse>(`/api/metrics?days=${days}`)
      .then(setData)
      .catch((err) => setError(err instanceof ApiError ? err.message : 'Could not load the metrics.'));
  }, [days]);

  const o = data?.overall;
  const cards = o
    ? [
        { icon: Timer, label: 'Mean time to acknowledge (MTTA)', value: minutes(o.mttaMinutes), note: 'From declared to someone picking it up' },
        { icon: Clock, label: 'Mean time to resolve (MTTR)', value: minutes(o.mttrMinutes), note: `Across ${o.resolved} resolved incidents` },
        { icon: ShieldCheck, label: 'Acknowledged in time', value: pct(o.ackCompliance), note: 'Share that met the acknowledge SLA', cls: tone(o.ackCompliance) },
        { icon: Gauge, label: 'Resolved in time', value: pct(o.resolveCompliance), note: 'Share that met the resolve SLA', cls: tone(o.resolveCompliance) },
        { icon: TriangleAlert, label: 'SLA breaches', value: String(o.breaches), note: `${o.total} incidents declared, ${o.open} still open` },
      ]
    : [];

  return (
    <div className="page">
      <div className="page-title">
        <div>
          <h1>Metrics</h1>
          <p>How fast the team responds, and how often it keeps the SLA promise, for incidents declared in the period.</p>
        </div>
        <div className="segmented" role="group" aria-label="Period">
          {[7, 30, 90].map((d) => (
            <button key={d} className={days === d ? 'on' : ''} aria-pressed={days === d} onClick={() => setDays(d)}>Last {d} days</button>
          ))}
        </div>
      </div>

      {error && <div className="alert alert-error" role="alert"><AlertOctagon /> {error}</div>}
      {!data && !error && <div className="center-msg"><div className="spinner" />Calculating…</div>}

      {data && o && (
        <>
          {o.total === 0 && <div className="alert alert-info">No incidents were declared in the last {days} days, so there is nothing to measure yet.</div>}

          <section className="metric-cards">
            {cards.map((c) => (
              <div key={c.label} className="panel metric-card">
                <span className="kpi-icon"><c.icon /></span>
                <span className="metric-label">{c.label}</span>
                <strong className={`metric-value ${c.cls ?? ''}`}>{c.value}</strong>
                <small>{c.note}</small>
              </div>
            ))}
          </section>

          <section className="panel pad">
            <div className="panel-head">
              <div><h2>By severity</h2><p>Averages compared with the SLA target for each severity. Green is inside the target, red is over it.</p></div>
            </div>
            <div className="table-scroll">
              <table className="table data-table">
                <thead>
                  <tr>
                    <th>Severity</th><th className="num">Incidents</th>
                    <th className="num">MTTA</th><th className="num">Ack target</th><th className="num">Ack in time</th>
                    <th className="num">MTTR</th><th className="num">Resolve target</th><th className="num">Resolved in time</th>
                  </tr>
                </thead>
                <tbody>
                  {data.bySeverity.map((s) => (
                    <tr key={s.severity}>
                      <td><span className={`badge sev-${s.severity}`}>{s.severity}</span> <span className="muted">{SEVERITY_NAME[s.severity]}</span></td>
                      <td className="num">{s.total}</td>
                      <td className={`num ${vsTarget(s.mttaMinutes, s.targetAckMinutes)}`}>{minutes(s.mttaMinutes)}</td>
                      <td className="num muted">{minutes(s.targetAckMinutes)}</td>
                      <td className={`num ${tone(s.ackCompliance)}`}>{pct(s.ackCompliance)}</td>
                      <td className={`num ${vsTarget(s.mttrMinutes, s.targetResolveMinutes)}`}>{minutes(s.mttrMinutes)}</td>
                      <td className="num muted">{minutes(s.targetResolveMinutes)}</td>
                      <td className={`num ${tone(s.resolveCompliance)}`}>{pct(s.resolveCompliance)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="panel pad">
            <div className="panel-head"><div><h2>By client</h2><p>Which clients had the most incidents, and how quickly they were handled.</p></div></div>
            {data.byClient.length === 0 ? (
              <p className="panel-empty">No incidents in this period.</p>
            ) : (
              <div className="table-scroll">
                <table className="table data-table">
                  <thead>
                    <tr><th>Client</th><th className="num">Incidents</th><th className="num">Open</th><th className="num">MTTA</th><th className="num">MTTR</th><th className="num">Ack in time</th><th className="num">Resolved in time</th><th className="num">Breaches</th></tr>
                  </thead>
                  <tbody>
                    {data.byClient.map((c) => (
                      <tr key={c.client.id}>
                        <td><strong>{c.client.name}</strong></td>
                        <td className="num">{c.total}</td>
                        <td className="num">{c.open}</td>
                        <td className="num">{minutes(c.mttaMinutes)}</td>
                        <td className="num">{minutes(c.mttrMinutes)}</td>
                        <td className={`num ${tone(c.ackCompliance)}`}>{pct(c.ackCompliance)}</td>
                        <td className={`num ${tone(c.resolveCompliance)}`}>{pct(c.resolveCompliance)}</td>
                        <td className="num">{c.breaches}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
