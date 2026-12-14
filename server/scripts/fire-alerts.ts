/**
 * Sends sample SOC alerts to the Aegis webhook, the way a SIEM or EDR tool would.
 *
 *   npm run alerts:fire              send the sample alerts
 *   npm run alerts:fire -- --count 2 send only the first two
 *
 * Uses APP_URL and SEED_WEBHOOK_TOKEN from .env. It also sends one alert with a wrong
 * token to show that the webhook rejects it, and repeats one alert to show that the
 * same alert id never creates a second incident.
 */

const baseUrl = (process.env.WEBHOOK_URL ?? process.env.APP_URL ?? 'http://localhost:8080').replace(/\/$/, '');
const token = process.env.SEED_WEBHOOK_TOKEN;
const url = `${baseUrl}/api/webhooks/alerts`;

const runId = Date.now().toString(36);

const ALERTS = [
  {
    title: 'Multiple failed admin logins followed by success on VPN gateway',
    severity: 'critical',
    client: 'Northwind Bank',
    affectedSystems: ['vpn-gw-01'],
    description: 'SIEM rule 4625-burst: 38 failed logins for "admin" from 185.220.101.7 in 4 minutes, then one success.',
  },
  {
    title: 'EDR: suspicious PowerShell download cradle on finance laptop',
    severity: 'high',
    client: 'Helix Health',
    affectedSystems: ['fin-lt-022'],
    description: 'Encoded PowerShell started from Outlook and fetched a remote script. Process tree quarantined by EDR.',
  },
  {
    title: 'TLS certificate for customer portal expires in 5 days',
    severity: 'low',
    client: 'Orbit Logistics',
    affectedSystems: ['portal.orbit.example'],
    description: 'Uptime monitor certificate check. Renewal needed before the expiry date.',
  },
  {
    title: 'Outbound traffic spike to rare domain from file server',
    severity: 'medium',
    client: 'Helix Health',
    affectedSystems: ['fs-02', 'perimeter-fw'],
    description: 'NetFlow anomaly: 2.1 GB to a domain first seen today.',
  },
].map((a, i) => ({ ...a, alertId: `demo-${runId}-${i + 1}` }));

async function send(body: unknown, withToken: string | undefined) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(withToken ? { authorization: `Bearer ${withToken}` } : {}) },
    body: JSON.stringify(body),
  });
  const json = (await res.json().catch(() => ({}))) as { error?: string; duplicate?: boolean; incident?: { key: string } };
  return { status: res.status, json };
}

async function main() {
  if (!token) {
    console.error('SEED_WEBHOOK_TOKEN is not set. Add it to .env (see .env.example), run "npm run db:seed", then try again.');
    process.exit(1);
  }
  const countArg = process.argv.indexOf('--count');
  const count = countArg > -1 ? Math.max(1, Number(process.argv[countArg + 1]) || ALERTS.length) : ALERTS.length;
  console.log(`Sending ${Math.min(count, ALERTS.length)} sample alerts to ${url}\n`);

  let failed = 0;
  for (const alert of ALERTS.slice(0, count)) {
    const { status, json } = await send(alert, token);
    if (status === 201) console.log(`  created   ${json.incident?.key}  ${alert.title}`);
    else {
      failed++;
      console.log(`  FAILED    HTTP ${status}: ${json.error ?? 'no error message'}`);
    }
  }

  const repeat = await send(ALERTS[0], token);
  console.log(`\n  repeat of the first alert -> HTTP ${repeat.status}${repeat.json.duplicate ? ` (duplicate, still ${repeat.json.incident?.key})` : ''}`);

  const bad = await send(ALERTS[0], 'not-a-real-token');
  console.log(`  alert with a wrong token  -> HTTP ${bad.status} ${bad.status === 401 ? '(rejected, as expected)' : '(NOT rejected: check the server)'}`);

  if (failed > 0 || bad.status !== 401) process.exit(1);
  console.log('\nDone. Open the board to see the new incidents.');
}

main().catch((err: Error & { cause?: { code?: string } }) => {
  if (err.cause?.code === 'ECONNREFUSED') console.error(`Could not reach ${baseUrl}. Is Aegis running?`);
  else console.error(err);
  process.exit(1);
});
