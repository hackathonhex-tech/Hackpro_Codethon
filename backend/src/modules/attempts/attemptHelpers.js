/**
 * Pure domain helpers for contest attempt question pooling, student payload sanitization,
 * fill-in-the-blank grading, and duration formatting.
 */

export const QUESTION_TYPE_ORDER = { mcq: 0, fill_blank: 1, coding: 2 };

export const NON_STRIKE_PROCTOR_TYPES = new Set([
  'periodic_check',
  'audio_noise',
  'audio_mute',
  'text_selection',
]);

/** Filters contest questions based on which assessment sections are enabled. */
export function filterContestEnabledQuestions(contest, questions = []) {
  return (questions || []).filter((q) => {
    if (q.type === 'mcq' && contest?.enableMcq === false) return false;
    if (q.type === 'fill_blank' && contest?.enableFillBlank === false) return false;
    if (q.type === 'coding' && contest?.enableCoding === false) return false;
    return true;
  });
}

/** Sorts questions deterministically by section progression (MCQ -> Fill -> Coding), order, and creation key. */
export function sortQuestionsDeterministic(questions = []) {
  return [...questions].sort((a, b) => {
    const typeDiff = (QUESTION_TYPE_ORDER[a.type] ?? 9) - (QUESTION_TYPE_ORDER[b.type] ?? 9);
    if (typeDiff !== 0) return typeDiff;
    const orderDiff = (a.order ?? 0) - (b.order ?? 0);
    if (orderDiff !== 0) return orderDiff;
    return String(a.createdAt || a.id || a._id).localeCompare(String(b.createdAt || b.id || b._id));
  });
}

/** Selects a deterministic strided round-robin subset of questions for a candidate index. */
export function selectRoundRobinSubset(poolQuestions, limit, candidateIndex) {
  const poolSize = poolQuestions.length;
  if (limit <= 0 || poolSize === 0) return [];
  if (poolSize <= limit) {
    return poolQuestions.map((q) => q.id || q._id);
  }
  const i = Math.max(0, candidateIndex);
  const M = poolSize;
  const K = limit;
  const r = Math.floor(i / M);
  const p = i % M;
  const stride = 1 + (r % Math.max(1, M - 1));
  const chosenIndices = new Set();
  const selectedIds = [];
  for (let step = 0; step < K; step++) {
    let idx = (p + step * stride) % M;
    while (chosenIndices.has(idx) && chosenIndices.size < M) {
      idx = (idx + 1) % M;
    }
    chosenIndices.add(idx);
    selectedIds.push(poolQuestions[idx].id || poolQuestions[idx]._id);
  }
  return selectedIds;
}

/** Determines whether per-participant question pool allocation should run for this contest. */
export function shouldAllocatePoolsForContest(contest, questions = []) {
  const mcqCount = questions.filter((q) => q.type === 'mcq').length;
  const fillCount = questions.filter((q) => q.type === 'fill_blank').length;
  const codingCount = questions.filter((q) => q.type === 'coding').length;
  const mcqLimit = Number(contest.mcqQuestionsPerParticipant) || Number(contest.expectedMcqCount) || 0;
  const fillLimit = Number(contest.fillBlankQuestionsPerParticipant) || Number(contest.expectedFillBlankCount) || 0;
  const codingLimit = contest.enableCoding === false ? 0 : (Number(contest.questionsPerParticipant) || 2);

  return (
    contest.questionAllocationMethod === 'round_robin' ||
    Boolean(contest.randomizeQuestions) ||
    (mcqLimit > 0 && mcqCount > mcqLimit) ||
    (fillLimit > 0 && fillCount > fillLimit) ||
    codingCount > codingLimit ||
    contest.enableMcq === false ||
    contest.enableFillBlank === false ||
    contest.enableCoding === false
  );
}

