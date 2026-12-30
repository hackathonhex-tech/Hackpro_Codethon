import { questionStagesRepository } from './questionStages.repository.js';
import { questionRepository } from '../questions/questions.repository.js';
import { ApiError } from '../../utils/ApiError.js';

function normalizeStageData(data, existing = {}) {
  const enableMcq = data.enableMcq !== undefined ? Boolean(data.enableMcq) : Boolean(existing.enableMcq);
  const mcqQuestionIds = enableMcq
    ? Array.from(new Set((data.mcqQuestionIds ?? existing.mcqQuestionIds ?? []).map(String).filter(Boolean)))
    : [];

  const enableFillBlank =
    data.enableFillBlank !== undefined ? Boolean(data.enableFillBlank) : Boolean(existing.enableFillBlank);
  const fillBlankQuestionIds = enableFillBlank
    ? Array.from(
        new Set((data.fillBlankQuestionIds ?? existing.fillBlankQuestionIds ?? []).map(String).filter(Boolean))
      )
    : [];

  const enableCoding =
    data.enableCoding !== undefined ? Boolean(data.enableCoding) : Boolean(existing.enableCoding);
  const codingQuestionIds = enableCoding
    ? Array.from(new Set((data.codingQuestionIds ?? existing.codingQuestionIds ?? []).map(String).filter(Boolean)))
    : [];

  const enableVibeCoding =
    data.enableVibeCoding !== undefined ? Boolean(data.enableVibeCoding) : Boolean(existing.enableVibeCoding);
  const vibeCodingQuestionIds = enableVibeCoding
    ? Array.from(
        new Set((data.vibeCodingQuestionIds ?? existing.vibeCodingQuestionIds ?? []).map(String).filter(Boolean))
      )
    : [];

  const rawVibe = data.vibeConfig ?? existing.vibeConfig ?? {};
  const primaryProvider = ['auto', 'openai', 'gemini', 'groq'].includes(rawVibe?.primaryProvider)
    ? rawVibe.primaryProvider
    : 'auto';

  return {
    stageCode: String(data.stageCode ?? existing.stageCode ?? '').trim().toUpperCase(),
    name: String(data.name ?? existing.name ?? '').trim(),
    description: String(data.description ?? existing.description ?? '').trim(),
    durationMinutes: Math.max(1, Number(data.durationMinutes ?? existing.durationMinutes ?? 30)),
    nextStageWaitSeconds: Math.min(
      3600,
      Math.max(0, Number(data.nextStageWaitSeconds ?? existing.nextStageWaitSeconds ?? 30))
    ),
    enableMcq,
    mcqQuestionsPerParticipant: enableMcq
      ? Math.max(1, Number(data.mcqQuestionsPerParticipant ?? existing.mcqQuestionsPerParticipant) || mcqQuestionIds.length || 1)
      : 0,
    mcqQuestionIds,
    enableFillBlank,
    fillBlankQuestionsPerParticipant: enableFillBlank
      ? Math.max(
          1,
          Number(data.fillBlankQuestionsPerParticipant ?? existing.fillBlankQuestionsPerParticipant) ||
            fillBlankQuestionIds.length ||
            1
        )
      : 0,
    fillBlankQuestionIds,
    enableCoding,
    questionsPerParticipant: enableCoding
      ? Math.max(1, Number(data.questionsPerParticipant ?? existing.questionsPerParticipant) || codingQuestionIds.length || 1)
      : 0,
    codingQuestionIds,
    enableVibeCoding,
    vibeCodingQuestionsPerParticipant: enableVibeCoding
      ? Math.max(
          1,
          Number(data.vibeCodingQuestionsPerParticipant ?? existing.vibeCodingQuestionsPerParticipant) ||
            vibeCodingQuestionIds.length ||
            1
        )
      : 0,
    vibeCodingQuestionIds,
    ...(enableVibeCoding
      ? {
          vibeConfig: {
            maxPromptsPerQuestion: Math.min(30, Math.max(1, Number(rawVibe?.maxPromptsPerQuestion) || 8)),
            promptCooldownSeconds: Math.min(60, Math.max(0, Number(rawVibe?.promptCooldownSeconds ?? 8))),
            debugBugCount: Math.min(5, Math.max(1, Number(rawVibe?.debugBugCount) || 2)),
            primaryProvider,
          },
        }
      : { vibeConfig: undefined }),
  };
}

