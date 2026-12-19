# How it works, and where the limits are

## Shape

```
Browser (20 people)                      One server process                 One file
index.html + js/  ── HTTPS, JSON ──>     server/server.js (Node)   ──>      data/fund-ops.db (SQLite)
                                         also serves the app itself         data/backups/ (14 daily copies)
```

No framework, no build step, no npm dependencies, no outside services. Node's built-in `node:sqlite`, `node:http` and `node:crypto` do the work. That keeps it cheap to host and possible for a student team to maintain as people rotate out.

## Why this is enough for 20 people

Measured with `npm run test:load` (20 signed-in clients, each saving about once a second and polling every two, against 40 companies with five years of quarters, 600 contacts and 400 investment requests):

| | Result |
|---|---|
| Saves | 20 per second sustained, median 1.3 ms, 95th percentile 5 ms |
| Polls for others' changes | median 2.4 ms |
| Loading everything at sign-in | about 100 ms |
| Errors | 0 |
| Server memory | about 160 MB |
| Database size | 2.2 MB |

Real use is far lighter: the app polls every 8 seconds and people save a few times a minute. There is a large margin before anything here needs to change.

## Saving and conflicts

Each company, contact, request, post and note is its own record with a version number.

1. When you change something, the browser works out which records changed and sends only those, each with the version it started from.
2. If nobody else touched that record, the server saves it and bumps the version.
3. If someone else saved first, the server refuses (409) and returns their version. The browser merges the two field by field against the version both started from and sends the combined record. Quarterly financial rows merge per quarter.
4. If both people changed the very same field, the earlier save stands, and the second person sees a message naming who changed it.
5. Deleting something a teammate just edited is refused, and their edit is kept.
6. Every 8 seconds the browser asks for records changed since it last looked and updates the screen, but never while you are in a dialog or part way through a form.
7. If the connection drops, the sidebar says "Not saved yet. Retrying..." and the change is sent when it returns. Closing the tab with unsaved changes asks for confirmation.

All of this is covered by `tests/team.js`, which signs in three people and checks each case.

## Access and security

- Passwords are hashed with scrypt and a per-user salt. Minimum 10 characters.
- Sessions are random 256-bit tokens in an HttpOnly, SameSite cookie (Secure when behind HTTPS), stored hashed, valid 30 days. Turning off an account or changing a password ends its sessions immediately.
- Eight failed sign-ins for one address from one place within 15 minutes locks that pair out for the rest of the window.
- Changing requests must carry a custom header and a matching origin, which blocks cross-site request forgery. A strict content security policy allows scripts only from the app itself.
- Three access levels, enforced on the server: admin (everything, including accounts), editor (all shared data), view only (read).
- Email triage records are stored per person and never returned to anyone else, including admins, and are left out of the admin export.
- Only `index.html`, `css/`, `js/` and `vendor/` are served. The server code, database, tests and docs are not reachable from the browser.
- Each record is capped at 300 KB and each request at 1 MB.

## Known limits, stated plainly

- **One server process, one database file.** Do not run two copies against the same data. This is the right trade for 20 people; it would need Postgres and a rewrite of about 150 lines of storage code to go to several hundred concurrent users or multiple instances.
- **No email sending.** Sign-in links and all drafts are copied and sent by a person. Adding outbound email would need a mail provider account.
- **No single sign-on.** Accounts are local to the tool. NetID or Google sign-in would be an addition.
- **Updates arrive within about 8 seconds, not instantly.** It is polling, not a live socket.
- **Email triage is rule based** and works on email a person brings in. It does not connect to a mailbox, apart from the optional Gmail labelling script.
- **Statement reading is heuristic.** It recognises the common totals rows; a person confirms every number before it is saved.
- **Roles are coarse.** There is no per-company or per-tool permission. If some of the 20 should not see portfolio financials at all, that needs to be added.
- **Not reviewed by a security professional.** The practices above are standard, but this holds investor contacts and company financials, so have someone qualified look before relying on it for anything regulated.
