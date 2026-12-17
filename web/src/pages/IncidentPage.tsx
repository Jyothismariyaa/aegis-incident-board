import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  AlertOctagon, AlertTriangle, ArrowLeft, Bell, CheckCircle2, FileText, Flag, MessageSquare, Paperclip, Pencil,
  Radio, RefreshCw, Siren, UserRound, X,
} from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { incidentClocks, type ClockView } from '../lib/sla';
import { getSocket, usePresence } from '../lib/socket';
import { formatDateTime, formatDuration, setServerTime, timeAgo, useNow } from '../lib/time';
import { actorName, describeEvent, formatBytes } from '../lib/timeline';
import type { Incident, IncidentEvent, IncidentStatus, Meta, Severity } from '../lib/types';
import { SEVERITIES, STATUSES, STATUS_LABEL } from '../lib/types';
import { Avatar } from '../components/Avatar';
import { SeverityIcon } from '../components/SeverityIcon';

const MAX_UPLOAD_MB = 10;
const ACCEPT = '.png,.jpg,.jpeg,.gif,.webp,.pdf,.txt,.log,.csv,.json,.xml,.eml,.pcap,.pcapng,.zip,.docx,.xlsx,.md';
const SEVERITY_HELP: Record<Severity, string> = { SEV1: 'Critical', SEV2: 'High', SEV3: 'Medium', SEV4: 'Low' };

const EVENT_ICON = {
  CREATED: Siren, STATUS_CHANGED: Flag, ASSIGNED: UserRound, SEVERITY_CHANGED: AlertTriangle, FIELD_UPDATED: Pencil,
  NOTE: MessageSquare, ATTACHMENT: Paperclip, SLA_WARNING: Bell, SLA_BREACH: AlertOctagon,
} as const;

const errorText = (err: unknown, fallback: string) => (err instanceof ApiError ? err.message : fallback);

/** Loads one incident and its timeline, and keeps both live while the page is open. */
function useIncident(id: string) {
  const [incident, setIncident] = useState<Incident | null>(null);
  const [events, setEvents] = useState<IncidentEvent[]>([]);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadEvents = useCallback(async () => {
    const r = await api.get<{ events: IncidentEvent[] }>(`/api/incidents/${id}/events`);
    setEvents(r.events);
  }, [id]);

  const load = useCallback(async () => {
    try {
      const [r, m] = await Promise.all([
        api.get<{ incident: Incident; serverTime: string }>(`/api/incidents/${id}`),
        api.get<Meta>('/api/meta'),
        loadEvents(),
      ]);
      setServerTime(r.serverTime);
      setIncident(r.incident);
      setMeta(m);
      setError(null);
    } catch (err) {
      setError(errorText(err, 'Could not load this incident.'));
    }
  }, [id, loadEvents]);

  useEffect(() => {
    void load();
    const s = getSocket();
    const onUpdate = (i: Incident) => {
      if (i.id !== id) return;
      setIncident((prev) => (prev && new Date(prev.updatedAt) > new Date(i.updatedAt) ? prev : i));
      void loadEvents();
    };
    const onReconnect = () => void load();
    s.on('incident:updated', onUpdate);
    s.io.on('reconnect', onReconnect);
    return () => {
      s.off('incident:updated', onUpdate);
      s.io.off('reconnect', onReconnect);
    };
  }, [id, load, loadEvents]);

  return { incident, setIncident, events, loadEvents, meta, error, reload: load };
}

function ClockCard({ name, clock, dueAt, stoppedAt, stoppedLabel }: { name: string; clock: ClockView; dueAt: string; stoppedAt: string | null; stoppedLabel: string }) {
  const text =
    clock.remainingMs === null
      ? clock.state === 'MET' ? 'Met' : 'Missed'
      : clock.remainingMs < 0 ? `${formatDuration(-clock.remainingMs)} over` : `${formatDuration(clock.remainingMs)} left`;
  const width = clock.remainingMs === null ? 100 : clock.percent;
  return (
    <div className={`clock-card clock-${clock.state}`}>
      <div className="clock-top">
        <span>{name}</span>
        <strong className={`text-${clock.state}`}>{text}</strong>
      </div>
      <div className="sla-track"><div className={`sla-fill fill-${clock.state}`} style={{ width: `${width}%` }} /></div>
      <small>
        Due {formatDateTime(dueAt)}
        {stoppedAt && <> · {stoppedLabel} {formatDateTime(stoppedAt)}</>}
      </small>
    </div>
  );
}