/** Strips answer keys (`isCorrect`, hidden test case I/O, accepted fill answers) before sending to student UI. */
export function sanitizeQuestionForStudent(q) {
  if (q.type === 'mcq') {
    const rawOpts = q.mcqOptions || q.options || [];
    return {
      id: q.id,
      sectionId: q.sectionId,
      type: 'mcq',
      title: q.title,
      statement: q.statement,
      marks: q.marks,
      negativeMarks: q.negativeMarks,
      order: q.order,
      promptImageUrl: q.promptImageUrl || '',
      isMultiSelect: Boolean(q.isMultiSelect),
      mcqOptions: rawOpts.map((o, idx) => ({ id: o.id || String(idx), text: o.text || o.title || '' })),
    };
  }
  if (q.type === 'fill_blank') {
    const fcfg = q.fillBlankConfig || {};
    return {
      id: q.id,
      sectionId: q.sectionId,
      type: 'fill_blank',
      title: q.title,
      statement: q.statement,
      marks: q.marks,
      negativeMarks: q.negativeMarks,
      order: q.order,
      fillBlankConfig: {
        promptImageUrl: fcfg.promptImageUrl || q.promptImageUrl || '',
        placeholder: fcfg.placeholder || 'Type the exact expected output or answer...',
      },
    };
  }
  const cfg = q.codingConfig || {};
  const toggles = cfg.displayToggles || {};
  const allTestCases = cfg.testCases || [];
  const sampleTestCases = allTestCases
    .filter((tc) => tc.isSample)
    .map((tc) => ({
      id: tc.id,
      input: tc.input,
      expectedOutput: tc.expectedOutput,
      explanation: tc.explanation,
    }));
  const hiddenCount = allTestCases.filter((tc) => tc.isHidden).length;

  return {
    id: q.id,
    sectionId: q.sectionId,
    type: 'coding',
    isVibeCoding: q.type === 'vibe_coding' || q.originalType === 'vibe_coding',
    ...(q.originalType ? { originalType: q.originalType } : {}),
    title: q.title,
    statement: toggles.showStatement !== false ? q.statement : '',
    marks: q.marks,
    negativeMarks: q.negativeMarks,
    order: q.order,
    ...(q.vivaConfig?.enabled
      ? {
          vivaConfig: {
            enabled: true,
            prompt: q.vivaConfig.prompt || 'Explain your approach, logic, time complexity, and edge cases handled.',
            maxDurationSeconds: Number(q.vivaConfig.maxDurationSeconds) || 90,
            codeWeightPercent: q.vivaConfig.codeWeightPercent ?? 70,
            vivaWeightPercent: q.vivaConfig.vivaWeightPercent ?? 30,
          },
        }
      : {}),
    codingConfig: {
      inputFormat: toggles.showInputFormat !== false ? cfg.inputFormat : '',
      outputFormat: toggles.showOutputFormat !== false ? cfg.outputFormat : '',
      examples: toggles.showExamples !== false ? cfg.examples : '',
      constraints: toggles.showConstraints !== false ? cfg.constraints : '',
      timeLimitMs: toggles.showLimits !== false ? cfg.timeLimitMs : 2000,
      memoryLimitMb: toggles.showLimits !== false ? cfg.memoryLimitMb : 256,
      displayToggles: toggles,
      allowedLanguages: cfg.allowedLanguages || ['python', 'javascript', 'cpp', 'java'],
      starterCode: cfg.starterCode || {},
      sampleTestCases: toggles.showSampleTestCases !== false ? sampleTestCases : [],
      hiddenTestCasesCount: toggles.showHiddenTestCasesCount !== false ? hiddenCount : 0,
    },
  };
}

/** Normalizes single-line or multi-line fill-in-the-blank text for comparison. */
export function normalizeFillBlankText(val, { trim = true, caseSensitive = false } = {}) {
  const unifiedNewlines = String(val || '').replace(/\r\n/g, '\n');
  const trimmed = trim
    ? unifiedNewlines
        .split('\n')
        .map((line) => line.trim())
        .join('\n')
        .trim()
    : unifiedNewlines;
  return caseSensitive ? trimmed : trimmed.toLowerCase();
}

/** Evaluates a candidate fill-in-the-blank answer against configured accepted answers. */
export function isFillBlankAnswerCorrect(question, rawTextAnswer) {
  if (typeof rawTextAnswer !== 'string') return false;
  const fcfg = question.fillBlankConfig || {};
  const opts = {
    trim: fcfg.trimWhitespace !== false,
    caseSensitive: Boolean(fcfg.caseSensitive),
  };
  const studentVal = normalizeFillBlankText(rawTextAnswer, opts);
  if (!studentVal) return false;
  const accepted = Array.isArray(fcfg.acceptedAnswers) ? fcfg.acceptedAnswers : [];
  return accepted.some((ans) => normalizeFillBlankText(ans, opts) === studentVal);
}

