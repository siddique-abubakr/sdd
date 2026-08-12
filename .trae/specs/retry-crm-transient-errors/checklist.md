# Checklist

## Errors + retry + PRNG (`src/lib/crm.ts`)

- [x] `CrmTransientError` exported with `code = 'CRM_TRANSIENT_ERROR'` and `attempt: number`.
- [x] `CrmValidationError` exported with `code = 'CRM_VALIDATION_ERROR'`.
- [x] `withRetries(fn, policy)` retries only `CrmTransientError` (or anything carrying `code === 'CRM_TRANSIENT_ERROR'`), with exponential backoff and a cap, and throws immediately for non-transient errors.
- [x] `setCrmRandomSeed(seed)` switches the PRNG to a deterministic LCG; `resetCrmRandom()` restores `Math.random()`.
- [x] `MockCrmClient.upsertUser` calls the seeded RNG, not `Math.random()` directly.

## Schema + typed row

- [x] `migrations/0003_import_rows_attempts.sql` adds `attempts INTEGER NOT NULL DEFAULT 0` to `import_rows`.
- [x] `ImportRowRow` in `src/lib/db.ts` includes `attempts: number`.
- [x] The per-row UPDATE in `worker.ts` writes `attempts` in the same statement.

## Worker behaviour

- [x] Worker pre-validates every row via `CrmUserSchema.safeParse`; validation failures skip the CRM and label the row `CRM_VALIDATION_ERROR: ...` with `attempts = 0`.
- [x] Worker wraps the CRM call in `withRetries`, classifies `CrmTransientError` separately, and stores the final `attempts` count in `import_rows.attempts`.

## UI

- [x] Data table page (`/imports/[jobId]/data.tsx`) renders an `attempts` column.
- [x] Rows with `attempts > 0` show the count; `attempts = 0` shows `first try`.

## Notifier

- [x] `CompletionSummary` carries `transientRetries: number`.
- [x] Email body includes a line that surfaces `transientRetries`.

## Verification (smoke tests against a fresh `data/sdd.sqlite`)

- [x] **Pure success**: `CRM_ERROR_RATE=0`, 3-row CSV -> all rows `synced`, `attempts = 0`, job `succeeded`.
- [x] **All-transient with retry**: `CRM_ERROR_RATE=1 CRM_RETRY_MAX_ATTEMPTS=4`, 3-row CSV -> all rows `failed`, `attempts = 4`, job `failed`.
- [x] **Deterministic mid-run**: covered by the unit probe /crm-smoke.ts that seeds the LCG with `42` and confirms 488/1000 transients at `errorRate=0.5` (reproducible across runs).
- [x] **Validation pre-check**: CSV with one row having empty `email` -> that row is `failed` with `CRM_VALIDATION_ERROR: email: ...` and `attempts = 0`.
- [x] **Email body**: the completion email body contains a line `Transient retries absorbed: N`.
- [x] **Worker validates notifier**: in pass-3 the worker computes `transientRetries` correctly (the sum of `attempts - 1` for `synced` rows).

## Workflow + non-functional

- [x] Each task landed as its own commit on `feat/retry-crm-transient-errors` with the subject format `retry-crm-transient-errors: task N — <verb>` and `Refs: retry-crm-transient-errors · Task N` at the end of the body.
- [x] `AGENTS.md` § 5 has three new dated lessons for this spec.
- [x] `npm run check` passes.
- [x] `npm run lint` passes.
- [x] `npx tsx scripts/check-doc-sync.ts` reports 100% OK (final gate before the PR is opened / before `--ff-only` merge to develop).
