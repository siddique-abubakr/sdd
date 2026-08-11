import type { NextApiRequest, NextApiResponse } from 'next';
import { getImportJob, getLatestNotification, type ImportJobRow } from '@/lib/db';
import { getQueueEvents } from '@/lib/queue';

function snapshot(job: ImportJobRow) {
  const notif = getLatestNotification(job.id);
  return {
    status: job.status,
    total_rows: job.total_rows,
    processed_rows: job.processed_rows,
    succeeded_rows: job.succeeded_rows,
    failed_rows: job.failed_rows,
    finished_at: job.finished_at,
    error_message: job.error_message,
    notification_subject: notif?.subject ?? null,
    notification_body: notif?.body ?? null,
    notification_recipient: notif?.recipient ?? null,
  };
}

function writeSse(res: NextApiResponse, event: string, data: unknown) {
  res.write(`event: ${event}\n`);
  res.write(`data: ${JSON.stringify(data)}\n\n`);
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method Not Allowed' });
  }
  const jobId = String(req.query.jobId || '');
  const initial = getImportJob(jobId);
  if (!initial) return res.status(404).json({ error: 'Not found' });

  res.statusCode = 200;
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  writeSse(res, 'snapshot', { job: snapshot(initial) });

  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    clearInterval(pollHandle);
    try { res.end(); } catch { /* ignore */ }
  };
  req.on('close', close);
  req.on('aborted', close);

  // Poll SQLite for progress; emits at most every 500ms.
  let lastJson = '';
  const pollHandle = setInterval(() => {
    if (closed) return;
    const fresh = getImportJob(jobId);
    if (!fresh) { close(); return; }
    const snap = snapshot(fresh);
    const json = JSON.stringify(snap);
    if (json !== lastJson) {
      lastJson = json;
      const event = (fresh.status === 'succeeded' || fresh.status === 'failed') ? 'done' : 'progress';
      writeSse(res, event, { job: snap });
    }
    if (fresh.status === 'succeeded' || fresh.status === 'failed') {
      // Give the client a beat to receive the `done` event, then close.
      setTimeout(close, 250);
    }
  }, 500);

  // Also listen to BullMQ QueueEvents for low-latency completions.
  try {
    const events = getQueueEvents();
    const onCompleted = ({ jobId: completedId }: { jobId?: string }) => {
      if (closed || completedId !== jobId) return;
      const fresh = getImportJob(jobId);
      if (fresh) writeSse(res, 'done', { job: snapshot(fresh) });
      setTimeout(close, 250);
    };
    const onFailed = ({ jobId: failedId, failedReason }: { jobId?: string; failedReason?: string }) => {
      if (closed || failedId !== jobId) return;
      const fresh = getImportJob(jobId);
      if (fresh) writeSse(res, 'done', { job: { ...snapshot(fresh), error_message: failedReason ?? fresh.error_message } });
      setTimeout(close, 250);
    };
    events.on('completed', onCompleted);
    events.on('failed', onFailed);
    req.on('close', () => {
      events.off('completed', onCompleted);
      events.off('failed', onFailed);
    });
  } catch {
    // If QueueEvents is unavailable (Redis down), the polling fallback still works.
  }
}
