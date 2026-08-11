import type { NextApiRequest, NextApiResponse } from 'next';
import { getImportJob, getLatestNotification } from '@/lib/db';

export default function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method Not Allowed' });
  }
  const jobId = String(req.query.jobId || '');
  const job = getImportJob(jobId);
  if (!job) return res.status(404).json({ error: 'Not found' });
  const notification = getLatestNotification(jobId);
  return res.status(200).json({ job, notification });
}
