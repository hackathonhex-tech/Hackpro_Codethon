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
    title: q.title,
    statement: toggles.showStatement !== false ? q.statement : '',
    marks: q.marks,
    negativeMarks: q.negativeMarks,
    order: q.order,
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
