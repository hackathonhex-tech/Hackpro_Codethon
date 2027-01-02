import { contestRepository } from './contests.repository.js';
import { questionBanksRepository } from '../question-banks/questionBanks.repository.js';
import { questionStagesRepository } from '../question-stages/questionStages.repository.js';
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

  const isChainedBank =
    bank.assessmentMode === 'chained' &&
    Array.isArray(bank.stages) &&
    bank.stages.length > 0;

  if (isChainedBank) {
    const stages = bank.stages
      .slice()
      .sort((a, b) => (Number(a.stageOrder) || 0) - (Number(b.stageOrder) || 0));

    const stageActiveKeys = new Set();
    for (const st of stages) {
      const sOrder = Number(st.stageOrder) || 1;
      if (st.enableMcq) (st.mcqQuestionIds || []).forEach((id) => stageActiveKeys.add(`${sOrder}:${id}`));
      if (st.enableFillBlank) (st.fillBlankQuestionIds || []).forEach((id) => stageActiveKeys.add(`${sOrder}:${id}`));
      if (st.enableCoding) (st.codingQuestionIds || []).forEach((id) => stageActiveKeys.add(`${sOrder}:${id}`));
    }

    const totalStageDuration = stages.reduce((sum, s) => sum + (Math.max(1, Number(s.durationMinutes) || 30)), 0);
    const allMcqIds = Array.from(new Set(stages.flatMap((s) => (s.enableMcq ? s.mcqQuestionIds || [] : []))));
    const allFillIds = Array.from(new Set(stages.flatMap((s) => (s.enableFillBlank ? s.fillBlankQuestionIds || [] : []))));
    const allCodingIds = Array.from(new Set(stages.flatMap((s) => (s.enableCoding ? s.codingQuestionIds || [] : []))));

    const updatedContest = await contestRepository.update(cid, {
      questionBankId: String(bank.id || bank._id),
      questionBankCode: bank.code,
      assessmentMode: 'chained',
      stages,
      durationMinutes: totalStageDuration || contest.durationMinutes,
      enableMcq: allMcqIds.length > 0,
      expectedMcqCount: allMcqIds.length,
      mcqQuestionsPerParticipant: stages.reduce((sum, s) => sum + (s.enableMcq ? Number(s.mcqQuestionsPerParticipant) || 0 : 0), 0),
      enableFillBlank: allFillIds.length > 0,
      expectedFillBlankCount: allFillIds.length,
      fillBlankQuestionsPerParticipant: stages.reduce((sum, s) => sum + (s.enableFillBlank ? Number(s.fillBlankQuestionsPerParticipant) || 0 : 0), 0),
      enableCoding: allCodingIds.length > 0,
      expectedCodingCount: allCodingIds.length,
      questionsPerParticipant: stages.reduce((sum, s) => sum + (s.enableCoding ? Number(s.questionsPerParticipant) || 0 : 0), 0),
      questionAllocationMethod: bank.questionAllocationMethod || contest.questionAllocationMethod || 'round_robin',
    });

    if (pruneRemoved) {
      const existingQuestions = await questionRepository.findByContest(cid);
      for (const eq of existingQuestions) {
        const key = `${eq.stageOrder || 'root'}:${eq.sourceQuestionId || ''}`;
        if (eq.sourceQuestionId && !stageActiveKeys.has(key)) {
          await questionRepository.delete(eq.id || eq._id);
        }
      }
    }

    const existingSections = await sectionRepository.findByContest(cid);
    let nextOrder = existingSections.reduce((max, s) => Math.max(max, (Number(s.order) || 0) + 1), 0);

    const ensureStageSection = async (stage, sectionType, title, description) => {
      const sOrder = Number(stage.stageOrder);
      const found = existingSections.find(
        (s) => s.sectionType === sectionType && Number(s.stageOrder) === sOrder
      );
      if (found) return String(found.id || found._id);
      const created = await sectionRepository.create({
        contestId: cid,
        stageOrder: sOrder,
        stageTitle: stage.title,
        stageType: stage.stageType || 'standard',
        title,
        description,
        sectionType,
        order: nextOrder++,
        canRevisit: true,
      });
      existingSections.push(created);
      return String(created.id || created._id);
    };

    for (const st of stages) {
      const sOrder = Number(st.stageOrder);
      const mcqIds = st.enableMcq ? (st.mcqQuestionIds || []).map(String) : [];
      const fillIds = st.enableFillBlank ? (st.fillBlankQuestionIds || []).map(String) : [];
      const codingIds = st.enableCoding ? (st.codingQuestionIds || []).map(String) : [];
      const vibeIdSet = new Set(
        st.enableVibeCoding && Array.isArray(st.vibeCodingQuestionIds)
          ? st.vibeCodingQuestionIds.map(String)
          : []
      );
      const normalCodingIds = codingIds.filter((qid) => !vibeIdSet.has(qid));
      const vibeCodingIds = codingIds.filter((qid) => vibeIdSet.has(qid));

      if (st.enableMcq && mcqIds.length > 0) {
        const secId = await ensureStageSection(st, 'mcq', 'MCQ Assessment', `${st.title} — Multiple choice`);
        await questionsService.assignQuestionsToContest(cid, secId, mcqIds, { stageOrder: sOrder });
      }
      if (st.enableFillBlank && fillIds.length > 0) {
        const secId = await ensureStageSection(st, 'fill_blank', 'Fill in the Blanks', `${st.title} — Output / Fill in`);
        await questionsService.assignQuestionsToContest(cid, secId, fillIds, { stageOrder: sOrder });
      }
      if (normalCodingIds.length > 0) {
        const secId = await ensureStageSection(
          st,
          'coding',
          'Coding Assessment',
          `${st.title} — Programming challenges`
        );
        await questionsService.assignQuestionsToContest(cid, secId, normalCodingIds, { stageOrder: sOrder });
      }
      if (vibeCodingIds.length > 0) {
        const secId = await ensureStageSection(
          st,
          'vibe_coding',
          'Vibe Coding & Debug',
          `${st.title} — AI Vibe Coding & Debug`
        );
        await questionsService.assignQuestionsToContest(cid, secId, vibeCodingIds, { stageOrder: sOrder });
      }
    }

    return updatedContest;
  }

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
    assessmentMode: 'standard',
    stages: [],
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

