# Project plan: Real-time incident management board

Product name: **IncidentBoard**
Schedule: Day 1 is Mon 14 Dec, Day 5 is Fri 18 Dec 2026.
Goal: a complete, installable, tested product that a SOC team lead could use tomorrow.

This plan covers every requirement on the Cehpoint brief (see `REQUIREMENTS-CHECKLIST.md`).
Each day ends with a working, committed state and a daily report.

---

## 1. What we are building (in one paragraph)

A web app where a SOC team tracks incidents for their clients. Incidents arrive by hand or from
monitoring tools through a secured webhook. Everyone sees the same live board. Each incident has an
owner, an acknowledge deadline and a resolve deadline taken from its severity. The board warns before
a deadline and marks a breach. Every action is written to a timeline. When the incident is over, a
printable post-incident report is generated from that timeline, and a metrics page shows how fast
the team acknowledges and resolves incidents.

---

## 2. Technology choices (and why)

| Part | Choice | Why |
|---|---|---|
| Language | TypeScript (server and web) | Catches mistakes early; looks professional |
| Server | Node.js 22, Express | Simple and well known |
| Real-time | Socket.IO (WebSocket) | Rooms, auto-reconnect, easy presence |
| Database | PostgreSQL 16 | Required by the brief, reliable |
| Database access | Prisma (schema + migrations + seed) | Clear data model, migrations built in |
| Validation | Zod | One schema validates both API input and webhook payloads |
| Web | React + Vite + React Router | Fast, standard |
| Email | Nodemailer to Mailpit (local mail catcher) | Mailpit shows sent emails in a web inbox |
| Logs | pino (structured logs with request id) | "Clear logs" is scored |
| Tests | Vitest + Supertest + socket.io-client | Fast, one tool for all tests |
| Packaging | Docker Compose: `app`, `db`, `mailpit` | One command install |

The server also serves the built React app, so the reviewer only starts **three containers**.

---

## 3. Folder layout

```
incidentboard/
  docker-compose.yml
  Dockerfile
  .env.example            # every setting, no real secrets
  README.md
  CHANGELOG.md
  package.json            # workspace scripts: dev, test, build, release
  server/
    prisma/
      schema.prisma
      migrations/
      seed.ts
    src/
      index.ts            # starts HTTP + Socket.IO + SLA sweeper
      app.ts              # Express app (exported for tests)
      config.ts           # reads and validates env vars
      logger.ts
      auth/               # login, sessions, role guard
      incidents/          # routes, service, validation
      timeline/           # notes, attachments, events
      webhooks/           # token auth + alert intake
      sla/                # pure SLA functions + sweeper job
      notifications/      # in-app + email
      reports/            # post-incident report + metrics
      realtime/           # socket server, rooms, presence
      health/             # /api/health and status
    tests/
  web/
    src/
      pages/              # Login, Board, Incident, Report, Metrics, Status, Admin
      components/
      lib/                # api client, socket client, time helpers
  scripts/
    fire-alerts.ts        # sends sample webhook alerts
    release.ps1 / release.sh
```

---

## 4. Data model

### User
`id, name, email (unique), passwordHash, role (ADMIN | LEAD | RESPONDER), createdAt`

### Client
`id, name (unique), createdAt`

### SlaPolicy (one row per severity)
`severity (SEV1..SEV4, unique), ackMinutes, resolveMinutes, warnPercent`

Default seed values:

| Severity | Meaning | Acknowledge within | Resolve within |
|---|---|---|---|
| SEV1 | Critical | 15 min | 4 h |
| SEV2 | High | 30 min | 8 h |
| SEV3 | Medium | 2 h | 24 h |
| SEV4 | Low | 8 h | 72 h |

Warning starts when 75% of the time has passed (`warnPercent = 75`).

### Incident
```
id, number (INC-1001...), title, description,
clientId, severity, status, ownerId (nullable), affectedSystems (text[]),
source (MANUAL | WEBHOOK), externalId (nullable, unique per client: stops duplicate alerts),
createdAt, acknowledgedAt, resolvedAt,
ackDueAt, resolveDueAt,                 # stored when created or severity changes
ackWarnedAt, resolveWarnedAt,           # so a warning is sent only once
ackBreachedAt, resolveBreachedAt,       # breach markers
summary, rootCause, lessonsLearned      # filled in for the report
```

### Status flow (board columns)
`OPEN -> ACKNOWLEDGED -> MITIGATING -> RESOLVED`

- Moving out of OPEN sets `acknowledgedAt` (stops the acknowledge clock).
- Moving to RESOLVED sets `resolvedAt` (stops the resolve clock).
- Reopening is allowed and is recorded in the timeline.

### IncidentEvent (the timeline)
`id, incidentId, type, actorId (null for system/webhook), data (JSON), createdAt`

