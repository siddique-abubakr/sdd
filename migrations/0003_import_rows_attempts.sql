-- 0003_import_rows_attempts.sql
-- Adds an `attempts` column to `import_rows` so the data table can show
-- how many CRM calls a row took (1 for success-first-try, N when the
-- worker retried transients N-1 times before giving up or recovering).
-- Default 0 keeps existing rows valid; validation-rejected rows also
-- stay at 0 (they never reach the CRM, so they have 0 attempts).

ALTER TABLE import_rows ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0;
