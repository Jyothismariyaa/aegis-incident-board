import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionUser } from '../src/auth/session.js';

/*
 * Rules for changes made on the incident page: who may assign whom, who may change
 * severity, what goes into the timeline and who gets notified. The database is a fake.
 */

const db = vi.hoisted(() => ({
  incident: { findUnique: vi.fn(), update: vi.fn() },
  incidentEvent: { create: vi.fn(), createMany: vi.fn() },
  user: { findUnique: vi.fn() },
  slaPolicy: { findUnique: vi.fn() },
  $transaction: vi.fn(),
}));
const service = vi.hoisted(() => ({
  getIncident: vi.fn(),
  broadcastIncident: vi.fn(),
}));
const notifications = vi.hoisted(() => ({ notify: vi.fn() }));

vi.mock('../src/db.js', () => ({ prisma: db }));
vi.mock('../src/incidents/service.js', () => service);
vi.mock('../src/notifications/service.js', () => notifications);

const { assignIncident, updateIncident, addNote } = await import('../src/incidents/actions.js');

const lead: SessionUser = { id: 'u-lead', name: 'Rahul Menon', email: 'lead@demo.local', role: 'LEAD' };
const asha: SessionUser = { id: 'u-asha', name: 'Asha Nair', email: 'asha@demo.local', role: 'RESPONDER' };
const PEOPLE: Record<string, { id: string; name: string }> = {
  'u-lead': { id: 'u-lead', name: 'Rahul Menon' },
  'u-asha': { id: 'u-asha', name: 'Asha Nair' },
  'u-vikram': { id: 'u-vikram', name: 'Vikram Shah' },
};

const created = new Date('2026-12-14T10:00:00Z');
const baseIncident = () => ({
  id: 'inc-1', key: 'INC-0001', title: 'VPN brute force', description: '', summary: '', rootCause: '', lessonsLearned: '',
  affectedSystems: ['vpn-gw-01'], severity: 'SEV2', status: 'OPEN', ownerId: null as string | null,
  createdAt: created, acknowledgedAt: null as Date | null,
});
let incident = baseIncident();

beforeEach(() => {
  vi.clearAllMocks();
  incident = baseIncident();
  db.incident.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) => (where.id === incident.id ? incident : null));
  db.user.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) => PEOPLE[where.id] ?? null);
  db.incident.update.mockResolvedValue({});
  db.incidentEvent.create.mockResolvedValue({ id: 'ev-1' });
  db.incidentEvent.createMany.mockResolvedValue({ count: 1 });
  db.$transaction.mockImplementation(async (ops: Promise<unknown>[]) => Promise.all(ops));
  db.slaPolicy.findUnique.mockImplementation(async ({ where }: { where: { severity: string } }) =>
    ({ SEV1: { severity: 'SEV1', ackMinutes: 15, resolveMinutes: 240, warnPercent: 75 } })[where.severity] ?? null,
  );
  service.getIncident.mockResolvedValue({ id: 'inc-1', key: 'INC-0001', title: 'VPN brute force', severity: 'SEV2', client: { name: 'Northwind Bank' } });
});

const eventTypes = () => [
  ...db.incidentEvent.create.mock.calls.map((c) => c[0].data.type),
  ...db.incidentEvent.createMany.mock.calls.flatMap((c) => c[0].data.map((e: { type: string }) => e.type)),
];

