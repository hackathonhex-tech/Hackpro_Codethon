import { contestRepository } from './contests.repository.js';
import { questionBanksRepository } from '../question-banks/questionBanks.repository.js';
import { questionRepository } from '../questions/questions.repository.js';
import { sectionRepository } from '../sections/sections.repository.js';
import { questionsService } from '../questions/questions.service.js';

/**
 * Synchronize a contest/assessment drive with its attached Question Bank Pool:
 * - Updates section flags (MCQ / Fill in the Blanks / Coding) & per-user quotas
 * - Optionally prunes cloned bank questions removed from or replaced by the pool
 * - Scaffolds missing sections and clones missing pool questions idempotently
 */
export async function syncContestWithQuestionBank(contestOrId, { pruneRemoved = false } = {}) {
  const contest =
    typeof contestOrId === 'string'
      ? await contestRepository.findById(contestOrId)
      : contestOrId;
  if (!contest) return null;

  const cid = String(contest.id || contest._id);
  let bank = null;
  if (contest.questionBankId) {
    bank = await questionBanksRepository.findById(contest.questionBankId);
  }
  if (!bank && contest.questionBankCode) {
    bank = await questionBanksRepository.findByCode(contest.questionBankCode);
  }
  if (!bank) return contest;

  const mcqIds = bank.enableMcq ? (bank.mcqQuestionIds || []).map(String) : [];
  const fillIds = bank.enableFillBlank ? (bank.fillBlankQuestionIds || []).map(String) : [];
  const codingIds = bank.enableCoding !== false ? (bank.codingQuestionIds || []).map(String) : [];

  const enableMcq = Boolean(bank.enableMcq);
  const expectedMcqCount = mcqIds.length;
  const mcqQuestionsPerParticipant = enableMcq
    ? Math.max(1, Number(bank.mcqQuestionsPerParticipant) || expectedMcqCount || 1)
    : 0;

  const enableFillBlank = Boolean(bank.enableFillBlank);
  const expectedFillBlankCount = fillIds.length;
  const fillBlankQuestionsPerParticipant = enableFillBlank
    ? Math.max(1, Number(bank.fillBlankQuestionsPerParticipant) || expectedFillBlankCount || 1)
    : 0;

  const enableCoding = Boolean(bank.enableCoding);
  const expectedCodingCount = enableCoding
    ? Math.max(1, codingIds.length || 2)
    : 0;
  const questionsPerParticipant = enableCoding
    ? Math.max(1, Number(bank.questionsPerParticipant) || 2)
    : 0;

  const updatedContest = await contestRepository.update(cid, {
    questionBankId: String(bank.id || bank._id),
    questionBankCode: bank.code,
    enableMcq,
    expectedMcqCount,
    mcqQuestionsPerParticipant,
    enableFillBlank,
    expectedFillBlankCount,
    fillBlankQuestionsPerParticipant,
    enableCoding,
    expectedCodingCount,
    questionsPerParticipant,
    questionAllocationMethod: bank.questionAllocationMethod || contest.questionAllocationMethod || 'round_robin',
  });

  if (pruneRemoved) {
    const activeIds = new Set([...mcqIds, ...fillIds, ...codingIds]);
    const existingQuestions = await questionRepository.findByContest(cid);
    for (const eq of existingQuestions) {
      if (eq.sourceQuestionId && !activeIds.has(String(eq.sourceQuestionId))) {
        await questionRepository.delete(eq.id || eq._id);
      }
    }
  }

  const existingSections = await sectionRepository.findByContest(cid);
  let nextOrder = existingSections.reduce((max, s) => Math.max(max, (Number(s.order) || 0) + 1), 0);

  const ensureSection = async (sectionType, title, description) => {
    const found = existingSections.find((s) => s.sectionType === sectionType);
    if (found) return String(found.id || found._id);
    const created = await sectionRepository.create({
      contestId: cid,
      title,
      description,
      sectionType,
      order: nextOrder++,
      canRevisit: true,
    });
    existingSections.push(created);
    return String(created.id || created._id);
  };

  if (enableMcq && mcqIds.length > 0) {
    const mcqSectionId = await ensureSection(
      'mcq',
      'MCQ Assessment',
      'Multiple choice questions section'
    );
    await questionsService.assignQuestionsToContest(cid, mcqSectionId, mcqIds);
  }

  if (enableFillBlank && fillIds.length > 0) {
    const fillSectionId = await ensureSection(
      'fill_blank',
      'Fill in the Blanks',
      'Output prediction and image-based fill in the blanks section'
    );
    await questionsService.assignQuestionsToContest(cid, fillSectionId, fillIds);
  }

  if (enableCoding && codingIds.length > 0) {
    const codingSectionId = await ensureSection(
      'coding',
      'Coding Assessment',
      'Programming challenges section'
    );
    await questionsService.assignQuestionsToContest(cid, codingSectionId, codingIds);
  }

  return updatedContest || contest;
}
