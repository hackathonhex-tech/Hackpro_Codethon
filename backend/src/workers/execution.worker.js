import { Worker } from 'bullmq';
import { Emitter } from '@socket.io/redis-emitter';
import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';
import { connectRedis, createRedisConnection, disconnectRedis, getRedis } from '../config/redis.js';
import { SUBMISSION_QUEUE_NAME, WORKER_HEARTBEAT_KEY } from '../config/queue.js';
import { executionService } from '../modules/execution/executionService.js';

const CONCURRENCY = env.WORKER_CONCURRENCY || env.EXECUTION_CONCURRENCY || 4;
const MAX_WAIT_MS = Number(process.env.EXECUTION_MAX_WAIT_MS) || 60000;

async function startWorker() {
  connectRedis();
  const workerConnection = createRedisConnection({ maxRetriesPerRequest: null });
  const emitterClient = createRedisConnection({ maxRetriesPerRequest: null });
  const socketEmitter = new Emitter(emitterClient);

  const worker = new Worker(
    SUBMISSION_QUEUE_NAME,
    async (job) => {
      const enqueuedAt = Number(job.data?.enqueuedAt || job.timestamp || Date.now());
      const waitedMs = Date.now() - enqueuedAt;

      // Drop stale jobs waiting > ~60s so stalled queues clear fast
      if (MAX_WAIT_MS > 0 && waitedMs > MAX_WAIT_MS) {
        logger.warn(`Dropping stale BullMQ execution job ${job.id} after ${Math.round(waitedMs / 1000)}s wait`);
        throw new Error(`Execution job dropped after waiting ${Math.round(waitedMs / 1000)}s in queue.`);
      }

      const {
        code,
        language,
        testCases = [],
        timeLimitMs = 2000,
        memoryLimitMb = 256,
        attemptId = null,
        contestId = null,
        questionId = null,
      } = job.data || {};

      const started = Date.now();
      const results = await executionService.executeBatchLocal({
        code,
        language,
        testCases,
        timeLimitMs,
        memoryLimitMb,
      });

      const durationMs = Date.now() - started;

      if (attemptId) {
        try {
          socketEmitter.to(`attempt:${attemptId}`).emit('execution:result', {
            jobId: String(job.id || ''),
            attemptId,
            contestId,
            questionId,
            language,
            results,
            durationMs,
            workerPid: process.pid,
          });
        } catch (emitErr) {
          logger.warn('Worker socket emitter failed', { error: emitErr?.message });
        }
      }

      return {
        results,
        durationMs,
        workerPid: process.pid,
      };
    },
    {
      connection: workerConnection,
      concurrency: CONCURRENCY,
    }
  );

  worker.on('failed', (job, err) => {
    logger.warn(`Execution job ${job?.id} failed`, { error: err?.message });
  });

  // Maintain heartbeat in Redis so API auto-detects live worker pool
  const beat = async () => {
    try {
      await getRedis().set(WORKER_HEARTBEAT_KEY, `${process.pid}:${Date.now()}`, 'EX', 15);
    } catch (_) {}
  };
  await beat();
  const heartbeatInterval = setInterval(beat, 5000);
  if (heartbeatInterval.unref) heartbeatInterval.unref();

  logger.info(
    `HACKPRO BullMQ Execution Worker started (queue=${SUBMISSION_QUEUE_NAME}, concurrency=${CONCURRENCY}, maxWaitMs=${MAX_WAIT_MS})`
  );

  const shutdown = async (signal) => {
    logger.info(`Execution Worker received ${signal}. Draining active jobs...`);
    clearInterval(heartbeatInterval);
    try {
      await getRedis().del(WORKER_HEARTBEAT_KEY);
    } catch (_) {}
    await Promise.allSettled([
      worker.close(),
      emitterClient.quit().catch(() => emitterClient.disconnect?.()),
      disconnectRedis(),
    ]);
    process.exit(0);
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

startWorker().catch((err) => {
  logger.error('Fatal Execution Worker startup error:', { error: err.message });
  process.exit(1);
});
