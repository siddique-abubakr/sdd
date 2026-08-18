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
- **2026-08-11 — The bootstrap commit must contain ONLY v1 code, not the workflow contract.** When the very first commit is made on a fresh repo, the `AGENTS.md` (and any contract docs) tend to get swept into the bootstrap. Resist that. The bootstrap is the code; the contract lives on a feature branch so its own commit has a real diff and is reviewable as a single change. See `.trae/specs/initialize-csv-import-portal/tasks.md` Task 1.
- **2026-08-11 — Commit subjects are sentences, not labels.** The change-id + task number prefix (e.g. `dashboard-and-workflow: task 3 — …`) carries the structure. Do NOT add `feat:` / `fix:` / `chore:` to subjects — that information is already in the spec directory and the PR title. The `git log` history is read by auditors, not parsed by bots.
- **2026-08-11 — Drift is silent; the doc-sync check is the only safety net.** When you rename a function in code, no one reminds you to rename it in the docs. The same is true for new env vars, new routes, new scripts, new files. Without a structural check, drift accumulates across specs and the docs become fiction. The `codebase-doc-sync` skill is a script that finds these gaps; treat its non-OK output as a merge-blocker, not a nicety. See `skills/codebase-doc-sync/SKILL.md`.
- **2026-08-11 — SQLite migrations must be idempotent via `PRAGMA user_version`.** SQLite 3.51 does not support `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`. The original `applyMigrations` re-ran every `.sql` file on startup, which crashed the second time 0002 ran with `SqliteError: duplicate column name: email`. Fix: read the leading number from each filename (`0001` → 1, `0002` → 2), read the current `PRAGMA user_version`, and only run migrations whose version is greater. Bump `user_version` after each successful apply. See `src/lib/db.ts:applyMigrations`.
- **2026-08-11 — The status page's "0% / 0 / 3" flash needs `processed_rows === 0`, not just `total_rows === 0`.** The worker pre-counts rows in pass 2 (`setJobStatus({ total_rows })` before the per-row loop), so `total_rows` is non-zero for almost the entire processing window. The original spec condition `processing && total_rows === 0` only catches the few ms before pass 2 starts. The right condition is `processing && processed_rows === 0` — the bar stays indeterminate until the first batch update fires (~25 rows). See `src/pages/imports/[jobId].tsx` and `src/components/ActiveJobCard.tsx`.
- **2026-08-11 — Store row payloads in SQLite, don't re-parse the CSV.** For the paginated data table we considered two designs: (a) keep the original CSV under `data/uploads/` and re-parse on demand to render rows, or (b) write each row's payload to `import_rows` alongside the CRM outcome. We picked (b). Pros: any future search/sort/count works off indexed columns; CONS: ~120 bytes per row × 1M rows = ~120 MB. Acceptable for the single-tenant internal tool. The tradeoff is: write at process time, read at query time. Re-parsing the file would have been a surprising latency cliff on hot pages. See `migrations/0002_import_row_data.sql` and `worker.ts:updateRow`.
- **2026-08-11 — The page-size cap is server-side, not just client-side.** The data table UI shows a 25/50/100/200 selector, but the API itself caps `pageSize` at 200. This is intentional: an attacker (or a stale bookmark) can hit `/api/imports/<id>/rows?pageSize=10000`, and we don't want any path that streams the whole table to a browser. The page also clamps to `totalPages` so an out-of-range `?page=99999` is redirected to the last page. See `src/pages/api/imports/[jobId]/rows.ts`.
- **2026-08-11 — The dashboard left rail and the imported-data list share `listJobs(50)` logic but live on different pages.** The rail (on `/`) shows QUEUED + PROCESSING jobs only and updates over SSE for live progress. The imported-data list (on `/imports`) shows every job (any status) and is purely server-rendered. Both link to the same per-job status page or data table. The shared primitive is `listJobs(limit)` for "all jobs newest first" and `getActiveJobs()` for "running jobs only". See `src/lib/db.ts` and `src/pages/index.tsx` vs `src/pages/imports/index.tsx`.
- **2026-08-11 — Don't conflate transient and validation CRM errors.** Both classes used to set the same CRM_TRANSIENT_ERROR sentinel, so an operator reading the data table couldn't tell whether a row failed because the API 5xx'd (and would have succeeded on retry) or because the data was malformed. Splitting them into CrmTransientError and CrmValidationError with distinct code strings lets the worker classify each failure correctly: transient → `withRetries` with exponential backoff; validation → skip the CRM entirely and label the row CRM_VALIDATION_ERROR: <issues>. Same problem in real CRMs (Salesforce, HubSpot) — retryable 5xx vs permanent 400 from bad payload. See `src/lib/crm.ts:CrmTransientError`/`CrmValidationError`, `worker.ts` Task 3+4 changes, and `src/lib/crmUser.ts` for the shared schema.
- **2026-08-11 — CRM upsert must be idempotent by external_id for retries to be safe.** `withRetries` re-invokes `crm.upsertUser(user)` up to N times on a CrmTransientError. For the mock this is trivially safe (returns crm_<external_id> deterministically). For a real CRM the upsert call MUST be idempotent on external_id — otherwise a partial write from attempt 1 + a retry from attempt 2 doubles the row. Treat this as a contract on any future real client, not something the worker can paper over. See `src/lib/crm.ts:MockCrmClient.upsertUser`.
- **2026-08-11 — Use a seedable PRNG for any non-deterministic mock logic.** v1 used `Math.random()` directly inside `MockCrmClient`. That made smoke tests non-reproducible — a `CRM_ERROR_RATE=0.5` upload produced a different success/fail mix every run, and you'd never know if your "fix" actually moved the needle. Replace with `setCrmRandomSeed(seed)` backed by a tiny LCG; the same seed + same call-sequence reproduces the same transient pattern. Default state remains `Math.random()` so production never notices. See `src/lib/crm.ts:setCrmRandomSeed`/`resetCrmRandom`.
- **2026-08-11 — For unauthenticated user-input tooling, never silently drop data. The "best-effort + recovered panel" pattern.** When a user pastes arbitrary text into a tool (a JSON cleaner, a CSV formatter, a markdown fixer), the contract is: parse + repair what you can, surface what you couldn't as a separate "recovered" panel so the user can copy it back. The same rule applies to a search engine that index-falls-back to "did you mean" instead of returning zero results. The temptation is to throw away the bad input and call it a day — but the user paid the cost of typing the input, and silently losing it is unacceptable. See `src/lib/jsonCleaner.ts` (the `recovered` field) and `src/pages/tools/json-cleaner.tsx` (the recovered panel).
- **2026-08-11 — Tokenizing JS as a separate language is a trap; track strings + comments + brackets in one pass.** Naive regex-based JSON fixers accidentally rewrite strings (treating `"literal"` as a word, swapping `:` inside a comment, etc.). The fix is one tokenizer that knows the current state — inside a string, inside a comment, or at the top level — and dispatches per character. We did this in `src/lib/jsonCleaner.ts`'s `stripComments`, `removeTrailingCommas`, `smartQuoteSingleQuotes`, `normalizeLiterals`, `balanceDelimiters`, and `findAndWrapFirstOffender`. Cost: ~30 lines of careful state-tracking per helper. Benefit: zero false rewrites in the smoke fixtures.
- **2026-08-11 — When wrapping unparseable fragments, wrap the whole span (including internal whitespace) so the result is one quoted string, not two adjacent ones.** A first attempt at the wrap step wrapped `<malformed` (stopped at the space), then the next iteration wrapped `gibberish>` (found after the second quote). Result: `"<malformed" "gibberish>"` — two adjacent strings that's invalid JSON. The fix: define the offender span's boundary as structural characters (`,[{}\[\]:`]) — NOT whitespace — so the whole fragment including spaces stays in one chunk. Single round-trip, parser happy.
- **2026-08-11 — A JSON parser is a compiler, not a fixer; never wrap unparseable tokens as strings.** The earlier "wrap as string" strategy turned `<gibberish>` into the literal `"<gibberish>"` in the parsed output. That's a real bug: it looks like JSON data even though it never was. A real JSON parser drops tokens that don't conform to the grammar and emits a syntax error. The new cleanJson is a two-stage compiler (tokenize + reconstruct), not a regex-loop. UNKNOWN tokens are NEVER emitted into the output; they go into `removed[]` for the user to copy back. The user contract is "tokens that don't conform are dropped, preserved verbatim" — not "wrapped as strings." See `src/lib/jsonCleaner.ts` for the compiler pass and `scripts/json-cleaner-smoke.ts` for the regression tests.
- **2026-08-11 — A "stringified JSON" pre-pass makes the compiler handle Python-repr layers without an LLM.** Real user input is often wrapped in another layer of escaping: Python's `repr(json.dumps(...))` produces `{\"staff": {}, \"rubric\": ...}` where the outer braces are NOT escaped but the inner quotes are. JSON.parse fails on this. The compiler now detects three patterns: (1) starts with `"` (a JSON string), (2) starts with `\{` or `\[` (Python-repr style), (3) starts with `{` or `[` followed by `\` (the test.json case). Each pattern unwraps the escape layer and recurses into cleanJson. The acceptance test `scripts/test-json-cleaner.ts` loads test.json and asserts the tree has 50 criteria with full structure. This is the deterministic floor of the compiler — the LLM is the pragmatic ceiling for cases the floor can't reach. See `src/lib/jsonCleaner.ts:tryUnescapeStringified` for the implementation.

