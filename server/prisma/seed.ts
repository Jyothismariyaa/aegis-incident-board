/**
 * Seed data: demo accounts, clients, SLA policies, a webhook token and sample incidents.
 * Safe to run more than once: accounts, clients and policies are upserted,
 * and sample incidents are only added when there are no incidents yet.
 */
import { createHash } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { PrismaClient, type EventType, type IncidentStatus, type Role, type Severity } from '@prisma/client';
import { computeDueDates, warningTime } from '../src/sla/sla.js';

const prisma = new PrismaClient();

export const DEMO_PASSWORD = 'Demo@1234';

const users: { name: string; email: string; role: Role }[] = [
  { name: 'Anita Rao', email: 'admin@demo.local', role: 'ADMIN' },
  { name: 'Rahul Menon', email: 'lead@demo.local', role: 'LEAD' },
  { name: 'Asha Nair', email: 'asha@demo.local', role: 'RESPONDER' },
  { name: 'Vikram Shah', email: 'vikram@demo.local', role: 'RESPONDER' },
];

const clients = ['Northwind Bank', 'Helix Health', 'Orbit Logistics'];

const policies: { severity: Severity; ackMinutes: number; resolveMinutes: number }[] = [
  { severity: 'SEV1', ackMinutes: 15, resolveMinutes: 4 * 60 },
  { severity: 'SEV2', ackMinutes: 30, resolveMinutes: 8 * 60 },
  { severity: 'SEV3', ackMinutes: 2 * 60, resolveMinutes: 24 * 60 },
  { severity: 'SEV4', ackMinutes: 8 * 60, resolveMinutes: 72 * 60 },
];

interface SampleIncident {
  title: string;
  description: string;
  client: string;
  severity: Severity;
  status: IncidentStatus;
  owner?: string; // email
  systems: string[];
  source?: 'MANUAL' | 'WEBHOOK';
  minutesAgo: number;
  ackAfter?: number; // minutes after creation
  resolveAfter?: number;
  notes?: { after: number; by: string; text: string }[];
}

const samples: SampleIncident[] = [
  {
    title: 'Possible credential stuffing on customer login portal',
    description: 'WAF reports 40k failed logins from 300+ IPs in 10 minutes against the retail banking portal.',
    client: 'Northwind Bank', severity: 'SEV1', status: 'MITIGATING', owner: 'asha@demo.local',
    systems: ['retail-portal', 'waf-edge'], source: 'WEBHOOK', minutesAgo: 70, ackAfter: 6,
    notes: [
      { after: 10, by: 'asha@demo.local', text: 'Confirmed attack pattern. Enabling stricter WAF rate limit for /login.' },
      { after: 35, by: 'lead@demo.local', text: 'Client security team informed. Next update in 30 minutes.' },
    ],
  },
  {
    title: 'Ransomware signature detected on file server',
    description: 'EDR flagged encryption activity on FS-02. Host isolated automatically.',
    client: 'Helix Health', severity: 'SEV1', status: 'OPEN', systems: ['fs-02', 'edr'],
    source: 'WEBHOOK', minutesAgo: 9,
  },
  {
    title: 'Suspicious outbound traffic to known C2 domain',
    description: 'Firewall logged repeated DNS lookups to a domain on the threat intel blocklist from a warehouse PC.',
    client: 'Orbit Logistics', severity: 'SEV2', status: 'ACKNOWLEDGED', owner: 'vikram@demo.local',
    systems: ['wh-pc-114', 'perimeter-fw'], source: 'WEBHOOK', minutesAgo: 95, ackAfter: 41,
    notes: [{ after: 50, by: 'vikram@demo.local', text: 'Pulled the PC off the network. Collecting memory image.' }],
  },
  {
    title: 'Phishing email reported by several staff',
    description: 'Six employees reported an invoice email with a credential harvesting link.',
    client: 'Northwind Bank', severity: 'SEV3', status: 'OPEN', systems: ['mail-gateway'],
    minutesAgo: 100,
  },
  {
    title: 'Admin account login from new country',
    description: 'Domain admin signed in from an unusual location outside office hours.',
    client: 'Helix Health', severity: 'SEV2', status: 'RESOLVED', owner: 'asha@demo.local',
    systems: ['active-directory'], minutesAgo: 26 * 60, ackAfter: 12, resolveAfter: 180,
    notes: [{ after: 60, by: 'asha@demo.local', text: 'Confirmed with the admin: travelling for a conference. MFA was used. False positive.' }],
  },
  {
    title: 'Vulnerability scanner found exposed RDP port',
    description: 'External scan shows TCP 3389 open on a branch office router.',
    client: 'Orbit Logistics', severity: 'SEV3', status: 'RESOLVED', owner: 'vikram@demo.local',
    systems: ['branch-router-07'], minutesAgo: 3 * 24 * 60, ackAfter: 95, resolveAfter: 600,
  },
  {
    title: 'Expired TLS certificate on partner API',
    description: 'Partner integrations failing with certificate errors.',
    client: 'Northwind Bank', severity: 'SEV2', status: 'RESOLVED', owner: 'vikram@demo.local',
    systems: ['partner-api'], minutesAgo: 5 * 24 * 60, ackAfter: 45, resolveAfter: 9 * 60,
  },
  {
    title: 'Antivirus definitions out of date on 12 laptops',
    description: 'Endpoint report shows definitions older than 7 days.',
    client: 'Helix Health', severity: 'SEV4', status: 'MITIGATING', owner: 'asha@demo.local',
    systems: ['endpoint-fleet'], minutesAgo: 20 * 60, ackAfter: 120,
  },
];

