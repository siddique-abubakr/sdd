// Mock third-party CRM. Configurable latency and a random transient-error rate.
// In v1 the same module is used directly by the worker AND exposed as /api/crm/users
// so the mock behaves identically whether you hit the API or the in-process client.
//
// Errors fall into two classes that the worker handles differently:
//
//   - CRM_TRANSIENT_ERROR (a.k.a. CrmTransientError): retriable. The row might
//     succeed on a later attempt after a 5xx or rate-limit clears. The worker
//     loops via withRetries() with exponential backoff before giving up.
//
//   - CRM_VALIDATION_ERROR (a.k.a. CrmValidationError): permanent. The payload
//     itself is malformed (bad email, missing field). Retrying won't help.
//     The worker pre-validates with CrmUserSchema and skips the CRM call
//     entirely for these rows.
//
// The historical bug being fixed here: both classes shared the same sentinel
// string `CRM_TRANSIENT_ERROR`, so an operator reading the data table couldn't
// tell whether a row failed transiently (and would have succeeded on retry) or
// because the data was bad. Splitting them here makes the signal crisp.

export const CRM_TRANSIENT_ERROR = 'CRM_TRANSIENT_ERROR';
export const CRM_VALIDATION_ERROR = 'CRM_VALIDATION_ERROR';

export class CrmTransientError extends Error {
  readonly code = CRM_TRANSIENT_ERROR;
  /** 1-based attempt number that produced the final failure. */
  readonly attempt: number;
  /** Underlying cause, if any. Useful for logs but never surfaced to the user. */
  readonly cause?: unknown;
  constructor(attempt: number, cause?: unknown) {
    super(cause instanceof Error ? cause.message : 'Mock CRM transient error');
    this.name = 'CrmTransientError';
    this.attempt = attempt;
    this.cause = cause;
  }
}

export class CrmValidationError extends Error {
  readonly code = CRM_VALIDATION_ERROR;
  constructor(message: string, public readonly issues?: unknown) {
    super(message);
    this.name = 'CrmValidationError';
  }
}

export interface CrmUser {
  external_id: string;
  email: string;
  first_name: string;
  last_name: string;
}

export interface CrmUpsertResult {
  id: string;
}

export interface CrmClient {
  upsertUser(user: CrmUser): Promise<CrmUpsertResult>;
}

function readNumber(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return n;
}

export function getCrmLatencyMs(): number {
  return Math.max(0, readNumber('CRM_LATENCY_MS', 150));
}

export function getCrmErrorRate(): number {
  const r = readNumber('CRM_ERROR_RATE', 0.02);
  if (r < 0) return 0;
  if (r > 1) return 1;
  return r;
}

// --- Retry policy -----------------------------------------------------------

export const DEFAULT_MAX_ATTEMPTS = 3;
export const DEFAULT_BASE_BACKOFF_MS = 250;
export const DEFAULT_MAX_BACKOFF_MS = 5000;

export interface RetryPolicy {
  /** Total attempts including the first try. Default 3. */
  maxAttempts?: number;
  /** Initial backoff in milliseconds; doubles each subsequent attempt. Default 250. */
  baseBackoffMs?: number;
  /** Hard cap on the backoff delay. Default 5000. */
  maxBackoffMs?: number;
  /** Injectable sleep (tests use a zero-delay sleep). Default setTimeout. */
  sleep?: (ms: number) => Promise<void>;
  /** Decide whether the error is worth retrying. Default: only CrmTransientError. */
  shouldRetry?: (e: unknown) => boolean;
}

const defaultShouldRetry = (e: unknown): boolean => {
  if (e instanceof CrmTransientError) return true;
  // Fallback for plain `Error` with the sentinel code (legacy callers).
  const code = (e as { code?: string } | null | undefined)?.code;
  return code === CRM_TRANSIENT_ERROR;
};

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((r) => setTimeout(r, ms));

/**
 * Run `fn` up to `policy.maxAttempts` times, retrying only transients with
 * exponential backoff. Throws the last error on exhaustion or for a
 * non-transient error.
 */
export async function withRetries<T>(
  fn: () => Promise<T>,
  policy: RetryPolicy = {},
): Promise<T> {
  const max = policy.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
  const base = policy.baseBackoffMs ?? DEFAULT_BASE_BACKOFF_MS;
  const cap = policy.maxBackoffMs ?? DEFAULT_MAX_BACKOFF_MS;
  const sleep = policy.sleep ?? defaultSleep;
  const shouldRetry = policy.shouldRetry ?? defaultShouldRetry;

  if (!Number.isInteger(max) || max < 1) {
    throw new Error(`withRetries: maxAttempts must be a positive integer, got ${max}`);
  }

  let lastErr: unknown;
  for (let attempt = 1; attempt <= max; attempt += 1) {
    try {
      return await fn();
    } catch (e) {
      lastErr = e;
      if (attempt >= max || !shouldRetry(e)) {
        // Wrap legacy / non-CrmTransientError throws in a CrmTransientError so
        // the worker can pattern-match on `.attempt`. Falls through to throw
        // the original if the wrap succeeds (otherwise just rethrow).
        if (shouldRetry(e)) {
          throw new CrmTransientError(attempt, e);
        }
        throw e;
      }
      const wait = Math.min(cap, base * 2 ** (attempt - 1));
      await sleep(wait);
    }
  }
  // Unreachable; the loop either returns or throws on the last iteration.
  throw lastErr;
}

// --- Seeded PRNG ------------------------------------------------------------
//
// MockCrmClient uses this instead of Math.random() so smoke tests can produce
// deterministic transient patterns via setCrmRandomSeed(seed). Default state
// (no seed set) is Math.random().
//
// A tiny LCG (Numerical Recipes parameters). Good enough for repeatable smoke
// tests; not a cryptographic PRNG.

let _seed: number | null = null;
let _state: number | null = null;
const LCG_A = 1664525;
const LCG_C = 1013904223;
const LCG_M = 2 ** 32;

function rollRandom(): number {
  if (_seed === null) {
    return Math.random();
  }
  if (_state === null) {
    _state = _seed >>> 0;
  } else {
    _state = ((LCG_A * _state + LCG_C) >>> 0) % LCG_M;
  }
  return _state / LCG_M;
}

/**
 * Switch the mock's RNG to a deterministic LCG. Pass `null` (or call
 * resetCrmRandom) to restore Math.random(). The LCG's state advances once per
 * rollRandom call, so the same `seed` + the same call-sequence reproduces the
 * same transient pattern across runs.
 */
export function setCrmRandomSeed(seed: number | null): void {
  if (seed === null || !Number.isFinite(seed)) {
    resetCrmRandom();
    return;
  }
  _seed = seed >>> 0;
  _state = null; // re-seed on next call
}

export function resetCrmRandom(): void {
  _seed = null;
  _state = null;
}

// --- Mock client -------------------------------------------------------------

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class MockCrmClient implements CrmClient {
  async upsertUser(user: CrmUser): Promise<CrmUpsertResult> {
    const latency = getCrmLatencyMs();
    const errorRate = getCrmErrorRate();

    if (latency > 0) await sleep(latency);

    if (errorRate > 0 && rollRandom() < errorRate) {
      throw new CrmTransientError(1);
    }

    return { id: `crm_${user.external_id}` };
  }
}

export function getDefaultCrmClient(): CrmClient {
  return new MockCrmClient();
}
