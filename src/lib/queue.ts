import { Queue, QueueEvents } from 'bullmq';
import IORedis from 'ioredis';

export const QUEUE_NAME = 'import-csv';

function getConnection(): IORedis {
  const url = process.env.REDIS_URL || 'redis://localhost:6379';
  return new IORedis(url, { maxRetriesPerRequest: null });
}

declare global {
  // eslint-disable-next-line no-var
  var __sdd_queue: Queue | undefined;
  // eslint-disable-next-line no-var
  var __sdd_queue_events: QueueEvents | undefined;
  // eslint-disable-next-line no-var
  var __sdd_redis: IORedis | undefined;
}

function getRedis(): IORedis {
  if (!globalThis.__sdd_redis) {
    globalThis.__sdd_redis = getConnection();
  }
  return globalThis.__sdd_redis;
}

export function getQueue(): Queue {
  if (!globalThis.__sdd_queue) {
    globalThis.__sdd_queue = new Queue(QUEUE_NAME, { connection: getRedis() });
  }
  return globalThis.__sdd_queue;
}

export function getQueueEvents(): QueueEvents {
  if (!globalThis.__sdd_queue_events) {
    globalThis.__sdd_queue_events = new QueueEvents(QUEUE_NAME, { connection: getRedis() });
  }
  return globalThis.__sdd_queue_events;
}

export interface ImportJobPayload {
  jobId: string;
  filePath: string;
  filename: string;
}
