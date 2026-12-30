# Budgeter

A weekly zero-based budget for a household where paychecks don't line up with the calendar month. One person is paid weekly and the other every other week. Every **payday** gets its own column, and each one is budgeted down to $0. Big bills like rent are split across the paydays before they're due.

It replaces `Monthly Zero Budget.xlsx` and runs entirely on your computer: in the browser while developing, or as a Mac app.

## What it does

- **Weekly Plan.** Payees down the side and paydays across the top, like the spreadsheet. Each payday shows its income and how much is left to assign (green once it's zeroed). Type amounts or math (`700+420`). Split a bill across paydays, copy last month, or fill from each payee's typical amount. Right-click a cell to pay it from a different account or add a note. Click **Rolled over** under a payday's income to add money left from earlier paychecks (negative if you overspent). It counts toward what that payday has to assign, not toward income.
- **Actuals.** Flip the plan to *Actual* to type what you really spent, or log individual transactions (right-click a cell, or use the Transactions page). Pay received is tracked per paycheck.
- **Results.** Plan vs actual for the month by category, payee, payday and account, plus month-over-month charts on the Dashboard.
- **Sinking funds.** Christmas, vacation and similar funds carry their balance from month to month.
- **Debt snowball.** Balances drop as you pay the linked payee. Payoff dates come from smallest balance first, plus any extra you add.
- **Import.** Bring in the original spreadsheet once: payees, accounts, every month tab, and the Debt Snowball tab.
- **Quicken actuals.** Each month, export transactions from Quicken as CSV and import them. Map each Quicken category, or a specific Quicken payee, to a budget line, a paycheck, or Ignore. Mappings are remembered. Exporting the same dates again replaces what was imported before.

## Quicken export format

Build a Quicken transaction report with these columns (any order) and export it as CSV:

```
Date,Account,Payee,Category,Memo,Amount
11/14/2026,Citi Costco,Costco,Food:Groceries,,-187.42
11/13/2026,Acme Bank,Jamie Paycheck,Income:Salary,,900.00
```

Date, Category and Amount are required. Spending is negative and money in is positive. Report titles, subtotals and totals are skipped. Account names are matched to your accounts by name. Deposits count as pay received on the nearest payday within a week.

## Running it

Requires Node 22+ (developed on Node 24).

```bash
npm install
npm run dev          # API on :8787 + app on http://localhost:5173
```

Data is stored in `./data/budget.db` (SQLite). Use a different file with `BUDGET_DB_PATH=/path/to/file.db npm run dev`.

### Mac app

```bash
npm run app:dir      # builds release/mac-arm64/Budgeter.app
npm run app:dist     # builds a .dmg in release/
npm run electron     # runs the desktop app without packaging
```

The app keeps its data in `~/Library/Application Support/Budgeter/budget.db`. Use **File → Back Up Database…** to save a copy, and **File → Show Data Folder** to find it. The app isn't code-signed, so the first time you open it, right-click it and choose **Open**.

### Docker

```bash
docker compose up -d --build   # http://localhost:4173
```

Or without Compose:

```bash
docker build -t budgeter .
docker run -d -p 127.0.0.1:4173:4173 -v budgeter-data:/data budgeter
```

The image serves the API and the built app on port 4173. The database is stored at `/data/budget.db` in the `budgeter-data` volume, so it survives rebuilds. To start from an existing database, copy it in while the container is stopped (for example `docker cp budget.db <container>:/data/budget.db`). Migrations apply on start.

On first launch, you'll be prompted to create your login (password is hashed with scrypt and stored in the database, with HttpOnly session cookies). To share the budget, open the account menu → **Manage people** and add a login for each person. Everyone sees and edits the same budget, and anyone can add or remove other logins. The port is still published on localhost by default — put it behind an HTTPS reverse proxy before exposing it to a network. `.dockerignore` lets in only the files the build needs, so `data/`, `.env` files and other local files never enter the image.

| Variable | Default in image | |
| --- | --- | --- |
| `PORT` | `4173` | Port inside the container |
| `HOST` | `0.0.0.0` | Interface to listen on (`npm run serve` defaults to `127.0.0.1`) |
| `BUDGET_DB_PATH` | `/data/budget.db` | SQLite file |
| `COOKIE_SECURE` | auto | Force `Secure` session cookies (`true`/`false`); auto-detected from HTTPS / `X-Forwarded-Proto` by default |

### Other scripts

| Script | What it does |
| --- | --- |
| `npm test` | Unit and API tests (Vitest, in-memory database) |
| `npm run typecheck` | TypeScript |
| `npm run lint` | oxlint |
| `npm run build` | Production build of the web app into `dist/client` |
| `npm run serve` | Serve the production build at http://127.0.0.1:4173 |
| `npm run build:server` | Bundle the production server into `dist/server/prod.mjs` (used by the Docker image) |
| `npm run db:generate -- --name <change>` | Create a migration after editing `src/server/db/schema.ts` (applied automatically on start) |

## How it's built

| Area | Tech |
| --- | --- |
| UI | React 19, Vite, Tailwind v4, shadcn/ui, TanStack Query, React Router, Recharts |
| API | Hono on Node, zod validation shared with the client |
| Data | SQLite (better-sqlite3) via Drizzle ORM; money is stored as integer cents |
| Desktop | Electron, packaged with electron-builder |

```
src/shared   pure logic: money, dates, pay schedules, planning, results, funds, debts (unit tested)
src/server   Hono API, database schema and migrations, spreadsheet import
src/client   React app; one folder per screen under features/
electron     desktop app entry
```

Keyboard: in the plan grid, **Enter** or **↓** moves down, **Shift+Enter** or **↑** moves up, **Tab** moves right, and **Esc** cancels an edit. On month pages, **[** and **]** switch months.
