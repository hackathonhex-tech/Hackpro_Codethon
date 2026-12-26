import request from 'supertest';
import { createApp } from '../src/app.js';
import { setupTestDatabase } from './setup.js';
import { env } from '../src/config/env.js';
import { contestRepository } from '../src/modules/contests/contests.repository.js';
import { proctorEventRepository } from '../src/modules/proctoring/proctoring.repository.js';

const TINY_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

describe('Proctoring Gate, Clean Frames, 30s Clips, Reports & Revoke', () => {
  let app;
  let adminToken;
  let studentToken;
  let otherStudentToken;

  beforeAll(async () => {
    app = createApp();
    await setupTestDatabase();

    const adminLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: env.SUPER_ADMIN_EMAIL, password: env.SUPER_ADMIN_PASSWORD });
    adminToken = adminLogin.body.data.accessToken;

    const studentLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: 'CS2026001', password: env.DEFAULT_STUDENT_PASSWORD });
    studentToken = studentLogin.body.data.accessToken;

    const otherLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: 'CS2026002', password: env.DEFAULT_STUDENT_PASSWORD });
    otherStudentToken = otherLogin.body.data.accessToken;
  });

  it('enforces mandatory webcam baseline photo only when enableWebcam is true', async () => {
    const camContest = await contestRepository.create({
      title: 'Strict Webcam Test',
      status: 'live',
      activationMode: 'manual',
      durationMinutes: 30,
      startTime: new Date().toISOString(),
      endTime: new Date(Date.now() + 3600000).toISOString(),
      proctorConfig: { enabled: true, enableWebcam: true, maxViolations: 5 },
    });

    // Missing face photo should block with 400 PROCTOR_MEDIA_REQUIRED
    const blockedRes = await request(app)
      .post(`/api/v1/student/contests/${camContest.id}/start`)
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ rulesAccepted: true });

    expect(blockedRes.status).toBe(400);
    expect(blockedRes.body.error.code).toBe('PROCTOR_MEDIA_REQUIRED');

    // Supplying baselineFaceDataUrl allows attempt start
    const okRes = await request(app)
      .post(`/api/v1/student/contests/${camContest.id}/start`)
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ rulesAccepted: true, baselineFaceDataUrl: TINY_PNG_DATA_URL });

    expect(okRes.status).toBe(200);
    expect(okRes.body.data.status).toBe('in_progress');

    // When enableWebcam is false, start works without face photo
    const noCamContest = await contestRepository.create({
      title: 'No Webcam Test',
      status: 'live',
      activationMode: 'manual',
      durationMinutes: 30,
      startTime: new Date().toISOString(),
      endTime: new Date(Date.now() + 3600000).toISOString(),
      proctorConfig: { enabled: true, enableWebcam: false, maxViolations: 5 },
    });

    const noCamRes = await request(app)
      .post(`/api/v1/student/contests/${noCamContest.id}/start`)
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ rulesAccepted: true });

    expect(noCamRes.status).toBe(200);
  });

  it('keeps clean periodic checks out of violation counts, samples up to 30 clean frames, attaches 30s clips, and clears report on revoke', async () => {
    const contestRes = await request(app)
      .post('/api/v1/contests')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'Full Proctor Report Lifecycle',
        startTime: new Date(Date.now() - 60000).toISOString(),
        endTime: new Date(Date.now() + 3600000).toISOString(),
        durationMinutes: 45,
        status: 'live',
        activationMode: 'manual',
        enableMcq: true,
        enableFillBlank: true,
        enableCoding: false,
        proctorConfig: {
          enabled: true,
          enableWebcam: true,
          enableAudioMonitor: true,
          recordVideoClips: true,
          maxViolations: 5,
        },
      });
    expect(contestRes.status).toBe(201);
    const contestId = contestRes.body.data.id;

    // Add 1 MCQ and 1 Fill-in question
    const secRes = await request(app)
      .post('/api/v1/sections')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ contestId, title: 'Section A', order: 1 });
    const sectionId = secRes.body.data.id;

    const mcqRes = await request(app)
      .post('/api/v1/questions')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        contestId,
        sectionId,
        type: 'mcq',
        title: 'Q1',
        statement: '2+2?',
        marks: 10,
        mcqOptions: [
          { id: 'opt_a', text: '3', isCorrect: false },
          { id: 'opt_b', text: '4', isCorrect: true },
        ],
      });
    const fillRes = await request(app)
      .post('/api/v1/questions')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        contestId,
        sectionId,
        type: 'fill_blank',
        title: 'Q2 Fill',
        statement: 'Output of print(7)?',
        marks: 10,
        fillBlankConfig: { acceptedAnswers: ['7'] },
      });

    // Start attempt with baseline face
    const startRes = await request(app)
      .post(`/api/v1/student/contests/${contestId}/start`)
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ rulesAccepted: true, baselineFaceDataUrl: TINY_PNG_DATA_URL });
    expect(startRes.status).toBe(200);
    const attemptId = startRes.body.data.id;

    // Save correct MCQ & Fill answers
    await request(app)
      .post(`/api/v1/student/contests/${contestId}/answers`)
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ questionId: mcqRes.body.data.id, selectedOptions: ['opt_b'] });

    await request(app)
      .post(`/api/v1/student/contests/${contestId}/answers`)
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ questionId: fillRes.body.data.id, textAnswer: '7' });

    // Log 34 clean periodic frames (should NOT increment violationCount)
    for (let i = 0; i < 34; i++) {
      const cleanRes = await request(app)
        .post('/api/v1/proctor/events')
        .set('Authorization', `Bearer ${studentToken}`)
        .send({
          contestId,
          attemptId,
          type: 'periodic_check',
          severity: 'clean',
          evidenceUrl: `https://cdn.example.com/clean-${i}.webp`,
        });
      expect(cleanRes.status).toBe(201);
      expect(cleanRes.body.data.severity).toBe('clean');
      expect(cleanRes.body.data.violationCount).toBe(0);
    }

    // Log 1 violation and attach 30s before/after clips
    const violRes = await request(app)
      .post('/api/v1/proctor/events')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({
        contestId,
        attemptId,
        type: 'looking_away',
        evidenceUrl: 'https://cdn.example.com/viol.webp',
        details: { direction: 'Left' },
      });
    expect(violRes.status).toBe(201);
    expect(violRes.body.data.violationCount).toBe(1);
    const eventId = violRes.body.data.eventId;
    expect(eventId).toBeDefined();

    // Another student cannot hijack/attach clip to this student's event
    const hijackRes = await request(app)
      .post('/api/v1/proctor/events/attach-clip')
      .set('Authorization', `Bearer ${otherStudentToken}`)
      .send({
        eventIds: [eventId],
        clipBeforeUrl: 'https://evil.example.com/fake.webm',
      });
    expect(hijackRes.status).toBe(200);
    expect(hijackRes.body.data.updatedCount).toBe(0);

    // Owner attaches 30s before & 30s after clips
    const attachRes = await request(app)
      .post('/api/v1/proctor/events/attach-clip')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({
        eventIds: [eventId],
        clipBeforeUrl: 'https://cdn.example.com/before-30s.webm',
        clipAfterUrl: 'https://cdn.example.com/after-30s.webm',
      });
    expect(attachRes.status).toBe(200);
    expect(attachRes.body.data.updatedCount).toBe(1);

    // Finish assessment
    const finishRes = await request(app)
      .post(`/api/v1/student/contests/${contestId}/finish`)
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ reason: 'user_submit' });
    expect(finishRes.status).toBe(200);
    expect(finishRes.body.data.totalScore).toBe(20);

    // Live security feed only shows actual violations (1, not 35)
    const feedRes = await request(app)
      .get('/api/v1/proctor/feed')
      .query({ contestId })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(feedRes.status).toBe(200);
    expect(feedRes.body.data).toHaveLength(1);

    // Candidate report includes 30 sampled clean frames + 1 violation = 31 timeline cards + before/after clips + integrity %
    const reportRes = await request(app)
      .get(`/api/v1/proctor/report/${contestId}/${attemptId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(reportRes.status).toBe(200);
    const rep = reportRes.body.data;
    expect(rep.overall.totalScore).toBe(20);
    expect(rep.overall.percentage).toBe(100);
    expect(rep.proctoring.violationRating).toBe('Low');
    expect(rep.proctoring.integrityPercentage).toBeGreaterThanOrEqual(80);
    const cleanTimeline = rep.proctoring.timeline.filter((t) => t.severity === 'clean');
    const violTimeline = rep.proctoring.timeline.find((t) => t.type === 'looking_away');
    expect(cleanTimeline).toHaveLength(30);
    expect(violTimeline.clipBeforeUrl).toBe('https://cdn.example.com/before-30s.webm');
    expect(violTimeline.clipAfterUrl).toBe('https://cdn.example.com/after-30s.webm');

    // Revoking submission also clears report & proctor_events
    const revokeRes = await request(app)
      .post('/api/v1/submissions/revoke')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ attemptId, reason: 'Revoke with report test', resetAnswers: true });
    expect(revokeRes.status).toBe(200);

    const remainingEvents = await proctorEventRepository.findByAttempt(attemptId);
    expect(remainingEvents).toHaveLength(0);

    const reportsListAfter = await request(app)
      .get(`/api/v1/proctor/reports/${contestId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(reportsListAfter.status).toBe(200);
    expect(reportsListAfter.body.data.reports.find((r) => r.attemptId === attemptId)).toBeUndefined();

    const detailAfter = await request(app)
      .get(`/api/v1/proctor/report/${contestId}/${attemptId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(detailAfter.status).toBe(404);
  });

  it('deletes candidate report and resets attempt, leaderboard, proctor feed, and attendance everywhere', async () => {
    const contestRes = await request(app)
      .post('/api/v1/contests')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'Delete Report Reset Exam',
        startTime: new Date(Date.now() - 60000).toISOString(),
        endTime: new Date(Date.now() + 3600000).toISOString(),
        durationMinutes: 45,
        status: 'live',
        activationMode: 'manual',
        enableMcq: true,
        proctorConfig: { enabled: true, enableWebcam: false },
      });
    const contestId = contestRes.body.data.id;

    const startRes = await request(app)
      .post(`/api/v1/student/contests/${contestId}/start`)
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ rulesAccepted: true });
    const attemptId = startRes.body.data.id;

    await request(app)
      .post('/api/v1/proctor/events')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ contestId, attemptId, type: 'tab_switch', severity: 'medium' });

    await request(app)
      .post(`/api/v1/student/contests/${contestId}/finish`)
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ reason: 'user_submit' });

    const delRes = await request(app)
      .delete(`/api/v1/proctor/report/${contestId}/${attemptId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(delRes.status).toBe(200);
    expect(delRes.body.data.deleted).toBe(true);

    // Report, proctoring feed, leaderboard, and attendance are all reset
    const reportsRes = await request(app)
      .get(`/api/v1/proctor/reports/${contestId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(reportsRes.body.data.reports).toHaveLength(0);

    const feedRes = await request(app)
      .get('/api/v1/proctor/feed')
      .query({ contestId })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(feedRes.body.data).toHaveLength(0);

    const lbRes = await request(app)
      .get(`/api/v1/leaderboard/${contestId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(lbRes.body.data.entries).toHaveLength(0);

    const attRes = await request(app)
      .get(`/api/v1/attendance/${contestId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    const csRow = attRes.body.data.records.find((r) => r.rollNumber === 'CS2026001');
    expect(csRow?.status).toBe('absent');
    expect(csRow?.testStartTimestamp).toBeNull();
  });

  it('never auto-submits during headerWarningOnly or autoSubmitOnLimit=false even past violation limit', async () => {
    const contestRes = await request(app)
      .post('/api/v1/contests')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'Header Warning Only Exam',
        startTime: new Date(Date.now() - 60000).toISOString(),
        endTime: new Date(Date.now() + 3600000).toISOString(),
        durationMinutes: 45,
        status: 'live',
        activationMode: 'manual',
        enableMcq: true,
        proctorConfig: {
          enabled: true,
          enableWebcam: false,
          maxViolations: 3,
          autoSubmitOnLimit: false,
          headerWarningOnly: true,
        },
      });
    expect(contestRes.status).toBe(201);
    const contestId = contestRes.body.data.id;

    const startRes = await request(app)
      .post(`/api/v1/student/contests/${contestId}/start`)
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ rulesAccepted: true });
    expect(startRes.status).toBe(200);
    const attemptId = startRes.body.data.id;

    for (let i = 0; i < 6; i++) {
      const logRes = await request(app)
        .post('/api/v1/proctor/events')
        .set('Authorization', `Bearer ${studentToken}`)
        .send({ contestId, attemptId, type: 'tab_switch', severity: 'medium' });
      expect(logRes.status).toBe(201);
      expect(logRes.body.data.autoSubmitted).toBe(false);
      expect(logRes.body.data.maxViolations).toBeNull();
    }

    const stateRes = await request(app)
      .get(`/api/v1/student/contests/${contestId}/state`)
      .set('Authorization', `Bearer ${studentToken}`);
    expect(stateRes.status).toBe(200);
    expect(stateRes.body.data.attempt.status).toBe('in_progress');

    // Also verify autoSubmitOnLimit=false alone prevents auto-submit even if violationAction defaulted to auto_submit
    const contestRes2 = await request(app)
      .post('/api/v1/contests')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'No AutoSubmit Legacy Test',
        startTime: new Date(Date.now() - 60000).toISOString(),
        endTime: new Date(Date.now() + 3600000).toISOString(),
        durationMinutes: 45,
        status: 'live',
        activationMode: 'manual',
        enableMcq: true,
        proctorConfig: {
          enabled: true,
          enableWebcam: false,
          maxViolations: 2,
          autoSubmitOnLimit: false,
        },
      });
    const cid2 = contestRes2.body.data.id;
    const start2 = await request(app)
      .post(`/api/v1/student/contests/${cid2}/start`)
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ rulesAccepted: true });
    const aid2 = start2.body.data.id;

    for (let i = 0; i < 4; i++) {
      const logRes2 = await request(app)
        .post('/api/v1/proctor/events')
        .set('Authorization', `Bearer ${studentToken}`)
        .send({ contestId: cid2, attemptId: aid2, type: 'tab_switch', severity: 'medium' });
      expect(logRes2.body.data.autoSubmitted).toBe(false);
    }
  });

  it('persists baselineFaceSignature on start, returns it in attempt state, and records face_mismatch as high-severity violation', async () => {
    const contestRes = await request(app)
      .post('/api/v1/contests')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'Face Identity Match Contest',
        startTime: new Date(Date.now() - 60000).toISOString(),
        endTime: new Date(Date.now() + 3600000).toISOString(),
        durationMinutes: 60,
        status: 'live',
        activationMode: 'manual',
        enableMcq: true,
        proctorConfig: {
          enabled: true,
          enableWebcam: true,
          maxViolations: 5,
          violationAction: 'auto_submit',
          autoSubmitOnLimit: true,
        },
      });
    expect(contestRes.status).toBe(201);
    const contestId = contestRes.body.data.id;

    const baselineFaceSignature = {
      version: 1,
      geom: Array.from({ length: 18 }, (_, i) => Number((0.4 + i * 0.03).toFixed(3))),
      patch: Array.from({ length: 144 }, (_, i) => Number(((i % 9) - 4) * 0.25)),
      chroma: Array.from({ length: 72 }, () => 0.05),
      createdAt: new Date().toISOString(),
    };

    const startRes = await request(app)
      .post(`/api/v1/student/contests/${contestId}/start`)
      .set('Authorization', `Bearer ${studentToken}`)
      .send({
        rulesAccepted: true,
        privacyAccepted: true,
        baselineFaceDataUrl: TINY_PNG_DATA_URL,
        baselineFaceSignature,
      });
    expect(startRes.status).toBe(200);
    const attemptId = startRes.body.data.id;
    expect(startRes.body.data.baselineFaceSignature).toBeTruthy();
    expect(startRes.body.data.baselineFaceSignature.geom).toHaveLength(18);

    const stateRes = await request(app)
      .get(`/api/v1/student/contests/${contestId}/state`)
      .set('Authorization', `Bearer ${studentToken}`);
    expect(stateRes.status).toBe(200);
    expect(stateRes.body.data.baselineFaceSignature).toBeTruthy();
    expect(stateRes.body.data.attempt.baselineFaceSignature.patch).toHaveLength(144);

    // Log a face_mismatch violation detected during exam
    const mismatchRes = await request(app)
      .post('/api/v1/proctor/events')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({
        contestId,
        attemptId,
        type: 'face_mismatch',
        severity: 'high',
        evidenceUrl: 'https://cdn.example.com/mismatch.webp',
        details: { similarity: 0.34, reason: 'Different person detected on webcam.' },
      });
    expect(mismatchRes.status).toBe(201);
    expect(mismatchRes.body.data.severity).toBe('high');
    expect(mismatchRes.body.data.violationCount).toBe(1);

    const reportRes = await request(app)
      .get(`/api/v1/proctor/report/${contestId}/${attemptId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(reportRes.status).toBe(200);
    const faceParam = reportRes.body.data.proctoring.parameters.find((p) => p.key === 'face_gaze');
    expect(faceParam.count).toBeGreaterThanOrEqual(1);
    const mismatchEvent = reportRes.body.data.proctoring.timeline.find((ev) => ev.type === 'face_mismatch');
    expect(mismatchEvent).toBeTruthy();
    expect(mismatchEvent.severity).toBe('high');
  });
});
