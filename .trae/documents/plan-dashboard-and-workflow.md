# Plan: Dashboard refresh + workflow contract

## 1. Summary

Five related changes:

1. Fix a UX bug: the status page on `/imports/<jobId>` shows `0% / 0 rows` while the worker hasn't reported its first batch yet, and the user can't tell whether the upload finished or the import is stalled.
2. Add a left rail to the dashboard at `/` showing active import jobs (queued + processing) with a live mini progress bar each.
3. Add a navbar bell icon that opens a popup listing every import job (running, succeeded, failed) with a status icon and a click-through.
4. Add an "imported data" page that lists every completed import as a row, and a per-job paginated data table view that shows the actual CSV rows the worker processed.
5. Codify a developer workflow: every spec lives on a feature branch cut from `develop`, every task lands as its own commit following a shared commit template, and `AGENTS.md` is the single source of truth for that contract.

The notification popup and the imported-data list both click through to the same new page: `/imports/<jobId>/data` — a paginated table of the rows the worker actually wrote.

## 2. Decisions locked with the user

| Area | Decision |
|---|---|
| Source of truth for the paginated data table | Store row data in SQLite (new columns on `import_rows`). No re-parsing the original CSV. |
| Notification popup contents | All jobs (queued, processing, succeeded, failed), each with a status icon. |
| Left-rail contents | Active jobs only (queued + processing). Completed jobs are surfaced via the bell popup and the imported-data page. |
| Git workflow | Feature branch per spec, branched from `develop`. One commit per task. Shared commit template in `AGENTS.md`. |
| Default branch | `develop` (already in place; first commit of this work will land the plan + workflow on it before the feature branch is cut). |

## 3. Current state analysis

