# Plan: CRM transient error during row import — RCA and resolution

## 1. Root cause analysis

### What "CRM transient error" means in the codebase

The string `CRM transient error` is the human-readable label assigned by [worker.ts:136](file:///Users/abubakar.siddique/projects/sdd/worker.ts#L136) when the worker catches an error whose `.code === CRM_TRANSIENT_ERROR`. That sentinel is exported from [src/lib/crm.ts:5](file:///Users/abubakar.siddique/projects/sdd/src/lib/crm.ts#L5) and set by [src/lib/crm.ts:54](file:///Users/abubakar.siddique/projects/sdd/src/lib/crm.ts#L54) inside `MockCrmClient.upsertUser`:

```ts
if (errorRate > 0 && Math.random() < errorRate) {
  const err = new Error(`Mock CRM transient error (rate=${errorRate})`);
  (err as Error & { code?: string }).code = CRM_TRANSIENT_ERROR;
  throw err;
}
```

So the error has two distinct semantics conflated by the same label:

| Cause | Where the code fires | Real-world analogue |
|---|---|---|
| A. Random transient (network blip, 5xx from the real CRM) | `errorRate > 0 && Math.random() < errorRate` in [crm.ts:52](file:///Users/abubakar.siddique/projects/sdd/src/lib/crm.ts#L52) | Retriable; should succeed on a retry with backoff |
| B. Validation error (malformed payload — empty `email`, missing field) | Same code path? No — the catch in worker.ts:136 only fires when `upsertUser` throws, which currently happens **only** when `Math.random()` rolls under `errorRate`. Validation is enforced upstream in the parser and `/api/crm/users` only when called via HTTP, NOT when the worker calls `upsertUser` in-process. | Not retriable — the row data is permanently bad |

Currently both paths have only one behaviour: **mark the row `failed`, store the label, move on**. This is what the operator sees as "CRM transient error" — but a true transient should retry, while a malformed row should skip-and-flag.

### The four underlying source(s) of the observed errors

Reading end-to-end, the user's "CRM transient error during row import" can be triggered by any of these root causes. Each is a distinct fix:

**Root cause #1 — `Math.random()` under the configured rate.**
Default `CRM_ERROR_RATE=0.02`. With a 10,000-row CSV and `CRM_LATENCY_MS=0`, that's ~200 "transient" failures on a clean run. These are not bugs; they're the configured mock behaviour. The bug is that we **never retry** them, so they show up in the UI as failures even though the mock is just simulating a 5xx.

**Root cause #2 — `CRM_LATENCY_MS=0` masks nothing and waste-throughput.**
Setting latency to 0 removes the simulated network delay; it does not increase transient rate. So this is a config knob, not a fix, but worth documenting because the symptom "many transient errors" is amplified by short timeouts + connection pools in a real CRM that the mock now stands in for.

**Root cause #3 — In-process client bypasses zod validation.**
The HTTP path [/api/crm/users](file:///Users/abubakar.siddique/projects/sdd/src/pages/api/crm/users.ts) runs [CrmUserSchema](file:///Users/abubakar.siddique/projects/sdd/src/pages/api/crm/users.ts#L5) on every payload and returns 400 before the CRM call. The worker's in-process call [worker.ts:125](file:///Users/abubakar.siddique/projects/sdd/worker.ts#L125) skips validation entirely. Today that doesn't matter because the only "error" we throw is the random transient. If validation gets added (or if a real CRM client is wired in), bad rows will silently land on `failed` with a cryptic "validation failed" message instead of being skipped upfront.

**Root cause #4 — No retry / no backoff.**
[worker.ts:133-139](file:///Users/abubakar.siddique/projects/sdd/worker.ts#L133) catches the CRM error, marks the row `failed`, and continues. There is no retry-with-backoff for transient errors. Real CRMs (Salesforce, HubSpot) routinely 5xx or rate-limit (429) for seconds at a time, and the correct behaviour is to retry 2-3 times before giving up. Right now a one-shot 503 marks the row as permanently failed.

### Two more issues surfaced during the read

**Issue #5 — `Math.random()` is non-deterministic; tests cannot reproduce.**
The transient rate is sampled once per row with `Math.random()`. There's no seed, no deterministic mode for tests, no way to force a 100% failure run without changing `CRM_ERROR_RATE` and restarting the worker. That hurts verification (§ 5 below).

**Issue #6 — `crm_upsertUser` is awaited one row at a time.**
With `CRM_LATENCY_MS=150` and 1,000 rows, each row waits 150ms serially: ~2.5 min. The spec said "v1 is fine" but with the new transient-retry loop it becomes the bottleneck. Out of scope for this fix, but worth noting.

### Confirmed root cause summary

**The CRM transient error is not one bug. It is a *family* of behaviours all wearing the same label.**

The most user-visible symptom — "many rows are failing despite a clean CSV" — is caused by **#1 (no retry of random transients)** combined with **#5 (no deterministic way to reproduce)**. The principled fix is **#4: add bounded retry-with-backoff for `CRM_TRANSIENT_ERROR`** and **#5: add a deterministic knob** so verification is reproducible. Then layer in the missing validation (#3) as defence-in-depth, and document (#2) so the latency setting doesn't surprise a future operator.

## 2. Scope of this fix

In scope:
- **Differentiate transient errors from validation/parsing errors** in [worker.ts](file:///Users/abubakar.siddique/projects/sdd/worker.ts).
- **Retry `CRM_TRANSIENT_ERROR` with exponential backoff**, bounded retries, idempotent upsert contract.
- **Pre-validate rows before calling the CRM** (zod or hand-rolled).
- **Make transient behaviour reproducible** via a deterministic seed in [crm.ts](file:///Users/abubakar.siddique/projects/sdd/src/lib/crm.ts).
- **Surface the distinction in the UI** — the data table's `status` and `error` columns should say "CRM transient error (retrying)" vs. "validation failed: <reason>", and the final job summary should bucket transient retry counts.

Out of scope (deferred to a follow-up spec):
- Parallel/concurrent CRM upserts (issue #6).
- A real CRM client (this stays mocked).
- BullMQ-level retries (we'll handle retries inside the per-row loop for v1; BullMQ `attempts`/`backoff` is a future option).

## 3. Proposed changes

### 3.1 New typed errors in `src/lib/crm.ts`

```ts
export const CRM_TRANSIENT_ERROR = 'CRM_TRANSIENT_ERROR';
export const CRM_VALIDATION_ERROR  = 'CRM_VALIDATION_ERROR';
```

The mock client stays the same shape, but split the throw into two:
- `CRM_TRANSIENT_ERROR` only when `Math.random() < errorRate` (network-style failure).
- A new sentinel for permanent failures (e.g. `CRM_VALIDATION_ERROR`) when the payload is bad. Out of scope for the mock today (the mock always accepts valid payloads), but the contract is set up so the future real client can throw the right error.

Also add:
```ts
export class CrmTransientError extends Error {
  readonly code = CRM_TRANSIENT_ERROR;
  constructor(public readonly attempt: number, public readonly cause?: unknown) {
    super(`Mock CRM transient error (attempt ${attempt})`);
  }
}
```

…and a matching `CrmValidationError`. The worker will `instanceof`-check these. (Keeps the existing `code` string sentinel so the `instanceof` check is for runtime ergonomics; the string stays for logging.)

### 3.2 Add a `retry()` helper in `src/lib/crm.ts`

```ts
export const DEFAULT_MAX_ATTEMPTS = 3;
export const DEFAULT_BASE_BACKOFF_MS = 250;

export interface RetryPolicy {
  maxAttempts?: number;       // total attempts including the first try (default 3)
  baseBackoffMs?: number;     // initial backoff (default 250ms; doubles each attempt)
  maxBackoffMs?: number;      // cap (default 5000ms)
  sleep?: (ms: number) => Promise<void>;  // injectable for tests
  shouldRetry?: (e: unknown, attempt: number) => boolean;
}

const defaultShouldRetry = (e: unknown) =>
  e instanceof CrmTransientError || (e as { code?: string })?.code === CRM_TRANSIENT_ERROR;

export async function withRetries<T>(
  fn: () => Promise<T>,
  policy: RetryPolicy = {},
): Promise<T> {
  const max = policy.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
  const base = policy.baseBackoffMs ?? DEFAULT_BASE_BACKOFF_MS;
  const cap = policy.maxBackoffMs ?? 5000;
  const sleep = policy.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  const shouldRetry = policy.shouldRetry ?? defaultShouldRetry;

  let lastErr: unknown;
  for (let attempt = 1; attempt <= max; attempt += 1) {
    try {
      return await fn();
    } catch (e) {
      lastErr = e;
      if (attempt >= max || !shouldRetry(e, attempt)) throw e;
      const wait = Math.min(cap, base * 2 ** (attempt - 1));
      await sleep(wait);
    }
  }
  throw lastErr;
}
```

### 3.3 Deterministic seed in `src/lib/crm.ts`

Replace direct `Math.random()` with a seeded PRNG. Add:

```ts
export function setCrmRandomSeed(seed: number | null): void
export function resetCrmRandom(): void
```

Backed by a tiny LCG. Default seed = `null` (uses `Math.random`, current behaviour). When a seed is set, the same call sequence reproduces the same "transient" pattern — reproducible smoke tests.

### 3.4 Worker loop in `worker.ts`

Replace the `try/catch` around `crm.upsertUser` with a `withRetries` call, and split the row outcomes:

```ts
import { withRetries, CrmTransientError, CrmValidationError, CRM_TRANSIENT_ERROR, CRM_VALIDATION_ERROR } from './src/lib/crm';

let rowStatus: RowStatus;
let crmId: string | null = null;
let rowError: string | null = null;
let attempts = 0;

try {
  const result = await withRetries(
    () => crm.upsertUser({
      external_id: row.external_id,
      email: row.email,
      first_name: row.first_name,
      last_name: row.last_name,
    }),
  );
  rowStatus = 'synced';
  crmId = result.id;
} catch (e) {
  if (e instanceof CrmTransientError) {
    rowStatus = 'failed';
    attempts = e.attempt;
    rowError = `${CRM_TRANSIENT_ERROR} after ${attempts} attempt(s)`;
  } else if (e instanceof CrmValidationError) {
    rowStatus = 'failed';
    rowError = `${CRM_VALIDATION_ERROR}: ${e.message}`;
  } else {
    rowStatus = 'failed';
    rowError = (e as Error)?.message ?? 'Unknown CRM error';
  }
}
```

### 3.5 Pre-validate rows in worker.ts

Before hitting the CRM, validate the row with the same schema as `/api/crm/users`:

```ts
import { CrmUserSchema } from './src/pages/api/crm/users';

const valid = CrmUserSchema.safeParse({
  external_id: row.external_id,
  email: row.email,
  first_name: row.first_name,
  last_name: row.last_name,
});
if (!valid.success) {
  rowStatus = 'failed';
  rowError = `${CRM_VALIDATION_ERROR}: ${valid.error.issues.map(i => `${i.path.join('.')}: ${i.message}`).join('; ')}`;
  // skip CRM call
} else {
  // withRetries block from §3.4
}
```

This catches missing/malformed rows **before** they hit the CRM and labels them as validation errors in the UI, not as transient.

### 3.6 Surface retry count in the job summary

Add columns to `import_rows`:

```sql
ALTER TABLE import_rows ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0;
```

Backwards-compatible (default 0). The data table page already renders `status` and `error`; add a column to display `attempts` so the UI shows "0 (succeeded on first try)" or "3 (transient 3x before final failure)".

### 3.7 Surface retry count in the email

[sendCompletionEmail](file:///Users/abubakar.siddique/projects/sdd/src/lib/notifier.ts) gains a `transientRetries: number` field, so the operator can see "12 transient retries absorbed" in addition to "0 / 10000 failed".

### 3.8 Schema for the new sentinel errors in the spec

Already covered by §3.1.

## 4. Assumptions and decisions

- **Idempotent CRM upsert by `external_id`** — the mock always returns `crm_${external_id}`, and the worker calls `upsertUser` once per row. A retried `upsertUser(external_id)` is safe to re-call (same return value). If the future real CRM changes this contract, we'd have to revisit. Documented as a Lessons learned entry.
- **Default retry policy: 3 attempts, 250ms → 500ms → 1000ms backoff, 5s cap.** Conservative for a mock; can be tuned via env vars later. Configure `CRM_RETRY_MAX_ATTEMPTS`, `CRM_RETRY_BASE_MS`.
- **We do not persist the in-flight retry state** — if the worker process crashes mid-row the row is left `pending` and the next job pickup re-processes it (`INSERT INTO …` already exists; we never delete a `pending` row). Out of scope to wire BullMQ `attempts`.
- **Test determinism is opt-in via `setCrmRandomSeed()`** — production stays `Math.random()`.

## 5. Verification steps

After implementation, run these in order from a fresh `data/sdd.sqlite`:

1. **Pure-success baseline**
   - `CRM_ERROR_RATE=0 CRM_LATENCY_MS=0 CRM_RETRY_BASE_MS=10 npm run dev`
   - Upload `sdd-3row.csv`.
   - Expect: job status = `succeeded`, three rows `synced`, attempts = 0 for every row, no `failed` rows.

2. **Random transient, with retry**
   - `CRM_ERROR_RATE=1 CRM_LATENCY_MS=0 CRM_RETRY_BASE_MS=10 CRM_RETRY_MAX_ATTEMPTS=4 npm run dev`
   - Upload `sdd-3row.csv` (mock throws on every row).
   - Expect: every row's `status = failed`, `attempts = 4`, `error = CRM_TRANSIENT_ERROR after 4 attempt(s)`, total wall time ≈ 30ms × 4 attempts × 3 rows = ~360ms (well under 1s; confirms backoff is bounded), job status = `failed`.
   - The mock's throw rate is 100%, but retries with backoff still terminate the loop.

3. **Mixed: some succeed, some transient-succeed**
   - `setCrmRandomSeed(42); CRM_ERROR_RATE=0.5 CRM_LATENCY_MS=0 CRM_RETRY_BASE_MS=5 CRM_RETRY_MAX_ATTEMPTS=3 npm run dev`
   - Upload a 10-row CSV.
   - Expect: a stable mix across runs (deterministic seed → reproducible). Verify `succeeded_rows + failed_rows === total` and every failed row has `attempts > 1` (retry gave up).

4. **Validation pre-check**
   - Edit a row in the CSV to have an empty `email`. Upload with `CRM_ERROR_RATE=0`.
   - Expect: that row is `failed` with `error = CRM_VALIDATION_ERROR: email: ...`, never reached the CRM, and `attempts = 0` (it didn't retry).

5. **doc-sync green**
   - `npx tsx scripts/check-doc-sync.ts` returns 121 OK · 0 DRIFT · 0 MISSING.

6. **Type/lint green**
   - `npm run check` and `npm run lint` clean.

7. **Doc updates**
   - Append a Lessons learned entry describing the "two error classes share a label" bug, the retry-with-backoff contract, and the deterministic seed.

## 6. Out of scope

- Replacing `MockCrmClient` with a real client.
- Parallelizing per-row CRM calls.
- Wiring BullMQ `attempts` / `backoff` config to use the same `withRetries`.
- Backfilling the new `attempts` column for v1 rows (they'll all be `0`, which is correct).

## 7. Rough task order (one commit per task per AGENTS.md § 6.2; exact change-id TBD with the user)

1. Add `CrmTransientError` / `CrmValidationError` classes and the two sentinel strings in `src/lib/crm.ts`.
2. Add `withRetries()` + `setCrmRandomSeed()` to `src/lib/crm.ts`. Smoke test in isolation.
3. Add `migrations/0003_import_rows_attempts.sql` + extend `ImportRowRow` type.
4. Pre-validate rows in `worker.ts` (rejection before the CRM call).
5. Wrap the CRM call in `withRetries` in `worker.ts`.
6. Surface `attempts` in the data table page + the completion email.
7. Run verification (§ 5 items 1-7), capture lessons learned, doc-sync green, merge to develop.
