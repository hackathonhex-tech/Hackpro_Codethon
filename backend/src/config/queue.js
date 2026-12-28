import { Queue, QueueEvents } from 'bullmq';
import { env } from './env.js';
import { logger } from '../utils/logger.js';
import { createRedisConnection, getRedis, getRedisStatus } from './redis.js';

export const SUBMISSION_QUEUE_NAME = 'submission-execution';
export const WORKER_HEARTBEAT_KEY = 'worker:execution:alive';

let submissionQueue = null;
let submissionQueueEvents = null;
let queueEventsReadyPromise = null;

export const getSubmissionQueue = () => {
  if (env.NODE_ENV === 'test') return null;
  if (submissionQueue) return submissionQueue;

  try {
    const conn = createRedisConnection({ maxRetriesPerRequest: null });
    conn.on('error', () => {});
    submissionQueue = new Queue(SUBMISSION_QUEUE_NAME, {
      connection: conn,
      defaultJobOptions: {
        removeOnComplete: { count: 500 },
        removeOnFail: { count: 500 },
        attempts: 1,
      },
    });
    submissionQueue.on('error', (err) => {
      if (env.NODE_ENV === 'production') {
        logger.warn('BullMQ Queue warning', { error: err?.message });
      }
    });
    return submissionQueue;
  } catch (err) {
    logger.warn('Failed to initialize BullMQ Queue.', { error: err.message });
    return null;
  }
};

export const getSubmissionQueueEvents = async () => {
  if (env.NODE_ENV === 'test') return null;
  if (!submissionQueueEvents) {
    const conn = createRedisConnection({ maxRetriesPerRequest: null });
    conn.on('error', () => {});
    submissionQueueEvents = new QueueEvents(SUBMISSION_QUEUE_NAME, { connection: conn });
    submissionQueueEvents.on('error', () => {});
    queueEventsReadyPromise = submissionQueueEvents.waitUntilReady().catch(() => null);
  }
  await queueEventsReadyPromise;
  return submissionQueueEvents;
};

export const hasActiveRemoteWorkers = async () => {
  try {
    const redisStatus = getRedisStatus();
    if (!redisStatus.isConnected) return false;
    const alive = await getRedis().get(WORKER_HEARTBEAT_KEY);
    if (alive) return true;
    const q = getSubmissionQueue();
    if (q && typeof q.getWorkersCount === 'function') {
      const count = await q.getWorkersCount();
      return Number(count) > 0;
    }
    return false;
  } catch {
    return false;
  }
};

export const closeSubmissionQueue = async () => {
  await Promise.allSettled([
    submissionQueueEvents?.close?.(),
    submissionQueue?.close?.(),
  ]);
  submissionQueueEvents = null;
  submissionQueue = null;
  queueEventsReadyPromise = null;
};
