import { questionRepository } from './questions.repository.js';
import { questionBanksRepository } from '../question-banks/questionBanks.repository.js';
import { questionStagesRepository } from '../question-stages/questionStages.repository.js';
import { contestRepository } from '../contests/contests.repository.js';
import { sectionRepository } from '../sections/sections.repository.js';
import { ApiError } from '../../utils/ApiError.js';
import { v4 as uuidv4 } from 'uuid';

export class QuestionsService {
  async getAllQuestions(options = {}) {
    const allQuestions = await questionRepository.find({});
    const allContests = await contestRepository.find({});
    const allSections = await sectionRepository.find({});

    const contestMap = new Map();
    for (const c of allContests) {
      contestMap.set(String(c.id || c._id), c);
    }

    const sectionMap = new Map();
    for (const s of allSections) {
      sectionMap.set(String(s.id || s._id), s);
    }

    let list = allQuestions.map((q) => {
      const cId = q.contestId ? String(q.contestId) : 'global_bank';
      const contest = cId !== 'global_bank' ? contestMap.get(cId) : null;
      const section = q.sectionId ? sectionMap.get(String(q.sectionId)) : null;

      return {
        ...q,
        contestId: cId,
        contestTitle: contest?.title || (cId === 'global_bank' ? 'Global Question Bank' : 'Unknown Contest'),
        contestBatchCode: contest?.batchCode || null,
        sectionTitle: section?.title || null,
      };
    });

    if (options.contestId && options.contestId !== 'all') {
      const targetCId = String(options.contestId);
      if (targetCId === 'global_bank') {
        list = list.filter((q) => !q.contestId || q.contestId === 'global_bank');
      } else {
        list = list.filter((q) => String(q.contestId) === targetCId);
      }
    }

    if (options.type && options.type !== 'all') {
      list = list.filter((q) => q.type === options.type);
    }

    if (options.search && options.search.trim()) {
      const qStr = options.search.trim().toLowerCase();
      list = list.filter(
        (q) =>
          (q.questionCode || '').toLowerCase().includes(qStr) ||
          (q.title || '').toLowerCase().includes(qStr) ||
          (q.statement || '').toLowerCase().includes(qStr) ||
          (q.contestTitle || '').toLowerCase().includes(qStr)
      );
    }

    list.sort((a, b) => {
      const cCmp = String(a.contestTitle || '').localeCompare(String(b.contestTitle || ''));
      if (cCmp !== 0) return cCmp;
      return (a.order || 0) - (b.order || 0);
    });

    return list;
  }

