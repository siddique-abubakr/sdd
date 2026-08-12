# Dashboard refresh + paginated data table — Spec

## Why

The current `/` (dashboard) and `/imports/<jobId>` (status) pages leave the operator guessing: the status page flashes `0% / 0 rows` while the worker hasn't reported its first batch, the dashboard has no way to see what's running, and there's no path from "import finished" to "let me look at the data I just imported". This spec adds a left rail with live active jobs, a navbar bell with a notification popup, an imported-data list page, and a paginated data table for each completed job. The status page is fixed to stop showing a misleading `0% / 0 rows` flash.

## What Changes

- **Schema**: new `migrations/0002_import_row_data.sql` adds `email`, `first_name`, `last_name`, `external_id` columns to `import_rows` (default `''`) and an index on `(job_id, row_number ASC)`.
- **Worker**: in the per-row loop, persist the row payload in the same UPDATE statement that flips the row's status, so the data table can render real row contents.
- **DB layer**: new helpers `getActiveJobs`, `listJobs(limit)`, and `getJobRows(jobId, page, pageSize)` in `src/lib/db.ts`.
- **New API routes**:
  - `GET /api/imports/active` — list queued + processing jobs.
  - `GET /api/imports/active-stream` — SSE for the left rail.
  - `GET /api/imports` — list all jobs (latest 50) for the imported-data page.
  - `GET /api/imports/:jobId/rows?page=&pageSize=` — paginated rows for the data table.
- **Status page UX**: `ProgressBar` gains a `mode: 'determinate' | 'indeterminate'` prop. While `status === 'queued' || (status === 'processing' && total_rows === 0)`, render indeterminate. The `0.0%` label is suppressed in indeterminate mode. An "uploading" pill flashes briefly on first paint, and a "queue" pill while `status === 'queued'`.
- **Dashboard with left rail** (`src/pages/index.tsx`): three-column grid `[rail | drop zone | expected-columns]`. Rail shows active jobs with a mini progress bar (reusing `ProgressBar`); collapses to a skeleton while `uploading`. Server-rendered initial state; SSE via `/api/imports/active-stream` on hydration.
- **Navbar bell + popup** (`src/components/Layout.tsx`, `src/components/NotificationPopup.tsx`): bell icon with unread badge backed by `localStorage.lastSeenAt`. Popup lists every job with status icon, filename, time-ago, click-through; polls /api/imports?all=1 every 3s while open (the same endpoint backs /api/imports; the bell opts into the full list via the all=1 query param).
- **Imported data list** (`src/pages/imports/index.tsx`): full-page list of every job (newest first), each row links to `/imports/<jobId>/data`.
- **Paginated data table** (`src/pages/imports/[jobId]/data.tsx`): server-rendered first page, URL-paginated (`?page=N&pageSize=M`), columns `row_number, email, first_name, last_name, external_id, status, crm_id, error`. Page size selector for 25/50/100/200.
- **`AGENTS.md` lessons learned**: append dated entries for the row-data storage, the rail-vs-status-page split, and the page-size cap.

No auth, no realtime beyond the existing SSE pattern. Notification popup polls (not SSE).

## Impact

- Affected specs: extends the v1 spec's data model and adds a row-payload storage requirement; supersedes part of the original status page behavior.
- Affected code:
  - `migrations/0002_import_row_data.sql` (new)
  - `src/lib/db.ts` (new helpers, typed `ImportRowRow` gains four new fields)
  - `worker.ts` (one-line widening of the per-row UPDATE)
  - `src/components/ProgressBar.tsx` (adds `mode` prop)
  - `src/pages/imports/[jobId].tsx` (indeterminate + pills)
  - `src/pages/index.tsx` (overhaul: 3-col grid with rail)
  - `src/components/Layout.tsx` (bell icon slot)
  - `src/components/NotificationPopup.tsx` (new)
  - `src/pages/imports/index.tsx` (new — list page)
  - `src/pages/imports/[jobId]/data.tsx` (new — data table)
  - `src/pages/api/imports/{active,active-stream,index}.ts` (new or extended)
  - `src/pages/api/imports/[jobId]/rows.ts` (new)
- External systems: none (BullMQ + Redis + SQLite unchanged).

## ADDED Requirements

### Requirement: Row payload is stored at write time

The `import_rows` table MUST have columns for `email`, `first_name`, `last_name`, `external_id`. The worker MUST write those values in the same UPDATE statement that flips the row's status to `synced` or `failed`.

#### Scenario: Fresh import populates row data
- **WHEN** a CSV with header `email,first_name,last_name,external_id` is uploaded and processed
- **THEN** `GET /api/imports/:jobId/rows?page=1&pageSize=50` returns the row's `email`, `first_name`, `last_name`, and `external_id` for every row.

