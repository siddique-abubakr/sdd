# Tasks

Each task lands as a single commit on `feat/dashboard-and-workflow`, cut from `develop`. One commit per task per `AGENTS.md` § 6.2. Subject format: `dashboard-and-workflow: task N — <verb phrase>`. Body ends with `Refs: dashboard-and-workflow · Task N`. After every commit, `npm run check` and `npm run lint` must pass. Before opening the PR, the `codebase-doc-sync` skill MUST report 100% OK.

- [ ] **Task 1 — Add the `0002` migration with row data columns**
  - Create `migrations/0002_import_row_data.sql` adding `email`, `first_name`, `last_name`, `external_id` to `import_rows` (defaults `''`) and an index on `(job_id, row_number ASC)`.
  - Extend `ImportRowRow` in `src/lib/db.ts` with the four new fields.
  - Verify: `data/sdd.sqlite` schema shows the columns; `npm run check` passes; running the script reports the columns.

- [ ] **Task 2 — Persist row data in the worker**
  - Widen the per-row `UPDATE` in `worker.ts` to also set the four new columns, in the same statement that flips `status` to `synced`/`failed`.
  - Add a small unit-style smoke check: start the worker against a 3-row CSV, then read SQLite directly and confirm the four columns are populated.
  - Verify: `npm run check` and `npm run lint` pass.

- [ ] **Task 3 — Add new DB helpers for the rail, list, and data table**
  - In `src/lib/db.ts`, add `getActiveJobs()`, `listJobs(limit = 50)`, and `getJobRows(jobId, page, pageSize)` returning `{ rows, total }`.
  - Verify: `npm run check` passes; manual smoke by reading the helpers' queries against a 5-row test job.

- [ ] **Task 4 — Extend the status page to show an indeterminate bar**
  - Add a `mode: 'determinate' | 'indeterminate'` prop to `src/components/ProgressBar.tsx`. In indeterminate mode: no percentage label, no `X / 0` fraction, animated stripe with `aria-busy="true"`.
  - In `src/pages/imports/[jobId].tsx`, render indeterminate when `status === 'queued'` OR (`status === 'processing'` AND `total_rows === 0`). Add a "uploading" pill that flashes briefly on first paint and a "queue" pill while `status === 'queued'`.
  - Verify: open the page right after upload; the bar shows the indeterminate animation instead of `0.0%`. Once the first batch arrives, the bar switches to determinate.

- [ ] **Task 5 — Add the new API routes**
  - `GET /api/imports/active` — list active jobs.
  - `GET /api/imports/active-stream` — SSE for the rail (text/event-stream).
  - `GET /api/imports` (extend the existing `index.ts`) — list all jobs, newest 50.
  - `GET /api/imports/:jobId/rows?page=&pageSize=` — paginated rows. `pageSize` capped at 200.
  - Verify: each endpoint returns the expected shape; `npm run check` passes; cap is enforced for `pageSize=1000`.

- [ ] **Task 6 — Add the dashboard left rail**
  - Overhaul `src/pages/index.tsx` to a 3-column grid: `[rail | drop zone | expected-columns]`.
  - Server-render the active jobs at request time; on hydration, subscribe to `/api/imports/active-stream` to update the rail.
  - While `uploading`, collapse the rail to a skeleton card so the upload progress bar is the focus.
  - Reuse the new `ProgressBar` (`mode` prop) for the mini bars.
  - Verify: with two jobs running, both cards animate; when one finishes, it disappears from the rail.

- [ ] **Task 7 — Add the navbar bell + notification popup**
  - Add a `Bell` icon slot in `src/components/Layout.tsx`; render on every page.
  - Add `src/components/NotificationPopup.tsx`: panel anchored under the bell, opens on click, closes on outside-click or Esc. Lists every job with status icon, filename, time-ago, "open" link. Polls `/api/imports?all=1` every 3s while open.
  - Track `lastSeenAt` in `localStorage`; show unread-badge count for jobs whose `finished_at > lastSeenAt`.
  - Verify: opening the bell sets `lastSeenAt`; new finished jobs increment the badge; clicking a row navigates to `/imports/<jobId>/data`.

- [ ] **Task 8 — Add the imported-data list page**
  - Create `src/pages/imports/index.tsx` listing every job (newest first, up to 50) using `listJobs(50)`. Each row links to `/imports/<jobId>/data`.
  - Verify: with 30 finished jobs, all 30 appear; each link works.

- [ ] **Task 9 — Add the paginated data table page**
  - Create `src/pages/imports/[jobId]/data.tsx` rendering the rows from `getJobRows(jobId, page, pageSize)`. URL-driven pagination (`?page=N&pageSize=M`). Default page size 50; selector for 25/50/100/200. Columns: `row_number, email, first_name, last_name, external_id, status, crm_id, error`. Show summary header + "back to status" link.
  - Verify: `/imports/<jobId>/data?page=2&pageSize=25` renders rows 26–50; a `pageSize=1000` request is capped at 200.

- [ ] **Task 10 — Wire the data table into the status page and bell**
  - From `/imports/<jobId>`, add a "view data" button that links to `/imports/<jobId>/data`.
  - From the bell popup and the imported-data list, the "open" link goes to `/imports/<jobId>/data` (already the case for the bell; update the list page if needed).
  - Verify: every entry point (status page, bell, list page) navigates to the same data table for a given job.

- [ ] **Task 11 — Update `AGENTS.md` with new lessons learned**
  - Append three dated entries to § 5:
    1. The row-data column storage trade-off (single-row writes vs. CSV re-parse).
    2. The rail-vs-status-page split (left rail is active jobs, status page is the single job).
    3. The page-size cap and why it's enforced server-side.
  - Verify: `npx tsx scripts/check-doc-sync.ts` reports 100% OK (this is the final gate before opening the PR).

# Task Dependencies

- Task 1 → Task 2 (the worker can't write what doesn't exist).
- Task 2 → Task 9 (the data table reads what the worker wrote).
- Task 1, 2 → Task 3 (helpers use the new columns).
- Task 3 → Task 5 (routes use the helpers).
- Task 5 → Task 6, 7, 8, 9 (UI consumes the routes).
- Task 4 → Task 6 (rail reuses the indeterminate-capable `ProgressBar`).
- Task 6, 7, 8, 9 → Task 10 (final wiring).
- All tasks → Task 11 (final lessons + the doc-sync gate).