/** Computes section progression rank (`0` MCQ, `1` Fill in Blanks, `2` Coding). */
export function getSectionRank(sec) {
  if (sec.sectionType && QUESTION_TYPE_ORDER[sec.sectionType] !== undefined) {
    return QUESTION_TYPE_ORDER[sec.sectionType];
  }
  const qTypes = (sec.questions || []).map((q) => QUESTION_TYPE_ORDER[q.type] ?? 9);
  if (qTypes.length > 0) return Math.min(...qTypes);
  const titleLower = String(sec.title || '').toLowerCase();
  if (titleLower.includes('mcq')) return 0;
  if (titleLower.includes('fill') || titleLower.includes('blank')) return 1;
  if (titleLower.includes('coding') || titleLower.includes('program')) return 2;
  return 9;
}

/** Formats duration seconds into human-readable `Xh YYm ZZs` or `Ym ZZs`. */
export function formatDuration(secs) {
  if (secs == null || isNaN(secs) || secs < 0) return '—';
  const s = Math.max(0, Math.floor(secs));
  if (s < 60) return `${s}s`;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const remainingSecs = s % 60;
  if (h > 0) {
    return `${h}h ${m.toString().padStart(2, '0')}m ${remainingSecs.toString().padStart(2, '0')}s`;
  }
  return `${m}m ${remainingSecs.toString().padStart(2, '0')}s`;
}

/** Returns true when contest is configured as a multi-stage Chained Assessment. */
export function isChainedContest(contest) {
  return Boolean(
    contest?.assessmentMode === 'chained' &&
      Array.isArray(contest?.stages) &&
      contest.stages.length > 0
  );
}

/** Returns ordered stage definitions for a Chained Assessment. */
export function getOrderedStages(contest) {
  if (!Array.isArray(contest?.stages)) return [];
  return contest.stages
    .slice()
    .sort((a, b) => (Number(a?.stageOrder) || 0) - (Number(b?.stageOrder) || 0));
}

/** Strips numeric scores/counts from a stage evaluation when candidate results are withheld. */
export function sanitizeStageResultForStudent(r) {
  if (!r || typeof r !== 'object') return null;
  return {
    stageOrder: r.stageOrder,
    title: r.title,
    stageType: r.stageType || 'standard',
    status: r.status,
    qualified: Boolean(r.qualified),
  };
}

/** Returns true when contest allows candidates to view scores/breakdowns directly. */
export function canCandidateViewScores(contest) {
  if (!contest) return false;
  if (contest.mode === 'assessment_drive') return false;
  return contest.showTotalPointsEarned !== false && contest.resultVisibility !== 'hidden';
}

/** Builds safe stage metadata (never exposes question IDs or answer keys) for candidate views. */
export function summarizeChainedStagesForStudent(contest, attempt = null) {
  const stages = getOrderedStages(contest);
  const showScores = canCandidateViewScores(contest);
  const resultsMap = new Map(
    (Array.isArray(attempt?.stageResults) ? attempt.stageResults : []).map((r) => [
      Number(r.stageOrder),
      r,
    ])
  );
  const currentStageOrder = Number(attempt?.currentStage) || (stages[0]?.stageOrder ?? 1);
  const unlockedSet = new Set(
    (Array.isArray(attempt?.unlockedStages) ? attempt.unlockedStages : [currentStageOrder]).map(Number)
  );

  return stages.map((st) => {
    const order = Number(st.stageOrder);
    const recorded = resultsMap.get(order);
    let status = 'locked';
    if (recorded?.status) {
      status = recorded.status;
    } else if (attempt?.status === 'submitted' && !unlockedSet.has(order)) {
      status = 'locked';
    } else if (order === currentStageOrder && attempt?.status === 'in_progress') {
      status = 'active';
    } else if (unlockedSet.has(order)) {
      status = 'unlocked';
    }

    return {
      stageOrder: order,
      title: st.title,
      stageType: st.stageType || 'standard',
      durationMinutes: Math.max(1, Number(st.durationMinutes) || 30),
      passingCriteria: st.passingCriteria || { metric: 'score_points', minPassValue: 0 },
      ...(st.stageType === 'vibe_debug'
        ? {
            vibeConfig: {
              maxPromptsPerQuestion: Math.min(30, Math.max(1, Number(st?.vibeConfig?.maxPromptsPerQuestion) || 8)),
              promptCooldownSeconds: Math.min(60, Math.max(0, Number(st?.vibeConfig?.promptCooldownSeconds ?? 8))),
              debugBugCount: Math.min(5, Math.max(1, Number(st?.vibeConfig?.debugBugCount) || 2)),
              primaryProvider: st?.vibeConfig?.primaryProvider || 'auto',
            },
          }
        : {}),
      enableMcq: Boolean(st.enableMcq),
      mcqQuestionsPerParticipant: Number(st.mcqQuestionsPerParticipant) || 0,
      enableFillBlank: Boolean(st.enableFillBlank),
      fillBlankQuestionsPerParticipant: Number(st.fillBlankQuestionsPerParticipant) || 0,
      enableCoding: Boolean(st.enableCoding),
      questionsPerParticipant: Number(st.questionsPerParticipant) || 0,
      status,
      result: recorded ? (showScores ? recorded : sanitizeStageResultForStudent(recorded)) : null,
    };
  });
}