describe('assigning an owner', () => {
  it('lets a responder take an incident, without notifying themselves', async () => {
    await assignIncident('inc-1', asha.id, asha);
    expect(db.incident.update).toHaveBeenCalledWith({ where: { id: 'inc-1' }, data: { ownerId: asha.id } });
    expect(eventTypes()).toEqual(['ASSIGNED']);
    expect(notifications.notify).not.toHaveBeenCalled();
    expect(service.broadcastIncident).toHaveBeenCalledWith('incident:updated', expect.anything());
  });

  it('stops a responder from assigning someone else and writes nothing', async () => {
    await expect(assignIncident('inc-1', 'u-vikram', asha)).rejects.toMatchObject({ status: 403 });
    expect(db.incident.update).not.toHaveBeenCalled();
    expect(eventTypes()).toEqual([]);
  });

  it('lets a lead assign anyone and notifies the new owner', async () => {
    await assignIncident('inc-1', 'u-vikram', lead);
    expect(db.incidentEvent.create.mock.calls[0][0].data.data).toEqual({ from: null, to: PEOPLE['u-vikram'] });
    expect(notifications.notify).toHaveBeenCalledWith(expect.objectContaining({ userIds: ['u-vikram'], type: 'ASSIGNED' }));
  });

  it('records the previous owner when reassigning', async () => {
    incident.ownerId = 'u-asha';
    await assignIncident('inc-1', 'u-vikram', lead);
    expect(db.incidentEvent.create.mock.calls[0][0].data.data).toEqual({ from: PEOPLE['u-asha'], to: PEOPLE['u-vikram'] });
  });

  it('rejects an owner that does not exist', async () => {
    await expect(assignIncident('inc-1', 'u-ghost', lead)).rejects.toMatchObject({ status: 400 });
    expect(db.incident.update).not.toHaveBeenCalled();
  });

  it('does nothing when the owner is already set', async () => {
    incident.ownerId = 'u-vikram';
    await assignIncident('inc-1', 'u-vikram', lead);
    expect(db.incident.update).not.toHaveBeenCalled();
    expect(notifications.notify).not.toHaveBeenCalled();
  });

  it('returns 404 for an unknown incident', async () => {
    await expect(assignIncident('nope', lead.id, lead)).rejects.toMatchObject({ status: 404 });
  });
});

describe('editing an incident', () => {
  it('records a title change with the old and new value', async () => {
    await updateIncident('inc-1', { title: 'VPN brute force from Tor exit nodes' }, asha);
    const [event] = db.incidentEvent.createMany.mock.calls[0][0].data;
    expect(event).toMatchObject({ type: 'FIELD_UPDATED', actorId: asha.id, data: { field: 'title', from: 'VPN brute force', to: 'VPN brute force from Tor exit nodes' } });
  });

  it('writes nothing when nothing changed', async () => {
    await updateIncident('inc-1', { title: 'VPN brute force', affectedSystems: ['vpn-gw-01'] }, lead);
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it('only lets leads and admins change severity', async () => {
    await expect(updateIncident('inc-1', { severity: 'SEV1' }, asha)).rejects.toMatchObject({ status: 403 });
    expect(db.incident.update).not.toHaveBeenCalled();
  });

  it('refuses a severity change on a resolved incident', async () => {
    incident.status = 'RESOLVED';
    await expect(updateIncident('inc-1', { severity: 'SEV1' }, lead)).rejects.toMatchObject({ status: 409 });
  });

  it('recalculates deadlines and restarts running clocks when severity changes', async () => {
    await updateIncident('inc-1', { severity: 'SEV1' }, lead);
    const { data } = db.incident.update.mock.calls[0][0];
    expect(data.severity).toBe('SEV1');
    expect(data.ackDueAt).toEqual(new Date(created.getTime() + 15 * 60_000));
    expect(data.resolveDueAt).toEqual(new Date(created.getTime() + 240 * 60_000));
    expect(data).toMatchObject({ ackWarnedAt: null, ackBreachedAt: null, resolveWarnedAt: null, resolveBreachedAt: null });
    expect(eventTypes()).toEqual(['SEVERITY_CHANGED']);
  });

  it('keeps the acknowledge result once the incident was acknowledged', async () => {
    incident.acknowledgedAt = new Date(created.getTime() + 5 * 60_000);
    await updateIncident('inc-1', { severity: 'SEV1' }, lead);
    expect(db.incident.update.mock.calls[0][0].data).not.toHaveProperty('ackBreachedAt');
  });
});

describe('notes', () => {
  it('adds a note to the timeline and refreshes open screens', async () => {
    await addNote('inc-1', 'Blocked 185.220.101.7 on the firewall', asha);
    expect(db.incidentEvent.create).toHaveBeenCalledWith({
      data: { incidentId: 'inc-1', type: 'NOTE', actorId: asha.id, data: { body: 'Blocked 185.220.101.7 on the firewall' } },
    });
    expect(service.broadcastIncident).toHaveBeenCalled();
  });

  it('returns 404 for an unknown incident', async () => {
    await expect(addNote('nope', 'hello', asha)).rejects.toMatchObject({ status: 404 });
    expect(db.incidentEvent.create).not.toHaveBeenCalled();
  });
});
