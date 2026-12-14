import { beforeEach, describe, expect, it, vi } from 'vitest';

/*
 * The metrics maths (MTTA, MTTR, SLA compliance) and how notifications are delivered.
 * The database, the live socket and the mail server are fakes.
 */

const db = vi.hoisted(() => ({
  user: { findMany: vi.fn() },
  notification: { create: vi.fn() },
}));
const realtime = vi.hoisted(() => ({ emitTo: vi.fn(), disconnectSession: vi.fn() }));
const mail = vi.hoisted(() => ({ sendMail: vi.fn(), verify: vi.fn() }));

vi.mock('../src/db.js', () => ({ prisma: db }));
vi.mock('../src/realtime/io.js', () => realtime);
vi.mock('nodemailer', () => ({ default: { createTransport: () => mail } }));

const { summarise } = await import('../src/metrics/routes.js');
const { notify } = await import('../src/notifications/service.js');

const t0 = new Date('2026-12-14T08:00:00Z');
const at = (minutes: number) => new Date(t0.getTime() + minutes * 60_000);
// SEV1 targets: acknowledge in 15 minutes, resolve in 4 hours.
const row = (ackAfter: number | null, resolveAfter: number | null) => ({
  createdAt: t0, ackDueAt: at(15), resolveDueAt: at(240), warn: 75,
  acknowledgedAt: ackAfter === null ? null : at(ackAfter),
  resolvedAt: resolveAfter === null ? null : at(resolveAfter),
});

describe('metrics summary', () => {
  it('works out MTTA, MTTR, compliance and breaches', () => {
    const now = at(300); // 5 hours in: open incidents are past their resolve deadline
    const s = summarise([row(10, 120), row(30, null), row(null, null)], now);
    expect(s).toEqual({
      total: 3, resolved: 1, open: 2,
      mttaMinutes: 20, // (10 + 30) / 2, the unacknowledged one is left out
      mttrMinutes: 120,
      ackCompliance: 33, // 1 met, 2 breached
      resolveCompliance: 33, // 1 met, 2 breached
      breaches: 4,
    });
  });

  it('leaves compliance empty while clocks are still running', () => {
    const s = summarise([row(null, null)], at(5));
    expect(s.ackCompliance).toBeNull();
    expect(s.resolveCompliance).toBeNull();
    expect(s.breaches).toBe(0);
  });

  it('handles a period with no incidents', () => {
    expect(summarise([], t0)).toMatchObject({ total: 0, mttaMinutes: null, mttrMinutes: null, ackCompliance: null });
  });
});

describe('notifications', () => {
  const incident = { id: 'inc-1', key: 'INC-0001', title: 'VPN <brute> force' };
  const people = [
    { id: 'u-asha', name: 'Asha Nair', email: 'asha@demo.local' },
    { id: 'u-vikram', name: 'Vikram Shah', email: 'vikram@demo.local' },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    db.user.findMany.mockImplementation(async ({ where }: { where: { id: { in: string[] } } }) => people.filter((p) => where.id.in.includes(p.id)));
    db.notification.create.mockImplementation(async ({ data }: { data: { userId: string } }) => ({ id: `n-${data.userId}`, createdAt: t0 }));
    mail.sendMail.mockResolvedValue({});
  });

  it('saves one notification per person, even if a person is listed twice', async () => {
    await notify({ userIds: ['u-asha', 'u-asha', 'u-vikram'], incident, type: 'SLA_BREACH', message: 'Missed' });
    expect(db.notification.create).toHaveBeenCalledTimes(2);
    expect(realtime.emitTo).toHaveBeenCalledWith('user:u-asha', 'notification', expect.objectContaining({ key: 'INC-0001', type: 'SLA_BREACH' }));
    expect(realtime.emitTo).toHaveBeenCalledWith('user:u-vikram', 'notification', expect.anything());
  });

  it('emails each person with a link and escapes text in the HTML', async () => {
    await notify({ userIds: ['u-asha'], incident, type: 'ASSIGNED', message: 'Assigned <b>you</b>' });
    await vi.waitFor(() => expect(mail.sendMail).toHaveBeenCalledTimes(1));
    const sent = mail.sendMail.mock.calls[0][0];
    expect(sent.to).toBe('Asha Nair <asha@demo.local>');
    expect(sent.subject).toBe('[INC-0001] Assigned to you: VPN <brute> force');
    expect(sent.html).toContain('Assigned &lt;b&gt;you&lt;/b&gt;');
    expect(sent.text).toContain('/incidents/inc-1');
  });

  it('still saves the notification when the mail server is down', async () => {
    mail.sendMail.mockRejectedValue(new Error('ECONNREFUSED'));
    await expect(notify({ userIds: ['u-asha'], incident, type: 'SLA_WARNING', message: 'Close' })).resolves.toBeUndefined();
    expect(db.notification.create).toHaveBeenCalledTimes(1);
  });

  it('does nothing for an empty list', async () => {
    await notify({ userIds: [], incident, type: 'ASSIGNED', message: 'x' });
    expect(db.user.findMany).not.toHaveBeenCalled();
  });
});
