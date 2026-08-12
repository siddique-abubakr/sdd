import type { NextApiRequest, NextApiResponse } from 'next';
import { getImportJob, getJobRows } from '@/lib/db';

const MAX_PAGE_SIZE = 200;
const DEFAULT_PAGE_SIZE = 50;

/**
 * GET /api/imports/:jobId/rows?page=N&pageSize=M
 * Returns one page of import rows for the given job, ordered by row_number
 * ASC. pageSize is capped at 200 server-side.
 */
export default function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method Not Allowed' });
  }
  const jobId = String(req.query.jobId || '');
  const job = getImportJob(jobId);
  if (!job) return res.status(404).json({ error: 'Not found' });

  const page = Math.max(1, Number(req.query.page) || 1);
  const rawSize = Number(req.query.pageSize) || DEFAULT_PAGE_SIZE;
  const pageSize = Math.max(1, Math.min(MAX_PAGE_SIZE, rawSize));

  const { rows, total } = getJobRows(jobId, page, pageSize);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  return res.status(200).json({
    job: { id: job.id, filename: job.filename, status: job.status },
    rows,
    page,
    pageSize,
    total,
    totalPages,
  });
}
