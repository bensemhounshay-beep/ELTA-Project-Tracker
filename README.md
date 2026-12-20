<p align="center">
  <img src="public/logo.jfif" alt="IAI ELTA" width="220" />
</p>

# ELTA Project Tracker

SiteTrack is a field workforce time-tracking app for **ELTA**. It lets field workers clock in and out of job sites using GPS, and gives supervisors and admins the tools to manage projects, teams, and timesheets.

The interface is in **Hebrew (RTL)** with an **English** option, and uses a dark, utility-first design aimed at a technical, no-nonsense industrial audience.

## Tech stack

| Layer | Technology |
|---|---|
| Frontend | React 18 + Vite 5 + Tailwind CSS 3 |
| Routing | React Router DOM 6 |
| Backend | Supabase (PostgreSQL + Auth + Row-Level Security + Realtime) |
| Excel export | `exceljs` / `xlsx` (client-side) |
| Testing | Playwright (UI) + Node scripts (API/RLS) |
| Hosting | Vercel |

## Account roles

Every account has a **role**, which decides what they see when they log in and what they're allowed to do. Roles are enforced both in the UI (route protection) and in the database (Row-Level Security policies), so a role can't bypass its limits just by calling the API directly.

### 🔴 Admin
Full control over the whole system.
- Manage all **users**: create accounts, assign roles, link workers to supervisors
- Manage all **projects** and their **project codes** (site/station codes) and **phases**
- View and edit **all timesheets**, across every worker and supervisor
- See the global **overview dashboard**
- Manage the company's **holidays** calendar — add/remove date ranges with a label; suggestions from the Hebrew calendar (Hebcal) can be reviewed and confirmed, but nothing is applied automatically. This list is what drives the working-days target everywhere else in the app

### 🔵 Supervisor
Manages a team of workers and their assigned projects.
- View and manage the **projects** assigned to their team
- View their team's **timesheets** (clock-in/out records)
- Manage their **team** (workers under their supervision)
- **Export timesheets to Excel**
- View a **dashboard** summary for their team, including a **target vs. actual hours chart** (monthly/annual) per worker and for the whole team
- Mark a specific worker as authorized to work through a given holiday (a per-worker exception that doesn't affect the rest of the team)

### 🟢 Worker
The field-level account used on-site, day to day.
- **Clock in / clock out** of a project using GPS
- GPS location is checked against the project's geofence — if a worker clocks in/out far from the site, it's flagged as an **anomaly** and requires confirmation
- View their assigned projects and a summary of their day/week

### 🟡 Planning
A reporting-focused role, linked to one or more supervisors — typically used by office/planning staff who need visibility without full admin rights.
- View **monthly planning reports** for the linked supervisor(s)' teams (working days, hours, KPIs)
- **Export** monthly reports to Excel, including a KPI chart image
- Read-only: no ability to edit projects, users, or timesheets

## Key features

- **GPS-based time tracking** with geofence validation and anomaly flagging (`src/lib/geofence.js`)
- **Project codes & phases** — projects can be broken into site codes and phases, and workers can be assigned to specific ones
- **Role-based access control**, enforced at both the UI and database level (Supabase RLS)
- **Excel export** for timesheets and monthly team reports
- **Bilingual UI** — Hebrew (RTL) and English, switchable per user (`src/context/LanguageContext.jsx`)
- **Monthly KPI reporting** against a working-days target (8.5h/day), computed from an admin-managed holidays calendar — not an automatic feed (`src/lib/holidays.js`)
- **Target vs. actual hours charts** (יעד/ביצוע) with monthly/annual views, shared across supervisor and worker screens (`src/components/TargetChart.jsx`)

## Database (Supabase)

| Table | Purpose |
|---|---|
| `users` | Profile + role for every account |
| `projects` | Job sites |
| `project_codes` | Codes/labels within a project |
| `project_phases` | Phases within a project code |
| `timesheets` | Clock-in/out records, with GPS coordinates and anomaly flag |
| `worker_projects` | Which workers are assigned to which projects |
| `worker_project_codes` | Which workers are assigned to which project codes |
| `worker_phase_assignments` | Which workers are assigned to which phases |
| `worker_supervisors` | Which supervisor manages which worker |
| `holidays` | Admin-confirmed non-working days (date + label), used to compute the working-days target |
| `worker_holiday_exceptions` | Per-worker override: this worker is expected to work through a given holiday |

All tables are protected by **Row-Level Security** policies so each role only sees/edits what it's allowed to.

## Local setup

1. Install dependencies:
   ```bash
   npm install
   ```
2. Create a `.env` file (not committed — see `.env` keys used in `src/lib/supabase.js`):
   ```
   VITE_SUPABASE_URL=...
   VITE_SUPABASE_ANON_KEY=...
   ```
3. Run the dev server:
   ```bash
   npm run dev
   ```

## Testing

- **UI tests (Playwright):** `npx playwright test qa/tests/ --reporter=list`
- **API/RLS tests:** `node qa/run_api_tests.mjs`
- Test account credentials are kept locally in `qa/credentials.json` (gitignored — ask the project owner for access rather than committing credentials to the repo).

## Deployment

The app deploys to Vercel. Production config lives in `vercel.json`.
