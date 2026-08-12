# Tasks

One commit per task, per AGENTS.md § 6.2. Subject format `retry-crm-transient-errors: task N — <verb>`. Body ends with `Refs: retry-crm-transient-errors · Task N`. After every commit, `npm run check`, `npm run lint`, and `npx tsx scripts/check-doc-sync.ts` must all be green (the doc-sync check is the final PR gate).

- [ ] **Task 1 — Split the CRM throw into typed errors + add `withRetries` and the seeded PRNG in `src/lib/crm.ts`**
  - Add `CrmTransientError` and `CrmValidationError` classes (each extends `Error`, sets `readonly code`, `CrmTransientError` carries `attempt: number`).
  - Add a new sentinel called CRM_VALIDATION_ERROR (constant string); keep the existing CRM_TRANSIENT_ERROR sentinel string.
  - Add `withRetries(fn, policy)` with defaults `maxAttempts=3`, `baseBackoffMs=250`, `maxBackoffMs=5000`, exponential backoff, retries only `CrmTransientError` (or anything with that code).
  - Add `setCrmRandomSeed(seed | null)` and `resetCrmRandom()`; have `MockCrmClient.upsertUser` use the seeded RNG instead of `Math.random` directly.
  - Verify: `npm run check`, `npm run lint`, and a quick `npx tsx -e "import('./src/lib/crm')..."` smoke that `setCrmRandomSeed(1); ...` reproduces the same outcome twice.

- [ ] **Task 2 — Add `migrations/0003_import_rows_attempts.sql` and extend the `ImportRowRow` type**
  - Create `migrations/0003_import_rows_attempts.sql` with `ALTER TABLE import_rows ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0;`.
  - Extend `ImportRowRow` in `src/lib/db.ts` with `attempts: number`.
  - Update the per-row UPDATE in `worker.ts` to include `attempts` in the SET clause (existing rows still get `0` until changed).
  - Verify: migration runner applies it cleanly; `npm run check` passes.

- [ ] **Task 3 — Worker pre-validates rows before the CRM call**
  - Import `CrmUserSchema` in `worker.ts`; run `safeParse` on every parsed row.
  - On failure: set `rowStatus = 'failed'`, build `rowError` from the zod issues prefixed with `CRM_VALIDATION_ERROR:`, leave `crmId = null`, and `skip` the CRM call.
  - Verify: with a CSV that has an empty email on one row, that row's `import_rows.error` is `CRM_VALIDATION_ERROR: email: ...` and `attempts = 0` after a fresh upload.

- [ ] **Task 4 — Wrap the CRM upsert in `withRetries` and capture `attempts`**
  - Replace the `crm.upsertUser` call in `worker.ts` with `withRetries(...)`.
  - Catch block distinguishes `CrmTransientError` (record attempts, label the row), `CrmValidationError` (label only — shouldn't reach here because Task 3 catches them upstream, but it's the safe default), and anything else (generic).
  - Pass the final `attempts` into the per-row UPDATE.
  - Verify: with `CRM_ERROR_RATE=1 CRM_RETRY_MAX_ATTEMPTS=4`, a 3-row upload produces three `failed` rows each with `attempts = 4`.

- [ ] **Task 5 — Surface `attempts` in the data table page**
  - Add an `attempts` column to `src/pages/imports/[jobId]/data.tsx`. Show the attempts number, and a small label `first try` when attempts = 0.
  - Verify: a successful upload followed by a seeded retry shows `3` in that column for the recovered row.

- [ ] **Task 6 — Email body surfaces `transientRetries`**
  - Extend `CompletionSummary` in `src/lib/notifier.ts` with an optional `transientRetries: number` field; render it inside the email body via the body's `Transient retries absorbed: N` line.
  - In `worker.ts`, sum `attempts - 1` across rows that ended in the SUCCEEDED state (those are the rows whose retries were absorbed) and pass it to the notifier.
  - Verify: a seeded run produces an email body line `Transient retries absorbed: N` where N is the deterministic sum.

- [ ] **Task 7 — Append lessons learned to `AGENTS.md`**
  - Three dated entries: (a) the two-error-classes-share-a-label bug; (b) the retry-with-backoff contract + idempotent-upsert assumption; (c) the seedable-PRNG pattern for reproducible smoke tests.
  - Final `npx tsx scripts/check-doc-sync.ts` is 100% OK; `npm run check` and `npm run lint` are clean.
  - Merge `feat/retry-crm-transient-errors` into `develop` via `--ff-only`.

# Task Dependencies

- Task 1 → Task 2 (the type/migration exist before the worker reads/writes them).
- Task 1 → Task 4 (`withRetries` is a Task 1 export consumed by Task 4).
- Task 2 → Task 5 (data table renders the new column).
- Task 2 → Task 6 (notifier aggregates attempts).
- Task 3 → Task 4 (validation rejection happens upstream of the retry block).
- Task 4 → Task 6 (the worker needs to populate attempts before the notifier sums them).
- All → Task 7 (final gates).
