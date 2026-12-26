import { setupTestDatabase } from './setup.js';
import { questionRepository } from '../src/modules/questions/questions.repository.js';
import { questionsService } from '../src/modules/questions/questions.service.js';
import { questionBanksService } from '../src/modules/question-banks/questionBanks.service.js';
import { emailTemplatesService } from '../src/modules/email-templates/emailTemplates.service.js';
import { contestsService } from '../src/modules/contests/contests.service.js';
import { invitationsService } from '../src/modules/invitations/invitations.service.js';
import { assignmentsService } from '../src/modules/assignments/assignments.service.js';
import { participantRepository } from '../src/modules/participants/participants.repository.js';
import { userRepository } from '../src/modules/users/users.repository.js';
import { summarizeProctoringEvents } from '../src/modules/proctoring/proctorAnalytics.js';
import { sanitizeQuestionForStudent } from '../src/modules/attempts/attemptHelpers.js';
import { comparePassword } from '../src/utils/password.js';
import { env } from '../src/config/env.js';

describe('Unit Tests: Question Banks, Email Templates, Scheduler, Auth Provisioning & Analytics', () => {
  beforeAll(async () => {
    await setupTestDatabase();
  });

  describe('questionBanksService', () => {
    it('creates, deduplicates, normalizes codes, rejects duplicates, updates, enriches getAll, and deletes pools', async () => {
      const mcq = await questionRepository.create({
        contestId: 'global_bank',
        type: 'mcq',
        title: 'Unit MCQ',
        statement: 'Pick 1',
        marks: 10,
      });
      const coding = await questionRepository.create({
        contestId: 'global_bank',
        type: 'coding',
        title: 'Unit Coding',
        statement: 'Print hello',
        marks: 50,
      });

      const created = await questionBanksService.create({
        code: ' qb-unit-01 ',
        name: 'Unit Pool',
        description: 'Testing pool',
        enableMcq: true,
        mcqQuestionsPerParticipant: 1,
        mcqQuestionIds: [String(mcq.id), String(mcq.id)],
        enableFillBlank: false,
        fillBlankQuestionIds: [String(mcq.id)], // disabled section should discard IDs
        enableCoding: true,
        questionsPerParticipant: 1,
        codingQuestionIds: [String(coding.id)],
      });

      expect(created.code).toBe('QB-UNIT-01');
      expect(created.mcqQuestionIds).toHaveLength(1);
      expect(created.fillBlankQuestionIds).toEqual([]);
      expect(created.fillBlankQuestionsPerParticipant).toBe(0);

      await expect(
        questionBanksService.create({
          code: 'qb-unit-01',
          name: 'Dup Pool',
          enableCoding: true,
          questionsPerParticipant: 1,
        })
      ).rejects.toThrow(/already exists/i);

      const byCode = await questionBanksService.getByCode('qb-unit-01');
      expect(byCode.name).toBe('Unit Pool');

      const all = await questionBanksService.getAll();
      const enriched = all.find((b) => b.code === 'QB-UNIT-01');
      expect(enriched.mcqCount).toBe(1);
      expect(enriched.codingCount).toBe(1);
      expect(enriched.totalQuestions).toBe(2);

      const updated = await questionBanksService.update(created.id, { name: 'Updated Pool' });
      expect(updated.name).toBe('Updated Pool');

      await questionBanksService.delete(created.id);
      await expect(questionBanksService.getById(created.id)).rejects.toThrow(/not found/i);
    });
  });

  describe('emailTemplatesService', () => {
    it('manages template CRUD, escapes XSS, substitutes placeholders, and excludes batchCode', async () => {
      const created = await emailTemplatesService.create({
        templateId: ' unit_tpl_01 ',
        subject: 'Assessment {{assessmentTitle}} for {{candidateName}}',
        content: 'Hi {{candidateName}},\nUse {{email}} on {{portalUrl}} ({{durationMinutes}} mins).',
      });
      expect(created.templateId).toBe('UNIT_TPL_01');

      await expect(
        emailTemplatesService.create({
          templateId: 'unit_tpl_01',
          subject: 'Dup',
          content: 'Dup body text',
        })
      ).rejects.toThrow(/already exists/i);

      const found = await emailTemplatesService.findByTemplateIdOrId('unit_tpl_01');
      expect(found.subject).toContain('{{assessmentTitle}}');

      const rendered = emailTemplatesService.renderTemplate(created, {
        candidateName: '<Alice>',
        assessmentTitle: 'Drive A',
        email: 'alice@unit.com',
        password: 'HP@Pass12',
        portalUrl: 'https://contest.hackpro.in',
        durationMinutes: 75,
        batchCode: 'TOPSECRET99',
      });

      expect(rendered.subject).toBe('Assessment Drive A for <Alice>');
      expect(rendered.htmlContent).toContain('&lt;Alice&gt;');
      expect(rendered.htmlContent).toContain('<br />');
      expect(rendered.htmlContent).toContain('HP@Pass12');
      expect(rendered.htmlContent).toContain('https://contest.hackpro.in/logo.png');
      expect(rendered.htmlContent).not.toContain('localhost:3000');
      expect(rendered.htmlContent).not.toContain('TOPSECRET99');

      // Fallback from localhost:3000 resolves to https://contest.hackpro.in/login
      const localhostFallback = emailTemplatesService.renderTemplate(created, {
        candidateName: 'Alice',
        assessmentTitle: 'Drive A',
        email: 'alice@unit.com',
        password: 'HP@Pass12',
        portalUrl: 'http://localhost:3000',
        durationMinutes: 75,
      });
      expect(localhostFallback.htmlContent).toContain('https://contest.hackpro.in/login');
      expect(localhostFallback.htmlContent).not.toContain('localhost:3000');

      // When template already contains {{password}}, avoid duplicating credential box
      const customWithPass = await emailTemplatesService.create({
        templateId: 'UNIT_TPL_02',
        subject: 'Creds',
        content: '<p>Password: {{password}}</p>',
      });
      const renderedCustom = emailTemplatesService.renderTemplate(customWithPass, {
        email: 'bob@unit.com',
        password: 'HP@Bob77',
      });
      expect(renderedCustom.htmlContent).toContain('<p>Password: HP@Bob77</p>');
      expect(renderedCustom.htmlContent).not.toContain('Candidate Portal Credentials');

      await emailTemplatesService.update(created.id, { subject: 'New Subject' });
      const all = await emailTemplatesService.getAll();
      expect(all.some((t) => t.templateId === 'UNIT_TPL_01' && t.subject === 'New Subject')).toBe(true);

      await emailTemplatesService.delete(created.id);
      await emailTemplatesService.delete(customWithPass.id);
    });
  });

  describe('contestsService status & scheduler', () => {
    it('rejects assessment_drive creation without a Question Bank and auto-resolves future/active/past scheduled drives', async () => {
      await expect(
        contestsService.createContest({
          mode: 'assessment_drive',
          title: 'Missing Bank Drive',
          batchCode: 'NOBANK1',
          activationMode: 'manual',
          startTime: new Date().toISOString(),
          endTime: new Date(Date.now() + 3600000).toISOString(),
          durationMinutes: 60,
        })
      ).rejects.toThrow(/Question Bank/i);

      const unitQ = await questionRepository.create({
        contestId: 'global_bank',
        type: 'mcq',
        title: 'Scheduler Bank Q',
        statement: 'Pick 1',
        marks: 10,
      });
      const unitBank = await questionBanksService.create({
        code: 'SCHED-BANK-01',
        name: 'Scheduler Unit Pool',
        enableMcq: true,
        mcqQuestionsPerParticipant: 1,
        mcqQuestionIds: [String(unitQ.id || unitQ._id)],
        enableFillBlank: false,
        enableCoding: false,
      });

      const future = await contestsService.createContest({
        mode: 'assessment_drive',
        title: 'Future Scheduled Drive',
        batchCode: 'SCHEDFUT',
        questionBankId: String(unitBank.id),
        activationMode: 'scheduled',
        startTime: new Date(Date.now() + 3600000).toISOString(),
        endTime: new Date(Date.now() + 7200000).toISOString(),
        durationMinutes: 60,
      });
      expect(future.isTurnedOff).toBe(false);
      expect(future.status).toBe('scheduled');

      // Pausing scheduled drive keeps activationMode = 'scheduled'
      const paused = await contestsService.toggleContestStatus(future.id, true);
      expect(paused.isTurnedOff).toBe(true);
      expect(paused.activationMode).toBe('scheduled');

      const resumed = await contestsService.toggleContestStatus(future.id, false);
      expect(resumed.isTurnedOff).toBe(false);
      expect(resumed.activationMode).toBe('scheduled');
      expect(resumed.status).toBe('scheduled');

      // Manual drive defaults to OFF, then flips LIVE / ENDED on toggle
      const manual = await contestsService.createContest({
        mode: 'assessment_drive',
        title: 'Manual Unit Drive',
        batchCode: 'MANUNIT',
        questionBankId: String(unitBank.id),
        activationMode: 'manual',
        startTime: new Date().toISOString(),
        endTime: new Date(Date.now() + 3600000).toISOString(),
        durationMinutes: 60,
      });
      expect(manual.isTurnedOff).toBe(true);
      const turnedOn = await contestsService.toggleContestStatus(manual.id, false);
      expect(turnedOn.isTurnedOff).toBe(false);
      expect(turnedOn.status).toBe('live');
    });
  });

  describe('invitationsService & assignmentsService', () => {
    it('provisions hashed unique portal passwords for students, ignores staff, and assigns cleanly even without Brevo', async () => {
      const p = await participantRepository.create({
        name: 'Unit Student',
        email: 'unit.student@test.com',
        rollNumber: 'UNIT101',
      });

      const plainPass = await invitationsService.provisionCandidatePortalPassword(p);
      expect(plainPass).toMatch(/^HP@[A-Za-z0-9]{8}$/);

      const createdUser = await userRepository.findByEmail('unit.student@test.com');
      expect(createdUser).toBeTruthy();
      expect(await comparePassword(plainPass, createdUser.password)).toBe(true);

      // Must never overwrite staff/super-admin password
      const staffRes = await invitationsService.provisionCandidatePortalPassword({
        email: env.SUPER_ADMIN_EMAIL,
        name: 'Super Admin',
      });
      expect(staffRes).toBeNull();

      // HTML output includes password and omits batchCode
      const html = invitationsService.generateInvitationHtml({
        candidateName: 'Unit Student',
        email: 'unit.student@test.com',
        portalPassword: plainPass,
        contestTitle: 'Unit Drive',
        portalUrl: 'https://contest.hackpro.in',
        durationMinutes: 60,
        batchCode: 'DONOTSEND',
      });
      expect(html).toContain(plainPass);
      expect(html).not.toContain('DONOTSEND');

      const drive = await contestsService.createContest({
        mode: 'assessment_drive',
        title: 'Assign + Invite Unit Drive',
        batchCode: 'UNITASSIGN',
        questionBankCode: 'SCHED-BANK-01',
        activationMode: 'manual',
        startTime: new Date().toISOString(),
        endTime: new Date(Date.now() + 3600000).toISOString(),
        durationMinutes: 60,
      });

      const assignRes = await assignmentsService.assign(drive.id, [p.id], [], {
        sendInvitation: true,
        templateId: 'NON_EXISTENT',
        user: { userId: 'admin', name: 'Admin' },
      });
      expect(assignRes.assignments).toHaveLength(1);
      expect(assignRes.invitationResult).toBeDefined();
    });
  });

  describe('proctorAnalytics.js violationCountsByType', () => {
    it('computes exact per-violation-type counts and excludes non-strike types from strikeCount', () => {
      const summary = summarizeProctoringEvents([
        { type: 'periodic_check', severity: 'clean' },
        { type: 'looking_away', severity: 'medium' },
        { type: 'looking_away', severity: 'medium' },
        { type: 'tab_switch', severity: 'medium' },
        { type: 'object_detected', severity: 'high' },
        { type: 'poor_lighting', severity: 'medium' },
        { type: 'face_glare', severity: 'medium' },
      ]);

      expect(summary.violationCountsByType.looking_away).toBe(2);
      expect(summary.violationCountsByType.tab_switch).toBe(1);
      expect(summary.violationCountsByType.object_detected).toBe(1);
      expect(summary.violationCountsByType.poor_lighting).toBe(1);
      expect(summary.violationCountsByType.face_glare).toBe(1);
      expect(summary.violationCountsByType.multiple_faces).toBe(0);
      expect(summary.violationEventCount).toBe(6);
      // poor_lighting and face_glare are NON_STRIKE_TYPES => 4 strike violations
      expect(summary.strikeCount).toBe(4);
    });
  });

  describe('questionsService.deleteQuestion', () => {
    it('deletes the question and removes its ID from any Question Bank pools', async () => {
      const fib = await questionRepository.create({
        contestId: 'global_bank',
        type: 'fill_blank',
        title: 'Disposable FIB Question',
        statement: 'What is printed?',
        marks: 10,
        fillBlankConfig: {
          promptImageUrl: '/api/v1/media/sample',
          acceptedAnswers: ['42'],
          caseSensitive: false,
        },
      });
      const fibId = String(fib.id || fib._id);
      const bank = await questionBanksService.create({
        code: 'CLEANUP_POOL_1',
        name: 'Cleanup Pool',
        enableFillBlank: true,
        fillBlankQuestionsPerParticipant: 1,
        fillBlankQuestionIds: [fibId],
        enableCoding: false,
        enableMcq: false,
      });

      await questionsService.deleteQuestion(fibId);

      const deleted = await questionRepository.findById(fibId);
      expect(deleted).toBeNull();

      const updatedBank = await questionBanksService.getById(bank.id);
      expect(updatedBank.fillBlankQuestionIds).toEqual([]);
    });

    it('preserves MCQ promptImageUrl across assignQuestionsToContest and sanitizeForStudent', async () => {
      const mcqWithImage = await questionsService.createQuestion({
        contestId: 'global_bank',
        sectionId: '',
        type: 'mcq',
        title: 'MCQ With Diagram',
        statement: 'Inspect the diagram and choose the output.',
        marks: 10,
        promptImageUrl: '/api/v1/media/mcq-diagram-1',
        mcqOptions: [
          { text: 'O(log N)', isCorrect: true },
          { text: 'O(N)', isCorrect: false },
        ],
      });
      const contest = await contestsService.createContest({
        mode: 'assessment_drive',
        title: 'MCQ Image Drive',
        batchCode: 'MCQIMG1',
        questionBankCode: 'SCHED-BANK-01',
        activationMode: 'manual',
        startTime: new Date().toISOString(),
        endTime: new Date(Date.now() + 3600000).toISOString(),
        durationMinutes: 60,
      });

      const assignRes = await questionsService.assignQuestionsToContest(contest.id, '', [
        mcqWithImage.id,
      ]);
      expect(assignRes.assignedCount).toBe(1);
      expect(assignRes.assignedQuestions[0].promptImageUrl).toBe('/api/v1/media/mcq-diagram-1');

      const studentView = questionsService.sanitizeForStudent(assignRes.assignedQuestions[0]);
      expect(studentView.promptImageUrl).toBe('/api/v1/media/mcq-diagram-1');
      expect(Boolean(studentView.isMultiSelect)).toBe(false);

      const attemptSanitizedSingle = sanitizeQuestionForStudent(assignRes.assignedQuestions[0]);
      expect(attemptSanitizedSingle.promptImageUrl).toBe('/api/v1/media/mcq-diagram-1');
      expect(attemptSanitizedSingle.isMultiSelect).toBe(false);

      const multiMcq = await questionsService.createQuestion({
        contestId: 'global_bank',
        sectionId: '',
        type: 'mcq',
        title: 'Multi-Select MCQ',
        statement: 'Select all true statements.',
        marks: 10,
        isMultiSelect: true,
        promptImageUrl: '/api/v1/media/mcq-multi-1',
        mcqOptions: [
          { text: 'True 1', isCorrect: true },
          { text: 'False 1', isCorrect: false },
          { text: 'True 2', isCorrect: true },
        ],
      });
      const attemptSanitizedMulti = sanitizeQuestionForStudent(multiMcq);
      expect(attemptSanitizedMulti.isMultiSelect).toBe(true);
      expect(attemptSanitizedMulti.promptImageUrl).toBe('/api/v1/media/mcq-multi-1');
    });
  });
});