const MINUTE = 60_000;

/**
 * A month of resolved incidents, so the dashboard charts, calendar and MTTA/MTTR have history to show.
 * Uses a fixed pseudo-random sequence, so every reviewer sees the same data.
 */
const HISTORY_NOTE = 'Investigated and closed by the on-call responder.';

function history(): SampleIncident[] {
  let seed = 42;
  const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const pick = <T,>(list: T[]) => list[Math.floor(rand() * list.length)];
  const titles: [string, string][] = [
    ['Malware beacon blocked on finance laptop', 'endpoint-fleet'],
    ['Impossible-travel sign-in for a privileged user', 'active-directory'],
    ['Spike in 401s on the public API', 'partner-api'],
    ['Port scan from a known bad IP range', 'perimeter-fw'],
    ['Suspicious PowerShell on a build server', 'ci-runner-02'],
    ['Phishing link clicked by two staff', 'mail-gateway'],
    ['Unpatched VPN appliance flagged by scanner', 'vpn-gw'],
    ['Data exfiltration alert on S3 bucket', 'cloud-storage'],
    ['Admin MFA disabled outside change window', 'okta'],
    ['DNS tunnelling pattern from a kiosk', 'branch-router-07'],
    ['Ransomware note found on a shared drive', 'fs-02'],
    ['WAF blocked SQL injection burst', 'waf-edge'],
  ];
  const sevs: Severity[] = ['SEV1', 'SEV2', 'SEV2', 'SEV3', 'SEV3', 'SEV3', 'SEV4'];
  const ackLimit: Record<Severity, number> = { SEV1: 15, SEV2: 30, SEV3: 120, SEV4: 480 };
  const resolveLimit: Record<Severity, number> = { SEV1: 240, SEV2: 480, SEV3: 1440, SEV4: 4320 };
  const list: SampleIncident[] = [];
  for (let i = 0; i < 38; i++) {
    const [title, system] = pick(titles);
    const severity = pick(sevs);
    const late = rand() < 0.15; // about one in seven misses a deadline
    list.push({
      title, description: `${title}. ${HISTORY_NOTE}`,
      client: pick(clients), severity, status: 'RESOLVED', owner: pick(['asha@demo.local', 'vikram@demo.local']),
      systems: [system], source: rand() < 0.6 ? 'WEBHOOK' : 'MANUAL',
      minutesAgo: Math.round((2 + rand() * 28) * 24 * 60),
      ackAfter: Math.max(2, Math.round(ackLimit[severity] * (late ? 1.3 : 0.2 + rand() * 0.6))),
      resolveAfter: Math.round(resolveLimit[severity] * (late ? 1.15 : 0.25 + rand() * 0.6)),
    });
  }
  return list;
}