  async assignQuestionsToContest(contestId, sectionId, questionIds = [], options = {}) {
    const contest = await contestRepository.findById(contestId);
    if (!contest) throw ApiError.notFound('Target contest not found');

    const targetStageOrder =
      options?.stageOrder !== undefined && options?.stageOrder !== null
        ? Number(options.stageOrder)
        : null;

    let targetSectionId = sectionId ? String(sectionId).trim() : '';
    const contestSections = await sectionRepository.findByContest(contestId);

    if (targetSectionId) {
      const validSec = contestSections.find((s) => String(s.id || s._id) === targetSectionId);
      if (!validSec) {
        targetSectionId = '';
      }
    }

    if (!targetSectionId) {
      if (contestSections.length > 0) {
        targetSectionId = String(contestSections[0].id || contestSections[0]._id);
      } else {
        const createdSec = await sectionRepository.create({
          contestId,
          title: 'Coding Assessment',
          description: 'Questions assigned from Question Bank',
          order: 0,
          canRevisit: true,
        });
        targetSectionId = String(createdSec.id || createdSec._id);
      }
    }

    const existingTargetQuestions = await questionRepository.findByContest(contestId);
    const existingSourceSet = new Set();
    let maxOrder = 0;

    for (const eq of existingTargetQuestions) {
      const eqStageKey = eq.stageOrder != null ? String(eq.stageOrder) : 'root';
      const wantedStageKey = targetStageOrder != null ? String(targetStageOrder) : 'root';
      if (eqStageKey === wantedStageKey) {
        existingSourceSet.add(String(eq.id || eq._id));
        if (eq.sourceQuestionId) {
          existingSourceSet.add(String(eq.sourceQuestionId));
        }
      }
      if (typeof eq.order === 'number' && eq.order >= maxOrder) {
        maxOrder = eq.order + 1;
      }
    }

    const assignedQuestions = [];
    let skippedCount = 0;

    for (const rawQId of questionIds) {
      const qId = String(rawQId).trim();
      if (!qId) continue;

      const src = await questionRepository.findById(qId);
      if (!src) {
        skippedCount++;
        continue;
      }

      const rootSourceId = String(src.sourceQuestionId || src.id || src._id);
      if (existingSourceSet.has(String(src.id || src._id)) || existingSourceSet.has(rootSourceId)) {
        skippedCount++;
        continue;
      }

      let clonedMcqOptions = undefined;
      if (src.type === 'mcq' && Array.isArray(src.mcqOptions)) {
        clonedMcqOptions = src.mcqOptions.map((opt) => ({
          ...opt,
          id: uuidv4(),
        }));
      }

      let clonedFillBlankConfig = undefined;
      if (src.type === 'fill_blank' && src.fillBlankConfig) {
        clonedFillBlankConfig = {
          ...src.fillBlankConfig,
          acceptedAnswers: Array.isArray(src.fillBlankConfig.acceptedAnswers)
            ? [...src.fillBlankConfig.acceptedAnswers]
            : [],
        };
      }

      let clonedCodingConfig = undefined;
      if ((src.type === 'coding' || src.type === 'vibe_coding') && src.codingConfig) {
        clonedCodingConfig = {
          ...src.codingConfig,
          displayToggles: src.codingConfig.displayToggles ? { ...src.codingConfig.displayToggles } : undefined,
          allowedLanguages: Array.isArray(src.codingConfig.allowedLanguages)
            ? [...src.codingConfig.allowedLanguages]
            : ['python', 'javascript', 'cpp', 'java'],
          starterCode: src.codingConfig.starterCode ? { ...src.codingConfig.starterCode } : {},
          testCases: Array.isArray(src.codingConfig.testCases)
            ? src.codingConfig.testCases.map((tc) => ({
                ...tc,
                id: uuidv4(),
              }))
            : [],
        };
      }

      const created = await questionRepository.create({
        contestId,
        sectionId: targetSectionId,
        sourceQuestionId: rootSourceId,
        ...(targetStageOrder != null ? { stageOrder: targetStageOrder } : {}),
        type: src.type === 'vibe_coding' ? 'coding' : src.type,
        ...(src.type === 'vibe_coding' ? { originalType: 'vibe_coding' } : {}),
        ...(src.questionCode ? { questionCode: src.questionCode } : {}),
        title: src.title,
        statement: src.statement,
        marks: src.marks ?? 10,
        negativeMarks: src.negativeMarks ?? 0,
        order: maxOrder++,
        includeInRandomPool: src.includeInRandomPool !== false,
        ...(src.promptImageUrl ? { promptImageUrl: src.promptImageUrl } : {}),
        ...(src.type === 'mcq' ? { isMultiSelect: Boolean(src.isMultiSelect), mcqOptions: clonedMcqOptions || [] } : {}),
        ...(src.type === 'fill_blank' && clonedFillBlankConfig ? { fillBlankConfig: clonedFillBlankConfig } : {}),
        ...((src.type === 'coding' || src.type === 'vibe_coding') && clonedCodingConfig ? { codingConfig: clonedCodingConfig } : {}),
        ...(src.vivaConfig ? { vivaConfig: { ...src.vivaConfig, keywords: Array.isArray(src.vivaConfig.keywords) ? [...src.vivaConfig.keywords] : [] } } : {}),
      });

      existingSourceSet.add(rootSourceId);
      existingSourceSet.add(String(created.id || created._id));
      assignedQuestions.push(created);
    }

    return {
      assignedCount: assignedQuestions.length,
      skippedCount,
      sectionId: targetSectionId,
      assignedQuestions,
    };
  }

  async getQuestionsByContest(contestId, isStudent = false) {
    const list = await questionRepository.findByContest(contestId);
    if (!isStudent) return list;

    // Filter out secrets for students
    return list.map((q) => this.sanitizeForStudent(q));
  }

