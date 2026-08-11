interface ProgressBarProps {
  value: number;        // processed
  total: number;        // total rows
  status: 'queued' | 'processing' | 'succeeded' | 'failed';
}

export function ProgressBar({ value, total, status }: ProgressBarProps) {
  const safeTotal = Math.max(total, 1);
  const pct = Math.min(100, Math.max(0, (value / safeTotal) * 100));
  const tone =
    status === 'succeeded'
      ? 'bg-accent-ok'
      : status === 'failed'
        ? 'bg-accent-fail'
        : 'bg-accent-warn';
  const showStripe = status === 'processing';
  return (
    <div className="space-y-2">
      <div className="h-2 w-full rounded-sm border border-zinc-800 bg-zinc-900/60 overflow-hidden">
        <div
          className={`h-full ${tone} ${showStripe ? 'bg-[length:32px_32px] bg-[linear-gradient(45deg,rgba(0,0,0,0.15)_25%,transparent_25%,transparent_50%,rgba(0,0,0,0.15)_50%,rgba(0,0,0,0.15)_75%,transparent_75%,transparent)] animate-stripe' : ''} transition-[width] duration-300`}
          style={{ width: `${pct}%` }}
          role="progressbar"
          aria-valuenow={Math.round(pct)}
          aria-valuemin={0}
          aria-valuemax={100}
        />
      </div>
      <div className="flex justify-between text-[11px] uppercase tracking-[0.2em] text-zinc-500">
        <span>{pct.toFixed(1)}%</span>
        <span className="font-mono num">
          {value.toLocaleString()} / {total.toLocaleString()}
        </span>
      </div>
    </div>
  );
}
