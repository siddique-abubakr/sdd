import type { NextApiRequest, NextApiResponse } from 'next';
import { getImportJob, getLatestNotification } from '@/lib/db';
import { sendCompletionEmail } from '@/lib/notifier';

export default function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method Not Allowed' });
  }
  const jobId = String(req.query.jobId || '');
  const job = getImportJob(jobId);
  if (!job) return res.status(404).json({ error: 'Not found' });
  if (job.status !== 'succeeded' && job.status !== 'failed') {
    return res.status(409).json({ error: 'Job has not finished yet' });
  }

  const startedAt = job.started_at ? Date.parse(job.started_at) : NaN;
  const finishedAt = job.finished_at ? Date.parse(job.finished_at) : NaN;
  const durationMs = Number.isFinite(startedAt) && Number.isFinite(finishedAt)
    ? Math.max(0, finishedAt - startedAt)
    : null;

  sendCompletionEmail(
    job,
    {
      total: job.total_rows,
      succeeded: job.succeeded_rows,
      failed: job.failed_rows,
      durationMs,
    },
  );
  const notif = getLatestNotification(jobId);
  return res.status(200).json({ ok: true, notification: notif });
}
