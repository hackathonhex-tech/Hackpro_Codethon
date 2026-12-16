import { contestRepository } from './contests.repository.js';
import { sectionRepository } from '../sections/sections.repository.js';
import { questionRepository } from '../questions/questions.repository.js';
import { attemptRepository } from '../attempts/attempts.repository.js';
import { ApiError } from '../../utils/ApiError.js';
import { ATTEMPT_STATUS, CONTEST_STATUS } from '@codeathon/shared';
import { getSocketServer } from '../../sockets/index.js';
import { calculateAttemptTiming } from '../../utils/time.js';

export class ContestsService {
  async getAllContests(query = {}) {
    let list = await contestRepository.find({});
    if (query.status) {
      list = list.filter((c) => c.status === query.status);
    }
    if (query.search) {
      const q = query.search.toLowerCase();
      list = list.filter((c) => c.title.toLowerCase().includes(q) || (c.description && c.description.toLowerCase().includes(q)));
    }
    // Update live/ended status automatically based on current wall clock & activation mode
    const now = Date.now();
    return list.map((c) => {
      let resolvedStatus = c.status;
      const isManual = c.activationMode === 'manual';

      if (c.isTurnedOff) {
        resolvedStatus = CONTEST_STATUS.ENDED;
      } else if (isManual) {
        resolvedStatus = c.status === CONTEST_STATUS.LIVE ? CONTEST_STATUS.LIVE : c.status;
      } else if (c.status !== CONTEST_STATUS.DRAFT && c.status !== CONTEST_STATUS.ARCHIVED) {
        const start = new Date(c.startTime).getTime();
        const end = new Date(c.endTime).getTime() + (c.gracePeriodMinutes || 0) * 60 * 1000;
        if (now < start) resolvedStatus = CONTEST_STATUS.SCHEDULED;
        else if (now >= start && now <= end) resolvedStatus = CONTEST_STATUS.LIVE;
        else if (now > end) resolvedStatus = CONTEST_STATUS.ENDED;
      }
      return { ...c, computedStatus: resolvedStatus };
    });
  }

  async getContestById(id) {
    const contest = await contestRepository.findById(id);
    if (!contest) throw ApiError.notFound('Contest not found');
    const sections = await sectionRepository.findByContest(id);
    const now = Date.now();
    let resolvedStatus = contest.status;
    const isManual = contest.activationMode === 'manual';

    if (contest.isTurnedOff) {
      resolvedStatus = CONTEST_STATUS.ENDED;
    } else if (isManual) {
      resolvedStatus = (contest.status === CONTEST_STATUS.LIVE || contest.status === 'live')
        ? CONTEST_STATUS.LIVE
        : (contest.status || CONTEST_STATUS.DRAFT);
    } else if (contest.status !== CONTEST_STATUS.DRAFT && contest.status !== CONTEST_STATUS.ARCHIVED) {
      const start = contest.startTime ? new Date(contest.startTime).getTime() : 0;
      const end = contest.endTime ? new Date(contest.endTime).getTime() + (contest.gracePeriodMinutes || 0) * 60 * 1000 : 0;
      if (start && now < start) resolvedStatus = CONTEST_STATUS.SCHEDULED;
      else if (start && end && now >= start && now <= end) resolvedStatus = CONTEST_STATUS.LIVE;
      else if (end && now > end) resolvedStatus = CONTEST_STATUS.ENDED;
      else resolvedStatus = contest.status || CONTEST_STATUS.DRAFT;
    }

    return {
      ...contest,
      computedStatus: resolvedStatus,
      sections,
    };
  }

  async createContest(data) {
    const enableMcq = data.enableMcq === true;
    const expectedMcqCount = Number(data.expectedMcqCount) || 0;
    const mcqQuestionsPerParticipant = enableMcq
      ? Math.max(1, Number(data.mcqQuestionsPerParticipant) || expectedMcqCount || 1)
      : 0;

    const enableFillBlank = data.enableFillBlank === true;
    const expectedFillBlankCount = Number(data.expectedFillBlankCount) || 0;
    const fillBlankQuestionsPerParticipant = enableFillBlank
      ? Math.max(1, Number(data.fillBlankQuestionsPerParticipant) || expectedFillBlankCount || 1)
      : 0;

    const enableCoding = data.enableCoding !== false;
    const expectedCodingCount = enableCoding ? Math.max(1, Number(data.expectedCodingCount) || 2) : 0;
    const questionsPerParticipant = enableCoding ? Math.max(1, Number(data.questionsPerParticipant) || 2) : 0;

    const contest = await contestRepository.create({
      ...data,
      enableMcq,
      expectedMcqCount,
      mcqQuestionsPerParticipant,
      enableFillBlank,
      expectedFillBlankCount,
      fillBlankQuestionsPerParticipant,
      enableCoding,
      expectedCodingCount,
      questionsPerParticipant,
      questionAllocationMethod: data.questionAllocationMethod || 'round_robin',
      randomizeQuestions: data.randomizeQuestions ?? true,
      extensionSeconds: 0,
      createdAt: new Date().toISOString(),
    });

    // Auto-scaffold structured assessment sections in candidate progression order:
    // 1. MCQ -> 2. Fill in the Blanks -> 3. Coding
    const cid = contest.id || contest._id;
    let orderIdx = 0;
    if (enableMcq) {
      await sectionRepository.create({
        contestId: cid,
        title: 'MCQ Assessment',
        description: 'Multiple choice questions section',
        sectionType: 'mcq',
        order: orderIdx++,
        canRevisit: true,
      });
    }
    if (enableFillBlank) {
      await sectionRepository.create({
        contestId: cid,
        title: 'Fill in the Blanks',
        description: 'Output prediction and image-based fill in the blanks section',
        sectionType: 'fill_blank',
        order: orderIdx++,
        canRevisit: true,
      });
    }
    if (enableCoding) {
      await sectionRepository.create({
        contestId: cid,
        title: 'Coding Assessment',
        description: 'Programming challenges section',
        sectionType: 'coding',
        order: orderIdx++,
        canRevisit: true,
      });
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

    const updated = await contestRepository.update(id, cleanUpdates);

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
    const newStatus = willBeOff ? CONTEST_STATUS.ENDED : CONTEST_STATUS.LIVE;

    const updated = await contestRepository.update(id, {
      isTurnedOff: willBeOff,
      status: newStatus,
      activationMode: 'manual',
    });

    const io = getSocketServer();
    if (io) {
      const payload = {
        contestId: id,
        isTurnedOff: willBeOff,
        status: newStatus,
        activationMode: 'manual',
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
