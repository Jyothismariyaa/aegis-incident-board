export type Role = 'ADMIN' | 'LEAD' | 'RESPONDER';
export type Severity = 'SEV1' | 'SEV2' | 'SEV3' | 'SEV4';
export type IncidentStatus = 'OPEN' | 'ACKNOWLEDGED' | 'MITIGATING' | 'RESOLVED';
export type SlaState = 'MET' | 'ON_TRACK' | 'WARNING' | 'BREACHED';

export interface User {
  id: string;
  name: string;
  email: string;
  role: Role;
}

export interface Incident {
  id: string;
  key: string;
  number: number;
  title: string;
  description: string;
  severity: Severity;
  status: IncidentStatus;
  affectedSystems: string[];
  source: 'MANUAL' | 'WEBHOOK';
  client: { id: string; name: string };
  owner: { id: string; name: string; email: string } | null;
  createdAt: string;
  updatedAt: string;
  acknowledgedAt: string | null;
  resolvedAt: string | null;
  ackDueAt: string;
  resolveDueAt: string;
  ackBreachedAt: string | null;
  resolveBreachedAt: string | null;
  sla: { ack: SlaState; resolve: SlaState };
}

export interface Meta {
  clients: { id: string; name: string }[];
  users: { id: string; name: string; role: Role }[];
  slaPolicies: { severity: Severity; ackMinutes: number; resolveMinutes: number; warnPercent: number }[];
}

export interface Viewer {
  id: string;
  name: string;
}

export const STATUSES: IncidentStatus[] = ['OPEN', 'ACKNOWLEDGED', 'MITIGATING', 'RESOLVED'];
export const SEVERITIES: Severity[] = ['SEV1', 'SEV2', 'SEV3', 'SEV4'];

export const STATUS_LABEL: Record<IncidentStatus, string> = {
  OPEN: 'Open',
  ACKNOWLEDGED: 'Acknowledged',
  MITIGATING: 'Mitigating',
  RESOLVED: 'Resolved',
};
