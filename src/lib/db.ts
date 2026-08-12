import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';

const DB_PATH = process.env.DATABASE_PATH || path.join(process.cwd(), 'data', 'sdd.sqlite');

// Ensure parent directory exists before opening the DB.
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

// Reuse the connection across HMR in dev (Next.js reloads modules).
declare global {
  // eslint-disable-next-line no-var
  var __sdd_db: Database.Database | undefined;
}

function open(): Database.Database {
  const conn = new Database(DB_PATH);
  conn.pragma('journal_mode = WAL');
  conn.pragma('foreign_keys = ON');
  return conn;
}

function applyMigrations(conn: Database.Database): void {
  const migrationsDir = path.join(process.cwd(), 'migrations');
  if (!fs.existsSync(migrationsDir)) return;

  // The schema version is tracked via SQLite's built-in `PRAGMA user_version`
  // (an integer in the db header). Each migration filename starts with a
  // zero-padded number (e.g. `0001_init.sql`) which becomes its version.
  // A migration runs only if its version is greater than the current value.
  const currentVersion = (conn.pragma('user_version', { simple: true }) as number) ?? 0;
  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  for (const file of files) {
    const m = /^(\d+)_/.exec(file);
    if (!m) continue;
    const version = Number(m[1]);
    if (version <= currentVersion) continue;
    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
    conn.exec(sql);
    conn.pragma(`user_version = ${version}`);
  }
}

export const db: Database.Database = globalThis.__sdd_db ?? (globalThis.__sdd_db = (() => {
  const c = open();
  applyMigrations(c);
  return c;
})());

// --- Typed row shapes --------------------------------------------------------

export type JobStatus = 'queued' | 'processing' | 'succeeded' | 'failed';
export type RowStatus = 'pending' | 'synced' | 'failed';

export interface ImportJobRow {
  id: string;
  filename: string;
  status: JobStatus;
  total_rows: number;
  processed_rows: number;
  succeeded_rows: number;
  failed_rows: number;
  error_message: string | null;
  started_at: string | null;
  finished_at: string | null;
  created_at: string;
}

export interface ImportRowRow {
  id: number;
  job_id: string;
  row_number: number;
  status: RowStatus;
  error: string | null;
  crm_id: string | null;
  email: string;
  first_name: string;
  last_name: string;
  external_id: string;
  attempts: number;
  updated_at: string;
}

export interface NotificationOutboxRow {
  id: number;
  job_id: string;
  kind: string;
  recipient: string;
  subject: string;
  body: string;
  sent_at: string;
}

// --- Query helpers -----------------------------------------------------------

export function getImportJob(jobId: string): ImportJobRow | undefined {
  return db
    .prepare<[string], ImportJobRow>('SELECT * FROM import_jobs WHERE id = ?')
    .get(jobId);
}

/**
 * Jobs that are queued or processing. Newest first. Used by the dashboard
 * left rail and the (polling) bell popup.
 */
export function getActiveJobs(): ImportJobRow[] {
  return db
    .prepare<[], ImportJobRow>(
      `SELECT * FROM import_jobs
        WHERE status IN ('queued', 'processing')
        ORDER BY created_at DESC`,
    )
    .all();
}

/**
 * All jobs, newest first, capped at `limit` (default 50). Used by the
 * imported-data list page and the bell popup.
 */
export function listJobs(limit = 50): ImportJobRow[] {
  return db
    .prepare<[number], ImportJobRow>(
      `SELECT * FROM import_jobs ORDER BY created_at DESC LIMIT ?`,
    )
    .all(limit);
}

/**
 * One page of rows for a given job, plus the total row count (so the caller
 * can render pagination). Ordered by row_number ASC for stable pagination.
 */
export function getJobRows(
  jobId: string,
  page: number,
  pageSize: number,
): { rows: ImportRowRow[]; total: number } {
  const safePage = Math.max(1, Math.floor(page));
  const safeSize = Math.max(1, Math.floor(pageSize));
  const offset = (safePage - 1) * safeSize;
  const total = (
    db
      .prepare<[string], { c: number }>(
        'SELECT COUNT(*) AS c FROM import_rows WHERE job_id = ?',
      )
      .get(jobId) ?? { c: 0 }
  ).c;
  const rows = db
    .prepare<[string, number, number], ImportRowRow>(
      `SELECT * FROM import_rows
        WHERE job_id = ?
        ORDER BY row_number ASC
        LIMIT ? OFFSET ?`,
    )
    .all(jobId, safeSize, offset);
  return { rows, total };
}

export function getFailedRows(jobId: string, limit = 50): ImportRowRow[] {
  return db
    .prepare<[string, string, number], ImportRowRow>(
      'SELECT * FROM import_rows WHERE job_id = ? AND status = ? ORDER BY row_number ASC LIMIT ?',
    )
    .all(jobId, 'failed', limit);
}

export function getLatestNotification(jobId: string): NotificationOutboxRow | undefined {
  return db
    .prepare<[string], NotificationOutboxRow>(
      'SELECT * FROM notifications_outbox WHERE job_id = ? ORDER BY sent_at DESC LIMIT 1',
    )
    .get(jobId);
}
