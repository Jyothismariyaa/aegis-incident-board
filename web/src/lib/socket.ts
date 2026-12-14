import { useEffect, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import type { Viewer } from './types';

/**
 * One shared live connection per browser tab.
 * Socket.IO reconnects by itself; pages listen for "connect" to re-fetch what they may have missed.
 */
let socket: Socket | null = null;

export function getSocket(): Socket {
  if (!socket) {
    socket = io({ path: '/socket.io', withCredentials: true, reconnectionDelayMax: 5000 });
  }
  return socket;
}

export function disconnectSocket() {
  socket?.disconnect();
  socket = null;
}

export type ConnectionState = 'connected' | 'connecting' | 'offline';

/** Live connection state, for the "Live" / "Reconnecting" indicator. */
export function useConnectionState(): ConnectionState {
  const s = getSocket();
  const [state, setState] = useState<ConnectionState>(s.connected ? 'connected' : 'connecting');
  useEffect(() => {
    const onConnect = () => setState('connected');
    const onDisconnect = () => setState('offline');
    const onAttempt = () => setState('connecting');
    s.on('connect', onConnect);
    s.on('disconnect', onDisconnect);
    s.io.on('reconnect_attempt', onAttempt);
    return () => {
      s.off('connect', onConnect);
      s.off('disconnect', onDisconnect);
      s.io.off('reconnect_attempt', onAttempt);
    };
  }, [s]);
  return state;
}

/** Joins a room (board or one incident) while the component is shown and returns who else is viewing. */
export function usePresence(room: string): Viewer[] {
  const [viewers, setViewers] = useState<Viewer[]>([]);
  useEffect(() => {
    const s = getSocket();
    const join = () => s.emit('view:join', room);
    const onPresence = (msg: { room: string; viewers: Viewer[] }) => {
      if (msg.room === room) setViewers(msg.viewers);
    };
    s.on('presence', onPresence);
    s.on('connect', join); // join again after a reconnect
    if (s.connected) join();
    return () => {
      s.emit('view:leave', room);
      s.off('presence', onPresence);
      s.off('connect', join);
    };
  }, [room]);
  return viewers;
}
