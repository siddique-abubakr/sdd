import type { NextApiRequest, NextApiResponse } from 'next';
import { getActiveJobs } from '@/lib/db';

/**
 * GET /api/imports/active
 * Returns the list of jobs with status queued or processing, newest first.
 * Used by the dashboard left rail (also via the active-stream SSE) and
 * the bell popup's first paint.
 */
export default function handler(_req: NextApiRequest, res: NextApiResponse) {
  if (_req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method Not Allowed' });
  }
  const jobs = getActiveJobs();
  return res.status(200).json({ jobs });
}