export class QuestionStagesService {
  async getAll() {
    const [stages, allQuestions] = await Promise.all([
      questionStagesRepository.find({}),
      questionRepository.find({}),
    ]);

    const qMap = new Map();
    for (const q of allQuestions) {
      qMap.set(String(q.id || q._id), q);
    }

    const resolveList = (ids = []) =>
      (Array.isArray(ids) ? ids : [])
        .map((id) => qMap.get(String(id)))
        .filter(Boolean)
        .map((q) => ({
          id: String(q.id || q._id),
          questionCode: q.questionCode || null,
          title: q.title,
          type: q.type,
          marks: q.marks,
        }));

    return stages
      .map((st) => {
        const mcqQuestions = resolveList(st.mcqQuestionIds);
        const fillBlankQuestions = resolveList(st.fillBlankQuestionIds);
        const codingQuestions = resolveList(st.codingQuestionIds);
        const vibeCodingQuestions = resolveList(st.vibeCodingQuestionIds);
        const totalMarks =
          mcqQuestions.reduce((s, q) => s + (Number(q.marks) || 0), 0) +
          fillBlankQuestions.reduce((s, q) => s + (Number(q.marks) || 0), 0) +
          codingQuestions.reduce((s, q) => s + (Number(q.marks) || 0), 0) +
          vibeCodingQuestions.reduce((s, q) => s + (Number(q.marks) || 0), 0);

        return {
          ...st,
          id: String(st.id || st._id),
          mcqCount: mcqQuestions.length,
          fillBlankCount: fillBlankQuestions.length,
          codingCount: codingQuestions.length,
          vibeCodingCount: vibeCodingQuestions.length,
          totalQuestions:
            mcqQuestions.length + fillBlankQuestions.length + codingQuestions.length + vibeCodingQuestions.length,
          totalMarks,
          mcqQuestions,
          fillBlankQuestions,
          codingQuestions,
          vibeCodingQuestions,
        };
      })
      .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
  }

  async getById(id) {
    const st = await questionStagesRepository.findById(id);
    if (!st) throw ApiError.notFound('Question stage not found');
    return st;
  }

  async getByCode(code) {
    const st = await questionStagesRepository.findByCode(code);
    if (!st) throw ApiError.notFound(`Question stage "${code}" not found`);
    return st;
  }

  async create(data) {
    const cleanCode = String(data.stageCode || '').trim().toUpperCase();
    const dup = await questionStagesRepository.findByCode(cleanCode);
    if (dup) {
      throw ApiError.conflict(`Stage code "${cleanCode}" already exists. Every stage must have a unique code.`);
    }

    const normalized = normalizeStageData({ ...data, stageCode: cleanCode });
    const count =
      normalized.mcqQuestionIds.length +
      normalized.fillBlankQuestionIds.length +
      normalized.codingQuestionIds.length +
      normalized.vibeCodingQuestionIds.length;
    if (count === 0) {
      throw ApiError.badRequest('Assign at least one question to this stage.');
    }

    const now = new Date().toISOString();
    return questionStagesRepository.create({
      ...normalized,
      createdAt: now,
      updatedAt: now,
    });
  }

  async update(id, data) {
    const existing = await questionStagesRepository.findById(id);
    if (!existing) throw ApiError.notFound('Question stage not found');

    if (data.stageCode) {
      const cleanCode = String(data.stageCode).trim().toUpperCase();
      const dup = await questionStagesRepository.findByCode(cleanCode);
      if (dup && String(dup.id || dup._id) !== String(id)) {
        throw ApiError.conflict(`Stage code "${cleanCode}" already exists. Every stage must have a unique code.`);
      }
    }

    const normalized = normalizeStageData(data, existing);
    const count =
      normalized.mcqQuestionIds.length +
      normalized.fillBlankQuestionIds.length +
      normalized.codingQuestionIds.length +
      normalized.vibeCodingQuestionIds.length;
    if (count === 0) {
      throw ApiError.badRequest('Assign at least one question to this stage.');
    }

    return questionStagesRepository.update(id, {
      ...normalized,
      updatedAt: new Date().toISOString(),
    });
  }

  async delete(id) {
    const existing = await questionStagesRepository.findById(id);
    if (!existing) throw ApiError.notFound('Question stage not found');
    return questionStagesRepository.delete(id);
  }
}

export const questionStagesService = new QuestionStagesService();
