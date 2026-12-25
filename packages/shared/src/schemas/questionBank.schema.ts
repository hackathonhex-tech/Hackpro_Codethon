import { z } from 'zod';

export const createQuestionBankSchema = z.object({
  code: z
    .string()
    .min(2, 'Question bank code must be at least 2 characters')
    .max(40, 'Question bank code must be at most 40 characters')
    .transform((v) => v.trim().toUpperCase()),
  name: z.string().min(2, 'Question bank name is required'),
  description: z.string().optional().default(''),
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

export const updateQuestionBankSchema = createQuestionBankSchema.partial();

export type CreateQuestionBankInput = z.infer<typeof createQuestionBankSchema>;
export type UpdateQuestionBankInput = z.infer<typeof updateQuestionBankSchema>;
