import type { ReactNode } from 'react';

interface StatCardProps {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  tone?: 'neutral' | 'ok' | 'warn' | 'fail';
}

const toneClass: Record<NonNullable<StatCardProps['tone']>, string> = {
  neutral: 'text-zinc-100',
  ok: 'text-accent-ok',
  warn: 'text-accent-warn',
  fail: 'text-accent-fail',
};

export function StatCard({ label, value, hint, tone = 'neutral' }: StatCardProps) {
  return (
    <div className="rounded-md border border-zinc-800 bg-zinc-900/40 p-4">
      <div className="text-[10px] uppercase tracking-[0.2em] text-zinc-500">{label}</div>
      <div className={`mt-1 font-mono text-2xl font-semibold num ${toneClass[tone]}`}>{value}</div>
      {hint ? <div className="mt-1 text-xs text-zinc-500">{hint}</div> : null}
    </div>
  );
}
