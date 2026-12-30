import { z } from 'zod';
import { stageVibeConfigSchema } from './questionBank.schema.js';

export const baseQuestionStageSchema = z.object({
  stageCode: z
    .string()
    .min(2, 'Stage code must be at least 2 characters')
    .max(40, 'Stage code must be at most 40 characters')
    .transform((v) => v.trim().toUpperCase()),
  name: z.string().min(2, 'Stage name must be at least 2 characters'),
  description: z.string().optional().default(''),
  durationMinutes: z.number().int().min(1, 'Stage timer must be at least 1 minute').default(30),
  nextStageWaitSeconds: z.number().int().min(0).max(3600).default(30),
  enableMcq: z.boolean().default(false),
  mcqQuestionsPerParticipant: z.number().int().min(0).default(0),
  mcqQuestionIds: z.array(z.string()).default([]),
  enableFillBlank: z.boolean().default(false),
  fillBlankQuestionsPerParticipant: z.number().int().min(0).default(0),
  fillBlankQuestionIds: z.array(z.string()).default([]),
  enableCoding: z.boolean().default(false),
  questionsPerParticipant: z.number().int().min(0).default(0),
  codingQuestionIds: z.array(z.string()).default([]),
  enableVibeCoding: z.boolean().default(false),
  vibeCodingQuestionsPerParticipant: z.number().int().min(0).default(0),
  vibeCodingQuestionIds: z.array(z.string()).default([]),
  vibeConfig: stageVibeConfigSchema.optional(),
});

export const createQuestionStageSchema = baseQuestionStageSchema.superRefine((val, ctx) => {
  const hasAny =
    (val.enableMcq && val.mcqQuestionIds.length > 0) ||
    (val.enableFillBlank && val.fillBlankQuestionIds.length > 0) ||
    (val.enableCoding && val.codingQuestionIds.length > 0) ||
    (val.enableVibeCoding && val.vibeCodingQuestionIds.length > 0);
  if (!hasAny) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['stageCode'],
      message: 'Select at least one question type and assign at least one question to this stage.',
    });
  }
});

export const updateQuestionStageSchema = baseQuestionStageSchema.partial();

export type CreateQuestionStageInput = z.infer<typeof createQuestionStageSchema>;
export type UpdateQuestionStageInput = z.infer<typeof updateQuestionStageSchema>;
