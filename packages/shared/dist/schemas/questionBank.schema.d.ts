import { z } from 'zod';
export declare const stagePassingCriteriaSchema: z.ZodObject<{
    metric: z.ZodDefault<z.ZodEnum<["score_points", "correct_count", "percentage"]>>;
    minPassValue: z.ZodDefault<z.ZodNumber>;
}, "strip", z.ZodTypeAny, {
    metric: "score_points" | "correct_count" | "percentage";
    minPassValue: number;
}, {
    metric?: "score_points" | "correct_count" | "percentage" | undefined;
    minPassValue?: number | undefined;
}>;
export declare const stageVibeConfigSchema: z.ZodObject<{
    maxPromptsPerQuestion: z.ZodDefault<z.ZodNumber>;
    promptCooldownSeconds: z.ZodDefault<z.ZodNumber>;
    debugBugCount: z.ZodDefault<z.ZodNumber>;
    primaryProvider: z.ZodDefault<z.ZodEnum<["auto", "openai", "gemini", "groq"]>>;
}, "strip", z.ZodTypeAny, {
    maxPromptsPerQuestion: number;
    promptCooldownSeconds: number;
    debugBugCount: number;
    primaryProvider: "auto" | "openai" | "gemini" | "groq";
}, {
    maxPromptsPerQuestion?: number | undefined;
    promptCooldownSeconds?: number | undefined;
    debugBugCount?: number | undefined;
    primaryProvider?: "auto" | "openai" | "gemini" | "groq" | undefined;
}>;
export declare const questionBankStageSchema: z.ZodObject<{
    stageOrder: z.ZodNumber;
    stageId: z.ZodOptional<z.ZodString>;
    stageCode: z.ZodOptional<z.ZodString>;
    title: z.ZodDefault<z.ZodOptional<z.ZodString>>;
    stageType: z.ZodDefault<z.ZodEnum<["standard", "vibe_debug"]>>;
    durationMinutes: z.ZodDefault<z.ZodNumber>;
    nextStageWaitSeconds: z.ZodDefault<z.ZodNumber>;
    passingCriteria: z.ZodDefault<z.ZodObject<{
        metric: z.ZodDefault<z.ZodEnum<["score_points", "correct_count", "percentage"]>>;
        minPassValue: z.ZodDefault<z.ZodNumber>;
    }, "strip", z.ZodTypeAny, {
        metric: "score_points" | "correct_count" | "percentage";
        minPassValue: number;
    }, {
        metric?: "score_points" | "correct_count" | "percentage" | undefined;
        minPassValue?: number | undefined;
    }>>;
    vibeConfig: z.ZodOptional<z.ZodObject<{
        maxPromptsPerQuestion: z.ZodDefault<z.ZodNumber>;
        promptCooldownSeconds: z.ZodDefault<z.ZodNumber>;
        debugBugCount: z.ZodDefault<z.ZodNumber>;
        primaryProvider: z.ZodDefault<z.ZodEnum<["auto", "openai", "gemini", "groq"]>>;
    }, "strip", z.ZodTypeAny, {
        maxPromptsPerQuestion: number;
        promptCooldownSeconds: number;
        debugBugCount: number;
        primaryProvider: "auto" | "openai" | "gemini" | "groq";
    }, {
        maxPromptsPerQuestion?: number | undefined;
        promptCooldownSeconds?: number | undefined;
        debugBugCount?: number | undefined;
        primaryProvider?: "auto" | "openai" | "gemini" | "groq" | undefined;
    }>>;
    enableMcq: z.ZodDefault<z.ZodBoolean>;
    mcqQuestionsPerParticipant: z.ZodDefault<z.ZodNumber>;
    mcqQuestionIds: z.ZodDefault<z.ZodArray<z.ZodString, "many">>;
    enableFillBlank: z.ZodDefault<z.ZodBoolean>;
    fillBlankQuestionsPerParticipant: z.ZodDefault<z.ZodNumber>;
    fillBlankQuestionIds: z.ZodDefault<z.ZodArray<z.ZodString, "many">>;
    enableCoding: z.ZodDefault<z.ZodBoolean>;
    questionsPerParticipant: z.ZodDefault<z.ZodNumber>;
    codingQuestionIds: z.ZodDefault<z.ZodArray<z.ZodString, "many">>;
    enableVibeCoding: z.ZodDefault<z.ZodOptional<z.ZodBoolean>>;
    vibeCodingQuestionsPerParticipant: z.ZodDefault<z.ZodOptional<z.ZodNumber>>;
    vibeCodingQuestionIds: z.ZodDefault<z.ZodOptional<z.ZodArray<z.ZodString, "many">>>;
}, "strip", z.ZodTypeAny, {
    stageOrder: number;
    title: string;
    stageType: "standard" | "vibe_debug";
    durationMinutes: number;
    nextStageWaitSeconds: number;
    passingCriteria: {
        metric: "score_points" | "correct_count" | "percentage";
        minPassValue: number;
    };
    enableMcq: boolean;
    mcqQuestionsPerParticipant: number;
    mcqQuestionIds: string[];
    enableFillBlank: boolean;
    fillBlankQuestionsPerParticipant: number;
    fillBlankQuestionIds: string[];
    enableCoding: boolean;
    questionsPerParticipant: number;
    codingQuestionIds: string[];
    enableVibeCoding: boolean;
    vibeCodingQuestionsPerParticipant: number;
    vibeCodingQuestionIds: string[];
    stageId?: string | undefined;
    stageCode?: string | undefined;
    vibeConfig?: {
        maxPromptsPerQuestion: number;
        promptCooldownSeconds: number;
        debugBugCount: number;
        primaryProvider: "auto" | "openai" | "gemini" | "groq";
    } | undefined;
}, {
    stageOrder: number;
    stageId?: string | undefined;
    stageCode?: string | undefined;
    title?: string | undefined;
    stageType?: "standard" | "vibe_debug" | undefined;
    durationMinutes?: number | undefined;
    nextStageWaitSeconds?: number | undefined;
    passingCriteria?: {
        metric?: "score_points" | "correct_count" | "percentage" | undefined;
        minPassValue?: number | undefined;
    } | undefined;
    vibeConfig?: {
        maxPromptsPerQuestion?: number | undefined;
        promptCooldownSeconds?: number | undefined;
        debugBugCount?: number | undefined;
        primaryProvider?: "auto" | "openai" | "gemini" | "groq" | undefined;
    } | undefined;
    enableMcq?: boolean | undefined;
    mcqQuestionsPerParticipant?: number | undefined;
    mcqQuestionIds?: string[] | undefined;
    enableFillBlank?: boolean | undefined;
    fillBlankQuestionsPerParticipant?: number | undefined;
    fillBlankQuestionIds?: string[] | undefined;
    enableCoding?: boolean | undefined;
    questionsPerParticipant?: number | undefined;
    codingQuestionIds?: string[] | undefined;
    enableVibeCoding?: boolean | undefined;
    vibeCodingQuestionsPerParticipant?: number | undefined;
    vibeCodingQuestionIds?: string[] | undefined;
}>;
export declare const baseQuestionBankSchema: z.ZodObject<{
    code: z.ZodEffects<z.ZodString, string, string>;
    name: z.ZodString;
    description: z.ZodDefault<z.ZodOptional<z.ZodString>>;
    assessmentMode: z.ZodDefault<z.ZodEnum<["standard", "chained"]>>;
    stages: z.ZodDefault<z.ZodArray<z.ZodObject<{
        stageOrder: z.ZodNumber;
        stageId: z.ZodOptional<z.ZodString>;
        stageCode: z.ZodOptional<z.ZodString>;
        title: z.ZodDefault<z.ZodOptional<z.ZodString>>;
        stageType: z.ZodDefault<z.ZodEnum<["standard", "vibe_debug"]>>;
        durationMinutes: z.ZodDefault<z.ZodNumber>;
        nextStageWaitSeconds: z.ZodDefault<z.ZodNumber>;
        passingCriteria: z.ZodDefault<z.ZodObject<{
            metric: z.ZodDefault<z.ZodEnum<["score_points", "correct_count", "percentage"]>>;
            minPassValue: z.ZodDefault<z.ZodNumber>;
        }, "strip", z.ZodTypeAny, {
            metric: "score_points" | "correct_count" | "percentage";
            minPassValue: number;
        }, {
            metric?: "score_points" | "correct_count" | "percentage" | undefined;
            minPassValue?: number | undefined;
        }>>;
        vibeConfig: z.ZodOptional<z.ZodObject<{
            maxPromptsPerQuestion: z.ZodDefault<z.ZodNumber>;
            promptCooldownSeconds: z.ZodDefault<z.ZodNumber>;
            debugBugCount: z.ZodDefault<z.ZodNumber>;
            primaryProvider: z.ZodDefault<z.ZodEnum<["auto", "openai", "gemini", "groq"]>>;
        }, "strip", z.ZodTypeAny, {
            maxPromptsPerQuestion: number;
            promptCooldownSeconds: number;
            debugBugCount: number;
            primaryProvider: "auto" | "openai" | "gemini" | "groq";
        }, {
            maxPromptsPerQuestion?: number | undefined;
            promptCooldownSeconds?: number | undefined;
            debugBugCount?: number | undefined;
            primaryProvider?: "auto" | "openai" | "gemini" | "groq" | undefined;
        }>>;
        enableMcq: z.ZodDefault<z.ZodBoolean>;
        mcqQuestionsPerParticipant: z.ZodDefault<z.ZodNumber>;
        mcqQuestionIds: z.ZodDefault<z.ZodArray<z.ZodString, "many">>;
        enableFillBlank: z.ZodDefault<z.ZodBoolean>;
        fillBlankQuestionsPerParticipant: z.ZodDefault<z.ZodNumber>;
        fillBlankQuestionIds: z.ZodDefault<z.ZodArray<z.ZodString, "many">>;
        enableCoding: z.ZodDefault<z.ZodBoolean>;
        questionsPerParticipant: z.ZodDefault<z.ZodNumber>;
        codingQuestionIds: z.ZodDefault<z.ZodArray<z.ZodString, "many">>;
        enableVibeCoding: z.ZodDefault<z.ZodOptional<z.ZodBoolean>>;
        vibeCodingQuestionsPerParticipant: z.ZodDefault<z.ZodOptional<z.ZodNumber>>;
        vibeCodingQuestionIds: z.ZodDefault<z.ZodOptional<z.ZodArray<z.ZodString, "many">>>;
    }, "strip", z.ZodTypeAny, {
        stageOrder: number;
        title: string;
        stageType: "standard" | "vibe_debug";
        durationMinutes: number;
        nextStageWaitSeconds: number;
        passingCriteria: {
            metric: "score_points" | "correct_count" | "percentage";
            minPassValue: number;
        };
        enableMcq: boolean;
        mcqQuestionsPerParticipant: number;
        mcqQuestionIds: string[];
        enableFillBlank: boolean;
        fillBlankQuestionsPerParticipant: number;
        fillBlankQuestionIds: string[];
        enableCoding: boolean;
        questionsPerParticipant: number;
        codingQuestionIds: string[];
        enableVibeCoding: boolean;
        vibeCodingQuestionsPerParticipant: number;
        vibeCodingQuestionIds: string[];
        stageId?: string | undefined;
        stageCode?: string | undefined;
        vibeConfig?: {
            maxPromptsPerQuestion: number;
            promptCooldownSeconds: number;
            debugBugCount: number;
            primaryProvider: "auto" | "openai" | "gemini" | "groq";
        } | undefined;
    }, {
        stageOrder: number;
        stageId?: string | undefined;
        stageCode?: string | undefined;
        title?: string | undefined;
        stageType?: "standard" | "vibe_debug" | undefined;
        durationMinutes?: number | undefined;
        nextStageWaitSeconds?: number | undefined;
        passingCriteria?: {
            metric?: "score_points" | "correct_count" | "percentage" | undefined;
            minPassValue?: number | undefined;
        } | undefined;
        vibeConfig?: {
            maxPromptsPerQuestion?: number | undefined;
            promptCooldownSeconds?: number | undefined;
            debugBugCount?: number | undefined;
            primaryProvider?: "auto" | "openai" | "gemini" | "groq" | undefined;
        } | undefined;
        enableMcq?: boolean | undefined;
        mcqQuestionsPerParticipant?: number | undefined;
        mcqQuestionIds?: string[] | undefined;
        enableFillBlank?: boolean | undefined;
        fillBlankQuestionsPerParticipant?: number | undefined;
        fillBlankQuestionIds?: string[] | undefined;
        enableCoding?: boolean | undefined;
        questionsPerParticipant?: number | undefined;
        codingQuestionIds?: string[] | undefined;
        enableVibeCoding?: boolean | undefined;
        vibeCodingQuestionsPerParticipant?: number | undefined;
        vibeCodingQuestionIds?: string[] | undefined;
    }>, "many">>;
    enableMcq: z.ZodDefault<z.ZodBoolean>;
    mcqQuestionsPerParticipant: z.ZodDefault<z.ZodNumber>;
    mcqQuestionIds: z.ZodDefault<z.ZodArray<z.ZodString, "many">>;
    enableFillBlank: z.ZodDefault<z.ZodBoolean>;
    fillBlankQuestionsPerParticipant: z.ZodDefault<z.ZodNumber>;
    fillBlankQuestionIds: z.ZodDefault<z.ZodArray<z.ZodString, "many">>;
    enableCoding: z.ZodDefault<z.ZodBoolean>;
    questionsPerParticipant: z.ZodDefault<z.ZodNumber>;
    codingQuestionIds: z.ZodDefault<z.ZodArray<z.ZodString, "many">>;
    questionAllocationMethod: z.ZodDefault<z.ZodEnum<["round_robin", "all", "random"]>>;
}, "strip", z.ZodTypeAny, {
    code: string;
    name: string;
    description: string;
    enableMcq: boolean;
    mcqQuestionsPerParticipant: number;
    mcqQuestionIds: string[];
    enableFillBlank: boolean;
    fillBlankQuestionsPerParticipant: number;
    fillBlankQuestionIds: string[];
    enableCoding: boolean;
    questionsPerParticipant: number;
    codingQuestionIds: string[];
    assessmentMode: "standard" | "chained";
    stages: {
        stageOrder: number;
        title: string;
        stageType: "standard" | "vibe_debug";
        durationMinutes: number;
        nextStageWaitSeconds: number;
        passingCriteria: {
            metric: "score_points" | "correct_count" | "percentage";
            minPassValue: number;
        };
        enableMcq: boolean;
        mcqQuestionsPerParticipant: number;
        mcqQuestionIds: string[];
        enableFillBlank: boolean;
        fillBlankQuestionsPerParticipant: number;
        fillBlankQuestionIds: string[];
        enableCoding: boolean;
        questionsPerParticipant: number;
        codingQuestionIds: string[];
        enableVibeCoding: boolean;
        vibeCodingQuestionsPerParticipant: number;
        vibeCodingQuestionIds: string[];
        stageId?: string | undefined;
        stageCode?: string | undefined;
        vibeConfig?: {
            maxPromptsPerQuestion: number;
            promptCooldownSeconds: number;
            debugBugCount: number;
            primaryProvider: "auto" | "openai" | "gemini" | "groq";
        } | undefined;
    }[];
    questionAllocationMethod: "round_robin" | "all" | "random";
}, {
    code: string;
    name: string;
    description?: string | undefined;
    enableMcq?: boolean | undefined;
    mcqQuestionsPerParticipant?: number | undefined;
    mcqQuestionIds?: string[] | undefined;
    enableFillBlank?: boolean | undefined;
    fillBlankQuestionsPerParticipant?: number | undefined;
    fillBlankQuestionIds?: string[] | undefined;
    enableCoding?: boolean | undefined;
    questionsPerParticipant?: number | undefined;
    codingQuestionIds?: string[] | undefined;
    assessmentMode?: "standard" | "chained" | undefined;
    stages?: {
        stageOrder: number;
        stageId?: string | undefined;
        stageCode?: string | undefined;
        title?: string | undefined;
        stageType?: "standard" | "vibe_debug" | undefined;
        durationMinutes?: number | undefined;
        nextStageWaitSeconds?: number | undefined;
        passingCriteria?: {
            metric?: "score_points" | "correct_count" | "percentage" | undefined;
            minPassValue?: number | undefined;
        } | undefined;
        vibeConfig?: {
            maxPromptsPerQuestion?: number | undefined;
            promptCooldownSeconds?: number | undefined;
            debugBugCount?: number | undefined;
            primaryProvider?: "auto" | "openai" | "gemini" | "groq" | undefined;
        } | undefined;
        enableMcq?: boolean | undefined;
        mcqQuestionsPerParticipant?: number | undefined;
        mcqQuestionIds?: string[] | undefined;
        enableFillBlank?: boolean | undefined;
        fillBlankQuestionsPerParticipant?: number | undefined;
        fillBlankQuestionIds?: string[] | undefined;
        enableCoding?: boolean | undefined;
        questionsPerParticipant?: number | undefined;
        codingQuestionIds?: string[] | undefined;
        enableVibeCoding?: boolean | undefined;
        vibeCodingQuestionsPerParticipant?: number | undefined;
        vibeCodingQuestionIds?: string[] | undefined;
    }[] | undefined;
    questionAllocationMethod?: "round_robin" | "all" | "random" | undefined;
}>;
export declare const createQuestionBankSchema: z.ZodEffects<z.ZodObject<{
    code: z.ZodEffects<z.ZodString, string, string>;
    name: z.ZodString;
    description: z.ZodDefault<z.ZodOptional<z.ZodString>>;
    assessmentMode: z.ZodDefault<z.ZodEnum<["standard", "chained"]>>;
    stages: z.ZodDefault<z.ZodArray<z.ZodObject<{
        stageOrder: z.ZodNumber;
        stageId: z.ZodOptional<z.ZodString>;
        stageCode: z.ZodOptional<z.ZodString>;
        title: z.ZodDefault<z.ZodOptional<z.ZodString>>;
        stageType: z.ZodDefault<z.ZodEnum<["standard", "vibe_debug"]>>;
        durationMinutes: z.ZodDefault<z.ZodNumber>;
        nextStageWaitSeconds: z.ZodDefault<z.ZodNumber>;
        passingCriteria: z.ZodDefault<z.ZodObject<{
            metric: z.ZodDefault<z.ZodEnum<["score_points", "correct_count", "percentage"]>>;
            minPassValue: z.ZodDefault<z.ZodNumber>;
        }, "strip", z.ZodTypeAny, {
            metric: "score_points" | "correct_count" | "percentage";
            minPassValue: number;
        }, {
            metric?: "score_points" | "correct_count" | "percentage" | undefined;
            minPassValue?: number | undefined;
        }>>;
        vibeConfig: z.ZodOptional<z.ZodObject<{
            maxPromptsPerQuestion: z.ZodDefault<z.ZodNumber>;
            promptCooldownSeconds: z.ZodDefault<z.ZodNumber>;
            debugBugCount: z.ZodDefault<z.ZodNumber>;
            primaryProvider: z.ZodDefault<z.ZodEnum<["auto", "openai", "gemini", "groq"]>>;
        }, "strip", z.ZodTypeAny, {
            maxPromptsPerQuestion: number;
            promptCooldownSeconds: number;
            debugBugCount: number;
            primaryProvider: "auto" | "openai" | "gemini" | "groq";
        }, {
            maxPromptsPerQuestion?: number | undefined;
            promptCooldownSeconds?: number | undefined;
            debugBugCount?: number | undefined;
            primaryProvider?: "auto" | "openai" | "gemini" | "groq" | undefined;
        }>>;
        enableMcq: z.ZodDefault<z.ZodBoolean>;
        mcqQuestionsPerParticipant: z.ZodDefault<z.ZodNumber>;
        mcqQuestionIds: z.ZodDefault<z.ZodArray<z.ZodString, "many">>;
        enableFillBlank: z.ZodDefault<z.ZodBoolean>;
        fillBlankQuestionsPerParticipant: z.ZodDefault<z.ZodNumber>;
        fillBlankQuestionIds: z.ZodDefault<z.ZodArray<z.ZodString, "many">>;
        enableCoding: z.ZodDefault<z.ZodBoolean>;
        questionsPerParticipant: z.ZodDefault<z.ZodNumber>;
        codingQuestionIds: z.ZodDefault<z.ZodArray<z.ZodString, "many">>;
        enableVibeCoding: z.ZodDefault<z.ZodOptional<z.ZodBoolean>>;
        vibeCodingQuestionsPerParticipant: z.ZodDefault<z.ZodOptional<z.ZodNumber>>;
        vibeCodingQuestionIds: z.ZodDefault<z.ZodOptional<z.ZodArray<z.ZodString, "many">>>;
    }, "strip", z.ZodTypeAny, {
        stageOrder: number;
        title: string;
        stageType: "standard" | "vibe_debug";
        durationMinutes: number;
        nextStageWaitSeconds: number;
        passingCriteria: {
            metric: "score_points" | "correct_count" | "percentage";
            minPassValue: number;
        };
        enableMcq: boolean;
        mcqQuestionsPerParticipant: number;
        mcqQuestionIds: string[];
        enableFillBlank: boolean;
        fillBlankQuestionsPerParticipant: number;
        fillBlankQuestionIds: string[];
        enableCoding: boolean;
        questionsPerParticipant: number;
        codingQuestionIds: string[];
        enableVibeCoding: boolean;
        vibeCodingQuestionsPerParticipant: number;
        vibeCodingQuestionIds: string[];
        stageId?: string | undefined;
        stageCode?: string | undefined;
        vibeConfig?: {
            maxPromptsPerQuestion: number;
            promptCooldownSeconds: number;
            debugBugCount: number;
            primaryProvider: "auto" | "openai" | "gemini" | "groq";
        } | undefined;
    }, {
        stageOrder: number;
        stageId?: string | undefined;
        stageCode?: string | undefined;
        title?: string | undefined;
        stageType?: "standard" | "vibe_debug" | undefined;
        durationMinutes?: number | undefined;
        nextStageWaitSeconds?: number | undefined;
        passingCriteria?: {
            metric?: "score_points" | "correct_count" | "percentage" | undefined;
            minPassValue?: number | undefined;
        } | undefined;
        vibeConfig?: {
            maxPromptsPerQuestion?: number | undefined;
            promptCooldownSeconds?: number | undefined;
            debugBugCount?: number | undefined;
            primaryProvider?: "auto" | "openai" | "gemini" | "groq" | undefined;
        } | undefined;
        enableMcq?: boolean | undefined;
        mcqQuestionsPerParticipant?: number | undefined;
        mcqQuestionIds?: string[] | undefined;
        enableFillBlank?: boolean | undefined;
        fillBlankQuestionsPerParticipant?: number | undefined;
        fillBlankQuestionIds?: string[] | undefined;
        enableCoding?: boolean | undefined;
        questionsPerParticipant?: number | undefined;
        codingQuestionIds?: string[] | undefined;
        enableVibeCoding?: boolean | undefined;
        vibeCodingQuestionsPerParticipant?: number | undefined;
        vibeCodingQuestionIds?: string[] | undefined;
    }>, "many">>;
    enableMcq: z.ZodDefault<z.ZodBoolean>;
    mcqQuestionsPerParticipant: z.ZodDefault<z.ZodNumber>;
    mcqQuestionIds: z.ZodDefault<z.ZodArray<z.ZodString, "many">>;
    enableFillBlank: z.ZodDefault<z.ZodBoolean>;
    fillBlankQuestionsPerParticipant: z.ZodDefault<z.ZodNumber>;
    fillBlankQuestionIds: z.ZodDefault<z.ZodArray<z.ZodString, "many">>;
    enableCoding: z.ZodDefault<z.ZodBoolean>;
    questionsPerParticipant: z.ZodDefault<z.ZodNumber>;
    codingQuestionIds: z.ZodDefault<z.ZodArray<z.ZodString, "many">>;
    questionAllocationMethod: z.ZodDefault<z.ZodEnum<["round_robin", "all", "random"]>>;
}, "strip", z.ZodTypeAny, {
    code: string;
    name: string;
    description: string;
    enableMcq: boolean;
    mcqQuestionsPerParticipant: number;
    mcqQuestionIds: string[];
    enableFillBlank: boolean;
    fillBlankQuestionsPerParticipant: number;
    fillBlankQuestionIds: string[];
    enableCoding: boolean;
    questionsPerParticipant: number;
    codingQuestionIds: string[];
    assessmentMode: "standard" | "chained";
    stages: {
        stageOrder: number;
        title: string;
        stageType: "standard" | "vibe_debug";
        durationMinutes: number;
        nextStageWaitSeconds: number;
        passingCriteria: {
            metric: "score_points" | "correct_count" | "percentage";
            minPassValue: number;
        };
        enableMcq: boolean;
        mcqQuestionsPerParticipant: number;
        mcqQuestionIds: string[];
        enableFillBlank: boolean;
        fillBlankQuestionsPerParticipant: number;
        fillBlankQuestionIds: string[];
        enableCoding: boolean;
        questionsPerParticipant: number;
        codingQuestionIds: string[];
        enableVibeCoding: boolean;
        vibeCodingQuestionsPerParticipant: number;
        vibeCodingQuestionIds: string[];
        stageId?: string | undefined;
        stageCode?: string | undefined;
        vibeConfig?: {
            maxPromptsPerQuestion: number;
            promptCooldownSeconds: number;
            debugBugCount: number;
            primaryProvider: "auto" | "openai" | "gemini" | "groq";
        } | undefined;
    }[];
    questionAllocationMethod: "round_robin" | "all" | "random";
}, {
    code: string;
    name: string;
    description?: string | undefined;
    enableMcq?: boolean | undefined;
    mcqQuestionsPerParticipant?: number | undefined;
    mcqQuestionIds?: string[] | undefined;
    enableFillBlank?: boolean | undefined;
    fillBlankQuestionsPerParticipant?: number | undefined;
    fillBlankQuestionIds?: string[] | undefined;
    enableCoding?: boolean | undefined;
    questionsPerParticipant?: number | undefined;
    codingQuestionIds?: string[] | undefined;
    assessmentMode?: "standard" | "chained" | undefined;
    stages?: {
        stageOrder: number;
        stageId?: string | undefined;
        stageCode?: string | undefined;
        title?: string | undefined;
        stageType?: "standard" | "vibe_debug" | undefined;
        durationMinutes?: number | undefined;
        nextStageWaitSeconds?: number | undefined;
        passingCriteria?: {
            metric?: "score_points" | "correct_count" | "percentage" | undefined;
            minPassValue?: number | undefined;
        } | undefined;
        vibeConfig?: {
            maxPromptsPerQuestion?: number | undefined;
            promptCooldownSeconds?: number | undefined;
            debugBugCount?: number | undefined;
            primaryProvider?: "auto" | "openai" | "gemini" | "groq" | undefined;
        } | undefined;
        enableMcq?: boolean | undefined;
        mcqQuestionsPerParticipant?: number | undefined;
        mcqQuestionIds?: string[] | undefined;
        enableFillBlank?: boolean | undefined;
        fillBlankQuestionsPerParticipant?: number | undefined;
        fillBlankQuestionIds?: string[] | undefined;
        enableCoding?: boolean | undefined;
        questionsPerParticipant?: number | undefined;
        codingQuestionIds?: string[] | undefined;
        enableVibeCoding?: boolean | undefined;
        vibeCodingQuestionsPerParticipant?: number | undefined;
        vibeCodingQuestionIds?: string[] | undefined;
    }[] | undefined;
    questionAllocationMethod?: "round_robin" | "all" | "random" | undefined;
}>, {
    code: string;
    name: string;
    description: string;
    enableMcq: boolean;
    mcqQuestionsPerParticipant: number;
    mcqQuestionIds: string[];
    enableFillBlank: boolean;
    fillBlankQuestionsPerParticipant: number;
    fillBlankQuestionIds: string[];
    enableCoding: boolean;
    questionsPerParticipant: number;
    codingQuestionIds: string[];
    assessmentMode: "standard" | "chained";
    stages: {
        stageOrder: number;
        title: string;
        stageType: "standard" | "vibe_debug";
        durationMinutes: number;
        nextStageWaitSeconds: number;
        passingCriteria: {
            metric: "score_points" | "correct_count" | "percentage";
            minPassValue: number;
        };
        enableMcq: boolean;
        mcqQuestionsPerParticipant: number;
        mcqQuestionIds: string[];
        enableFillBlank: boolean;
        fillBlankQuestionsPerParticipant: number;
        fillBlankQuestionIds: string[];
        enableCoding: boolean;
        questionsPerParticipant: number;
        codingQuestionIds: string[];
        enableVibeCoding: boolean;
        vibeCodingQuestionsPerParticipant: number;
        vibeCodingQuestionIds: string[];
        stageId?: string | undefined;
        stageCode?: string | undefined;
        vibeConfig?: {
            maxPromptsPerQuestion: number;
            promptCooldownSeconds: number;
            debugBugCount: number;
            primaryProvider: "auto" | "openai" | "gemini" | "groq";
        } | undefined;
    }[];
    questionAllocationMethod: "round_robin" | "all" | "random";
}, {
    code: string;
    name: string;
    description?: string | undefined;
    enableMcq?: boolean | undefined;
    mcqQuestionsPerParticipant?: number | undefined;
    mcqQuestionIds?: string[] | undefined;
    enableFillBlank?: boolean | undefined;
    fillBlankQuestionsPerParticipant?: number | undefined;
    fillBlankQuestionIds?: string[] | undefined;
    enableCoding?: boolean | undefined;
    questionsPerParticipant?: number | undefined;
    codingQuestionIds?: string[] | undefined;
    assessmentMode?: "standard" | "chained" | undefined;
    stages?: {
        stageOrder: number;
        stageId?: string | undefined;
        stageCode?: string | undefined;
        title?: string | undefined;
        stageType?: "standard" | "vibe_debug" | undefined;
        durationMinutes?: number | undefined;
        nextStageWaitSeconds?: number | undefined;
        passingCriteria?: {
            metric?: "score_points" | "correct_count" | "percentage" | undefined;
            minPassValue?: number | undefined;
        } | undefined;
        vibeConfig?: {
            maxPromptsPerQuestion?: number | undefined;
            promptCooldownSeconds?: number | undefined;
            debugBugCount?: number | undefined;
            primaryProvider?: "auto" | "openai" | "gemini" | "groq" | undefined;
        } | undefined;
        enableMcq?: boolean | undefined;
        mcqQuestionsPerParticipant?: number | undefined;
        mcqQuestionIds?: string[] | undefined;
        enableFillBlank?: boolean | undefined;
        fillBlankQuestionsPerParticipant?: number | undefined;
        fillBlankQuestionIds?: string[] | undefined;
        enableCoding?: boolean | undefined;
        questionsPerParticipant?: number | undefined;
        codingQuestionIds?: string[] | undefined;
        enableVibeCoding?: boolean | undefined;
        vibeCodingQuestionsPerParticipant?: number | undefined;
        vibeCodingQuestionIds?: string[] | undefined;
    }[] | undefined;
    questionAllocationMethod?: "round_robin" | "all" | "random" | undefined;
}>;
export declare const updateQuestionBankSchema: z.ZodObject<{
    code: z.ZodOptional<z.ZodEffects<z.ZodString, string, string>>;
    name: z.ZodOptional<z.ZodString>;
    description: z.ZodOptional<z.ZodDefault<z.ZodOptional<z.ZodString>>>;
    assessmentMode: z.ZodOptional<z.ZodDefault<z.ZodEnum<["standard", "chained"]>>>;
    stages: z.ZodOptional<z.ZodDefault<z.ZodArray<z.ZodObject<{
        stageOrder: z.ZodNumber;
        stageId: z.ZodOptional<z.ZodString>;
        stageCode: z.ZodOptional<z.ZodString>;
        title: z.ZodDefault<z.ZodOptional<z.ZodString>>;
        stageType: z.ZodDefault<z.ZodEnum<["standard", "vibe_debug"]>>;
        durationMinutes: z.ZodDefault<z.ZodNumber>;
        nextStageWaitSeconds: z.ZodDefault<z.ZodNumber>;
        passingCriteria: z.ZodDefault<z.ZodObject<{
            metric: z.ZodDefault<z.ZodEnum<["score_points", "correct_count", "percentage"]>>;
            minPassValue: z.ZodDefault<z.ZodNumber>;
        }, "strip", z.ZodTypeAny, {
            metric: "score_points" | "correct_count" | "percentage";
            minPassValue: number;
        }, {
            metric?: "score_points" | "correct_count" | "percentage" | undefined;
            minPassValue?: number | undefined;
        }>>;
        vibeConfig: z.ZodOptional<z.ZodObject<{
            maxPromptsPerQuestion: z.ZodDefault<z.ZodNumber>;
            promptCooldownSeconds: z.ZodDefault<z.ZodNumber>;
            debugBugCount: z.ZodDefault<z.ZodNumber>;
            primaryProvider: z.ZodDefault<z.ZodEnum<["auto", "openai", "gemini", "groq"]>>;
        }, "strip", z.ZodTypeAny, {
            maxPromptsPerQuestion: number;
            promptCooldownSeconds: number;
            debugBugCount: number;
            primaryProvider: "auto" | "openai" | "gemini" | "groq";
        }, {
            maxPromptsPerQuestion?: number | undefined;
            promptCooldownSeconds?: number | undefined;
            debugBugCount?: number | undefined;
            primaryProvider?: "auto" | "openai" | "gemini" | "groq" | undefined;
        }>>;
        enableMcq: z.ZodDefault<z.ZodBoolean>;
        mcqQuestionsPerParticipant: z.ZodDefault<z.ZodNumber>;
        mcqQuestionIds: z.ZodDefault<z.ZodArray<z.ZodString, "many">>;
        enableFillBlank: z.ZodDefault<z.ZodBoolean>;
        fillBlankQuestionsPerParticipant: z.ZodDefault<z.ZodNumber>;
        fillBlankQuestionIds: z.ZodDefault<z.ZodArray<z.ZodString, "many">>;
        enableCoding: z.ZodDefault<z.ZodBoolean>;
        questionsPerParticipant: z.ZodDefault<z.ZodNumber>;
        codingQuestionIds: z.ZodDefault<z.ZodArray<z.ZodString, "many">>;
        enableVibeCoding: z.ZodDefault<z.ZodOptional<z.ZodBoolean>>;
        vibeCodingQuestionsPerParticipant: z.ZodDefault<z.ZodOptional<z.ZodNumber>>;
        vibeCodingQuestionIds: z.ZodDefault<z.ZodOptional<z.ZodArray<z.ZodString, "many">>>;
    }, "strip", z.ZodTypeAny, {
        stageOrder: number;
        title: string;
        stageType: "standard" | "vibe_debug";
        durationMinutes: number;
        nextStageWaitSeconds: number;
        passingCriteria: {
            metric: "score_points" | "correct_count" | "percentage";
            minPassValue: number;
        };
        enableMcq: boolean;
        mcqQuestionsPerParticipant: number;
        mcqQuestionIds: string[];
        enableFillBlank: boolean;
        fillBlankQuestionsPerParticipant: number;
        fillBlankQuestionIds: string[];
        enableCoding: boolean;
        questionsPerParticipant: number;
        codingQuestionIds: string[];
        enableVibeCoding: boolean;
        vibeCodingQuestionsPerParticipant: number;
        vibeCodingQuestionIds: string[];
        stageId?: string | undefined;
        stageCode?: string | undefined;
        vibeConfig?: {
            maxPromptsPerQuestion: number;
            promptCooldownSeconds: number;
            debugBugCount: number;
            primaryProvider: "auto" | "openai" | "gemini" | "groq";
        } | undefined;
    }, {
        stageOrder: number;
        stageId?: string | undefined;
        stageCode?: string | undefined;
        title?: string | undefined;
        stageType?: "standard" | "vibe_debug" | undefined;
        durationMinutes?: number | undefined;
        nextStageWaitSeconds?: number | undefined;
        passingCriteria?: {
            metric?: "score_points" | "correct_count" | "percentage" | undefined;
            minPassValue?: number | undefined;
        } | undefined;
        vibeConfig?: {
            maxPromptsPerQuestion?: number | undefined;
            promptCooldownSeconds?: number | undefined;
            debugBugCount?: number | undefined;
            primaryProvider?: "auto" | "openai" | "gemini" | "groq" | undefined;
        } | undefined;
        enableMcq?: boolean | undefined;
        mcqQuestionsPerParticipant?: number | undefined;
        mcqQuestionIds?: string[] | undefined;
        enableFillBlank?: boolean | undefined;
        fillBlankQuestionsPerParticipant?: number | undefined;
        fillBlankQuestionIds?: string[] | undefined;
        enableCoding?: boolean | undefined;
        questionsPerParticipant?: number | undefined;
        codingQuestionIds?: string[] | undefined;
        enableVibeCoding?: boolean | undefined;
        vibeCodingQuestionsPerParticipant?: number | undefined;
        vibeCodingQuestionIds?: string[] | undefined;
    }>, "many">>>;
    enableMcq: z.ZodOptional<z.ZodDefault<z.ZodBoolean>>;
    mcqQuestionsPerParticipant: z.ZodOptional<z.ZodDefault<z.ZodNumber>>;
    mcqQuestionIds: z.ZodOptional<z.ZodDefault<z.ZodArray<z.ZodString, "many">>>;
    enableFillBlank: z.ZodOptional<z.ZodDefault<z.ZodBoolean>>;
    fillBlankQuestionsPerParticipant: z.ZodOptional<z.ZodDefault<z.ZodNumber>>;
    fillBlankQuestionIds: z.ZodOptional<z.ZodDefault<z.ZodArray<z.ZodString, "many">>>;
    enableCoding: z.ZodOptional<z.ZodDefault<z.ZodBoolean>>;
    questionsPerParticipant: z.ZodOptional<z.ZodDefault<z.ZodNumber>>;
    codingQuestionIds: z.ZodOptional<z.ZodDefault<z.ZodArray<z.ZodString, "many">>>;
    questionAllocationMethod: z.ZodOptional<z.ZodDefault<z.ZodEnum<["round_robin", "all", "random"]>>>;
}, "strip", z.ZodTypeAny, {
    code?: string | undefined;
    name?: string | undefined;
    description?: string | undefined;
    enableMcq?: boolean | undefined;
    mcqQuestionsPerParticipant?: number | undefined;
    mcqQuestionIds?: string[] | undefined;
    enableFillBlank?: boolean | undefined;
    fillBlankQuestionsPerParticipant?: number | undefined;
    fillBlankQuestionIds?: string[] | undefined;
    enableCoding?: boolean | undefined;
    questionsPerParticipant?: number | undefined;
    codingQuestionIds?: string[] | undefined;
    assessmentMode?: "standard" | "chained" | undefined;
    stages?: {
        stageOrder: number;
        title: string;
        stageType: "standard" | "vibe_debug";
        durationMinutes: number;
        nextStageWaitSeconds: number;
        passingCriteria: {
            metric: "score_points" | "correct_count" | "percentage";
            minPassValue: number;
        };
        enableMcq: boolean;
        mcqQuestionsPerParticipant: number;
        mcqQuestionIds: string[];
        enableFillBlank: boolean;
        fillBlankQuestionsPerParticipant: number;
        fillBlankQuestionIds: string[];
        enableCoding: boolean;
        questionsPerParticipant: number;
        codingQuestionIds: string[];
        enableVibeCoding: boolean;
        vibeCodingQuestionsPerParticipant: number;
        vibeCodingQuestionIds: string[];
        stageId?: string | undefined;
        stageCode?: string | undefined;
        vibeConfig?: {
            maxPromptsPerQuestion: number;
            promptCooldownSeconds: number;
            debugBugCount: number;
            primaryProvider: "auto" | "openai" | "gemini" | "groq";
        } | undefined;
    }[] | undefined;
    questionAllocationMethod?: "round_robin" | "all" | "random" | undefined;
}, {
    code?: string | undefined;
    name?: string | undefined;
    description?: string | undefined;
    enableMcq?: boolean | undefined;
    mcqQuestionsPerParticipant?: number | undefined;
    mcqQuestionIds?: string[] | undefined;
    enableFillBlank?: boolean | undefined;
    fillBlankQuestionsPerParticipant?: number | undefined;
    fillBlankQuestionIds?: string[] | undefined;
    enableCoding?: boolean | undefined;
    questionsPerParticipant?: number | undefined;
    codingQuestionIds?: string[] | undefined;
    assessmentMode?: "standard" | "chained" | undefined;
    stages?: {
        stageOrder: number;
        stageId?: string | undefined;
        stageCode?: string | undefined;
        title?: string | undefined;
        stageType?: "standard" | "vibe_debug" | undefined;
        durationMinutes?: number | undefined;
        nextStageWaitSeconds?: number | undefined;
        passingCriteria?: {
            metric?: "score_points" | "correct_count" | "percentage" | undefined;
            minPassValue?: number | undefined;
        } | undefined;
        vibeConfig?: {
            maxPromptsPerQuestion?: number | undefined;
            promptCooldownSeconds?: number | undefined;
            debugBugCount?: number | undefined;
            primaryProvider?: "auto" | "openai" | "gemini" | "groq" | undefined;
        } | undefined;
        enableMcq?: boolean | undefined;
        mcqQuestionsPerParticipant?: number | undefined;
        mcqQuestionIds?: string[] | undefined;
        enableFillBlank?: boolean | undefined;
        fillBlankQuestionsPerParticipant?: number | undefined;
        fillBlankQuestionIds?: string[] | undefined;
        enableCoding?: boolean | undefined;
        questionsPerParticipant?: number | undefined;
        codingQuestionIds?: string[] | undefined;
        enableVibeCoding?: boolean | undefined;
        vibeCodingQuestionsPerParticipant?: number | undefined;
        vibeCodingQuestionIds?: string[] | undefined;
    }[] | undefined;
    questionAllocationMethod?: "round_robin" | "all" | "random" | undefined;
}>;
export type StagePassingCriteria = z.infer<typeof stagePassingCriteriaSchema>;
export type StageVibeConfig = z.infer<typeof stageVibeConfigSchema>;
export type QuestionBankStage = z.infer<typeof questionBankStageSchema>;
export type CreateQuestionBankInput = z.infer<typeof createQuestionBankSchema>;
export type UpdateQuestionBankInput = z.infer<typeof updateQuestionBankSchema>;
//# sourceMappingURL=questionBank.schema.d.ts.map