---

## 6. Development workflow contract

> The single source of truth for how every agent (human or AI) writes code in this repo. Codified from user feedback after the v1 spec landed.

### 6.1 Branches

- **Default branch is `develop`.** The one-time bootstrap commit lives directly on `develop`; nothing else does.
- **Every spec gets its own feature branch** cut from `develop`:
  ```bash
  git checkout develop
  git checkout -b feat/<change-id> develop
  ```
  Use `fix/`, `chore/`, or `refactor/` when the nature of the work is not a feature. The branch name must match the spec directory under `.trae/specs/`.

### 6.2 Commits

- **One commit per `tasks.md` item.** Bundling two tasks into one commit is a review-blocker. Splitting one task into two is a review-blocker.
- **Commit subject format** — mandatory, machine-greppable:
  ```
  <change-id>: task N — <short verb phrase, imperative mood, ≤72 chars>
  ```
  Example: `dashboard-and-workflow: task 3 — add 0002 migration with row data columns`.
- **Commit body** — wrap at 100 cols, one short paragraph: what & why, optionally a follow-ups paragraph. Last line must be:
  ```
  Refs: <change-id> · Task N
  ```
- **Type prefixes are NOT used** in the subject — the change-id + task number carry the structure. The `git log` history is what auditors will read; subjects must read as a sentence, not a label.
- Full examples live in [CONTRIBUTING.md](./CONTRIBUTING.md).

