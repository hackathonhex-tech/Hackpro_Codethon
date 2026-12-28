import { jest } from '@jest/globals';
import { calculateAttemptTiming, isAttemptActive } from '../src/utils/time.js';
import { hashPassword, comparePassword } from '../src/utils/password.js';
import {
  signAccessToken,
  signRefreshToken,
  verifyAccessToken,
  verifyRefreshToken,
  getCookieOptions,
} from '../src/utils/jwt.js';
import { parseCsv, toCsv } from '../src/utils/csv.js';
import { ExecutionQueue } from '../src/modules/execution/executionQueue.js';
import { executionService } from '../src/modules/execution/executionService.js';
import { BaseRepository } from '../src/utils/baseRepository.js';
import {
  createContestSchema,
  logProctorEventSchema,
  attachProctorClipSchema,
  createQuestionSchema,
  SUBMISSION_VERDICT,
} from '@codeathon/shared';

describe('Unit Tests: Utilities, Shared Schemas, Repository & Execution Engine', () => {
  describe('utils/time.js', () => {
    it('calculates remaining seconds in manual mode using durationMinutes ignoring future contestEndAt', () => {
      const startedAt = new Date(Date.now() - 10 * 60 * 1000).toISOString(); // 10 mins ago
      const farFutureEnd = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString();
      const timing = calculateAttemptTiming(startedAt, 30, farFutureEnd, 0, 0, true);

      expect(timing.isExpired).toBe(false);
      // ~20 minutes remaining (~1200s)
      expect(timing.remainingSeconds).toBeGreaterThan(1180);
      expect(timing.remainingSeconds).toBeLessThanOrEqual(1200);
    });

    it('clamps to contestEndAt in scheduled mode when contest ends earlier than duration', () => {
      const startedAt = new Date(Date.now() - 5 * 60 * 1000).toISOString();
      const shortContestEnd = new Date(Date.now() + 10 * 60 * 1000).toISOString();
      const timing = calculateAttemptTiming(startedAt, 60, shortContestEnd, 0, 0, false);

      expect(timing.isExpired).toBe(false);
      expect(timing.remainingSeconds).toBeGreaterThan(580);
      expect(timing.remainingSeconds).toBeLessThanOrEqual(600);
    });

    it('applies extensionSeconds in both manual and scheduled modes and flags expiration accurately', () => {
      const expiredStart = new Date(Date.now() - 40 * 60 * 1000).toISOString();
      const expiredTiming = calculateAttemptTiming(expiredStart, 30, null, 0, 0, true);
      expect(expiredTiming.isExpired).toBe(true);
      expect(expiredTiming.remainingSeconds).toBe(0);

      const extendedTiming = calculateAttemptTiming(expiredStart, 30, null, 0, 20 * 60, true);
      expect(extendedTiming.isExpired).toBe(false);
      expect(extendedTiming.remainingSeconds).toBeGreaterThan(580);

      expect(
        isAttemptActive(
          { status: 'in_progress', startedAt: new Date().toISOString() },
          { activationMode: 'manual', durationMinutes: 30 }
        )
      ).toBe(true);
      expect(
        isAttemptActive(
          { status: 'submitted', startedAt: new Date().toISOString() },
          { activationMode: 'manual', durationMinutes: 30 }
        )
      ).toBe(false);
    });
  });

  describe('utils/password.js', () => {
    it('hashes passwords securely and validates comparisons', async () => {
      const hash = await hashPassword('MySecret#2026');
      expect(hash).toBeDefined();
      expect(hash).not.toBe('MySecret#2026');
      expect(await comparePassword('MySecret#2026', hash)).toBe(true);
      expect(await comparePassword('WrongPassword', hash)).toBe(false);
      expect(await comparePassword('', hash)).toBe(false);
    });
  });

  describe('utils/jwt.js', () => {
    it('signs and verifies access & refresh tokens and rejects invalid tokens', () => {
      const access = signAccessToken({ userId: 'u_1', role: 'student' });
      const refresh = signRefreshToken({ userId: 'u_1', tokenId: 't_1' });

      expect(verifyAccessToken(access)?.userId).toBe('u_1');
      expect(verifyRefreshToken(refresh)?.tokenId).toBe('t_1');
      expect(verifyAccessToken('tampered.token.value')).toBeNull();
      expect(verifyRefreshToken(access)).toBeNull(); // wrong secret

  const cookieOpts = getCookieOptions(true);
      expect(cookieOpts.httpOnly).toBe(true);
      expect(cookieOpts.maxAge).toBe(7 * 24 * 60 * 60 * 1000);

      // Verify student access tokens live >= 6h (prevents 15m mid-exam logout) while admin keeps short TTL
      const studentDecoded = verifyAccessToken(access);
      const adminDecoded = verifyAccessToken(signAccessToken({ userId: 'a_1', role: 'admin' }));
      expect(studentDecoded.exp - studentDecoded.iat).toBeGreaterThanOrEqual(6 * 3600);
      expect(adminDecoded.exp - adminDecoded.iat).toBeLessThan(6 * 3600);
    });
  });

  describe('utils/csv.js', () => {
    it('parses CSV rows with quoted commas and round-trips via toCsv', () => {
      const csvInput = 'name,email,department\r\n"Doe, Jane",jane@test.com,"CS, AI"\r\nBob,bob@test.com,IT';
      const parsed = parseCsv(csvInput);
      expect(parsed).toHaveLength(2);
      expect(parsed[0]).toEqual({ name: 'Doe, Jane', email: 'jane@test.com', department: 'CS, AI' });
      expect(parsed[1]).toEqual({ name: 'Bob', email: 'bob@test.com', department: 'IT' });

      const exported = toCsv(parsed);
      expect(exported).toContain('"Doe, Jane"');
      expect(exported).toContain('"CS, AI"');
      expect(parseCsv('')).toEqual([]);
    });
  });

  describe('modules/execution/executionQueue.js & executionService.js', () => {
    it('throttles concurrency strictly to configured limit and rejects overflow', async () => {
      const q = new ExecutionQueue(2, 3);
      let peakConcurrent = 0;
      let running = 0;

      const makeJob = (ms) => async () => {
        running++;
        if (running > peakConcurrent) peakConcurrent = running;
        await new Promise((r) => setTimeout(r, ms));
        running--;
        return ms;
      };

      const p1 = q.enqueue(makeJob(40));
      const p2 = q.enqueue(makeJob(40));
      const p3 = q.enqueue(makeJob(20));
      const p4 = q.enqueue(makeJob(20));
      const p5 = q.enqueue(makeJob(20));

      // Queue now holds 3 pending jobs (p3, p4, p5), so a 6th enqueue should reject at maxQueueSize=3
      await expect(q.enqueue(makeJob(10))).rejects.toThrow(/Execution queue saturated/);

      const results = await Promise.all([p1, p2, p3, p4, p5]);
      expect(results).toEqual([40, 40, 20, 20, 20]);
      expect(peakConcurrent).toBeLessThanOrEqual(2);
      expect(q.getStats().activeWorkers).toBe(0);
    });

    it('normalizes trailing spaces and CRLF in compareOutput and rejects unknown languages', async () => {
      expect(executionService.compareOutput('1 2  \r\n3\n', '1 2\n3')).toBe(true);
      expect(executionService.compareOutput('hello', 'world')).toBe(false);

      const res = await executionService.executeCode({ code: 'print(1)', language: 'cobol_unknown' });
      expect(res.verdict).toBe(SUBMISSION_VERDICT.COMPILE_ERROR);
      expect(res.stderr).toMatch(/not currently configured/);
    });
  });

  describe('utils/baseRepository.js', () => {
    it('supports full CRUD, regex/$in/$ne queries, and deleteMany in test mode', async () => {
      const repo = new BaseRepository('unit_test_repo');
      await repo.clear();

      const a = await repo.create({ name: 'Alpha', tag: 'one', score: 10 });
      const b = await repo.create({ name: 'Beta', tag: 'two', score: 20 });
      await repo.create({ name: 'Gamma', tag: 'one', score: 30 });

      expect(await repo.count({ tag: 'one' })).toBe(2);
      expect((await repo.find({ tag: { $in: ['two'] } })).length).toBe(1);
      expect((await repo.find({ name: { $regex: '^al', $options: 'i' } })).length).toBe(1);
      expect((await repo.find({ tag: { $ne: 'one' } })).length).toBe(1);

      const updated = await repo.update(a.id, { score: 99 });
      expect(updated.score).toBe(99);
      expect((await repo.findById(a.id)).score).toBe(99);

      expect(await repo.delete(b.id)).toBe(true);
      expect(await repo.findById(b.id)).toBeNull();

      expect(await repo.deleteMany({ tag: 'one' })).toBe(2);
      expect(await repo.count({})).toBe(0);
    });
  });

  describe('@codeathon/shared Zod schemas', () => {
    it('validates contest, fill_blank question, clean proctor event, and attach clip schemas', () => {
      const validContest = createContestSchema.parse({
        title: 'Unit Test Contest',
        startTime: new Date().toISOString(),
        endTime: new Date(Date.now() + 3600000).toISOString(),
        durationMinutes: 60,
        enableFillBlank: true,
        proctorConfig: {
          enabled: true,
          enableWebcam: false,
          recordVideoClips: true,
        },
      });
      expect(validContest.enableFillBlank).toBe(true);
      expect(validContest.proctorConfig.enableWebcam).toBe(false);

      const cleanEvent = logProctorEventSchema.parse({
        contestId: 'c1',
        type: 'periodic_check',
        severity: 'clean',
        evidenceKey: 'proctoring/c1/a1/snapshot/test.webp',
      });
      expect(cleanEvent.severity).toBe('clean');

      const clipPayload = attachProctorClipSchema.parse({
        eventIds: ['ev1', 'ev2'],
        clipBeforeKey: 'proctoring/c1/a1/video_clip/before.webm',
        clipAfterKey: 'proctoring/c1/a1/video_clip/after.webm',
      });
      expect(clipPayload.eventIds).toHaveLength(2);

      const fillQuestion = createQuestionSchema.parse({
        contestId: 'c1',
        sectionId: 's1',
        type: 'fill_blank',
        title: 'Predict Output',
        statement: 'What is printed?',
        marks: 10,
        fillBlankConfig: {
          acceptedAnswers: ['42', 'forty-two'],
          caseSensitive: false,
        },
      });
      expect(fillQuestion.type).toBe('fill_blank');
    });
  });
});
