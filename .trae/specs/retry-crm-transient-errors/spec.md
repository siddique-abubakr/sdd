# Retry CRM transient errors — Spec

## Why

Today, every CRM failure during row import is labeled and stored as `CRM transient error`, and the row is marked `failed` permanently — even when the underlying cause is a transient 5xx that a retry-with-backoff would have absorbed. The label conflates two distinct failure modes (retriable network glitches vs. permanently malformed rows), there is no retry loop at all, and `Math.random()` is non-deterministic so the failure pattern can't be reproduced in a smoke test. This spec separates the two failure classes, retries the transient ones with exponential backoff, pre-validates rows to skip the CRM entirely for malformed data, and makes the failure stream reproducible via a seedable PRNG.

## What Changes

- **`src/lib/crm.ts`** — split the single `Error` throw into two typed errors (`CrmTransientError`, `CrmValidationError`) sharing a `code` sentinel. Add `withRetries(fn, policy)` for bounded exponential backoff (default 3 attempts, 250ms → 500ms → 1000ms, 5s cap). Add `setCrmRandomSeed(seed | null)` + `resetCrmRandom()` so the transient stream is reproducible. New env vars: `CRM_RETRY_MAX_ATTEMPTS`, `CRM_RETRY_BASE_MS`.
- **`worker.ts`** — pre-validate the row payload via the existing `CrmUserSchema` (imported from `/api/crm/users`); skip the CRM on validation failure. Wrap the CRM call in `withRetries`. Classify the catch: `CrmTransientError` → label + retry, `CrmValidationError` → label only, anything else → generic. Capture the `attempts` count per row.
- **`migrations/0003_import_rows_attempts.sql`** — add `attempts INTEGER NOT NULL DEFAULT 0` to `import_rows`. Extend `ImportRowRow` typed shape. Add a column to the data table page so the operator sees "0 (succeeded on first try)" vs. "3 (transient 3x before failure)".
- **`src/lib/notifier.ts`** — surface a `transientRetries` count in the completion email body so operators see "12 transient retries absorbed" alongside the succeeded/failed counts.
- **`AGENTS.md` § 5** — append dated entries describing the two error classes sharing a label, the retry-with-backoff contract, and the deterministic seed.

No public HTTP API change; `/api/crm/users` keeps its current 400 (validation) / 503 (transient) behavior but now uses the same error classes internally.

## Impact

- Affected specs: none (the existing `dashboard-and-workflow` and `initialize-csv-import-portal` specs are not modified; their behavior changes only at the implementation level).
- Affected code:
  - `src/lib/crm.ts` — adds errors, `withRetries`, seed API.
  - `worker.ts` — pre-validation + retry loop + attempt capture.
  - `migrations/0003_import_rows_attempts.sql` — new file.
  - `src/lib/db.ts` — extends `ImportRowRow`, updates the per-row UPDATE to include `attempts`.
  - `src/lib/notifier.ts` — extends `CompletionSummary` with `transientRetries`.
  - `src/pages/imports/[jobId]/data.tsx` — adds an `attempts` column.
- External systems: none.

## ADDED Requirements

### Requirement: `src/lib/crm.ts` exposes two typed errors

The CRM helper module MUST export `CrmTransientError` and `CrmValidationError`. Both MUST extend `Error` and expose a `code` string (`'CRM_TRANSIENT_ERROR'` and `'CRM_VALIDATION_ERROR'` respectively). `CrmTransientError` MUST also carry an `attempt: number` field.

#### Scenario: Transient throw has the right code and attempt count
- **WHEN** `MockCrmClient.upsertUser()` is called with a forced transient (via seeded RNG)
- **THEN** the thrown error is an instance of CrmTransientError AND its `code` property equals "CRM_TRANSIENT_ERROR" AND its `attempt` field reflects the current attempt number (1-based).

#### Scenario: Validation throw has the right code
- **WHEN** the (future) client throws a validation error
- **THEN** it is `instanceof CrmValidationError` AND its `code === 'CRM_VALIDATION_ERROR'`.

### Requirement: `withRetries` retries only transient errors with exponential backoff

`withRetries(fn, policy)` MUST call `fn()` up to `policy.maxAttempts` times (default 3). On a non-transient error it MUST throw immediately without retrying. On a `CrmTransientError` (or any error with `code === 'CRM_TRANSIENT_ERROR'`), it MUST sleep `min(cap, base * 2^(attempt - 1))` ms between attempts (defaults `base=250ms`, `cap=5000ms`) and re-invoke `fn()`. After exhausting attempts it MUST throw the last error.

#### Scenario: Success on first try
- **WHEN** `fn()` resolves on the first call
- **THEN** `withRetries` returns the value with exactly 1 attempt.

#### Scenario: Retry-then-succeed
- **WHEN** `fn()` throws `CrmTransientError` once, then resolves
- **THEN** `withRetries` returns the value, the second-call CrmTransientError's attempt field equals 2, and the call sleeps once between the failures.

#### Scenario: Exhausted retries
- **WHEN** `fn()` throws `CrmTransientError` on all 3 attempts (with `maxAttempts=3`)
- **THEN** `withRetries` throws after the 3rd failure and made exactly 2 sleep calls between attempts.