#### Scenario: Pre-migration job shows blanks
- **WHEN** a job was created before migration `0002` ran
- **THEN** the row data table shows empty cells for the four new columns (the `''` default). Counts and statuses are still correct.

### Requirement: Status page never shows a misleading 0%

While the job's status is queued OR the job is processing but no rows have been reported yet, the `ProgressBar` MUST render in indeterminate mode — no percentage label, no `X / 0` fraction.

#### Scenario: First paint after upload
- **WHEN** the user is redirected from `/` to `/imports/<jobId>` and the worker has not yet reported its first batch
- **THEN** the page shows the indeterminate animation with the label "waiting for first batch…", NOT a static `0.0%` or `0 / 0`.

#### Scenario: First batch arrives
- **WHEN** the SSE `progress` event arrives with `total_rows > 0`
- **THEN** the bar switches to determinate mode, the percentage label appears, and the `X / N` fraction is rendered.

### Requirement: Dashboard shows running jobs

The dashboard at `/` MUST render a left rail listing every job that is queued or processing. Each rail card MUST show the filename, a status pill, a mini progress bar, and an "open" link to `/imports/<jobId>`. While an upload is in progress, the rail MUST collapse to a skeleton so the upload progress bar gets the focus.

#### Scenario: Two jobs running
- **WHEN** there are two jobs whose status is processing
- **THEN** the dashboard renders two cards in the rail, each with a live progress bar fed by the SSE stream.

#### Scenario: Job finishes
- **WHEN** a job's status transitions to succeeded or failed
- **THEN** its card disappears from the rail on the next SSE event (the bell popup picks it up instead).

### Requirement: Bell popup shows every job

The navbar bell MUST open a popup listing every job (any status). Each row MUST show a status icon, filename, time-ago, and an "open" link to `/imports/<jobId>/data`. An unread-badge count MUST reflect jobs whose `finished_at` is after the user's `localStorage.lastSeenAt`. The popup MUST poll /api/imports?all=1 every 3s while open.

#### Scenario: First-time visit
- **WHEN** the user opens the bell for the first time and there are 3 finished jobs in the DB
- **THEN** the bell badge shows `3`, the popup lists all 3 jobs, and opening the popup sets `lastSeenAt = now`. Reopening shows `0`.

#### Scenario: New job finishes
- **WHEN** a job finishes while the popup is closed
- **THEN** the bell badge increments to reflect the new finished job.

### Requirement: Imported data list page

A page at `/imports` MUST list every job (newest first, up to 50), with a row per job showing filename, status pill, total/succeeded/failed counts, and an "open" button to `/imports/<jobId>/data`.

#### Scenario: Many finished jobs
- **WHEN** there are 30 finished jobs
- **THEN** `/imports` shows 30 rows, newest first, each linking to its data table.

### Requirement: Paginated data table

A page at `/imports/<jobId>/data` MUST show the rows the worker actually wrote. Pagination MUST be URL-driven (`?page=N&pageSize=M`) so URLs are shareable. Columns: `row_number, email, first_name, last_name, external_id, status, crm_id, error`. Default page size 50; selector for 25/50/100/200.

#### Scenario: First page
- **WHEN** the user opens `/imports/<jobId>/data` for a 200-row job
- **THEN** the page shows rows 1–50, page selector at "1 of 4", and page size selector at "50 / page".

#### Scenario: Direct link to page 2
- **WHEN** the user opens `/imports/<jobId>/data?page=2&pageSize=25`
- **THEN** the page shows rows 26–50 with the same controls reflecting the chosen page size.

#### Scenario: Page size cap
- **WHEN** a request comes in with `pageSize=1000`
- **THEN** the server caps `pageSize` at 200 and the response reflects the cap.

## MODIFIED Requirements

### Requirement: Status page progress is real

The `/imports/<jobId>` page MUST not show a static `0.0%` or `0 / 0` when the worker has not yet reported a total. It MUST show an indeterminate bar with the label "waiting for first batch…".

### Requirement: Notification popup exists on every page

The navbar on every page (`/`, `/imports`, `/imports/<jobId>`, `/imports/<jobId>/data`) MUST render the bell icon, not just on the dashboard.

## REMOVED Requirements

None.

## Non-Goals (v1)

- WebSocket / SSE for the bell (polling is fine).
- Per-row search / sort on the data table (URL params only).
- Export to CSV.
- Cross-job "select all and bulk resend" in the bell.
- Replacing `better-sqlite3` with anything else.
- Adding commitlint / husky (the workflow contract documents the commit template only).
- Multi-tenant data isolation.
