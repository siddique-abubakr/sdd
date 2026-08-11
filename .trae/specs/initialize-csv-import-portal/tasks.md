# Tasks

Each task lists what to build, the files it touches, and how to verify. Tasks are ordered; later tasks depend on earlier ones.

- [x] **Task 1 — Scaffold Next.js 14 project (Pages Router, TS, Tailwind)**
  - Wrote `package.json`, `tsconfig.json`, `next.config.js`, `next-env.d.ts`, `tailwind.config.ts`, `postcss.config.js`, `.eslintrc.json`, `.gitignore`, `.dockerignore`, `data/.gitkeep`, `src/styles/globals.css`, `src/pages/_app.tsx`, `src/pages/_document.tsx`, `src/pages/index.tsx`.
  - Verify: `npm run dev` shows the app on `http://localhost:3000` and `npm run check` passes. ✅ Done.

- [x] **Task 2 — Install and pin dependencies**
  - Pinned versions in `package.json`. `npm install` succeeded (469 packages).
  - Scripts: `dev`, `build`, `start`, `worker`, `seed`, `check`, `lint`. ✅ Done.

- [x] **Task 3 — Configure Next.js to treat native modules as external**
  - `next.config.js` adds `better-sqlite3` to `config.externals` for the server build. ✅ Done.
  - Verified: dev server compiled the `/api/imports` route without errors.

- [x] **Task 4 — Add SQLite layer + initial migration**
  - `migrations/0001_init.sql` + `src/lib/db.ts` (HMR-safe singleton). ✅ Done.
  - Verified: SQLite file created on first request; `.schema` lists `import_jobs`, `import_rows`, `notifications_outbox`.

- [x] **Task 5 — Add BullMQ queue helper and Redis via Docker**
  - `docker-compose.yml` (redis:7-alpine), `.env.example`, `src/lib/queue.ts`. ✅ Done.
  - Verified: `docker compose up -d redis` → container healthy; `queue.ts` connects without throwing.

- [x] **Task 6 — Add mock CRM module + endpoint**
  - `src/lib/crm.ts` + `src/pages/api/crm/users.ts`. ✅ Done.
  - Verified: `POST /api/crm/users` returns `{ id: "crm_42" }` on happy path; with `CRM_ERROR_RATE=1` all calls return 500/503.

- [x] **Task 7 — Add upload API route**
  - `src/pages/api/imports/index.ts` (no `formidable` dep — custom multipart parser). ✅ Done.
  - Verified: `POST /api/imports` returns `{ jobId }` and inserts a queued row; malformed multipart and empty files return HTTP 400.

- [x] **Task 8 — Add status and SSE API routes**
  - `status.ts`, `stream.ts` (SSE), `resend-notification.ts`. ✅ Done.
  - Verified: `/api/imports/:id/status` returns `{ job, notification }`; `/api/imports/:id/stream` emits `snapshot` + `done` events over `text/event-stream`; resend returns the new notification row.

- [x] **Task 9 — Add the worker process**
  - `worker.ts` (BullMQ worker + sqlite + streaming CSV). ✅ Done.
  - Verified: `npm run dev` (which runs `next dev` + `tsx watch worker.ts` concurrently) processed a 10k-row CSV end-to-end.

- [x] **Task 10 — Add notifications module**
  - `src/lib/notifier.ts` writes to `notifications_outbox` and logs a "📧 Mock email sent" block. ✅ Done.
  - Wired into worker's terminal-state branch and the resend endpoint. Verified.

- [x] **Task 11 — Build the upload page UI**
  - `src/pages/index.tsx` — drop zone, optimistic XHR upload with progress, redirect on success. ✅ Done.

- [x] **Task 12 — Build the status page UI**
  - `src/pages/imports/[jobId].tsx` + `src/hooks/useJobStream.ts` + `Layout`, `StatCard`, `ProgressBar`, `NotificationBanner` components. ✅ Done.
  - Verified: server-rendered initial state + client-side SSE updates + terminal banner.

- [x] **Task 13 — Add the seed script**
  - `scripts/seed.ts` writes `data/sample-users.csv` (10k rows). ✅ Done.
  - Verified: `npm run seed` runs and produces the file.

- [x] **Task 14 — Author `AGENTS.md` and update it as work progresses**
  - `AGENTS.md` at repo root with Project overview, Spec loop, Key commands, Architecture summary, Lessons learned. ✅ Done.
  - 9 dated lessons captured.

- [x] **Task 15 — End-to-end verification (per spec checklist)**
  - `docker compose up -d redis` ✅
  - `npm run dev` runs web + worker ✅
  - `npm run seed` creates sample CSV ✅
  - Upload 10k CSV → status went `queued → processing → failed` (216/10000 failed at 2% error rate); banner + mock email logged ✅
  - Set `CRM_ERROR_RATE=1` → all rows fail; status `failed`, banner + email log correct ✅
  - Pure-success path verified: 3/3 synced, status `succeeded`, subject contains "completed" ✅
  - `npm run check` (tsc --noEmit) passes ✅
  - `npm run lint` (next lint) passes with no warnings or errors ✅

# Task Dependencies

- Task 1 → Task 2
- Task 2 → Task 3
- Task 3 → Task 4, Task 5
- Task 4 + Task 5 → Task 6, Task 7, Task 9
- Task 6 → Task 7
- Task 7 → Task 8
- Task 8 → Task 9, Task 11, Task 12
- Task 9 → Task 10, Task 12
- Task 10 → Task 15
- Task 11, Task 12 → Task 15
- Task 13 → Task 15
- Task 14 runs in parallel with all tasks (append lessons as each task completes).
