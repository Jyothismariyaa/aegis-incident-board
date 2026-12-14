# Cehpoint 5-day project: complete requirements checklist

Project: Real-time incident management board with SLA timers and post-incident reports
Role: Full-Stack Developer Intern

Every item below comes from the project page. Tick each one before Day 5.

## 1. Features (in scope)

### Incidents
- [ ] Fields: client, severity, status, owner, affected systems
- [ ] Create from the UI
- [ ] Create from an authenticated webhook (SOC alerts)
- [ ] Webhook with no or wrong token is rejected (401)
- [ ] Webhook with a valid token creates an incident that appears on the board

### Live board
- [ ] Real-time updates over WebSocket or server-sent events
- [ ] Columns by status
- [ ] Filter by client
- [ ] Filter by severity
- [ ] Presence: shows who is viewing
- [ ] A status change in browser A shows in browser B in under 2 seconds, with no reload
- [ ] Reconnect handling: the board recovers and catches up after a lost connection

### SLA timers
- [ ] SLA policy per severity: time to acknowledge and time to resolve
- [ ] Timers computed from stored timestamps (a server restart does not reset them)
- [ ] Warning before breach
- [ ] Breach marker on breached incidents

### Timeline
- [ ] Status changes recorded
- [ ] Notes
- [ ] Attachments (file upload)
- [ ] Every entry has a timestamp and the user who made it

### Notifications
- [ ] In-app notifications
- [ ] Email through a local mail catcher (for example Mailpit)
- [ ] Sent on assignment
- [ ] Sent near breach

### Reports and metrics
- [ ] Post-incident report page generated from the timeline
- [ ] Report is printable (print stylesheet)
- [ ] Metrics page: mean time to acknowledge (MTTA)
- [ ] Metrics page: mean time to resolve (MTTR)

### Security and quality
- [ ] Login
- [ ] Roles (for example admin, lead, responder)
- [ ] Input validation on every form and API
- [ ] No secrets in the code (use a .env file plus a committed .env.example)
- [ ] Health or status view (for example /health and a status page)
- [ ] Clear server logs
- [ ] Errors shown clearly to the user
- [ ] Helpful empty states (for example "No incidents yet")

### Out of scope (do NOT build)
- Phone or SMS paging, on-call scheduling, chat app integrations

## 2. Tests (must pass)
- [ ] SLA logic (warning, breach, restart-safe calculation)
- [ ] Webhook authentication (rejected without a token, accepted with one)
- [ ] Live update path (a change is broadcast to other clients)

## 3. Data
- [ ] Migrations
- [ ] Seed data: clients, users, SLA policies, sample incidents
- [ ] Demo accounts (listed in the README)
- [ ] Script that fires sample alert webhooks
- [ ] Works on new data the reviewer enters, not only the seed data

## 4. Packaging and release
- [ ] Docker Compose: app, database, mail catcher
- [ ] Installs on a clean machine from the README alone in under 15 minutes
- [ ] Versioned release zip (for example v1.0.0) with the source, README and CHANGELOG
- [ ] README sections: install, configure, use, troubleshoot, uninstall
- [ ] CHANGELOG

## 5. Day 5 submission (on the portal)
- [ ] One Google Drive or GitHub link, set so anyone with the link can view
- [ ] The link holds: the code zip, the demo video and the README
- [ ] Demo video showing install and real use (the brief says 5 to 8 minutes, the submission note says 2 to 5: confirm with Cehpoint; about 5 minutes fits both)
- [ ] Final summary for the reviewers

## 6. Every working day (on the portal)
- [ ] What you did
- [ ] What you learned, or what blocked you
- [ ] Plan for the next day
- [ ] Hours spent
- [ ] Link to the work so far (GitHub repository)

## 7. How it is scored
| Area | Weight |
|---|---|
| Installs and works end to end | 25% |
| Usefulness and completeness for a SOC team lead | 20% |
| Code quality and structure | 20% |
| UX and quality of writing | 15% |
| Reliability, tests and observability | 10% |
| Documentation and demo | 10% |

## 8. Rules to remember
- AI tools are allowed, but you must understand every line (Round 3 is a discussion of your work).
- You can change project up to 3 times, only before Day 4.
- The project runs 5 working days from your chosen start date.
- Avoid start dates where the 5 days include holidays you won't work (25 Dec, 1 Jan).
