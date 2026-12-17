import type { Incident, IncidentEvent, IncidentStatus } from './types';
import { STATUS_LABEL } from './types';
import { formatDuration } from './time';

/** Who did a timeline step, in words. */
export function actorName(e: IncidentEvent, incident: Pick<Incident, 'source'>): string {
  if (e.actor) return e.actor.name;
  if (e.type === 'CREATED' && incident.source === 'WEBHOOK') return 'Monitoring alert';
  return 'Aegis';
}

const status = (s: unknown) => STATUS_LABEL[s as IncidentStatus] ?? String(s);
const clockName = (c: unknown) => (c === 'ack' ? 'acknowledge' : 'resolve');
const dueTime = (iso: unknown) =>
  typeof iso === 'string' ? new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }) : '';

/** One plain sentence for each timeline step, used on the incident page and in the report. */
export function describeEvent(e: IncidentEvent): string {
  const d = e.data ?? {};
  switch (e.type) {
    case 'CREATED':
      return `Declared the incident as ${d.severity ?? ''}${d.source === 'WEBHOOK' ? ' from a monitoring alert' : ''}`;
    case 'STATUS_CHANGED':
      return `Changed the status from ${status(d.from)} to ${status(d.to)}`;
    case 'ASSIGNED':
      if (d.to && d.from) return `Reassigned from ${d.from.name} to ${d.to.name}`;
      if (d.to && e.actor && d.to.id === e.actor.id) return 'Took ownership of the incident';
      if (d.to) return `Assigned the incident to ${d.to.name}`;
      return `Removed the owner${d.from ? ` (${d.from.name})` : ''}`;
    case 'SEVERITY_CHANGED':
      return `Changed the severity from ${d.from} to ${d.to}; the SLA deadlines were recalculated`;
    case 'FIELD_UPDATED':
      return d.from !== undefined ? `Changed the ${d.field} from "${d.from || 'empty'}" to "${d.to || 'empty'}"` : `Updated the ${d.field}`;
    case 'NOTE':
      return 'Added a note';
    case 'ATTACHMENT':
      return `Attached ${e.attachment?.originalName ?? 'a file'}`;
    case 'SLA_WARNING':
      return `Warning: the ${clockName(d.clock)} deadline (${dueTime(d.dueAt)}) is close`;
    case 'SLA_BREACH':
      return `Missed the ${clockName(d.clock)} deadline (${dueTime(d.dueAt)})`;
    default:
      return 'Updated the incident';
  }
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

/** Time from declaring to a later moment, in words, or null if it has not happened. */
export function took(incident: Pick<Incident, 'createdAt'>, at: string | null): string | null {
  return at ? formatDuration(new Date(at).getTime() - new Date(incident.createdAt).getTime()) : null;
}
