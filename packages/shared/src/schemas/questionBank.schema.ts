import { z } from 'zod';

export const stagePassingCriteriaSchema = z.object({
  metric: z.enum(['score_points', 'correct_count', 'percentage']).default('score_points'),
  minPassValue: z.number().min(0, 'Pass threshold cannot be negative').default(0),
});

export const stageVibeConfigSchema = z.object({
  maxPromptsPerQuestion: z.number().int().min(1).max(30).default(8),
  promptCooldownSeconds: z.number().int().min(0).max(60).default(8),
  debugBugCount: z.number().int().min(1).max(5).default(2),
  primaryProvider: z.enum(['auto', 'openai', 'gemini', 'groq']).default('auto'),
});

export const questionBankStageSchema = z.object({
  stageOrder: z.number().int().min(1).max(10),
  stageId: z.string().optional(),
  stageCode: z.string().optional(),
  title: z.string().min(2, 'Stage title must be at least 2 characters').optional().default('Stage'),
  stageType: z.enum(['standard', 'vibe_debug']).default('standard'),
  durationMinutes: z.number().int().min(1, 'Stage timer must be at least 1 minute').default(30),
  nextStageWaitSeconds: z.number().int().min(0).max(3600).default(30),
  passingCriteria: stagePassingCriteriaSchema.default({ metric: 'score_points', minPassValue: 0 }),
  vibeConfig: stageVibeConfigSchema.optional(),
  enableMcq: z.boolean().default(false),
  mcqQuestionsPerParticipant: z.number().int().min(0).default(0),
  mcqQuestionIds: z.array(z.string()).default([]),
  enableFillBlank: z.boolean().default(false),
  fillBlankQuestionsPerParticipant: z.number().int().min(0).default(0),
  fillBlankQuestionIds: z.array(z.string()).default([]),
  enableCoding: z.boolean().default(false),
  questionsPerParticipant: z.number().int().min(0).default(0),
  codingQuestionIds: z.array(z.string()).default([]),
  enableVibeCoding: z.boolean().optional().default(false),
  vibeCodingQuestionsPerParticipant: z.number().int().min(0).optional().default(0),
  vibeCodingQuestionIds: z.array(z.string()).optional().default([]),
});

export const baseQuestionBankSchema = z.object({
  code: z
    .string()
    .min(2, 'Question bank code must be at least 2 characters')
    .max(40, 'Question bank code must be at most 40 characters')
    .transform((v) => v.trim().toUpperCase()),
  name: z.string().min(2, 'Question bank name is required'),
  description: z.string().optional().default(''),
  assessmentMode: z.enum(['standard', 'chained']).default('standard'),
  stages: z.array(questionBankStageSchema).default([]),
  enableMcq: z.boolean().default(false),
  mcqQuestionsPerParticipant: z.number().int().min(0).default(0),
  mcqQuestionIds: z.array(z.string()).default([]),
  enableFillBlank: z.boolean().default(false),
  fillBlankQuestionsPerParticipant: z.number().int().min(0).default(0),
  fillBlankQuestionIds: z.array(z.string()).default([]),
  enableCoding: z.boolean().default(true),
  questionsPerParticipant: z.number().int().min(0).default(2),
  codingQuestionIds: z.array(z.string()).default([]),
  questionAllocationMethod: z.enum(['round_robin', 'all', 'random']).default('round_robin'),
});

export const createQuestionBankSchema = baseQuestionBankSchema.superRefine((val, ctx) => {
  if (val.assessmentMode === 'chained') {
    if (!val.stages || val.stages.length < 2) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['stages'],
        message: 'A Chained Assessment Question Bank must define at least 2 stages.',
      });
      return;
    }
    val.stages.forEach((stage, idx) => {
      // Reusable stage reference (linked by stageId/stageCode) will be resolved on the server
      if (stage.stageId || stage.stageCode) return;
      const hasSection =
        (stage.enableMcq && stage.mcqQuestionIds.length > 0) ||
        (stage.enableFillBlank && stage.fillBlankQuestionIds.length > 0) ||
        (stage.enableCoding && stage.codingQuestionIds.length > 0) ||
        (stage.enableVibeCoding && (stage.vibeCodingQuestionIds?.length || 0) > 0);
      if (!hasSection) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['stages', idx],
          message: `Stage ${stage.stageOrder || idx + 1} (${stage.title}) must link a Question Stage or have at least 1 assigned question.`,
        });
      }
    });
  }
});

export const updateQuestionBankSchema = baseQuestionBankSchema.partial();

export type StagePassingCriteria = z.infer<typeof stagePassingCriteriaSchema>;
export type StageVibeConfig = z.infer<typeof stageVibeConfigSchema>;
export type QuestionBankStage = z.infer<typeof questionBankStageSchema>;
export type CreateQuestionBankInput = z.infer<typeof createQuestionBankSchema>;
export type UpdateQuestionBankInput = z.infer<typeof updateQuestionBankSchema>;
