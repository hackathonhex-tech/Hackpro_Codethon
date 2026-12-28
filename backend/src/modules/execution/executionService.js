import { logger } from '../../utils/logger.js';
import { env } from '../../config/env.js';
import { SUBMISSION_VERDICT } from '@codeathon/shared';
import { executionQueue } from './executionQueue.js';
import {
  getSubmissionQueue,
  getSubmissionQueueEvents,
  hasActiveRemoteWorkers,
} from '../../config/queue.js';
import { getSocketServer } from '../../sockets/index.js';
import { pythonRunner } from './runners/pythonRunner.js';
import { javaRunner } from './runners/javaRunner.js';
import { csharpRunner } from './runners/csharpRunner.js';
import { nodeRunner } from './runners/nodeRunner.js';

export class ExecutionService {
  constructor() {
    this.runners = {
      python: pythonRunner,
      py: pythonRunner,
      python3: pythonRunner,
      java: javaRunner,
      jdk: javaRunner,
      csharp: csharpRunner,
      cs: csharpRunner,
      'c#': csharpRunner,
      dotnet: csharpRunner,
      javascript: nodeRunner,
      js: nodeRunner,
      node: nodeRunner,
      nodejs: nodeRunner,
    };
  }

  async executeCode({
    code,
    language = 'python',
    input = '',
    timeLimitMs = 2000,
    memoryLimitMb = 256,
    attemptId = null,
    contestId = null,
    userId = null,
    questionId = null,
  }) {
    const [res] = await this.executeBatch({
      code,
      language,
      testCases: [{ input }],
      timeLimitMs,
      memoryLimitMb,
      attemptId,
      contestId,
      userId,
      questionId,
    });
    return res;
  }

  /**
   * Direct local runner execution inside sandbox (used directly by BullMQ Worker & single-node fallback).
   */
  async executeBatchLocal({
    code,
    language = 'python',
    testCases = [],
    timeLimitMs = 2000,
    memoryLimitMb = 256,
  }) {
    const langKey = (language || 'python').toLowerCase().trim();
    const runner = this.runners[langKey];

    if (!runner) {
      const unsupported = {
        stdout: '',
        stderr: `Language "${language}" is not currently configured in the HACKPRO compiler engine. Supported languages: Java, Python, C#, JavaScript.`,
        verdict: SUBMISSION_VERDICT.COMPILE_ERROR,
        timeMs: 0,
        memoryKb: 0,
      };
      return testCases.map(() => ({ ...unsupported }));
    }

    if (typeof runner.executeBatch === 'function') {
      return await runner.executeBatch({ code, testCases, timeLimitMs, memoryLimitMb });
    }
    const results = [];
    for (const tc of testCases) {
      results.push(
        await runner.execute({
          code,
          input: tc?.input ?? '',
          timeLimitMs,
          memoryLimitMb,
        })
      );
    }
    return results;
  }

  /**
   * Compile once per submission and execute all test cases either via separate BullMQ worker pool or local queue.
   */
  async executeBatch({
    code,
    language = 'python',
    testCases = [],
    timeLimitMs = 2000,
    memoryLimitMb = 256,
    attemptId = null,
    contestId = null,
    userId = null,
    questionId = null,
  }) {
    if (!testCases || testCases.length === 0) return [];

    const maxWaitMs = Number(process.env.EXECUTION_MAX_WAIT_MS) || 60000;
    const mode = env.EXECUTION_MODE || 'auto';
    const shouldUseBullWorker =
      env.NODE_ENV !== 'test' &&
      mode !== 'inline' &&
      (mode === 'worker' || (await hasActiveRemoteWorkers()));

    if (shouldUseBullWorker) {
      try {
        const queue = getSubmissionQueue();
        const queueEvents = await getSubmissionQueueEvents();
        if (queue && queueEvents) {
          const enqueuedAt = Date.now();
          const job = await queue.add('compile-and-run', {
            code,
            language,
            testCases,
            timeLimitMs,
            memoryLimitMb,
            attemptId,
            contestId,
            userId,
            questionId,
            enqueuedAt,
          });
          const workerPayload = await job.waitUntilFinished(queueEvents, maxWaitMs);
          if (Array.isArray(workerPayload?.results)) {
            return workerPayload.results;
          }
          if (Array.isArray(workerPayload)) {
            return workerPayload;
          }
        }
      } catch (err) {
        logger.error(`BullMQ execution error for ${language}:`, { error: err.message });
        const errRes = {
          stdout: '',
          stderr: `Worker Execution Timeout/Error: ${err.message}`,
          verdict: SUBMISSION_VERDICT.RUNTIME_ERROR,
          timeMs: 0,
          memoryKb: 0,
        };
        return testCases.map(() => ({ ...errRes }));
      }
    }

    try {
      const results = await executionQueue.enqueue(() =>
        this.executeBatchLocal({ code, language, testCases, timeLimitMs, memoryLimitMb })
      );

      // Broadcast execution result over Socket.IO for WebSocket-only listeners
      const io = getSocketServer();
      if (io && attemptId) {
        io.to(`attempt:${attemptId}`).emit('execution:result', {
          attemptId,
          contestId,
          questionId,
          language,
          resultsCount: results.length,
        });
      }
      return results;
    } catch (err) {
      logger.error(`Execution error for ${language}:`, err);
      const errRes = {
        stdout: '',
        stderr: `Internal Engine Error: ${err.message}`,
        verdict: SUBMISSION_VERDICT.RUNTIME_ERROR,
        timeMs: 0,
        memoryKb: 0,
      };
      return testCases.map(() => ({ ...errRes }));
    }
  }

  compareOutput(actual, expected) {
    if (actual === undefined || expected === undefined) return false;
    const normalize = (str) =>
      String(str)
        .replace(/\r\n/g, '\n')
        .split('\n')
        .map((line) => line.trimEnd())
        .join('\n')
        .trim();

    return normalize(actual) === normalize(expected);
  }
}

export const executionService = new ExecutionService();