/** Strips internal clean reference solutions from student-facing Vibe Coding state. */
export function sanitizeVibeStatesForStudent(vibeStates) {
  if (!vibeStates || typeof vibeStates !== 'object') return {};
  const clean = {};
  for (const [qid, st] of Object.entries(vibeStates)) {
    if (!st || typeof st !== 'object') continue;
    clean[qid] = {
      phase: st.phase || 'prompting',
      promptText: st.promptText || '',
      promptsUsed: Number(st.promptsUsed) || 0,
      maxPrompts: Number(st.maxPrompts) || 8,
      promptLocked: Boolean(st.promptLocked),
      preDebugPassed: Boolean(st.preDebugPassed),
      debugTriggered: Boolean(st.debugTriggered),
      debugPassed: Boolean(st.debugPassed),
      debugBugCount: Number(st.debugBugCount) || 0,
      lastGeneratedAt: st.lastGeneratedAt || null,
      debugStartedAt: st.debugStartedAt || null,
      completedAt: st.completedAt || null,
    };
  }
  return clean;
}

/** Grades one chained stage and evaluates whether the candidate meets its passing criteria. */
export function evaluateStageOutcome({ stage, questions = [], answers = [], submissions = [], vibeStates = {} }) {
  let mcqTotal = 0;
  let mcqCorrect = 0;
  let mcqScore = 0;
  let mcqMaxScore = 0;

  let fillBlankTotal = 0;
  let fillBlankCorrect = 0;
  let fillBlankScore = 0;
  let fillBlankMaxScore = 0;

  let codingTotal = 0;
  let codingCorrect = 0;
  let codingScore = 0;
  let codingMaxScore = 0;
  let sampleTotal = 0;
  let samplePassed = 0;
  let hiddenTotal = 0;
  let hiddenPassed = 0;

  const latestSubByQuestion = new Map();
  for (const sub of submissions || []) {
    const qid = String(sub.questionId || '');
    if (!qid) continue;
    const prev = latestSubByQuestion.get(qid);
    if (!prev || new Date(sub.createdAt || 0).getTime() >= new Date(prev.createdAt || 0).getTime()) {
      latestSubByQuestion.set(qid, sub);
    }
  }

  for (const q of questions || []) {
    const qid = String(q.id || q._id);
    const qMarks = Number(q.marks) || 10;

    if (q.type === 'mcq' && stage?.enableMcq !== false) {
      mcqMaxScore += qMarks;
      mcqTotal += 1;
      const ans = answers.find((a) => String(a.questionId) === qid);
      const selected = Array.from(new Set((ans?.selectedOptions || []).map(String)));
      const correctOptionIds = (q.mcqOptions || []).filter((o) => o.isCorrect).map((o) => String(o.id));
      const isMulti = Boolean(q.isMultiSelect) && correctOptionIds.length > 1;
      const correctPicked = selected.filter((id) => correctOptionIds.includes(id)).length;
      const isCorrect =
        selected.length > 0 &&
        selected.length === correctOptionIds.length &&
        correctPicked === correctOptionIds.length;
      if (isCorrect) {
        mcqCorrect += 1;
        mcqScore += qMarks;
      } else if (isMulti && correctPicked > 0) {
        const partial = Math.round(((correctPicked / correctOptionIds.length) * qMarks) * 100) / 100;
        mcqScore += partial;
      } else if (selected.length > 0 && q.negativeMarks) {
        mcqScore -= Number(q.negativeMarks);
      }
    } else if (q.type === 'fill_blank' && stage?.enableFillBlank !== false) {
      fillBlankMaxScore += qMarks;
      fillBlankTotal += 1;
      const ans = answers.find((a) => String(a.questionId) === qid);
      const rawText = ans?.textAnswer || '';
      const hasAttempt = rawText.trim().length > 0;
      if (isFillBlankAnswerCorrect(q, rawText)) {
        fillBlankCorrect += 1;
        fillBlankScore += qMarks;
      } else if (hasAttempt && q.negativeMarks) {
        fillBlankScore -= Number(q.negativeMarks);
      }
    } else if (q.type === 'coding' && stage?.enableCoding !== false) {
      codingMaxScore += qMarks;
      codingTotal += 1;
      const latestSub = latestSubByQuestion.get(qid);
      if (latestSub && Array.isArray(latestSub.caseResults)) {
        for (const tc of latestSub.caseResults) {
          if (tc.isSample) {
            sampleTotal += 1;
            if (tc.passed) samplePassed += 1;
          }
          if (tc.isHidden) {
            hiddenTotal += 1;
            if (tc.passed) hiddenPassed += 1;
          }
        }
        const pct =
          latestSub.percentage !== undefined
            ? Number(latestSub.percentage)
            : latestSub.totalCases > 0
              ? (latestSub.passedCases / latestSub.totalCases) * 100
              : 0;
        const scaledQMarks = Math.round((pct / 100) * qMarks);
        if (stage?.stageType === 'vibe_debug') {
          const vState = vibeStates?.[qid];
          if (vState?.debugTriggered) {
            codingScore += scaledQMarks;
            if (
              vState.debugPassed ||
              (latestSub.totalCases > 0 && latestSub.passedCases === latestSub.totalCases)
            ) {
              codingCorrect += 1;
            }
          } else {
            // Pre-debug generated code alone earns partial credit (max 50%) until Debug phase is completed
            codingScore += Math.round(scaledQMarks * 0.5);
          }
        } else {
          codingScore += scaledQMarks;
          if (latestSub.totalCases > 0 && latestSub.passedCases === latestSub.totalCases) {
            codingCorrect += 1;
          }
        }
      }
    }
  }

  mcqScore = Math.max(0, mcqScore);
  fillBlankScore = Math.max(0, fillBlankScore);
  codingScore = Math.max(0, codingScore);

  const score = mcqScore + fillBlankScore + codingScore;
  const maxScore = mcqMaxScore + fillBlankMaxScore + codingMaxScore;
  const correctCount = mcqCorrect + fillBlankCorrect + codingCorrect;
  const totalCount = mcqTotal + fillBlankTotal + codingTotal;
  const percentage = maxScore > 0 ? Math.round((score / maxScore) * 10000) / 100 : 0;

  const metric = stage?.passingCriteria?.metric || 'score_points';
  const thresholdValue = Number(stage?.passingCriteria?.minPassValue) || 0;

  let qualified = true;
  if (metric === 'correct_count') {
    qualified = correctCount >= thresholdValue;
  } else if (metric === 'percentage') {
    qualified = percentage >= thresholdValue;
  } else {
    qualified = score >= thresholdValue;
  }

  return {
    stageOrder: Number(stage?.stageOrder) || 1,
    title: stage?.title || `Stage ${stage?.stageOrder || 1}`,
    stageType: stage?.stageType || 'standard',
    status: qualified ? 'passed' : 'eliminated',
    qualified,
    score,
    maxScore,
    correctCount,
    totalCount,
    percentage,
    metric,
    thresholdValue,
    mcqScore,
    mcqMaxScore,
    mcqCorrect,
    mcqTotal,
    fillBlankScore,
    fillBlankMaxScore,
    fillBlankCorrect,
    fillBlankTotal,
    codingScore,
    codingMaxScore,
    codingCorrect,
    codingTotal,
    samplePassed,
    sampleTotal,
    hiddenPassed,
    hiddenTotal,
    evaluatedAt: new Date().toISOString(),
  };
}
