import { z } from 'zod';

export const sectionSchema = z.object({
  contestId: z.string().min(1),
  title: z.string().min(2, 'Section title is required'),
  description: z.string().optional().default(''),
  order: z.number().int().min(0).default(0),
  sectionTimerMinutes: z.number().int().min(0).optional(), // 0 or undefined = no section timer
  canRevisit: z.boolean().default(true),
});

export const mcqOptionSchema = z.object({
  id: z.string(),
  text: z.string().min(1, 'Option text is required'),
  isCorrect: z.boolean().default(false),
});

export const testCaseSchema = z.object({
  id: z.string().optional(),
  input: z.string(),
  expectedOutput: z.string(),
  isSample: z.boolean().default(false),
  isHidden: z.boolean().default(false),
  weight: z.number().min(0).default(1),
  explanation: z.string().optional().default(''),
});

export const codingDisplayTogglesSchema = z.object({
  showStatement: z.boolean().default(true),
  showInputFormat: z.boolean().default(true),
  showOutputFormat: z.boolean().default(true),
  showExamples: z.boolean().default(true),
  showConstraints: z.boolean().default(true),
  showLimits: z.boolean().default(true),
  showSampleTestCases: z.boolean().default(true),
  showHiddenTestCasesCount: z.boolean().default(true),
});

export const codingConfigSchema = z.object({
  inputFormat: z.string().optional().default(''),
  outputFormat: z.string().optional().default(''),
  examples: z.string().optional().default(''),
  constraints: z.string().optional().default(''),
  timeLimitMs: z.number().int().min(100).max(10000).default(2000),
  memoryLimitMb: z.number().int().min(16).max(1024).default(256),
  runCooldownSeconds: z.number().int().min(0).max(300).optional(),
  displayToggles: codingDisplayTogglesSchema.default({}),
  allowedLanguages: z.array(z.string()).min(1, 'At least one language must be enabled').default(['python', 'javascript', 'cpp', 'java']),
  starterCode: z.record(z.string()).default({}), // key: languageId -> code
  testCases: z.array(testCaseSchema).default([]),
});

export const fillBlankConfigSchema = z.object({
  promptImageUrl: z.string().optional().default(''),
  acceptedAnswers: z.array(z.string()).default([]),
  caseSensitive: z.boolean().default(false),
  trimWhitespace: z.boolean().default(true),
  placeholder: z.string().optional().default('Type the exact expected output or answer...'),
});

export const vivaConfigSchema = z.object({
  enabled: z.boolean().default(false),
  prompt: z.string().optional().default(''),
  keywords: z.array(z.string()).default([]),
  maxDurationSeconds: z.number().int().min(15).max(300).default(90),
  codeWeightPercent: z.number().min(0).max(100).default(70),
  vivaWeightPercent: z.number().min(0).max(100).default(30),
  useSemanticAi: z.boolean().default(true),
});

export const createQuestionSchema = z.object({
  contestId: z.string().optional().default('global_bank'),
  sectionId: z.string().optional().default(''),
  sourceQuestionId: z.string().optional(),
  questionCode: z
    .string()
    .trim()
    .max(40, 'Question ID must be at most 40 characters')
    .transform((v) => v.toUpperCase())
    .optional(),
  type: z.enum(['mcq', 'fill_blank', 'coding', 'vibe_coding']),
  title: z.string().min(2, 'Question title is required'),
  statement: z.string().min(2, 'Problem statement is required'),
  marks: z.number().min(1, 'Marks must be positive').default(10),
  negativeMarks: z.number().min(0).default(0),
  order: z.number().int().min(0).default(0),
  includeInRandomPool: z.boolean().optional(),
  
  // Common optional prompt image (used by Fill in the Blanks & MCQ)
  promptImageUrl: z.string().optional().default(''),

  // MCQ specific
  isMultiSelect: z.boolean().optional().default(false),
  mcqOptions: z.array(mcqOptionSchema).optional().default([]),

  // Fill in the Blanks specific
  fillBlankConfig: fillBlankConfigSchema.optional(),
  
  // Coding specific
  codingConfig: codingConfigSchema.optional(),

  // Vibe Coding Spoken-Explanation (Viva) Rubric
  vivaConfig: vivaConfigSchema.optional(),
});

export const updateQuestionSchema = createQuestionSchema.partial();

export const bulkImportQuestionsSchema = z.object({
  contestId: z.string().min(1),
  sectionId: z.string().min(1),
  questions: z.array(createQuestionSchema.omit({ contestId: true, sectionId: true })),
});

export const assignQuestionsSchema = z.object({
  contestId: z.string().min(1, 'Target contest ID is required'),
  sectionId: z.string().optional(),
  questionIds: z.array(z.string().min(1)).min(1, 'Select at least one question to assign'),
});

export type SectionInput = z.infer<typeof sectionSchema>;
export type McqOption = z.infer<typeof mcqOptionSchema>;
export type TestCase = z.infer<typeof testCaseSchema>;
export type CodingDisplayToggles = z.infer<typeof codingDisplayTogglesSchema>;
export type CodingConfig = z.infer<typeof codingConfigSchema>;
export type VivaConfig = z.infer<typeof vivaConfigSchema>;
export type CreateQuestionInput = z.infer<typeof createQuestionSchema>;
export type UpdateQuestionInput = z.infer<typeof updateQuestionSchema>;
export type AssignQuestionsInput = z.infer<typeof assignQuestionsSchema>;
