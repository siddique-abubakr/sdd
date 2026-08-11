# Plan: `sdd` — Admin Portal with CSV Import & CRM Sync

## 1. Summary

` sdd ` is an internal admin portal for the enterprise team. The v1 feature lets an operator upload a large CSV of user records, kick off a background job that syncs each row through a third-party CRM API (mocked in-app for now), and watch live progress on a status page. On completion the operator is notified in-app and via a (mocked) email.

The product is being built greenfield in an empty directory. The MVP is sized to one operator, one CSV at a time, and one background worker process — enough to prove the import → sync → notify → status flow end-to-end with a production-shaped architecture.

## 2. Decisions Locked With User

| Area | Decision |
|---|---|
| Stack | Next.js 14 (Pages Router) + TypeScript + SQLite (better-sqlite3) |
| Job execution | External job queue — BullMQ on Redis |
| Redis hosting | Local Redis via `docker-compose.yml` (`redis://localhost:6379`) |
| CRM source | Mock CRM API in this app (`/api/crm/*`) |
| Notifications | In-app banner on status page + mock SMTP (logged to console + stored in `outbox` table) |
| Auth | No auth — single-tenant internal tool, open to anyone with the URL |

## 3. Current State Analysis

`/Users/abubakar.siddique/projects/sdd` is a fully empty directory. No `package.json`, no source, no `.git`, no hidden config files. The project will be initialized from scratch.

The only existing artifacts are the web-dev skill templates, which we will follow for project shape and docs:

