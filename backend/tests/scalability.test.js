import request from 'supertest';
import { createApp } from '../src/app.js';
import { setupTestDatabase } from './setup.js';
import { env } from '../src/config/env.js';
import { ExecutionQueue } from '../src/modules/execution/executionQueue.js';
import { executionService } from '../src/modules/execution/executionService.js';
import { acquireRedisLock, releaseRedisLock } from '../src/config/redis.js';
import { SUBMISSION_VERDICT } from '@codeathon/shared';

describe('Scalability Hardening: Batched Autosave, Execution Batching & Locks', () => {
  let app;
  let studentToken;
  const contestId = 'contest_sample_2026';

  beforeAll(async () => {
    app = createApp();
    await setupTestDatabase();

    const sLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: 'CS2026002', password: env.DEFAULT_STUDENT_PASSWORD });
    studentToken = sLogin.body.data.accessToken;
  });

  it('drops stale execution jobs that wait longer than maxWaitMs in ExecutionQueue', async () => {
    const q = new ExecutionQueue(1, 10, 40); // 1 worker, 40ms max wait
    const firstJob = q.enqueue(
      () => new Promise((resolve) => setTimeout(() => resolve('ok'), 90))
    );
    const staleJob = q.enqueue(async () => 'should_not_run');

    await expect(firstJob).resolves.toBe('ok');
    await expect(staleJob).rejects.toThrow(/timed out after waiting/i);
    expect(q.getStats().droppedCount).toBe(1);
  });

  it('executes multiple test cases in a single executeBatch call cleanly', async () => {
    const results = await executionService.executeBatch({
      language: 'javascript',
      code: 'const fs = require("fs"); const n = Number(fs.readFileSync(0, "utf8").trim()); console.log(n + 10);',
      testCases: [{ input: '5' }, { input: '12' }, { input: '-3' }],
      timeLimitMs: 3000,
    });

    expect(results).toHaveLength(3);
    expect(results[0].verdict).toBe(SUBMISSION_VERDICT.PASSED);
    expect(results[0].stdout).toBe('15');
    expect(results[1].stdout).toBe('22');
    expect(results[2].stdout).toBe('7');
  });

  it('enforces mutual exclusion via acquireRedisLock and releaseRedisLock', async () => {
    const key = 'test:lock:sweeper';
    const token1 = await acquireRedisLock(key, 10, 'owner-1');
    expect(token1).toBe('owner-1');

    const token2 = await acquireRedisLock(key, 10, 'owner-2');
    expect(token2).toBeNull();

    await releaseRedisLock(key, 'wrong-owner');
    const stillLocked = await acquireRedisLock(key, 10, 'owner-2');
    expect(stillLocked).toBeNull();

    await releaseRedisLock(key, token1);
    const reacquired = await acquireRedisLock(key, 10, 'owner-2');
    expect(reacquired).toBe('owner-2');
    await releaseRedisLock(key, reacquired);
  });

  it('saves multiple changed answers in a single batched autosave request', async () => {
    const startRes = await request(app)
      .post(`/api/v1/student/contests/${contestId}/start`)
      .set('Authorization', `Bearer ${studentToken}`)
      .send({
        rulesAccepted: true,
        privacyAccepted: true,
        baselineFaceDataUrl:
          'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      });
    expect(startRes.status).toBe(200);

    const stateRes = await request(app)
      .get(`/api/v1/student/contests/${contestId}/state`)
      .set('Authorization', `Bearer ${studentToken}`);
    expect(stateRes.status).toBe(200);
    const questions = stateRes.body.data.questions || [];
    expect(questions.length).toBeGreaterThanOrEqual(2);

    const batchRes = await request(app)
      .post(`/api/v1/student/contests/${contestId}/answers/batch`)
      .set('Authorization', `Bearer ${studentToken}`)
      .send({
        answers: [
          {
            questionId: questions[0].id,
            selectedOptions: ['opt1'],
            isMarkedForReview: true,
          },
          {
            questionId: questions[1].id,
            draftCode: 'print(42)',
            language: 'python',
            isMarkedForReview: false,
          },
        ],
      });

    expect(batchRes.status).toBe(200);
    expect(batchRes.body.data.savedCount).toBe(2);

    const verifyState = await request(app)
      .get(`/api/v1/student/contests/${contestId}/state`)
      .set('Authorization', `Bearer ${studentToken}`);
    const saved = verifyState.body.data.savedAnswers || [];
    const q0Saved = saved.find((s) => s.questionId === questions[0].id);
    const q1Saved = saved.find((s) => s.questionId === questions[1].id);
    expect(q0Saved?.selectedOptions).toEqual(['opt1']);
    expect(q0Saved?.isMarkedForReview).toBe(true);
    expect(q1Saved?.draftCode).toBe('print(42)');
  });
});
