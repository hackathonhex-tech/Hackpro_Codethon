import { contestRepository } from './contests.repository.js';
import { sectionRepository } from '../sections/sections.repository.js';
import { questionRepository } from '../questions/questions.repository.js';
import { questionBanksRepository } from '../question-banks/questionBanks.repository.js';
import { questionsService } from '../questions/questions.service.js';
import { rubricRepository } from '../rubrics/rubrics.repository.js';
import { attemptRepository } from '../attempts/attempts.repository.js';
import { ApiError } from '../../utils/ApiError.js';
import { ATTEMPT_STATUS, CONTEST_STATUS } from '@codeathon/shared';
import { getSocketServer } from '../../sockets/index.js';
import { calculateAttemptTiming } from '../../utils/time.js';
import { syncContestWithQuestionBank, syncContestWithQuestionStage } from './contestBankSync.js';

function resolveContestComputedStatus(c, now = Date.now()) {
  const isManual = c.activationMode === 'manual';
  if (c.isTurnedOff) {
    return CONTEST_STATUS.ENDED;
  }
  if (isManual) {
    return c.status === CONTEST_STATUS.LIVE || c.status === 'live'
      ? CONTEST_STATUS.LIVE
      : c.status || CONTEST_STATUS.DRAFT;
  }
  if (c.status === CONTEST_STATUS.ARCHIVED) {
    return CONTEST_STATUS.ARCHIVED;
  }
  const start = c.startTime ? new Date(c.startTime).getTime() : 0;
  const end = c.endTime ? new Date(c.endTime).getTime() + (c.gracePeriodMinutes || 0) * 60 * 1000 : 0;
  if (start && now < start) return CONTEST_STATUS.SCHEDULED;
  if (start && end && now >= start && now <= end) return CONTEST_STATUS.LIVE;
  if (end && now > end) return CONTEST_STATUS.ENDED;
  return c.status || CONTEST_STATUS.SCHEDULED;
}

export class ContestsService {
  async getAllContests(query = {}) {
    let list = await contestRepository.find({});
    if (query.mode === 'assessment_drive') {
      list = list.filter((c) => c.mode === 'assessment_drive');
    } else if (query.mode === 'contest') {
      list = list.filter((c) => !c.mode || c.mode === 'contest');
    }
    if (query.companyId === 'global') {
      list = list.filter((c) => !c.companyId);
    } else if (query.companyId) {
      list = list.filter((c) => String(c.companyId || '') === String(query.companyId));
    } else if (!query.isSuperAdmin && query.userCompanyId) {
      list = list.filter((c) => String(c.companyId || '') === String(query.userCompanyId));
    }
    if (query.search) {
      const q = query.search.toLowerCase();
      list = list.filter((c) => c.title.toLowerCase().includes(q) || (c.description && c.description.toLowerCase().includes(q)));
    }
    const now = Date.now();
    let enriched = list.map((c) => ({
      ...c,
      mode: c.mode || 'contest',
      computedStatus: resolveContestComputedStatus(c, now),
    }));
    if (query.status) {
      enriched = enriched.filter((c) => c.computedStatus === query.status || c.status === query.status);
    }
    return enriched;
  }

  async getContestById(id) {
    const contest = await contestRepository.findById(id);
    if (!contest) throw ApiError.notFound('Contest not found');
    const sections = await sectionRepository.findByContest(id);
    const resolvedStatus = resolveContestComputedStatus(contest, Date.now());

    return {
      ...contest,
      mode: contest.mode || 'contest',
      computedStatus: resolvedStatus,
      sections,
    };
  }

