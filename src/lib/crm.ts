// Mock third-party CRM. Configurable latency and a random transient-error rate.
// In v1 the same module is used directly by the worker AND exposed as /api/crm/users
// so the mock behaves identically whether you hit the API or the in-process client.

export const CRM_TRANSIENT_ERROR = 'CRM_TRANSIENT_ERROR';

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

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class MockCrmClient implements CrmClient {
  async upsertUser(user: CrmUser): Promise<CrmUpsertResult> {
    const latency = getCrmLatencyMs();
    const errorRate = getCrmErrorRate();

    if (latency > 0) await sleep(latency);

    if (errorRate > 0 && Math.random() < errorRate) {
      const err = new Error(`Mock CRM transient error (rate=${errorRate})`);
      (err as Error & { code?: string }).code = CRM_TRANSIENT_ERROR;
      throw err;
    }

    return { id: `crm_${user.external_id}` };
  }
}

export function getDefaultCrmClient(): CrmClient {
  return new MockCrmClient();
}
