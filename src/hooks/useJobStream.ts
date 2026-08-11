import { useEffect, useRef, useState } from 'react';
import type { JobStatus } from '@/lib/db';

export interface JobStreamState {
  status: JobStatus;
  total_rows: number;
  processed_rows: number;
  succeeded_rows: number;
  failed_rows: number;
  finished_at: string | null;
  error_message: string | null;
  notification_subject: string | null;
  notification_body: string | null;
  notification_recipient: string | null;
}

interface SseEvent {
  type: 'progress' | 'done' | 'snapshot';
  job?: JobStreamState;
}

export function useJobStream(jobId: string, initial: JobStreamState) {
  const [state, setState] = useState<JobStreamState>(initial);
  const sourceRef = useRef<EventSource | null>(null);

  useEffect(() => {
    const es = new EventSource(`/api/imports/${jobId}/stream`);
    sourceRef.current = es;

    function onMessage(ev: MessageEvent<string>) {
      try {
        const data = JSON.parse(ev.data) as SseEvent;
        if (data.job) setState((prev) => ({ ...prev, ...data.job! }));
      } catch {
        // ignore malformed events
      }
    }

    es.onmessage = onMessage;
    es.onerror = () => {
      // EventSource auto-reconnects; nothing to do.
    };
    return () => {
      es.close();
      sourceRef.current = null;
    };
  }, [jobId]);

  return state;
}