- The project lives at `/Users/abubakar.siddique/projects/sdd` and is on branch `develop` with no commits yet (`git status` reports "No commits yet" and lists everything as untracked). The first commit of v1 must be the bootstrap commit, then we cut a feature branch.
- [index.tsx](file:///Users/abubakar.siddique/projects/sdd/src/pages/index.tsx) already has a working XHR upload with a per-byte progress bar (lines 141–148), and immediately `router.push`es to `/imports/<jobId>` on success. So the upload progress bar *is* wired — the user's complaint is about the **status page** ([imports/[jobId].tsx](file:///Users/abubakar.siddique/projects/sdd/src/pages/imports/[jobId].tsx)), where `useJobStream` ([src/hooks/useJobStream.ts](file:///Users/abubakar.siddique/projects/sdd/src/hooks/useJobStream.ts)) starts with the SSR snapshot (`total_rows=0`, `processed_rows=0`) and the SSE polls at 500ms; the first batch update from the worker arrives after ~25 rows are processed. With `CRM_LATENCY_MS=150`, that's ~4s of perceived "0% / 0 rows" before anything moves. The page also shows a `0.0%` label for `value=0, total=0`, which is misleading.
- [Layout.tsx](file:///Users/abubakar.siddique/projects/sdd/src/components/Layout.tsx) has no navbar actions — just a logo and an "internal" label. The bell icon and a future slot for active-job count go here.
- [src/lib/db.ts](file:///Users/abubakar.siddique/projects/sdd/src/lib/db.ts) and [migrations/0001_init.sql](file:///Users/abubakar.siddique/projects/sdd/migrations/0001_init.sql) are the migration runner and the only migration. A new `0002_import_row_data.sql` extends `import_rows` with the row payload.
- [worker.ts](file:///Users/abubakar.siddique/projects/sdd/worker.ts) writes the row outcome per row (status, error, crm_id) but doesn't store the original `email/first_name/last_name/external_id`. The new data column must be added in the same statement that flips the row to `synced` or `failed`.
- [src/pages/api/imports/[jobId]/stream.ts](file:///Users/abubakar.siddique/projects/sdd/src/pages/api/imports/[jobId]/stream.ts) and [status.ts](file:///Users/abubakar.siddique/projects/sdd/src/pages/api/imports/[jobId]/status.ts) are the two read endpoints for the status page. The same shape needs to back the new active-jobs rail and the imported-data list.

## 4. Proposed changes

### 4.1 Bootstrap commit (on `develop`)

The repo has zero commits. The plan must start by committing the existing working tree as `chore: initial scaffold (v1)`, which the new workflow rules are applied on top of. This is the only commit that lives directly on `develop`; everything else goes on feature branches.

### 4.2 Branch + commit workflow (apply now, document in `AGENTS.md`)

- Cut branch `feat/dashboard-and-workflow` from `develop` for this spec.
- Add `.gitattributes` and a `CONTRIBUTING.md` (CONTRIBUTING is explicit "how to contribute" — different from the AGENTS.md living doc; required because we're establishing a contract).
- One commit per task; commit messages follow the template in §4.3.

### 4.3 Commit template (lives in `AGENTS.md`, enforced by a `commitlint`-style note, but v1 just documents it)

```
<type>(<scope>): <subject>

<body — what & why, one short paragraph per change>

Refs: <spec-id> · Task N
```

Allowed types: `feat`, `fix`, `chore`, `docs`, `refactor`, `test`, `perf`.
Scopes for v1: `db`, `api`, `web`, `worker`, `deps`, `workflow`, `docs`, `ux`.
Subject ≤ 72 chars, imperative mood, no trailing period. Body wrapped at 100.

### 4.4 Schema migration `migrations/0002_import_row_data.sql`

```sql
ALTER TABLE import_rows ADD COLUMN email TEXT NOT NULL DEFAULT '';
ALTER TABLE import_rows ADD COLUMN first_name TEXT NOT NULL DEFAULT '';
ALTER TABLE import_rows ADD COLUMN last_name TEXT NOT NULL DEFAULT '';
ALTER TABLE import_rows ADD COLUMN external_id TEXT NOT NULL DEFAULT '';
ALTER TABLE import_rows ADD COLUMN crm_id TEXT;
-- crm_id already exists; this is a no-op kept for documentation parity.

CREATE INDEX IF NOT EXISTS idx_import_rows_job_row ON import_rows(job_id, row_number ASC);
```

`db.ts` runs both `0001` and `0002` on first open (the migration loader is already filename-sorted, so just dropping the new file is enough). New typed row shape:

```ts
export interface ImportRowRow {
  id: number;
  job_id: string;
  row_number: number;
  status: RowStatus;
  error: string | null;
  crm_id: string | null;
  email: string;
  first_name: string;
  last_name: string;
  external_id: string;
  updated_at: string;
}
```

### 4.5 Worker change — `worker.ts`

In the per-row loop, after `crm.upsertUser` returns (or throws), change the `updateRow.run(...)` call to include the row's data:

```ts
updateRow.run(
  rowStatus, rowError, crmId, isoNow(),
  row.email, row.first_name, row.last_name, row.external_id,
  jobId, row.rowNumber,
);
```

`updateRow` SQL becomes:
```sql
UPDATE import_rows
   SET status = ?, error = ?, crm_id = ?, updated_at = ?,
       email = ?, first_name = ?, last_name = ?, external_id = ?
 WHERE job_id = ? AND row_number = ?
```

This preserves backward compatibility with rows inserted by 0001 (they keep the new default `''` values), so a v1 job that completes after this PR will be fully populated.

### 4.6 Status-page UX fix — `src/pages/imports/[jobId].tsx`

- While `status === 'queued' || (status === 'processing' && total_rows === 0)`, render an **indeterminate** progress bar (animated stripes, no percentage label) and the label "waiting for first batch…". The existing `ProgressBar` gets a new `mode: 'determinate' | 'indeterminate'` prop.
- Once `total_rows > 0`, switch to the determinate bar with the percentage.
- Add a "uploading" pill that flashes briefly on first paint to signal the redirect just happened, and a "queue" pill while `status === 'queued'`. This kills the "0% / 0 rows" false negative.

### 4.7 `ProgressBar` indeterminate mode — `src/components/ProgressBar.tsx`

Add `mode` prop. When `indeterminate`, render a 30% wide bar that translates 0%→100% on a 1.4s linear loop, with no `aria-valuenow` (only `aria-busy="true"`). The same component is reused in the left-rail cards so the visual language stays consistent.

### 4.8 New API: list active jobs — `src/pages/api/imports/active.ts`

`GET /api/imports/active` returns the jobs with `status IN ('queued', 'processing')` ordered by `created_at DESC`, with the same per-job counts the status endpoint returns. Used by both the left-rail and the bell popup (which calls it on open and re-polls every 3s while open).

```ts
export function getActiveJobs(): ImportJobRow[]
```

added to `db.ts`.

### 4.9 New API: list all jobs — `src/pages/api/imports/index.ts` (GET branch)

Extend the existing route to also handle `GET`, returning `{ jobs: ImportJobRow[] }` ordered by `created_at DESC LIMIT 50`. (Keeps imports under one route surface; `index.ts` already owns the collection.) Used by the imported-data list page.

### 4.10 New API: paginated rows — `src/pages/api/imports/[jobId]/rows.ts`

`GET /api/imports/:jobId/rows?page=1&pageSize=50` returns:

```json
{ "rows": ImportRowRow[], "page": 1, "pageSize": 50, "total": 10000, "totalPages": 200 }
```

Defaults: `page=1`, `pageSize=50`, `pageSize` capped at 200. Ordered by `row_number ASC`. Used by `/imports/<jobId>/data`.

### 4.11 New query helper — `src/lib/db.ts`

```ts
export function getActiveJobs(): ImportJobRow[]
export function listJobs(limit = 50): ImportJobRow[]
export function getJobRows(jobId: string, page: number, pageSize: number):
  { rows: ImportRowRow[]; total: number }
```

### 4.12 Dashboard with left rail — `src/pages/index.tsx` (overhaul)

Layout becomes a 3-column grid: `[rail | drop zone + form | expected-columns aside]` on `md+`, stacked on mobile. The rail shows active jobs, each a card with:
- filename (truncated, mono)
- status pill (queued / processing)
- mini progress bar (uses the new `ProgressBar` component, indeterminate until first batch, determinate after)
- `succeeded / failed` counts
- "open" link → `/imports/<jobId>`

Data flow: server-renders active jobs at request time (so the page works without JS). On hydration, an `EventSource` to `/api/imports/active` updates the rail without a refresh. The SSE endpoint is a new tiny route `src/pages/api/imports/active-stream.ts` that emits on every job-status change (using a `setInterval` that diff-checks the active set, 1s tick). When `uploading` is true, the rail collapses to a skeleton card so the upload progress bar gets the focus.

### 4.13 Navbar bell + popup — `src/components/Layout.tsx`, `src/components/NotificationPopup.tsx`

- `Layout` grows a `Bell` icon (lucide-react) with an unread badge (count = number of jobs with `finished_at` after a `lastSeenAt` localStorage key).
- `NotificationPopup` is a `useState`-driven panel anchored under the bell; opens on click, closes on outside-click or Esc. Inside: a scrollable list of all jobs (from `GET /api/imports?all=1`), each with a status icon, filename, time-ago, and the same "open" link. Live refreshes every 3s while open.
- Set `lastSeenAt = now` when the user opens the popup. The bell badge updates accordingly.

### 4.14 Imported data list — `src/pages/imports/index.tsx`

A new page at `/imports` that lists every job (server-rendered from `listJobs(50)`), each row: filename, status pill, total/succeeded/failed counts, "open" button → `/imports/<jobId>/data`. Same visual language as the bell popup, full-page.

### 4.15 Paginated data table — `src/pages/imports/[jobId]/data.tsx`

`/imports/<jobId>/data` — shows the rows the worker actually wrote. Server-rendered initial page from `getJobRows(jobId, 1, 50)`. Pagination via URL params `?page=N&pageSize=M` (so the URL is shareable). Columns: `row_number, email, first_name, last_name, external_id, status, crm_id, error`. Default page size 50; selector for 25/50/100/200. Header row shows summary (filename, totals) and a "back to status" link to `/imports/<jobId>`.

### 4.16 Update the upload redirect

No change. After upload, the user lands on `/imports/<jobId>` (the existing status page) which now correctly shows the indeterminate bar until the first batch. To get to the new data table, the user clicks "open" from the bell popup or the imported-data list.

### 4.17 `AGENTS.md` updates

Add a new top-level section "6. Workflow contract" that documents:
- Default branch: `develop`.
- Per spec: `git checkout -b feat/<short-id> develop` (or `fix/`, `chore/`).
- One commit per `tasks.md` item. Subject uses the commit template in §4.3.
- PR target: `develop`. Squash-merge to keep history clean.
- When a non-obvious gotcha is found, append a dated entry to "5. Lessons learned".

### 4.18 `CONTRIBUTING.md` (new)

A short human-readable doc mirroring the workflow contract, with a one-screen example of a feature spec going from `tasks.md` to merged PR.

### 4.19 Open preview (per dev-server guideline in the web-dev skill)

After wiring everything, the dev server is left running; the user opens `http://localhost:3000` to verify the rail, bell, and pages.

## 5. Assumptions & open risks

- **Concurrent reader on `import_rows` with 1M rows.** The new `getJobRows` uses `LIMIT/OFFSET`. For v1 that's fine; if a job grows beyond ~100k rows we'll need keyset pagination. Not in scope.
- **Memory cost of storing row data.** Adds ~120 bytes per row (4 columns × ~30 chars). A 1M-row CSV is ~120 MB extra in SQLite. Acceptable for an internal tool on a single-tenant box. Noted in the spec.
- **Bell popup live updates.** Polls `GET /api/imports?all=1` every 3s; 50 jobs is tiny. If a future change lists more, switch to SSE.
- **Backfill.** Existing rows from v1 runs will have empty `email/first_name/last_name/external_id` (the `''` defaults). Acceptable: those jobs predate the new view; the data page shows the row count + status, just blank cells.
- **`AGENTS.md` vs `CONTRIBUTING.md` separation.** `AGENTS.md` is the agent operating doc, `CONTRIBUTING.md` is the human PR / commit guide. We will not merge them.
- **First commit on `develop` only.** The bootstrap commit is the one and only direct commit; everything else (the new spec) goes on `feat/dashboard-and-workflow`. We do not squash the bootstrap into a feature branch.
- **Commitlint** is *not* added as a dependency in this PR (per the "only what was asked" rule). The template is documented in `AGENTS.md` and `CONTRIBUTING.md`; a future commit can add `commitlint` + `husky` if enforcement is wanted.

## 6. Verification steps

1. `git checkout develop && git add -A && git commit -m "chore: initial scaffold (v1)"` (the bootstrap).
2. `git checkout -b feat/dashboard-and-workflow develop`.
3. Run each task as its own commit using the template. After each commit, `npm run check` and `npm run lint` must pass.
4. Migration: drop `data/sdd.sqlite`, restart `npm run dev`, hit `GET /api/imports/<someJobId>/rows?page=1&pageSize=50` and confirm `email/first_name/last_name/external_id` are populated for rows from a fresh import.
5. Old v1 jobs (if any pre-existed): the new `rows` endpoint returns `email=''` etc. for them. Confirm visually on `/imports/<oldJobId>/data`.
6. UX fix: upload a fresh 10k CSV. Open `/imports/<jobId>` in a new tab before redirect. The progress bar must be indeterminate ("waiting for first batch…") until `total_rows` becomes non-zero, then switch to determinate. No "0.0% / 0 / 0" flash.
7. Left rail: with two jobs running, open `/` and confirm both cards appear, animate, then disappear when each job finishes.
8. Bell: open the bell. Set `lastSeenAt` in localStorage to `0`. Bell shows badge count = number of jobs with `finished_at IS NOT NULL`. Click a job → navigate to `/imports/<jobId>/data`. Re-open the bell → badge clears.
9. Imported-data list: `/imports` shows all jobs, newest first. Each row links to `/imports/<jobId>/data`. Pagination works at `?page=2&pageSize=25`.
10. Final: `npm run check`, `npm run lint`, and a manual `git log --oneline` walk to confirm one-commit-per-task and that the commit subjects follow the template.

## 7. Out of scope

- WebSocket / SSE for the bell (polling is fine for v1).
- Per-row search / sort on the data table (URL params only).
- Export to CSV.
- Cross-job "select all and bulk resend" in the bell.
- Adding `commitlint` / `husky` (deferred; documented only).
- Replacing `better-sqlite3` with anything else.

## 8. Tasks (one commit each)

1. `chore: bootstrap initial scaffold on develop` — commit v1 to `develop`.
2. `chore(workflow): add AGENTS.md contract + CONTRIBUTING.md` — workflow docs.
3. `feat(db): add 0002 migration with row data columns` — schema.
4. `feat(worker): persist email/first_name/last_name/external_id per row` — worker writes the data.
5. `fix(ux): show indeterminate bar on status page until first batch` — fix the 0% / 0 rows flash.
6. `feat(api): add active-jobs, list-jobs, and paginated rows endpoints` — new read routes.
7. `feat(web): dashboard left rail with live progress` — left rail.
8. `feat(web): navbar bell + notification popup` — bell + popup.
9. `feat(web): imported-data list page (/imports)` — list page.
10. `feat(web): paginated data table page (/imports/[jobId]/data)` — data page.
11. `docs(agents): append lessons learned for v2 work` — final AGENTS.md update.

Each task lands as a single commit on `feat/dashboard-and-workflow`, then we open a PR to `develop`.
