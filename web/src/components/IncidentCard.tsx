import { Link } from 'react-router-dom';
import { Check, Radio, X } from 'lucide-react';
import type { Incident, IncidentStatus } from '../lib/types';
import { STATUSES, STATUS_LABEL } from '../lib/types';
import { incidentClocks } from '../lib/sla';
import { formatDuration } from '../lib/time';
import { Avatar } from './Avatar';
import { SeverityIcon } from './SeverityIcon';
import { SlaMeter } from './SlaMeter';

interface Props {
  incident: Incident;
  now: number;
  warnPercent: number;
  flash: boolean;
  busy: boolean;
  onStatusChange: (status: IncidentStatus) => void;
}

function StatusSelect({ incident, busy, onStatusChange }: Pick<Props, 'incident' | 'busy' | 'onStatusChange'>) {
  return (
    <select aria-label={`Status of ${incident.key}`} value={incident.status} disabled={busy}
      onChange={(e) => onStatusChange(e.target.value as IncidentStatus)}>
      {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
    </select>
  );
}

export function IncidentCard({ incident, now, warnPercent, flash, busy, onStatusChange }: Props) {
  const clocks = incidentClocks(incident, warnPercent, now);
  const active = incident.status !== 'RESOLVED';
  const breached = active && (clocks.ack.state === 'BREACHED' || clocks.resolve.state === 'BREACHED');
  const endedAt = incident.resolvedAt ? new Date(incident.resolvedAt).getTime() : now;
  const age = formatDuration(endedAt - new Date(incident.createdAt).getTime());
  const [firstSystem, ...moreSystems] = incident.affectedSystems;
  const cls = `card sev-card-${incident.severity}${breached ? ' breached' : ''}${flash ? ' flash' : ''}${active ? '' : ' card-done'}`;

  const top = (
    <div className="card-top">
      <SeverityIcon severity={incident.severity} />
      <span className="card-key">{incident.key}</span>
      {incident.source === 'WEBHOOK' && (
        <span className="card-alert" title="Created by a monitoring alert" aria-label="Created by a monitoring alert"><Radio /></span>
      )}
      <span className="card-age" title={`Declared ${new Date(incident.createdAt).toLocaleString()}`}>
        {incident.resolvedAt ? `took ${age}` : age}
      </span>
    </div>
  );

  // Resolved work only needs the outcome, so its card stays short.
  if (!active) {
    const met = (ok: boolean, name: string) => (
      <span className={`met ${ok ? 'ok' : 'bad'}`} title={`${name} SLA ${ok ? 'met' : 'missed'}`}>
        {ok ? <Check /> : <X />}{name}
      </span>
    );
    return (
      <article className={cls} data-testid={`card-${incident.key}`}>
        {top}
        <Link to={`/incidents/${incident.id}`} className="card-title">{incident.title}</Link>
        <div className="card-foot">
          {met(clocks.ack.state === 'MET', 'Ack')}
          {met(clocks.resolve.state === 'MET', 'Resolve')}
          <span className="spacer" />
          <StatusSelect incident={incident} busy={busy} onStatusChange={onStatusChange} />
          <Avatar user={incident.owner} size="sm" />
        </div>
      </article>
    );
  }

  return (
    <article className={cls} data-testid={`card-${incident.key}`}>
      {top}
      <Link to={`/incidents/${incident.id}`} className="card-title">{incident.title}</Link>
      <div className="card-meta">
        <span>{incident.client.name}</span>
        {firstSystem && (
          <span title={incident.affectedSystems.join(', ')}>
            {firstSystem}{moreSystems.length > 0 && ` +${moreSystems.length}`}
          </span>
        )}
      </div>
      <SlaMeter ack={clocks.ack} resolve={clocks.resolve} ackDueAt={incident.ackDueAt} resolveDueAt={incident.resolveDueAt} />
      <div className="card-foot">
        <StatusSelect incident={incident} busy={busy} onStatusChange={onStatusChange} />
        <span className="card-owner" title={incident.owner ? `Owner: ${incident.owner.name}` : 'No owner yet'}>
          <span>{incident.owner ? incident.owner.name.split(' ')[0] : 'Unassigned'}</span>
          {incident.owner && <Avatar user={incident.owner} size="sm" />}
        </span>
      </div>
    </article>
  );
}
