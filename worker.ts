// Standalone BullMQ worker. Runs as a separate Node process via `npm run worker`
// or alongside the Next.js dev server via `concurrently` in `npm run dev`.
//
// Responsibilities:
//  1. Open the same SQLite DB the web app uses.
//  2. Consume `import-csv` jobs from BullMQ.
//  3. Stream-parse the uploaded CSV, call the mock CRM per row, update SQLite.
//  4. On terminal state, write a notification + log a mock email.
//
// The worker never calls /api/crm/* over HTTP — it uses MockCrmClient directly to
// avoid a needless network hop in the same process.

import { Worker, type Job } from 'bullmq';
import IORedis from 'ioredis';
import fs from 'node:fs';
import { db, type ImportJobRow, type JobStatus } from './src/lib/db';
import { QUEUE_NAME, type ImportJobPayload } from './src/lib/queue';
import { streamCsvRows, type ParsedCsvRow } from './src/lib/parser';
import { getDefaultCrmClient, CrmTransientError, CRM_TRANSIENT_ERROR, CRM_VALIDATION_ERROR, withRetries } from './src/lib/crm';
import { CrmUserSchema } from './src/lib/crmUser';
import { sendCompletionEmail } from './src/lib/notifier';

const REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379';
const connection = new IORedis(REDIS_URL, { maxRetriesPerRequest: null });

const BATCH_SIZE = 25;          // persist + emit progress every N rows
const ROW_INSERT_BATCH = 500;   // initial seeding of import_rows per transaction

function isoNow(): string {
  return new Date().toISOString().slice(0, 19).replace('T', ' ');
}

// --- Retry policy tunables (read once per process; restart the worker to
// pick up changes).
function readEnvInt(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n) || !Number.isInteger(n) || n < 1) return fallback;
  return n;
}
function readRetryMaxAttempts(): number {
  return readEnvInt('CRM_RETRY_MAX_ATTEMPTS', 3);
}
function readRetryBaseMs(): number {
  return readEnvInt('CRM_RETRY_BASE_MS', 250);
}

function setJobStatus(jobId: string, patch: Partial<{
  status: JobStatus;
  started_at: string;
  finished_at: string;
  error_message: string | null;
  total_rows: number;
  processed_rows: number;
  succeeded_rows: number;
  failed_rows: number;
}>): void {
  const fields: string[] = [];
  const values: unknown[] = [];
  for (const [k, v] of Object.entries(patch)) {
    fields.push(`${k} = ?`);
    values.push(v);
  }
  if (fields.length === 0) return;
  values.push(jobId);
  db.prepare(`UPDATE import_jobs SET ${fields.join(', ')} WHERE id = ?`).run(...values);
}

