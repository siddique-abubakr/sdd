-- 0002_import_row_data.sql
-- Adds the per-row payload columns (email, first_name, last_name, external_id)
-- to `import_rows` so the paginated data table can render what the worker
-- actually processed. Backward-compatible: defaults are `''`, so existing
-- rows from v1 still load (with empty cells in the data table).
--
-- The `crm_id` column was added in 0001; we keep its `TEXT` nullable shape
-- (i.e. NULL until the worker writes the result of the CRM upsert).

ALTER TABLE import_rows ADD COLUMN email TEXT NOT NULL DEFAULT '';
ALTER TABLE import_rows ADD COLUMN first_name TEXT NOT NULL DEFAULT '';
ALTER TABLE import_rows ADD COLUMN last_name TEXT NOT NULL DEFAULT '';
ALTER TABLE import_rows ADD COLUMN external_id TEXT NOT NULL DEFAULT '';

-- An index that speeds up the per-job row pagination (ORDER BY row_number ASC).
-- The `idx_import_rows_job` index from 0001 already covers (job_id, status);
-- this one covers (job_id, row_number) which is the access pattern the data
-- table uses.
CREATE INDEX IF NOT EXISTS idx_import_rows_job_row ON import_rows(job_id, row_number ASC);
