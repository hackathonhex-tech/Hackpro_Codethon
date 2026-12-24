import { env } from '../../config/env.js';

export class ExecutionQueue {
  constructor(
    concurrency = env.EXECUTION_CONCURRENCY || 2, // Throttled to protect Railway RAM & prevent OOM
    maxQueueSize = env.EXECUTION_MAX_QUEUE || 2000, // Accommodates large batches in queue without drops
    maxWaitMs = Number(process.env.EXECUTION_MAX_WAIT_MS) || 60000 // Drop stale jobs waiting > ~60s
  ) {
    this.concurrency = concurrency;
    this.maxQueueSize = maxQueueSize;
    this.maxWaitMs = maxWaitMs;
    this.activeWorkers = 0;
    this.droppedCount = 0;
    this.queue = [];
  }

  async enqueue(taskFn) {
    if (this.queue.length >= this.maxQueueSize) {
      throw new Error(`Execution queue saturated (${this.maxQueueSize} pending tasks). Please retry in a few seconds.`);
    }
    return new Promise((resolve, reject) => {
      this.queue.push({ taskFn, resolve, reject, enqueuedAt: Date.now() });
      this.processNext();
    });
  }

  processNext() {
    while (this.activeWorkers < this.concurrency && this.queue.length > 0) {
      const nextItem = this.queue.shift();
      const waitedMs = Date.now() - nextItem.enqueuedAt;
      if (this.maxWaitMs > 0 && waitedMs > this.maxWaitMs) {
        this.droppedCount++;
        nextItem.reject(
          new Error(`Execution job timed out after waiting ${Math.round(waitedMs / 1000)}s in queue. Please retry.`)
        );
        continue;
      }

      const { taskFn, resolve, reject } = nextItem;
      this.activeWorkers++;

      (async () => {
        try {
          const result = await taskFn();
          resolve(result);
        } catch (err) {
          reject(err);
        } finally {
          this.activeWorkers--;
          this.processNext();
        }
      })();
    }
  }

  getStats() {
    return {
      activeWorkers: this.activeWorkers,
      queuedTasks: this.queue.length,
      concurrencyLimit: this.concurrency,
      maxQueueSize: this.maxQueueSize,
      maxWaitMs: this.maxWaitMs,
      droppedCount: this.droppedCount,
    };
  }
}

export const executionQueue = new ExecutionQueue();
