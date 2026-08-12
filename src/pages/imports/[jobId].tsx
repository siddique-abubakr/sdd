import type { GetServerSideProps } from 'next';
import Head from 'next/head';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Clock, Loader2, Table, Upload } from 'lucide-react';
import { Layout } from '@/components/Layout';
import { StatCard } from '@/components/StatCard';
import { ProgressBar } from '@/components/ProgressBar';
import { NotificationBanner } from '@/components/NotificationBanner';
import { useJobStream, type JobStreamState } from '@/hooks/useJobStream';
import { db, getImportJob, getFailedRows, getLatestNotification, type ImportJobRow, type ImportRowRow } from '@/lib/db';

interface PageProps {
  job: ImportJobRow;
  failedSamples: ImportRowRow[];
  initial: JobStreamState;
}

const STATUS_TONE: Record<JobStreamState['status'], { label: string; cls: string; Icon: typeof Clock }> = {
  queued:     { label: 'QUEUED',     cls: 'text-zinc-300 border-zinc-700',            Icon: Clock },
  processing: { label: 'PROCESSING', cls: 'text-accent-warn border-accent-warn/40',    Icon: Loader2 },
  succeeded:  { label: 'SUCCEEDED',  cls: 'text-accent-ok border-accent-ok/40',        Icon: CheckCircle2 },
  failed:     { label: 'FAILED',     cls: 'text-accent-fail border-accent-fail/40',    Icon: AlertTriangle },
};

