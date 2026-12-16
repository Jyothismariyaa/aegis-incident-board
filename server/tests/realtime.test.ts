import { createServer, type Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { io as connect, type Socket } from 'socket.io-client';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionUser } from '../src/auth/session.js';

/*
 * Live updates, tested over a real WebSocket connection on a random local port.
 * Covers: who may connect, who receives which change, who-is-viewing lists,
 * and that signing out cuts the live connection. The database is a fake.
 */

const revoked = new Set<string>();
const db = vi.hoisted(() => ({
  revokedSession: { findUnique: vi.fn(), upsert: vi.fn(), deleteMany: vi.fn() },
  $transaction: vi.fn(),
}));
vi.mock('../src/db.js', () => ({ prisma: db }));

const { createApp } = await import('../src/app.js');
const { SESSION_COOKIE, signSession } = await import('../src/auth/session.js');
const { initRealtime, closeRealtime, emitTo } = await import('../src/realtime/io.js');
const { broadcastIncident } = await import('../src/incidents/service.js');

const lead: SessionUser = { id: 'u-lead', name: 'Rahul Menon', email: 'lead@demo.local', role: 'LEAD' };
const asha: SessionUser = { id: 'u-asha', name: 'Asha Nair', email: 'asha@demo.local', role: 'RESPONDER' };

const INCIDENT_A = 'incaaaaaaaaaaaaaaaaaaaaaa';
const INCIDENT_B = 'incbbbbbbbbbbbbbbbbbbbbbb';

let http: HttpServer;
let url = '';
const app = createApp();
const open: Socket[] = [];

beforeAll(async () => {
  http = createServer(app);
  initRealtime(http);
  await new Promise<void>((resolve) => http.listen(0, '127.0.0.1', resolve));
  url = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await closeRealtime();
  await new Promise<void>((resolve) => http.close(() => resolve()));
});

beforeEach(() => {
  vi.clearAllMocks();
  revoked.clear();
  db.revokedSession.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) => (revoked.has(where.id) ? { id: where.id } : null));
  db.revokedSession.upsert.mockImplementation(async ({ create }: { create: { id: string } }) => {
    revoked.add(create.id);
    return create;
  });
  db.revokedSession.deleteMany.mockResolvedValue({ count: 0 });
  db.$transaction.mockImplementation(async (ops: Promise<unknown>[]) => Promise.all(ops));
});

afterEach(() => {
  for (const s of open.splice(0)) s.disconnect();
});

const cookieFor = (user: SessionUser) => `${SESSION_COOKIE}=${signSession(user)}`;

/** Opens a live connection with the given cookie. Resolves once connected, rejects if refused. */
function client(cookie?: string): Promise<Socket> {
  const socket = connect(url, {
    path: '/socket.io',
    transports: ['websocket'],
    reconnection: false,
    forceNew: true,
    extraHeaders: cookie ? { cookie } : {},
  });
  open.push(socket);
  return new Promise((resolve, reject) => {
    socket.once('connect', () => resolve(socket));
    socket.once('connect_error', (err) => reject(err));
  });
}

/** Waits for one event; fails the test if it does not arrive in time. */
function next<T = unknown>(socket: Socket, event: string, ms = 2000): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`no "${event}" within ${ms}ms`)), ms);
    socket.once(event, (payload: T) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });
}

/** Collects every event of one kind, to check later that something did NOT arrive. */
function collect(socket: Socket, event: string): unknown[] {
  const seen: unknown[] = [];
  socket.on(event, (payload) => seen.push(payload));
  return seen;
}

/** Joins a room and waits for the server to confirm with a viewer list. */
async function join(socket: Socket, room: string) {
  const confirmed = next<{ room: string }>(socket, 'presence');
  socket.emit('view:join', room);
  await confirmed;
}

const settle = () => new Promise((r) => setTimeout(r, 150));

const fakeIncident = (id: string) =>
  ({ id, key: 'INC-0001', title: 'VPN brute force', severity: 'SEV1', status: 'OPEN' }) as unknown as Parameters<typeof broadcastIncident>[1];

describe('who may connect', () => {
  it('refuses a connection with no login cookie', async () => {
    await expect(client()).rejects.toThrow('unauthorized');
  });

  it('refuses a forged cookie', async () => {
    await expect(client(`${SESSION_COOKIE}=not-a-real-token`)).rejects.toThrow('unauthorized');
  });

  it('refuses a session that was already signed out', async () => {
    const cookie = cookieFor(lead);
    await request(app).post('/api/auth/logout').set('Cookie', cookie);
    await expect(client(cookie)).rejects.toThrow('unauthorized');
  });

  it('accepts a signed-in user', async () => {
    const socket = await client(cookieFor(lead));
    expect(socket.connected).toBe(true);
  });
});

