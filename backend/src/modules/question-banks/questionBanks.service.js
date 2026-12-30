import { questionBanksRepository } from './questionBanks.repository.js';
import { questionStagesRepository } from '../question-stages/questionStages.repository.js';
import { questionRepository } from '../questions/questions.repository.js';
import { contestRepository } from '../contests/contests.repository.js';
import { syncContestWithQuestionBank } from '../contests/contestBankSync.js';
import { ApiError } from '../../utils/ApiError.js';

async function normalizeStagesPayload(rawStages = []) {
  const sorted = (Array.isArray(rawStages) ? rawStages : [])
    .slice()
    .sort((a, b) => (Number(a?.stageOrder) || 0) - (Number(b?.stageOrder) || 0));

  const resolved = [];
  for (let idx = 0; idx < sorted.length; idx++) {
    let st = sorted[idx];
    let linkedStage = null;
    if (st?.stageId) {
      linkedStage = await questionStagesRepository.findById(st.stageId);
      if (!linkedStage) {
        throw ApiError.badRequest(`Stage ${idx + 1}: referenced Question Stage ID "${st.stageId}" was not found.`);
      }
    } else if (st?.stageCode) {
      linkedStage = await questionStagesRepository.findByCode(st.stageCode);
      if (!linkedStage) {
        throw ApiError.badRequest(`Stage ${idx + 1}: Question Stage code "${st.stageCode}" was not found.`);
      }
    }

    const src = linkedStage || st;
    const enableMcq = Boolean(src?.enableMcq);
    const mcqIds = enableMcq ? Array.from(new Set((src?.mcqQuestionIds || []).map(String))) : [];
    const enableFillBlank = Boolean(src?.enableFillBlank);
    const fillIds = enableFillBlank ? Array.from(new Set((src?.fillBlankQuestionIds || []).map(String))) : [];

    const enableCodingBase = Boolean(src?.enableCoding);
    const baseCodingIds = enableCodingBase ? (src?.codingQuestionIds || []).map(String) : [];
    const enableVibeCoding = Boolean(src?.enableVibeCoding);
    const vibeIds = enableVibeCoding ? (src?.vibeCodingQuestionIds || []).map(String) : [];

    const enableCoding = enableCodingBase || enableVibeCoding;
    const codingIds = Array.from(new Set([...baseCodingIds, ...vibeIds]));

    const metric = ['score_points', 'correct_count', 'percentage'].includes(st?.passingCriteria?.metric)
      ? st.passingCriteria.metric
      : 'score_points';

    const rawStageType =
      enableVibeCoding || src?.stageType === 'vibe_debug' ? 'vibe_debug' : 'standard';
    const rawVibe = src?.vibeConfig || st?.vibeConfig || {};
    const primaryProvider = ['auto', 'openai', 'gemini', 'groq'].includes(rawVibe?.primaryProvider)
      ? rawVibe.primaryProvider
      : 'auto';

    resolved.push({
      stageOrder: idx + 1,
      ...(linkedStage ? { stageId: String(linkedStage.id || linkedStage._id), stageCode: linkedStage.stageCode } : {}),
      title: String(linkedStage?.name || st?.title || `Stage ${idx + 1}`).trim(),
      stageType: rawStageType,
      durationMinutes: Math.max(1, Number(linkedStage?.durationMinutes ?? st?.durationMinutes) || 30),
      nextStageWaitSeconds:
        st?.nextStageWaitSeconds !== undefined
          ? Math.min(3600, Math.max(0, Number(st.nextStageWaitSeconds) || 0))
          : linkedStage?.nextStageWaitSeconds !== undefined
          ? Math.min(3600, Math.max(0, Number(linkedStage.nextStageWaitSeconds) || 0))
          : 30,
      passingCriteria: {
        metric,
        minPassValue: Math.max(0, Number(st?.passingCriteria?.minPassValue) || 0),
      },
      ...(rawStageType === 'vibe_debug'
        ? {
            vibeConfig: {
              maxPromptsPerQuestion: Math.min(30, Math.max(1, Number(rawVibe?.maxPromptsPerQuestion) || 8)),
              promptCooldownSeconds: Math.min(60, Math.max(0, Number(rawVibe?.promptCooldownSeconds ?? 8))),
              debugBugCount: Math.min(5, Math.max(1, Number(rawVibe?.debugBugCount) || 2)),
              primaryProvider,
            },
          }
        : {}),
      enableMcq,
      mcqQuestionsPerParticipant: enableMcq
        ? Math.max(1, Number(src?.mcqQuestionsPerParticipant) || mcqIds.length || 1)
        : 0,
      mcqQuestionIds: mcqIds,
      enableFillBlank,
      fillBlankQuestionsPerParticipant: enableFillBlank
        ? Math.max(1, Number(src?.fillBlankQuestionsPerParticipant) || fillIds.length || 1)
        : 0,
      fillBlankQuestionIds: fillIds,
      enableCoding,
      questionsPerParticipant: enableCoding
        ? Math.max(
            1,
            (enableCodingBase ? Number(src?.questionsPerParticipant) || baseCodingIds.length : 0) +
              (enableVibeCoding ? Number(src?.vibeCodingQuestionsPerParticipant) || vibeIds.length : 0) ||
              codingIds.length ||
              1
          )
        : 0,
      codingQuestionIds: codingIds,
      enableVibeCoding,
      vibeCodingQuestionsPerParticipant: enableVibeCoding
        ? Math.max(1, Number(src?.vibeCodingQuestionsPerParticipant) || vibeIds.length || 1)
        : 0,
      vibeCodingQuestionIds: vibeIds,
    });
  }

  return resolved;
}