  async createContest(data) {
    const mode = data.mode === 'assessment_drive' ? 'assessment_drive' : 'contest';

    let bank = null;
    if (data.questionBankId) {
      bank = await questionBanksRepository.findById(data.questionBankId);
    } else if (data.questionBankCode) {
      bank = await questionBanksRepository.findByCode(data.questionBankCode);
    }

    if (mode === 'assessment_drive') {
      if (!data.questionBankId && !data.questionBankCode) {
        throw ApiError.badRequest('A Question Bank must be assigned before creating an assessment.');
      }
      if (!bank) {
        throw ApiError.badRequest('Selected Question Bank was not found.');
      }
      const stageQuestionsCount = Array.isArray(bank.stages)
        ? bank.stages.reduce(
            (sum, s) =>
              sum +
              (s.mcqQuestionIds?.length || 0) +
              (s.fillBlankQuestionIds?.length || 0) +
              (s.codingQuestionIds?.length || 0),
            0
          )
        : 0;
      const totalBankQuestions =
        (bank.mcqQuestionIds?.length || 0) +
        (bank.fillBlankQuestionIds?.length || 0) +
        (bank.codingQuestionIds?.length || 0) +
        stageQuestionsCount;
      if (totalBankQuestions === 0) {
        throw ApiError.badRequest('Selected Question Bank has no questions assigned.');
      }
    }

    const isChainedBank = bank?.assessmentMode === 'chained' && Array.isArray(bank?.stages) && bank.stages.length > 0;
    const bankStagesDurationMinutes = Array.isArray(bank?.stages) && bank.stages.length > 0
      ? bank.stages.reduce((sum, s) => sum + (Math.max(1, Number(s.durationMinutes) || 30)), 0)
      : Number(bank?.totalDurationMinutes) || Number(bank?.durationMinutes) || 0;
    const resolvedDurationMinutes =
      bankStagesDurationMinutes > 0
        ? bankStagesDurationMinutes
        : Number(data.durationMinutes) || 60;

    const enableMcq = bank ? Boolean(bank.enableMcq) : data.enableMcq === true;
    const mcqIds = bank ? bank.mcqQuestionIds || [] : [];
    const expectedMcqCount = bank ? mcqIds.length : Number(data.expectedMcqCount) || 0;
    const mcqQuestionsPerParticipant = enableMcq
      ? Math.max(1, Number(bank ? bank.mcqQuestionsPerParticipant : data.mcqQuestionsPerParticipant) || expectedMcqCount || 1)
      : 0;

    const enableFillBlank = bank ? Boolean(bank.enableFillBlank) : data.enableFillBlank === true;
    const fillIds = bank ? bank.fillBlankQuestionIds || [] : [];
    const expectedFillBlankCount = bank ? fillIds.length : Number(data.expectedFillBlankCount) || 0;
    const fillBlankQuestionsPerParticipant = enableFillBlank
      ? Math.max(1, Number(bank ? bank.fillBlankQuestionsPerParticipant : data.fillBlankQuestionsPerParticipant) || expectedFillBlankCount || 1)
      : 0;

    const enableCoding = bank ? Boolean(bank.enableCoding) : data.enableCoding !== false;
    const codingIds = bank ? bank.codingQuestionIds || [] : [];
    const expectedCodingCount = enableCoding
      ? Math.max(1, (bank ? codingIds.length : Number(data.expectedCodingCount)) || 2)
      : 0;
    const questionsPerParticipant = enableCoding
      ? Math.max(1, Number(bank ? bank.questionsPerParticipant : data.questionsPerParticipant) || 2)
      : 0;

    let resolvedRubricId = data.rubricId;
    if (mode === 'assessment_drive' && !resolvedRubricId) {
      try {
        const allRubrics = await rubricRepository.find({});
        const def = allRubrics.find((r) => r.isDefault) || allRubrics[0];
        resolvedRubricId = def ? String(def.id || def._id) : 'default_standard';
      } catch {
        resolvedRubricId = 'default_standard';
      }
    }

    const activationMode = data.activationMode === 'manual' ? 'manual' : 'scheduled';
    const explicitLive = data.status === CONTEST_STATUS.LIVE;
    const isTurnedOff =
      data.isTurnedOff !== undefined
        ? Boolean(data.isTurnedOff)
        : explicitLive
          ? false
          : activationMode === 'manual';
    const initialStatus =
      activationMode === 'scheduled'
        ? resolveContestComputedStatus(
            { activationMode: 'scheduled', startTime: data.startTime, endTime: data.endTime, gracePeriodMinutes: data.gracePeriodMinutes || 0, isTurnedOff: false },
            Date.now()
          )
        : isTurnedOff
          ? CONTEST_STATUS.DRAFT
          : CONTEST_STATUS.LIVE;

    const contest = await contestRepository.create({
      ...data,
      mode,
      feedbackEnabled: mode === 'assessment_drive' ? false : Boolean(data.feedbackEnabled),
      assessmentMode: isChainedBank ? 'chained' : (data.assessmentMode || 'standard'),
      stages: isChainedBank ? bank.stages : (data.stages || []),
      durationMinutes: resolvedDurationMinutes,
      rubricId: resolvedRubricId,
      questionBankId: bank ? String(bank.id || bank._id) : data.questionBankId || undefined,
      questionBankCode: bank ? bank.code : data.questionBankCode || undefined,
      questionStageId: data.questionStageId || undefined,
      questionStageCode: data.questionStageCode ? String(data.questionStageCode).trim().toUpperCase() : undefined,
      activationMode,
      isTurnedOff,
      status: initialStatus,
      enableMcq,
      expectedMcqCount,
      mcqQuestionsPerParticipant,
      enableFillBlank,
      expectedFillBlankCount,
      fillBlankQuestionsPerParticipant,
      enableCoding,
      expectedCodingCount,
      questionsPerParticipant,
      questionAllocationMethod: bank?.questionAllocationMethod || data.questionAllocationMethod || 'round_robin',
      randomizeQuestions: data.randomizeQuestions ?? true,
      extensionSeconds: 0,
      createdAt: new Date().toISOString(),
    });

    // Auto-scaffold structured assessment sections in candidate progression order:
    // For Chained Question Banks, scaffold per-stage sections & question pools via contestBankSync.
    if (isChainedBank) {
      return syncContestWithQuestionBank(contest, { pruneRemoved: false });
    }
    if (contest.questionStageId || contest.questionStageCode) {
      return syncContestWithQuestionStage(contest, { pruneRemoved: false });
    }

    // Standard single-stage: 1. MCQ -> 2. Fill in the Blanks -> 3. Coding
    const cid = contest.id || contest._id;
    let orderIdx = 0;
    let mcqSectionId = null;
    let fillSectionId = null;
    let codingSectionId = null;

    if (enableMcq) {
      const sec = await sectionRepository.create({
        contestId: cid,
        title: 'MCQ Assessment',
        description: 'Multiple choice questions section',
        sectionType: 'mcq',
        order: orderIdx++,
        canRevisit: true,
      });
      mcqSectionId = String(sec.id || sec._id);
    }
    if (enableFillBlank) {
      const sec = await sectionRepository.create({
        contestId: cid,
        title: 'Fill in the Blanks',
        description: 'Output prediction and image-based fill in the blanks section',
        sectionType: 'fill_blank',
        order: orderIdx++,
        canRevisit: true,
      });
      fillSectionId = String(sec.id || sec._id);
    }
    if (enableCoding) {
      const sec = await sectionRepository.create({
        contestId: cid,
        title: 'Coding Assessment',
        description: 'Programming challenges section',
        sectionType: 'coding',
        order: orderIdx++,
        canRevisit: true,
      });
      codingSectionId = String(sec.id || sec._id);
    }

    if (bank) {
      if (mcqSectionId && mcqIds.length > 0) {
        await questionsService.assignQuestionsToContest(cid, mcqSectionId, mcqIds);
      }
      if (fillSectionId && fillIds.length > 0) {
        await questionsService.assignQuestionsToContest(cid, fillSectionId, fillIds);
      }
      if (codingSectionId && codingIds.length > 0) {
        await questionsService.assignQuestionsToContest(cid, codingSectionId, codingIds);
      }
    }

    return contest;
  }