#### Scenario: Non-transient error is not retried
- **WHEN** `fn()` throws `CrmValidationError`
- **THEN** `withRetries` throws immediately (no retry, no sleep).

### Requirement: The seeded PRNG makes transient outcomes reproducible

`setCrmRandomSeed(seed)` MUST switch the internal PRNG to a deterministic LCG keyed off seed. `resetCrmRandom()` MUST restore the Math.random default. Both functions are idempotent (calling setCrmRandomSeed with no / null argument is the same as `resetCrmRandom`).

#### Scenario: Same seed → same transient pattern
- **WHEN** `setCrmRandomSeed(42)` is called, then 1000 `upsertUser` calls are made at `errorRate=0.5`
- **THEN** the count of transient throws is a deterministic number; resetting the seed to 42 and re-running produces the same count.

#### Scenario: Production stays non-deterministic
- **WHEN** `setCrmRandomSeed()` is never called
- **THEN** `Math.random()` is used (current behaviour preserved).

### Requirement: Worker pre-validates rows before calling the CRM

`worker.ts` MUST run `CrmUserSchema.safeParse(...)` on every parsed row before any CRM call. On validation failure, the row MUST be marked `failed` with `error` prefixed by `CRM_VALIDATION_ERROR:` listing the zod issues, `attempts = 0`, and the CRM call MUST be skipped.

#### Scenario: Empty email is flagged as validation, not transient
- **WHEN** a row is uploaded with `email === ''`
- **THEN** the row's `import_rows.error` column reads `CRM_VALIDATION_ERROR: email: ...` and `attempts = 0`, and the worker did not call the CRM for that row.

### Requirement: Worker retries transient errors with backoff

For any row that passes validation but the CRM throws `CrmTransientError`, `worker.ts` MUST retry the upsert via `withRetries`, and MUST store the final `attempts` count in `import_rows.attempts`.

#### Scenario: 100% transient, retries exhaust
- **WHEN** `CRM_ERROR_RATE=1 CRM_RETRY_MAX_ATTEMPTS=4` and a 3-row CSV is uploaded
- **THEN** every row ends `failed` with `attempts = 4` and `error` contains `CRM_TRANSIENT_ERROR after 4 attempt(s)`. Total wall time stays below ~1s thanks to the 10ms backoff.

#### Scenario: Transient clears on retry → row syncs
- **WHEN** the first two attempts throw `CrmTransientError` and the third succeeds (testable via the seeded PRNG with a carefully chosen seed and rate)
- **THEN** the row's final `status = synced`, `crm_id` is set, and `attempts = 3`.

### Requirement: Job summary distinguishes validation from transient

`src/lib/notifier.ts`'s `sendCompletionEmail` MUST include a `transientRetries` field in the body. The worker's pass-3 loop MUST count how many transient retries were absorbed across all rows (a sum of `attempts - 1` for transient-recovered rows) and pass it to the notifier.

#### Scenario: Email body shows transient-retries absorbed
- **WHEN** the job ends with 10,000 rows, all succeeded, and the seeded RNG forced 30 transient retries across the run (i.e. sum of `attempts - 1` over all rows = 30)
- **THEN** the email body line reads `Transient retries absorbed: 30` (or equivalent phrasing).

### Requirement: Data table page shows attempts

`src/pages/imports/[jobId]/data.tsx` MUST render a `attempts` column. A row whose `status = synced` and `attempts > 0` MUST show the attempts count; aA row whose status equals failed with its error string mentioning CRM_VALIDATION_ERROR MUST show `0` in the attempts column (validation errors do not retry).

#### Scenario: succeeded-after-retry visible in the table
- **WHEN** a row has `status = synced` and `attempts = 3`
- **THEN** the data table renders `3` in the attempts column.

## MODIFIED Requirements

### Requirement: Mock CRM randomness is seedable (was: always `Math.random()`)

`MockCrmClient.upsertUser()` MUST call `rollRandom()` (a private helper), not `Math.random()` directly. The helper uses an internal state that defaults to `Math.random()` but is overridden by `setCrmRandomSeed(seed)`.

### Requirement: `ImportRowRow` includes `attempts`

The `ImportRowRow` TypeScript type MUST include `attempts: number`. `migrations/0003_import_rows_attempts.sql` MUST add the column with `DEFAULT 0` so existing rows remain valid.

### Requirement: Completion email body surfaces retries

`CompletionSummary` MUST include `transientRetries: number`. `sendCompletionEmail` MUST mention it in the body. Operator reading the email learns how many transient failures were absorbed by the retry loop, distinct from rows that finally failed.

## REMOVED Requirements

None. The existing CRM_TRANSIENT_ERROR sentinel string is kept; it's now set by `CrmTransientError.code` instead of being patched onto a generic `Error`. Existing log lines and notification bodies continue to match.

## Non-Goals (v1)

- Replacing `MockCrmClient` with a real third-party client.
- Parallelizing per-row CRM calls (still serial in the worker).
- Wiring BullMQ's `attempts` / `backoff` config to mirror `withRetries`.
- Backfilling the new `attempts` column for v1 rows (they all stay `0`, which is correct).
- Surfacing retry metrics beyond the per-row attempts column and the email total — no dashboard widgets, no Prometheus, no per-status histograms.