export default function ImportStatusPage({ job, failedSamples, initial }: PageProps) {
  const router = useRouter();
  const state = useJobStream(job.id, initial);
  const status = state.status;
  const tone = STATUS_TONE[status];
  const StatusIcon = tone.Icon;

  // "uploading" flash: shows briefly on first paint so users who just
  // redirected from / know the page isn't stuck. Auto-clears after 2s.
  const [showUploadingFlash, setShowUploadingFlash] = useState(true);
  useEffect(() => {
    const t = setTimeout(() => setShowUploadingFlash(false), 2000);
    return () => clearTimeout(t);
  }, []);

  const isTerminal = status === 'succeeded' || status === 'failed';
  // Show indeterminate until the worker reports its first processed batch
  // (>= 25 rows in pass 3, or terminal). This covers both:
  //   - status=queued  → no rows at all
  //   - status=processing, total_rows=0  → worker hasn't started pass 2 yet
  //   - status=processing, processed_rows=0  → worker has counted but
  //     hasn't written its first batch
  const barMode: 'determinate' | 'indeterminate' =
    status === 'queued' ||
    (status === 'processing' && (state.total_rows === 0 || state.processed_rows === 0))
      ? 'indeterminate'
      : 'determinate';

  return (
    <Layout>
      <Head>
        <title>{`sdd · import ${job.id}`}</title>
      </Head>

      <section className="animate-fade-in">
        <button
          type="button"
          onClick={() => router.push('/')}
          className="text-[11px] uppercase tracking-[0.2em] text-zinc-500 hover:text-zinc-300"
        >
          ← back to upload
        </button>

        <div className="mt-3 flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="text-[11px] uppercase tracking-[0.3em] text-zinc-500">import job</div>
            <h1 className="mt-1 font-mono text-2xl text-zinc-50 num break-all">{job.id}</h1>
            <div className="mt-1 text-sm text-zinc-400 font-mono break-all">{job.filename}</div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className={`inline-flex items-center gap-2 rounded border ${tone.cls} px-3 py-1 text-[11px] uppercase tracking-[0.2em]`}>
              <StatusIcon className={`h-3.5 w-3.5 ${status === 'processing' ? 'animate-spin' : ''}`} />
              {tone.label}
            </span>
            {isTerminal ? (
              <Link
                href={`/imports/${job.id}/data`}
                className="inline-flex items-center gap-1 rounded border border-zinc-700 px-3 py-1 text-[11px] uppercase tracking-[0.2em] text-zinc-200 hover:border-zinc-500"
              >
                <Table className="h-3.5 w-3.5" />
                view data
              </Link>
            ) : null}
          </div>
        </div>
        {showUploadingFlash ? (
          <div
            className="mt-2 inline-flex items-center gap-2 rounded border border-zinc-700 bg-zinc-900/60 px-3 py-1 text-[11px] uppercase tracking-[0.2em] text-zinc-300 animate-fade-in"
            role="status"
          >
            <Upload className="h-3.5 w-3.5" />
            upload received · waiting for the worker to pick it up
          </div>
        ) : null}
      </section>

      <section className="mt-8 grid grid-cols-2 sm:grid-cols-4 gap-3">
        <StatCard label="total" value={state.total_rows.toLocaleString()} />
        <StatCard
          label="processed"
          value={state.processed_rows.toLocaleString()}
          tone={state.processed_rows === state.total_rows && state.total_rows > 0 ? 'ok' : 'neutral'}
        />
        <StatCard
          label="succeeded"
          value={state.succeeded_rows.toLocaleString()}
          tone={state.succeeded_rows > 0 ? 'ok' : 'neutral'}
        />
        <StatCard
          label="failed"
          value={state.failed_rows.toLocaleString()}
          tone={state.failed_rows > 0 ? 'fail' : 'neutral'}
        />
      </section>

      <section className="mt-6 rounded-md border border-zinc-800 bg-zinc-900/30 p-4">
        <ProgressBar
          value={state.processed_rows}
          total={state.total_rows}
          status={status}
          mode={barMode}
        />
      </section>

      <section className="mt-6">
        <NotificationBanner
          jobId={job.id}
          status={status}
          subject={state.notification_subject}
          body={state.notification_body}
          recipient={state.notification_recipient}
        />
      </section>

      {isTerminal && state.error_message ? (
        <section className="mt-6 rounded-md border border-accent-fail/40 bg-accent-fail/5 p-4 text-sm text-accent-fail">
          <div className="text-[10px] uppercase tracking-[0.2em] opacity-80 mb-1">job error</div>
          {state.error_message}
        </section>
      ) : null}

      {state.failed_rows > 0 ? (
        <section className="mt-8">
          <div className="text-[10px] uppercase tracking-[0.2em] text-zinc-500 mb-2">
            failed rows · showing up to {failedSamples.length}
          </div>
          <div className="overflow-x-auto rounded-md border border-zinc-800">
            <table className="min-w-full text-sm">
              <thead className="bg-zinc-900/60 text-[10px] uppercase tracking-[0.2em] text-zinc-500">
                <tr>
                  <th className="px-3 py-2 text-left">#</th>
                  <th className="px-3 py-2 text-left">email</th>
                  <th className="px-3 py-2 text-left">external_id</th>
                  <th className="px-3 py-2 text-left">error</th>
                </tr>
              </thead>
              <tbody className="font-mono">
                {failedSamples.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-3 py-4 text-center text-zinc-500">
                      (no failed rows yet)
                    </td>
                  </tr>
                ) : (
                  failedSamples.map((r) => (
                    <tr key={r.id} className="border-t border-zinc-900">
                      <td className="px-3 py-2 text-zinc-400">{r.row_number}</td>
                      <td className="px-3 py-2 text-zinc-200">—</td>
                      <td className="px-3 py-2 text-zinc-200">—</td>
                      <td className="px-3 py-2 text-accent-fail">{r.error ?? '(unknown)'}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
    </Layout>
  );
}

export const getServerSideProps: GetServerSideProps<PageProps> = async (ctx) => {
  const jobId = String(ctx.params?.jobId ?? '');
  const job = getImportJob(jobId);
  if (!job) return { notFound: true };

  // Touching db here triggers migration on first request.
  void db;

  const failedSamples = getFailedRows(jobId, 50);
  const notif = getLatestNotification(jobId);

  const initial: JobStreamState = {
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

  return { props: { job, failedSamples, initial } };
};
