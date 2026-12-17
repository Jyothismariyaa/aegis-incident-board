import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AlertOctagon, ArrowLeft, Printer } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { formatDateTime, formatDuration } from '../lib/time';
import { actorName, describeEvent, formatBytes, took } from '../lib/timeline';
import type { Incident, IncidentEvent, Meta } from '../lib/types';
import { STATUS_LABEL } from '../lib/types';
import { Logo } from '../components/Logo';

const SEVERITY_NAME = { SEV1: 'Critical', SEV2: 'High', SEV3: 'Medium', SEV4: 'Low' } as const;

function minutesText(min: number) {
  return min >= 60 ? `${min / 60 >= 24 ? `${Math.round(min / 60 / 24)} days` : `${+(min / 60).toFixed(1)} hours`}` : `${min} minutes`;
}

/** The summary the report starts with. Built from stored facts, so it is never out of date. */
function generatedSummary(i: Incident, events: IncidentEvent[]): string {
  const parts: string[] = [];
  parts.push(`${i.key} was a ${i.severity} (${SEVERITY_NAME[i.severity].toLowerCase()}) incident for ${i.client.name}, ${i.source === 'WEBHOOK' ? 'raised automatically by a monitoring alert' : 'declared by the team'} on ${formatDateTime(i.createdAt)}.`);
  const ack = took(i, i.acknowledgedAt);
  if (ack) parts.push(`It was acknowledged after ${ack}${i.sla.ack === 'MET' ? ', within' : ', outside'} the acknowledge SLA.`);
  else if (!i.resolvedAt) parts.push('It has not been acknowledged yet.');
  const res = took(i, i.resolvedAt);
  if (res) parts.push(`It was resolved after ${res}${i.sla.resolve === 'MET' ? ', within' : ', outside'} the resolve SLA.`);
  else parts.push(`It is still ${STATUS_LABEL[i.status].toLowerCase()}.`);
  const notes = events.filter((e) => e.type === 'NOTE').length;
  const files = events.filter((e) => e.type === 'ATTACHMENT').length;
  parts.push(`The timeline has ${events.length} ${events.length === 1 ? 'entry' : 'entries'}, including ${notes} note${notes === 1 ? '' : 's'} and ${files} attachment${files === 1 ? '' : 's'}.`);
  return parts.join(' ');
}

function Section({ title, text, empty }: { title: string; text: string; empty: string }) {
  return (
    <section className="report-section">
      <h2>{title}</h2>
      {text ? <p className="report-text">{text}</p> : <p className="report-empty">{empty}</p>}
    </section>
  );
}

