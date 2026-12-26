import request from 'supertest';
import { createApp } from '../src/app.js';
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
});
