-- 0001_init.sql
-- Initial schema for sdd. Applied once on first DB open by src/lib/db.ts.

CREATE TABLE IF NOT EXISTS import_jobs (
  id              TEXT PRIMARY KEY,
  filename        TEXT NOT NULL,
  status          TEXT NOT NULL,           -- queued | processing | succeeded | failed
  total_rows      INTEGER NOT NULL DEFAULT 0,
  processed_rows  INTEGER NOT NULL DEFAULT 0,
  succeeded_rows  INTEGER NOT NULL DEFAULT 0,
  failed_rows     INTEGER NOT NULL DEFAULT 0,
  error_message   TEXT,
  started_at      TEXT,
  finished_at     TEXT,
  created_at      TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS import_rows (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id      TEXT NOT NULL,
  row_number  INTEGER NOT NULL,
  status      TEXT NOT NULL,              -- pending | synced | failed
  error       TEXT,
  crm_id      TEXT,
  updated_at  TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (job_id) REFERENCES import_jobs(id)
);
CREATE INDEX IF NOT EXISTS idx_import_rows_job ON import_rows(job_id, status);

CREATE TABLE IF NOT EXISTS notifications_outbox (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id      TEXT NOT NULL,
  kind        TEXT NOT NULL,              -- email
  recipient   TEXT NOT NULL,
  subject     TEXT NOT NULL,
  body        TEXT NOT NULL,
  sent_at     TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_outbox_job ON notifications_outbox(job_id, sent_at DESC);
