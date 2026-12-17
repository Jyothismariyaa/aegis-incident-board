# Aegis: incident command board

Aegis is a real-time incident management board for a security operations team. Incidents come in from people or from monitoring tools. Each one gets an owner, two SLA deadlines (acknowledge and resolve), a live timeline, and a printable post-incident report.

Built as the Cehpoint Full-Stack Developer Intern project, 14 to 18 December 2026.

## What it does

| Feature | Where to see it |
| --- | --- |
| Board with four columns (Open, Acknowledged, Mitigating, Resolved). Every open screen updates within a second. | **Incident board** |
| Two SLA countdowns per incident. They turn amber near the deadline and red when it is missed. | Cards, incident page |
| A background checker records each warning and breach once, even across restarts, and notifies the owner. | Timeline, bell, email |
| Incident page: owner, status, severity, affected systems, notes, file evidence, full timeline. | Click any card |
| Post-incident report you can print or save as PDF. | **Post-incident report** button |
| Monitoring tools can open incidents through a webhook with a secret token. Repeated alerts are ignored. | `npm run alerts:fire`, **Webhook tokens** (admin) |
| Response metrics: mean time to acknowledge and resolve, SLA compliance by severity and client. | **Metrics** |
| Health of the database, SLA checker, email and live connection. | **System status**, `GET /api/health` |
| Roles: Admin, Team lead and Responder. Responders can only take incidents for themselves. | Sign in as each demo user |

### SLA targets

| Severity | Acknowledge within | Resolve within |
| --- | --- | --- |
| SEV1 Critical | 15 minutes | 4 hours |
| SEV2 High | 30 minutes | 8 hours |
| SEV3 Medium | 2 hours | 1 day |
| SEV4 Low | 8 hours | 3 days |

A warning is raised at 75% of the allowed time. The acknowledge clock stops when the incident leaves **Open**. The resolve clock stops at **Resolved**.

## Requirements

- Docker Desktop (for PostgreSQL and the Mailpit test inbox)
- Node.js 20 or newer, for local development only

## Quick start with Docker (one command)

```powershell
copy .env.example .env
docker compose --profile app up -d --build
```

Open http://localhost:8080. The first start builds the image, applies the database migrations and loads demo data. On a typical laptop this takes 5 to 10 minutes; later starts take seconds.

The test email inbox is at http://localhost:8025.

## Local development

```powershell
copy .env.example .env
docker compose up -d
npm install
npm run db:migrate
npm run db:seed
npm run dev
```

- Web app: http://localhost:5180 (hot reload)
- API: http://localhost:8080
- Mail inbox: http://localhost:8025

## Demo accounts

Every demo account uses the password `Demo@1234`. These exist only in your local demo database.

| Email | Role |
| --- | --- |
| admin@demo.local | Admin: everything, plus webhook tokens |
| lead@demo.local | Team lead: assign anyone, change severity |
| asha@demo.local | Responder |
| vikram@demo.local | Responder |

## Try it in five minutes

1. Sign in as **lead@demo.local** and open the **Incident board**.
2. Open a second browser window as **asha@demo.local**. Change an incident's status in one window and watch the other update.
3. Run `npm run alerts:fire` (needs `npm install` first; with Docker only, use the `curl.exe` example below instead). New incidents from "monitoring" appear on the board. One repeated alert is ignored and one bad token is refused.
4. Click a card. Assign an owner, add a note, attach a file. Each action appears in the timeline.
5. Open the bell. Assignments and SLA warnings show up there and in http://localhost:8025.
6. Resolve the incident, fill in the post-incident review, then click **Post-incident report** and **Print or save as PDF**.
7. Look at **Metrics** and **System status**.

## Sending alerts from another tool

```powershell
curl.exe -X POST http://localhost:8080/api/webhooks/alerts `
  -H "Authorization: Bearer <token>" -H "Content-Type: application/json" `
  -d '{\"alertId\":\"siem-123\",\"title\":\"Brute force on VPN\",\"severity\":\"critical\",\"client\":\"Northwind Bank\"}'
```

- Severity accepts `SEV1` to `SEV4`, `P1` to `P4`, or `critical`, `high`, `medium`, `low`.
- `client` must match an existing client name. Case does not matter.
- Sending the same `alertId` again returns `{"duplicate": true}` and creates nothing.
- Admins create and revoke tokens under **Webhook tokens**. The token is shown once and stored only as a hash.

## Configuration

All settings live in `.env`. `.env.example` lists every setting with comments. The important ones:

| Setting | Meaning |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection |
| `SESSION_SECRET` | Signs login sessions. Use a long random string. |
| `APP_URL` | Address used in email links |
| `SMTP_HOST`, `SMTP_PORT`, `MAIL_FROM` | Outgoing email (Mailpit by default) |
| `SLA_SWEEP_SECONDS` | How often the SLA checker runs (default 15) |
| `UPLOAD_DIR` | Where attachments are stored (default `./uploads`) |
| `MAIL_UI_PORT`, `MAIL_SMTP_PORT` | Ports for the test inbox on your computer (default 8025 and 1025) |
| `SEED_DEMO_DATA` | Docker only. Set to `false` to skip demo data. |

## Tests

```powershell
npm test
npm run typecheck
```

The 68 tests cover:

- SLA rules: deadlines, warnings, breaches, stopped clocks, severity changes
- The webhook: token checks, validation, unknown clients, duplicates
- Incident changes: who may assign whom, who may change severity, what goes into the timeline
- Sign-in and sign-out: a copied cookie stops working after sign-out
- Metrics maths and notification delivery, including when the mail server is down
- Live updates over a real WebSocket: only signed-in users connect, each change reaches only the people watching it, the who-is-viewing list, and sign-out cutting the connection

## Building the release zip

```powershell
npm run release
```

This writes `release/aegis-incident-board-<version>.zip` with the committed source, README, CHANGELOG and Docker files. It refuses to run with uncommitted changes, so the zip always matches a commit. `.env`, `node_modules` and uploads are never included.

## Project layout

```
server/   Express API, Socket.IO, Prisma schema and migrations, SLA checker, tests
web/      React app (Vite)
docs/     Project plan and requirements checklist
scripts/  Release zip builder
```

## Troubleshooting

| Problem | Fix |
| --- | --- |
| `Can't reach database server` | Run `docker compose up -d` and wait until `docker compose ps` shows the database as healthy. |
| Port 5433, 8080, 8025 or 1025 is in use | Change `DB_PORT`, `APP_PORT`, `MAIL_UI_PORT` or `MAIL_SMTP_PORT` in `.env`, or stop the other program. |
| The board says "Reconnecting…" | The API is not running. Check the terminal running `npm run dev`. |
| No emails arrive | Open http://localhost:8025 and check **System status** for the email row. |
| `alerts:fire` returns 401 | `SEED_WEBHOOK_TOKEN` in `.env` must match the token loaded by `npm run db:seed`. |
| Prisma types missing after install | Run `npm install` again in the project folder. It runs `prisma generate`. |

## Uninstall

```powershell
docker compose --profile app down -v
```

This stops the containers and deletes the database and uploaded files. Then delete the project folder.