### 6.3 Pull requests

- **Target branch: `develop`.**
- PR title: `feat: <spec name>` (or `fix:`, `chore:`, `refactor:`).
- PR body must include: `Implements .trae/specs/<change-id>/`.
- **Do not merge until every box in `checklist.md` is ticked.**
- **Squash-merge** to keep `develop` history linear.

### 6.4 When you find something non-obvious

If a task surfaces a gotcha, a workaround, or a "future self will trip on this" moment:

1. Append a dated entry to **§ 5 (Lessons learned)** in `AGENTS.md` in the same commit that surfaced the learning.
2. Reference the file:line where the learning applies.
3. The doc is the agent's collective memory — read it before starting any task in this repo.

### 6.5 The four files every agent touches

| File | When | What |
|---|---|---|
| `.trae/specs/<change-id>/spec.md` | spec stage | requirements + scenarios |
| `.trae/specs/<change-id>/tasks.md` | spec stage | ordered work items, one per commit |
| `.trae/specs/<change-id>/checklist.md` | verify stage | checkpoints to tick off |
| `AGENTS.md` | every task that learned something | append a dated entry |

**Hard rule:** if `tasks.md` doesn't have a checked box for the work you're about to commit, your commit doesn't belong on that branch.

### 6.6 Mandatory post-spec doc-sync check

After every spec implementation, **before opening a PR**, the agent MUST run the `codebase-doc-sync` skill and the report MUST be 100% `OK`. Any `DRIFT` or `MISSING` row blocks the merge until it's fixed in the same branch.

The skill is a thin wrapper around `scripts/check-doc-sync.ts`. The script extracts structural references from the docs (file paths, env-var names, npm script names, HTTP routes, TS identifiers) and verifies each one against the codebase. It exits 0 on all-OK, 1 on any non-OK.

```
npx tsx scripts/check-doc-sync.ts
```

The skill is the **only** mechanism that enforces the doc/code contract. Without it, drift accumulates silently and the next spec reads the wrong truth. See `skills/codebase-doc-sync/SKILL.md` for the full description.

---
