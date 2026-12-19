# Putting the team workspace online

The server is one Node file with a SQLite database. It needs three things from wherever it runs:

1. **Node 22.13 or newer** (or Docker).
2. **A disk that survives restarts**, mounted at the data folder. This is the one requirement that rules out most free hosting tiers, which wipe the disk on every restart.
3. **HTTPS in front of it.** Every managed host below provides this. Passwords and session cookies must not travel over plain http.

One small instance is enough. In the load test, 20 people saving once a second used about 160 MB of memory and answered saves in about 1 ms.

## Settings

| Variable | What it does | Default |
|---|---|---|
| `PORT` | Port to listen on | `8787` |
| `DATA_DIR` | Folder for the database and daily backups. Point it at the persistent disk. | `./data` |
| `SETUP_CODE` | Code needed once, to create the first admin. If unset, a random one is printed in the log at first start. | random |
| `TRUST_PROXY` | Set to `1` when a platform's HTTPS proxy sits in front (true for every option below). Makes cookies secure-only and reads the real visitor address. | off |

## Quickest: one click on Render

The repository includes `render.yaml`, which describes everything Render needs (the service, a 1 GB disk at `/data`, a generated setup code).

1. Make the repository public, or connect your GitHub account to Render so it can read a private one.
2. Open `https://render.com/deploy?repo=https://github.com/awadhwa11/wisconsin-tech-consulting` and sign in to Render.
3. Confirm the plan and click **Apply**. The first build takes a few minutes.
4. In the service's **Environment** tab, copy the value of `SETUP_CODE`.
5. Open the service's `onrender.com` address, enter the setup code, and create the first admin account.
6. Add teammates under **Team and activity** and send each one their sign-in link.

That address is the link the team bookmarks. A custom domain can be added in Render's settings. `render.yaml` follows Render's published blueprint format but has not been run against a live Render account from here, so check the plan and disk on the confirmation screen.

## Option A: a managed host with a volume (least upkeep)

Any host that runs a Dockerfile and offers a persistent volume works: Fly.io, Render, Railway and similar. The steps are the same everywhere:

1. Create a new service from this repository. The host finds the `Dockerfile`.
2. Add a persistent volume or disk of 1 GB and mount it at `/data`.
3. Set `SETUP_CODE` to a phrase of your choosing. `PORT`, `DATA_DIR` and `TRUST_PROXY` are already set in the Dockerfile.
4. Set the health check path to `/healthz`.
5. Keep it to **one instance**. Do not turn on autoscaling: the database is a single file.
6. Deploy, open the URL, enter the setup code, create the admin account.

Check the host's current pricing for "smallest always-on instance plus 1 GB disk"; that is the whole bill.

## Option B: a computer or VM you control

With Docker:

```
git clone <this repository> && cd fund-ops-toolkit
# edit SETUP_CODE in docker-compose.yml first
docker compose up -d
```

Without Docker:

```
DATA_DIR=/var/lib/fund-ops SETUP_CODE=your-phrase TRUST_PROXY=1 node server/server.js
```

Either way, put a reverse proxy with a certificate in front (Caddy does this in two lines: `yourname.example.com { reverse_proxy localhost:8787 }`), and keep the process running with systemd or Docker's restart policy.

## First day

1. Open the site, enter the setup code, create the first admin.
2. **Team and activity, Add a person** for each teammate. Each gets a one-time link, good for 7 days, that you send them yourself.
3. Give most people **Editor**. Use **View only** for people who should see status but not change it. Keep two admins so one can reset the other.
4. Under **Companies and contacts**, fill in the fund details, replace the starter investment criteria with the real ones, and import companies and contacts from spreadsheets.
5. If you tried the single-user demo first, **Download backup** there and **Restore from backup** here (admin only).

## Backups

- The server writes a consistent copy of the database to `DATA_DIR/backups/` once a day and keeps the newest 14.
- Those copies sit on the same disk as the database. Also turn on your host's volume snapshots, or copy the newest backup file somewhere else on a schedule.
- Admins can download a readable JSON export any time from **Team and activity, Download full export**.
- To restore: stop the server, replace `DATA_DIR/fund-ops.db` with a backup file (and delete `fund-ops.db-wal` and `fund-ops.db-shm` if present), start the server.

## Someone forgot their password, or left the team

- Forgot: an admin clicks **New sign-in link** next to their name and sends it to them.
- Left: an admin clicks **Turn off**. They are signed out everywhere at once and cannot sign back in. What they added stays.
- Every admin locked out: stop the server, and with the `sqlite3` tool run `UPDATE users SET active = 1, role = 'admin' WHERE email = 'you@example.com';` on the database. If the password is lost too, restore from a backup or ask the maintainer.

## Updating

Pull the new version and restart. The database is created and upgraded on start; nothing else to run. Browsers pick up the new app on their next page load.