describe('who receives which change', () => {
  it('sends a new or changed incident to everyone watching the board', async () => {
    const a = await client(cookieFor(lead));
    const b = await client(cookieFor(asha));
    await join(a, 'board');
    await join(b, 'board');

    const gotA = next<{ id: string }>(a, 'incident:updated');
    const gotB = next<{ id: string }>(b, 'incident:updated');
    broadcastIncident('incident:updated', fakeIncident(INCIDENT_A));

    expect((await gotA).id).toBe(INCIDENT_A);
    expect((await gotB).id).toBe(INCIDENT_A);
  });

  it('sends incident changes only to people viewing that incident', async () => {
    const viewingA = await client(cookieFor(lead));
    const viewingB = await client(cookieFor(asha));
    await join(viewingA, `incident:${INCIDENT_A}`);
    await join(viewingB, `incident:${INCIDENT_B}`);
    const seenByB = collect(viewingB, 'incident:updated');

    const got = next<{ id: string }>(viewingA, 'incident:updated');
    broadcastIncident('incident:updated', fakeIncident(INCIDENT_A));
    expect((await got).id).toBe(INCIDENT_A);
    await settle();
    expect(seenByB).toEqual([]);
  });

  it('sends nothing to a user who is connected but not watching', async () => {
    const idle = await client(cookieFor(asha));
    const seen = collect(idle, 'incident:created');
    broadcastIncident('incident:created', fakeIncident(INCIDENT_A));
    await settle();
    expect(seen).toEqual([]);
  });

  it('delivers a notification only to the person it is for', async () => {
    const leadSocket = await client(cookieFor(lead));
    const ashaSocket = await client(cookieFor(asha));
    const seenByLead = collect(leadSocket, 'notification');

    const got = next<{ title: string }>(ashaSocket, 'notification');
    emitTo(`user:${asha.id}`, 'notification', { title: 'Assigned to you' });
    expect((await got).title).toBe('Assigned to you');
    await settle();
    expect(seenByLead).toEqual([]);
  });

  it('stops sending once a viewer leaves the room', async () => {
    const socket = await client(cookieFor(lead));
    await join(socket, 'board');
    socket.emit('view:leave', 'board');
    await settle();
    const seen = collect(socket, 'incident:updated');
    broadcastIncident('incident:updated', fakeIncident(INCIDENT_A));
    await settle();
    expect(seen).toEqual([]);
  });

  it('ignores requests to join rooms that are not allowed', async () => {
    const socket = await client(cookieFor(asha));
    const seen = collect(socket, 'notification');
    socket.emit('view:join', `user:${lead.id}`); // someone else's notifications
    socket.emit('view:join', 'incident:../../etc');
    await settle();
    emitTo(`user:${lead.id}`, 'notification', { title: 'private' });
    await settle();
    expect(seen).toEqual([]);
  });
});

describe('who is viewing', () => {
  it('lists each viewer once, even with two tabs open, and updates when one leaves', async () => {
    const room = `incident:${INCIDENT_A}`;
    const leadTab1 = await client(cookieFor(lead));
    const leadTab2 = await client(cookieFor(lead));
    const ashaTab = await client(cookieFor(asha));
    await join(leadTab1, room);
    await join(leadTab2, room);

    const withAsha = next<{ viewers: { id: string }[] }>(leadTab1, 'presence');
    ashaTab.emit('view:join', room);
    const list = await withAsha;
    expect(list.viewers.map((v) => v.id).sort()).toEqual([asha.id, lead.id]);

    const afterLeave = next<{ viewers: { id: string }[] }>(leadTab1, 'presence');
    ashaTab.disconnect();
    expect((await afterLeave).viewers.map((v) => v.id)).toEqual([lead.id]);
  });
});

describe('signing out', () => {
  it('cuts the live connection of that session, but not other sessions', async () => {
    const cookie = cookieFor(lead);
    const mine = await client(cookie);
    const other = await client(cookieFor(lead)); // same person, another browser

    const dropped = next<string>(mine, 'disconnect');
    const res = await request(app).post('/api/auth/logout').set('Cookie', cookie);
    expect(res.status).toBeLessThan(300);
    expect(await dropped).toBe('io server disconnect');
    await settle();
    expect(other.connected).toBe(true);
  });
});
