import { setupTestDatabase } from './setup.js';
import {
  extractRawCodeBlock,
  resolveProviderOrder,
  injectDeterministicLogicalBugs,
  vibeCodingService,
} from '../src/modules/attempts/vibeCoding.service.js';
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
import {
  sanitizeQuestionForStudent,
  evaluateStageOutcome,
} from '../src/modules/attempts/attemptHelpers.js';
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

      const beforeUser = await userRepository.findByEmail('unit.student@test.com');
      const beforeHash = beforeUser?.password;

      const assignRes = await assignmentsService.assign(drive.id, [p.id], [], {
        sendInvitation: true,
        templateId: 'NON_EXISTENT',
        user: { userId: 'admin', name: 'Admin' },
      });
      expect(assignRes.assignments).toHaveLength(1);
      expect(assignRes.invitationResult).toBeDefined();

      // Failed email send must never overwrite the candidate's existing password hash
      const afterUser = await userRepository.findByEmail('unit.student@test.com');
      expect(afterUser?.password).toBe(beforeHash);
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

  describe('chained assessments: question bank, sync & evaluateStageOutcome', () => {
    it('evaluates Stage 1 correct_count threshold accurately', () => {
      const mcqs = Array.from({ length: 10 }, (_, idx) => ({
        id: `s1-q-${idx}`,
        type: 'mcq',
        marks: 2,
        mcqOptions: [
          { id: 'a', text: 'Right', isCorrect: true },
          { id: 'b', text: 'Wrong', isCorrect: false },
        ],
      }));
      const stage1 = {
        stageOrder: 1,
        title: 'Aptitude Screening',
        stageType: 'standard',
        durationMinutes: 20,
        enableMcq: true,
        enableFillBlank: false,
        enableCoding: false,
        passingCriteria: { metric: 'correct_count', minPassValue: 6 },
      };

      const failAnswers = mcqs.slice(0, 5).map((q) => ({ questionId: q.id, selectedOptions: ['a'] }));
      const failOutcome = evaluateStageOutcome({ stage: stage1, questions: mcqs, answers: failAnswers });
      expect(failOutcome.qualified).toBe(false);
      expect(failOutcome.status).toBe('eliminated');
      expect(failOutcome.correctCount).toBe(5);

      const passAnswers = mcqs.slice(0, 6).map((q) => ({ questionId: q.id, selectedOptions: ['a'] }));
      const passOutcome = evaluateStageOutcome({ stage: stage1, questions: mcqs, answers: passAnswers });
      expect(passOutcome.qualified).toBe(true);
      expect(passOutcome.status).toBe('passed');
      expect(passOutcome.correctCount).toBe(6);
      expect(passOutcome.score).toBe(12);
    });

    it('awards partial coding marks across sample + hidden test cases alongside MCQ & Fill-in', () => {
      const stage2 = {
        stageOrder: 2,
        title: 'Core & Coding Round',
        stageType: 'standard',
        durationMinutes: 45,
        enableMcq: true,
        enableFillBlank: true,
        enableCoding: true,
        passingCriteria: { metric: 'score_points', minPassValue: 30 },
      };
      const questions = [
        {
          id: 's2-mcq-1',
          type: 'mcq',
          marks: 5,
          mcqOptions: [
            { id: 'o1', text: 'True', isCorrect: true },
            { id: 'o2', text: 'False', isCorrect: false },
          ],
        },
        {
          id: 's2-fib-1',
          type: 'fill_blank',
          marks: 10,
          fillBlankConfig: { acceptedAnswers: ['42'], trimWhitespace: true, caseSensitive: false },
        },
        {
          id: 's2-code-1',
          type: 'coding',
          marks: 36,
        },
      ];
      const answers = [
        { questionId: 's2-mcq-1', selectedOptions: ['o1'] },
        { questionId: 's2-fib-1', textAnswer: ' 42 ' },
      ];
      // 3 sample + 15 hidden = 18 test cases; 10 passed => round((10/18)*36) = 20 pts
      const submissions = [
        {
          questionId: 's2-code-1',
          passedCases: 10,
          totalCases: 18,
          caseResults: [
            ...Array.from({ length: 3 }, () => ({ isSample: true, isHidden: false, passed: true })),
            ...Array.from({ length: 7 }, () => ({ isSample: false, isHidden: true, passed: true })),
            ...Array.from({ length: 8 }, () => ({ isSample: false, isHidden: true, passed: false })),
          ],
          createdAt: new Date().toISOString(),
        },
      ];

      const outcome = evaluateStageOutcome({ stage: stage2, questions, answers, submissions });
      expect(outcome.mcqScore).toBe(5);
      expect(outcome.fillBlankScore).toBe(10);
      expect(outcome.codingScore).toBe(20);
      expect(outcome.samplePassed).toBe(3);
      expect(outcome.sampleTotal).toBe(3);
      expect(outcome.hiddenPassed).toBe(7);
      expect(outcome.hiddenTotal).toBe(15);
      expect(outcome.score).toBe(35);
      expect(outcome.qualified).toBe(true);
    });

    it('creates a chained question bank and syncs stage sections + summed duration to an assessment drive', async () => {
      const s1Mcq = await questionsService.createQuestion({
        contestId: 'global_bank',
        sectionId: '',
        type: 'mcq',
        title: 'Chain S1 MCQ',
        statement: '2 + 2 = ?',
        marks: 5,
        mcqOptions: [
          { text: '4', isCorrect: true },
          { text: '5', isCorrect: false },
        ],
      });
      const s2Coding = await questionsService.createQuestion({
        contestId: 'global_bank',
        sectionId: '',
        type: 'coding',
        title: 'Chain S2 Code',
        statement: 'Solve it',
        marks: 50,
      });

      const bank = await questionBanksService.create({
        code: 'CHAIN-UNIT-01',
        name: 'Chained Unit Pool',
        assessmentMode: 'chained',
        stages: [
          {
            stageOrder: 1,
            title: 'Stage 1: Aptitude',
            stageType: 'standard',
            durationMinutes: 15,
            passingCriteria: { metric: 'correct_count', minPassValue: 1 },
            enableMcq: true,
            mcqQuestionsPerParticipant: 1,
            mcqQuestionIds: [String(s1Mcq.id)],
            enableFillBlank: false,
            enableCoding: false,
          },
          {
            stageOrder: 2,
            title: 'Stage 2: Coding',
            stageType: 'standard',
            durationMinutes: 60,
            passingCriteria: { metric: 'score_points', minPassValue: 25 },
            enableMcq: false,
            enableFillBlank: false,
            enableCoding: true,
            questionsPerParticipant: 1,
            codingQuestionIds: [String(s2Coding.id)],
          },
        ],
      });

      expect(bank.assessmentMode).toBe('chained');
      expect(bank.stages).toHaveLength(2);
      expect(bank.stages[0].durationMinutes).toBe(15);
      expect(bank.stages[1].durationMinutes).toBe(60);

      const contest = await contestsService.createContest({
        mode: 'assessment_drive',
        title: 'Chained Unit Drive',
        batchCode: 'CHNUNIT1',
        questionBankId: bank.id,
        questionBankCode: bank.code,
        activationMode: 'manual',
        startTime: new Date().toISOString(),
        endTime: new Date(Date.now() + 7200000).toISOString(),
        durationMinutes: 999,
      });

      expect(contest.assessmentMode).toBe('chained');
      expect(contest.durationMinutes).toBe(75);
      expect(contest.stages).toHaveLength(2);
    });
  });

  describe('vibeCodingService & vibe_debug stage scoring', () => {
    it('strips markdown fences, resolves failover order, and injects compilable deterministic logical bugs', () => {
      const fenced = 'Here is your solution:\n```python\ndef solve():\n    x = int(input())\n    if x <= 10:\n        return x + 1\n    return 0\n```\nHope this helps!';
      const extracted = extractRawCodeBlock(fenced);
      expect(extracted).toContain('def solve():');
      expect(extracted).not.toContain('```');
      expect(extracted).not.toContain('Here is your solution');
      expect(extracted).not.toContain('Hope this helps');
      expect(extractRawCodeBlock('Here is the Python code:\nprint(42)')).toBe('print(42)');

      const buggy = injectDeterministicLogicalBugs(extracted, 'python', 2);
      expect(buggy).not.toBe(extracted);
      expect(buggy).not.toContain('# Hint');
      expect(buggy.includes('if x < 10:') || buggy.includes('return x + 2')).toBe(true);

      const savedKeys = {
        openai: env.OPENAI_API_KEY,
        gemini: env.GEMINI_API_KEY,
        groq: env.GROQ_API_KEY,
        provider: env.VIBE_AI_PROVIDER,
      };
      try {
        env.OPENAI_API_KEY = 'test-openai';
        env.GEMINI_API_KEY = 'test-gemini';
        env.GROQ_API_KEY = 'test-groq';
        env.VIBE_AI_PROVIDER = 'auto';
        expect(resolveProviderOrder('auto')).toEqual(['openai', 'gemini', 'groq']);
        expect(resolveProviderOrder('gemini')).toEqual(['gemini', 'openai', 'groq']);
        expect(resolveProviderOrder('groq')).toEqual(['groq', 'openai', 'gemini']);
      } finally {
        env.OPENAI_API_KEY = savedKeys.openai;
        env.GEMINI_API_KEY = savedKeys.gemini;
        env.GROQ_API_KEY = savedKeys.groq;
        env.VIBE_AI_PROVIDER = savedKeys.provider;
      }
    });

    it('fails over across OpenAI -> Gemini 2.5 Flash -> Groq when earlier providers return 429', async () => {
      const savedKeys = {
        openai: env.OPENAI_API_KEY,
        gemini: env.GEMINI_API_KEY,
        groq: env.GROQ_API_KEY,
        fetchFn: globalThis.fetch,
      };
      const calledUrls = [];

      try {
        env.OPENAI_API_KEY = 'test-openai-key';
        env.GEMINI_API_KEY = 'test-gemini-key';
        env.GROQ_API_KEY = 'test-groq-key';

        globalThis.fetch = async (url) => {
          calledUrls.push(String(url));
          if (String(url).includes('api.openai.com')) {
            return {
              ok: false,
              status: 429,
              text: async () => 'Rate limit exceeded',
            };
          }
          if (String(url).includes('generativelanguage.googleapis.com')) {
            return {
              ok: true,
              status: 200,
              json: async () => ({
                candidates: [{ content: { parts: [{ text: '```python\nprint(int(input()) * 2)\n```' }] } }],
              }),
            };
          }
          throw new Error('Unexpected provider URL');
        };

        const generated = await vibeCodingService.generateFreshCode({
          question: { title: 'Double Input', statement: 'Print 2*n' },
          language: 'python',
          prompt: 'Read an integer and print double.',
          preferredProvider: 'auto',
        });

        expect(generated.provider).toBe('gemini');
        expect(generated.code).toBe('print(int(input()) * 2)');
        // Tried primary OpenAI + OpenAI 4o-mini fallback, then succeeded on Gemini
        expect(calledUrls.filter((u) => u.includes('api.openai.com')).length).toBe(2);
        expect(calledUrls.some((u) => u.includes('generativelanguage.googleapis.com'))).toBe(true);

        // Long clean code (>1150 chars) skips LLM Debug tokens and uses 0-token deterministic mutator
        const longCode = `n = int(input())\n${'x = n + 1\n'.repeat(125)}if n <= 10:\n    print(n)\n`;
        const callsBeforeDebug = calledUrls.length;
        const dbg = await vibeCodingService.injectLogicalBugs({
          question: { title: 'Long' },
          language: 'python',
          cleanCode: longCode,
          bugCount: 2,
          preferredProvider: 'auto',
        });
        expect(dbg.provider).toBe('deterministic-fallback');
        expect(calledUrls.length).toBe(callsBeforeDebug);
      } finally {
        env.OPENAI_API_KEY = savedKeys.openai;
        env.GEMINI_API_KEY = savedKeys.gemini;
        env.GROQ_API_KEY = savedKeys.groq;
        globalThis.fetch = savedKeys.fetchFn;
      }
    });

    it('caps pre-debug vibe_debug score at 50% and awards 100% after Debug completion', () => {
      const vibeStage = {
        stageOrder: 3,
        stageType: 'vibe_debug',
        enableMcq: false,
        enableFillBlank: false,
        enableCoding: true,
        passingCriteria: { metric: 'score_points', minPassValue: 30 },
      };
      const questions = [{ id: 'vq-1', type: 'coding', marks: 50 }];
      const submissions = [
        {
          questionId: 'vq-1',
          passedCases: 4,
          totalCases: 4,
          caseResults: [{ isSample: true, passed: true }],
          createdAt: new Date().toISOString(),
        },
      ];

      const preDebugOutcome = evaluateStageOutcome({
        stage: vibeStage,
        questions,
        answers: [],
        submissions,
        vibeStates: { 'vq-1': { preDebugPassed: true, debugTriggered: false } },
      });
      expect(preDebugOutcome.codingScore).toBe(25);
      expect(preDebugOutcome.codingCorrect).toBe(0);
      expect(preDebugOutcome.qualified).toBe(false);

      const postDebugOutcome = evaluateStageOutcome({
        stage: vibeStage,
        questions,
        answers: [],
        submissions,
        vibeStates: { 'vq-1': { preDebugPassed: true, debugTriggered: true, debugPassed: true } },
      });
      expect(postDebugOutcome.codingScore).toBe(50);
      expect(postDebugOutcome.codingCorrect).toBe(1);
      expect(postDebugOutcome.qualified).toBe(true);
    });
  });
});
