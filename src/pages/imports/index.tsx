import type { GetServerSideProps } from 'next';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { AlertTriangle, CheckCircle2, Clock, Inbox, Loader2, Table } from 'lucide-react';
import { Layout } from '@/components/Layout';
import { listJobs, type ImportJobRow, type JobStatus } from '@/lib/db';

const STATUS_ICON: Record<JobStatus, typeof Clock> = {
  queued: Clock,
  processing: Loader2,
  succeeded: CheckCircle2,
  failed: AlertTriangle,
};

const STATUS_TONE: Record<JobStatus, string> = {
  queued: 'text-zinc-300 border-zinc-700',
  processing: 'text-accent-warn border-accent-warn/40',
  succeeded: 'text-accent-ok border-accent-ok/40',
  failed: 'text-accent-fail border-accent-fail/40',
};

const STATUS_LABEL: Record<JobStatus, string> = {
  queued: 'Queued',
  processing: 'Processing',
  succeeded: 'Succeeded',
  failed: 'Failed',
};

interface Props {
  jobs: ImportJobRow[];
}

export default function ImportedDataListPage({ jobs }: Props) {
  const router = useRouter();

  return (
    <Layout>
      <section className="animate-fade-in">
        <button
          type="button"
          onClick={() => router.push('/')}
          className="text-[11px] uppercase tracking-[0.2em] text-zinc-500 hover:text-zinc-300"
        >
          ← back to upload
        </button>
        <div className="mt-3">
          <div className="text-[11px] uppercase tracking-[0.3em] text-zinc-500">imported data</div>
          <h1 className="mt-1 text-3xl font-semibold text-zinc-50">All imports</h1>
          <p className="mt-2 text-zinc-400 max-w-2xl">
            Every import, newest first. Click a row to open the paginated data table.
          </p>
        </div>
      </section>

      <section className="mt-8">
        {jobs.length === 0 ? (
          <div className="rounded-md border border-dashed border-zinc-800 bg-zinc-900/20 p-6 text-center text-[11px] uppercase tracking-[0.2em] text-zinc-500">
            <Inbox className="h-5 w-5 mx-auto mb-2" />
            no imports yet
          </div>
        ) : (
          <div className="overflow-x-auto rounded-md border border-zinc-800">
            <table className="min-w-full text-sm">
              <thead className="bg-zinc-900/60 text-[10px] uppercase tracking-[0.2em] text-zinc-500">
                <tr>
                  <th className="px-3 py-2 text-left">file</th>
                  <th className="px-3 py-2 text-left">status</th>
                  <th className="px-3 py-2 text-right">total</th>
                  <th className="px-3 py-2 text-right">synced</th>
                  <th className="px-3 py-2 text-right">failed</th>
                  <th className="px-3 py-2 text-left">created</th>
                  <th className="px-3 py-2"></th>
                </tr>
              </thead>
              <tbody className="font-mono">
                {jobs.map((job) => {
                  const StatusIcon = STATUS_ICON[job.status];
                  return (
                    <tr key={job.id} className="border-t border-zinc-900 hover:bg-zinc-900/40">
                      <td className="px-3 py-2 text-zinc-200">{job.filename}</td>
                      <td className="px-3 py-2">
                        <span
                          className={`inline-flex items-center gap-1 rounded border ${STATUS_TONE[job.status]} px-2 py-0.5 text-[10px] uppercase tracking-[0.2em]`}
                        >
                          <StatusIcon className={`h-3 w-3 ${job.status === 'processing' ? 'animate-spin' : ''}`} />
                          {STATUS_LABEL[job.status]}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-right num">{job.total_rows.toLocaleString()}</td>
                      <td className="px-3 py-2 text-right num text-accent-ok">{job.succeeded_rows.toLocaleString()}</td>
                      <td className={`px-3 py-2 text-right num ${job.failed_rows > 0 ? 'text-accent-fail' : 'text-zinc-500'}`}>
                        {job.failed_rows.toLocaleString()}
                      </td>
                      <td className="px-3 py-2 text-zinc-400 num">{job.created_at}</td>
                      <td className="px-3 py-2 text-right">
                        <Link
                          href={`/imports/${job.id}/data`}
                          className="inline-flex items-center gap-1 rounded border border-zinc-700 px-2 py-1 text-[10px] uppercase tracking-[0.2em] text-zinc-200 hover:border-zinc-500"
                        >
                          <Table className="h-3 w-3" />
                          open
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </Layout>
  );
}

export const getServerSideProps: GetServerSideProps<Props> = async () => {
  // Server-render the latest 50 jobs so the list is visible without JS.
  return { props: { jobs: listJobs(50) } };
};
