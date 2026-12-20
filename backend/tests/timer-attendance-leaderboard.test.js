import request from 'supertest';
import { createApp } from '../src/app.js';
import { setupTestDatabase } from './setup.js';
import { env } from '../src/config/env.js';
import { contestRepository } from '../src/modules/contests/contests.repository.js';
import { attemptRepository } from '../src/modules/attempts/attempts.repository.js';
import { attemptsService } from '../src/modules/attempts/attempts.service.js';
import { contestsService } from '../src/modules/contests/contests.service.js';
import { reportsService } from '../src/modules/reports/reports.service.js';

describe('Batch-Code Attendance, Manual Timer Sync/Auto-Submit, Leaderboard, Reports & CORS', () => {
  let app;
  let adminToken;

  beforeAll(async () => {
    app = createApp();
    await setupTestDatabase();

    const adminLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: env.SUPER_ADMIN_EMAIL, password: env.SUPER_ADMIN_PASSWORD });
    adminToken = adminLogin.body.data.accessToken;
  });

  it('allows X-Exam-Session-Id header in CORS preflight', async () => {
    const res = await request(app)
      .options('/api/v1/student/contests/123/state')
      .set('Origin', 'http://localhost:3000')
      .set('Access-Control-Request-Method', 'GET')
      .set('Access-Control-Request-Headers', 'Authorization, X-Exam-Session-Id');

    expect(res.status).toBe(204);
    expect(res.headers['access-control-allow-headers']).toContain('X-Exam-Session-Id');
  });

  it('marks student present immediately on batchCode login without inflating enrolled count after start', async () => {
    const contest = await contestRepository.create({
      title: 'Batch Code Entry Exam',
      batchCode: 'BATCH777',
      status: 'live',
      activationMode: 'manual',
      durationMinutes: 45,
      startTime: new Date().toISOString(),
      endTime: new Date(Date.now() + 3600000).toISOString(),
      proctorConfig: { enabled: false },
    });

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: 'batch.student@test.com', password: 'BATCH777' });

    expect(loginRes.status).toBe(200);
    const sToken = loginRes.body.data.accessToken;

    const attBeforeStart = await request(app)
      .get(`/api/v1/attendance/${contest.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(attBeforeStart.status).toBe(200);
    expect(attBeforeStart.body.data.totalAssigned).toBe(1);
    expect(attBeforeStart.body.data.totalPresent).toBe(1);

    await request(app)
      .post(`/api/v1/student/contests/${contest.id}/start`)
      .set('Authorization', `Bearer ${sToken}`)
      .send({ rulesAccepted: true });

    const attAfterStart = await request(app)
      .get(`/api/v1/attendance/${contest.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(attAfterStart.body.data.totalAssigned).toBe(1);
    expect(attAfterStart.body.data.totalStarted).toBe(1);

    // Admin clicks Reset (marks candidate back to absent)
    const userIdToReset = attAfterStart.body.data.records[0].userId;
    const resetRes = await request(app)
      .post(`/api/v1/attendance/${contest.id}/mark`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ userId: userIdToReset, status: 'absent' });
    expect(resetRes.status).toBe(200);

    const attAfterReset = await request(app)
      .get(`/api/v1/attendance/${contest.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(attAfterReset.status).toBe(200);
    expect(attAfterReset.body.data.totalAssigned).toBe(1);
    expect(attAfterReset.body.data.totalStarted).toBe(0);
    expect(attAfterReset.body.data.totalPresent).toBe(0);
    expect(attAfterReset.body.data.totalAbsent).toBe(1);
    expect(attAfterReset.body.data.records[0].status).toBe('absent');
    expect(attAfterReset.body.data.records[0].testStartTimestamp).toBeNull();
  });

  it('recalculates active manual attempt endsAt on duration update and auto-submits expired attempts via sweepExpiredAttempts', async () => {
    const contest = await contestRepository.create({
      title: 'Manual 30m Sweep Exam',
      batchCode: 'SWEEP30',
      status: 'live',
      activationMode: 'manual',
      durationMinutes: 60,
      startTime: new Date().toISOString(),
      endTime: new Date(Date.now() + 86400000).toISOString(),
      proctorConfig: { enabled: false },
    });

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: 'timer.student@test.com', password: 'SWEEP30' });
    const sToken = loginRes.body.data.accessToken;

    const startRes = await request(app)
      .post(`/api/v1/student/contests/${contest.id}/start`)
      .set('Authorization', `Bearer ${sToken}`)
      .send({ rulesAccepted: true });
    const attId = startRes.body.data.id;

    // Admin shortens live manual contest to 30m
    await contestsService.updateContest(contest.id, { durationMinutes: 30 });
    const stateHttpRes = await request(app)
      .get(`/api/v1/student/contests/${contest.id}/state`)
      .set('Authorization', `Bearer ${sToken}`);
    expect(stateHttpRes.status).toBe(200);
    const stateRes = stateHttpRes.body.data;
    expect(stateRes.remainingSeconds).toBeLessThanOrEqual(1800);
    expect(stateRes.remainingSeconds).toBeGreaterThan(1780);
    expect(stateRes.serverTime).toBeDefined();

    // Backdate startedAt to 31 minutes ago and run sweepExpiredAttempts
    const thirtyOneMinsAgo = new Date(Date.now() - 31 * 60 * 1000).toISOString();
    await attemptRepository.update(attId, {
      startedAt: thirtyOneMinsAgo,
      endsAt: new Date(Date.now() - 60 * 1000).toISOString(),
    });

    const swept = await attemptsService.sweepExpiredAttempts();
    expect(swept).toBeGreaterThanOrEqual(1);

    const finished = await attemptRepository.findById(attId);
    expect(finished.status).toBe('submitted');
    expect(finished.submissionReason).toBe('time_expired');
    expect(finished.completionTimeSeconds).toBe(1800);
  });

  it('ranks leaderboard entries by score desc & completion time asc and supports report overrides', async () => {
    const contest = await contestRepository.create({
      title: 'Leaderboard & Report Override Contest',
      status: 'live',
      activationMode: 'manual',
      durationMinutes: 60,
      startTime: new Date().toISOString(),
      endTime: new Date(Date.now() + 3600000).toISOString(),
      leaderboardConfig: { enabled: true, displayMode: 'with_names', topN: 50 },
    });

    await attemptRepository.create({
      contestId: contest.id,
      userId: 'u_lb_1',
      userName: 'Fast Winner',
      status: 'submitted',
      totalScore: 80,
      finalScore: 80,
      mcqScore: 30,
      fillBlankScore: 20,
      codingScore: 30,
      completionTimeSeconds: 400,
    });
    await attemptRepository.create({
      contestId: contest.id,
      userId: 'u_lb_2',
      userName: 'Slower Same Score',
      status: 'submitted',
      totalScore: 80,
      finalScore: 80,
      mcqScore: 40,
      fillBlankScore: 10,
      codingScore: 30,
      completionTimeSeconds: 900,
    });

    const lbRes = await request(app)
      .get(`/api/v1/leaderboard/${contest.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(lbRes.status).toBe(200);
    const entries = lbRes.body.data.entries;
    expect(entries).toHaveLength(2);
    expect(entries[0].displayName).toBe('Fast Winner');
    expect(entries[0].fillBlankScore).toBe(20);
    expect(entries[1].displayName).toBe('Slower Same Score');

    // Reports override & reset
    await reportsService.updateReportOverrides(
      contest.id,
      { userId: 'adm1', name: 'Super Admin' },
      { overrides: { averageScore: 92 }, note: 'Adjusted' }
    );
    const rep = await reportsService.getReport(contest.id);
    expect(rep.hasOverrides).toBe(true);
    expect(rep.displayStats.averageScore).toBe(92);

    await reportsService.resetOverrides(contest.id, { userId: 'adm1', name: 'Super Admin' });
    const resetRep = await reportsService.getReport(contest.id);
    expect(resetRep.hasOverrides).toBe(false);
  });

  it('shows 0 enrolled and 0 started in Live Attendance for a brand-new contest before any students are assigned', async () => {
    const freshContest = await contestRepository.create({
      title: 'Fresh Unassigned Draft Contest',
      batchCode: 'AIDS2026',
      status: 'draft',
      activationMode: 'manual',
      durationMinutes: 60,
      startTime: new Date().toISOString(),
      endTime: new Date(Date.now() + 3600000).toISOString(),
    });

    const attRes = await request(app)
      .get(`/api/v1/attendance/${freshContest.id}`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(attRes.status).toBe(200);
    expect(attRes.body.data.totalAssigned).toBe(0);
    expect(attRes.body.data.totalStarted).toBe(0);
    expect(attRes.body.data.totalPresent).toBe(0);
    expect(attRes.body.data.records).toHaveLength(0);
  });
});