async function processJob(payload: ImportJobPayload): Promise<void> {
  const { jobId, filePath } = payload;
  const job = db.prepare<[string], ImportJobRow>('SELECT * FROM import_jobs WHERE id = ?').get(jobId);
  if (!job) throw new Error(`Job not found: ${jobId}`);
  if (!fs.existsSync(filePath)) throw new Error(`Uploaded file missing: ${filePath}`);

  // Transition to processing and clear any previous run.
  setJobStatus(jobId, {
    status: 'processing',
    started_at: isoNow(),
    processed_rows: 0,
    succeeded_rows: 0,
    failed_rows: 0,
    total_rows: 0,
    error_message: null,
  });
  db.prepare('DELETE FROM import_rows WHERE job_id = ?').run(jobId);

  const crm = getDefaultCrmClient();

  // --- Pass 1: stream + buffer all rows into import_rows so we know the total. ----
  // We need total_rows up front to render a meaningful progress bar, so we cache
  // rows in memory. For very large CSVs (1M+ rows) we could swap this for a
  // two-pass file scan; for v1 a memory buffer is fine and within spec.
  const buffer: ParsedCsvRow[] = [];
  for await (const row of streamCsvRows(filePath)) {
    buffer.push(row);
  }
  const total = buffer.length;
  setJobStatus(jobId, { total_rows: total });

  // --- Pass 2: insert all rows as 'pending' in batches. ---------------------------
  const insertRow = db.prepare(
    `INSERT INTO import_rows (job_id, row_number, status) VALUES (?, ?, 'pending')`,
  );
  const seedInTransaction = db.transaction((rows: ParsedCsvRow[]) => {
    for (const r of rows) insertRow.run(jobId, r.rowNumber);
  });
  for (let i = 0; i < buffer.length; i += ROW_INSERT_BATCH) {
    seedInTransaction(buffer.slice(i, i + ROW_INSERT_BATCH));
  }

  // --- Pass 3: process each row against the CRM. --------------------------------
  const updateRow = db.prepare(
    `UPDATE import_rows
       SET status = ?, error = ?, crm_id = ?, attempts = ?, updated_at = ?,
           email = ?, first_name = ?, last_name = ?, external_id = ?
     WHERE job_id = ? AND row_number = ?`,
  );
  const updateCounts = db.prepare(
    `UPDATE import_jobs
       SET processed_rows = ?, succeeded_rows = ?, failed_rows = ?
     WHERE id = ?`,
  );

  let processed = 0;
  let succeeded = 0;
  let failed = 0;
  let transientRetries = 0;   // sum of (attempts - 1) across rows that ended synced
  const started = Date.now();
  const idMap = new Map<number, number>();   // row_number -> inserted id
  const rowIds = db
    .prepare<[string], { id: number; row_number: number }>(
      'SELECT id, row_number FROM import_rows WHERE job_id = ? ORDER BY row_number ASC',
    )
    .all(jobId);
  for (const r of rowIds) idMap.set(r.row_number, r.id);

  for (const row of buffer) {
    let rowStatus: 'synced' | 'failed' = 'failed';
    let crmId: string | null = null;
    let rowError: string | null = null;
    let rowAttempts = 0;

    // --- Pre-validate the row against CrmUserSchema before any CRM call.
    // If the payload is malformed (bad email, missing first_name, etc.) we
    // skip the CRM entirely and label the row CRM_VALIDATION_ERROR. Retrying
    // a validation error would never succeed.
    const validation = CrmUserSchema.safeParse({
      external_id: row.external_id,
      email: row.email,
      first_name: row.first_name,
      last_name: row.last_name,
    });
    if (!validation.success) {
      const detail = validation.error.issues
        .map((i) => `${i.path.join('.') || '<row>'}: ${i.message}`)
        .join('; ');
      rowStatus = 'failed';
      rowError = `${CRM_VALIDATION_ERROR}: ${detail}`;
    } else {
      try {
        // Retry the upsert with exponential backoff for transient errors.
        // withRetries throws CrmTransientError(attempt) on exhaustion so we
        // can record the final attempt count for the data table.
        const result = await withRetries(
          () => crm.upsertUser({
            external_id: row.external_id,
            email: row.email,
            first_name: row.first_name,
            last_name: row.last_name,
          }),
          {
            maxAttempts: readRetryMaxAttempts(),
            baseBackoffMs: readRetryBaseMs(),
          },
        );
        rowStatus = 'synced';
        crmId = result.id;
      } catch (e) {
        if (e instanceof CrmTransientError) {
          rowStatus = 'failed';
          rowAttempts = e.attempt;
          rowError = `${CRM_TRANSIENT_ERROR} after ${e.attempt} attempt(s)`;
        } else if ((e as Error & { code?: string })?.code === CRM_VALIDATION_ERROR) {
          // Defensive: should not normally reach here because Task 3
          // pre-validates before this block, but keep a clear label anyway.
          rowStatus = 'failed';
          rowError = e instanceof Error ? e.message : String(e);
        } else {
          rowStatus = 'failed';
          rowError = e instanceof Error ? (e.message || 'Unknown CRM error') : 'Unknown CRM error';
        }
      }
    }

    const insertedId = idMap.get(row.rowNumber);
    updateRow.run(
      rowStatus, rowError, crmId, rowAttempts, isoNow(),
      row.email, row.first_name, row.last_name, row.external_id,
      jobId, row.rowNumber,
    );

    processed += 1;
    if (rowStatus === 'synced') {
      succeeded += 1;
      // Subtract 1 because the first attempt isn't a retry — it succeeded.
      transientRetries += Math.max(0, rowAttempts - 1);
    } else {
      failed += 1;
    }

    if (processed % BATCH_SIZE === 0 || processed === total) {
      updateCounts.run(processed, succeeded, failed, jobId);
      const elapsed = ((Date.now() - started) / 1000).toFixed(1);
      // eslint-disable-next-line no-console
      console.log(`[worker] ${jobId}  ${processed}/${total}  ok=${succeeded} fail=${failed}  (${elapsed}s)`);
    }
  }

  // --- Final state. --------------------------------------------------------------
  const finalStatus: JobStatus = failed === 0 ? 'succeeded' : 'failed';
  setJobStatus(jobId, {
    status: finalStatus,
    finished_at: isoNow(),
    processed_rows: processed,
    succeeded_rows: succeeded,
    failed_rows: failed,
  });

  // Re-read job so notifier sees the final counts.
  const finalJob = db.prepare<[string], ImportJobRow>('SELECT * FROM import_jobs WHERE id = ?').get(jobId)!;
  const durationMs = Date.now() - started;
  sendCompletionEmail(finalJob, { total, succeeded, failed, durationMs, transientRetries });
}

const worker = new Worker<ImportJobPayload>(
  QUEUE_NAME,
  async (job: Job<ImportJobPayload>) => {
    // eslint-disable-next-line no-console
    console.log(`[worker] picked up job ${job.data.jobId} (${job.data.filename})`);
    try {
      await processJob(job.data);
      return { ok: true };
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      setJobStatus(job.data.jobId, { status: 'failed', finished_at: isoNow(), error_message: message });
      // eslint-disable-next-line no-console
      console.error(`[worker] job ${job.data.jobId} crashed:`, message);
      throw e;
    }
  },
  { connection, concurrency: 1 },
);

worker.on('ready', () => {
  // eslint-disable-next-line no-console
  console.log(`[worker] ready (queue=${QUEUE_NAME}, redis=${REDIS_URL})`);
});
worker.on('error', (err) => {
  // eslint-disable-next-line no-console
  console.error('[worker] error', err);
});

function shutdown(signal: string) {
  // eslint-disable-next-line no-console
  console.log(`[worker] received ${signal}, closing…`);
  worker.close().then(() => process.exit(0));
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
