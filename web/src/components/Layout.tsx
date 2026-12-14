import { useEffect, useRef, useState, type FormEvent } from 'react';
import { NavLink, Outlet, useNavigate, useOutletContext } from 'react-router-dom';
import {
  ArrowRight, Bell, ChevronDown, Columns3, LayoutDashboard, LogOut, Moon, Radio, Search, Siren, Sun, WifiOff,
} from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { getSocket, useConnectionState, usePresence } from '../lib/socket';
import { useTheme } from '../lib/theme';
import { timeAgo, useNow } from '../lib/time';
import type { Incident, Meta, Viewer } from '../lib/types';
import { STATUS_LABEL } from '../lib/types';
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

interface Activity { id: string; key: string; text: string; at: string }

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
  const [activity, setActivity] = useState<Activity[]>([]);
  const [unseen, setUnseen] = useState(0);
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

  // A short feed of what changed while this tab was open.
  useEffect(() => {
    const s = getSocket();
    const add = (verb: (i: Incident) => string) => (i: Incident) => {
      setActivity((prev) => [{ id: `${i.id}-${i.updatedAt}`, key: i.key, text: verb(i), at: i.updatedAt }, ...prev].slice(0, 8));
      setUnseen((n) => n + 1);
    };
    const onCreated = add((i) => `${i.severity} declared · ${i.title}`);
    const onUpdated = add((i) => `Moved to ${STATUS_LABEL[i.status]} · ${i.title}`);
    s.on('incident:created', onCreated);
    s.on('incident:updated', onUpdated);
    return () => { s.off('incident:created', onCreated); s.off('incident:updated', onUpdated); };
  }, []);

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
        </nav>

        <div className="live-card">
          <span className={`live-icon conn-${conn}`}><Radio /></span>
          <strong>{CONN_LABEL[conn]}</strong>
          <p>{viewers.length} {viewers.length === 1 ? 'person' : 'people'} online. Changes reach every screen within a second.</p>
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
              <button className="round-btn" aria-label="Live activity" aria-expanded={menu === 'bell'}
                onClick={() => { setMenu(menu === 'bell' ? null : 'bell'); setUnseen(0); }}>
                <Bell />
                {unseen > 0 && <span className="bell-dot" />}
              </button>
              {menu === 'bell' && (
                <div className="menu menu-wide" role="dialog" aria-label="Live activity">
                  <div className="menu-title">Live activity</div>
                  {activity.length === 0 && <p className="menu-empty">Nothing has changed since you opened this page.</p>}
                  {activity.map((a) => (
                    <button key={a.id} className="menu-item" onClick={() => { setMenu(null); navigate(`/board?q=${a.key}`); }}>
                      <span className="menu-key">{a.key}</span>
                      <span className="menu-text">{a.text}</span>
                      <span className="menu-time">{timeAgo(a.at, now)}</span>
                    </button>
                  ))}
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
          onCreated={() => setDeclaring(null)}
        />
      )}
    </div>
  );
}
