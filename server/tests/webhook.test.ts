import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/*
 * Webhook authentication tests. The database and the incident service are replaced
 * with fakes, so these tests check the HTTP rules on their own: which requests are
 * rejected, and what a valid alert turns into.
 */

const db = vi.hoisted(() => ({
  webhookToken: { findUnique: vi.fn(), update: vi.fn() },
  client: { findFirst: vi.fn() },
  incident: { findUnique: vi.fn(), findUniqueOrThrow: vi.fn() },
}));
const service = vi.hoisted(() => ({
  createIncident: vi.fn(),
  getIncident: vi.fn(),
}));

vi.mock('../src/db.js', () => ({ prisma: db }));
vi.mock('../src/incidents/service.js', () => service);

const { createApp } = await import('../src/app.js');
const { hashToken } = await import('../src/webhooks/tokens.js');

const app = createApp();
const GOOD_TOKEN = 'aeg_valid-token-for-tests';
const client = { id: 'client-1', name: 'Northwind Bank' };
const alert = { title: 'Brute force on VPN gateway', severity: 'critical', client: 'northwind bank', affectedSystems: ['vpn-gw-01'] };

beforeEach(() => {
  vi.clearAllMocks();
  db.webhookToken.findUnique.mockImplementation(async ({ where }: { where: { tokenHash: string } }) =>
    where.tokenHash === hashToken(GOOD_TOKEN) ? { id: 'tok-1', name: 'SIEM', revokedAt: null } : null,
  );
  db.webhookToken.update.mockResolvedValue({});
  db.client.findFirst.mockResolvedValue(client);
  db.incident.findUnique.mockResolvedValue(null);
  service.createIncident.mockImplementation(async (input: { title: string }) => ({ id: 'inc-1', key: 'INC-0042', ...input }));
  service.getIncident.mockResolvedValue({ id: 'inc-9', key: 'INC-0009' });
});

const post = (body: unknown) => request(app).post('/api/webhooks/alerts').send(body as object);

describe('POST /api/webhooks/alerts', () => {
  it('rejects a call without a token and creates nothing', async () => {
    const res = await post(alert);
    expect(res.status).toBe(401);
    expect(service.createIncident).not.toHaveBeenCalled();
  });

  it('rejects a wrong token and creates nothing', async () => {
    const res = await post(alert).set('Authorization', 'Bearer not-the-token');
    expect(res.status).toBe(401);
    expect(service.createIncident).not.toHaveBeenCalled();
  });

  it('rejects a revoked token', async () => {
    db.webhookToken.findUnique.mockResolvedValue({ id: 'tok-1', name: 'SIEM', revokedAt: new Date() });
    const res = await post(alert).set('Authorization', `Bearer ${GOOD_TOKEN}`);
    expect(res.status).toBe(401);
    expect(service.createIncident).not.toHaveBeenCalled();
  });

  it('looks tokens up by hash, never by the plain value', async () => {
    await post(alert).set('Authorization', `Bearer ${GOOD_TOKEN}`);
    const where = db.webhookToken.findUnique.mock.calls[0][0].where;
    expect(where).toEqual({ tokenHash: hashToken(GOOD_TOKEN) });
    expect(JSON.stringify(where)).not.toContain(GOOD_TOKEN);
  });

  it('creates a webhook incident from a valid alert', async () => {
    const res = await post(alert).set('Authorization', `Bearer ${GOOD_TOKEN}`);
    expect(res.status).toBe(201);
    expect(res.body.incident.key).toBe('INC-0042');
    expect(service.createIncident).toHaveBeenCalledWith(
      expect.objectContaining({ title: alert.title, severity: 'SEV1', clientId: client.id, affectedSystems: ['vpn-gw-01'] }),
      null,
      'WEBHOOK',
    );
  });

  it('also accepts the token in the X-Webhook-Token header', async () => {
    const res = await post(alert).set('X-Webhook-Token', GOOD_TOKEN);
    expect(res.status).toBe(201);
  });

  it('returns 400 with field details for an invalid alert', async () => {
    const res = await post({ title: 'x', severity: 'urgent' }).set('Authorization', `Bearer ${GOOD_TOKEN}`);
    expect(res.status).toBe(400);
    const fields = res.body.details.map((d: { field: string }) => d.field);
    expect(fields).toEqual(expect.arrayContaining(['title', 'severity', 'client']));
    expect(service.createIncident).not.toHaveBeenCalled();
  });

  it('returns 422 for a client that does not exist', async () => {
    db.client.findFirst.mockResolvedValue(null);
    const res = await post(alert).set('Authorization', `Bearer ${GOOD_TOKEN}`);
    expect(res.status).toBe(422);
    expect(service.createIncident).not.toHaveBeenCalled();
  });

  it('does not create a second incident for an alert id it has already seen', async () => {
    db.incident.findUnique.mockResolvedValue({ id: 'inc-9' });
    const res = await post({ ...alert, alertId: 'siem-123' }).set('Authorization', `Bearer ${GOOD_TOKEN}`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ duplicate: true, incident: { key: 'INC-0009' } });
    expect(service.createIncident).not.toHaveBeenCalled();
  });
});

describe('webhook token management', () => {
  it('needs a signed-in admin', async () => {
    expect((await request(app).get('/api/webhooks/tokens')).status).toBe(401);
    expect((await request(app).post('/api/webhooks/tokens').send({ name: 'SIEM' })).status).toBe(401);
  });
});
