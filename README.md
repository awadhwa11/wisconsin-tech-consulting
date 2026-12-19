# Fund ops toolkit

Seven tools for the recurring work of running a small venture fund, in one page that opens in a browser. Built by Wisconsin Tech Consulting from the fund's wish list.

It drafts, sorts and tracks. A person always reviews and sends. Nothing you enter leaves your computer.

## What is in it

| Wish list item | Tool | What it does |
|---|---|---|
| Automate quarterly reporting | **Quarterly reporting** | Writes the request email to each portfolio company CEO with last quarter's numbers quoted, reads the numbers out of pasted replies, tracks who has answered, writes reminders, and exports the Excel report for the investor who needs it. |
| Portfolio tracking dashboard | **Portfolio dashboard** | Reads quarterly statements (PDF, Excel or CSV), finds revenue, expenses, net income, cash and budget figures, asks you to confirm them, then charts revenue, expenses, net burn, cash, runway and budget variance per company and across the portfolio. |
| Quarterly investor and corporate outreach | **Investor and corporate outreach** | Builds the investor update from each company's fundraising status, description and executive summary. Writes corporate check-ins that suggest matching portfolio companies and ask what problems they are trying to solve. Logs the answers and drafts notes back to the right founders. |
| Email triage | **Email triage** | Sorts a batch of email into read first, review and skim later, using your saved investors, portfolio companies, counsel and partners. Shows why each email landed where it did. Can generate a Gmail script that labels new mail automatically. |
| Incoming deal flow for Fund II | **Deal flow** | Checks each investment request against the fund criteria, writes the first reply (ask for what is missing, or ask for the executive summary and pitch deck, with the "we will follow up if it is a match" wording), and tracks every request by stage. Can generate a website intake form that asks the criteria up front. |
| Social media posts | **Social posts** | Drafts LinkedIn posts for the fund page or the managing director's own account (events, speaking, portfolio news, fund news), with a character count and a planned posts list. |
| Website maintenance | **Website upkeep** | A quarterly checklist, a change request list, ready-to-paste portfolio page content, and a script that finds broken links and missing page details. |

The **This quarter** page shows how far along the quarterly work is. **Companies and contacts** holds the records every tool shares, so a company's description is typed once and reused in the update, the website text and the posts.

## Two ways to run it

**Team workspace (for the whole team).** Run the small server in `server/` and everyone signs in to the same shared data. This is the mode to use for real work. It gives you:

- One shared set of companies, contacts, requests and posts for about 20 people (tested with 20 at once; see `docs/ARCHITECTURE.md`).
- Accounts with three access levels: admin, editor and view only. Admins add people and hand them a one-time sign-in link.
- Saving as you go, record by record. Two people editing different things never overwrite each other, and two people editing the same record are merged field by field. Changes by others show up within a few seconds without reloading.
- Private email triage: the email each person brings in is visible only to them.
- An activity log of who changed what, a "handled by" owner on each investment request, and a dated database backup for each of the last 14 days.

Start it on any computer with Node 22.13 or newer (no packages to install):

```
node server/server.js
```

Then open http://localhost:8787. The first start prints a setup code; use it to create the first admin account. To put it online for the team in a few clicks, see **[docs/DEPLOY.md](docs/DEPLOY.md)**. Making this repository public shares the code only; the team's data always stays behind sign-in on your own server.

**Single-user demo (no server).** Double-click `index.html`, or open the GitHub Pages link if this repository has Pages turned on. Everything works, but data stays in that one browser. Good for trying it out with **Explore with sample data** and for showing it to someone. Not for team use.

The sidebar always says which mode you are in.

## Where your data lives

- **Team workspace:** in one SQLite database file on the server you run (`data/fund-ops.db`). Nothing goes to any outside service. Whoever hosts the server is responsible for it; see the deployment guide for backups and HTTPS.
- **Single-user demo:** in the browser on that computer only. Use **Companies and contacts, Download backup** to keep a copy or move it into the team workspace later (an admin can restore a backup there).