  async getQuestionById(id, isStudent = false) {
    const q = await questionRepository.findById(id);
    if (!q) throw ApiError.notFound('Question not found');
    if (!isStudent) return q;
    return this.sanitizeForStudent(q);
  }

  sanitizeForStudent(q) {
    if (q.type === 'mcq') {
      const rawOpts = q.mcqOptions || q.options || [];
      return {
        id: q.id,
        contestId: q.contestId,
        sectionId: q.sectionId,
        type: 'mcq',
        title: q.title,
        statement: q.statement,
        marks: q.marks,
        negativeMarks: q.negativeMarks,
        order: q.order,
        promptImageUrl: q.promptImageUrl || '',
        isMultiSelect: q.isMultiSelect,
        mcqOptions: rawOpts.map((opt, idx) => ({
          id: opt.id || String(idx),
          text: opt.text || opt.title || '',
        })),
      };
    }

    if (q.type === 'fill_blank') {
      const fcfg = q.fillBlankConfig || {};
      return {
        id: q.id,
        contestId: q.contestId,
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

    if (q.type === 'coding' || q.type === 'vibe_coding') {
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
        contestId: q.contestId,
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
        ...(q.vivaConfig?.enabled
          ? {
              vivaConfig: {
                enabled: true,
                prompt: q.vivaConfig.prompt || 'Explain your approach, logic, and edge cases handled.',
                maxDurationSeconds: Number(q.vivaConfig.maxDurationSeconds) || 90,
                codeWeightPercent: q.vivaConfig.codeWeightPercent ?? 70,
                vivaWeightPercent: q.vivaConfig.vivaWeightPercent ?? 30,
              },
            }
          : {}),
      };
    }

    return q;
  }

  async createQuestion(data) {
    const isGlobal = !data.contestId || data.contestId === 'global_bank';
    let cleanQuestionCode = data.questionCode ? String(data.questionCode).trim().toUpperCase() : undefined;
    if (isGlobal && cleanQuestionCode) {
      const dup = await questionRepository.findByCodeInGlobalBank(cleanQuestionCode);
      if (dup) {
        throw ApiError.conflict(`Question ID "${cleanQuestionCode}" already exists. Every question must have a unique ID.`);
      }
    }

    // Generate IDs for mcq options and test cases if missing
    let mcqOptions = data.mcqOptions;
    if (mcqOptions && Array.isArray(mcqOptions)) {
      mcqOptions = mcqOptions.map((opt) => ({
        ...opt,
        id: opt.id || uuidv4(),
      }));
    }

    let codingConfig = data.codingConfig;
    if (codingConfig && codingConfig.testCases) {
      codingConfig.testCases = codingConfig.testCases.map((tc) => ({
        ...tc,
        id: tc.id || uuidv4(),
      }));
    }

    return questionRepository.create({
      ...data,
      ...(cleanQuestionCode ? { questionCode: cleanQuestionCode } : {}),
      mcqOptions,
      codingConfig,
    });
  }

  async updateQuestion(id, updates) {
    const q = await questionRepository.findById(id);
    if (!q) throw ApiError.notFound('Question not found');

    const merged = { ...updates };
    if (updates.questionCode !== undefined) {
      const cleanCode = String(updates.questionCode || '').trim().toUpperCase();
      const isGlobal = !q.contestId || q.contestId === 'global_bank';
      if (isGlobal && cleanCode) {
        const dup = await questionRepository.findByCodeInGlobalBank(cleanCode);
        if (dup && String(dup.id || dup._id) !== String(id)) {
          throw ApiError.conflict(`Question ID "${cleanCode}" already exists. Every question must have a unique ID.`);
        }
      }
      merged.questionCode = cleanCode || undefined;
    }
    if (updates.codingConfig && q.codingConfig) {
      merged.codingConfig = {
        ...q.codingConfig,
        ...updates.codingConfig,
        starterCode: {
          ...(q.codingConfig.starterCode || {}),
          ...(updates.codingConfig.starterCode || {}),
        },
        displayToggles: {
          ...(q.codingConfig.displayToggles || {}),
          ...(updates.codingConfig.displayToggles || {}),
        },
      };
    }

    return questionRepository.update(id, merged);
  }

  async toggleFieldDisplay(id, toggleUpdates) {
    const q = await questionRepository.findById(id);
    if (!q) throw ApiError.notFound('Question not found');
    if ((q.type !== 'coding' && q.type !== 'vibe_coding') || !q.codingConfig) {
      throw ApiError.badRequest('Field toggles only apply to coding questions');
    }

    const currentToggles = q.codingConfig.displayToggles || {};
    const updatedCodingConfig = {
      ...q.codingConfig,
      displayToggles: {
        ...currentToggles,
        ...toggleUpdates,
      },
    };

    return questionRepository.update(id, { codingConfig: updatedCodingConfig });
  }

  async bulkImport(contestId, sectionId, questionsList) {
    const created = [];
    for (const q of questionsList) {
      const item = await this.createQuestion({
        ...q,
        contestId,
        sectionId,
      });
      created.push(item);
    }
    return created;
  }

  async deleteQuestion(id) {
    const q = await questionRepository.findById(id);
    if (!q) {
      throw ApiError.notFound('Question not found');
    }
    const targetId = String(q.id || q._id || id);
    const deleted = await questionRepository.delete(targetId);

    // Keep saved Question Bank pools clean without blocking deletion if a stale bank fails
    try {
      const banks = await questionBanksRepository.find({});
      for (const bank of banks || []) {
        const mcqIds = Array.isArray(bank.mcqQuestionIds) ? bank.mcqQuestionIds.map(String) : [];
        const fillIds = Array.isArray(bank.fillBlankQuestionIds) ? bank.fillBlankQuestionIds.map(String) : [];
        const codingIds = Array.isArray(bank.codingQuestionIds) ? bank.codingQuestionIds.map(String) : [];

        const nextMcq = mcqIds.filter((qid) => qid !== targetId);
        const nextFill = fillIds.filter((qid) => qid !== targetId);
        const nextCoding = codingIds.filter((qid) => qid !== targetId);

        if (
          nextMcq.length !== mcqIds.length ||
          nextFill.length !== fillIds.length ||
          nextCoding.length !== codingIds.length
        ) {
          const bankId = bank.id || bank._id;
          await questionBanksRepository.update(bankId, {
            mcqQuestionIds: nextMcq,
            fillBlankQuestionIds: nextFill,
            codingQuestionIds: nextCoding,
          }).catch(() => {});
        }
      }
    } catch {
      // Non-fatal cleanup error; primary question record is already deleted
    }

    // Also clean deleted question references from reusable Question Stages (non-fatal)
    try {
      const allStages = await questionStagesRepository.find({});
      for (const st of allStages || []) {
        const sMcq = Array.isArray(st.mcqQuestionIds) ? st.mcqQuestionIds.map(String) : [];
        const sFill = Array.isArray(st.fillBlankQuestionIds) ? st.fillBlankQuestionIds.map(String) : [];
        const sCod = Array.isArray(st.codingQuestionIds) ? st.codingQuestionIds.map(String) : [];
        const sVibe = Array.isArray(st.vibeCodingQuestionIds) ? st.vibeCodingQuestionIds.map(String) : [];

        const nMcq = sMcq.filter((qid) => qid !== targetId);
        const nFill = sFill.filter((qid) => qid !== targetId);
        const nCod = sCod.filter((qid) => qid !== targetId);
        const nVibe = sVibe.filter((qid) => qid !== targetId);

        if (
          nMcq.length !== sMcq.length ||
          nFill.length !== sFill.length ||
          nCod.length !== sCod.length ||
          nVibe.length !== sVibe.length
        ) {
          await questionStagesRepository.update(st.id || st._id, {
            mcqQuestionIds: nMcq,
            fillBlankQuestionIds: nFill,
            codingQuestionIds: nCod,
            vibeCodingQuestionIds: nVibe,
          }).catch(() => {});
        }
      }
    } catch {
      // Non-fatal cleanup error; primary question record is already deleted
    }

    return deleted;
  }
}

export const questionsService = new QuestionsService();
