# CSV Import & CRM Sync — Spec

## Why

The enterprise team needs an internal admin portal where an operator can upload large user CSVs, sync each row through a third-party CRM, watch live progress, and be notified when the import finishes. v1 must prove the upload → background job → progress → notify loop end-to-end with a production-shaped architecture, even though the CRM is mocked in this iteration.

## What Changes

- Scaffold a new Next.js 14 (Pages Router) + TypeScript project at the repo root.
- Add a SQLite layer (`better-sqlite3`) for jobs, per-row status, and an outbox of notifications.
- Add a BullMQ-backed job queue running on a local Redis (Docker) for durable background processing.
- Add a standalone Node worker process that streams CSVs and calls the CRM per row.
- Add a mock CRM API (`/api/crm/users`) with configurable latency and a tunable error rate.
- Add an upload page (landing) and a per-job status page with Server-Sent Events live updates.
- Add a notifications module: writes to `notifications_outbox` and logs a "mock email" line; the status page renders the latest notification as a banner.
- Add `docker-compose.yml` for local Redis, `.env.example` for configuration, a `seed` script that generates a sample CSV, and a `dev` script that runs web + worker together.
- Add `AGENTS.md` as a living doc capturing lessons learned during implementation.

No authentication (single-tenant internal tool, explicit user decision).

## Impact

- Affected specs: this is the first / only spec for the `sdd` repo.
- Affected code: brand-new project; nothing pre-existing to migrate.
- External systems: local Redis (Docker); in-app mock CRM; no third-party CRM call in v1.

## ADDED Requirements

### Requirement: Upload CSV and create a job

The system SHALL accept a CSV file upload from the landing page, persist the file to local disk, create an `import_jobs` row in SQLite, and enqueue a BullMQ job whose payload references the file path and the new `jobId`. The upload endpoint SHALL return `{ jobId }` and the client SHALL redirect to `/imports/<jobId>`.

#### Scenario: Valid CSV upload
- **WHEN** the operator submits a non-empty `.csv` with a recognized header row
- **THEN** a new `import_jobs` row is created with `status = 'queued'`, the file is stored under `data/uploads/`, a BullMQ job is enqueued, and the client is redirected to `/imports/<jobId>`.

#### Scenario: Empty or missing file
- **WHEN** the operator submits a request with no file or an empty file
- **THEN** the API returns HTTP 400 with a JSON error and no job is created.

### Requirement: Background worker processes jobs

A standalone Node worker process SHALL consume BullMQ `import-csv` jobs. For each job, the worker SHALL stream-parse the CSV row-by-row, mark rows as `synced` or `failed` in SQLite, aggregate counts on the parent job, and call the notifier on terminal state.

#### Scenario: Successful job
- **WHEN** the worker processes a job and all rows sync without throwing
- **THEN** `import_jobs.status` ends as `succeeded`, `finished_at` is set, and a completion notification is written to `notifications_outbox`.

#### Scenario: Per-row CRM failure
- **WHEN** the mock CRM throws a transient error for a row
- **THEN** that row is marked `failed` with the error message stored, the job continues with the remaining rows, and the final `failed_rows` count is reflected on the status page.

### Requirement: Mock CRM API

The system SHALL expose `POST /api/crm/users` that validates the payload with `zod`, sleeps a configurable duration, and (for v1) returns a deterministic `crm_id` or throws a transient error at a configurable rate.

#### Scenario: Happy path upsert
- **WHEN** a valid `{ external_id, email, first_name, last_name }` is posted and the random error check passes
- **THEN** the endpoint returns `{ id: "crm_<external_id>" }` after sleeping `CRM_LATENCY_MS` ms.

#### Scenario: Configured failure injection
- **WHEN** `CRM_ERROR_RATE=1` is set in env
- **THEN** every call throws `CrmTransientError` so the worker exercises the per-row failure path.

### Requirement: Live status page

The system SHALL render `/imports/<jobId>` with the job's current state. On hydration, the page SHALL open an `EventSource` against `/api/imports/<jobId>/stream` and update the visible progress, counts, and notification banner in real time. The page MUST also render correctly with JavaScript disabled by reading from SQLite on the server.

#### Scenario: Job still processing
- **WHEN** `import_jobs.status = 'processing'` and new progress events arrive
- **THEN** the stat cards, progress bar, and percentage update without a full page reload.

#### Scenario: Job finished
- **WHEN** the SSE stream emits a `done` event for a `succeeded` or `failed` job
- **THEN** the page shows the terminal status pill and renders the latest row from `notifications_outbox` as a banner.

### Requirement: Completion notification

On job completion, the worker SHALL write a row to `notifications_outbox` (kind = `email`) and `console.log` a clearly formatted "📧 Mock email sent" block including recipient, subject, and a short body summary. The status page SHALL query this table to render the banner; a "Resend" button on the page SHALL re-invoke the notifier and append a new row.

#### Scenario: Successful completion
- **WHEN** a job transitions to `succeeded`
- **THEN** one new `notifications_outbox` row exists for the job and the worker logs the mock email block.

### Requirement: Local dev environment

The repository SHALL include a `docker-compose.yml` running Redis 7 on port 6379, an `.env.example` listing every env var used by the app, a `dev` npm script that runs the Next.js server and the worker concurrently, and a `seed` script that generates a 10,000-row sample CSV under `data/sample-users.csv`.

#### Scenario: Fresh clone to running app
- **WHEN** a developer runs `docker compose up -d redis && npm install && npm run dev`
- **THEN** the app is reachable at `http://localhost:3000` and the worker is processing jobs in the same terminal session.

### Requirement: Living AGENTS.md

The repository SHALL contain an `AGENTS.md` at the root that documents the agent workflow, the spec → tasks → checklist loop, key commands, and a "Lessons learned" section that gets updated as work proceeds.

#### Scenario: Lesson captured
- **WHEN** a non-obvious decision, bug, or workaround is discovered during implementation
- **THEN** a short dated entry is appended to the Lessons learned section so future agents inherit the context.

## MODIFIED Requirements

None. This is a greenfield project; no pre-existing requirements to modify.

## REMOVED Requirements

None.

## Non-Goals (v1)

- User accounts, roles, SSO.
- Real SMTP / Resend / SendGrid integration (notifications are mock-only).
- Webhook-based completion notifications.
- Multi-tenant data isolation.
- BullMQ retry/DLQ semantics for transient CRM errors (rows fail, job continues).
- Horizontal worker scaling.
- Mobile / responsive views beyond what Tailwind gives us by default (desktop-first per the web-dev skill).
