import Link from 'next/link';
import { Clock, Loader2 } from 'lucide-react';
import { ProgressBar } from './ProgressBar';
import type { ImportJobRow } from '@/lib/db';

interface ActiveJobCardProps {
  job: ImportJobRow;
}

/**
 * A single row in the dashboard's left rail. Renders filename, status pill,
 * mini progress bar (indeterminate until total_rows > 0), and an "open" link
 * to the status page.
 */
export function ActiveJobCard({ job }: ActiveJobCardProps) {
  const isQueued = job.status === 'queued';
  const tone = isQueued
    ? 'text-zinc-300 border-zinc-700'
    : 'text-accent-warn border-accent-warn/40';
  // Same logic as the status page: indeterminate while we have no
  // processed rows yet, so the rail card doesn't show a misleading 0% on
  // first paint.
  const barMode =
    isQueued || job.processed_rows === 0 ? 'indeterminate' : 'determinate';
  const StatusIcon = isQueued ? Clock : Loader2;

  return (
    <Link
      href={`/imports/${job.id}`}
      className="block rounded-md border border-zinc-800 bg-zinc-900/40 p-3 hover:border-zinc-700 transition-colors"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="font-mono text-xs text-zinc-200 truncate" title={job.filename}>
            {job.filename}
          </div>
          <div className="font-mono text-[10px] text-zinc-500 mt-0.5 num">
            {job.id}
          </div>
        </div>
        <span className={`inline-flex items-center gap-1 rounded border ${tone} px-2 py-0.5 text-[10px] uppercase tracking-[0.2em] flex-none`}>
          <StatusIcon className={`h-3 w-3 ${!isQueued ? 'animate-spin' : ''}`} />
          {isQueued ? 'queued' : 'processing'}
        </span>
      </div>
      <div className="mt-3">
        <ProgressBar
          value={job.processed_rows}
          total={job.total_rows}
          status={isQueued ? 'queued' : 'processing'}
          mode={barMode}
        />
      </div>
      <div className="mt-2 flex justify-between text-[10px] uppercase tracking-[0.2em] text-zinc-500">
        <span>
          <span className="text-accent-ok num">{job.succeeded_rows.toLocaleString()}</span> synced
        </span>
        <span className={job.failed_rows > 0 ? 'text-accent-fail num' : 'num'}>
          {job.failed_rows.toLocaleString()} failed
        </span>
      </div>
    </Link>
  );
}
