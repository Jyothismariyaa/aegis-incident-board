import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { AlertOctagon, Check, Copy, KeyRound, Plus, Trash2 } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { formatDateTime } from '../lib/time';

interface Token {
  id: string;
  name: string;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
}

function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" className="btn btn-sm" onClick={() => { void navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1500); }}>
      {done ? <Check /> : <Copy />} {done ? 'Copied' : 'Copy'}
    </button>
  );
}

/** Admins create and revoke the tokens that monitoring tools use to send alerts. */
export function WebhooksPage() {
  const [tokens, setTokens] = useState<Token[] | null>(null);
  const [name, setName] = useState('');
  const [secret, setSecret] = useState<{ name: string; value: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const endpoint = `${window.location.origin}/api/webhooks/alerts`;

  const load = useCallback(() => {
    api.get<{ tokens: Token[] }>('/api/webhooks/tokens')
      .then((r) => setTokens(r.tokens))
      .catch((err) => setError(err instanceof ApiError ? err.message : 'Could not load the tokens.'));
  }, []);
  useEffect(load, [load]);

  async function create(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await api.post<{ token: Token; secret: string }>('/api/webhooks/tokens', { name: name.trim() });
      setSecret({ name: r.token.name, value: r.secret });
      setName('');
      load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not create the token.');
    } finally {
      setBusy(false);
    }
  }

  async function revoke(t: Token) {
    if (!window.confirm(`Revoke "${t.name}"? Alerts sent with it will be rejected from now on. This cannot be undone.`)) return;
    try {
      await api.delete(`/api/webhooks/tokens/${t.id}`);
      load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not revoke the token.');
    }
  }

  const example = `curl -X POST ${endpoint} \\
  -H "Authorization: Bearer ${secret?.value ?? '<your token>'}" \\
  -H "Content-Type: application/json" \\
  -d '{"title":"Brute force on VPN","severity":"critical","client":"Northwind Bank","affectedSystems":["vpn-gw-01"],"alertId":"siem-123"}'`;

  return (
    <div className="page narrow">
      <div className="page-title">
        <div>
          <h1>Webhook tokens</h1>
          <p>Monitoring tools (SIEM, EDR, uptime checks) send alerts to Aegis with one of these tokens. Each valid alert becomes an incident on the live board.</p>
        </div>
      </div>

      {error && <div className="alert alert-error" role="alert"><AlertOctagon /> {error}</div>}

      {secret && (
        <div className="panel pad secret-box" role="status">
          <h2><KeyRound /> Copy the token for “{secret.name}” now</h2>
          <p>For safety Aegis stores only a fingerprint of it, so it cannot be shown again. If it is lost, revoke it and create a new one.</p>
          <div className="secret-row"><code>{secret.value}</code><CopyButton text={secret.value} /></div>
          <button className="btn btn-sm btn-ghost" onClick={() => setSecret(null)}>I have saved it</button>
        </div>
      )}

      <section className="panel pad">
        <h2>Create a token</h2>
        <form className="inline-form" onSubmit={create}>
          <input aria-label="Token name" placeholder="Name it after the tool, for example Splunk SIEM" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
          <button className="btn btn-primary" disabled={busy || name.trim().length < 2}><Plus /> Create token</button>
        </form>
      </section>

      <section className="panel pad">
        <h2>Tokens</h2>
        {tokens === null ? <p className="panel-empty">Loading…</p> : tokens.length === 0 ? <p className="panel-empty">No tokens yet. Create one above.</p> : (
          <div className="table-scroll">
            <table className="table data-table">
              <thead><tr><th>Name</th><th>Created</th><th>Last used</th><th>Status</th><th aria-label="Actions" /></tr></thead>
              <tbody>
                {tokens.map((t) => (
                  <tr key={t.id}>
                    <td><strong>{t.name}</strong></td>
                    <td>{formatDateTime(t.createdAt)}</td>
                    <td>{t.lastUsedAt ? formatDateTime(t.lastUsedAt) : <span className="muted">Never</span>}</td>
                    <td>{t.revokedAt ? <span className="badge sla-BREACHED">Revoked</span> : <span className="badge sla-MET">Active</span>}</td>
                    <td className="num">{!t.revokedAt && <button className="btn btn-sm btn-ghost danger-text" onClick={() => void revoke(t)}><Trash2 /> Revoke</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="panel pad">
        <h2>How to send an alert</h2>
        <p className="muted">Send a POST request with the token. Severity accepts SEV1–SEV4, P1–P4 or critical, high, medium, low. The client must match a client name in Aegis. The same <code>alertId</code> never creates two incidents.</p>
        <pre className="code-block">{example}</pre>
        <div className="row-gap"><CopyButton text={example} /><span className="muted">Wrong or revoked tokens get HTTP 401 and create nothing.</span></div>
      </section>
    </div>
  );
}