- [web-dev-guideline.md](file:///Users/abubakar.siddique/.trae/builtin/trae/default/skills/web-dev--i18n--external/web-dev-guideline.md) — initialization, code quality, and handbooks.
- [web-docs-guideline.md](file:///Users/abubakar.siddique/.trae/builtin/trae/default/skills/web-dev--i18n--external/web-docs-guideline.md) — PRD + Technical Architecture templates (translated to English since the user wrote in English).

The "add a new skill" guideline that says to use `vite-init` templates is from the web-dev skill; it is **not appropriate here** because the user explicitly asked for Next.js + SQLite, not React + Vite. We will scaffold Next.js directly and reuse the skill's other constraints (project structure, component sizing, design quality, etc.).

## 4. Target Architecture (one paragraph)

Next.js Pages Router app. A file-upload page POSTs a multipart CSV to a Route Handler, which streams it to disk, enqueues a BullMQ job, and returns a `jobId`. A separate Node.js worker process (started alongside the dev server) picks up the job, parses the CSV row-by-row with `csv-parse`, and for each row calls the mock CRM API (a sibling Route Handler with simulated latency and a configurable error rate). Progress (`processed`, `succeeded`, `failed`) is persisted to SQLite on each chunk and pushed to Redis. The status page reads from SQLite and subscribes to a Server-Sent Events stream to update in real time. On terminal status, the worker writes a notification record to `notifications_outbox` and logs a "mock email" line; the status page surfaces the latest notification as a banner.

## 5. Proposed Changes

### 5.1 Project scaffold

**What / Why:** Initialize a Next.js Pages Router project with TypeScript, ESLint, Tailwind, App layout, and the directory structure the skill mandates. Done by running `create-next-app` with explicit flags (no interactive prompts).

**Files to create:**

- `package.json` — Next 14, React 18, TypeScript, better-sqlite3, bullmq, ioredis, csv-parse, papaparse (or csv-parse only), zod, lucide-react, tailwindcss, postcss, autoprefixer, @types/*.
- `tsconfig.json` — strict mode, paths alias `@/*`.
- `next.config.js` — minimal, enables `experimental.serverComponentsExternalPackages: ['better-sqlite3']` not needed for Pages Router, but we will mark `better-sqlite3` as external for server.
- `tailwind.config.ts`, `postcss.config.js`, `src/styles/globals.css`.
- `docker-compose.yml` — single `redis:7-alpine` service on port 6379.
- `.env.example` — `REDIS_URL=redis://localhost:6379`, `CRM_ERROR_RATE=0.02`, `CRM_LATENCY_MS=150`, `DATABASE_PATH=./data/sdd.sqlite`.
- `.gitignore` — `node_modules`, `.next`, `data/*.sqlite*`, `uploads/*`, `.env`.
- `src/pages/_app.tsx` — global CSS, layout wrapper.
- `src/pages/_document.tsx` — base HTML, font preload.
- `src/pages/index.tsx` — landing → upload page (see 5.5).
- `src/pages/imports/[jobId].tsx` — status page (see 5.6).
- `src/components/Layout.tsx`, `src/components/StatCard.tsx`, `src/components/ProgressBar.tsx`, `src/components/NotificationBanner.tsx` — reusable UI primitives.
- `src/lib/db.ts` — better-sqlite3 connection, runs migrations on first import.
- `src/lib/queue.ts` — BullMQ Queue + QueueEvents factory, lazily connected.
- `src/lib/crm.ts` — typed CrmClient interface + `MockCrmClient` implementation (configurable latency/error rate).
- `src/lib/parser.ts` — CSV stream parser (csv-parse in streaming mode).
- `src/lib/notifier.ts` — `sendCompletionEmail(job)` writes a row to `notifications_outbox` and `console.log`s the "sent" email.
- `migrations/0001_init.sql` — schema (see 5.4).
- `worker.ts` — standalone Node entrypoint started by `npm run worker` that opens the same SQLite DB and the BullMQ Worker, processes `import-csv` jobs.
- `scripts/seed.ts` — optional: generates a sample 10k-row CSV at `data/sample-users.csv` for manual testing.

**How to scaffold (exact commands):**

```bash
cd /Users/abubakar.siddique/projects/sdd
npx --yes create-next-app@14 . --ts --tailwind --eslint --app=false --src-dir --import-alias "@/*" --use-npm --no-turbo
# Then strip out the app/ directory (since we want Pages Router) and replace src/pages contents as below.
```

If `--app=false` is rejected on the installed version, fall back to: scaffold with app router, delete `src/app/`, add the Pages Router files under `src/pages/`, set `next.config.js` accordingly. The user will be told which path was taken.

### 5.2 Directory layout (after scaffold)

```
/Users/abubakar.siddique/projects/sdd
├─ docker-compose.yml
├─ next.config.js
├─ package.json
├─ tailwind.config.ts
├─ postcss.config.js
├─ tsconfig.json
├─ .env.example
├─ .gitignore
├─ migrations/
│  └─ 0001_init.sql
├─ data/                  # gitignored, holds sqlite db + uploads
├─ scripts/
│  └─ seed.ts
├─ worker.ts              # BullMQ worker entrypoint
├─ src/
│  ├─ pages/
│  │  ├─ _app.tsx
│  │  ├─ _document.tsx
│  │  ├─ index.tsx
│  │  └─ imports/[jobId].tsx
│  ├─ pages/api/
│  │  ├─ imports/
│  │  │  ├─ index.ts          # POST: upload + enqueue
│  │  │  └─ [jobId]/
│  │  │     ├─ status.ts      # GET: full job row + counts
│  │  │     └─ stream.ts      # GET: SSE of progress events
│  │  └─ crm/
│  │     └─ users.ts          # POST: mock CRM upsert
│  ├─ components/
│  │  ├─ Layout.tsx
│  │  ├─ StatCard.tsx
│  │  ├─ ProgressBar.tsx
│  │  └─ NotificationBanner.tsx
│  ├─ hooks/
│  │  └─ useJobStream.ts      # EventSource client for /api/imports/:id/stream
│  ├─ lib/
│  │  ├─ db.ts
│  │  ├─ queue.ts
│  │  ├─ parser.ts
│  │  ├─ crm.ts
│  │  └─ notifier.ts
│  └─ styles/
│     └─ globals.css
```

### 5.3 Dependencies (the user asked to review these)

Runtime:
- `next@14`, `react@18`, `react-dom@18`
- `better-sqlite3` — synchronous SQLite, ideal for the small load + simple worker code
- `bullmq` — durable background jobs on Redis
- `ioredis` — required by BullMQ
- `csv-parse` — streaming CSV parser, no row-count cap
- `zod` — request and CSV-row validation
- `lucide-react` — icons (per skill icon guideline)
- `nanoid` — short upload/job IDs

Dev:
- `typescript`, `@types/node`, `@types/react`, `@types/react-dom`, `@types/better-sqlite3`
- `tailwindcss`, `postcss`, `autoprefixer`
- `eslint`, `eslint-config-next`
- `tsx` — to run `worker.ts` and `scripts/seed.ts` directly in TS
- `concurrently` — to run `next dev` + `worker` in one command during development

The user reviews this list before install; we will not run `npm install` until they approve.

### 5.4 Data model

`migrations/0001_init.sql`:

```sql
CREATE TABLE IF NOT EXISTS import_jobs (
  id              TEXT PRIMARY KEY,
  filename        TEXT NOT NULL,
  status          TEXT NOT NULL,           -- queued | processing | succeeded | failed
  total_rows      INTEGER NOT NULL DEFAULT 0,
  processed_rows  INTEGER NOT NULL DEFAULT 0,
  succeeded_rows  INTEGER NOT NULL DEFAULT 0,
  failed_rows     INTEGER NOT NULL DEFAULT 0,
  error_message   TEXT,
  started_at      TEXT,
  finished_at     TEXT,
  created_at      TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS import_rows (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id      TEXT NOT NULL,
  row_number  INTEGER NOT NULL,
  status      TEXT NOT NULL,              -- pending | synced | failed
  error       TEXT,
  crm_id      TEXT,
  updated_at  TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (job_id) REFERENCES import_jobs(id)
);
CREATE INDEX IF NOT EXISTS idx_import_rows_job ON import_rows(job_id, status);

CREATE TABLE IF NOT EXISTS notifications_outbox (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id      TEXT NOT NULL,
  kind        TEXT NOT NULL,              -- email
  recipient   TEXT NOT NULL,
  subject     TEXT NOT NULL,
  body        TEXT NOT NULL,
  sent_at     TEXT NOT NULL DEFAULT (datetime('now'))
);
```

Migrations are applied by `src/lib/db.ts` on first import using a simple `exec` of the SQL file; no migration tool needed at this size.

### 5.5 Upload page — `src/pages/index.tsx`

- Hero with the product name and one-sentence description.
- A drop zone (file input styled with Tailwind) that accepts `.csv`.
- On submit: `POST /api/imports` with `multipart/form-data`. Show optimistic progress bar that animates while the upload completes.
- On success: `router.push('/imports/' + jobId)`.
- Empty state hint: "Drop a CSV with columns: `email, first_name, last_name, external_id`."

### 5.6 Status page — `src/pages/imports/[jobId].tsx`

- Server-rendered initial state from SQLite (so it works without JS).
- After hydration, `useJobStream(jobId)` opens `EventSource('/api/imports/' + jobId + '/stream')` and patches local state.
- Displays: filename, status pill, total/processed/succeeded/failed stat cards, an animated progress bar.
- When `status === 'succeeded'` or `failed`, renders `NotificationBanner` reading the latest row from `notifications_outbox` (and a manual "Resend notification" button that re-calls the notifier).
- Error / failed-rows list (collapsible, capped at 50 rows for v1).

### 5.7 API surface

| Method | Path | Purpose |
|---|---|---|
| POST | `/api/imports` | Accept CSV upload, save under `data/uploads/`, insert `import_jobs` row, enqueue BullMQ job, return `{ jobId }`. |
| GET  | `/api/imports/:jobId/status` | Return current job + aggregate counts. |
| GET  | `/api/imports/:jobId/stream` | SSE: emits `progress` and `done` events sourced from BullMQ `QueueEvents` + SQLite polls. |
| POST | `/api/imports/:jobId/resend-notification` | Re-invokes notifier for the given job. |
| POST | `/api/crm/users` | Mock CRM upsert. Validates with zod, sleeps `CRM_LATENCY_MS`, throws on a random `CRM_ERROR_RATE` of requests. |

All APIs return JSON; upload uses `incomingMessage` multipart via the built-in `formidable`-free approach: read the request body stream and pipe to a temp file, then parse.

### 5.8 Background worker — `worker.ts`

- Connects to the same SQLite file (with a second process connection).
- `new Worker('import-csv', async (job) => { ... }, { connection })`.
- For each job:
  1. Update `import_jobs.status = 'processing'`, `started_at = now`.
  2. Open the uploaded CSV as a read stream, pipe through `csv-parse` in row mode.
  3. Insert `import_rows` in a transaction (batched by 500) on first pass to seed counts.
  4. For each row, `await crmClient.upsertUser(row)`, update the row's status.
  5. Every 25 rows: update `import_jobs` aggregate counts and publish a `progress` event through BullMQ `QueueEvents`.
  6. On end: set `status = 'succeeded'` (or `failed` if any rows failed but the job itself didn't crash), call `notifier.sendCompletionEmail(job)`.
- Concurrency: 1 (one CSV at a time per worker). Easily bumped later by scaling the worker process.

### 5.9 Notifications

`sendCompletionEmail(job)`:
- Inserts one row into `notifications_outbox` with recipient `ops@sdd.local` (configurable via `OPS_EMAIL` env).
- `console.log`s a clearly formatted "📧 Mock email sent" block (subject, body summary) so the user can verify in the worker terminal.

The status page queries `notifications_outbox` to render the banner. SSE `done` event triggers the banner to appear with a small slide-in.

### 5.10 Mock CRM

`src/lib/crm.ts`:

```ts
export interface CrmUser { external_id: string; email: string; first_name: string; last_name: string; }
export interface CrmClient {
  upsertUser(user: CrmUser): Promise<{ id: string }>;
}
```

`MockCrmClient`:
- Sleeps `CRM_LATENCY_MS` (default 150) per call.
- With probability `CRM_ERROR_RATE` (default 0.02), throws `CrmTransientError` to exercise retry/row-failure paths.
- Returns a deterministic `crm_id` derived from `external_id` for stable test assertions.

### 5.11 Design direction (skill requires a bold aesthetic choice)

For an internal admin tool, go **refined industrial / utilitarian** rather than playful:

- Palette: zinc-950 background, zinc-100 text, single accent `emerald-400` for "success / running", `rose-400` for "failed", `amber-400` for "queued". Sharp 1px borders, no rounded blobs.
- Typography: `IBM Plex Mono` for all numeric/ID displays and CSV column values; `IBM Plex Sans` for everything else. (Loaded via `next/font/google`.)
- Layout: 12-col grid on the status page, monospace tabular numbers, ASCII-style status indicators (`[ OK ]`, `[ -- ]`, `[FAIL]`) alongside the colored pills — nods to ops dashboards without going full retro.
- Motion: a single staggered reveal on page load (50ms steps on stat cards), CSS-only animated progress bar that tracks `processed/total`, no scroll-triggered effects.
- Background: a faint fixed grid (1px lines every 32px) in zinc-900/40 to give the page depth without distraction.

This deliberately avoids the "purple-gradient on white" trap and keeps the tool feeling like a real internal admin product.

### 5.12 Dev workflow

`package.json` scripts:

```json
{
  "dev":       "concurrently -k -n web,worker -c blue,magenta \"next dev\" \"tsx watch worker.ts\"",
  "build":     "next build && tsc -p tsconfig.json",
  "start":     "concurrently -k -n web,worker \"next start\" \"node --import tsx/esm worker.ts\"",
  "worker":    "tsx worker.ts",
  "seed":      "tsx scripts/seed.ts",
  "lint":      "next lint",
  "check":     "tsc --noEmit"
}
```

To run locally: `docker compose up -d redis && npm run dev` (or two terminals: `npm run dev` + `npm run worker`).

## 6. Assumptions & Open Risks

- **Next.js + better-sqlite3 in dev**: Pages Router with API routes + a separate worker process keeps `better-sqlite3` out of the Next.js bundler. If we hit "package not found in client bundle" warnings we add `serverComponentsExternalPackages` analog for Pages: `experimental.serverComponentsExternalPackages` is App-Router-only, so we rely on `next.config.js` `webpack` config to mark `better-sqlite3` as external on the server build.
- **SSE through Next dev**: works with API routes returning `text/event-stream` and using `res.write` directly; no extra libs.
- **CSV size**: 1M-row CSVs are in scope per the user ("large CSVs"). The streaming parser + per-row DB writes inside transactions keeps memory bounded.
- **No auth**: anyone with the URL can upload. Acceptable for an internal MVP; will be called out in the README.
- **BullMQ retries**: not wired in v1 — a failing row goes into `import_rows.status = 'failed'`, the job continues. The user can request retry semantics in a follow-up.
- **No tests scaffolded in v1**: per "do what has been asked; nothing more", we ship the feature first. We will add a smoke test (Vitest) for the mock CRM and parser only if the user asks.

## 7. Verification Steps

After implementation, verify with:

1. `docker compose up -d redis` — confirm `redis-cli ping` returns PONG.
2. `npm run dev` — both `web` and `worker` processes start cleanly.
3. `npm run seed` — produces `data/sample-users.csv` with 10,000 synthetic rows.
4. Open `http://localhost:3000`, upload `data/sample-users.csv`.
5. Redirect lands on `/imports/<jobId>`. The page shows `queued` → `processing` with a live progress bar, then `succeeded` with the green banner and the "📧 Mock email sent" line in the worker terminal.
6. Force a failure: set `CRM_ERROR_RATE=1` in `.env`, restart, re-upload — verify the job ends with `failed_rows > 0`, error list populates, banner reads red.
7. `sqlite3 data/sdd.sqlite 'select count(*), status from import_rows group by status;'` — counts match the on-page stats.
8. `npm run check` (TypeScript) and `npm run lint` pass with no errors.

## 8. Out of Scope (explicit non-goals for this iteration)

- User accounts, roles, SSO.
- Real SMTP / Resend / SendGrid integration.
- Webhook-based completion notifications.
- Multi-tenant data isolation.
- Job retry / DLQ semantics for transient CRM errors (rows fail, job continues).
- Horizontal worker scaling.
- A React Native / mobile view (desktop-first per the web-dev skill default).
