import {
  filterContestEnabledQuestions,
  sortQuestionsDeterministic,
  selectRoundRobinSubset,
  shouldAllocatePoolsForContest,
  sanitizeQuestionForStudent,
  isFillBlankAnswerCorrect,
  getSectionRank,
  formatDuration,
} from '../src/modules/attempts/attemptHelpers.js';
import {
  isCleanEvent,
  sampleRandomItems,
  getPerformanceBand,
  summarizeProctoringEvents,
  resolveCandidateIdentity,
  NON_STRIKE_TYPES,
  SEVERITY_BY_TYPE,
  EVENT_FRIENDLY_LABELS,
} from '../src/modules/proctoring/proctorAnalytics.js';

describe('Unit Tests: Attempt Domain Helpers & Proctoring Risk Analytics', () => {
  describe('attempts/attemptHelpers.js', () => {
    it('strips MCQ isCorrect and hidden coding test cases before sending to students', () => {
      const mcq = {
        id: 'q_mcq',
        sectionId: 's1',
        type: 'mcq',
        title: 'MCQ',
        statement: 'Pick B',
        marks: 10,
        mcqOptions: [
          { id: 'a', text: 'Wrong', isCorrect: false },
          { id: 'b', text: 'Right', isCorrect: true },
        ],
      };
      const sanitizedMcq = sanitizeQuestionForStudent(mcq);
      expect(sanitizedMcq.mcqOptions[1]).toEqual({ id: 'b', text: 'Right' });
      expect(sanitizedMcq.mcqOptions[1].isCorrect).toBeUndefined();

      const coding = {
        id: 'q_code',
        sectionId: 's2',
        type: 'coding',
        title: 'Sum',
        statement: 'Add numbers',
        marks: 50,
        codingConfig: {
          testCases: [
            { id: 't1', input: '1 2', expectedOutput: '3', isSample: true, isHidden: false },
            { id: 't2', input: '999 1', expectedOutput: '1000', isSample: false, isHidden: true },
          ],
        },
      };
      const sanitizedCoding = sanitizeQuestionForStudent(coding);
      expect(sanitizedCoding.codingConfig.sampleTestCases).toHaveLength(1);
      expect(sanitizedCoding.codingConfig.hiddenTestCasesCount).toBe(1);
      expect(JSON.stringify(sanitizedCoding)).not.toContain('999 1');
      expect(JSON.stringify(sanitizedCoding)).not.toContain('1000');
    });

    it('grades fill-in-the-blank answers accurately with trim and case-sensitivity options', () => {
      const qCaseInsensitive = {
        fillBlankConfig: { acceptedAnswers: ['Hello World', '42'], trimWhitespace: true, caseSensitive: false },
      };
      expect(isFillBlankAnswerCorrect(qCaseInsensitive, '  hello world  ')).toBe(true);
      expect(isFillBlankAnswerCorrect(qCaseInsensitive, '42')).toBe(true);
      expect(isFillBlankAnswerCorrect(qCaseInsensitive, 'wrong')).toBe(false);
      expect(isFillBlankAnswerCorrect(qCaseInsensitive, '   ')).toBe(false);

      const qCaseSensitive = {
        fillBlankConfig: { acceptedAnswers: ['True'], trimWhitespace: true, caseSensitive: true },
      };
      expect(isFillBlankAnswerCorrect(qCaseSensitive, 'True')).toBe(true);
      expect(isFillBlankAnswerCorrect(qCaseSensitive, 'true')).toBe(false);
    });

    it('allocates round-robin subsets deterministically without duplicates across 600 candidates', () => {
      const pool = Array.from({ length: 10 }, (_, idx) => ({ id: `q_${idx}` }));
      const hitCounts = new Map();
      for (let studentIdx = 0; studentIdx < 600; studentIdx++) {
        const picked = selectRoundRobinSubset(pool, 3, studentIdx);
        expect(picked).toHaveLength(3);
        expect(new Set(picked).size).toBe(3); // never duplicates within same candidate
        picked.forEach((qid) => hitCounts.set(qid, (hitCounts.get(qid) || 0) + 1));
      }
      // Every question in pool should be distributed fairly (180 expected each)
      for (const q of pool) {
        expect(hitCounts.get(q.id)).toBe(180);
      }
    });

    it('filters enabled sections, sorts deterministically, ranks sections, and formats duration', () => {
      const contest = { enableMcq: true, enableFillBlank: false, enableCoding: true, questionsPerParticipant: 2 };
      const qs = [
        { id: 'c1', type: 'coding', order: 2 },
        { id: 'f1', type: 'fill_blank', order: 1 },
        { id: 'm1', type: 'mcq', order: 1 },
      ];
      const enabled = filterContestEnabledQuestions(contest, qs);
      expect(enabled.map((q) => q.id)).toEqual(['c1', 'm1']);

      const sorted = sortQuestionsDeterministic(enabled);
      expect(sorted.map((q) => q.type)).toEqual(['mcq', 'coding']);

      expect(shouldAllocatePoolsForContest(contest, enabled)).toBe(true);
      expect(getSectionRank({ sectionType: 'mcq' })).toBe(0);
      expect(getSectionRank({ title: 'Fill in the blanks' })).toBe(1);
      expect(getSectionRank({ title: 'Coding Round' })).toBe(2);

      expect(formatDuration(45)).toBe('45s');
      expect(formatDuration(125)).toBe('2m 05s');
      expect(formatDuration(3665)).toBe('1h 01m 05s');
      expect(formatDuration(-1)).toBe('—');
    });
  });

  describe('proctoring/proctorAnalytics.js', () => {
    it('classifies clean events, samples up to 30 frames, and computes risk bands & alerts', () => {
      expect(isCleanEvent({ type: 'periodic_check', severity: 'clean' })).toBe(true);
      expect(isCleanEvent({ type: 'looking_away', severity: 'medium' })).toBe(false);

      const sampled = sampleRandomItems(Array.from({ length: 50 }, (_, i) => i), 30);
      expect(sampled).toHaveLength(30);
      expect(new Set(sampled).size).toBe(30);

      expect(getPerformanceBand(90)).toBe('Outstanding');
      expect(getPerformanceBand(75)).toBe('Good');
      expect(getPerformanceBand(60)).toBe('Average');
      expect(getPerformanceBand(45)).toBe('Marginal');
      expect(getPerformanceBand(20)).toBe('Low');

      const summary = summarizeProctoringEvents([
        { type: 'periodic_check', severity: 'clean' },
        { type: 'periodic_check', severity: 'clean' },
        { type: 'looking_away', severity: 'medium' },
        { type: 'audio_noise', severity: 'medium' },
        { type: 'object_detected', severity: 'high' },
        { type: 'multiple_faces', severity: 'high' },
        { type: 'multiple_login', severity: 'high' },
      ]);

      expect(summary.cleanSnapshotCount).toBe(2);
      expect(summary.violationEventCount).toBe(5);
      // 3 high * 1.0 + 2 medium * 0.35 = 3.70 => High Risk
      expect(summary.violationScale).toBe(3.7);
      expect(summary.violationRating).toBe('High');
      expect(summary.integrityPercentage).toBe(26);
      expect(summary.alerts.length).toBeGreaterThanOrEqual(5);
    });

    it('resolves candidate identity stripping EMP prefix safely', () => {
      const usersMap = new Map([['u1', { id: 'u1', name: 'Alice', email: 'alice@test.com', rollNumber: 'EMP12345' }]]);
      const participantsMap = new Map();
      const identity = resolveCandidateIdentity({ userId: 'u1' }, usersMap, participantsMap);
      expect(identity).toEqual({ name: 'Alice', email: 'alice@test.com', rollNumber: '12345' });
    });

    it('evaluates multi-line fill-in-the-blank answers cleanly across line endings and case rules', () => {
      const multiLineQ = {
        type: 'fill_blank',
        fillBlankConfig: {
          acceptedAnswers: ['dog\ncat'],
          caseSensitive: false,
          trimWhitespace: true,
        },
      };
      expect(isFillBlankAnswerCorrect(multiLineQ, 'dog\ncat')).toBe(true);
      expect(isFillBlankAnswerCorrect(multiLineQ, '  Dog \r\n cat  ')).toBe(true);
      expect(isFillBlankAnswerCorrect(multiLineQ, 'dog cat')).toBe(false);
    });

    it('classifies poor_lighting, face_glare, and face_covered with accurate report buckets and labels', () => {
      expect(NON_STRIKE_TYPES.has('poor_lighting')).toBe(true);
      expect(NON_STRIKE_TYPES.has('face_glare')).toBe(true);
      expect(SEVERITY_BY_TYPE.poor_lighting).toBe('medium');
      expect(SEVERITY_BY_TYPE.face_glare).toBe('medium');
      expect(SEVERITY_BY_TYPE.face_covered).toBe('medium');
      expect(EVENT_FRIENDLY_LABELS.poor_lighting).toBeTruthy();
      expect(EVENT_FRIENDLY_LABELS.face_glare).toBeTruthy();
      expect(EVENT_FRIENDLY_LABELS.face_covered).toBe('Face Hidden / Covered');

      const summary = summarizeProctoringEvents([
        { type: 'face_covered', severity: 'medium' },
      ]);
      const deviceParam = summary.parameters.find((p) => p.key === 'device');
      const faceParam = summary.parameters.find((p) => p.key === 'face_gaze');
      expect(deviceParam?.count).toBe(0);
      expect(faceParam?.count).toBe(1);
    });
  });
});
