import { useEffect, useState, type FormEvent } from 'react';
import { AlertOctagon, Timer, X } from 'lucide-react';
import { api, ApiError, type FieldError } from '../lib/api';
import type { Incident, Meta, Severity } from '../lib/types';
import { SEVERITIES } from '../lib/types';

interface Props {
  meta: Meta;
  onClose: () => void;
  onCreated: (incident: Incident) => void;
}

const SEVERITY_NAME: Record<Severity, string> = { SEV1: 'Critical', SEV2: 'High', SEV3: 'Medium', SEV4: 'Low' };

function minutesText(min: number) {
  return min >= 60 ? `${min / 60} h` : `${min} min`;
}

export function NewIncidentDialog({ meta, onClose, onCreated }: Props) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [clientId, setClientId] = useState('');
  const [severity, setSeverity] = useState<Severity>('SEV3');
  const [ownerId, setOwnerId] = useState('');
  const [systems, setSystems] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldError[]>([]);
  const [busy, setBusy] = useState(false);

  // Escape closes the dialog.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const policy = meta.slaPolicies.find((p) => p.severity === severity);
  const errorFor = (field: string) => fieldErrors.find((f) => f.field === field)?.message;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setFieldErrors([]);
    try {
      const { incident } = await api.post<{ incident: Incident }>('/api/incidents', {
        title,
        description,
        clientId,
        severity,
        ownerId: ownerId || null,
        affectedSystems: systems.split(',').map((s) => s.trim()).filter(Boolean),
      });
      onCreated(incident);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
        setFieldErrors(err.fieldErrors);
      } else {
        setError('Could not create the incident. Try again.');
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form className="dialog" onSubmit={submit} role="dialog" aria-modal="true" aria-labelledby="new-incident-title" noValidate>
        <div className="dialog-head">
          <div>
            <h2 id="new-incident-title">Declare an incident</h2>
            <p>Everyone on the board sees it the moment you create it.</p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <X />
          </button>
        </div>

        <div className="dialog-body">
          {error && (
            <div className="alert alert-error" role="alert">
              <AlertOctagon /> {error}
            </div>
          )}

          <div className={`field${errorFor('title') ? ' has-error' : ''}`}>
            <label htmlFor="ni-title">Title</label>
            <input id="ni-title" value={title} onChange={(e) => setTitle(e.target.value)} autoFocus
              placeholder="What is happening? For example: Suspicious logins on VPN" />
            {errorFor('title') && <div className="field-error">{errorFor('title')}</div>}
          </div>

          <div className="field">
            <label id="ni-severity-label">Severity</label>
            <div className="sev-picker" role="radiogroup" aria-labelledby="ni-severity-label">
              {SEVERITIES.map((s) => (
                <button
                  type="button"
                  key={s}
                  role="radio"
                  aria-checked={severity === s}
                  className={`sev-option ${s}${severity === s ? ' on' : ''}`}
                  onClick={() => setSeverity(s)}
                >
                  <strong>{s}</strong>
                  <small>{SEVERITY_NAME[s]}</small>
                </button>
              ))}
            </div>
            {policy && (
              <div className="field-hint">
                <Timer /> Acknowledge within {minutesText(policy.ackMinutes)}, resolve within {minutesText(policy.resolveMinutes)}
              </div>
            )}
          </div>

          <div className="row">
            <div className={`field${errorFor('clientId') ? ' has-error' : ''}`}>
              <label htmlFor="ni-client">Client</label>
              <select id="ni-client" value={clientId} onChange={(e) => setClientId(e.target.value)}>
                <option value="">Choose a client…</option>
                {meta.clients.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
              {errorFor('clientId') && <div className="field-error">{errorFor('clientId')}</div>}
            </div>
            <div className="field">
              <label htmlFor="ni-owner">Owner</label>
              <select id="ni-owner" value={ownerId} onChange={(e) => setOwnerId(e.target.value)}>
                <option value="">Unassigned</option>
                {meta.users.map((u) => (
                  <option key={u.id} value={u.id}>{u.name}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="field">
            <label htmlFor="ni-systems">Affected systems</label>
            <input id="ni-systems" value={systems} onChange={(e) => setSystems(e.target.value)} placeholder="vpn-gw, auth-server" />
            <div className="field-hint">Separate systems with commas</div>
          </div>

          <div className={`field${errorFor('description') ? ' has-error' : ''}`}>
            <label htmlFor="ni-description">Description</label>
            <textarea id="ni-description" value={description} onChange={(e) => setDescription(e.target.value)}
              placeholder="What was seen, where, and what has been done so far" />
            {errorFor('description') && <div className="field-error">{errorFor('description')}</div>}
          </div>
        </div>

        <div className="dialog-foot">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Declaring…' : 'Declare incident'}
          </button>
        </div>
      </form>
    </div>
  );
}
