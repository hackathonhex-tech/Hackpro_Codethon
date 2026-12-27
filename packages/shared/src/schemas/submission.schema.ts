import { z } from 'zod';

export const saveAnswerSchema = z.object({
  questionId: z.string().min(1),
  selectedOptions: z.array(z.string()).optional(), // for MCQ
  textAnswer: z.string().optional(), // for Fill in the Blanks
  isMarkedForReview: z.boolean().optional().default(false),
  draftCode: z.string().optional(), // for coding
  language: z.string().optional(),
});

export const saveAnswersBatchSchema = z.object({
  answers: z.array(saveAnswerSchema).min(1).max(200),
});

export const runCodeSchema = z.object({
  questionId: z.string().min(1),
  code: z.string().min(1, 'Code cannot be empty'),
  language: z.string().min(1, 'Language is required'),
  customInput: z.string().optional(),
});

export const submitCodeSchema = z.object({
  questionId: z.string().min(1),
  code: z.string().min(1, 'Code cannot be empty'),
  language: z.string().min(1, 'Language is required'),
});

export const vibeGenerateSchema = z.object({
  questionId: z.string().min(1),
  prompt: z.string().trim().min(5, 'Describe your approach in at least 5 characters').max(1000, 'Prompt must be at most 1000 characters'),
  language: z.string().min(1, 'Language is required'),
});

export const vibeDebugSchema = z.object({
  questionId: z.string().min(1),
  code: z.string().min(1, 'Passing solution code is required before debugging'),
  language: z.string().min(1, 'Language is required'),
});

export const finishAttemptSchema = z.object({
  contestId: z.string().min(1),
  reason: z.string().optional().default('user_submit'),
});

export const revokeSubmissionSchema = z.object({
  attemptId: z.string().min(1, 'Attempt ID is required'),
  reason: z.string().min(1, 'Revocation reason is required').default('Administrative unlock'),
  extensionMinutes: z.number().int().min(0).default(0), // optional extra time given on reopen
  resetAnswers: z.boolean().optional().default(true),
});

export type SaveAnswerInput = z.infer<typeof saveAnswerSchema>;
export type SaveAnswersBatchInput = z.infer<typeof saveAnswersBatchSchema>;
export type RunCodeInput = z.infer<typeof runCodeSchema>;
export type SubmitCodeInput = z.infer<typeof submitCodeSchema>;
export type VibeGenerateInput = z.infer<typeof vibeGenerateSchema>;
export type VibeDebugInput = z.infer<typeof vibeDebugSchema>;
export type FinishAttemptInput = z.infer<typeof finishAttemptSchema>;
export type RevokeSubmissionInput = z.infer<typeof revokeSubmissionSchema>;