export class QuestionBanksService {
  async getAll() {
    const [banks, allQuestions] = await Promise.all([
      questionBanksRepository.find({}),
      questionRepository.find({}),
    ]);
    const qMap = new Map();
    for (const q of allQuestions) {
      qMap.set(String(q.id || q._id), q);
    }

    return banks
      .map((bank) => {
        const resolveList = (ids = []) =>
          (Array.isArray(ids) ? ids : [])
            .map((id) => qMap.get(String(id)))
            .filter(Boolean)
            .map((q) => ({ id: String(q.id || q._id), title: q.title, type: q.type, marks: q.marks }));

        const isChained = bank.assessmentMode === 'chained' && Array.isArray(bank.stages) && bank.stages.length > 0;
        const stagesSummary = isChained
          ? bank.stages.map((st) => {
              const sMcq = resolveList(st.mcqQuestionIds);
              const sFill = resolveList(st.fillBlankQuestionIds);
              const sCod = resolveList(st.codingQuestionIds);
              return {
                ...st,
                mcqCount: sMcq.length,
                fillBlankCount: sFill.length,
                codingCount: sCod.length,
                totalQuestions: sMcq.length + sFill.length + sCod.length,
              };
            })
          : [];

        const rootMcqIds = isChained
          ? Array.from(new Set(bank.stages.flatMap((s) => s.mcqQuestionIds || []).map(String)))
          : bank.mcqQuestionIds;
        const rootFillIds = isChained
          ? Array.from(new Set(bank.stages.flatMap((s) => s.fillBlankQuestionIds || []).map(String)))
          : bank.fillBlankQuestionIds;
        const rootCodingIds = isChained
          ? Array.from(new Set(bank.stages.flatMap((s) => s.codingQuestionIds || []).map(String)))
          : bank.codingQuestionIds;

        const mcqQuestions = resolveList(rootMcqIds);
        const fillBlankQuestions = resolveList(rootFillIds);
        const codingQuestions = resolveList(rootCodingIds);
        const totalDurationMinutes = isChained
          ? stagesSummary.reduce((sum, s) => sum + (Number(s.durationMinutes) || 0), 0)
          : undefined;

        return {
          ...bank,
          id: String(bank.id || bank._id),
          assessmentMode: isChained ? 'chained' : 'standard',
          stages: stagesSummary,
          totalDurationMinutes,
          mcqCount: mcqQuestions.length,
          fillBlankCount: fillBlankQuestions.length,
          codingCount: codingQuestions.length,
          totalQuestions: mcqQuestions.length + fillBlankQuestions.length + codingQuestions.length,
          mcqQuestions,
          fillBlankQuestions,
          codingQuestions,
        };
      })
      .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
  }

