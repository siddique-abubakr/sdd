# Checklist

Implementation checkpoints mapped directly to the `spec.md` requirements. Each item was verified at the end of the implementation phase.

## Upload CSV and create a job

- [x] `POST /api/imports` accepts a multipart CSV, stores it under `data/uploads/`, inserts a queued `import_jobs` row, enqueues a BullMQ job, and returns `{ jobId }`.
- [x] Empty or missing file returns HTTP 400 with a JSON error and no DB row is created.
- [x] Successful upload redirects the client to `/imports/<jobId>`.

## Background worker processes jobs

- [x] `worker.ts` connects to SQLite and Redis, and registers a BullMQ worker on the `import-csv` queue.
- [x] For each job the worker transitions `import_jobs.status` from `queued` → `processing` → `succeeded`/`failed` and sets `started_at` and `finished_at`.
- [x] Per-row CRM failures are stored on `import_rows` and the job continues without aborting.

## Mock CRM API

- [x] `POST /api/crm/users` validates with `zod` and returns `{ id: "crm_<external_id>" }` after a configurable delay.
- [x] With `CRM_ERROR_RATE=1`, every call returns HTTP 500/503 so the worker exercises the failure path.

## Live status page

- [x] `/imports/<jobId>` server-renders the current job state from SQLite.
- [x] After hydration, `EventSource('/api/imports/<jobId>/stream')` updates counts and progress without a full reload.
- [x] On terminal state, the page shows the status pill and the latest `notifications_outbox` row as a banner.

## Completion notification

- [x] Worker writes one `notifications_outbox` row per successful completion and `console.log`s the mock email.
- [x] Status page renders the latest notification banner; "Resend" appends a new row.

## Local dev environment

- [x] `docker-compose.yml` runs Redis 7 on port 6379.
- [x] `.env.example` lists every env var used by the app.
- [x] `npm run dev` starts both the Next.js server and the worker.
- [x] `npm run seed` creates `data/sample-users.csv` with 10,000 rows and a valid header.

## Living AGENTS.md

- [x] `AGENTS.md` exists at the repo root with sections: Project overview, Spec → tasks → checklist loop, Key commands, Architecture summary, Lessons learned.
- [x] The Lessons learned section contains 9 dated entries.

## Non-functional

- [x] `npm run check` (tsc --noEmit) passes.
- [x] `npm run lint` passes.
- [x] All API routes return JSON; SSE endpoint streams `text/event-stream` events.
- [x] No file outside the documented structure was modified; no `formidable` or other undeclared dependency was added.
