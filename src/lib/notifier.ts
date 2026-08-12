import { db, type ImportJobRow } from './db';

export interface CompletionSummary {
  total: number;
  succeeded: number;
  failed: number;
  durationMs: number | null;
  /**
   * Sum of (attempts - 1) across rows that ended `synced`. Counts only the
   * retries the worker absorbed and recovered from — failed rows with high
   * `attempts` are not retried-recovered and so don't contribute.
   *
   * Optional because the resend endpoint doesn't recompute it; it leaves the
   * field blank ("not recorded") for re-sends of pre-retry-spec jobs.
   */
  transientRetries?: number;
}

function buildSubject(job: ImportJobRow, summary: CompletionSummary): string {
  const status = job.status === 'succeeded' ? 'completed' : 'finished with errors';
  return `[sdd] Import ${job.id} ${status} — ${summary.succeeded}/${summary.total} synced`;
}

function buildBody(job: ImportJobRow, summary: CompletionSummary): string {
  return [
    `Job ID:        ${job.id}`,
    `Filename:      ${job.filename}`,
    `Status:        ${job.status}`,
    `Total rows:    ${summary.total}`,
    `Succeeded:     ${summary.succeeded}`,
    `Failed:        ${summary.failed}`,
    summary.transientRetries !== undefined
      ? `Transient retries absorbed: ${summary.transientRetries}`
      : `Transient retries absorbed: n/a (resend)`,
    `Duration:      ${summary.durationMs == null ? 'n/a' : `${summary.durationMs} ms`}`,
    job.error_message ? `Error:         ${job.error_message}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

export function sendCompletionEmail(
  job: ImportJobRow,
  summary: CompletionSummary,
  recipient: string = process.env.OPS_EMAIL || 'ops@sdd.local',
): void {
  const subject = buildSubject(job, summary);
  const body = buildBody(job, summary);

  db.prepare(
    `INSERT INTO notifications_outbox (job_id, kind, recipient, subject, body)
     VALUES (?, 'email', ?, ?, ?)`,
  ).run(job.id, recipient, subject, body);

  // Mock SMTP — log to the worker terminal so an operator can verify the email went out.
  // Border uses unicode box-drawing chars; stays readable in any modern terminal.
  const line = '─'.repeat(60);
  // eslint-disable-next-line no-console
  console.log(
    [
      '',
      `📧 Mock email sent`,
      line,
      `To:      ${recipient}`,
      `Subject: ${subject}`,
      line,
      body,
      line,
      '',
    ].join('\n'),
  );
}
