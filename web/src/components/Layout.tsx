import { useEffect, useRef, useState, type FormEvent } from 'react';
import { NavLink, Outlet, useNavigate, useOutletContext } from 'react-router-dom';
import {
  Activity, AlertOctagon, ArrowRight, BarChart3, Bell, ChevronDown, Columns3, KeyRound, LayoutDashboard, LogOut, Moon,
  Radio, Search, Siren, Sun, TriangleAlert, UserRound, WifiOff,
} from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { getSocket, useConnectionState, usePresence } from '../lib/socket';
import { useTheme } from '../lib/theme';
import { timeAgo, useNow } from '../lib/time';
import type { AppNotification, Meta, Viewer } from '../lib/types';
import { Avatar } from './Avatar';
import { NewIncidentDialog } from './NewIncidentDialog';
import { Logo } from './Logo';

const ROLE_LABEL = { ADMIN: 'Admin', LEAD: 'Team lead', RESPONDER: 'Responder' } as const;
const CONN_LABEL = { connected: 'Live updates on', connecting: 'Connecting…', offline: 'Reconnecting…' } as const;
const IS_MAC = /Mac|iPhone|iPad/.test(navigator.platform);

export interface ShellContext {
  viewers: Viewer[];
  declare: () => void;
}
export const useShell = () => useOutletContext<ShellContext>();

const NOTIF_ICON = { ASSIGNED: UserRound, SLA_WARNING: TriangleAlert, SLA_BREACH: AlertOctagon } as const;
const NOTIF_LABEL = { ASSIGNED: 'Assigned to you', SLA_WARNING: 'Deadline close', SLA_BREACH: 'Deadline missed' } as const;

