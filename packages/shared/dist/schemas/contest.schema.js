import { z } from 'zod';
import { CONTEST_STATUS, LEADERBOARD_DISPLAY_MODE, PROCTOR_ACTION } from '../constants/statuses.js';
import { questionBankStageSchema } from './questionBank.schema.js';
export const proctorConfigSchema = z.object({
    enabled: z.boolean().default(false),
    detectTabSwitch: z.boolean().default(true),
    detectWindowBlur: z.boolean().default(true),
    blockCopyPaste: z.boolean().default(true),
    blockRightClick: z.boolean().default(true),
    enforceFullscreen: z.boolean().default(true),
    blockDevTools: z.boolean().default(true),
    blockPrintScreen: z.boolean().default(true),
    blockTextSelection: z.boolean().default(true),
    enableWebcam: z.boolean().optional(),
    enableAudioMonitor: z.boolean().optional(),
    detectMultipleLogin: z.boolean().optional(),
    recordVideoClips: z.boolean().optional(),
    maxViolations: z.number().int().min(1).default(5),
    violationAction: z.enum([PROCTOR_ACTION.WARN_ONLY, PROCTOR_ACTION.FLAG, PROCTOR_ACTION.AUTO_SUBMIT]).default(PROCTOR_ACTION.AUTO_SUBMIT),
    autoSubmitOnLimit: z.boolean().optional(),
    headerWarningOnly: z.boolean().optional(),
});
export const leaderboardConfigSchema = z.object({
    enabled: z.boolean().default(true),
    displayMode: z.enum([LEADERBOARD_DISPLAY_MODE.ANONYMOUS, LEADERBOARD_DISPLAY_MODE.WITH_NAMES]).default(LEADERBOARD_DISPLAY_MODE.WITH_NAMES),
    topN: z.number().int().min(1).max(500).default(50),
    freezeMinutesBeforeEnd: z.number().int().min(0).default(0),
});
export const sebConfigSchema = z.object({
    enabled: z.boolean().default(false),
    strictKeyValidation: z.boolean().default(true),
    allowQuitAfterSubmit: z.boolean().default(true),
    quitPassword: z.string().max(64).optional().default(''),
    allowedUrls: z.array(z.string()).optional().default([]),
    customConfigKey: z.string().max(128).optional().default(''),
});
const baseContestSchema = z.object({
    mode: z.enum(['contest', 'assessment_drive']).optional().default('contest'),
    assessmentMode: z.enum(['standard', 'chained']).optional().default('standard'),
    stages: z.array(questionBankStageSchema).optional().default([]),
    title: z.string().min(3, 'Title must be at least 3 characters'),
    description: z.string().optional().default(''),
    instructions: z.string().optional().default(''),
    batchCode: z.string().optional().default(''),
    companyId: z.string().nullable().optional(),
    companyName: z.string().nullable().optional(),
    questionBankId: z.string().optional(),
    questionBankCode: z.string().optional(),
    questionStageId: z.string().optional(),
    questionStageCode: z.string().optional(),
    startTime: z.string().datetime({ message: 'Invalid start time' }),
    endTime: z.string().datetime({ message: 'Invalid end time' }),
    durationMinutes: z.number().int().min(5, 'Duration must be at least 5 minutes'),
    gracePeriodMinutes: z.number().int().min(0).default(0),
    status: z.enum([
        CONTEST_STATUS.DRAFT,
        CONTEST_STATUS.SCHEDULED,
        CONTEST_STATUS.LIVE,
        CONTEST_STATUS.ENDED,
        CONTEST_STATUS.ARCHIVED,
    ]).default(CONTEST_STATUS.DRAFT),
    rubricId: z.string().optional(),
    activationMode: z.enum(['scheduled', 'manual']).default('scheduled'),
    showTotalPointsEarned: z.boolean().default(true),
    feedbackEnabled: z.boolean().default(false),
    isTurnedOff: z.boolean().optional(),
    shuffleQuestions: z.boolean().default(false),
    shuffleOptions: z.boolean().default(false),
    randomizeQuestions: z.boolean().default(false),
    enableMcq: z.boolean().optional(),
    expectedMcqCount: z.number().int().min(0).optional(),
    mcqQuestionsPerParticipant: z.number().int().min(0).optional(),
    enableFillBlank: z.boolean().optional(),
    expectedFillBlankCount: z.number().int().min(0).optional(),
    fillBlankQuestionsPerParticipant: z.number().int().min(0).optional(),
    enableCoding: z.boolean().optional(),
    expectedCodingCount: z.number().int().min(0).optional(),
    questionsPerParticipant: z.number().int().min(0).optional(),
    questionAllocationMethod: z.enum(['round_robin', 'all', 'random']).optional(),
    resultVisibility: z.enum(['immediate', 'after_contest', 'hidden']).default('immediate'),
    codeRunCooldownSeconds: z.number().int().min(0).default(30),
    maxCodeSubmissions: z.number().int().min(1).default(3),
    proctorConfig: proctorConfigSchema.default({}),
    leaderboardConfig: leaderboardConfigSchema.default({}),
    sebConfig: sebConfigSchema.default({}),
});
export const createContestSchema = baseContestSchema.superRefine((val, ctx) => {
    if (val.activationMode !== 'manual') {
        const startMs = new Date(val.startTime).getTime();
        const endMs = new Date(val.endTime).getTime();
        if (!Number.isNaN(startMs) && startMs < Date.now() - 15 * 60 * 1000) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ['startTime'],
                message: 'Start time cannot be in the past',
            });
        }
        if (!Number.isNaN(startMs) && !Number.isNaN(endMs) && endMs <= startMs) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ['endTime'],
                message: 'End time must be after start time',
            });
        }
    }
    if (val.mode === 'assessment_drive') {
        if (val.title && val.title.trim().length > 25) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ['title'],
                message: 'Assessment title must be at most 25 characters',
            });
        }
        if (!val.batchCode || val.batchCode.trim().length < 6) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ['batchCode'],
                message: 'Batch code must have at least 6 characters',
            });
        }
        if (!val.questionBankId?.trim() && !val.questionBankCode?.trim()) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ['questionBankId'],
                message: 'A Question Bank must be assigned before creating an assessment',
            });
        }
    }
});
export const updateContestSchema = baseContestSchema.partial().superRefine((val, ctx) => {
    if (val.mode === 'assessment_drive') {
        if (val.title !== undefined && val.title.trim().length > 25) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ['title'],
                message: 'Assessment title must be at most 25 characters',
            });
        }
        if (val.batchCode !== undefined && val.batchCode.trim().length > 0 && val.batchCode.trim().length < 6) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ['batchCode'],
                message: 'Batch code must have at least 6 characters',
            });
        }
    }
});
export const adjustTimingSchema = z.object({
    extensionMinutes: z.number().int().min(1, 'Extension must be at least 1 minute'),
    reason: z.string().min(3, 'Reason for extension is required'),
});
