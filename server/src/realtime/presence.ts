import type { SessionUser } from '../auth/session.js';

export interface Viewer {
  id: string;
  name: string;
}

/**
 * Who is viewing which room. A person with two tabs open has two sockets,
 * but appears once in the viewer list.
 */
export class PresenceTracker {
  private rooms = new Map<string, Map<string, Viewer>>(); // room -> socketId -> viewer

  add(room: string, socketId: string, user: SessionUser) {
    if (!this.rooms.has(room)) this.rooms.set(room, new Map());
    this.rooms.get(room)!.set(socketId, { id: user.id, name: user.name });
  }

  remove(room: string, socketId: string) {
    const sockets = this.rooms.get(room);
    if (!sockets) return;
    sockets.delete(socketId);
    if (sockets.size === 0) this.rooms.delete(room);
  }

  /** Removes a socket from every room; returns the rooms it was in. */
  removeSocket(socketId: string): string[] {
    const changed: string[] = [];
    for (const [room, sockets] of this.rooms) {
      if (sockets.has(socketId)) {
        this.remove(room, socketId);
        changed.push(room);
      }
    }
    return changed;
  }

  viewers(room: string): Viewer[] {
    const unique = new Map<string, Viewer>();
    for (const viewer of this.rooms.get(room)?.values() ?? []) unique.set(viewer.id, viewer);
    return [...unique.values()].sort((a, b) => a.name.localeCompare(b.name));
  }
}
