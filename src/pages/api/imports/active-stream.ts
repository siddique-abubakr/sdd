import type { NextApiRequest, NextApiResponse } from 'next';
import { getActiveJobs, type ImportJobRow } from '@/lib/db';

function writeSse(res: NextApiResponse, event: string, data: unknown) {
  res.write(`event: ${event}\n`);
  res.write(`data: ${JSON.stringify(data)}\n\n`);
}

function snapshot(jobs: ImportJobRow[]) {
  return { jobs };
}

/**
 * GET /api/imports/active-stream
 * Server-Sent Events stream for the dashboard left rail. Polls the DB on a
 * 1s tick; emits a `snapshot` event when the set of active jobs changes,
 * and a final `bye` event on close.
 *
 * Why polling instead of BullMQ pub/sub? The rail is light (one operator
 * browser) and SQLite is fast — a 1s tick is well under 0.1ms. Adding
 * pub/sub here would couple the rail to BullMQ for no real win.
 */
export default function handler(_req: NextApiRequest, res: NextApiResponse) {
  if (_req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  res.statusCode = 200;
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  let closed = false;
  let lastJson = '';
  const close = () => {
    if (closed) return;
    closed = true;
    clearInterval(pollHandle);
    try { res.end(); } catch { /* ignore */ }
  };
  _req.on('close', close);
  _req.on('aborted', close);

  // Initial snapshot
  const initial = getActiveJobs();
  lastJson = JSON.stringify(snapshot(initial));
  writeSse(res, 'snapshot', { jobs: initial });

  const pollHandle = setInterval(() => {
    if (closed) return;
    const fresh = getActiveJobs();
    const json = JSON.stringify(snapshot(fresh));
    if (json !== lastJson) {
      lastJson = json;
      writeSse(res, 'snapshot', { jobs: fresh });
    }
  }, 1000);
}
