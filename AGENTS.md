# AGENTS.md

A living document for anyone (human or agent) working on `sdd`. Update the **Lessons learned** section whenever you hit something non-obvious so the next agent inherits the context.

---

## 1. Project overview

`sdd` is an internal admin portal. v1 lets an operator upload a large CSV, sync each row through a third-party CRM (mocked in-app), watch live progress on a status page, and receive a mock completion email + in-app banner. No auth, single tenant, desktop-first.

## 2. Spec → tasks → checklist loop

This repo follows a spec-driven workflow. The single source of truth lives under `.trae/specs/`:

```
.trae/specs/<change-id>/
├── spec.md       # what & why (requirements + scenarios)
├── tasks.md      # ordered work items (the plan)
└── checklist.md  # verification checkpoints
```

Rules of engagement:

- Before writing code, confirm the spec is approved. If a spec doesn't exist yet, draft `spec.md` + `tasks.md` + `checklist.md` first.
- Update `tasks.md` (check the box) as you finish each task; do not silently skip or reorder.
- After implementation, walk `checklist.md` top-to-bottom and check off every box. If a checkpoint fails, add a task to `tasks.md` to address it before declaring done.
- When you discover a non-obvious gotcha, **append a dated entry to Lessons learned below** and reference it in `AGENTS.md` if future agents will trip on the same thing.

## 3. Key commands

| Command | What it does |
|---|---|
| `docker compose up -d redis` | Start local Redis 7 on port 6379 |
| `redis-cli ping` | Sanity check Redis (expect `PONG`) |
| `npm install` | Install all runtime + dev dependencies |
| `npm run dev` | Run Next.js dev server + BullMQ worker together (via `concurrently`) |
| `npm run worker` | Run only the worker process |
| `npm run seed` | Generate `data/sample-users.csv` (10k rows) |
| `npm run check` | TypeScript type-check (`tsc --noEmit`) |
| `npm run lint` | ESLint via `next lint` |
| `npm run build` | Production build |

Environment variables (see `.env.example`):

| Var | Default | Purpose |
|---|---|---|
| `REDIS_URL` | `redis://localhost:6379` | BullMQ broker |
| `DATABASE_PATH` | `./data/sdd.sqlite` | SQLite file path |
| `CRM_LATENCY_MS` | `150` | Per-row mock CRM delay |
| `CRM_ERROR_RATE` | `0.02` | Per-row mock CRM failure rate (0–1) |
| `OPS_EMAIL` | `ops@sdd.local` | Mock email recipient |

## 4. Architecture summary

- **Next.js 14 Pages Router** + TypeScript + Tailwind. Single repo, `src/pages` for the UI, `src/pages/api` for HTTP, `worker.ts` at the root for the background process.
- **SQLite (`better-sqlite3`)** for `import_jobs`, `import_rows`, `notifications_outbox`. Migrations under `migrations/`; applied on first DB open in `src/lib/db.ts`.
- **BullMQ on Redis** for job durability. One queue, `import-csv`, with concurrency 1 in v1.
- **Mock CRM** under `src/lib/crm.ts` + `src/pages/api/crm/users.ts`. Configurable latency and transient-error rate.
- **Notifications** under `src/lib/notifier.ts` — write to `notifications_outbox` + `console.log` a mock email block.
- **Live status**: `EventSource` client in `src/hooks/useJobStream.ts` → `GET /api/imports/:jobId/stream` (SSE) → updates React state.

Data flow:

```
upload page  →  POST /api/imports  →  SQLite row + BullMQ enqueue
                                          │
worker.ts (separate process)              ▼
   parse CSV stream  →  Mock CRM  →  update import_rows + import_jobs
                                          │
                              on terminal status
                                          ▼
                            notifier.sendCompletionEmail
                                          ▼
                       notifications_outbox row + console log
                                          │
status page  ←── SSE stream ←── QueueEvents + SQLite poll
```

## 5. Lessons learned

<!-- Add new entries at the TOP, dated, one short paragraph each. -->

- **2026-08-11 — Next 14 Pages Router does not use `serverExternalPackages`.** That key is App-Router only and emits "Unrecognized key(s) in object" warnings under Pages Router. Use the `webpack` callback in `next.config.js` and push `better-sqlite3` into `config.externals` for the server build instead. See `next.config.js` in this repo.
- **2026-08-11 — `better-sqlite3` connection must survive Next dev HMR.** Stash the connection on `globalThis.__sdd_db` and lazily build it; otherwise every HMR reload opens a new handle and locks the SQLite WAL file, eventually throwing `SQLITE_BUSY`. See `src/lib/db.ts`.
- **2026-08-11 — BullMQ `Queue` and `QueueEvents` take a single `connection: IORedis`, not `{ connection: IORedis }`.** Passing the wrapped object (treating `ConnectionOptions` as the type of an options object) compiles in some places but errors in others. The correct pattern is `new Queue(name, { connection: redisInstance })`. See `src/lib/queue.ts`.
- **2026-08-11 — SSE under Next 14 Pages Router.** Type the response as `NextApiResponse` (not `http.ServerResponse`) and call `res.flushHeaders?.()` after setting headers. Set `X-Accel-Buffering: no` to disable buffering through reverse proxies. See `src/pages/api/imports/[jobId]/stream.ts`.
- **2026-08-11 — `CRM_LATENCY_MS` defaults to 150ms, which makes a 10k-row CSV take ~25 min.** For local sanity checks run with `CRM_LATENCY_MS=5` (or `0` plus `CRM_ERROR_RATE=1` to exercise the failure path quickly). The env var is read once when the worker process starts, so restart the worker after changing it.
- **2026-08-11 — `EventSource` doesn't accept `timeout` via curl on macOS.** Use Node's `fetch` with `AbortSignal.timeout(2000)` (or a small `node` script with `setTimeout`) to validate SSE during smoke tests.
- **2026-08-11 — Concurrency: 1 on the BullMQ worker is intentional.** Multiple CSV jobs would each open a separate streaming read and fight for SQLite WAL locks. To scale, run multiple worker processes (each picks up one job) rather than bumping `concurrency`. Not wired in v1.
- **2026-08-11 — Per-row DB updates inside a loop are slow.** The worker batches SQLite writes every 25 rows (`BATCH_SIZE`) and emits a progress log at the same cadence. The full-row insert phase (`ROW_INSERT_BATCH = 500`) runs in a single transaction per batch.
- **2026-08-11 — The mock CRM is used directly by the worker, not via HTTP.** Calling `MockCrmClient.upsertUser()` in-process avoids a needless network hop and keeps the test deterministic. The `/api/crm/users` endpoint exists so a third party (or another process) could exercise the same mock over HTTP.

---