  async getById(id) {
    const bank = await questionBanksRepository.findById(id);
    if (!bank) throw ApiError.notFound('Question bank not found');
    return bank;
  }

  async getByCode(code) {
    const bank = await questionBanksRepository.findByCode(code);
    if (!bank) throw ApiError.notFound(`Question bank with code "${code}" not found`);
    return bank;
  }

  async create(data) {
    const cleanCode = String(data.code || '').trim().toUpperCase();
    const existing = await questionBanksRepository.findByCode(cleanCode);
    if (existing) {
      throw ApiError.conflict(`Question bank code "${cleanCode}" already exists`);
    }

    const now = new Date().toISOString();
    const isChained = data.assessmentMode === 'chained';

    if (isChained) {
      const stages = await normalizeStagesPayload(data.stages);
      if (stages.length < 2) {
        throw ApiError.badRequest('A Chained Assessment Question Bank requires at least 2 stages.');
      }
      for (const st of stages) {
        const count = st.mcqQuestionIds.length + st.fillBlankQuestionIds.length + st.codingQuestionIds.length;
        if (count === 0) {
          throw ApiError.badRequest(`Stage ${st.stageOrder} (${st.title}) must include at least 1 question.`);
        }
      }

      const mcqIds = Array.from(new Set(stages.flatMap((s) => s.mcqQuestionIds)));
      const fillIds = Array.from(new Set(stages.flatMap((s) => s.fillBlankQuestionIds)));
      const codingIds = Array.from(new Set(stages.flatMap((s) => s.codingQuestionIds)));

      return questionBanksRepository.create({
        code: cleanCode,
        name: data.name.trim(),
        description: data.description || '',
        assessmentMode: 'chained',
        stages,
        enableMcq: mcqIds.length > 0,
        mcqQuestionsPerParticipant: stages.reduce((sum, s) => sum + (s.enableMcq ? s.mcqQuestionsPerParticipant : 0), 0),
        mcqQuestionIds: mcqIds,
        enableFillBlank: fillIds.length > 0,
        fillBlankQuestionsPerParticipant: stages.reduce((sum, s) => sum + (s.enableFillBlank ? s.fillBlankQuestionsPerParticipant : 0), 0),
        fillBlankQuestionIds: fillIds,
        enableCoding: codingIds.length > 0,
        questionsPerParticipant: stages.reduce((sum, s) => sum + (s.enableCoding ? s.questionsPerParticipant : 0), 0),
        codingQuestionIds: codingIds,
        questionAllocationMethod: data.questionAllocationMethod || 'round_robin',
        createdAt: now,
        updatedAt: now,
      });
    }

    const mcqIds = data.enableMcq ? Array.from(new Set((data.mcqQuestionIds || []).map(String))) : [];
    const fillIds = data.enableFillBlank ? Array.from(new Set((data.fillBlankQuestionIds || []).map(String))) : [];
    const codingIds = data.enableCoding ? Array.from(new Set((data.codingQuestionIds || []).map(String))) : [];

    return questionBanksRepository.create({
      code: cleanCode,
      name: data.name.trim(),
      description: data.description || '',
      assessmentMode: 'standard',
      stages: [],
      enableMcq: Boolean(data.enableMcq),
      mcqQuestionsPerParticipant: data.enableMcq
        ? Math.max(1, Number(data.mcqQuestionsPerParticipant) || mcqIds.length || 1)
        : 0,
      mcqQuestionIds: mcqIds,
      enableFillBlank: Boolean(data.enableFillBlank),
      fillBlankQuestionsPerParticipant: data.enableFillBlank
        ? Math.max(1, Number(data.fillBlankQuestionsPerParticipant) || fillIds.length || 1)
        : 0,
      fillBlankQuestionIds: fillIds,
      enableCoding: data.enableCoding !== false,
      questionsPerParticipant:
        data.enableCoding !== false
          ? Math.max(1, Number(data.questionsPerParticipant) || codingIds.length || 1)
          : 0,
      codingQuestionIds: codingIds,
      questionAllocationMethod: data.questionAllocationMethod || 'round_robin',
      createdAt: now,
      updatedAt: now,
    });
  }