Types: `CREATED, STATUS_CHANGED, ASSIGNED, SEVERITY_CHANGED, NOTE, ATTACHMENT,
SLA_WARNING, SLA_BREACH, FIELD_UPDATED`

### Attachment
`id, eventId, originalName, mimeType, sizeBytes, storedPath`
Stored on a Docker volume; size limit 10 MB; type allow-list (images, PDF, text, logs, CSV).

### Notification
`id, userId, incidentId, type (ASSIGNED | SLA_WARNING | SLA_BREACH), message, readAt, createdAt`

### WebhookToken
`id, name, tokenHash (SHA-256), createdAt, lastUsedAt, revokedAt`
The plain token is shown once when created. Only the hash is stored.

---

## 5. Key designs (the parts reviewers will test)

### 5.1 SLA timers that survive restarts
- Deadlines (`ackDueAt`, `resolveDueAt`) are **saved in the database** when the incident is created.
- Remaining time is always `dueAt - now`. It is never a counter kept in memory.
- A **sweeper** runs every 15 seconds. It asks the database for incidents past their warning
  point or deadline that are not yet flagged. It sets `...WarnedAt` / `...BreachedAt`, writes a
  timeline event, notifies people and broadcasts the change.
- Restart the server and the sweeper simply catches up from the stored timestamps.
- The browser shows a ticking countdown using the server's clock offset, so wrong PC clocks do not matter.
- All SLA maths lives in pure functions (`sla/sla.ts`), which makes it easy to unit test.

### 5.2 Webhook intake
- `POST /api/webhooks/alerts` with header `Authorization: Bearer <token>`.
- Token is hashed and compared in constant time. Missing, wrong or revoked token -> **401**, logged.
- Body validated with Zod: `client, title, severity, description?, affectedSystems?, externalId?`.
  Invalid body -> **400** with a clear list of problems.
- Unknown client name -> created automatically (useful for new SOC clients) or rejected (setting).
- Same `externalId` again -> returns the existing incident (**200**), no duplicate.
- New incident -> **201**, appears on every open board instantly.
- Rate limit to stop floods.

### 5.3 Live updates within 2 seconds
- Socket.IO server shares the login session (cookie) so only signed-in users connect.
- Rooms: `board` (everyone on the board), `incident:<id>` (people viewing one incident),
  `user:<id>` (personal notifications).
- Every change in the service layer emits `incident:updated` / `incident:created` /
  `timeline:added` after the database write succeeds.
- **Reconnect handling:** the client shows a "Reconnecting..." banner, and on reconnect it re-fetches
  the board so nothing missed is lost.

### 5.4 Presence
- When a user opens the board or an incident, the socket joins that room.
- The server keeps who is in each room and broadcasts the list: avatars "Asha, Ravi viewing".

### 5.5 Notifications
- **On assignment:** the new owner gets an in-app notification (bell with unread count) and an email.
- **Near breach:** owner (or all leads if unassigned) gets in-app + email when the warning point is reached.
- **On breach:** in-app + email to owner and leads.
- Emails are visible in Mailpit at `http://localhost:8025`.
- Email failure never breaks the app: it is logged and shown on the status page.

### 5.6 Roles
| Action | Admin | Lead | Responder |
|---|---|---|---|
| View board, incidents, reports, metrics | yes | yes | yes |
| Create incident, add notes/attachments, change status | yes | yes | yes |
| Assign / reassign, change severity | yes | yes | only to self |
| Manage users, clients, SLA policies, webhook tokens | yes | no | no |

### 5.7 Post-incident report
Generated page at `/incidents/:id/report`:
- Header: number, title, client, severity, owner, affected systems
- Key times: created, acknowledged, resolved; time to acknowledge, time to resolve
- SLA result: met / breached for acknowledge and resolve
- Summary, root cause, lessons learned (editable by the team before printing)
- Full timeline table (time, who, what)
- Print stylesheet: clean A4 layout; "Print / Save as PDF" button

### 5.8 Metrics page
- Mean time to acknowledge (MTTA) and mean time to resolve (MTTR)
- Breakdown by severity and by client
- SLA breach rate
- Filter by date range and client

### 5.9 Observability
- `GET /api/health` -> database check, uptime, version (used by Docker healthcheck)
- Status page in the app: database, mail server, connected users, last sweeper run
- pino logs with request id; webhook rejections and SLA breaches logged clearly

---

## 6. Screens

1. **Login** with demo accounts shown on the page in development
2. **Board** with columns Open / Acknowledged / Mitigating / Resolved, cards showing severity colour,
   client, owner, SLA countdown (green -> amber warning -> red breached), filters (client, severity,
   "my incidents"), presence bar, "New incident" button, connection indicator
3. **Incident detail**: fields, status buttons, assign, timeline with notes and file upload, viewers
4. **Post-incident report** (printable)
5. **Metrics**
6. **Notifications** dropdown (bell)
7. **Admin**: users, clients, SLA policies, webhook tokens
8. **Status** page

