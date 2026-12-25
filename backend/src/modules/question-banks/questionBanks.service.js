import { questionBanksRepository } from './questionBanks.repository.js';
import { questionRepository } from '../questions/questions.repository.js';
import { contestRepository } from '../contests/contests.repository.js';
import { syncContestWithQuestionBank } from '../contests/contestBankSync.js';
import { ApiError } from '../../utils/ApiError.js';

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

        const mcqQuestions = resolveList(bank.mcqQuestionIds);
        const fillBlankQuestions = resolveList(bank.fillBlankQuestionIds);
        const codingQuestions = resolveList(bank.codingQuestionIds);

        return {
          ...bank,
          id: String(bank.id || bank._id),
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
    const mcqIds = data.enableMcq ? Array.from(new Set((data.mcqQuestionIds || []).map(String))) : [];
    const fillIds = data.enableFillBlank ? Array.from(new Set((data.fillBlankQuestionIds || []).map(String))) : [];
    const codingIds = data.enableCoding ? Array.from(new Set((data.codingQuestionIds || []).map(String))) : [];

    return questionBanksRepository.create({
      code: cleanCode,
      name: data.name.trim(),
      description: data.description || '',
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