  async updateContest(id, updates) {
    const contest = await contestRepository.findById(id);
    if (!contest) throw ApiError.notFound('Contest not found');

    const cleanUpdates = { ...updates };
    if ('enableMcq' in updates) cleanUpdates.enableMcq = updates.enableMcq === true;
    if ('expectedMcqCount' in updates) cleanUpdates.expectedMcqCount = Number(updates.expectedMcqCount) || 0;
    if ('mcqQuestionsPerParticipant' in updates) {
      cleanUpdates.mcqQuestionsPerParticipant = Number(updates.mcqQuestionsPerParticipant) || 0;
    }
    if ('enableFillBlank' in updates) cleanUpdates.enableFillBlank = updates.enableFillBlank === true;
    if ('expectedFillBlankCount' in updates) {
      cleanUpdates.expectedFillBlankCount = Number(updates.expectedFillBlankCount) || 0;
    }
    if ('fillBlankQuestionsPerParticipant' in updates) {
      cleanUpdates.fillBlankQuestionsPerParticipant = Number(updates.fillBlankQuestionsPerParticipant) || 0;
    }
    if ('enableCoding' in updates) cleanUpdates.enableCoding = updates.enableCoding !== false;
    if ('expectedCodingCount' in updates) cleanUpdates.expectedCodingCount = Number(updates.expectedCodingCount) || 0;
    if ('questionsPerParticipant' in updates) cleanUpdates.questionsPerParticipant = Number(updates.questionsPerParticipant) || 0;
    if ('questionAllocationMethod' in updates) cleanUpdates.questionAllocationMethod = updates.questionAllocationMethod || 'round_robin';
    if ('feedbackEnabled' in updates || 'mode' in updates) {
      const effectiveMode = updates.mode || contest.mode || 'contest';
      cleanUpdates.feedbackEnabled =
        effectiveMode === 'assessment_drive'
          ? false
          : 'feedbackEnabled' in updates
            ? Boolean(updates.feedbackEnabled)
            : Boolean(contest.feedbackEnabled);
    }

    const bankUpdated =
      'questionBankId' in updates ||
      'questionBankCode' in updates;
    const stageUpdated =
      'questionStageId' in updates ||
      'questionStageCode' in updates;
    if (
      contest.mode === 'assessment_drive' &&
      bankUpdated &&
      !updates.questionBankId &&
      !updates.questionBankCode
    ) {
      throw ApiError.badRequest('A Question Bank must remain assigned to the assessment.');
    }

    let updated = await contestRepository.update(id, cleanUpdates);

    if (bankUpdated && (updated?.questionBankId || updated?.questionBankCode)) {
      updated = await syncContestWithQuestionBank(updated, { pruneRemoved: true });
    } else if (stageUpdated && (updated?.questionStageId || updated?.questionStageCode)) {
      updated = await syncContestWithQuestionStage(updated, { pruneRemoved: true });
    }

    const timingChanged =
      'durationMinutes' in cleanUpdates ||
      'startTime' in cleanUpdates ||
      'endTime' in cleanUpdates ||
      'gracePeriodMinutes' in cleanUpdates ||
      'activationMode' in cleanUpdates;

    if (timingChanged) {
      const activeAttempts = await attemptRepository.find({ contestId: id, status: ATTEMPT_STATUS.IN_PROGRESS });
      const isManual = updated.activationMode === 'manual';
      for (const att of activeAttempts) {
        const timing = calculateAttemptTiming(
          att.startedAt,
          updated.durationMinutes,
          updated.endTime,
          updated.gracePeriodMinutes || 0,
          att.extensionSeconds || 0,
          isManual
        );
        if (att.endsAt !== timing.endsAt) {
          await attemptRepository.update(att.id, { endsAt: timing.endsAt });
        }
      }
    }

    // Notify connected participants of updated settings/timing
    const io = getSocketServer();
    if (io) {
      io.to(`contest:${id}`).emit('contest:settings-changed', {
        contestId: id,
        updates,
      });
      if (timingChanged) {
        io.to(`contest:${id}`).emit('timer:sync', {
          contestId: id,
          durationMinutes: updated.durationMinutes,
          reason: 'Contest duration updated',
        });
      }
      io.emit('contest:status-changed', {
        contestId: id,
        updates,
      });
    }

    return updated;
  }