async function main() {
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);
  const userByEmail = new Map<string, { id: string; name: string }>();
  for (const u of users) {
    const saved = await prisma.user.upsert({
      where: { email: u.email },
      update: { name: u.name, role: u.role },
      create: { ...u, passwordHash },
    });
    userByEmail.set(u.email, saved);
  }

  const clientByName = new Map<string, string>();
  for (const name of clients) {
    const saved = await prisma.client.upsert({ where: { name }, update: {}, create: { name } });
    clientByName.set(name, saved.id);
  }

  for (const p of policies) {
    await prisma.slaPolicy.upsert({ where: { severity: p.severity }, update: {}, create: { ...p, warnPercent: 75 } });
  }
  const policyBySeverity = new Map((await prisma.slaPolicy.findMany()).map((p) => [p.severity, p]));

  const seedToken = process.env.SEED_WEBHOOK_TOKEN;
  if (seedToken) {
    const tokenHash = createHash('sha256').update(seedToken).digest('hex');
    await prisma.webhookToken.upsert({ where: { tokenHash }, update: {}, create: { name: 'Sample alerts (seed)', tokenHash } });
  }

  // Each set is added once: the current incidents when the board is empty, the month of history when it is missing.
  const haveSamples = (await prisma.incident.count()) > 0;
  const haveHistory = (await prisma.incident.count({ where: { description: { endsWith: HISTORY_NOTE } } })) > 0;
  const toInsert = [...(haveSamples ? [] : samples), ...(haveHistory ? [] : history())];
  if (toInsert.length === 0) {
    console.log('Sample incidents and history already exist; nothing was added.');
    return;
  }

  const now = Date.now();
  for (const s of toInsert) {
    const createdAt = new Date(now - s.minutesAgo * MINUTE);
    const policy = policyBySeverity.get(s.severity)!;
    const due = computeDueDates(createdAt, policy);
    const at = (min?: number) => (min === undefined ? null : new Date(createdAt.getTime() + min * MINUTE));
    const acknowledgedAt = at(s.ackAfter ?? s.resolveAfter);
    const resolvedAt = at(s.resolveAfter);
    const owner = s.owner ? userByEmail.get(s.owner)! : null;
    const lead = userByEmail.get('lead@demo.local')!;

    // Markers the SLA checker would have set, so sample data looks like real history.
    const ackStop = acknowledgedAt ?? new Date(now);
    const resolveStop = resolvedAt ?? new Date(now);
    const passed = (t: Date, stop: Date) => (stop.getTime() >= t.getTime() ? t : null);
    const ackWarnedAt = passed(warningTime(createdAt, due.ackDueAt, policy.warnPercent), ackStop);
    const resolveWarnedAt = passed(warningTime(createdAt, due.resolveDueAt, policy.warnPercent), resolveStop);
    const ackBreachedAt = passed(due.ackDueAt, ackStop);
    const resolveBreachedAt = passed(due.resolveDueAt, resolveStop);

    const incident = await prisma.incident.create({
      data: {
        title: s.title, description: s.description, severity: s.severity, status: s.status,
        affectedSystems: s.systems, source: s.source ?? 'MANUAL',
        clientId: clientByName.get(s.client)!, ownerId: owner?.id ?? null,
        createdById: s.source === 'WEBHOOK' ? null : lead.id,
        createdAt, acknowledgedAt, resolvedAt, ...due,
        ackWarnedAt, resolveWarnedAt, ackBreachedAt, resolveBreachedAt,
        summary: s.status === 'RESOLVED' ? s.description : '',
      },
    });

    const events: { type: EventType; actorId: string | null; createdAt: Date; data: object }[] = [
      { type: 'CREATED', actorId: s.source === 'WEBHOOK' ? null : lead.id, createdAt, data: { source: s.source ?? 'MANUAL', severity: s.severity, title: s.title } },
    ];
    if (owner) events.push({ type: 'ASSIGNED', actorId: lead.id, createdAt: new Date(createdAt.getTime() + MINUTE), data: { from: null, to: owner } });
    if (acknowledgedAt) events.push({ type: 'STATUS_CHANGED', actorId: owner?.id ?? lead.id, createdAt: acknowledgedAt, data: { from: 'OPEN', to: 'ACKNOWLEDGED' } });
    if (s.status === 'MITIGATING' || s.status === 'RESOLVED') {
      const t = new Date((acknowledgedAt ?? createdAt).getTime() + 2 * MINUTE);
      events.push({ type: 'STATUS_CHANGED', actorId: owner?.id ?? lead.id, createdAt: t, data: { from: 'ACKNOWLEDGED', to: 'MITIGATING' } });
    }
    if (resolvedAt) events.push({ type: 'STATUS_CHANGED', actorId: owner?.id ?? lead.id, createdAt: resolvedAt, data: { from: 'MITIGATING', to: 'RESOLVED' } });
    for (const n of s.notes ?? []) {
      events.push({ type: 'NOTE', actorId: userByEmail.get(n.by)!.id, createdAt: at(n.after)!, data: { text: n.text } });
    }
    if (ackWarnedAt) events.push({ type: 'SLA_WARNING', actorId: null, createdAt: ackWarnedAt, data: { clock: 'ack', dueAt: due.ackDueAt } });
    if (ackBreachedAt) events.push({ type: 'SLA_BREACH', actorId: null, createdAt: ackBreachedAt, data: { clock: 'ack', dueAt: due.ackDueAt } });
    if (resolveWarnedAt) events.push({ type: 'SLA_WARNING', actorId: null, createdAt: resolveWarnedAt, data: { clock: 'resolve', dueAt: due.resolveDueAt } });
    if (resolveBreachedAt) events.push({ type: 'SLA_BREACH', actorId: null, createdAt: resolveBreachedAt, data: { clock: 'resolve', dueAt: due.resolveDueAt } });

    await prisma.incidentEvent.createMany({
      data: events.map((e) => ({ ...e, incidentId: incident.id })),
    });
  }

  console.log(`Seeded ${users.length} users, ${clients.length} clients, ${policies.length} SLA policies and ${toInsert.length} incidents.`);
  console.log(`Demo password for every account: ${DEMO_PASSWORD}`);
}

main()
  .catch((err) => {
    console.error('Seeding failed:', err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
