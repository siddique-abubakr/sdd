import { Mail, RotateCw } from 'lucide-react';
import { useState } from 'react';

interface NotificationBannerProps {
  jobId: string;
  status: 'queued' | 'processing' | 'succeeded' | 'failed';
  subject: string | null;
  body: string | null;
  recipient: string | null;
}

export function NotificationBanner({
  jobId,
  status,
  subject,
  body,
  recipient,
}: NotificationBannerProps) {
  const [resending, setResending] = useState(false);
  const [resent, setResent] = useState(false);

  if (status !== 'succeeded' && status !== 'failed') return null;

  const tone =
    status === 'succeeded'
      ? 'border-accent-ok/40 bg-accent-ok/5 text-accent-ok'
      : 'border-accent-fail/40 bg-accent-fail/5 text-accent-fail';

  async function resend() {
    setResending(true);
    setResent(false);
    try {
      const res = await fetch(`/api/imports/${jobId}/resend-notification`, { method: 'POST' });
      if (res.ok) setResent(true);
    } finally {
      setResending(false);
    }
  }

  return (
    <div className={`animate-slide-in rounded-md border ${tone} p-4`}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <Mail className="h-4 w-4 mt-0.5 flex-none" aria-hidden />
          <div className="min-w-0">
            <div className="text-[10px] uppercase tracking-[0.2em] opacity-80">mock email</div>
            <div className="font-medium truncate">{subject ?? '(no subject)'}</div>
            {recipient ? (
              <div className="text-xs opacity-70">to: {recipient}</div>
            ) : null}
            {body ? (
              <pre className="mt-2 max-h-40 overflow-auto rounded border border-current/20 bg-black/30 p-2 text-[11px] leading-relaxed opacity-90 whitespace-pre-wrap font-mono">
{body}
              </pre>
            ) : null}
            {resent ? <div className="mt-2 text-xs opacity-80">resent.</div> : null}
          </div>
        </div>
        <button
          type="button"
          onClick={resend}
          disabled={resending}
          className="inline-flex items-center gap-1.5 rounded border border-current/40 px-2 py-1 text-[11px] uppercase tracking-[0.2em] hover:bg-current/10 disabled:opacity-50"
        >
          <RotateCw className={`h-3 w-3 ${resending ? 'animate-spin' : ''}`} />
          resend
        </button>
      </div>
    </div>
  );
}
