# Checklist

## Schema + worker

- [ ] `migrations/0002_import_row_data.sql` exists and adds `email`, `first_name`, `last_name`, `external_id` (default `''`) plus the `(job_id, row_number ASC)` index.
- [ ] `ImportRowRow` in `src/lib/db.ts` reflects the new columns.
- [ ] `worker.ts` writes the four columns in the same `UPDATE` that flips the row's status.
- [ ] Running a fresh import populates all four columns; pre-migration jobs show blanks (the `''` default).

## Status page UX fix

- [ ] `ProgressBar` accepts a `mode: 'determinate' | 'indeterminate'` prop; indeterminate mode hides the percentage label and the `X / 0` fraction.
- [ ] On first paint, the status page shows the indeterminate animation instead of a static `0.0%`.
- [ ] Once the first batch arrives, the bar switches to determinate and shows `X / N`.
- [ ] The status page has a "uploading" pill on first paint and a "queue" pill while `status === 'queued'`.

## API routes

- [ ] `GET /api/imports/active` returns queued + processing jobs.
- [ ] `GET /api/imports/active-stream` returns `text/event-stream`.
- [ ] `GET /api/imports` (extended `index.ts`) returns the latest 50 jobs.
- [ ] `GET /api/imports/:jobId/rows` returns `{ rows, page, pageSize, total, totalPages }`. `pageSize` is capped at 200 server-side.

## DB helpers

- [ ] `getActiveJobs()`, `listJobs(limit = 50)`, and `getJobRows(jobId, page, pageSize)` exist in `src/lib/db.ts`.

## Dashboard rail

- [ ] `src/pages/index.tsx` renders a 3-column grid: `[rail | drop zone | expected-columns]`.
- [ ] Active jobs are server-rendered; the rail updates via SSE on hydration.
- [ ] The rail collapses to a skeleton during upload so the upload progress bar is the focus.

## Bell popup

- [ ] The `Bell` icon renders on every page (not just the dashboard).
- [ ] The popup lists every job with status icon, filename, time-ago, and "open" link.
- [ ] The badge count reflects `lastSeenAt`; the popup sets it on open and polls every 3s.
- [ ] Clicking a job navigates to `/imports/<jobId>/data`.

## Imported data list

- [ ] `src/pages/imports/index.tsx` lists every job (newest first, up to 50).
- [ ] Each row links to `/imports/<jobId>/data`.

## Paginated data table

- [ ] `src/pages/imports/[jobId]/data.tsx` renders `row_number, email, first_name, last_name, external_id, status, crm_id, error`.
- [ ] Pagination is URL-driven (`?page=N&pageSize=M`).
- [ ] Page size selector: 25/50/100/200, default 50.
- [ ] Summary header (filename, totals) + "back to status" link present.

## Wiring

- [ ] The status page has a "view data" button → `/imports/<jobId>/data`.
- [ ] The bell popup, the imported-data list, and the status page all navigate to the same data table for a given job.

## Workflow + non-functional

- [ ] Each task landed as its own commit on `feat/dashboard-and-workflow` with the subject format `dashboard-and-workflow: task N — <verb phrase>` and `Refs: dashboard-and-workflow · Task N` at the end of the body.
- [ ] `AGENTS.md` § 5 has three new dated lessons for this spec.
- [ ] `npm run check` passes.
- [ ] `npm run lint` passes.
- [ ] `npx tsx scripts/check-doc-sync.ts` reports 100% OK (final gate before the PR is opened).