  async toggleContestStatus(id, isTurnedOff) {
    const contest = await contestRepository.findById(id);
    if (!contest) throw ApiError.notFound('Contest not found');

    const willBeOff = isTurnedOff !== undefined ? Boolean(isTurnedOff) : !contest.isTurnedOff;
    const isScheduledMode = contest.activationMode === 'scheduled';
    const newStatus = willBeOff
      ? CONTEST_STATUS.ENDED
      : isScheduledMode
        ? resolveContestComputedStatus(
            { ...contest, isTurnedOff: false, status: CONTEST_STATUS.SCHEDULED },
            Date.now()
          )
        : CONTEST_STATUS.LIVE;

    const updated = await contestRepository.update(id, {
      isTurnedOff: willBeOff,
      status: newStatus,
      activationMode: contest.activationMode || 'manual',
    });

    const io = getSocketServer();
    if (io) {
      const payload = {
        contestId: id,
        isTurnedOff: willBeOff,
        status: newStatus,
        activationMode: updated.activationMode,
      };
      io.to(`contest:${id}`).emit('contest:status-changed', payload);
      io.emit('contest:status-changed', payload);
    }

    return updated;
  }

  async adjustTiming(id, extensionMinutes, reason) {
    const contest = await contestRepository.findById(id);
    if (!contest) throw ApiError.notFound('Contest not found');

    const addedSeconds = extensionMinutes * 60;
    const newExtensionSeconds = (contest.extensionSeconds || 0) + addedSeconds;

    await contestRepository.update(id, {
      extensionSeconds: newExtensionSeconds,
    });

    // Also extend active in_progress attempts
    const activeAttempts = await attemptRepository.find({ contestId: id, status: ATTEMPT_STATUS.IN_PROGRESS });
    const isManual = contest.activationMode === 'manual';
    for (const att of activeAttempts) {
      const attExtension = (att.extensionSeconds || 0) + addedSeconds;
      const timing = calculateAttemptTiming(
        att.startedAt,
        contest.durationMinutes,
        contest.endTime,
        contest.gracePeriodMinutes || 0,
        attExtension,
        isManual
      );
      await attemptRepository.update(att.id, {
        extensionSeconds: attExtension,
        endsAt: timing.endsAt,
      });
    }

    const io = getSocketServer();
    if (io) {
      io.to(`contest:${id}`).emit('timer:sync', {
        contestId: id,
        extensionSeconds: newExtensionSeconds,
        extensionMinutes,
        reason,
      });
    }

    return {
      message: `Contest duration successfully extended by ${extensionMinutes} minutes`,
      totalExtensionMinutes: Math.floor(newExtensionSeconds / 60),
    };
  }

  async duplicateContest(id) {
    const original = await contestRepository.findById(id);
    if (!original) throw ApiError.notFound('Original contest not found');

    const duplicated = await contestRepository.create({
      ...original,
      id: undefined,
      _id: undefined,
      title: `${original.title} (Copy)`,
      status: CONTEST_STATUS.DRAFT,
      createdAt: new Date().toISOString(),
    });

    // Duplicate sections and questions
    const sections = await sectionRepository.findByContest(id);
    for (const sec of sections) {
      const newSec = await sectionRepository.create({
        ...sec,
        id: undefined,
        _id: undefined,
        contestId: duplicated.id,
      });

      const questions = await questionRepository.findBySection(sec.id);
      for (const q of questions) {
        await questionRepository.create({
          ...q,
          id: undefined,
          _id: undefined,
          contestId: duplicated.id,
          sectionId: newSec.id,
        });
      }
    }

    return duplicated;
  }

  async deleteContest(id) {
    const contest = await contestRepository.findById(id);
    if (!contest) throw ApiError.notFound('Contest not found');
    return contestRepository.delete(id);
  }
}

export const contestsService = new ContestsService();
