import {
  matchKeywordsFlexible,
  extractCodeSignature,
  extractQuestionSummary,
  buildCompactVivaPrompt,
  evaluateVivaAnswer,
} from '../src/modules/attempts/vibeViva.service.js';
import {
  vivaConfigSchema,
  createQuestionSchema,
  createQuestionStageSchema,
} from '@codeathon/shared';

describe('Vibe Coding Viva Evaluation Pipeline', () => {
  describe('matchKeywordsFlexible (deterministic 0-token matcher)', () => {
    test('matches single keyword naturally anywhere in speech', () => {
      const res = matchKeywordsFlexible(
        'First I sorted the array and then used Binary Search to find the target quickly.',
        ['binary search', 'edge case']
      );
      expect(res.matchedKeywords).toEqual(['binary search']);
      expect(res.missingKeywords).toEqual(['edge case']);
      expect(res.keywordRatio).toBe(0.5);
    });

    test('supports pipe-separated aliases / synonyms', () => {
      const res = matchKeywordsFlexible(
        'I stored previously seen values in a dictionary for O(n) lookup.',
        ['hash map | hashmap | dictionary', 'O(n) | linear time']
      );
      expect(res.matchedKeywords).toHaveLength(2);
      expect(res.missingKeywords).toHaveLength(0);
      expect(res.keywordRatio).toBe(1);
    });

    test('handles flexible multi-word order in speech', () => {
      const res = matchKeywordsFlexible(
        'We handled empty cases when the edge input is null.',
        ['edge case']
      );
      expect(res.keywordRatio).toBe(1);
      const res2 = matchKeywordsFlexible(
        'I sorted the numbers using bubble sort.',
        ['edge case']
      );
      expect(res2.keywordRatio).toBe(0);
    });

    test('returns 100% when no keywords are configured', () => {
      const res = matchKeywordsFlexible('Any explanation', []);
      expect(res.keywordRatio).toBe(1);
    });
  });

  describe('evaluateVivaAnswer (dynamic percentage scoring & safe fallback)', () => {
    test('extracts zero-token code signature and enforces <400 input token budget', () => {
      const sig = extractCodeSignature(
        'def solve(nums):\n  seen = set()\n  for x in nums:\n    if x in seen:\n      return x\n  print(nums)\n'
      );
      expect(sig).toContain('loops:for');
      expect(sig).toContain('cond:if/branch');
      expect(sig).toContain('ds:set');
      expect(sig).toContain('fn:solve');

      const summary = extractQuestionSummary(
        { title: 'Add Two Numbers', statement: 'Read two space separated integers and print their sum. '.repeat(20) },
        {}
      );
      expect(summary.length).toBeLessThanOrEqual(120);

      const { estimatedInputTokens } = buildCompactVivaPrompt({
        questionSummary: 'X'.repeat(500),
        codeSignature: 'Y'.repeat(500),
        missingKeywords: ['binary search', 'time complexity', 'edge case', 'hash map'.repeat(30)],
        transcript: 'I explained every single detail of my algorithm clearly. '.repeat(40),
      });
      expect(estimatedInputTokens).toBeLessThan(400);
    });

    test('calculates dynamic 30% viva marks from 50 total marks accurately', async () => {
      const res = await evaluateVivaAnswer({
        transcript: 'I used binary search and handled the edge case.',
        questionMarks: 50,
        vivaConfig: {
          keywords: ['binary search', 'edge case'],
          vivaWeightPercent: 30,
          useSemanticAi: false,
        },
      });
      expect(res.maxVivaMarks).toBe(15);
      expect(res.vivaMarksEarned).toBe(15);
      expect(res.evaluationMode).toBe('keyword_only');
      expect(res.matchedKeywords).toHaveLength(2);
    });

    test('scales dynamically for custom percentage split and partial match', async () => {
      const res = await evaluateVivaAnswer({
        transcript: 'I used a hashmap to solve it.',
        questionMarks: 100,
        vivaConfig: {
          keywords: ['hash map | hashmap', 'time complexity'],
          vivaWeightPercent: 40,
          useSemanticAi: false,
        },
      });
      expect(res.maxVivaMarks).toBe(40);
      expect(res.vivaMarksEarned).toBe(20);
      expect(res.missingKeywords).toEqual(['time complexity']);
    });

    test('awards 0 marks for empty transcript with keywords configured', async () => {
      const res = await evaluateVivaAnswer({
        transcript: '',
        questionMarks: 50,
        vivaConfig: {
          keywords: ['binary search'],
          vivaWeightPercent: 30,
          useSemanticAi: true,
        },
      });
      expect(res.vivaMarksEarned).toBe(0);
      expect(res.evaluationMode).toBe('keyword_only');
    });
  });

  describe('Shared Zod Schemas', () => {
    test('vivaConfigSchema applies default 70/30 split and 90s cap', () => {
      const parsed = vivaConfigSchema.parse({});
      expect(parsed.codeWeightPercent).toBe(70);
      expect(parsed.vivaWeightPercent).toBe(30);
      expect(parsed.maxDurationSeconds).toBe(90);
      expect(parsed.useSemanticAi).toBe(true);
    });

    test('createQuestionSchema accepts vibe_coding with uppercase questionCode and vivaConfig', () => {
      const parsed = createQuestionSchema.parse({
        questionCode: 'vibe-001',
        type: 'vibe_coding',
        title: 'Debug Binary Search',
        statement: 'Fix the off-by-one bug in binary search.',
        marks: 50,
        vivaConfig: {
          enabled: true,
          keywords: ['binary search', 'mid'],
          codeWeightPercent: 70,
          vivaWeightPercent: 30,
        },
      });
      expect(parsed.questionCode).toBe('VIBE-001');
      expect(parsed.type).toBe('vibe_coding');
      expect(parsed.vivaConfig?.enabled).toBe(true);
    });

    test('createQuestionStageSchema rejects empty stage with no assigned questions', () => {
      const result = createQuestionStageSchema.safeParse({
        stageCode: 'STG-EMPTY',
        name: 'Empty Stage',
        enableVibeCoding: true,
        vibeCodingQuestionIds: [],
      });
      expect(result.success).toBe(false);
    });
  });
});
