import { useState, type FormEvent } from 'react';
import { AlertOctagon, ArrowRight } from 'lucide-react';
import { ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { ThemeToggle } from '../components/ThemeToggle';
import { Logo, PRODUCT_NAME } from '../components/Logo';
import { Avatar } from '../components/Avatar';

const DEMO_PASSWORD = 'Demo@1234';
const DEMO_ACCOUNTS = [
  { id: 'lead', name: 'Rahul Menon', email: 'lead@demo.local', role: 'Team lead' },
  { id: 'asha', name: 'Asha Nair', email: 'asha@demo.local', role: 'Responder' },
  { id: 'admin', name: 'Anita Rao', email: 'admin@demo.local', role: 'Admin' },
];

/** Static preview on the sign-in page; the real board is live data. */
const PREVIEW = [
  { sev: 'SEV1', title: 'Ransomware signature on FS-02', client: 'Helix Health', chip: '4m left', tone: 'WARNING' },
  { sev: 'SEV2', title: 'Brute-force on VPN gateway', client: 'Orbit Logistics', chip: 'Acknowledged', tone: 'ON_TRACK' },
  { sev: 'SEV3', title: 'Phishing reported by staff', client: 'Northwind Bank', chip: 'Resolved', tone: 'MET' },
];

export function LoginPage() {
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await login(email, password);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Sign-in failed. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-page">
      <section className="login-art" aria-label={`About ${PRODUCT_NAME}`}>
        <Logo size={34} tagline="Incident command" />

        <div className="login-pitch">
          <h2>Every incident has an owner, a clock and a timeline.</h2>
          <p>One live board for the whole SOC team. Deadlines stay visible, and the post-incident report writes itself.</p>
        </div>

        <div className="preview-card" aria-hidden="true">
          <div className="preview-head">
            <span><span className="live-dot" />Live incidents</span>
            <span className="preview-viewers">3 viewing</span>
          </div>
          {PREVIEW.map((p) => (
            <div key={p.title} className="preview-row">
              <span className={`badge sev-${p.sev}`}>{p.sev}</span>
              <div className="preview-text"><strong>{p.title}</strong><small>{p.client}</small></div>
              <span className={`badge sla-${p.tone}`}>{p.chip}</span>
            </div>
          ))}
        </div>

        <div className="preview-stats" aria-hidden="true">
          <div><strong>12m</strong><span>Mean time to ack</span></div>
          <div><strong>97%</strong><span>SLA compliance</span></div>
          <div><strong>&lt; 2s</strong><span>Live update time</span></div>
        </div>

        <footer className="login-foot">© 2026 {PRODUCT_NAME} · Built for security operations teams</footer>
      </section>

      <div className="login-form-wrap panel">
        <ThemeToggle className="login-theme" />
        <form className="login-card" onSubmit={submit} noValidate>
          <h1>Sign in to {PRODUCT_NAME}</h1>
          <p className="sub">Welcome back. Pick up where your team left off.</p>

          {error && (
            <div className="alert alert-error" role="alert">
              <AlertOctagon /> {error}
            </div>
          )}

          <div className="field">
            <label htmlFor="email">Work email</label>
            <input id="email" type="email" autoComplete="username" placeholder="you@company.com"
              value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
          </div>
          <div className="field">
            <label htmlFor="password">Password</label>
            <input id="password" type="password" autoComplete="current-password" placeholder="Your password"
              value={password} onChange={(e) => setPassword(e.target.value)} />
          </div>
          <button className="btn btn-primary btn-block" type="submit" disabled={busy}>
            {busy ? 'Signing in…' : <>Sign in <ArrowRight /></>}
          </button>

          <div className="divider"><span>or use a demo account</span></div>

          <div className="demo-grid">
            {DEMO_ACCOUNTS.map((a) => (
              <button key={a.email} type="button" className={`demo-card${email === a.email ? ' on' : ''}`}
                onClick={() => { setEmail(a.email); setPassword(DEMO_PASSWORD); }}>
                <Avatar user={{ id: a.id, name: a.name }} size="sm" />
                <strong>{a.role}</strong>
                <small>{a.email}</small>
              </button>
            ))}
          </div>
          <p className="demo-note">Demo accounts use the password <code>{DEMO_PASSWORD}</code>. Click one, then sign in.</p>
        </form>
      </div>
    </div>
  );
}
