import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { Bell, CheckCircle2, AlertTriangle, Clock, Loader2, X } from 'lucide-react';
import type { ImportJobRow, JobStatus } from '@/lib/db';

const LAST_SEEN_KEY = 'sdd.notifications.lastSeenAt';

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

function timeAgo(iso: string | null): string {
  if (!iso) return '';
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return '';
  const diff = Math.max(0, Date.now() - t);
  const s = Math.floor(diff / 1000);
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  return `${d}d ago`;
}

export function NotificationBell() {
  const [open, setOpen] = useState(false);
  const [jobs, setJobs] = useState<ImportJobRow[]>([]);
  const [lastSeen, setLastSeen] = useState<number>(0);
  const [hydrated, setHydrated] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  // Hydrate lastSeen from localStorage on mount.
  useEffect(() => {
    setHydrated(true);
    try {
      const v = window.localStorage.getItem(LAST_SEEN_KEY);
      setLastSeen(v ? Number(v) : 0);
    } catch {
      // localStorage may be unavailable (private mode); treat as 0.
      setLastSeen(0);
    }
  }, []);

  // Fetch the latest jobs every 3s while the popup is open.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    async function load() {
      try {
        const res = await fetch('/api/imports?all=1', { cache: 'no-store' });
        if (!res.ok) return;
        const data = (await res.json()) as { jobs: ImportJobRow[] };
        if (!cancelled) setJobs(data.jobs);
      } catch {
        // ignore network errors
      }
    }
    load();
    const id = setInterval(load, 3000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [open]);

  // Close on outside click or Escape.
  useEffect(() => {
    if (!open) return;
    function onDown(ev: MouseEvent) {
      if (!ref.current) return;
      if (ev.target instanceof Node && !ref.current.contains(ev.target)) setOpen(false);
    }
    function onKey(ev: KeyboardEvent) {
      if (ev.key === 'Escape') setOpen(false);
    }
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  function toggle() {
    if (!open) {
      // Mark as read on open.
      const now = Date.now();
      try { window.localStorage.setItem(LAST_SEEN_KEY, String(now)); } catch { /* ignore */ }
      setLastSeen(now);
    }
    setOpen((v) => !v);
  }

  const unreadCount = hydrated ? jobs.filter((j) => {
    if (!j.finished_at) return false;
    const t = Date.parse(j.finished_at);
    return Number.isFinite(t) && t > lastSeen;
  }).length : 0;

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={toggle}
        aria-label="Notifications"
        aria-expanded={open}
        className="relative inline-flex h-9 w-9 items-center justify-center rounded border border-zinc-800 text-zinc-200 hover:border-zinc-700 hover:text-white"
      >
        <Bell className="h-4 w-4" aria-hidden />
        {unreadCount > 0 ? (
          <span
            className="absolute -top-1 -right-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-accent-warn px-1 text-[10px] font-semibold text-zinc-950 num"
            aria-label={`${unreadCount} unread`}
          >
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        ) : null}
      </button>

      {open ? (
        <div className="absolute right-0 mt-2 w-96 max-w-[calc(100vw-2rem)] rounded-md border border-zinc-800 bg-zinc-950 shadow-xl z-50">
          <div className="flex items-center justify-between border-b border-zinc-800 px-3 py-2">
            <div className="text-[10px] uppercase tracking-[0.2em] text-zinc-500">
              notifications
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="text-zinc-500 hover:text-zinc-200"
              aria-label="Close"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <ul className="max-h-96 overflow-y-auto divide-y divide-zinc-900">
            {jobs.length === 0 ? (
              <li className="px-3 py-4 text-[11px] uppercase tracking-[0.2em] text-zinc-500">
                no jobs yet
              </li>
            ) : (
              jobs.map((job) => {
                const StatusIcon = STATUS_ICON[job.status];
                const tone = STATUS_TONE[job.status];
                const label = STATUS_LABEL[job.status];
                const when = job.finished_at ?? job.started_at ?? job.created_at;
                return (
                  <li key={job.id}>
                    <Link
                      href={`/imports/${job.id}/data`}
                      className="block px-3 py-2 hover:bg-zinc-900/60"
                      onClick={() => setOpen(false)}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-mono text-xs text-zinc-200 truncate" title={job.filename}>
                            {job.filename}
                          </div>
                          <div className="font-mono text-[10px] text-zinc-500 mt-0.5 num">
                            {job.succeeded_rows}/{job.total_rows} synced · {timeAgo(when)}
                          </div>
                        </div>
                        <span className={`inline-flex items-center gap-1 rounded border ${tone} px-2 py-0.5 text-[10px] uppercase tracking-[0.2em] flex-none`}>
                          <StatusIcon className={`h-3 w-3 ${job.status === 'processing' ? 'animate-spin' : ''}`} />
                          {label}
                        </span>
                      </div>
                    </Link>
                  </li>
                );
              })
            )}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
