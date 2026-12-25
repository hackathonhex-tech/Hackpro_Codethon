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
});