## What it does not do

- It does not send email or post to LinkedIn. Every draft has **Copy text**, **Open in email app** and **Save as draft file** (an `.eml` file that Outlook and Apple Mail open as a new message).
- It does not send sign-in emails either: an admin copies a one-time link and sends it to the new person.
- It does not read your mailbox. You bring email to triage as files (`.eml`, `.mbox`, or an Outlook or Gmail CSV export) or by pasting. The optional Gmail script is the way to get automatic labels.
- It does not use AI. Sorting and reading are rule based, so results are predictable and explainable, and nothing is shared with an outside service. Social posts include a ready prompt if you want to polish a draft in an assistant you already use.
- Scanned PDFs (pictures of pages) have no readable text. For those, type the numbers in.
- Old `.xls` files need to be saved as `.xlsx` first.

## Getting your existing records in

Under **Companies and contacts** there are imports for companies, contacts and past headcount and payroll, each with a template to download. CSV and `.xlsx` both work. Importing past quarters lets the first round of request emails quote last quarter's numbers.

## The website check script

```
python scripts/site_check.py https://yourfund.com
```

Needs Python 3.8 or newer and nothing else. It crawls the site (60 pages by default), prints a summary, and writes `site-report.csv` with every broken link, broken image, missing page title or description, image without alt text, and out of date copyright year. It only reads pages.

## The Gmail script

**Email triage, Sort the mailbox automatically** downloads `gmail-triage.gs` with your contact list built in. It adds one of three labels to new inbox mail every 10 minutes and never deletes, archives or replies. Setup steps are at the top of the file. Generate it again whenever the contact list changes. It was written against Google's documented Apps Script mail functions but has not been run on the fund's mailbox, so check the first day of labels. `integrations/` holds samples of the two generated files (the Gmail script and the website intake form), built from the fictional sample data.

## For whoever maintains this

Plain HTML, CSS and JavaScript in the browser, and one Node file with a SQLite database on the server. No build step, no framework, no npm dependencies.

```
index.html            page shell and script order
css/app.css           all styles
js/parse.js           reading and sorting logic (numbers, statements, email, criteria); no DOM, unit tested
js/store.js           state shape, defaults, sample data, single-user saving
js/sync.js            team mode: sign-in, per-record saving, merging, live updates
js/ui.js              shared helpers (elements, drafts, files, Excel and PDF reading)
js/charts.js          SVG line and bar charts
js/tools/*.js         one file per tool (team.js is the people and activity page)
js/app.js             sidebar, home page, routing
server/server.js      the whole backend: accounts, sessions, records API, activity log, backups, static files
scripts/site_check.py website checker
vendor/               ExcelJS 4.4.0, pdf.js 3.11.174, Archivo and IBM Plex Sans fonts (licenses alongside)
tests/                unit, server, browser and load tests
docs/                 deployment guide and architecture notes
```

Tests:

```
npm test                      # parsing logic (16 groups) and server API (9 groups); needs only Node
npm i playwright && npx playwright install chromium
npm run test:browser          # every tool in a real browser, then three people signed in at once
npm run test:load             # 20 people saving and polling against 1,041 records
```

Things worth knowing:

- Fund criteria, website checks and hashtags are editable in the app. The starter criteria in `js/store.js` are placeholders; replace them with the fund's real criteria before using Deal flow.
- Triage rules are the `RE` patterns in `js/parse.js`. Statement row names (for example "Total Income", "Total Bank Accounts") are the `METRICS` patterns in the same file; add a pattern if a company's statements use a label that is not recognized.
- pdf.js is pinned to 3.11.174 because it runs from a double-clicked file, and is called with `isEvalSupported: false`.
- Data shape is versioned (`version: 1` in the backup file).
- How saving, merging and access control work, and where the limits are, is in `docs/ARCHITECTURE.md`.

## License

MIT for the toolkit code. Vendored libraries keep their own licenses (see `vendor/`).
