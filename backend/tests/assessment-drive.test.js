import request from 'supertest';
import { jest } from '@jest/globals';
import { createApp } from '../src/app.js';
import { executionService } from '../src/modules/execution/executionService.js';
import { vibeCodingService } from '../src/modules/attempts/vibeCoding.service.js';
import { attemptRepository } from '../src/modules/attempts/attempts.repository.js';
import { setupTestDatabase } from './setup.js';
import { env } from '../src/config/env.js';
import { questionRepository } from '../src/modules/questions/questions.repository.js';
import { participantRepository } from '../src/modules/participants/participants.repository.js';
import { emailTemplatesService } from '../src/modules/email-templates/emailTemplates.service.js';
import { userRepository } from '../src/modules/users/users.repository.js';
import { hashPassword } from '../src/utils/password.js';

describe('Assessment Drive, Question Banks, Email Templates & 3-Field Login', () => {
  let app;
  let adminToken;

  beforeAll(async () => {
    app = createApp();
    await setupTestDatabase();

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({
        identifier: env.SUPER_ADMIN_EMAIL,
        password: env.SUPER_ADMIN_PASSWORD,
      });
    adminToken = loginRes.body.data.accessToken;
  });

  it('creates a Question Bank Pool, clones questions into an Assessment Drive, and verifies manual/scheduled status defaults', async () => {
    const q1 = await questionRepository.create({
      contestId: 'global_bank',
      type: 'coding',
      title: 'Two Sum Bank Q',
      statement: 'Return indices of two numbers summing to target.',
      marks: 50,
      codingConfig: { testCases: [{ input: '1 2', expectedOutput: '3', isSample: true, isHidden: false }] },
    });
    const q2 = await questionRepository.create({
      contestId: 'global_bank',
      type: 'mcq',
      title: 'HTTP Status Bank Q',
      statement: 'Which status code means Created?',
      marks: 10,
      mcqOptions: [
        { id: 'a', text: '200', isCorrect: false },
        { id: 'b', text: '201', isCorrect: true },
      ],
    });

    // 1. Create Question Bank Pool
    const qbRes = await request(app)
      .post('/api/v1/question-banks')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'QB-DRIVE-TEST',
        name: 'Campus Drive Pool',
        enableMcq: true,
        mcqQuestionsPerParticipant: 1,
        mcqQuestionIds: [String(q2.id || q2._id)],
        enableFillBlank: false,
        enableCoding: true,
        questionsPerParticipant: 1,
        codingQuestionIds: [String(q1.id || q1._id)],
      });

    expect(qbRes.status).toBe(201);
    expect(qbRes.body.data.code).toBe('QB-DRIVE-TEST');
    const bankId = qbRes.body.data.id || qbRes.body.data._id;

    // 2. Reject title > 25 chars and batchCode < 6 chars on assessment_drive
    const tooLongTitle = await request(app)
      .post('/api/v1/contests')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        mode: 'assessment_drive',
        title: 'This Assessment Title Is Way Too Long For Limit',
        batchCode: 'DRIVE26M',
        activationMode: 'manual',
        startTime: new Date().toISOString(),
        endTime: new Date(Date.now() + 3600000).toISOString(),
        durationMinutes: 60,
      });
    expect(tooLongTitle.status).toBe(400);

    const shortBatch = await request(app)
      .post('/api/v1/contests')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        mode: 'assessment_drive',
        title: 'Valid Drive Title',
        batchCode: 'ABC12',
        activationMode: 'manual',
        startTime: new Date().toISOString(),
        endTime: new Date(Date.now() + 3600000).toISOString(),
        durationMinutes: 60,
      });
    expect(shortBatch.status).toBe(400);

    // Yesterday startTime must be rejected on scheduled contests & assessment drives
    const yesterdayRes = await request(app)
      .post('/api/v1/contests')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        mode: 'assessment_drive',
        title: 'Yesterday Drive',
        batchCode: 'YESTER26',
        activationMode: 'scheduled',
        startTime: new Date(Date.now() - 24 * 3600 * 1000).toISOString(),
        endTime: new Date(Date.now() + 3600 * 1000).toISOString(),
        durationMinutes: 60,
      });
    expect(yesterdayRes.status).toBe(400);

    // Can create Fill-in-Blank question directly into global Question Bank via API
    const directFillRes = await request(app)
      .post('/api/v1/questions')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        contestId: 'global_bank',
        sectionId: '',
        type: 'fill_blank',
        title: 'Direct Bank Fill-in Q',
        statement: 'What is 6 * 7?',
        marks: 10,
        fillBlankConfig: { acceptedAnswers: ['42'] },
      });
    expect(directFillRes.status).toBe(201);
    expect(directFillRes.body.data.type).toBe('fill_blank');

    // 3. Manual Assessment Drive starts OFF by default
    const now = new Date();
    const later = new Date(Date.now() + 3600 * 1000);
    const manualRes = await request(app)
      .post('/api/v1/contests')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        mode: 'assessment_drive',
        title: 'Manual Hiring Drive 26',
        batchCode: 'DRIVE26M',
        questionBankId: String(bankId),
        activationMode: 'manual',
        startTime: now.toISOString(),
        endTime: later.toISOString(),
        durationMinutes: 90,
        instructions: 'Line 1 instructions\nLine 2 instructions',
      });

    expect(manualRes.status).toBe(201);
    expect(manualRes.body.data.mode).toBe('assessment_drive');
    expect(manualRes.body.data.isTurnedOff).toBe(true);
    expect(manualRes.body.data.questionBankCode).toBe('QB-DRIVE-TEST');
    expect(manualRes.body.data.rubricId).toBeTruthy();

    const driveId = manualRes.body.data.id || manualRes.body.data._id;
    const driveQuestions = await questionRepository.findByContest(driveId);
    expect(driveQuestions).toHaveLength(2);

    // Reject assessment_drive creation without a Question Bank
    const missingBankRes = await request(app)
      .post('/api/v1/contests')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        mode: 'assessment_drive',
        title: 'No Bank Drive',
        batchCode: 'NOBANK99',
        activationMode: 'manual',
        startTime: new Date().toISOString(),
        endTime: new Date(Date.now() + 3600000).toISOString(),
        durationMinutes: 60,
      });
    expect(missingBankRes.status).toBe(400);

    // 3. Scheduled Assessment Drive auto-activates inside window (isTurnedOff = false, computedStatus = live)
    const pastStart = new Date(Date.now() - 10 * 60 * 1000);
    const futureEnd = new Date(Date.now() + 60 * 60 * 1000);
    const schedRes = await request(app)
      .post('/api/v1/contests')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        mode: 'assessment_drive',
        title: 'Scheduled Drive 2026',
        batchCode: 'DRIVE26S',
        questionBankId: String(bankId),
        activationMode: 'scheduled',
        startTime: pastStart.toISOString(),
        endTime: futureEnd.toISOString(),
        durationMinutes: 60,
      });

    expect(schedRes.status).toBe(201);
    expect(schedRes.body.data.isTurnedOff).toBe(false);

    const getSched = await request(app)
      .get(`/api/v1/contests/${schedRes.body.data.id || schedRes.body.data._id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(getSched.body.data.computedStatus).toBe('live');

    // Filter mode=assessment_drive only returns assessment drives
    const listDrives = await request(app)
      .get('/api/v1/contests?mode=assessment_drive')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(listDrives.status).toBe(200);
    expect(listDrives.body.data.every((c) => c.mode === 'assessment_drive')).toBe(true);
  });

  it('creates an Email Template, excludes batchCode from email content, and enforces Email + Password + Batch Code student login', async () => {
    const tplRes = await request(app)
      .post('/api/v1/email-templates')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        templateId: 'CAMPUS_V1',
        subject: 'Invite: {{assessmentTitle}}',
        content: 'Hello {{candidateName}}, your password is {{password}} for {{email}}.',
      });
    expect(tplRes.status).toBe(201);

    const rendered = emailTemplatesService.renderTemplate(tplRes.body.data, {
      candidateName: 'Priya',
      assessmentTitle: 'Drive 1',
      email: 'priya@test.com',
      password: 'HP@Test99',
      portalUrl: 'https://contest.hackpro.in',
      durationMinutes: 90,
      batchCode: 'SECRETBATCH',
    });
    expect(rendered.subject).toContain('Drive 1');
    expect(rendered.htmlContent).toContain('HP@Test99');
    expect(rendered.htmlContent).not.toContain('SECRETBATCH');

    // Create drive + enrolled student with unique password
    const driveRes = await request(app)
      .post('/api/v1/contests')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        mode: 'assessment_drive',
        title: 'Batch Auth Drive',
        batchCode: 'BATCH99',
        questionBankCode: 'QB-DRIVE-TEST',
        activationMode: 'manual',
        startTime: new Date().toISOString(),
        endTime: new Date(Date.now() + 3600000).toISOString(),
        durationMinutes: 60,
      });
    const driveId = driveRes.body.data.id || driveRes.body.data._id;

    const studentHash = await hashPassword('UniquePass!99');
    const studentUser = await userRepository.create({
      name: 'Priya Candidate',
      email: 'priya.drive@test.com',
      rollNumber: 'DRV001',
      password: studentHash,
      role: 'student',
      roleId: 'student',
      isActive: true,
    });
    await participantRepository.create({
      id: studentUser.id,
      userId: studentUser.id,
      name: 'Priya Candidate',
      email: 'priya.drive@test.com',
      rollNumber: 'DRV001',
      contestIds: [String(driveId)],
    });

    await request(app)
      .post('/api/v1/assignments/assign')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ contestId: driveId, participantIds: [studentUser.id], teamIds: [] });

    // Missing batchCode must be rejected for Assessment Drive students
    const noBatchLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: 'priya.drive@test.com', password: 'UniquePass!99' });
    expect(noBatchLogin.status).toBe(401);

    // Wrong batchCode must be rejected
    const badBatchLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: 'priya.drive@test.com', password: 'UniquePass!99', batchCode: 'WRONGBATCH' });
    expect(badBatchLogin.status).toBe(401);

    // Using batchCode in password box without real password must be rejected
    const bypassAttempt = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: 'priya.drive@test.com', password: 'BATCH99', batchCode: 'BATCH99' });
    expect(bypassAttempt.status).toBe(401);

    // Valid Email + Unique Password + Batch Code succeeds
    const validLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: 'priya.drive@test.com', password: 'UniquePass!99', batchCode: 'BATCH99' });
    expect(validLogin.status).toBe(200);
    expect(validLogin.body.data.accessToken).toBeDefined();
  });

  it('syncs Question Bank questions & totalMarks when attached via Edit Contest and when the Question Bank is updated', async () => {
    const mcq1 = await questionRepository.create({
      contestId: 'global_bank',
      type: 'mcq',
      title: 'Sync MCQ 1',
      statement: 'Pick right answer',
      marks: 15,
      mcqOptions: [
        { text: 'Yes', isCorrect: true },
        { text: 'No', isCorrect: false },
      ],
    });
    const mcq2 = await questionRepository.create({
      contestId: 'global_bank',
      type: 'mcq',
      title: 'Sync MCQ 2',
      statement: 'Pick second right answer',
      marks: 25,
      mcqOptions: [
        { text: 'True', isCorrect: true },
        { text: 'False', isCorrect: false },
      ],
    });

    const bankRes = await request(app)
      .post('/api/v1/question-banks')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'SYNCBANK1',
        name: 'Sync Test Bank',
        enableMcq: true,
        mcqQuestionsPerParticipant: 2,
        mcqQuestionIds: [String(mcq1.id || mcq1._id)],
        enableCoding: false,
      });
    expect(bankRes.status).toBe(201);
    const bankId = bankRes.body.data.id || bankRes.body.data._id;

    // Create drive with initial bank first, then switch Question Bank during Edit
    const driveRes = await request(app)
      .post('/api/v1/contests')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        mode: 'assessment_drive',
        title: 'Edit Sync Drive',
        batchCode: 'EDITSNC1',
        questionBankCode: 'QB-DRIVE-TEST',
        activationMode: 'manual',
        status: 'live',
        isTurnedOff: false,
        startTime: new Date().toISOString(),
        endTime: new Date(Date.now() + 3600000).toISOString(),
        durationMinutes: 60,
      });
    expect(driveRes.status).toBe(201);
    const driveId = driveRes.body.data.id || driveRes.body.data._id;

    // Attach Question Bank during Edit
    const patchRes = await request(app)
      .patch(`/api/v1/contests/${driveId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        questionBankId: bankId,
        questionBankCode: 'SYNCBANK1',
      });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.data.enableMcq).toBe(true);
    expect(patchRes.body.data.enableCoding).toBe(false);

    // Candidate overview must show 15 marks (1 MCQ) immediately
    const stuHash = await hashPassword('SyncPass@1');
    const stuUser = await userRepository.create({
      name: 'Sync Student',
      email: 'sync.student@test.com',
      rollNumber: 'SYNC01',
      password: stuHash,
      role: 'student',
      roleId: 'student',
      isActive: true,
    });
    await participantRepository.create({
      id: stuUser.id,
      userId: stuUser.id,
      name: 'Sync Student',
      email: 'sync.student@test.com',
      rollNumber: 'SYNC01',
    });
    await request(app)
      .post('/api/v1/assignments/assign')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ contestId: driveId, participantIds: [stuUser.id], teamIds: [] });

    const stuLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: 'sync.student@test.com', password: 'SyncPass@1', batchCode: 'EDITSNC1' });
    expect(stuLogin.status).toBe(200);
    const stuToken = stuLogin.body.data.accessToken;

    const overview1 = await request(app)
      .get(`/api/v1/student/contests/${driveId}`)
      .set('Authorization', `Bearer ${stuToken}`);
    expect(overview1.status).toBe(200);
    expect(overview1.body.data.totalMarks).toBe(15);
    expect(overview1.body.data.questionCount).toBe(1);

    // Add second MCQ to the Question Bank pool -> linked drive updates automatically to 40 marks
    const bankPatchRes = await request(app)
      .patch(`/api/v1/question-banks/${bankId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        mcqQuestionIds: [String(mcq1.id || mcq1._id), String(mcq2.id || mcq2._id)],
      });
    expect(bankPatchRes.status).toBe(200);

    const overview2 = await request(app)
      .get(`/api/v1/student/contests/${driveId}`)
      .set('Authorization', `Bearer ${stuToken}`);
    expect(overview2.status).toBe(200);
    expect(overview2.body.data.totalMarks).toBe(40);
    expect(overview2.body.data.questionCount).toBe(2);

    // Pre-issue an SEB launch token before removing the candidate
    const sebLaunchRes = await request(app)
      .post(`/api/v1/seb/launch/${driveId}`)
      .set('Authorization', `Bearer ${stuToken}`)
      .send({ portalUrl: 'https://contest.hackpro.in' });
    expect(sebLaunchRes.status).toBe(200);
    const issuedSebToken = sebLaunchRes.body.data.launchToken;

    // Remove candidate from Assignments -> ALL links, dashboard, batch login & SEB handoff must stop working
    const removeRes = await request(app)
      .post('/api/v1/assignments/unassign')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ contestId: driveId, participantId: stuUser.id });
    expect(removeRes.status).toBe(200);

    const loginAfterRemove = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: 'sync.student@test.com', password: 'SyncPass@1', batchCode: 'EDITSNC1' });
    expect(loginAfterRemove.status).toBe(403);
    expect(loginAfterRemove.body.error.code).toBe('NOT_ENROLLED');

    const dashboardAfterRemove = await request(app)
      .get('/api/v1/student/contests')
      .set('Authorization', `Bearer ${stuToken}`);
    expect(dashboardAfterRemove.status).toBe(200);
    expect(dashboardAfterRemove.body.data.some((c) => String(c.id) === String(driveId))).toBe(false);

    const overviewAfterRemove = await request(app)
      .get(`/api/v1/student/contests/${driveId}`)
      .set('Authorization', `Bearer ${stuToken}`);
    expect(overviewAfterRemove.status).toBe(403);

    const startAfterRemove = await request(app)
      .post(`/api/v1/student/contests/${driveId}/start`)
      .set('Authorization', `Bearer ${stuToken}`)
      .send({ rulesAccepted: true, privacyAccepted: true });
    expect(startAfterRemove.status).toBe(403);

    const joinAfterRemove = await request(app)
      .post('/api/v1/student/contests/join-batch')
      .set('Authorization', `Bearer ${stuToken}`)
      .send({ batchCode: 'EDITSNC1' });
    expect(joinAfterRemove.status).toBe(403);

    const sebExchangeAfterRemove = await request(app)
      .post('/api/v1/seb/exchange')
      .send({ contestId: driveId, sebToken: issuedSebToken, sebDetected: true });
    expect(sebExchangeAfterRemove.status).toBe(401);
  });

  it('Enforces Chained Multi-Stage Assessment stage locking, qualification gate, per-stage timer, and completion', async () => {
    // 1. Create bank questions for Stage 1 (MCQ) and Stage 2 (Fill-in)
    const s1Mcq = await questionRepository.create({
      contestId: 'global_bank',
      sectionId: '',
      type: 'mcq',
      title: 'Chained Screening Q1',
      statement: 'Time complexity of binary search?',
      marks: 10,
      mcqOptions: [
        { id: 'opt-a', text: 'O(log N)', isCorrect: true },
        { id: 'opt-b', text: 'O(N^2)', isCorrect: false },
      ],
    });
    const s1McqId = s1Mcq.id || s1Mcq._id;

    const s2Fib = await questionRepository.create({
      contestId: 'global_bank',
      sectionId: '',
      type: 'fill_blank',
      title: 'Chained Stage 2 Fill-in',
      statement: 'What does HTTP 403 mean (one word)?',
      marks: 20,
      fillBlankConfig: {
        acceptedAnswers: ['Forbidden'],
        caseSensitive: false,
        trimWhitespace: true,
      },
    });
    const s2FibId = s2Fib.id || s2Fib._id;

    // 2. Create 2-stage Chained Question Bank (Stage 1: 15m, >= 1 correct; Stage 2: 30m, >= 15 pts)
    const chainedBankRes = await request(app)
      .post('/api/v1/question-banks')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'CHAINAPI01',
        name: 'Chained API Assessment Pool',
        assessmentMode: 'chained',
        stages: [
          {
            stageOrder: 1,
            title: 'Stage 1: Aptitude MCQ',
            stageType: 'standard',
            durationMinutes: 15,
            nextStageWaitSeconds: 0,
            passingCriteria: { metric: 'correct_count', minPassValue: 1 },
            enableMcq: true,
            mcqQuestionsPerParticipant: 1,
            mcqQuestionIds: [String(s1McqId)],
            enableFillBlank: false,
            enableCoding: false,
          },
          {
            stageOrder: 2,
            title: 'Stage 2: Core Fill-in',
            stageType: 'standard',
            durationMinutes: 30,
            passingCriteria: { metric: 'score_points', minPassValue: 15 },
            enableMcq: false,
            enableFillBlank: true,
            fillBlankQuestionsPerParticipant: 1,
            fillBlankQuestionIds: [String(s2FibId)],
            enableCoding: false,
          },
        ],
      });
    expect(chainedBankRes.status).toBe(201);
    const bankId = chainedBankRes.body.data.id || chainedBankRes.body.data._id;

    // 3. Create live Assessment Drive linked to Chained Question Bank
    const driveRes = await request(app)
      .post('/api/v1/contests')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        mode: 'assessment_drive',
        title: 'Chained E2E Drive',
        batchCode: 'CHAINDRV1',
        questionBankId: bankId,
        questionBankCode: 'CHAINAPI01',
        activationMode: 'scheduled',
        startTime: new Date(Date.now() - 60000).toISOString(),
        endTime: new Date(Date.now() + 7200000).toISOString(),
        durationMinutes: 45,
        proctoringConfig: { enabled: false, faceCheck: false, sebRequired: false },
      });
    expect(driveRes.status).toBe(201);
    const chainedContestId = driveRes.body.data.id || driveRes.body.data._id;
    expect(driveRes.body.data.assessmentMode).toBe('chained');
    expect(driveRes.body.data.durationMinutes).toBe(45);

    // 4. Create Candidate A (fails Stage 1) and Candidate B (passes Stage 1 & Stage 2)
    const pwHash = await hashPassword('ChainPass@1');
    const candA = await userRepository.create({
      name: 'Chain Fail Student',
      email: 'chain.fail@test.com',
      rollNumber: 'CHNFAIL1',
      password: pwHash,
      role: 'student',
      roleId: 'student',
      isActive: true,
    });
    const candB = await userRepository.create({
      name: 'Chain Pass Student',
      email: 'chain.pass@test.com',
      rollNumber: 'CHNPASS1',
      password: pwHash,
      role: 'student',
      roleId: 'student',
      isActive: true,
    });
    await participantRepository.create({
      id: candA.id,
      userId: candA.id,
      name: candA.name,
      email: candA.email,
      rollNumber: candA.rollNumber,
    });
    await participantRepository.create({
      id: candB.id,
      userId: candB.id,
      name: candB.name,
      email: candB.email,
      rollNumber: candB.rollNumber,
    });

    const assignRes = await request(app)
      .post('/api/v1/assignments/assign')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ contestId: chainedContestId, participantIds: [candA.id, candB.id], teamIds: [] });
    expect([200, 201]).toContain(assignRes.status);

    const loginA = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: candA.email, password: 'ChainPass@1', batchCode: 'CHAINDRV1' });
    const loginB = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: candB.email, password: 'ChainPass@1', batchCode: 'CHAINDRV1' });
    const tokenA = loginA.body.data.accessToken;
    const tokenB = loginB.body.data.accessToken;

    // 5. Inspect Candidate A overview & start attempt -> ONLY Stage 1 questions visible, timer ~15m
    const ovA = await request(app)
      .get(`/api/v1/student/contests/${chainedContestId}`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(ovA.status).toBe(200);
    expect(ovA.body.data.assessmentMode).toBe('chained');
    expect(ovA.body.data.stageSummaries).toHaveLength(2);

    const startA = await request(app)
      .post(`/api/v1/student/contests/${chainedContestId}/start`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ rulesAccepted: true, privacyAccepted: true });
    expect(startA.status).toBe(200);

    const stateA = await request(app)
      .get(`/api/v1/student/contests/${chainedContestId}/state`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(stateA.status).toBe(200);
    expect(stateA.body.data.currentStage).toBe(1);
    expect(stateA.body.data.remainingSeconds).toBeLessThanOrEqual(15 * 60 + 5);
    expect(stateA.body.data.remainingSeconds).toBeGreaterThan(14 * 60);

    const stage1QsA = stateA.body.data.sections.flatMap((s) => s.questions || []);
    expect(stage1QsA).toHaveLength(1);
    expect(stage1QsA[0].type).toBe('mcq');

    // Attempting to save an answer for a Stage 2 question before unlocking Stage 2 must be blocked
    const contestQuestions = await questionRepository.find({ contestId: chainedContestId });
    const clonedS2Question = contestQuestions.find((q) => Number(q.stageOrder) === 2);
    expect(clonedS2Question).toBeTruthy();

    const lockedSaveRes = await request(app)
      .post(`/api/v1/student/contests/${chainedContestId}/answers`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        questionId: clonedS2Question.id || clonedS2Question._id,
        type: 'fill_blank',
        textAnswer: 'Forbidden',
      });
    expect(lockedSaveRes.status).toBe(403);
    expect(lockedSaveRes.body.error.code).toBe('STAGE_LOCKED');

    // Candidate A picks wrong MCQ option and advances -> disqualified at Stage 1
    const wrongOptionA = stage1QsA[0].mcqOptions.find((o) => o.text === 'O(N^2)');
    await request(app)
      .post(`/api/v1/student/contests/${chainedContestId}/answers`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        questionId: stage1QsA[0].id,
        type: 'mcq',
        selectedOptions: [wrongOptionA.id],
      });

    const advFailA = await request(app)
      .post(`/api/v1/student/contests/${chainedContestId}/stages/advance`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ reason: 'stage_submit' });
    expect(advFailA.status).toBe(200);
    expect(advFailA.body.data.qualified).toBe(false);
    expect(advFailA.body.data.completedAllStages).toBe(true);
    expect(advFailA.body.data.attempt.disqualifiedAtStage).toBe(1);
    expect(advFailA.body.data.attempt.status).toBe('submitted');

    // 6. Candidate B passes Stage 1 -> unlocks Stage 2 cleanly with 30m timer -> finishes Stage 2
    await request(app)
      .post(`/api/v1/student/contests/${chainedContestId}/start`)
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ rulesAccepted: true, privacyAccepted: true });

    const stateB1 = await request(app)
      .get(`/api/v1/student/contests/${chainedContestId}/state`)
      .set('Authorization', `Bearer ${tokenB}`);
    const stage1QsB = stateB1.body.data.sections.flatMap((s) => s.questions || []);
    const rightOptionB = stage1QsB[0].mcqOptions.find((o) => o.text === 'O(log N)');

    await request(app)
      .post(`/api/v1/student/contests/${chainedContestId}/answers`)
      .set('Authorization', `Bearer ${tokenB}`)
      .send({
        questionId: stage1QsB[0].id,
        type: 'mcq',
        selectedOptions: [rightOptionB.id],
      });

    const advPassB1 = await request(app)
      .post(`/api/v1/student/contests/${chainedContestId}/stages/advance`)
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ reason: 'stage_submit' });
    expect(advPassB1.status).toBe(200);
    expect(advPassB1.body.data.qualified).toBe(true);
    expect(advPassB1.body.data.completedAllStages).toBe(false);
    expect(advPassB1.body.data.nextStage.stageOrder).toBe(2);
    expect(advPassB1.body.data.remainingSeconds).toBeLessThanOrEqual(30 * 60 + 5);
    expect(advPassB1.body.data.remainingSeconds).toBeGreaterThan(29 * 60);

    // Fetch updated attempt state -> Stage 2 Fill-in is now unlocked and Stage 1 questions are gone
    const stateB2 = await request(app)
      .get(`/api/v1/student/contests/${chainedContestId}/state`)
      .set('Authorization', `Bearer ${tokenB}`);
    expect(stateB2.status).toBe(200);
    expect(stateB2.body.data.currentStage).toBe(2);
    const stage2QsB = stateB2.body.data.sections.flatMap((s) => s.questions || []);
    expect(stage2QsB).toHaveLength(1);
    expect(stage2QsB[0].type).toBe('fill_blank');

    // Submit Stage 2 answer and complete final stage
    await request(app)
      .post(`/api/v1/student/contests/${chainedContestId}/answers`)
      .set('Authorization', `Bearer ${tokenB}`)
      .send({
        questionId: stage2QsB[0].id,
        type: 'fill_blank',
        textAnswer: 'forbidden',
      });

    const advPassB2 = await request(app)
      .post(`/api/v1/student/contests/${chainedContestId}/stages/advance`)
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ reason: 'stage_submit' });
    expect(advPassB2.status).toBe(200);
    expect(advPassB2.body.data.qualified).toBe(true);
    expect(advPassB2.body.data.completedAllStages).toBe(true);
    expect(advPassB2.body.data.attempt.status).toBe('submitted');
    expect(advPassB2.body.data.attempt.stageResults).toHaveLength(2);
    // Candidate API withholds numeric scores for assessment_drive while Admin report keeps full score
    expect(advPassB2.body.data.attempt.totalScore).toBeNull();
    expect(advPassB2.body.data.stageResult.score).toBeUndefined();

    const adminReportRes = await request(app)
      .get(`/api/v1/proctor/report/${chainedContestId}/${advPassB2.body.data.attempt.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminReportRes.status).toBe(200);
    expect(adminReportRes.body.data.overall.totalScore).toBe(30);
  });

  it('supports Stage 3 Vibe Coding & Debug flow with permanent prompt lock during Debug and full score on manual fix', async () => {
    const cleanPython = 'n = int(input())\nif n <= 10:\n    print(n + 1)\nelse:\n    print(n)';
    const buggyPython = 'n = int(input())\nif n < 10:\n    print(n + 2)\nelse:\n    print(n)';

    const s1Mcq = await questionRepository.create({
      contestId: 'global_bank',
      sectionId: '',
      type: 'mcq',
      title: 'Vibe Pre-Gate MCQ',
      statement: 'Pick 2 + 2',
      marks: 10,
      mcqOptions: [
        { id: 'opt-4', text: '4', isCorrect: true },
        { id: 'opt-5', text: '5', isCorrect: false },
      ],
    });

    const vibeQ = await questionRepository.create({
      contestId: 'global_bank',
      type: 'coding',
      title: 'Vibe Stage Sum Challenge',
      statement: 'Read n; if n <= 10 print n+1 else print n.',
      marks: 100,
      codingConfig: {
        testCases: [
          { input: '10', expectedOutput: '11', isSample: true, isHidden: false },
          { input: '15', expectedOutput: '15', isSample: false, isHidden: true },
        ],
      },
    });

    const bankRes = await request(app)
      .post('/api/v1/question-banks')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'VIBESTAGE01',
        name: 'Vibe Debug Drive Pool',
        assessmentMode: 'chained',
        stages: [
          {
            stageOrder: 1,
            title: 'Stage 1: Qualifier MCQ',
            stageType: 'standard',
            durationMinutes: 15,
            nextStageWaitSeconds: 0,
            passingCriteria: { metric: 'correct_count', minPassValue: 1 },
            enableMcq: true,
            mcqQuestionsPerParticipant: 1,
            mcqQuestionIds: [String(s1Mcq.id || s1Mcq._id)],
            enableFillBlank: false,
            enableCoding: false,
          },
          {
            stageOrder: 2,
            title: 'Stage 2: Vibe Coding & Debug',
            stageType: 'vibe_debug',
            durationMinutes: 45,
            passingCriteria: { metric: 'score_points', minPassValue: 80 },
            vibeConfig: {
              maxPromptsPerQuestion: 4,
              promptCooldownSeconds: 0,
              debugBugCount: 2,
              primaryProvider: 'auto',
            },
            enableMcq: false,
            enableFillBlank: false,
            enableCoding: true,
            questionsPerParticipant: 1,
            codingQuestionIds: [String(vibeQ.id || vibeQ._id)],
          },
        ],
      });
    expect(bankRes.status).toBe(201);
    const vibeBank = bankRes.body.data;
    expect(vibeBank.stages[1].stageType).toBe('vibe_debug');
    expect(vibeBank.stages[1].vibeConfig.maxPromptsPerQuestion).toBe(4);

    const driveRes = await request(app)
      .post('/api/v1/contests')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        mode: 'assessment_drive',
        title: 'Vibe Debug Drive Test',
        batchCode: 'VIBEDRV1',
        questionBankId: vibeBank.id,
        questionBankCode: vibeBank.code,
        activationMode: 'scheduled',
        startTime: new Date(Date.now() - 60000).toISOString(),
        endTime: new Date(Date.now() + 3600000).toISOString(),
        durationMinutes: 60,
        codeRunCooldownSeconds: 0,
      });
    expect(driveRes.status).toBe(201);
    const contestId = driveRes.body.data.id || driveRes.body.data._id;

    const pwHash = await hashPassword('VibePass@1');
    const studentUser = await userRepository.create({
      name: 'Vibe Student',
      email: 'vibe.student@test.com',
      rollNumber: 'VIBESTU1',
      password: pwHash,
      role: 'student',
      roleId: 'student',
      isActive: true,
    });
    await participantRepository.create({
      id: studentUser.id,
      userId: studentUser.id,
      name: studentUser.name,
      email: studentUser.email,
      rollNumber: studentUser.rollNumber,
    });

    await request(app)
      .post('/api/v1/assignments/assign')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ contestId, participantIds: [studentUser.id], teamIds: [] });

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: studentUser.email, password: 'VibePass@1', batchCode: 'VIBEDRV1' });
    const studentToken = loginRes.body.data.accessToken;

    await request(app)
      .post(`/api/v1/student/contests/${contestId}/start`)
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ rulesAccepted: true, privacyAccepted: true });

    // Pass Stage 1 MCQ to unlock Vibe Coding Stage 2
    const stateS1 = await request(app)
      .get(`/api/v1/student/contests/${contestId}/state`)
      .set('Authorization', `Bearer ${studentToken}`);
    expect(stateS1.status).toBe(200);
    const q1 = stateS1.body.data.sections.flatMap((s) => s.questions || [])[0];
    const rightOpt = q1.mcqOptions.find((o) => o.text === '4');
    await request(app)
      .post(`/api/v1/student/contests/${contestId}/answers`)
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ questionId: q1.id, type: 'mcq', selectedOptions: [rightOpt.id] });
    const advS1 = await request(app)
      .post(`/api/v1/student/contests/${contestId}/stages/advance`)
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ reason: 'stage_submit' });
    expect(advS1.status).toBe(200);
    expect(advS1.body.data.qualified).toBe(true);

    const stateRes = await request(app)
      .get(`/api/v1/student/contests/${contestId}/state`)
      .set('Authorization', `Bearer ${studentToken}`);
    expect(stateRes.status).toBe(200);
    expect(stateRes.body.data.contest.activeStage.stageType).toBe('vibe_debug');
    const q = stateRes.body.data.sections.flatMap((s) => s.questions || [])[0];
    expect(q).toBeTruthy();

    const genSpy = jest.spyOn(vibeCodingService, 'generateFreshCode').mockResolvedValue({
      code: cleanPython,
      provider: 'gemini',
      model: 'gemini-2.5-flash',
    });
    const bugSpy = jest.spyOn(vibeCodingService, 'injectLogicalBugs').mockResolvedValue({
      buggyCode: buggyPython,
      provider: 'deterministic-fallback',
      model: 'ast-mutator-v1',
      injectedBugCount: 2,
    });
    const execSpy = jest.spyOn(executionService, 'executeBatch').mockImplementation(async ({ code, testCases }) => {
      const isClean = code.includes('<= 10') && code.includes('n + 1');
      return testCases.map((tc) => ({
        stdout: isClean ? tc.expectedOutput : tc.input === '10' ? '10' : '15',
        stderr: '',
        verdict: 'PASSED',
        timeMs: 12,
      }));
    });

    try {
      // 1. Prompt fresh code generation
      const genRes = await request(app)
        .post(`/api/v1/student/contests/${contestId}/vibe/generate`)
        .set('Authorization', `Bearer ${studentToken}`)
        .send({ questionId: q.id, language: 'python', prompt: 'Add 1 when n <= 10 else print n' });
      expect(genRes.status).toBe(200);
      expect(genRes.body.data.code).toBe(cleanPython);
      expect(genRes.body.data.vibeState.phase).toBe('prompting');
      expect(genRes.body.data.vibeState.promptsUsed).toBe(1);
      expect(genSpy).toHaveBeenCalledTimes(1);

      // 2. Debug cannot start before running generated code & passing sample tests
      const earlyDebug = await request(app)
        .post(`/api/v1/student/contests/${contestId}/vibe/debug`)
        .set('Authorization', `Bearer ${studentToken}`)
        .send({ questionId: q.id, language: 'python', code: cleanPython });
      expect(earlyDebug.status).toBe(400);
      expect(earlyDebug.body.error.code).toBe('PRE_DEBUG_PASS_REQUIRED');

      // 3. Run generated code -> passes sample test cases -> unlocks Debug
      const preRunRes = await request(app)
        .post(`/api/v1/student/contests/${contestId}/run`)
        .set('Authorization', `Bearer ${studentToken}`)
        .send({ questionId: q.id, language: 'python', code: cleanPython });
      expect(preRunRes.status).toBe(200);
      expect(preRunRes.body.data.overallVerdict).toBe('PASSED');
      expect(preRunRes.body.data.vibeState.phase).toBe('ready_for_debug');
      expect(preRunRes.body.data.vibeState.preDebugPassed).toBe(true);

      // 4. Trigger Debug -> injects logical bugs & permanently locks prompt box
      const debugRes = await request(app)
        .post(`/api/v1/student/contests/${contestId}/vibe/debug`)
        .set('Authorization', `Bearer ${studentToken}`)
        .send({ questionId: q.id, language: 'python', code: cleanPython });
      expect(debugRes.status).toBe(200);
      expect(debugRes.body.data.buggyCode).toBe(buggyPython);
      expect(debugRes.body.data.vibeState.phase).toBe('debugging');
      expect(debugRes.body.data.vibeState.promptLocked).toBe(true);
      expect(bugSpy).toHaveBeenCalledTimes(1);

      // 5. Attempting to prompt again in Debug mode is rejected with 403 PROMPT_LOCKED
      const lockedPromptRes = await request(app)
        .post(`/api/v1/student/contests/${contestId}/vibe/generate`)
        .set('Authorization', `Bearer ${studentToken}`)
        .send({ questionId: q.id, language: 'python', prompt: 'Fix the bugs for me' });
      expect(lockedPromptRes.status).toBe(403);
      expect(lockedPromptRes.body.error.code).toBe('PROMPT_LOCKED');

      // Wait past codeRunRateLimiter 15s window before subsequent test runs
      await new Promise((r) => setTimeout(r, 15200));

      // 6. Running unfixed buggy code keeps question in debugging phase
      const failDebugRun = await request(app)
        .post(`/api/v1/student/contests/${contestId}/run`)
        .set('Authorization', `Bearer ${studentToken}`)
        .send({ questionId: q.id, language: 'python', code: buggyPython });
      expect(failDebugRun.status).toBe(200);
      expect(failDebugRun.body.data.overallVerdict).toBe('FAILED');
      expect(failDebugRun.body.data.vibeState.phase).toBe('debugging');

      await new Promise((r) => setTimeout(r, 15200));

      // 7. Candidate manually fixes logical errors & runs code -> passes all sample + hidden tests -> Completed!
      const fixedDebugRun = await request(app)
        .post(`/api/v1/student/contests/${contestId}/run`)
        .set('Authorization', `Bearer ${studentToken}`)
        .send({ questionId: q.id, language: 'python', code: cleanPython });
      expect(fixedDebugRun.status).toBe(200);
      expect(fixedDebugRun.body.data.overallVerdict).toBe('PASSED');
      expect(fixedDebugRun.body.data.vibeAllTestsPassed).toBe(true);
      expect(fixedDebugRun.body.data.vibeState.phase).toBe('completed');
      expect(fixedDebugRun.body.data.vibeState.debugPassed).toBe(true);

      // 8. Stage completes with full score (100 pts) on Admin Report
      const finishRes = await request(app)
        .post(`/api/v1/student/contests/${contestId}/stages/advance`)
        .set('Authorization', `Bearer ${studentToken}`)
        .send({ reason: 'stage_submit' });
      expect(finishRes.status).toBe(200);
      expect(finishRes.body.data.qualified).toBe(true);
      expect(finishRes.body.data.completedAllStages).toBe(true);

      const reportRes = await request(app)
        .get(`/api/v1/proctor/report/${contestId}/${finishRes.body.data.attempt.id}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(reportRes.status).toBe(200);
      expect(reportRes.body.data.overall.totalScore).toBe(110);
      expect(execSpy).toHaveBeenCalled();
    } finally {
      jest.restoreAllMocks();
    }
  }, 45000);

  it('enforces the 30-second stage-wait cooldown before allowing candidate to begin Next Round', async () => {
    const q1 = await questionRepository.create({
      contestId: 'global_bank',
      type: 'mcq',
      title: 'Wait Gate S1 MCQ',
      statement: '1 + 1 = ?',
      marks: 10,
      mcqOptions: [
        { id: 'w-2', text: '2', isCorrect: true },
        { id: 'w-3', text: '3', isCorrect: false },
      ],
    });
    const q2 = await questionRepository.create({
      contestId: 'global_bank',
      type: 'fill_blank',
      title: 'Wait Gate S2 Fill',
      statement: 'Capital of France?',
      marks: 20,
      fillBlankConfig: { acceptedAnswers: ['Paris'], caseSensitive: false, trimWhitespace: true },
    });

    const bankRes = await request(app)
      .post('/api/v1/question-banks')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'WAITGATE30',
        name: '30s Stage Wait Pool',
        assessmentMode: 'chained',
        stages: [
          {
            stageOrder: 1,
            title: 'Stage 1: Screening',
            stageType: 'standard',
            durationMinutes: 15,
            nextStageWaitSeconds: 30,
            passingCriteria: { metric: 'correct_count', minPassValue: 1 },
            enableMcq: true,
            mcqQuestionsPerParticipant: 1,
            mcqQuestionIds: [String(q1.id || q1._id)],
            enableFillBlank: false,
            enableCoding: false,
          },
          {
            stageOrder: 2,
            title: 'Stage 2: Final',
            stageType: 'standard',
            durationMinutes: 45,
            passingCriteria: { metric: 'score_points', minPassValue: 10 },
            enableMcq: false,
            enableFillBlank: true,
            fillBlankQuestionsPerParticipant: 1,
            fillBlankQuestionIds: [String(q2.id || q2._id)],
            enableCoding: false,
          },
        ],
      });
    expect(bankRes.status).toBe(201);

    const driveRes = await request(app)
      .post('/api/v1/contests')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        mode: 'assessment_drive',
        title: '30m Wait Drive',
        batchCode: 'WAITDRV30',
        questionBankId: bankRes.body.data.id,
        questionBankCode: 'WAITGATE30',
        activationMode: 'scheduled',
        startTime: new Date(Date.now() - 60000).toISOString(),
        endTime: new Date(Date.now() + 7200000).toISOString(),
        durationMinutes: 60,
      });
    expect(driveRes.status).toBe(201);
    const waitContestId = driveRes.body.data.id || driveRes.body.data._id;

    const pwHash = await hashPassword('WaitPass@1');
    const waitStu = await userRepository.create({
      name: 'Wait Gate Student',
      email: 'wait.student@test.com',
      rollNumber: 'WAITSTU1',
      password: pwHash,
      role: 'student',
      roleId: 'student',
      isActive: true,
    });
    await participantRepository.create({
      id: waitStu.id,
      userId: waitStu.id,
      name: waitStu.name,
      email: waitStu.email,
      rollNumber: waitStu.rollNumber,
    });
    await request(app)
      .post('/api/v1/assignments/assign')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ contestId: waitContestId, participantIds: [waitStu.id], teamIds: [] });

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: waitStu.email, password: 'WaitPass@1', batchCode: 'WAITDRV30' });
    const stuToken = loginRes.body.data.accessToken;

    await request(app)
      .post(`/api/v1/student/contests/${waitContestId}/start`)
      .set('Authorization', `Bearer ${stuToken}`)
      .send({ rulesAccepted: true, privacyAccepted: true });

    const st1 = await request(app)
      .get(`/api/v1/student/contests/${waitContestId}/state`)
      .set('Authorization', `Bearer ${stuToken}`);
    const s1q = st1.body.data.sections.flatMap((s) => s.questions || [])[0];
    const right = s1q.mcqOptions.find((o) => o.text === '2');

    await request(app)
      .post(`/api/v1/student/contests/${waitContestId}/answers`)
      .set('Authorization', `Bearer ${stuToken}`)
      .send({ questionId: s1q.id, type: 'mcq', selectedOptions: [right.id] });

    const adv = await request(app)
      .post(`/api/v1/student/contests/${waitContestId}/stages/advance`)
      .set('Authorization', `Bearer ${stuToken}`)
      .send({ reason: 'stage_submit' });
    expect(adv.status).toBe(200);
    expect(adv.body.data.qualified).toBe(true);
    expect(adv.body.data.stageAwaitingStart).toBe(true);
    expect(adv.body.data.waitRemainingSeconds).toBe(30);

    // State while waiting holds back Stage 2 questions and keeps stageAwaitingStart = true
    const waitState = await request(app)
      .get(`/api/v1/student/contests/${waitContestId}/state`)
      .set('Authorization', `Bearer ${stuToken}`);
    expect(waitState.status).toBe(200);
    expect(waitState.body.data.stageAwaitingStart).toBe(true);
    expect(waitState.body.data.waitRemainingSeconds).toBeGreaterThan(20);
    expect(waitState.body.data.questions).toEqual([]);

    // Attempting to begin before 30 seconds elapses must fail
    const earlyBegin = await request(app)
      .post(`/api/v1/student/contests/${waitContestId}/stages/begin`)
      .set('Authorization', `Bearer ${stuToken}`);
    expect(earlyBegin.status).toBe(400);
    expect(earlyBegin.body.error.code).toBe('STAGE_WAIT_ACTIVE');

    // Simulate 30s wait elapsing -> beginStage starts Stage 2 with full 45m timer
    const attDoc = await attemptRepository.findByContestAndUser(waitContestId, waitStu.id);
    await attemptRepository.update(attDoc.id, {
      stageWaitingUntil: new Date(Date.now() - 2000).toISOString(),
    });

    const beginRes = await request(app)
      .post(`/api/v1/student/contests/${waitContestId}/stages/begin`)
      .set('Authorization', `Bearer ${stuToken}`);
    expect(beginRes.status).toBe(200);
    expect(beginRes.body.data.stageAwaitingStart).toBe(false);
    expect(beginRes.body.data.remainingSeconds).toBeGreaterThan(44 * 60);

    const activeS2State = await request(app)
      .get(`/api/v1/student/contests/${waitContestId}/state`)
      .set('Authorization', `Bearer ${stuToken}`);
    expect(activeS2State.status).toBe(200);
    expect(activeS2State.body.data.stageAwaitingStart).toBe(false);
    expect(activeS2State.body.data.questions).toHaveLength(1);
  });
});