/** A long text block that can be edited in place (description and review fields). */
function EditableText({ label, value, placeholder, hint, hideLabel, onSave }: { label: string; value: string; placeholder: string; hint?: string; hideLabel?: boolean; onSave: (v: string) => Promise<void> }) {
  const [draft, setDraft] = useState(value);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setDraft(value), [value]);
  const dirty = draft.trim() !== value.trim();
  const id = `f-${label.replace(/\s+/g, '-').toLowerCase()}`;

  async function save() {
    setSaving(true);
    setError(null);
    try {
      await onSave(draft.trim());
    } catch (err) {
      setError(errorText(err, 'Could not save.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="field">
      <label htmlFor={id} className={hideLabel ? 'sr-only' : undefined}>{label}</label>
      <textarea id={id} value={draft} placeholder={placeholder} onChange={(e) => setDraft(e.target.value)} rows={3} />
      {hint && !dirty && <div className="field-hint">{hint}</div>}
      {error && <div className="field-error">{error}</div>}
      {dirty && (
        <div className="edit-actions">
          <button className="btn btn-sm btn-primary" disabled={saving} onClick={() => void save()}>{saving ? 'Saving…' : 'Save'}</button>
          <button className="btn btn-sm btn-ghost" disabled={saving} onClick={() => setDraft(value)}>Cancel</button>
        </div>
      )}
    </div>
  );
}

export function IncidentPage() {
  const { id = '' } = useParams();
  const { user } = useAuth();
  const { incident, setIncident, events, loadEvents, meta, error, reload } = useIncident(id);
  const viewers = usePresence(`incident:${id}`);
  const now = useNow(1000);

  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const [systemsDraft, setSystemsDraft] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [caption, setCaption] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const timelineEnd = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (incident) document.title = `${incident.key} · ${incident.title} · Aegis`;
    return () => { document.title = 'Aegis · Incident command'; };
  }, [incident]);

  if (error && !incident) {
    return (
      <div className="center-msg">
        <AlertOctagon size={30} />
        <p>{error}</p>
        <div className="row-gap">
          <button className="btn" onClick={() => void reload()}><RefreshCw /> Try again</button>
          <Link className="btn btn-ghost" to="/board">Back to the board</Link>
        </div>
      </div>
    );
  }
  if (!incident || !meta) return <div className="center-msg"><div className="spinner" />Loading the incident…</div>;

  const manager = user?.role === 'LEAD' || user?.role === 'ADMIN';
  const warn = meta.slaPolicies.find((p) => p.severity === incident.severity)?.warnPercent ?? 75;
  const clocks = incidentClocks(incident, warn, now);
  const others = viewers.filter((v) => v.id !== user?.id);

  /** Runs one change and shows any error at the top of the page. */
  async function run(label: string, fn: () => Promise<void>) {
    setBusy(label);
    setActionError(null);
    try {
      await fn();
    } catch (err) {
      setActionError(errorText(err, 'That change could not be saved. Try again.'));
    } finally {
      setBusy(null);
    }
  }

  const patch = (body: Partial<Incident>) =>
    api.patch<{ incident: Incident }>(`/api/incidents/${id}`, body).then((r) => setIncident(r.incident));
  const setStatus = (status: IncidentStatus) =>
    run('status', () => api.post<{ incident: Incident }>(`/api/incidents/${id}/status`, { status }).then((r) => setIncident(r.incident)));
  const assign = (ownerId: string | null) =>
    run('owner', () => api.post<{ incident: Incident }>(`/api/incidents/${id}/assign`, { ownerId }).then((r) => setIncident(r.incident)));

  async function addNote(e: FormEvent) {
    e.preventDefault();
    if (!note.trim()) return;
    await run('note', async () => {
      await api.post(`/api/incidents/${id}/notes`, { body: note.trim() });
      setNote('');
      await loadEvents();
      timelineEnd.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  }

  async function upload(e: FormEvent) {
    e.preventDefault();
    if (!file) return;
    if (file.size > MAX_UPLOAD_MB * 1024 * 1024) {
      setActionError(`${file.name} is larger than ${MAX_UPLOAD_MB} MB.`);
      return;
    }
    await run('upload', async () => {
      const form = new FormData();
      form.append('file', file);
      if (caption.trim()) form.append('caption', caption.trim());
      await api.upload(`/api/incidents/${id}/attachments`, form);
      setFile(null);
      setCaption('');
      if (fileRef.current) fileRef.current.value = '';
      await loadEvents();
    });
  }

  const systems = incident.affectedSystems;

  return (
    <div className="incident-page">
      <div className="crumbs">
        <Link to="/board"><ArrowLeft /> Incident board</Link>
        <span>/</span>
        <span>{incident.key}</span>
      </div>

      <header className="incident-head panel">
        <div className="incident-head-main">
          <div className="incident-tags">
            <SeverityIcon severity={incident.severity} />
            <span className="card-key">{incident.key}</span>
            <span className={`status status-${incident.status}`}>{STATUS_LABEL[incident.status]}</span>
            {incident.source === 'WEBHOOK' && (
              <span className="source-chip" title={incident.externalId ? `Alert id: ${incident.externalId}` : undefined}><Radio /> From a monitoring alert</span>
            )}
          </div>

          {editingTitle ? (
            <form className="title-edit" onSubmit={(e) => { e.preventDefault(); void run('title', async () => { await patch({ title: titleDraft.trim() }); setEditingTitle(false); }); }}>
              <input value={titleDraft} onChange={(e) => setTitleDraft(e.target.value)} aria-label="Incident title" autoFocus maxLength={200} />
              <button className="btn btn-sm btn-primary" disabled={busy === 'title' || titleDraft.trim().length < 3}>Save</button>
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setEditingTitle(false)}>Cancel</button>
            </form>
          ) : (
            <h1 className="incident-title">
              {incident.title}
              <button className="icon-btn" aria-label="Edit the title" title="Edit the title" onClick={() => { setTitleDraft(incident.title); setEditingTitle(true); }}><Pencil /></button>
            </h1>
          )}
          <p className="incident-sub">
            {incident.client.name} · declared {formatDateTime(incident.createdAt)} ({timeAgo(incident.createdAt, now)})
          </p>
        </div>

        <div className="incident-head-side">
          <div className="presence" aria-label="People viewing this incident">
            <div className="avatars">{viewers.slice(0, 5).map((v) => <Avatar key={v.id} user={v} size="sm" />)}</div>
            <span><span className="live-dot" />{others.length === 0 ? 'Only you are viewing' : `${others.length} other${others.length > 1 ? 's' : ''} viewing`}</span>
          </div>
          <Link className="btn" to={`/incidents/${incident.id}/report`}><FileText /> Post-incident report</Link>
        </div>
      </header>

      {actionError && (
        <div className="alert alert-error" role="alert"><AlertOctagon /> {actionError}
          <button className="icon-btn alert-close" aria-label="Dismiss" onClick={() => setActionError(null)}><X /></button>
        </div>
      )}

      <div className="incident-grid">
        <div className="incident-main">
          <section className="panel pad">
            <div className="panel-head"><div><h2>Description</h2><p>What happened and what is affected.</p></div></div>
            <EditableText label="Description" hideLabel value={incident.description} placeholder="No description yet. Add what was detected and what is affected."
              onSave={(v) => patch({ description: v })} />
          </section>

          <section className="panel pad">
            <div className="panel-head">
              <div><h2>Timeline</h2><p>Every change, note and file, with who did it and when. Updates live.</p></div>
              <span className="panel-note">{events.length} {events.length === 1 ? 'entry' : 'entries'}</span>
            </div>

            <ol className="timeline">
              {events.map((e) => {
                const Icon = EVENT_ICON[e.type] ?? Pencil;
                return (
                  <li key={e.id} className={`tl-item tl-${e.type}`}>
                    <span className="tl-icon"><Icon /></span>
                    <div className="tl-body">
                      <div className="tl-line">
                        <strong>{actorName(e, incident)}</strong> <span>{describeEvent(e)}</span>
                      </div>
                      <time dateTime={e.createdAt} title={formatDateTime(e.createdAt)}>{formatDateTime(e.createdAt)} · {timeAgo(e.createdAt, now)}</time>
                      {e.type === 'NOTE' && <p className="tl-note">{e.data.body}</p>}
                      {e.attachment && (
                        <div className="tl-file">
                          {e.attachment.mimeType.startsWith('image/') && (
                            <a href={`/api/attachments/${e.attachment.id}`} target="_blank" rel="noreferrer">
                              <img src={`/api/attachments/${e.attachment.id}`} alt={e.attachment.originalName} loading="lazy" />
                            </a>
                          )}
                          <a className="file-chip" href={`/api/attachments/${e.attachment.id}`} target="_blank" rel="noreferrer">
                            <Paperclip /> {e.attachment.originalName} <small>{formatBytes(e.attachment.sizeBytes)}</small>
                          </a>
                          {e.data.caption && <p className="tl-note">{e.data.caption}</p>}
                        </div>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
            <div ref={timelineEnd} />

            <form className="composer" onSubmit={addNote}>
              <label htmlFor="note">Add a note</label>
              <textarea id="note" rows={3} value={note} maxLength={5000} onChange={(e) => setNote(e.target.value)}
                placeholder="What did you find or do? For example: blocked 185.220.101.7 on the firewall."
                onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void addNote(e); }} />
              <div className="composer-actions">
                <span className="field-hint">Ctrl + Enter to add</span>
                <button className="btn btn-primary btn-sm" disabled={!note.trim() || busy === 'note'}><MessageSquare /> {busy === 'note' ? 'Adding…' : 'Add note'}</button>
              </div>
            </form>

            <form className="composer upload" onSubmit={upload}>
              <label htmlFor="file">Attach evidence</label>
              <div className="upload-row">
                <input id="file" ref={fileRef} type="file" accept={ACCEPT} onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
                <input aria-label="What is this file? (optional)" placeholder="What is this file? (optional)" value={caption} maxLength={500} onChange={(e) => setCaption(e.target.value)} />
                <button className="btn btn-sm" disabled={!file || busy === 'upload'}><Paperclip /> {busy === 'upload' ? 'Uploading…' : 'Attach'}</button>
              </div>
              <div className="field-hint">Screenshots, logs, PDFs, packet captures or emails, up to {MAX_UPLOAD_MB} MB.</div>
            </form>
          </section>
        </div>

        <aside className="incident-side">
          <section className="panel pad">
            <h2 className="side-title">SLA clocks</h2>
            <ClockCard name="Acknowledge" clock={clocks.ack} dueAt={incident.ackDueAt} stoppedAt={incident.acknowledgedAt} stoppedLabel="acknowledged" />
            <ClockCard name="Resolve" clock={clocks.resolve} dueAt={incident.resolveDueAt} stoppedAt={incident.resolvedAt} stoppedLabel="resolved" />
            <p className="field-hint">Moving the incident out of Open stops the acknowledge clock. Resolving stops both.</p>
          </section>

          <section className="panel pad details">
            <h2 className="side-title">Details</h2>
            <div className="field">
              <label htmlFor="status">Status</label>
              <select id="status" value={incident.status} disabled={busy === 'status'} onChange={(e) => void setStatus(e.target.value as IncidentStatus)}>
                {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
              </select>
            </div>

            <div className="field">
              <label htmlFor="owner">Owner</label>
              {manager ? (
                <select id="owner" value={incident.owner?.id ?? ''} disabled={busy === 'owner'} onChange={(e) => void assign(e.target.value || null)}>
                  <option value="">Unassigned</option>
                  {meta.users.map((u) => <option key={u.id} value={u.id}>{u.name}{u.id === user?.id ? ' (you)' : ''}</option>)}
                </select>
              ) : (
                <div className="owner-row">
                  <Avatar user={incident.owner} size="sm" />
                  <span>{incident.owner ? incident.owner.name : 'Unassigned'}</span>
                  {incident.owner?.id !== user?.id && (
                    <button className="btn btn-sm" disabled={busy === 'owner'} onClick={() => void assign(user!.id)}>Assign to me</button>
                  )}
                </div>
              )}
              <div className="field-hint">The owner gets an email and a notification.</div>
            </div>

            <div className="field">
              <label htmlFor="severity">Severity</label>
              <select id="severity" value={incident.severity} disabled={!manager || incident.status === 'RESOLVED' || busy === 'severity'}
                onChange={(e) => void run('severity', () => patch({ severity: e.target.value as Severity }))}>
                {SEVERITIES.map((s) => <option key={s} value={s}>{s} · {SEVERITY_HELP[s]}</option>)}
              </select>
              <div className="field-hint">
                {!manager ? 'Only team leads and admins can change the severity.' : incident.status === 'RESOLVED' ? 'Reopen the incident to change the severity.' : 'Changing it recalculates the SLA deadlines.'}
              </div>
            </div>

            <div className="field">
              <label htmlFor="systems">Affected systems</label>
              {systemsDraft === null ? (
                <div className="systems">
                  {systems.length === 0 && <span className="muted">None listed</span>}
                  {systems.map((s) => <span key={s} className="pill">{s}</span>)}
                  <button className="btn btn-sm btn-ghost" onClick={() => setSystemsDraft(systems.join(', '))}><Pencil /> Edit</button>
                </div>
              ) : (
                <form onSubmit={(e) => { e.preventDefault(); void run('systems', async () => {
                  await patch({ affectedSystems: systemsDraft.split(',').map((s) => s.trim()).filter(Boolean) });
                  setSystemsDraft(null);
                }); }}>
                  <input id="systems" value={systemsDraft} onChange={(e) => setSystemsDraft(e.target.value)} placeholder="fs-02, vpn-gw-01" autoFocus />
                  <div className="edit-actions">
                    <button className="btn btn-sm btn-primary" disabled={busy === 'systems'}>Save</button>
                    <button type="button" className="btn btn-sm btn-ghost" onClick={() => setSystemsDraft(null)}>Cancel</button>
                  </div>
                  <div className="field-hint">Separate names with commas.</div>
                </form>
              )}
            </div>

            <dl className="facts">
              <dt>Client</dt><dd>{incident.client.name}</dd>
              <dt>Declared</dt><dd>{formatDateTime(incident.createdAt)}</dd>
              <dt>Source</dt><dd>{incident.source === 'WEBHOOK' ? 'Monitoring alert (webhook)' : 'Declared by hand'}</dd>
              {incident.resolvedAt && <><dt>Resolved</dt><dd>{formatDateTime(incident.resolvedAt)}</dd></>}
            </dl>
          </section>

          <section className="panel pad">
            <h2 className="side-title">Post-incident review</h2>
            <p className="field-hint review-hint"><CheckCircle2 /> These answers go into the printable report. Fill them in once the incident is resolved.</p>
            <EditableText label="Summary" value={incident.summary} placeholder="In two or three sentences: what happened and what was the impact?" onSave={(v) => patch({ summary: v })} />
            <EditableText label="Root cause" value={incident.rootCause} placeholder="Why did it happen?" onSave={(v) => patch({ rootCause: v })} />
            <EditableText label="Lessons learned" value={incident.lessonsLearned} placeholder="What will the team change so it does not happen again?" onSave={(v) => patch({ lessonsLearned: v })} />
          </section>
        </aside>
      </div>
    </div>
  );
}
