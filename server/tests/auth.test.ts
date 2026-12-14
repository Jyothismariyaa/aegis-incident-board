import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

/*
 * Sign-in and sign-out. The key promise: after signing out, a copy of the old
 * session cookie no longer works. The database is a fake kept in memory.
 */

const revoked = new Map<string, Date>();
const db = vi.hoisted(() => ({
  user: { findUnique: vi.fn() },
  revokedSession: { findUnique: vi.fn(), upsert: vi.fn(), deleteMany: vi.fn() },
  $transaction: vi.fn(),
}));
vi.mock('../src/db.js', () => ({ prisma: db }));

const { createApp } = await import('../src/app.js');
const { SESSION_COOKIE } = await import('../src/auth/session.js');
const app = createApp();

let passwordHash = '';
beforeAll(async () => {
  passwordHash = await bcrypt.hash('Demo@1234', 4);
});

beforeEach(() => {
  vi.clearAllMocks();
  revoked.clear();
  db.user.findUnique.mockImplementation(async ({ where }: { where: { email: string } }) =>
    where.email === 'lead@demo.local' ? { id: 'u-lead', name: 'Rahul Menon', email: 'lead@demo.local', role: 'LEAD', passwordHash } : null,
  );
  db.revokedSession.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) => (revoked.has(where.id) ? { id: where.id } : null));
  db.revokedSession.upsert.mockImplementation(async ({ create }: { create: { id: string; expiresAt: Date } }) => {
    revoked.set(create.id, create.expiresAt);
    return create;
  });
  db.revokedSession.deleteMany.mockResolvedValue({ count: 0 });
  db.$transaction.mockImplementation(async (ops: Promise<unknown>[]) => Promise.all(ops));
});

async function signIn() {
  const res = await request(app).post('/api/auth/login').send({ email: 'lead@demo.local', password: 'Demo@1234' });
  expect(res.status).toBe(200);
  const cookie = (res.headers['set-cookie'] as unknown as string[]).find((c) => c.startsWith(`${SESSION_COOKIE}=`))!;
  return cookie.split(';')[0];
}

describe('sessions', () => {
  it('signs in and recognises the session', async () => {
    const cookie = await signIn();
    const me = await request(app).get('/api/auth/me').set('Cookie', cookie);
    expect(me.status).toBe(200);
    expect(me.body.user).toMatchObject({ email: 'lead@demo.local', role: 'LEAD' });
    expect(me.body.user).not.toHaveProperty('passwordHash');
  });

  it('rejects a wrong password with the same message as an unknown email', async () => {
    const wrong = await request(app).post('/api/auth/login').send({ email: 'lead@demo.local', password: 'nope' });
    const unknown = await request(app).post('/api/auth/login').send({ email: 'ghost@demo.local', password: 'nope' });
    expect(wrong.status).toBe(401);
    expect(unknown.body.error).toBe(wrong.body.error);
  });

  it('makes a copied cookie useless after sign-out', async () => {
    const cookie = await signIn();
    const out = await request(app).post('/api/auth/logout').set('Cookie', cookie);
    expect(out.status).toBe(204);
    expect(revoked.size).toBe(1);
    const reuse = await request(app).get('/api/auth/me').set('Cookie', cookie);
    expect(reuse.status).toBe(401);
  });

  it('signing out one session leaves another session of the same person working', async () => {
    const first = await signIn();
    const second = await signIn();
    await request(app).post('/api/auth/logout').set('Cookie', first);
    expect((await request(app).get('/api/auth/me').set('Cookie', second)).status).toBe(200);
  });

  it('rejects a tampered token', async () => {
    const cookie = await signIn();
    const forged = jwt.sign({ sub: 'u-lead', role: 'ADMIN', jti: 'x' }, 'not-the-secret', { expiresIn: '1h' });
    expect((await request(app).get('/api/auth/me').set('Cookie', `${SESSION_COOKIE}=${forged}`)).status).toBe(401);
    expect(cookie).toBeTruthy();
  });

  it('rejects an old-style token without a session id, since it could not be signed out', async () => {
    const legacy = jwt.sign({ sub: 'u-lead', name: 'Rahul Menon', email: 'lead@demo.local', role: 'LEAD' }, process.env.SESSION_SECRET!, { expiresIn: '1h' });
    expect((await request(app).get('/api/auth/me').set('Cookie', `${SESSION_COOKIE}=${legacy}`)).status).toBe(401);
  });
});

describe('security headers over plain http', () => {
  it('does not force https when the app is served over http', async () => {
    const res = await request(app).get('/api/auth/me');
    expect(res.headers['strict-transport-security']).toBeUndefined();
    expect(res.headers['content-security-policy']).not.toContain('upgrade-insecure-requests');
  });
});