  async update(id, data) {
    const existing = await questionBanksRepository.findById(id);
    if (!existing) throw ApiError.notFound('Question bank not found');

    const cleanUpdates = { ...data, updatedAt: new Date().toISOString() };
    if (data.code) {
      const cleanCode = String(data.code).trim().toUpperCase();
      const dup = await questionBanksRepository.findByCode(cleanCode);
      if (dup && String(dup.id || dup._id) !== String(id)) {
        throw ApiError.conflict(`Question bank code "${cleanCode}" already exists`);
      }
      cleanUpdates.code = cleanCode;
    }

    const nextMode = data.assessmentMode || existing.assessmentMode || 'standard';
    if (nextMode === 'chained' && (data.stages || data.assessmentMode === 'chained')) {
      const stages = await normalizeStagesPayload(data.stages || existing.stages || []);
      if (stages.length < 2) {
        throw ApiError.badRequest('A Chained Assessment Question Bank requires at least 2 stages.');
      }
      for (const st of stages) {
        const count = st.mcqQuestionIds.length + st.fillBlankQuestionIds.length + st.codingQuestionIds.length;
        if (count === 0) {
          throw ApiError.badRequest(`Stage ${st.stageOrder} (${st.title}) must include at least 1 question.`);
        }
      }
      const mcqIds = Array.from(new Set(stages.flatMap((s) => s.mcqQuestionIds)));
      const fillIds = Array.from(new Set(stages.flatMap((s) => s.fillBlankQuestionIds)));
      const codingIds = Array.from(new Set(stages.flatMap((s) => s.codingQuestionIds)));
      cleanUpdates.assessmentMode = 'chained';
      cleanUpdates.stages = stages;
      cleanUpdates.enableMcq = mcqIds.length > 0;
      cleanUpdates.mcqQuestionsPerParticipant = stages.reduce((sum, s) => sum + (s.enableMcq ? s.mcqQuestionsPerParticipant : 0), 0);
      cleanUpdates.mcqQuestionIds = mcqIds;
      cleanUpdates.enableFillBlank = fillIds.length > 0;
      cleanUpdates.fillBlankQuestionsPerParticipant = stages.reduce((sum, s) => sum + (s.enableFillBlank ? s.fillBlankQuestionsPerParticipant : 0), 0);
      cleanUpdates.fillBlankQuestionIds = fillIds;
      cleanUpdates.enableCoding = codingIds.length > 0;
      cleanUpdates.questionsPerParticipant = stages.reduce((sum, s) => sum + (s.enableCoding ? s.questionsPerParticipant : 0), 0);
      cleanUpdates.codingQuestionIds = codingIds;
    }

    const updatedBank = await questionBanksRepository.update(id, cleanUpdates);

    // Propagate pool updates (new/removed questions or quotas) to any linked contests/drives
    const allContests = await contestRepository.find({});
    const targetBankId = String(id);
    const targetBankCode = String(updatedBank?.code || existing.code || '').trim().toUpperCase();
    for (const c of allContests) {
      const cBankId = c.questionBankId ? String(c.questionBankId) : '';
      const cBankCode = c.questionBankCode ? String(c.questionBankCode).trim().toUpperCase() : '';
      if (cBankId === targetBankId || (targetBankCode && cBankCode === targetBankCode)) {
        await syncContestWithQuestionBank(c, { pruneRemoved: true });
      }
    }

    return updatedBank;
  }

  async delete(id) {
    const existing = await questionBanksRepository.findById(id);
    if (!existing) throw ApiError.notFound('Question bank not found');
    return questionBanksRepository.delete(id);
  }
}

export const questionBanksService = new QuestionBanksService();