Every list has a helpful empty state. Every error is shown in plain words.

---

## 7. Day-by-day plan

### Day 1 (Mon 14 Dec): data model and thin slice
- [ ] Create GitHub repo, project structure, TypeScript, lint/format
- [ ] Docker Compose with Postgres and Mailpit (app runs locally for now)
- [ ] Prisma schema: users, clients, SLA policies, incidents, events, attachments, notifications, tokens
- [ ] First migration + seed (3 clients, 4 users with roles, 4 SLA policies, ~8 sample incidents)
- [ ] Login (session cookie) + current-user endpoint
- [ ] Create-incident API + simple board page
- [ ] Socket.IO: create an incident in browser A, it appears in browser B
- **Done when:** two browsers, one creates an incident, the other shows it without reload.

### Day 2 (Tue 15 Dec): board and timers
- [ ] Full board: four columns, cards, status changes, filters, presence
- [ ] SLA functions + due dates on create and on severity change
- [ ] SLA sweeper (warning + breach markers), countdowns on cards
- [ ] Webhook endpoint with hashed tokens, validation, dedupe
- [ ] `fire-alerts` script
- **Done when:** status change syncs in under 2 s; restart server and timers continue; bad token -> 401.

### Day 3 (Wed 16 Dec): timeline, notifications, reports
- [ ] Incident detail page with timeline, notes, attachments (upload + download)
- [ ] Assignment with notifications (in-app bell + email to Mailpit)
- [ ] Near-breach and breach notifications
- [ ] Post-incident report page + print layout
- [ ] Metrics page (MTTA, MTTR, by severity and client, breach rate)
- **Done when:** a full incident can be run from alert to printed report.

### Day 4 (Thu 17 Dec): packaging, reliability, tests
- [ ] Dockerfile + Compose with app, db, mailpit; migrations and seed run on start; healthchecks
- [ ] Roles enforced on API and UI; admin pages; input validation everywhere
- [ ] Reconnect handling and banner
- [ ] Health endpoint + status page; structured logs
- [ ] Tests: SLA logic, webhook auth, live update path (+ incident API basics)
- [ ] Error and empty states on every screen
- **Done when:** `docker compose up` on a clean setup gives a working app; all tests pass.

### Day 5 (Fri 18 Dec): polish, documentation, release
- [ ] Simulated incident with two browsers end to end; fix every friction point
- [ ] README: overview, requirements, install, configure, use (with demo accounts), webhook usage,
      run tests, troubleshoot, uninstall
- [ ] CHANGELOG (v1.0.0)
- [ ] Clean-machine install test from the README alone (fresh clone, fresh volumes), timed
- [ ] Release zip `incidentboard-v1.0.0.zip` (source, README, CHANGELOG)
- [ ] Demo video (script below)
- [ ] Upload zip + video to Google Drive, set "Anyone with the link can view"
- [ ] Final submission form on the portal + final summary

---

## 8. Tests we will write

| Area | Test |
|---|---|
| SLA | due dates from severity; warning point; breach detection; stopped clocks after ack/resolve; severity change recalculates; restart-safety (computed only from stored times) |
| Webhook | no token -> 401; wrong token -> 401; revoked token -> 401; invalid body -> 400; valid -> 201 and incident in DB; duplicate externalId -> 200 same incident |
| Live updates | two socket clients; client A changes status via API; client B receives `incident:updated` within 2 s |
| Auth / roles | not signed in -> 401; responder cannot manage users -> 403 |

Command: `npm test` (runs against a separate test database).

---

## 9. Demo video script (about 5 to 8 minutes)

1. (0:30) Who you are and what the product solves
2. (1:30) Install: clone/unzip, copy `.env.example`, `docker compose up`, open the app
3. (1:00) Board: two browsers side by side, presence, filters
4. (1:30) Fire a webhook alert: it appears live; show a rejected bad-token call
5. (1:30) Run an incident: acknowledge, assign (show email in Mailpit), notes, attachment, resolve
6. (0:45) SLA: warning and breached card; restart the server, timers continue
7. (0:45) Post-incident report (print preview) and metrics page
8. (0:30) Tests passing and the status page

---

## 10. Daily report template (for the portal)

```
What I did today:
- ...
What I learned / what blocked me:
- ...
Plan for tomorrow:
- ...
Hours spent: X
Link: https://github.com/<you>/incidentboard (commit: <short hash>)
```

---

## 11. Quality rules we follow all week

- Commit small, clear commits every few hours (reviewers may read the history).
- No secrets in the code; everything in `.env` with a documented `.env.example`.
- No leftover TODOs, console.logs, dead code or placeholder text.
- Consistent wording: "incident", "acknowledge", "resolve", same labels everywhere.
- Every feature checked in two browsers before moving on.
- You read and understand each part before we move to the next one.