export function ReportPage() {
  const { id = '' } = useParams();
  const [data, setData] = useState<{ incident: Incident; events: IncidentEvent[]; meta: Meta } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      api.get<{ incident: Incident }>(`/api/incidents/${id}`),
      api.get<{ events: IncidentEvent[] }>(`/api/incidents/${id}/events`),
      api.get<Meta>('/api/meta'),
    ])
      .then(([a, b, meta]) => setData({ incident: a.incident, events: b.events, meta }))
      .catch((err) => setError(err instanceof ApiError ? err.message : 'Could not load the report.'));
  }, [id]);

  useEffect(() => {
    if (data) document.title = `Post-incident report ${data.incident.key} · Aegis`;
    return () => { document.title = 'Aegis · Incident command'; };
  }, [data]);

  if (error) return <div className="center-msg"><AlertOctagon size={30} /><p>{error}</p><Link className="btn" to="/board">Back to the board</Link></div>;
  if (!data) return <div className="center-msg"><div className="spinner" />Preparing the report…</div>;

  const { incident: i, events, meta } = data;
  const policy = meta.slaPolicies.find((p) => p.severity === i.severity);
  const ackTook = took(i, i.acknowledgedAt);
  const resTook = took(i, i.resolvedAt);
  const slaText = (state: string, tookText: string | null) =>
    state === 'MET' ? `Met${tookText ? ` (${tookText})` : ''}` : state === 'BREACHED' ? `Missed${tookText ? ` (${tookText})` : ''}` : 'Still running';
  const attachments = events.filter((e) => e.attachment);

  return (
    <div className="report-page">
      <div className="report-toolbar no-print">
        <Link to={`/incidents/${i.id}`} className="btn btn-ghost"><ArrowLeft /> Back to {i.key}</Link>
        <div className="row-gap">
          {i.status !== 'RESOLVED' && <span className="report-draft">Draft: the incident is not resolved yet</span>}
          <button className="btn btn-primary" onClick={() => window.print()}><Printer /> Print or save as PDF</button>
        </div>
      </div>

      <article className="report panel">
        <header className="report-head">
          <Logo size={30} tagline="Post-incident report" />
          <div className="report-meta">
            <span>Generated {formatDateTime(new Date().toISOString())}</span>
            <span>{i.key}</span>
          </div>
        </header>

        <h1 className="report-title">{i.title}</h1>

        <dl className="report-facts">
          <div><dt>Severity</dt><dd>{i.severity} · {SEVERITY_NAME[i.severity]}</dd></div>
          <div><dt>Client</dt><dd>{i.client.name}</dd></div>
          <div><dt>Owner</dt><dd>{i.owner?.name ?? 'Unassigned'}</dd></div>
          <div><dt>Status</dt><dd>{STATUS_LABEL[i.status]}</dd></div>
          <div><dt>Declared</dt><dd>{formatDateTime(i.createdAt)}</dd></div>
          <div><dt>Source</dt><dd>{i.source === 'WEBHOOK' ? 'Monitoring alert' : 'Declared by hand'}</dd></div>
          <div><dt>Acknowledged</dt><dd>{i.acknowledgedAt ? formatDateTime(i.acknowledgedAt) : 'Not yet'}</dd></div>
          <div><dt>Resolved</dt><dd>{i.resolvedAt ? formatDateTime(i.resolvedAt) : 'Not yet'}</dd></div>
          <div>
            <dt>Acknowledge SLA{policy ? ` (${minutesText(policy.ackMinutes)})` : ''}</dt>
            <dd className={`text-${i.sla.ack}`}>{slaText(i.sla.ack, ackTook)}</dd>
          </div>
          <div>
            <dt>Resolve SLA{policy ? ` (${minutesText(policy.resolveMinutes)})` : ''}</dt>
            <dd className={`text-${i.sla.resolve}`}>{slaText(i.sla.resolve, resTook)}</dd>
          </div>
          <div><dt>Time to acknowledge</dt><dd>{ackTook ?? '—'}</dd></div>
          <div><dt>Time to resolve</dt><dd>{resTook ?? `${formatDuration(Date.now() - new Date(i.createdAt).getTime())} so far`}</dd></div>
        </dl>

        <section className="report-section">
          <h2>Summary</h2>
          <p className="report-text">{i.summary || generatedSummary(i, events)}</p>
          {!i.summary && <p className="report-note no-print">Written automatically from the timeline. Add your own summary on the incident page to replace it.</p>}
        </section>

        <Section title="Description" text={i.description} empty="No description was recorded." />

        <section className="report-section">
          <h2>Affected systems</h2>
          {i.affectedSystems.length ? <p className="report-text">{i.affectedSystems.join(', ')}</p> : <p className="report-empty">None recorded.</p>}
        </section>

        <Section title="Root cause" text={i.rootCause} empty="Not recorded yet. Add it in the post-incident review on the incident page." />
        <Section title="Lessons learned" text={i.lessonsLearned} empty="Not recorded yet. Add it in the post-incident review on the incident page." />

        <section className="report-section">
          <h2>Timeline</h2>
          <table className="report-table">
            <thead><tr><th>Time</th><th>Who</th><th>What happened</th></tr></thead>
            <tbody>
              {events.map((e) => (
                <tr key={e.id}>
                  <td className="nowrap">{formatDateTime(e.createdAt)}</td>
                  <td className="nowrap">{actorName(e, i)}</td>
                  <td>
                    {describeEvent(e)}
                    {e.type === 'NOTE' && <div className="report-quote">{e.data.body}</div>}
                    {e.data?.caption && <div className="report-quote">{e.data.caption}</div>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        {attachments.length > 0 && (
          <section className="report-section">
            <h2>Evidence</h2>
            <ul className="report-files">
              {attachments.map((e) => (
                <li key={e.id}>{e.attachment!.originalName} ({formatBytes(e.attachment!.sizeBytes)}), added by {actorName(e, i)} on {formatDateTime(e.createdAt)}</li>
              ))}
            </ul>
          </section>
        )}

        <footer className="report-foot">Aegis incident command · {i.key} · {i.client.name}</footer>
      </article>
    </div>
  );
}
