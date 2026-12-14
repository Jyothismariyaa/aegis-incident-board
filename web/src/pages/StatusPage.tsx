import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Database, Mail, Radio, RefreshCw, Timer, XCircle } from 'lucide-react';
import { useConnectionState } from '../lib/socket';
import { formatDateTime, formatDuration, timeAgo, useNow } from '../lib/time';

interface Health {
  status: 'ok' | 'degraded';
  database: string;
  mail: string;
  slaSweeper: { status: string; lastRunAt: string | null; intervalSeconds: number; lastError: string | null };
  liveConnections: number;
  version: string;
  startedAt: string;
  uptimeSeconds: number;
}

function Row({ icon: Icon, name, ok, detail }: { icon: typeof Database; name: string; ok: boolean; detail: string }) {
  return (
    <li className="status-row">
      <span className="kpi-icon"><Icon /></span>
      <div><strong>{name}</strong><small>{detail}</small></div>
      <span className={`status-pill ${ok ? 'ok' : 'bad'}`}>{ok ? <CheckCircle2 /> : <XCircle />}{ok ? 'Working' : 'Problem'}</span>
    </li>
  );
}

/** Health of every part of the system, refreshed every 10 seconds. */
export function StatusPage() {
  const [health, setHealth] = useState<Health | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [checkedAt, setCheckedAt] = useState<string | null>(null);
  const conn = useConnectionState();
  const now = useNow(5000);

  const check = useCallback(async () => {
    try {
      // 503 still carries the details, so read the body either way.
      const res = await fetch('/api/health', { cache: 'no-store' });
      setHealth(await res.json());
      setError(null);
    } catch {
      setError('The server is not answering. It may be restarting or stopped.');
    }
    setCheckedAt(new Date().toISOString());
  }, []);

  useEffect(() => {
    void check();
    const id = setInterval(() => void check(), 10_000);
    return () => clearInterval(id);
  }, [check]);

  const sweeper = health?.slaSweeper;
  return (
    <div className="page narrow">
      <div className="page-title">
        <div>
          <h1>System status</h1>
          <p>Whether every part of Aegis is working. Checked every 10 seconds{checkedAt ? `, last at ${new Date(checkedAt).toLocaleTimeString()}` : ''}.</p>
        </div>
        <button className="btn" onClick={() => void check()}><RefreshCw /> Check now</button>
      </div>

      {health && (
        <div className={`status-banner ${health.status === 'ok' && !error ? 'ok' : 'bad'}`}>
          {health.status === 'ok' && !error ? <CheckCircle2 /> : <XCircle />}
          {health.status === 'ok' && !error ? 'All core systems are working.' : 'Some parts need attention. See below.'}
        </div>
      )}
      {error && <div className="alert alert-error">{error}</div>}

      {health && (
        <ul className="panel status-list">
          <Row icon={Database} name="Database" ok={health.database === 'ok'} detail={health.database === 'ok' ? 'Incidents and timelines are being saved.' : 'Cannot reach PostgreSQL. Check that the database container is running.'} />
          <Row icon={Timer} name="SLA deadline checker" ok={sweeper?.status === 'ok'}
            detail={sweeper?.lastError ? `Last pass failed: ${sweeper.lastError}` : sweeper?.lastRunAt ? `Checks every ${sweeper.intervalSeconds}s. Last pass ${timeAgo(sweeper.lastRunAt, now)}.` : 'Starting up.'} />
          <Row icon={Mail} name="Email" ok={health.mail === 'ok'} detail={health.mail === 'ok' ? 'Notification emails are being delivered to the mail server.' : 'Cannot reach the mail server. In-app notifications still work.'} />
          <Row icon={Radio} name="Live updates (this browser)" ok={conn === 'connected'}
            detail={conn === 'connected' ? `Connected. ${health.liveConnections} live connection${health.liveConnections === 1 ? '' : 's'} on the server.` : 'Reconnecting. Changes will appear when the connection is back.'} />
        </ul>
      )}

      {health && (
        <dl className="panel pad facts status-facts">
          <dt>Version</dt><dd>{health.version}</dd>
          <dt>Server started</dt><dd>{formatDateTime(health.startedAt)}</dd>
          <dt>Running for</dt><dd>{formatDuration(health.uptimeSeconds * 1000)}</dd>
          <dt>Health check for tools</dt><dd><code>GET /api/health</code> (200 when healthy, 503 when the database is down)</dd>
        </dl>
      )}
    </div>
  );
}
