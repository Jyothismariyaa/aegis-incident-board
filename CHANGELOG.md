# Changelog

## 1.0.0: first release

Tested end to end with a practice incident in two browsers: alert in, take ownership, acknowledge, notes, mitigate, review, resolve, report. Also tested a server restart while the board was open.

### Added
- Live-update tests over a real WebSocket: refused without a valid login, changes reach only the board or incident viewers, notifications reach only their owner, who-is-viewing list, sign-out closes the connection (68 tests in total).

### Changed
- The test inbox ports can be changed with `MAIL_UI_PORT` and `MAIL_SMTP_PORT`, so a second copy can run beside the first.
- README: realistic first-build time, a note that `npm run alerts:fire` needs `npm install`, and the new settings.
- When the live connection drops, the sidebar says the server cannot be reached and that the page catches up by itself, instead of still saying changes arrive within a second.
- Clear messages when the server sends no error text of its own, for example "The Aegis server is not responding" instead of "Request failed (502)".
- The timeline says "Took ownership of the incident" when someone assigns themselves, and "1 entry" instead of "1 entries".
- `npm run release` builds the versioned release zip from the current commit.

## 0.3.0: incident workspace, reports and metrics

### Added
- Incident page with editable details, owner, status and severity, affected systems, notes, file evidence and a live timeline.
- Post-incident review fields (summary, root cause, lessons learned) and a printable report.
- Notifications: the bell shows assignments, SLA warnings and breaches. The same alerts go out by email.
- Metrics page: mean time to acknowledge and resolve, SLA compliance by severity and client.
- System status page and a richer `GET /api/health`.
- Admin screen to create and revoke webhook tokens.
- Calendar legend, and clicking a day lists its incidents. Board colour legend.
- Dockerfile and a `docker compose --profile app` service that runs the whole app.
- README and this changelog.
- Tests for assigning, editing, notes, sign-in and sign-out, metrics and notifications (56 tests in total).

### Changed
- Signing out now ends the session on the server. A copied cookie stops working and live connections for that session close.
- The app only tells browsers to force https when it is served over https, so it also works when opened by IP address.
- Smaller Docker image: only production packages are installed (982 MB to 716 MB).
- Board cards without an owner show "Unassigned" only, and the board no longer scrolls sideways by a few pixels.
- The dashboard shows time left or overdue instead of a percentage, shows owner names and "Unassigned", and links every row to its incident.
- Declaring an incident opens it straight away.

## 0.2.0: SLA checker and alert intake

### Added
- Background SLA checker. It records each warning and breach once, survives restarts and catches up on start.
- Webhook for monitoring alerts with hashed tokens, severity aliases, client matching and duplicate protection.
- `npm run alerts:fire` sample alert script.
- Tests for SLA rules and the webhook.

## 0.1.0: first working board

### Added
- Project setup: Express, Socket.IO, Prisma and PostgreSQL, React with Vite.
- Sign-in with Admin, Team lead and Responder roles.
- Real-time board, dashboard, declare-incident dialog and SLA countdowns.
- Demo data.
