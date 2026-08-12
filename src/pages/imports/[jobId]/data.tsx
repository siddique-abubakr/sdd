import type { GetServerSideProps } from 'next';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { ArrowLeft, Table as TableIcon } from 'lucide-react';
import { Layout } from '@/components/Layout';
import { getImportJob, getJobRows, type ImportJobRow, type ImportRowRow } from '@/lib/db';

const DEFAULT_PAGE_SIZE = 50;
const ALLOWED_PAGE_SIZES = [25, 50, 100, 200] as const;
type AllowedPageSize = (typeof ALLOWED_PAGE_SIZES)[number];

interface Props {
  job: ImportJobRow;
  rows: ImportRowRow[];
  page: number;
  pageSize: AllowedPageSize;
  total: number;
  totalPages: number;
}

function pickPageSize(raw: string | string[] | undefined): AllowedPageSize {
  const n = Number(Array.isArray(raw) ? raw[0] : raw);
  return (ALLOWED_PAGE_SIZES as readonly number[]).includes(n)
    ? (n as AllowedPageSize)
    : DEFAULT_PAGE_SIZE;
}

export default function JobDataPage({ job, rows, page, pageSize, total, totalPages }: Props) {
  const router = useRouter();

  function goTo(nextPage: number, nextSize: AllowedPageSize) {
    const q: Record<string, string> = { page: String(nextPage), pageSize: String(nextSize) };
    router.push({ pathname: `/imports/${job.id}/data`, query: q });
  }

  return (
    <Layout>
      <section className="animate-fade-in">
        <button
          type="button"
          onClick={() => router.push(`/imports/${job.id}`)}
          className="inline-flex items-center gap-1 text-[11px] uppercase tracking-[0.2em] text-zinc-500 hover:text-zinc-300"
        >
          <ArrowLeft className="h-3 w-3" />
          back to status
        </button>
        <div className="mt-3 flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="text-[11px] uppercase tracking-[0.3em] text-zinc-500">imported data</div>
            <h1 className="mt-1 font-mono text-2xl text-zinc-50 num break-all">{job.filename}</h1>
            <div className="mt-1 text-[11px] uppercase tracking-[0.2em] text-zinc-500 num">
              job {job.id} · {job.total_rows.toLocaleString()} total ·
              <span className="text-accent-ok"> {job.succeeded_rows.toLocaleString()} synced</span> ·
              <span className={job.failed_rows > 0 ? 'text-accent-fail' : ''}>
                {' '}{job.failed_rows.toLocaleString()} failed
              </span>
            </div>
          </div>
          <Link
            href="/imports"
            className="inline-flex items-center gap-1 rounded border border-zinc-700 px-3 py-1.5 text-[11px] uppercase tracking-[0.2em] text-zinc-200 hover:border-zinc-500"
          >
            <TableIcon className="h-3.5 w-3.5" />
            all imports
          </Link>
        </div>
      </section>

      <section className="mt-6 overflow-x-auto rounded-md border border-zinc-800">
        <table className="min-w-full text-sm">
          <thead className="bg-zinc-900/60 text-[10px] uppercase tracking-[0.2em] text-zinc-500">
            <tr>
              <th className="px-3 py-2 text-right">#</th>
              <th className="px-3 py-2 text-left">email</th>
              <th className="px-3 py-2 text-left">first_name</th>
              <th className="px-3 py-2 text-left">last_name</th>
              <th className="px-3 py-2 text-left">external_id</th>
              <th className="px-3 py-2 text-left">status</th>
              <th className="px-3 py-2 text-left">crm_id</th>
              <th className="px-3 py-2 text-right">attempts</th>
              <th className="px-3 py-2 text-left">error</th>
            </tr>
          </thead>
          <tbody className="font-mono">
            {rows.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-3 py-6 text-center text-zinc-500">
                  (no rows)
                </td>
              </tr>
            ) : (
              rows.map((r) => (
                <tr key={r.id} className="border-t border-zinc-900">
                  <td className="px-3 py-2 text-right text-zinc-400 num">{r.row_number}</td>
                  <td className="px-3 py-2 text-zinc-200">{r.email || '—'}</td>
                  <td className="px-3 py-2 text-zinc-200">{r.first_name || '—'}</td>
                  <td className="px-3 py-2 text-zinc-200">{r.last_name || '—'}</td>
                  <td className="px-3 py-2 text-zinc-200">{r.external_id || '—'}</td>
                  <td className="px-3 py-2">
                    <span
                      className={
                        r.status === 'synced'
                          ? 'text-accent-ok'
                          : r.status === 'failed'
                            ? 'text-accent-fail'
                            : 'text-zinc-400'
                      }
                    >
                      {r.status}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-zinc-400">{r.crm_id ?? '—'}</td>
                  <td className="px-3 py-2 text-right num" title={r.attempts === 0 ? 'first try' : `${r.attempts} attempt(s)`}>
                    {r.attempts === 0 ? '—' : r.attempts}
                  </td>
                  <td className="px-3 py-2 text-accent-fail">{r.error ?? '—'}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </section>

      <section className="mt-4 flex flex-wrap items-center justify-between gap-3 text-[11px] uppercase tracking-[0.2em] text-zinc-500">
        <div>
          page <span className="text-zinc-200 num">{page}</span> of{' '}
          <span className="text-zinc-200 num">{totalPages}</span> · {total.toLocaleString()} rows
        </div>
        <div className="flex items-center gap-3">
          <label className="flex items-center gap-2">
            rows / page
            <select
              value={pageSize}
              onChange={(e) => goTo(1, pickPageSize(e.target.value))}
              className="bg-zinc-900 border border-zinc-800 rounded px-2 py-1 text-zinc-200"
            >
              {ALLOWED_PAGE_SIZES.map((n) => (
                <option key={n} value={n}>{n}</option>
              ))}
            </select>
          </label>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => goTo(Math.max(1, page - 1), pageSize)}
              disabled={page <= 1}
              className="rounded border border-zinc-800 px-2 py-1 text-zinc-200 hover:border-zinc-600 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              prev
            </button>
            <button
              type="button"
              onClick={() => goTo(Math.min(totalPages, page + 1), pageSize)}
              disabled={page >= totalPages}
              className="rounded border border-zinc-800 px-2 py-1 text-zinc-200 hover:border-zinc-600 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              next
            </button>
          </div>
        </div>
      </section>
    </Layout>
  );
}

export const getServerSideProps: GetServerSideProps<Props> = async (ctx) => {
  const jobId = String(ctx.params?.jobId ?? '');
  const job = getImportJob(jobId);
  if (!job) return { notFound: true };

  const page = Math.max(1, Number(ctx.query.page) || 1);
  const pageSize = pickPageSize(ctx.query.pageSize as string | string[] | undefined);

  const { rows, total } = getJobRows(jobId, page, pageSize);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  return {
    props: {
      job,
      rows,
      page: Math.min(page, totalPages),
      pageSize,
      total,
      totalPages,
    },
  };
};