/**
 * Synchronize a standalone Contest with a reusable Question Stage (no chained assessment required).
 */
export async function syncContestWithQuestionStage(contestOrId, { pruneRemoved = false } = {}) {
  const contest =
    typeof contestOrId === 'string'
      ? await contestRepository.findById(contestOrId)
      : contestOrId;
  if (!contest) return null;

  const cid = String(contest.id || contest._id);
  let stage = null;
  if (contest.questionStageId) {
    stage = await questionStagesRepository.findById(contest.questionStageId);
  }
  if (!stage && contest.questionStageCode) {
    stage = await questionStagesRepository.findByCode(contest.questionStageCode);
  }
  if (!stage) return contest;

  const mcqIds = stage.enableMcq ? (stage.mcqQuestionIds || []).map(String) : [];
  const fillIds = stage.enableFillBlank ? (stage.fillBlankQuestionIds || []).map(String) : [];
  const baseCodingIds = stage.enableCoding ? (stage.codingQuestionIds || []).map(String) : [];
  const vibeIds = stage.enableVibeCoding ? (stage.vibeCodingQuestionIds || []).map(String) : [];
  const codingIds = Array.from(new Set([...baseCodingIds, ...vibeIds]));

  const enableMcq = Boolean(stage.enableMcq && mcqIds.length > 0);
  const enableFillBlank = Boolean(stage.enableFillBlank && fillIds.length > 0);
  const enableCoding = Boolean((stage.enableCoding || stage.enableVibeCoding) && codingIds.length > 0);

  const activeSourceIds = new Set([...mcqIds, ...fillIds, ...codingIds]);

  const updatedContest = await contestRepository.update(cid, {
    questionStageId: String(stage.id || stage._id),
    questionStageCode: stage.stageCode,
    assessmentMode: 'standard',
    stages: [],
    enableMcq,
    expectedMcqCount: mcqIds.length,
    mcqQuestionsPerParticipant: enableMcq
      ? Math.max(1, Number(stage.mcqQuestionsPerParticipant) || mcqIds.length || 1)
      : 0,
    enableFillBlank,
    expectedFillBlankCount: fillIds.length,
    fillBlankQuestionsPerParticipant: enableFillBlank
      ? Math.max(1, Number(stage.fillBlankQuestionsPerParticipant) || fillIds.length || 1)
      : 0,
    enableCoding,
    expectedCodingCount: codingIds.length,
    questionsPerParticipant: enableCoding
      ? Math.max(
          1,
          (stage.enableCoding ? Number(stage.questionsPerParticipant) || baseCodingIds.length : 0) +
            (stage.enableVibeCoding ? Number(stage.vibeCodingQuestionsPerParticipant) || vibeIds.length : 0) ||
            codingIds.length ||
            1
        )
      : 0,
  });

  if (pruneRemoved) {
    const existingQuestions = await questionRepository.findByContest(cid);
    for (const eq of existingQuestions) {
      if (eq.sourceQuestionId && !activeSourceIds.has(String(eq.sourceQuestionId))) {
        await questionRepository.delete(eq.id || eq._id);
      }
    }
  }

  const existingSections = await sectionRepository.findByContest(cid);
  let nextOrder = existingSections.reduce((max, s) => Math.max(max, (Number(s.order) || 0) + 1), 0);

  const ensureSection = async (sectionType, title, description) => {
    const found = existingSections.find((s) => s.sectionType === sectionType && !s.stageOrder);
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
    const secId = await ensureSection('mcq', 'MCQ Assessment', `${stage.name} — Multiple choice`);
    await questionsService.assignQuestionsToContest(cid, secId, mcqIds);
  }
  if (enableFillBlank && fillIds.length > 0) {
    const secId = await ensureSection('fill_blank', 'Fill in the Blanks', `${stage.name} — Fill in`);
    await questionsService.assignQuestionsToContest(cid, secId, fillIds);
  }
  if (enableCoding && codingIds.length > 0) {
    const vibeIdSet = new Set(
      stage.enableVibeCoding && Array.isArray(stage.vibeCodingQuestionIds)
        ? stage.vibeCodingQuestionIds.map(String)
        : []
    );
    const normalCodingIds = codingIds.filter((qid) => !vibeIdSet.has(qid));
    const vibeCodingIds = codingIds.filter((qid) => vibeIdSet.has(qid));
    if (normalCodingIds.length > 0) {
      const secId = await ensureSection('coding', 'Coding Assessment', `${stage.name} — Programming challenges`);
      await questionsService.assignQuestionsToContest(cid, secId, normalCodingIds);
    }
    if (vibeCodingIds.length > 0) {
      const secId = await ensureSection('vibe_coding', 'Vibe Coding & Debug', `${stage.name} — AI Vibe Coding & Debug`);
      await questionsService.assignQuestionsToContest(cid, secId, vibeCodingIds);
    }
  }

  return updatedContest || contest;
}
