import type { Server as HttpServer } from 'node:http';
import { parseCookie } from 'cookie';
import { Server, type Socket } from 'socket.io';
import { logger } from '../logger.js';
import { SESSION_COOKIE, readSession, type SessionUser } from '../auth/session.js';
import { PresenceTracker } from './presence.js';

/**
 * Live updates over Socket.IO (WebSocket).
 * Rooms:
 *   board          everyone looking at the board
 *   incident:<id>  everyone looking at one incident
 *   user:<id>      one person's notifications
 */

let io: Server | null = null;
export const presence = new PresenceTracker();

const isValidRoom = (room: unknown): room is string =>
  typeof room === 'string' && (room === 'board' || /^incident:[a-z0-9]{10,40}$/.test(room));

export function initRealtime(httpServer: HttpServer): Server {
  io = new Server(httpServer, { path: '/socket.io', serveClient: false });

  // Only signed-in users may connect: the login cookie is checked on the handshake.
  io.use((socket, next) => {
    const cookies = parseCookie(socket.handshake.headers.cookie ?? '');
    readSession(cookies[SESSION_COOKIE])
      .then((session) => {
        if (!session) return next(new Error('unauthorized'));
        socket.data.user = session.user;
        socket.data.sessionId = session.sessionId;
        next();
      })
      .catch(() => next(new Error('unavailable')));
  });

  io.on('connection', (socket: Socket) => {
    const user = socket.data.user as SessionUser;
    socket.join(`user:${user.id}`);
    logger.debug({ userId: user.id, socketId: socket.id }, 'Socket connected');

    socket.on('view:join', (room: unknown) => {
      if (!isValidRoom(room)) return;
      socket.join(room);
      presence.add(room, socket.id, user);
      broadcastPresence(room);
    });

    socket.on('view:leave', (room: unknown) => {
      if (!isValidRoom(room)) return;
      socket.leave(room);
      presence.remove(room, socket.id);
      broadcastPresence(room);
    });

    socket.on('disconnect', () => {
      for (const room of presence.removeSocket(socket.id)) broadcastPresence(room);
      logger.debug({ userId: user.id, socketId: socket.id }, 'Socket disconnected');
    });
  });

  return io;
}

function broadcastPresence(room: string) {
  io?.to(room).emit('presence', { room, viewers: presence.viewers(room) });
}

/** Sends an event to one room. Safe to call before the socket server starts (does nothing). */
export function emitTo(room: string, event: string, payload: unknown) {
  io?.to(room).emit(event, payload);
}

export function connectedSocketCount(): number {
  return io?.engine.clientsCount ?? 0;
}

export async function closeRealtime() {
  await io?.close();
  io = null;
}

/** Closes the live connections that belong to a signed-out session. */
export function disconnectSession(sessionId: string): void {
  if (!io) return;
  for (const socket of io.sockets.sockets.values()) {
    if (socket.data.sessionId === sessionId) socket.disconnect(true);
  }
}