export function Layout() {
  const { user, logout } = useAuth();
  const conn = useConnectionState();
  // Joined once here, so every page receives live incident events and presence.
  const viewers = usePresence('board');
  const [theme, toggleTheme] = useTheme();
  const navigate = useNavigate();
  const now = useNow(30_000);

  const [declaring, setDeclaring] = useState<Meta | null>(null);
  const [menu, setMenu] = useState<'bell' | 'user' | null>(null);
  const [notes, setNotes] = useState<AppNotification[]>([]);
  const [unread, setUnread] = useState(0);
  const [query, setQuery] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);

  // Ctrl/Cmd + K jumps to search; Escape closes menus.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchRef.current?.focus();
      }
      if (e.key === 'Escape') setMenu(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Notifications for the bell: loaded once, then pushed live over the socket.
  useEffect(() => {
    const s = getSocket();
    const load = () =>
      api.get<{ unread: number; notifications: AppNotification[] }>('/api/notifications')
        .then((r) => { setNotes(r.notifications); setUnread(r.unread); })
        .catch(() => { /* the bell simply stays as it was; the page itself shows connection problems */ });
    const onNotification = (n: AppNotification) => {
      setNotes((prev) => [n, ...prev.filter((p) => p.id !== n.id)].slice(0, 30));
      setUnread((u) => u + 1);
    };
    void load();
    s.on('notification', onNotification);
    s.io.on('reconnect', load);
    return () => { s.off('notification', onNotification); s.io.off('reconnect', load); };
  }, []);

  async function openNotification(n: AppNotification) {
    setMenu(null);
    if (!n.readAt) {
      setNotes((prev) => prev.map((p) => (p.id === n.id ? { ...p, readAt: new Date().toISOString() } : p)));
      setUnread((u) => Math.max(0, u - 1));
      void api.post(`/api/notifications/${n.id}/read`).catch(() => undefined);
    }
    navigate(`/incidents/${n.incidentId}`);
  }

  async function markAllRead() {
    setNotes((prev) => prev.map((p) => ({ ...p, readAt: p.readAt ?? new Date().toISOString() })));
    setUnread(0);
    await api.post('/api/notifications/read-all').catch(() => undefined);
  }

  async function declare() {
    setDeclaring(await api.get<Meta>('/api/meta'));
  }

  function submitSearch(e: FormEvent) {
    e.preventDefault();
    navigate(query.trim() ? `/board?q=${encodeURIComponent(query.trim())}` : '/board');
  }

  return (
    <div className="shell">
      <aside className="sidebar panel">
        <div className="brand"><Logo size={32} /></div>

        <nav className="side-nav" aria-label="Main">
          <NavLink to="/" end><LayoutDashboard /> <span>Dashboard</span></NavLink>
          <NavLink to="/board"><Columns3 /> <span>Incident board</span></NavLink>
          <NavLink to="/metrics"><BarChart3 /> <span>Metrics</span></NavLink>
          <NavLink to="/status"><Activity /> <span>System status</span></NavLink>
          {user?.role === 'ADMIN' && <NavLink to="/settings/webhooks"><KeyRound /> <span>Webhook tokens</span></NavLink>}
        </nav>

        <div className="live-card">
          <span className={`live-icon conn-${conn}`}><Radio /></span>
          <strong>{CONN_LABEL[conn]}</strong>
          <p>
            {conn === 'connected'
              ? `${viewers.length} ${viewers.length === 1 ? 'person' : 'people'} online. Changes reach every screen within a second.`
              : 'Cannot reach the server right now. The page catches up by itself when the connection is back.'}
          </p>
          <div className="avatars">{viewers.slice(0, 5).map((v) => <Avatar key={v.id} user={v} size="sm" />)}</div>
          <button className="btn btn-light btn-block" onClick={() => void declare()}>
            Declare incident <ArrowRight />
          </button>
        </div>
      </aside>

      <div className="content">
        <header className="topbar">
          <form className="top-search" onSubmit={submitSearch} role="search">
            <Search />
            <input ref={searchRef} aria-label="Search incidents" placeholder="Search incidents, INC numbers or systems…"
              value={query} onChange={(e) => setQuery(e.target.value)} />
            <kbd>{IS_MAC ? '⌘' : 'Ctrl'} K</kbd>
          </form>

          <div className="top-actions">
            <button className="btn btn-primary top-declare" onClick={() => void declare()}>
              <Siren /> <span>Declare incident</span>
            </button>
            <button className="round-btn" onClick={toggleTheme} title="Switch theme"
              aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}>
              {theme === 'dark' ? <Sun /> : <Moon />}
            </button>

            <div className="menu-wrap">
              <button className="round-btn" aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'} aria-expanded={menu === 'bell'}
                title="Notifications" onClick={() => setMenu(menu === 'bell' ? null : 'bell')}>
                <Bell />
                {unread > 0 && <span className="bell-count">{unread > 9 ? '9+' : unread}</span>}
              </button>
              {menu === 'bell' && (
                <div className="menu menu-wide" role="dialog" aria-label="Notifications">
                  <div className="menu-head">
                    <span className="menu-title">Notifications</span>
                    {unread > 0 && <button className="link-btn" onClick={() => void markAllRead()}>Mark all as read</button>}
                  </div>
                  {notes.length === 0 && (
                    <p className="menu-empty">Nothing yet. You are notified here and by email when an incident is assigned to you or a deadline you own is close or missed.</p>
                  )}
                  <div className="notif-list">
                    {notes.map((n) => {
                      const Icon = NOTIF_ICON[n.type];
                      return (
                        <button key={n.id} className={`notif${n.readAt ? '' : ' unread'}`} onClick={() => void openNotification(n)}>
                          <span className={`notif-icon notif-${n.type}`}><Icon /></span>
                          <span className="notif-body">
                            <span className="notif-text">{n.message}</span>
                            <span className="notif-time">{NOTIF_LABEL[n.type]} · {timeAgo(n.createdAt, now)}</span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {user && (
              <div className="menu-wrap">
                <button className="user-chip" aria-expanded={menu === 'user'} aria-label="Your account"
                  onClick={() => setMenu(menu === 'user' ? null : 'user')}>
                  <span className={`user-avatar conn-${conn}`}><Avatar user={user} /></span>
                  <span className="user-text"><strong>{user.name.split(' ')[0]}</strong><small>{ROLE_LABEL[user.role]}</small></span>
                  <ChevronDown className="chev" />
                </button>
                {menu === 'user' && (
                  <div className="menu menu-account">
                    <div className="account-head">
                      <Avatar user={user} />
                      <div>
                        <strong>{user.name}</strong>
                        <small>{user.email}</small>
                      </div>
                      <span className="role-badge">{ROLE_LABEL[user.role]}</span>
                    </div>
                    <button className="menu-item" onClick={toggleTheme}>
                      {theme === 'dark' ? <Sun /> : <Moon />} {theme === 'dark' ? 'Light theme' : 'Dark theme'}
                    </button>
                    <button className="menu-item danger" onClick={() => void logout()}><LogOut /> Sign out</button>
                  </div>
                )}
              </div>
            )}
          </div>
        </header>

        {conn === 'offline' && (
          <div className="banner banner-warn" role="alert">
            <WifiOff size={17} />
            Live updates are paused while we reconnect. Everything refreshes automatically when the connection is back.
          </div>
        )}
        {menu && <div className="menu-backdrop" onClick={() => setMenu(null)} />}

        <main className="main">
          <Outlet context={{ viewers, declare: () => void declare() } satisfies ShellContext} />
        </main>
      </div>

      {declaring && (
        <NewIncidentDialog
          meta={declaring}
          onClose={() => setDeclaring(null)}
          onCreated={(incident) => { setDeclaring(null); navigate(`/incidents/${incident.id}`); }}
        />
      )}
    </div>
  );
}
