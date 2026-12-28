import { attemptRepository } from './attempts.repository.js';
import { answerRepository } from './answers.repository.js';
import { contestRepository } from '../contests/contests.repository.js';
import { assignmentRepository } from '../assignments/assignments.repository.js';
import { assignmentsService } from '../assignments/assignments.service.js';
import { questionRepository } from '../questions/questions.repository.js';
import { sectionRepository } from '../sections/sections.repository.js';
import { submissionRepository } from '../submissions/submissions.repository.js';
import { attendanceRepository } from '../attendance/attendance.repository.js';
import { rubricRepository } from '../rubrics/rubrics.repository.js';
import { participantRepository } from '../participants/participants.repository.js';
import { RubricEngine } from '../rubrics/rubricEngine.js';
import { executionService } from '../execution/executionService.js';
import { calculateAttemptTiming } from '../../utils/time.js';
import { ApiError } from '../../utils/ApiError.js';
import { ATTEMPT_STATUS, CONTEST_STATUS, SUBMISSION_VERDICT } from '@codeathon/shared';
import { getSocketServer } from '../../sockets/index.js';
import { connectRedis, getRedis, acquireRedisLock, releaseRedisLock } from '../../config/redis.js';
import { vibeCodingService } from './vibeCoding.service.js';
import { saveDataUrlMedia } from '../media/media.routes.js';
import { sanitizeSebConfigForStudent, verifySebRequest } from '../seb/seb.service.js';
import { sebLaunchTokenRepository } from '../seb/sebLaunchToken.repository.js';
import { syncContestWithQuestionBank } from '../contests/contestBankSync.js';
import { proctorEventRepository } from '../proctoring/proctoring.repository.js';
import { isR2Configured, uploadBufferToR2, createPresignedReadUrl } from '../../utils/r2Storage.js';
import {
  NON_STRIKE_PROCTOR_TYPES,
  filterContestEnabledQuestions,
  sortQuestionsDeterministic,
  selectRoundRobinSubset,
  shouldAllocatePoolsForContest,
  sanitizeQuestionForStudent,
  isFillBlankAnswerCorrect,
  getSectionRank,
  formatDuration,
  isChainedContest,
  getOrderedStages,
  summarizeChainedStagesForStudent,
  sanitizeStageResultForStudent,
  sanitizeVibeStatesForStudent,
  canCandidateViewScores,
  evaluateStageOutcome,
} from './attemptHelpers.js';

async function persistBaselinePose(dataUrl, contestId, userId, poseLabel = 'baseline') {
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) {
    return { url: null, key: null };
  }
  try {
    const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/s);
    if (match && isR2Configured()) {
      const mime = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
      const ext = mime.includes('png') ? 'png' : mime.includes('webp') ? 'webp' : 'jpg';
      const buffer = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
      if (buffer.length > 0 && buffer.length <= 2.5 * 1024 * 1024) {
        const safeC = String(contestId).replace(/[^a-zA-Z0-9_-]/g, '');
        const safeU = String(userId).replace(/[^a-zA-Z0-9_-]/g, '');
        const key = `proctoring/${safeC}/${safeU}/${poseLabel}-${Date.now()}.${ext}`;
        await uploadBufferToR2({ key, buffer, contentType: mime });
        const url = await createPresignedReadUrl({ key, expiresIn: 900 });
        return { url, key };
      }
    }
    const savedFace = await saveDataUrlMedia({
      dataUrl,
      filename: `${poseLabel}-${userId}.jpg`,
      purpose: 'baseline_face',
      uploadedBy: userId,
    });
    return { url: savedFace.url, key: null };
  } catch (_) {
  return { url: null, key: null };
  }
}

function sanitizeFaceSignature(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (!Array.isArray(raw.geom) || !Array.isArray(raw.patch) || !Array.isArray(raw.chroma)) {
    return null;
  }
  if (raw.geom.length < 10 || raw.patch.length < 64 || raw.chroma.length < 24) {
    return null;
  }
  return {
    version: 1,
    geom: raw.geom.slice(0, 24).map((n) => (Number.isFinite(Number(n)) ? Number(n) : 0)),
    patch: raw.patch.slice(0, 256).map((n) => (Number.isFinite(Number(n)) ? Number(n) : 0)),
    chroma: raw.chroma.slice(0, 128).map((n) => (Number.isFinite(Number(n)) ? Number(n) : 0)),
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : new Date().toISOString(),
  };
}

export class AttemptsService {
  async joinByBatchCode(batchCode, user) {
    if (!batchCode || !batchCode.trim()) {
      throw ApiError.badRequest('Batch code is required');
    }
    const clean = batchCode.trim().toLowerCase();
    const allContests = await contestRepository.find({});
    const matched = allContests.find(
      (c) => c.batchCode && c.batchCode.trim().toLowerCase() === clean
    );
    if (!matched) {
      throw ApiError.notFound('Invalid Batch Code. No assessment found for this batch.');
    }
    const isAssigned = await assignmentsService.isUserEnrolled(matched.id, user);
    if (!isAssigned) {
      if (matched.mode === 'assessment_drive') {
        throw ApiError.forbidden(
          'You are not enrolled in this assessment or your access has been removed.',
          'NOT_ENROLLED'
        );
      }
      await assignmentRepository.create({
        contestId: matched.id,
        participantId: user.userId,
        assignedAt: new Date().toISOString(),
      });
    }
    return {
      message: `Successfully joined batch assessment for ${matched.title}`,
      contestId: matched.id,
      title: matched.title,
    };
  }

  async getAssignedContests(user) {
    const participant = await participantRepository.findById(user.userId);
    const teamId = participant?.teamId || null;

    const allContests = await contestRepository.find({});
    const assignedContests = [];

    for (const contest of allContests) {
      const isAssigned = await assignmentsService.isUserEnrolled(contest.id, user);
      const isBatchMatch =
        contest.mode !== 'assessment_drive' &&
        Boolean(
          user.batchCode &&
          contest.batchCode &&
          contest.batchCode.trim().toLowerCase() === String(user.batchCode).trim().toLowerCase()
        );
      if (isAssigned || isBatchMatch || user.isSuperAdmin) {
        let attempt = await attemptRepository.findByContestAndUser(contest.id, user.userId);
        const isManual = contest.activationMode === 'manual';

        let attemptStatus = ATTEMPT_STATUS.NOT_STARTED;
        let remainingSeconds = (Number(contest.durationMinutes) || 30) * 60;
        let score = null;
        let computedEndsAt = attempt?.endsAt || null;

        if (attempt) {
          attemptStatus = attempt.status;
          score = attempt.finalScore;
          if (attempt.status === ATTEMPT_STATUS.IN_PROGRESS) {
            const timing = this.computeAttemptTimingForStage(attempt, contest);
            computedEndsAt = timing.endsAt;
            if (timing.isExpired || contest.isTurnedOff) {
              try {
                if (isChainedContest(contest) && !contest.isTurnedOff) {
                  await this.advanceStage(contest.id, user, 'stage_time_expired');
                  const updatedAttempt = await attemptRepository.findByContestAndUser(contest.id, user.userId);
                  attempt = updatedAttempt || attempt;
                  attemptStatus = attempt.status;
                  score = attempt.finalScore;
                  const refreshedTiming =
                    attempt.status === ATTEMPT_STATUS.IN_PROGRESS
                      ? this.computeAttemptTimingForStage(attempt, contest)
                      : { endsAt: attempt.endsAt || computedEndsAt, remainingSeconds: 0 };
                  computedEndsAt = refreshedTiming.endsAt;
                  remainingSeconds = refreshedTiming.remainingSeconds;
                } else {
                  const finished = await this.finishAttempt(
                    contest.id,
                    user,
                    contest.isTurnedOff ? 'contest_turned_off' : 'time_expired'
                  );
                  attempt = finished || attempt;
                  attemptStatus = ATTEMPT_STATUS.SUBMITTED;
                  score = attempt.finalScore;
                  remainingSeconds = 0;
                }
              } catch (_) {
                remainingSeconds = timing.remainingSeconds;
              }
            } else {
              remainingSeconds = timing.remainingSeconds;
            }
          }
        }

        // Compute live/scheduled/ended dynamically adhering strictly to activationMode & isTurnedOff
        const now = Date.now();
        let computedStatus = contest.status;

        if (contest.isTurnedOff) {
          computedStatus = CONTEST_STATUS.ENDED;
        } else if (isManual) {
          computedStatus = (contest.status === CONTEST_STATUS.LIVE || contest.status === 'live')
            ? CONTEST_STATUS.LIVE
            : CONTEST_STATUS.DRAFT;
        } else if (contest.status !== CONTEST_STATUS.DRAFT && contest.status !== CONTEST_STATUS.ARCHIVED) {
          const start = contest.startTime ? new Date(contest.startTime).getTime() : 0;
          const end = contest.endTime ? new Date(contest.endTime).getTime() + (contest.gracePeriodMinutes || 0) * 60 * 1000 : 0;
          if (start && now < start) computedStatus = CONTEST_STATUS.SCHEDULED;
          else if (start && end && now >= start && now <= end) computedStatus = CONTEST_STATUS.LIVE;
          else if (end && now > end) computedStatus = CONTEST_STATUS.ENDED;
          else computedStatus = contest.status || CONTEST_STATUS.DRAFT;
        }

        const canShowScore = canCandidateViewScores(contest);

        assignedContests.push({
          id: contest.id,
          _id: contest.id,
          mode: contest.mode || 'contest',
          title: contest.title,
          batchCode: contest.batchCode,
          description: contest.description,
          instructions: contest.instructions,
          startTime: contest.startTime,
          endTime: contest.endTime,
          durationMinutes: contest.durationMinutes,
          gracePeriodMinutes: contest.gracePeriodMinutes || 0,
          status: computedStatus,
          computedStatus,
          activationMode: contest.activationMode || 'scheduled',
          isTurnedOff: Boolean(contest.isTurnedOff),
          showTotalPointsEarned: canShowScore,
          resultVisibility: canShowScore ? (contest.resultVisibility || 'immediate') : 'hidden',
          proctorConfig: contest.proctorConfig || {},
          leaderboardConfig: contest.leaderboardConfig || {},
          sebConfig: sanitizeSebConfigForStudent(contest),
          attempt: attempt
            ? {
                id: attempt.id,
                status: attemptStatus,
                startedAt: attempt.startedAt,
                endsAt: computedEndsAt || attempt.endsAt,
                remainingSeconds,
                finalScore: canShowScore ? score : null,
                completionTimeSeconds: attempt.completionTimeSeconds,
                formattedTimeTaken: formatDuration(attempt.completionTimeSeconds),
              }
            : null,
        });
      }
    }

    if (user.batchCode) {
      const clean = String(user.batchCode).trim().toLowerCase();
      return assignedContests.filter((c) => c.batchCode && c.batchCode.trim().toLowerCase() === clean);
    }

    return assignedContests;
  }

  async getContestOverview(contestId, user) {
    let contest = await contestRepository.findById(contestId);
    if (!contest) throw ApiError.notFound('Contest not found');

    let participant = await participantRepository.findById(user.userId);
    if (!participant && user.email) {
      participant = await participantRepository.findByEmail(user.email.toLowerCase());
    }
    const teamId = participant?.teamId || null;
    const pId = participant?.id || user.userId;

    const isAssigned = await assignmentsService.isUserEnrolled(contest.id, user);

    if (!isAssigned && !user.isSuperAdmin && user.role !== 'admin') {
      if (contest.mode === 'assessment_drive') {
        throw ApiError.forbidden(
          'You are not enrolled in this assessment or your access has been removed.',
          'NOT_ENROLLED'
        );
      }
      // Auto-assign candidate so they can take open/legacy contests smoothly
      await assignmentRepository.create({
        contestId: contest.id,
        participantId: pId,
        teamId: null,
        assignedAt: new Date().toISOString(),
      });
    }

    let questions = filterContestEnabledQuestions(contest, await questionRepository.findByContest(contestId));
    if (questions.length === 0 && (contest.questionBankId || contest.questionBankCode)) {
      const synced = await syncContestWithQuestionBank(contest);
      if (synced) {
        contest = synced;
        questions = filterContestEnabledQuestions(contest, await questionRepository.findByContest(contestId));
      }
    }

    const isManual = contest.activationMode === 'manual';
    let attempt = await attemptRepository.findByContestAndUser(contestId, user.userId);
    let attemptTiming = null;

    if (attempt && attempt.status === ATTEMPT_STATUS.IN_PROGRESS) {
      if (isChainedContest(contest)) {
        attemptTiming = this.computeAttemptTimingForStage(attempt, contest);
        if (attemptTiming.isExpired || contest.isTurnedOff) {
          try {
            if (contest.isTurnedOff) {
              attempt = await this.finishAttempt(contestId, user, 'contest_turned_off');
            } else {
              await this.advanceStage(contestId, user, 'stage_time_expired');
              attempt = await attemptRepository.findByContestAndUser(contestId, user.userId);
              attemptTiming = attempt?.status === ATTEMPT_STATUS.IN_PROGRESS
                ? this.computeAttemptTimingForStage(attempt, contest)
                : { ...attemptTiming, remainingSeconds: 0, isExpired: true };
            }
          } catch (_) {}
        }
      } else {
        attemptTiming = calculateAttemptTiming(
          attempt.startedAt,
          contest.durationMinutes,
          contest.endTime,
          contest.gracePeriodMinutes || 0,
          attempt.extensionSeconds || 0,
          isManual
        );
        if (attemptTiming.isExpired || contest.isTurnedOff) {
          try {
            attempt = await this.finishAttempt(
              contestId,
              user,
              contest.isTurnedOff ? 'contest_turned_off' : 'time_expired'
            );
            attemptTiming = { ...attemptTiming, remainingSeconds: 0, isExpired: true };
          } catch (_) {}
        }
      }
    }

    let totalMarks = 0;
    if (attempt?.assignedQuestionIds && attempt.assignedQuestionIds.length > 0) {
      const assignedSet = new Set(attempt.assignedQuestionIds.map(String));
      const myQuestions = questions.filter((q) => assignedSet.has(String(q.id)) || assignedSet.has(String(q._id)));
      totalMarks = myQuestions.reduce((sum, q) => sum + (q.marks || 0), 0);
    } else {
      const codingQ = contest.enableCoding === false ? [] : questions.filter((q) => q.type === 'coding');
      const mcqQ = contest.enableMcq === false ? [] : questions.filter((q) => q.type === 'mcq');
      const fillQ = contest.enableFillBlank === false ? [] : questions.filter((q) => q.type === 'fill_blank');
      const limitCoding = contest.enableCoding === false ? 0 : Math.min(contest.questionsPerParticipant || 2, codingQ.length);
      const limitMcq = contest.mcqQuestionsPerParticipant > 0
        ? Math.min(contest.mcqQuestionsPerParticipant, mcqQ.length)
        : (contest.expectedMcqCount > 0 ? Math.min(contest.expectedMcqCount, mcqQ.length) : mcqQ.length);
      const limitFill = contest.fillBlankQuestionsPerParticipant > 0
        ? Math.min(contest.fillBlankQuestionsPerParticipant, fillQ.length)
        : (contest.expectedFillBlankCount > 0 ? Math.min(contest.expectedFillBlankCount, fillQ.length) : fillQ.length);
      const codingMarks = codingQ.slice(0, limitCoding).reduce((sum, q) => sum + (q.marks || 50), 0);
      const mcqMarks = mcqQ.slice(0, limitMcq).reduce((sum, q) => sum + (q.marks || 10), 0);
      const fillMarks = fillQ.slice(0, limitFill).reduce((sum, q) => sum + (q.marks || 10), 0);
      totalMarks = codingMarks + mcqMarks + fillMarks;
    }

    const canShowScore = canCandidateViewScores(contest);

    // Dynamic resolution of status matching activation mode
    const now = Date.now();
    let resolvedStatus = contest.status;

    if (contest.isTurnedOff) {
      resolvedStatus = CONTEST_STATUS.ENDED;
    } else if (isManual) {
      resolvedStatus = (contest.status === CONTEST_STATUS.LIVE || contest.status === 'live')
        ? CONTEST_STATUS.LIVE
        : CONTEST_STATUS.DRAFT;
    } else if (contest.status !== CONTEST_STATUS.DRAFT && contest.status !== CONTEST_STATUS.ARCHIVED) {
      const start = contest.startTime ? new Date(contest.startTime).getTime() : 0;
      const end = contest.endTime ? new Date(contest.endTime).getTime() + (contest.gracePeriodMinutes || 0) * 60 * 1000 : 0;
      if (start && now < start) resolvedStatus = CONTEST_STATUS.SCHEDULED;
      else if (start && end && now >= start && now <= end) resolvedStatus = CONTEST_STATUS.LIVE;
      else if (end && now > end) resolvedStatus = CONTEST_STATUS.ENDED;
      else resolvedStatus = contest.status || CONTEST_STATUS.DRAFT;
    }

    return {
      id: contest.id,
      mode: contest.mode || 'contest',
      title: contest.title,
      description: contest.description,
      instructions: contest.instructions,
      startTime: contest.startTime,
      endTime: contest.endTime,
      durationMinutes: contest.durationMinutes,
      gracePeriodMinutes: contest.gracePeriodMinutes || 0,
      totalMarks,
      questionCount: questions.length,
      status: resolvedStatus,
      computedStatus: resolvedStatus,
      activationMode: contest.activationMode || 'scheduled',
      isTurnedOff: Boolean(contest.isTurnedOff),
      showTotalPointsEarned: canShowScore,
      resultVisibility: canShowScore ? (contest.resultVisibility || 'immediate') : 'hidden',
      enableMcq: contest.enableMcq === true,
      enableFillBlank: contest.enableFillBlank === true,
      enableCoding: contest.enableCoding !== false,
      expectedMcqCount: contest.expectedMcqCount || 0,
      mcqQuestionsPerParticipant: contest.mcqQuestionsPerParticipant || contest.expectedMcqCount || 0,
      expectedFillBlankCount: contest.expectedFillBlankCount || 0,
      fillBlankQuestionsPerParticipant: contest.fillBlankQuestionsPerParticipant || contest.expectedFillBlankCount || 0,
      expectedCodingCount: contest.expectedCodingCount || 2,
      questionsPerParticipant: contest.questionsPerParticipant ?? 2,
      proctorConfig: contest.proctorConfig || {},
      leaderboardConfig: contest.leaderboardConfig || {},
      sebConfig: sanitizeSebConfigForStudent(contest),
      assessmentMode: isChainedContest(contest) ? 'chained' : 'standard',
      stageSummaries: isChainedContest(contest) ? summarizeChainedStagesForStudent(contest, attempt) : [],
      attempt: attempt
        ? {
            id: attempt.id,
            userId: attempt.userId,
            status: attempt.status,
            startedAt: attempt.startedAt,
            submittedAt: attempt.submittedAt || attempt.updatedAt || null,
            endsAt: attemptTiming ? attemptTiming.endsAt : attempt.endsAt,
            remainingSeconds: attemptTiming ? attemptTiming.remainingSeconds : 0,
            completionTimeSeconds: attempt.completionTimeSeconds || 0,
            formattedTimeTaken: formatDuration(attempt.completionTimeSeconds || 0),
            currentStage: attempt.currentStage || null,
            unlockedStages: attempt.unlockedStages || [],
            stageResults: canShowScore
              ? (attempt.stageResults || [])
              : (attempt.stageResults || []).map(sanitizeStageResultForStudent).filter(Boolean),
            disqualifiedAtStage: attempt.disqualifiedAtStage || null,
            mcqScore: canShowScore ? (attempt.mcqScore || 0) : null,
            fillBlankScore: canShowScore ? (attempt.fillBlankScore || 0) : null,
            codingScore: canShowScore ? (attempt.codingScore || 0) : null,
            baselineFaceUrl: attempt.baselineFaceUrl || null,
            totalScore: canShowScore ? (attempt.totalScore ?? attempt.finalScore ?? 0) : null,
            finalScore: canShowScore ? (attempt.finalScore ?? attempt.totalScore ?? 0) : null,
          }
        : null,
    };
  }

  computeAttemptTimingForStage(attempt, contest) {
    const isManual = contest.activationMode === 'manual';
    if (!isChainedContest(contest)) {
      return calculateAttemptTiming(
        attempt.startedAt,
        contest.durationMinutes,
        contest.endTime,
        contest.gracePeriodMinutes || 0,
        attempt.extensionSeconds || 0,
        isManual
      );
    }
    const stages = getOrderedStages(contest);
    const activeStage = stages.find((s) => Number(s.stageOrder) === Number(attempt.currentStage)) || stages[0];
    if (attempt.stageAwaitingStart) {
      const stageDurationSecs =
        (Math.max(1, Number(activeStage?.durationMinutes) || Number(contest.durationMinutes) || 30)) * 60;
      return {
        remainingSeconds: stageDurationSecs,
        endsAt: null,
        isExpired: false,
      };
    }
    const stageStartedAt = attempt.stageStartedAt || attempt.startedAt;
    return calculateAttemptTiming(
      stageStartedAt,
      activeStage?.durationMinutes || contest.durationMinutes,
      contest.endTime,
      contest.gracePeriodMinutes || 0,
      attempt.extensionSeconds || 0,
      isManual
    );
  }

  async resolveCandidateIndex(contestId, user) {
    let candidateIndex = -1;
    try {
      const assignments = await assignmentRepository.findByContest(contestId);
      const sorted = (assignments || []).slice().sort((a, b) =>
        String(a.participantId || a.id).localeCompare(String(b.participantId || b.id))
      );
      candidateIndex = sorted.findIndex((a) => a.participantId === user.userId);
    } catch (_) {
      candidateIndex = -1;
    }

    if (candidateIndex < 0) {
      try {
        const attempts = await attemptRepository.findByContest(contestId);
        const userAttemptIndex = (attempts || []).findIndex((att) => att.userId === user.userId);
        candidateIndex = userAttemptIndex >= 0 ? userAttemptIndex : (attempts?.length || 0);
      } catch (_) {
        candidateIndex = 0;
      }
    }
    return candidateIndex;
  }

  async allocateChainedStageQuestions(contest, user, preloadedQuestions = null) {
    const contestId = contest.id || contest._id;
    const allQuestions = preloadedQuestions || (await questionRepository.findByContest(contestId));
    const stages = getOrderedStages(contest);
    const candidateIndex = await this.resolveCandidateIndex(contestId, user);

    const stageAllocations = {};
    const flatAssignedIds = [];

    for (const st of stages) {
      const sOrder = Number(st.stageOrder);
      const stagePool = allQuestions.filter((q) => Number(q.stageOrder) === sOrder);

      const mcqPool = sortQuestionsDeterministic(
        stagePool.filter((q) => st.enableMcq && q.type === 'mcq' && q.includeInRandomPool !== false)
      );
      const fillPool = sortQuestionsDeterministic(
        stagePool.filter((q) => st.enableFillBlank && q.type === 'fill_blank' && q.includeInRandomPool !== false)
      );
      const codingPool = sortQuestionsDeterministic(
        stagePool.filter((q) => st.enableCoding && q.type === 'coding' && q.includeInRandomPool !== false)
      );

      const limitMcq = st.enableMcq
        ? Math.min(mcqPool.length, Number(st.mcqQuestionsPerParticipant) || mcqPool.length)
        : 0;
      const limitFill = st.enableFillBlank
        ? Math.min(fillPool.length, Number(st.fillBlankQuestionsPerParticipant) || fillPool.length)
        : 0;
      const limitCoding = st.enableCoding
        ? Math.min(codingPool.length, Number(st.questionsPerParticipant) || codingPool.length)
        : 0;

      const selectedIds = [
        ...selectRoundRobinSubset(mcqPool, limitMcq, candidateIndex),
        ...selectRoundRobinSubset(fillPool, limitFill, candidateIndex),
        ...selectRoundRobinSubset(codingPool, limitCoding, candidateIndex),
      ].map(String);

      stageAllocations[String(sOrder)] = selectedIds;
      flatAssignedIds.push(...selectedIds);
    }

    return { stageAllocations, assignedQuestionIds: flatAssignedIds };
  }

  async allocateParticipantQuestions(contest, user, preloadedQuestions = null) {
    const contestId = contest.id || contest._id;
    const allQuestions = filterContestEnabledQuestions(
      contest,
      preloadedQuestions || (await questionRepository.findByContest(contestId))
    );

    const mcqPool = sortQuestionsDeterministic(
      allQuestions.filter((q) => q.type === 'mcq' && q.includeInRandomPool !== false)
    );
    const fillPool = sortQuestionsDeterministic(
      allQuestions.filter((q) => q.type === 'fill_blank' && q.includeInRandomPool !== false)
    );
    const codingPool = sortQuestionsDeterministic(
      allQuestions.filter((q) => q.type === 'coding' && q.includeInRandomPool !== false)
    );

    const limitMcq = contest.enableMcq === false
      ? 0
      : Math.min(
          mcqPool.length,
          Number(contest.mcqQuestionsPerParticipant) || Number(contest.expectedMcqCount) || mcqPool.length
        );
    const limitFill = contest.enableFillBlank === false
      ? 0
      : Math.min(
          fillPool.length,
          Number(contest.fillBlankQuestionsPerParticipant) || Number(contest.expectedFillBlankCount) || fillPool.length
        );
    const limitCoding = contest.enableCoding === false
      ? 0
      : Math.min(codingPool.length, Math.max(1, contest.questionsPerParticipant || 2));

    // Resolve candidate's deterministic index once for Round Robin pooling across all 3 pools
    let candidateIndex = -1;
    try {
      const assignments = await assignmentRepository.findByContest(contestId);
      const sorted = (assignments || []).slice().sort((a, b) =>
        String(a.participantId || a.id).localeCompare(String(b.participantId || b.id))
      );
      candidateIndex = sorted.findIndex((a) => a.participantId === user.userId);
    } catch (_) {
      candidateIndex = -1;
    }

    if (candidateIndex < 0) {
      try {
        const attempts = await attemptRepository.findByContest(contestId);
        const userAttemptIndex = (attempts || []).findIndex((att) => att.userId === user.userId);
        candidateIndex = userAttemptIndex >= 0 ? userAttemptIndex : (attempts?.length || 0);
      } catch (_) {
        candidateIndex = 0;
      }
    }

    const selectedMcqIds = selectRoundRobinSubset(mcqPool, limitMcq, candidateIndex);
    const selectedFillIds = selectRoundRobinSubset(fillPool, limitFill, candidateIndex);
    const selectedCodingIds = selectRoundRobinSubset(codingPool, limitCoding, candidateIndex);

    // Structured progression order: MCQ -> Fill in the Blanks -> Coding
    return [...selectedMcqIds, ...selectedFillIds, ...selectedCodingIds];
  }

  async startAttempt(contestId, user, startMeta = {}) {
    let contest = await contestRepository.findById(contestId);
    if (!contest) throw ApiError.notFound('Contest not found');

    if (contest.isTurnedOff) {
      throw ApiError.badRequest('This assessment has been turned off by the administrator.', 'CONTEST_OFF');
    }

    const now = Date.now();
    const isManual = contest.activationMode === 'manual';
    const isLive = contest.status === 'live' || contest.status === CONTEST_STATUS.LIVE;
    const startWindow = contest.startTime ? new Date(contest.startTime).getTime() : 0;
    const endWindow = contest.endTime
      ? new Date(contest.endTime).getTime() + (contest.gracePeriodMinutes || 0) * 60 * 1000
      : 0;

    if (isManual) {
      if (!isLive && !user.isSuperAdmin) {
        throw ApiError.badRequest('Assessment is currently turned OFF by the administrator.', 'CONTEST_NOT_LIVE');
      }
    } else {
      // Scheduled Mode
      if (contest.status === CONTEST_STATUS.DRAFT && !user.isSuperAdmin) {
        throw ApiError.badRequest('Assessment is currently in draft mode.', 'CONTEST_DRAFT');
      }
      if (startWindow && now < startWindow && !user.isSuperAdmin) {
        throw ApiError.badRequest('Contest has not started yet. Please wait for start time.', 'CONTEST_NOT_STARTED');
      }
      if (endWindow && now > endWindow && !user.isSuperAdmin) {
        throw ApiError.badRequest('Contest window has ended.', 'CONTEST_ENDED');
      }
      if (!startWindow || !endWindow) {
        if (!isLive && !user.isSuperAdmin) {
          throw ApiError.badRequest('Contest timeline is not configured.', 'CONTEST_NOT_CONFIGURED');
        }
      }
    }

    if (contest.sebConfig?.enabled && !user.isSuperAdmin) {
      const activeSebTokens = await sebLaunchTokenRepository.findActiveByContestAndUser(
        contestId,
        user.userId
      );
      verifySebRequest({
        contest,
        headers: startMeta.headers || {},
        body: startMeta,
        portalBaseUrl: startMeta.portalBaseUrl,
        apiBaseUrl: startMeta.apiBaseUrl,
        extraConfigKeys: activeSebTokens.map((t) => t.configKey).filter(Boolean),
        hasVerifiedHandoff: activeSebTokens.some((t) => Boolean(t.exchangedInSeb)),
      });
    }

    // Auto-assign student if not assigned
    let participant = await participantRepository.findById(user.userId);
    if (!participant && user.email) {
      participant = await participantRepository.findByEmail(user.email.toLowerCase());
    }
    const teamId = participant?.teamId || null;
    const pId = participant?.id || user.userId;
    const isAssigned = await assignmentsService.isUserEnrolled(contest.id, user);

    if (!isAssigned && !user.isSuperAdmin && user.role !== 'admin') {
      if (contest.mode === 'assessment_drive') {
        throw ApiError.forbidden(
          'You are not enrolled in this assessment or your access has been removed.',
          'NOT_ENROLLED'
        );
      }
      await assignmentRepository.create({
        contestId: contest.id,
        participantId: pId,
        teamId: null,
        assignedAt: new Date().toISOString(),
      });
    }

    if (
      (contest.questionBankId || contest.questionBankCode) &&
      (await questionRepository.findByContest(contestId)).length === 0
    ) {
      const synced = await syncContestWithQuestionBank(contest);
      if (synced) {
        contest = synced;
      }
    }

    const requiresMandatoryMediaProctor =
      Boolean(contest.proctorConfig?.enabled && contest.proctorConfig?.enableWebcam !== false);

    // Check optional baseline face capture poses (Front, Left, Right) & rules acknowledgment
    let resolvedBaselineFaceUrl = typeof startMeta.baselineFaceUrl === 'string' ? startMeta.baselineFaceUrl : null;
    let resolvedBaselineFaceKey = null;
    if (!resolvedBaselineFaceUrl && startMeta.baselineFaceDataUrl) {
      const frontSaved = await persistBaselinePose(startMeta.baselineFaceDataUrl, contestId, user.userId, 'baseline-front');
      resolvedBaselineFaceUrl = frontSaved.url;
      resolvedBaselineFaceKey = frontSaved.key;
    }

    const [leftSaved, rightSaved] = await Promise.all([
      startMeta.baselineFaceLeftDataUrl
        ? persistBaselinePose(startMeta.baselineFaceLeftDataUrl, contestId, user.userId, 'baseline-left')
        : Promise.resolve({ url: null, key: null }),
      startMeta.baselineFaceRightDataUrl
        ? persistBaselinePose(startMeta.baselineFaceRightDataUrl, contestId, user.userId, 'baseline-right')
        : Promise.resolve({ url: null, key: null }),
    ]);

    const normalizedFaceSignature = sanitizeFaceSignature(startMeta.baselineFaceSignature);

    const incomingClientSessionId = typeof startMeta.clientSessionId === 'string' && startMeta.clientSessionId.trim()
      ? startMeta.clientSessionId.trim()
      : null;

    // Check existing attempt
    let attempt = await attemptRepository.findByContestAndUser(contestId, user.userId);

    if (attempt) {
      if (attempt.status === ATTEMPT_STATUS.SUBMITTED) {
        throw ApiError.attemptLocked();
      }
      const existingTiming = this.computeAttemptTimingForStage(attempt, contest);
      if (existingTiming.isExpired) {
        if (isChainedContest(contest)) {
          const adv = await this.advanceStage(contestId, user, 'stage_time_expired');
          if (!adv?.qualified || adv?.completedAllStages) {
            throw ApiError.attemptLocked('Contest time has expired. Your test has been submitted automatically.');
          }
          attempt = (await attemptRepository.findByContestAndUser(contestId, user.userId)) || attempt;
        } else {
          await this.finishAttempt(contestId, user, 'time_expired');
          throw ApiError.attemptLocked('Contest time has expired. Your test has been submitted automatically.');
        }
      }
      const resumeUpdates = {};
      if (!attempt.stageAwaitingStart && existingTiming.endsAt && attempt.endsAt !== existingTiming.endsAt) {
        resumeUpdates.endsAt = existingTiming.endsAt;
      }
      if (resolvedBaselineFaceUrl && !attempt.baselineFaceUrl) resumeUpdates.baselineFaceUrl = resolvedBaselineFaceUrl;
      if (resolvedBaselineFaceKey && !attempt.baselineFaceKey) resumeUpdates.baselineFaceKey = resolvedBaselineFaceKey;
      if (leftSaved.url && !attempt.baselineFaceLeftUrl) resumeUpdates.baselineFaceLeftUrl = leftSaved.url;
      if (leftSaved.key && !attempt.baselineFaceLeftKey) resumeUpdates.baselineFaceLeftKey = leftSaved.key;
      if (rightSaved.url && !attempt.baselineFaceRightUrl) resumeUpdates.baselineFaceRightUrl = rightSaved.url;
      if (rightSaved.key && !attempt.baselineFaceRightKey) resumeUpdates.baselineFaceRightKey = rightSaved.key;
      if (normalizedFaceSignature && !attempt.baselineFaceSignature) {
        resumeUpdates.baselineFaceSignature = normalizedFaceSignature;
      }
      if (startMeta.privacyAccepted && !attempt.privacyAccepted) {
        resumeUpdates.privacyAccepted = true;
        resumeUpdates.privacyAcceptedAt = new Date().toISOString();
      }
      if (incomingClientSessionId && !attempt.clientSessionId) resumeUpdates.clientSessionId = incomingClientSessionId;
      if (startMeta.rulesAccepted && !attempt.rulesAccepted) {
        resumeUpdates.rulesAccepted = true;
        resumeUpdates.rulesAcceptedAt = new Date().toISOString();
      }
      if (Object.keys(resumeUpdates).length > 0) {
        attempt = await attemptRepository.update(attempt.id, resumeUpdates);
      }
      return attempt;
    }

    if (
      requiresMandatoryMediaProctor &&
      !user.isSuperAdmin &&
      !resolvedBaselineFaceUrl &&
      !resolvedBaselineFaceKey &&
      !startMeta.mediaVerified
    ) {
      throw ApiError.badRequest(
        'Camera & microphone access with face verification is mandatory before starting this proctored assessment.',
        'PROCTOR_MEDIA_REQUIRED'
      );
    }

    // Server-authoritative start & endsAt calculation
    const startedAt = new Date().toISOString();
    const chained = isChainedContest(contest);
    const orderedStages = chained ? getOrderedStages(contest) : [];
    const firstStage = orderedStages[0] || null;
    const timing = calculateAttemptTiming(
      startedAt,
      chained ? (firstStage?.durationMinutes || contest.durationMinutes) : contest.durationMinutes,
      contest.endTime,
      contest.gracePeriodMinutes || 0,
      0,
      isManual
    );

    let assignedQuestionIds = undefined;
    let stageAllocations = undefined;
    const rawContestQ = await questionRepository.findByContest(contestId);
    if (chained) {
      const alloc = await this.allocateChainedStageQuestions(contest, user, rawContestQ);
      stageAllocations = alloc.stageAllocations;
      assignedQuestionIds = alloc.assignedQuestionIds;
    } else {
      const allQ = filterContestEnabledQuestions(contest, rawContestQ);
      if (shouldAllocatePoolsForContest(contest, allQ)) {
        assignedQuestionIds = await this.allocateParticipantQuestions(contest, user, allQ);
      }
    }

    attempt = await attemptRepository.create({
      contestId,
      userId: user.userId,
      userName: user.name,
      userRoll: user.rollNumber,
      status: ATTEMPT_STATUS.IN_PROGRESS,
      startedAt,
      endsAt: timing.endsAt,
      extensionSeconds: 0,
      finalScore: 0,
      activeSessionId: Math.random().toString(36).substring(7),
      clientSessionId: incomingClientSessionId,
      loginCount: 1,
      assignedQuestionIds,
      ...(chained && firstStage
        ? {
            currentStage: firstStage.stageOrder,
            unlockedStages: [firstStage.stageOrder],
            stageStartedAt: startedAt,
            stageAllocations,
            stageResults: [],
          }
        : {}),
      rulesAccepted: Boolean(startMeta.rulesAccepted),
      rulesAcceptedAt: startMeta.rulesAccepted ? startedAt : null,
      privacyAccepted: Boolean(startMeta.privacyAccepted),
      privacyAcceptedAt: startMeta.privacyAccepted ? startedAt : null,
      baselineFaceUrl: resolvedBaselineFaceUrl,
      baselineFaceKey: resolvedBaselineFaceKey,
      baselineFaceLeftUrl: leftSaved.url || null,
      baselineFaceLeftKey: leftSaved.key || null,
      baselineFaceRightUrl: rightSaved.url || null,
      baselineFaceRightKey: rightSaved.key || null,
      baselineFaceSignature: normalizedFaceSignature || null,
    });

    // Store active session token in Redis so multi-replica instances see concurrent logins immediately
    if (incomingClientSessionId) {
      try {
        const sessionTtl = Math.max(7200, Number(timing?.durationSeconds || 3600) + 7200);
        await getRedis().set(`session:active:${attempt.id}`, incomingClientSessionId, 'EX', sessionTtl);
      } catch (_) {}
    }

    // Mark attendance Present automatically
    const existingAttendance = await attendanceRepository.findByContestAndUser(contestId, user.userId);

    if (existingAttendance) {
      await attendanceRepository.update(existingAttendance.id, {
        status: 'present',
        testStartTimestamp: startedAt,
        ...(resolvedBaselineFaceUrl ? { baselineFaceUrl: resolvedBaselineFaceUrl } : {}),
        ...(resolvedBaselineFaceKey ? { baselineFaceKey: resolvedBaselineFaceKey } : {}),
      });
    } else {
      await attendanceRepository.create({
        contestId,
        userId: user.userId,
        userName: user.name,
        rollNumber: user.rollNumber,
        teamId: participant?.teamId || null,
        status: 'present',
        loginStatus: 'Logged in',
        loginTimestamp: startedAt,
        testStartTimestamp: startedAt,
        submitTimestamp: null,
        durationMinutes: 0,
        ...(resolvedBaselineFaceUrl ? { baselineFaceUrl: resolvedBaselineFaceUrl } : {}),
        ...(resolvedBaselineFaceKey ? { baselineFaceKey: resolvedBaselineFaceKey } : {}),
      });
    }

    return attempt;
  }

  async getAttemptState(contestId, user, sessionMeta = {}) {
    let contest = await contestRepository.findById(contestId);
    if (!contest) throw ApiError.notFound('Contest not found');

    if (contest.mode === 'assessment_drive' && !user?.isSuperAdmin && user?.role !== 'admin') {
      const enrolled = await assignmentsService.isUserEnrolled(contestId, user);
      if (!enrolled) {
        throw ApiError.forbidden(
          'Your access to this assessment has been removed.',
          'NOT_ENROLLED'
        );
      }
    }

    let attempt = await attemptRepository.findByContestAndUser(contestId, user.userId);
    if (!attempt) {
      throw ApiError.badRequest('Attempt not started. Please call start first.');
    }

    // Multiple-login session conflict check during live proctored attempt
    const incomingSessionId = typeof sessionMeta.clientSessionId === 'string' && sessionMeta.clientSessionId.trim()
      ? sessionMeta.clientSessionId.trim()
      : null;

    if (
      attempt.status === ATTEMPT_STATUS.IN_PROGRESS &&
      incomingSessionId &&
      contest.proctorConfig?.enabled &&
      contest.proctorConfig?.detectMultipleLogin !== false
    ) {
      const redisClient = getRedis();
      const sessionKey = `session:active:${attempt.id}`;
      let activeSessionInRedis = null;
      try {
        activeSessionInRedis = await redisClient.get(sessionKey);
      } catch (_) {}

      const knownSessionId = activeSessionInRedis || attempt.clientSessionId;
      const sessionTtl = Math.max(7200, (Number(contest.durationMinutes || 60) * 60) + 7200);

      if (knownSessionId && knownSessionId !== incomingSessionId) {
        const nowIso = new Date().toISOString();
        const nextLoginCount = (attempt.loginCount || 1) + 1;
        try {
          await redisClient.set(sessionKey, incomingSessionId, 'EX', sessionTtl);
        } catch (_) {}
        attempt = await attemptRepository.update(attempt.id, {
          clientSessionId: incomingSessionId,
          loginCount: nextLoginCount,
          lastMultipleLoginAt: nowIso,
        });
        await proctorEventRepository.create({
          contestId,
          attemptId: attempt.id,
          userId: user.userId,
          userName: user.name,
          userRoll: user.rollNumber,
          type: 'multiple_login',
          severity: 'high',
          details: {
            reason: 'Multiple active browser sessions detected for the same candidate.',
            loginCount: nextLoginCount,
            ip: sessionMeta.ip || '',
            userAgent: sessionMeta.userAgent || '',
          },
          createdAt: nowIso,
        });
        const io = getSocketServer();
        if (io) {
          io.to(`admin:contest:${contestId}`).emit('proctor:violation', {
            contestId,
            attemptId: attempt.id,
            userId: user.userId,
            userName: user.name,
            userRoll: user.rollNumber,
            type: 'multiple_login',
            severity: 'high',
            createdAt: nowIso,
          });
          io.to(`attempt:${attempt.id}`).emit('attempt:session-conflict', {
            contestId,
            attemptId: attempt.id,
            newSessionId: incomingSessionId,
          });
        }
      } else {
        try {
          await redisClient.set(sessionKey, incomingSessionId, 'EX', sessionTtl);
        } catch (_) {}
        if (!attempt.clientSessionId) {
          attempt = await attemptRepository.update(attempt.id, { clientSessionId: incomingSessionId });
        }
      }
    }

    const isManual = contest.activationMode === 'manual';
    const chained = isChainedContest(contest);
    if (contest.isTurnedOff && attempt.status === ATTEMPT_STATUS.IN_PROGRESS) {
      attempt = await this.finishAttempt(contestId, user, 'contest_turned_off');
    }

    let timing = this.computeAttemptTimingForStage(attempt, contest);

    if (timing.isExpired && attempt.status === ATTEMPT_STATUS.IN_PROGRESS) {
      if (chained) {
        await this.advanceStage(contestId, user, 'stage_time_expired');
        attempt = await attemptRepository.findByContestAndUser(contestId, user.userId);
        timing = this.computeAttemptTimingForStage(attempt, contest);
      } else {
        attempt = await this.finishAttempt(contestId, user, 'time_expired');
      }
    }

    if (
      contest.sebConfig?.enabled &&
      attempt.status === ATTEMPT_STATUS.IN_PROGRESS &&
      !user.isSuperAdmin
    ) {
      const activeSebTokens = await sebLaunchTokenRepository.findActiveByContestAndUser(
        contestId,
        user.userId
      );
      verifySebRequest({
        contest,
        headers: sessionMeta?.headers || {},
        body: sessionMeta || {},
        portalBaseUrl: sessionMeta?.portalBaseUrl,
        apiBaseUrl: sessionMeta?.apiBaseUrl,
        extraConfigKeys: activeSebTokens.map((t) => t.configKey).filter(Boolean),
        hasVerifiedHandoff: activeSebTokens.some((t) => Boolean(t.exchangedInSeb)),
      });
    }

    // Fetch questions sanitized for student (strictly adhering to assigned questions & active chained stage)
    const rawContestQ = await questionRepository.findByContest(contestId);
    let questions = chained ? rawContestQ : filterContestEnabledQuestions(contest, rawContestQ);
    if (questions.length === 0 && (contest.questionBankId || contest.questionBankCode)) {
      const synced = await syncContestWithQuestionBank(contest);
      if (synced) {
        contest = synced;
        const resynced = await questionRepository.findByContest(contestId);
        questions = chained ? resynced : filterContestEnabledQuestions(contest, resynced);
      }
    }

    if (chained) {
      if (!attempt.stageAllocations) {
        const alloc = await this.allocateChainedStageQuestions(contest, user, questions);
        attempt.stageAllocations = alloc.stageAllocations;
        attempt.assignedQuestionIds = alloc.assignedQuestionIds;
        const firstOrder = getOrderedStages(contest)[0]?.stageOrder || 1;
        attempt.currentStage = attempt.currentStage || firstOrder;
        attempt.unlockedStages = attempt.unlockedStages || [firstOrder];
        await attemptRepository.update(attempt.id, {
          stageAllocations: attempt.stageAllocations,
          assignedQuestionIds: attempt.assignedQuestionIds,
          currentStage: attempt.currentStage,
          unlockedStages: attempt.unlockedStages,
        });
      }
      const activeStageOrder = Number(attempt.currentStage) || 1;
      const stageIds = attempt.stageAllocations?.[String(activeStageOrder)];
      if (Array.isArray(stageIds)) {
        const stageSet = new Set(stageIds.map(String));
        questions = questions.filter((q) => stageSet.has(String(q.id || q._id)));
      } else {
        questions = questions.filter((q) => Number(q.stageOrder) === activeStageOrder);
      }
    } else {
      if ((!attempt.assignedQuestionIds || !attempt.assignedQuestionIds.length) && shouldAllocatePoolsForContest(contest, questions)) {
        attempt.assignedQuestionIds = await this.allocateParticipantQuestions(contest, user, questions);
        await attemptRepository.update(attempt.id, { assignedQuestionIds: attempt.assignedQuestionIds });
      }

      if (attempt.assignedQuestionIds && attempt.assignedQuestionIds.length > 0) {
        const assignedSet = new Set(attempt.assignedQuestionIds.map(String));
        questions = questions.filter((q) => assignedSet.has(String(q.id)) || assignedSet.has(String(q._id)));
      }
    }
    const sanitizedQuestions = sortQuestionsDeterministic(questions).map((q) => sanitizeQuestionForStudent(q));

    const allSections = await sectionRepository.findByContest(contestId);
    const activeStageOrder = chained ? Number(attempt.currentStage) || 1 : null;
    const sections = chained
      ? allSections.filter((s) => Number(s.stageOrder) === activeStageOrder)
      : allSections;
    let rawSectionList = [];
    if (sections.length > 0) {
      const mapped = sections
        .map((sec) => ({
          _id: sec.id || sec._id,
          id: sec.id || sec._id,
          title: sec.title,
          sectionType: sec.sectionType,
          order: sec.order || 0,
          questions: sanitizedQuestions.filter((q) => q.sectionId === (sec.id || sec._id)),
        }))
        .filter((sec) => sec.questions.length > 0);
      const placedIds = new Set(mapped.flatMap((s) => s.questions.map((q) => q.id)));
      const unplaced = sanitizedQuestions.filter((q) => !placedIds.has(q.id));
      rawSectionList = [...mapped];
      if (unplaced.length > 0) {
        rawSectionList.push({
          _id: 'additional_section',
          id: 'additional_section',
          title: 'Additional Questions',
          order: 99,
          questions: unplaced,
        });
      }
    } else {
      rawSectionList = [
        {
          _id: 'default_section',
          id: 'default_section',
          title: 'General Assessment',
          order: 0,
          questions: sanitizedQuestions,
        },
      ];
    }

    const sectionList = rawSectionList.sort((a, b) => {
      const rankDiff = getSectionRank(a) - getSectionRank(b);
      if (rankDiff !== 0) return rankDiff;
      return (a.order || 0) - (b.order || 0);
    });

    const savedAnswers = await answerRepository.findByAttempt(attempt.id);

    const canShowScore = canCandidateViewScores(contest);

    const existingSubmissions = await submissionRepository.findByAttempt(attempt.id);
    const submissionCounts = {};
    (existingSubmissions || []).forEach((s) => {
      if (s.questionId) {
        submissionCounts[s.questionId] = (submissionCounts[s.questionId] || 0) + 1;
      }
    });

    let activeViolationCount = 0;
    try {
      const attemptEvents = await proctorEventRepository.findByAttempt(attempt.id);
      activeViolationCount = (attemptEvents || []).filter(
        (ev) => ev.type !== 'periodic_check' && ev.severity !== 'clean' && !NON_STRIKE_PROCTOR_TYPES.has(ev.type)
      ).length;
    } catch (_) {}

    const codeRunCooldownSeconds = contest.codeRunCooldownSeconds ?? 30;
    const maxCodeSubmissions = contest.maxCodeSubmissions ?? 3;

    const maxContestSecs = (Number(contest.durationMinutes) || 30) * 60 + (attempt.extensionSeconds || 0);
    const rawCompletionSecs = attempt.completionTimeSeconds != null
      ? attempt.completionTimeSeconds
      : (attempt.submittedAt && attempt.startedAt
          ? Math.max(0, Math.floor((new Date(attempt.submittedAt).getTime() - new Date(attempt.startedAt).getTime()) / 1000))
          : null);
    const completionSecs = rawCompletionSecs != null && maxContestSecs > 0
      ? Math.min(rawCompletionSecs, maxContestSecs)
      : rawCompletionSecs;
    const formattedTime = formatDuration(completionSecs);

    const activeStageMeta = chained
      ? getOrderedStages(contest).find((s) => Number(s.stageOrder) === Number(attempt.currentStage)) || null
      : null;
    const stageSummaries = chained ? summarizeChainedStagesForStudent(contest, attempt) : [];
    const stageAwaitingStart = Boolean(chained && attempt.stageAwaitingStart && attempt.status === ATTEMPT_STATUS.IN_PROGRESS);
    const stageWaitingUntil = stageAwaitingStart ? (attempt.stageWaitingUntil || null) : null;
    const waitRemainingSeconds = stageWaitingUntil
      ? Math.max(0, Math.ceil((new Date(stageWaitingUntil).getTime() - Date.now()) / 1000))
      : 0;

    return {
      contest: {
        id: contest.id,
        mode: contest.mode || 'contest',
        title: contest.title,
        description: contest.description,
        instructions: contest.instructions,
        assessmentMode: chained ? 'chained' : 'standard',
        stageSummaries,
        activeStage: activeStageMeta
          ? {
              stageOrder: activeStageMeta.stageOrder,
              title: activeStageMeta.title,
              stageType: activeStageMeta.stageType || 'standard',
              durationMinutes: activeStageMeta.durationMinutes,
              passingCriteria: activeStageMeta.passingCriteria,
              ...(activeStageMeta.stageType === 'vibe_debug'
                ? {
                    vibeConfig: {
                      maxPromptsPerQuestion: Math.min(30, Math.max(1, Number(activeStageMeta?.vibeConfig?.maxPromptsPerQuestion) || 8)),
                      promptCooldownSeconds: Math.min(60, Math.max(0, Number(activeStageMeta?.vibeConfig?.promptCooldownSeconds ?? 8))),
                      debugBugCount: Math.min(5, Math.max(1, Number(activeStageMeta?.vibeConfig?.debugBugCount) || 2)),
                      primaryProvider: activeStageMeta?.vibeConfig?.primaryProvider || 'auto',
                    },
                  }
                : {}),
            }
          : null,
        enableMcq: chained ? Boolean(activeStageMeta?.enableMcq) : contest.enableMcq !== false,
        enableFillBlank: chained ? Boolean(activeStageMeta?.enableFillBlank) : contest.enableFillBlank === true,
        enableCoding: chained ? Boolean(activeStageMeta?.enableCoding) : contest.enableCoding !== false,
        expectedMcqCount: contest.expectedMcqCount || 0,
        expectedFillBlankCount: contest.expectedFillBlankCount || 0,
        durationMinutes: chained ? (activeStageMeta?.durationMinutes || contest.durationMinutes || 30) : (contest.durationMinutes || 30),
        proctorConfig: contest.proctorConfig || {},
        sebConfig: sanitizeSebConfigForStudent(contest),
        showTotalPointsEarned: canShowScore,
        feedbackEnabled: contest.mode !== 'assessment_drive' && Boolean(contest.feedbackEnabled),
        resultVisibility: canShowScore ? (contest.resultVisibility || 'immediate') : 'hidden',
        activationMode: contest.activationMode || 'scheduled',
        isTurnedOff: Boolean(contest.isTurnedOff),
        codeRunCooldownSeconds,
        maxCodeSubmissions,
      },
      attempt: {
        id: attempt.id,
        _id: attempt.id,
        userId: attempt.userId,
        userName: attempt.userName,
        rollNumber: attempt.rollNumber,
        status: attempt.status,
        startedAt: attempt.startedAt,
        endsAt: timing.endsAt,
        remainingSeconds: timing.remainingSeconds,
        currentStage: attempt.currentStage || null,
        unlockedStages: attempt.unlockedStages || [],
        stageAwaitingStart,
        stageWaitingUntil,
        waitRemainingSeconds,
        stageResults: canShowScore
          ? (attempt.stageResults || [])
          : (attempt.stageResults || []).map(sanitizeStageResultForStudent).filter(Boolean),
        disqualifiedAtStage: attempt.disqualifiedAtStage || null,
        finalScore: canShowScore ? attempt.finalScore : null,
        totalScore: canShowScore ? (attempt.finalScore ?? attempt.totalScore ?? 0) : null,
        mcqScore: canShowScore ? (attempt.mcqScore ?? 0) : null,
        fillBlankScore: canShowScore ? (attempt.fillBlankScore ?? 0) : null,
        codingScore: canShowScore ? (attempt.codingScore ?? 0) : null,
        baselineFaceUrl: attempt.baselineFaceUrl || null,
        baselineFaceSignature: attempt.baselineFaceSignature || null,
        vibeStates: sanitizeVibeStatesForStudent(attempt.vibeStates),
        violationCount: activeViolationCount,
        submittedAt: attempt.submittedAt,
        completionTimeSeconds: completionSecs,
        formattedTimeTaken: formattedTime,
      },
      id: attempt.id,
      _id: attempt.id,
      attemptId: attempt.id,
      userId: attempt.userId,
      userName: attempt.userName,
      rollNumber: attempt.rollNumber,
      assessmentMode: chained ? 'chained' : 'standard',
      currentStage: attempt.currentStage || null,
      unlockedStages: attempt.unlockedStages || [],
      stageAwaitingStart,
      stageWaitingUntil,
      waitRemainingSeconds,
      stageResults: canShowScore
        ? (attempt.stageResults || [])
        : (attempt.stageResults || []).map(sanitizeStageResultForStudent).filter(Boolean),
      stageSummaries,
      disqualifiedAtStage: attempt.disqualifiedAtStage || null,
      showTotalPointsEarned: canShowScore,
      resultVisibility: canShowScore ? (contest.resultVisibility || 'immediate') : 'hidden',
      totalScore: canShowScore ? (attempt.finalScore ?? attempt.totalScore ?? 0) : null,
      finalScore: canShowScore ? attempt.finalScore : null,
      mcqScore: canShowScore ? (attempt.mcqScore ?? 0) : null,
      fillBlankScore: canShowScore ? (attempt.fillBlankScore ?? 0) : null,
      codingScore: canShowScore ? (attempt.codingScore ?? 0) : null,
      baselineFaceUrl: attempt.baselineFaceUrl || null,
      baselineFaceSignature: attempt.baselineFaceSignature || null,
      vibeStates: sanitizeVibeStatesForStudent(attempt.vibeStates),
      submittedAt: attempt.submittedAt,
      startedAt: attempt.startedAt,
      completionTimeSeconds: completionSecs,
      formattedTimeTaken: formattedTime,
      status: attempt.status,
      remainingSeconds: timing.remainingSeconds,
      sections: stageAwaitingStart ? [] : sectionList,
      questions: stageAwaitingStart ? [] : sanitizedQuestions,
      savedAnswers,
      submissionCounts,
      codeRunCooldownSeconds,
      maxCodeSubmissions,
      lastRunTimestamps: attempt.lastRunTimestamps || {},
      serverTime: new Date().toISOString(),
    };
  }

  getActiveStageQuestionSet(attempt, contest) {
    if (!isChainedContest(contest)) return null;
    const activeStageOrder = Number(attempt?.currentStage) || 1;
    const stageIds = attempt?.stageAllocations?.[String(activeStageOrder)];
    if (Array.isArray(stageIds) && stageIds.length > 0) {
      return new Set(stageIds.map(String));
    }
    return null;
  }

  assertQuestionAllowedForAttempt(attempt, contest, questionId) {
    if (attempt?.assignedQuestionIds && attempt.assignedQuestionIds.length > 0) {
      const isAssigned = attempt.assignedQuestionIds.some((id) => String(id) === String(questionId));
      if (!isAssigned) {
        throw ApiError.badRequest('This challenge is not assigned to your examination session.', 'QUESTION_NOT_ASSIGNED');
      }
    }
    const activeSet = this.getActiveStageQuestionSet(attempt, contest);
    if (activeSet && !activeSet.has(String(questionId))) {
      throw ApiError.forbidden('This question is not unlocked in your current assessment stage.', 'STAGE_LOCKED');
    }
  }

  async saveAnswer(contestId, user, { questionId, selectedOptions, textAnswer, isMarkedForReview, draftCode, language }) {
    const contest = await contestRepository.findById(contestId);
    if (contest?.isTurnedOff) {
      throw ApiError.badRequest('This assessment has been turned off by the administrator.', 'CONTEST_OFF');
    }

    const attempt = await attemptRepository.findByContestAndUser(contestId, user.userId);
    if (!attempt) throw ApiError.notFound('Attempt not found');
    if (attempt.status === ATTEMPT_STATUS.SUBMITTED) {
      throw ApiError.attemptLocked();
    }
    this.assertQuestionAllowedForAttempt(attempt, contest, questionId);

    const saved = await answerRepository.upsertAnswer(attempt.id, questionId, {
      selectedOptions: selectedOptions || [],
      textAnswer: typeof textAnswer === 'string' ? textAnswer : '',
      isMarkedForReview: !!isMarkedForReview,
      draftCode: draftCode || '',
      language: language || '',
    });

    return { savedAt: saved.updatedAt || saved.createdAt };
  }

  async saveAnswersBatch(contestId, user, { answers = [] }) {
    if (!Array.isArray(answers) || answers.length === 0) {
      return { savedCount: 0, savedAt: new Date().toISOString() };
    }

    const contest = await contestRepository.findById(contestId);
    if (contest?.isTurnedOff) {
      throw ApiError.badRequest('This assessment has been turned off by the administrator.', 'CONTEST_OFF');
    }

    const attempt = await attemptRepository.findByContestAndUser(contestId, user.userId);
    if (!attempt) throw ApiError.notFound('Attempt not found');
    if (attempt.status === ATTEMPT_STATUS.SUBMITTED) {
      throw ApiError.attemptLocked();
    }

    const assignedSet =
      attempt.assignedQuestionIds && attempt.assignedQuestionIds.length > 0
        ? new Set(attempt.assignedQuestionIds.map(String))
        : null;
    const activeStageSet = this.getActiveStageQuestionSet(attempt, contest);

    // Deduplicate by questionId (last entry wins)
    const deduped = new Map();
    for (const item of answers) {
      if (item && item.questionId) {
        deduped.set(String(item.questionId), item);
      }
    }

    let savedCount = 0;
    let lastSavedAt = new Date().toISOString();

    for (const [qId, item] of deduped.entries()) {
      if (assignedSet && !assignedSet.has(qId)) {
        continue;
      }
      if (activeStageSet && !activeStageSet.has(qId)) {
        continue;
      }
      const saved = await answerRepository.upsertAnswer(attempt.id, qId, {
        selectedOptions: item.selectedOptions || [],
        textAnswer: typeof item.textAnswer === 'string' ? item.textAnswer : '',
        isMarkedForReview: !!item.isMarkedForReview,
        draftCode: item.draftCode || '',
        language: item.language || '',
      });
      savedCount++;
      lastSavedAt = saved.updatedAt || saved.createdAt || lastSavedAt;
    }

    return { savedCount, savedAt: lastSavedAt };
  }

  async runCode(contestId, user, { questionId, code, language, customInput }) {
    const contest = await contestRepository.findById(contestId);
    if (!contest) throw ApiError.notFound('Contest not found');
    if (contest.isTurnedOff) {
      throw ApiError.badRequest('This assessment has been turned off by the administrator.', 'CONTEST_OFF');
    }
    const cooldownSeconds = contest.codeRunCooldownSeconds ?? 30;

    const attempt = await attemptRepository.findByContestAndUser(contestId, user.userId);
    if (attempt) {
      this.assertQuestionAllowedForAttempt(attempt, contest, questionId);
    }
    if (attempt && cooldownSeconds > 0) {
      const lastRunTimestamps = attempt.lastRunTimestamps || {};
      const lastRun = lastRunTimestamps[questionId] || 0;
      const elapsed = Math.floor((Date.now() - lastRun) / 1000);
      if (elapsed < cooldownSeconds) {
        const remaining = cooldownSeconds - elapsed;
        throw ApiError.badRequest(`Code run cooling time active. Please wait ${remaining}s before running again.`);
      }
      lastRunTimestamps[questionId] = Date.now();
      await attemptRepository.update(attempt.id, { lastRunTimestamps });
    }

    const question = await questionRepository.findById(questionId);
    if (!question || question.type !== 'coding') {
      throw ApiError.badRequest('Question not found or not a coding challenge');
    }

    const cfg = question.codingConfig || {};
    const timeLimitMs = cfg.timeLimitMs || 2000;
    const memoryLimitMb = cfg.memoryLimitMb || 256;

    // If custom input provided, run against custom input
    if (customInput !== undefined && customInput !== null && customInput.trim()) {
      const execResult = await executionService.executeCode({
        code,
        language,
        input: customInput,
        timeLimitMs,
        memoryLimitMb,
        attemptId: attempt?.id || null,
        contestId,
        userId: user.userId,
        questionId,
      });

      return {
        isCustomInput: true,
        input: customInput,
        stdout: execResult.stdout,
        stderr: execResult.stderr,
        error: execResult.stderr || (execResult.verdict !== SUBMISSION_VERDICT.PASSED ? execResult.verdict : undefined),
        verdict: execResult.verdict,
        overallVerdict: execResult.verdict,
        timeMs: execResult.timeMs,
        passed: execResult.verdict === SUBMISSION_VERDICT.PASSED,
        cooldownSeconds,
      };
    }

    // Otherwise run against sample test cases (compiled once per run)
    const sampleCases = (cfg.testCases || []).filter((tc) => tc.isSample);
    const execResults = await executionService.executeBatch({
      code,
      language,
      testCases: sampleCases,
      timeLimitMs,
      memoryLimitMb,
      attemptId: attempt?.id || null,
      contestId,
      userId: user.userId,
      questionId,
    });
    const caseResults = [];

    for (let i = 0; i < sampleCases.length; i++) {
      const tc = sampleCases[i];
      const execResult = execResults[i] || {
        stdout: '',
        stderr: 'Execution result missing',
        verdict: SUBMISSION_VERDICT.RUNTIME_ERROR,
        timeMs: 0,
      };

      const isMatch = executionService.compareOutput(execResult.stdout, tc.expectedOutput);
      const verdict = execResult.verdict !== SUBMISSION_VERDICT.PASSED ? execResult.verdict : isMatch ? SUBMISSION_VERDICT.PASSED : SUBMISSION_VERDICT.FAILED;

      caseResults.push({
        caseNumber: i + 1,
        input: tc.input,
        expectedOutput: tc.expectedOutput,
        actualOutput: execResult.stdout,
        stderr: execResult.stderr,
        verdict,
        timeMs: execResult.timeMs,
        passed: verdict === SUBMISSION_VERDICT.PASSED,
      });
    }

    const allPassed = caseResults.every((c) => c.passed);
    const compileErrCase = caseResults.find((c) => c.verdict === SUBMISSION_VERDICT.COMPILE_ERROR);
    const runtimeErrCase = caseResults.find((c) => c.verdict === SUBMISSION_VERDICT.RUNTIME_ERROR);
    let overallVerdict = allPassed ? SUBMISSION_VERDICT.PASSED : SUBMISSION_VERDICT.FAILED;
    if (compileErrCase) {
      overallVerdict = SUBMISSION_VERDICT.COMPILE_ERROR;
    } else if (runtimeErrCase) {
      overallVerdict = SUBMISSION_VERDICT.RUNTIME_ERROR;
    }

    let updatedVibeState = null;
    let vibeAllTestsPassed = null;
    const activeVibeCtx = attempt ? this.getActiveVibeStageContext(contest, attempt) : null;
    if (attempt && activeVibeCtx) {
      const qKey = String(questionId);
      const currentVibes = { ...(attempt.vibeStates || {}) };
      const prevVibe = currentVibes[qKey] || {};

      if (overallVerdict === SUBMISSION_VERDICT.PASSED) {
        if (!prevVibe.debugTriggered) {
          const nextVibe = {
            ...prevVibe,
            phase: 'ready_for_debug',
            preDebugPassed: true,
            lastPassingCode: code,
            lastPassingLanguage: language,
            maxPrompts: activeVibeCtx.vibeConfig.maxPromptsPerQuestion,
          };
          currentVibes[qKey] = nextVibe;
          await attemptRepository.update(attempt.id, { vibeStates: currentVibes });
          updatedVibeState = sanitizeVibeStatesForStudent({ [qKey]: nextVibe })[qKey];
        } else {
          // In Manual Debug mode: verify all hidden + sample test cases when sample tests pass
          const allCases = cfg.testCases || [];
          let fullPassed = allPassed;
          let fullPassCount = caseResults.filter((c) => c.passed).length;
          let fullTotalCount = allCases.length || caseResults.length;
          let fullCaseResults = caseResults.map((c) => ({ ...c, isSample: true, isHidden: false }));

          if (allCases.length > sampleCases.length) {
            const hiddenAndAll = await executionService.executeBatch({
              code,
              language,
              testCases: allCases,
              timeLimitMs,
              memoryLimitMb,
              attemptId: attempt.id,
              contestId,
              userId: user.userId,
              questionId,
            });
            fullCaseResults = [];
            fullPassCount = 0;
            for (let j = 0; j < allCases.length; j++) {
              const htc = allCases[j];
              const hExec = hiddenAndAll[j] || {
                stdout: '',
                stderr: 'Execution result missing',
                verdict: SUBMISSION_VERDICT.RUNTIME_ERROR,
                timeMs: 0,
              };
              const hMatch = executionService.compareOutput(hExec.stdout, htc.expectedOutput);
              const hVerdict =
                hExec.verdict !== SUBMISSION_VERDICT.PASSED
                  ? hExec.verdict
                  : hMatch
                    ? SUBMISSION_VERDICT.PASSED
                    : SUBMISSION_VERDICT.FAILED;
              const hPassed = hVerdict === SUBMISSION_VERDICT.PASSED;
              if (hPassed) fullPassCount++;
              fullCaseResults.push({
                id: htc.id,
                isSample: !!htc.isSample,
                isHidden: !!htc.isHidden,
                verdict: hVerdict,
                passed: hPassed,
                timeMs: hExec.timeMs,
              });
            }
            fullPassed = fullTotalCount > 0 && fullPassCount === fullTotalCount;
          }

          vibeAllTestsPassed = fullPassed;
          if (fullPassed) {
            const qMarks = Number(question.marks) || 50;
            await submissionRepository.create({
              attemptId: attempt.id,
              contestId,
              userId: user.userId,
              questionId,
              code,
              language,
              verdict: SUBMISSION_VERDICT.PASSED,
              caseResults: fullCaseResults,
              score: qMarks,
              maxScore: qMarks,
              passedCases: fullPassCount,
              totalCases: fullTotalCount,
              percentage: 100,
              vibePhase: 'completed',
              createdAt: new Date().toISOString(),
            });
            await answerRepository.upsertAnswer(attempt.id, questionId, {
              draftCode: code,
              language,
            });
            const nextVibe = {
              ...prevVibe,
              phase: 'completed',
              debugPassed: true,
              promptLocked: true,
              debugTriggered: true,
              completedAt: new Date().toISOString(),
            };
            currentVibes[qKey] = nextVibe;
            await attemptRepository.update(attempt.id, { vibeStates: currentVibes });
            updatedVibeState = sanitizeVibeStatesForStudent({ [qKey]: nextVibe })[qKey];
          } else {
            updatedVibeState = sanitizeVibeStatesForStudent({ [qKey]: prevVibe })[qKey];
          }
        }
      } else {
        if (prevVibe.debugTriggered) {
          vibeAllTestsPassed = false;
        }
        updatedVibeState = sanitizeVibeStatesForStudent({
          [qKey]: {
            maxPrompts: activeVibeCtx.vibeConfig.maxPromptsPerQuestion,
            ...prevVibe,
          },
        })[qKey];
      }
    }

    return {
      isCustomInput: false,
      overallVerdict,
      verdict: overallVerdict,
      error: compileErrCase?.stderr || runtimeErrCase?.stderr || undefined,
      cases: caseResults,
      totalCases: caseResults.length,
      passedCases: caseResults.filter((c) => c.passed).length,
      cooldownSeconds,
      ...(updatedVibeState ? { vibeState: updatedVibeState } : {}),
      ...(vibeAllTestsPassed !== null ? { vibeAllTestsPassed } : {}),
    };
  }

  async submitCode(contestId, user, { questionId, code, language }) {
    const contest = await contestRepository.findById(contestId);
    if (!contest) throw ApiError.notFound('Contest not found');
    if (contest.isTurnedOff) {
      throw ApiError.badRequest('This assessment has been turned off by the administrator.', 'CONTEST_OFF');
    }

    const attempt = await attemptRepository.findByContestAndUser(contestId, user.userId);
    if (!attempt) throw ApiError.notFound('Attempt not found');
    if (attempt.status === ATTEMPT_STATUS.SUBMITTED) {
      throw ApiError.attemptLocked();
    }
    this.assertQuestionAllowedForAttempt(attempt, contest, questionId);

    const maxSubmissions = contest?.maxCodeSubmissions ?? 5;
    const existingList = await submissionRepository.findByAttemptAndQuestion(attempt.id, questionId);
    const existingCount = existingList?.length || 0;
    if (existingCount >= maxSubmissions) {
      throw ApiError.badRequest(`Maximum code submissions limit reached (${maxSubmissions}/${maxSubmissions}). You cannot submit more solutions for this challenge.`);
    }

    const question = await questionRepository.findById(questionId);
    if (!question || question.type !== 'coding') {
      throw ApiError.badRequest('Invalid coding question');
    }

    const cfg = question.codingConfig || {};
    const testCases = cfg.testCases || [];
    const timeLimitMs = cfg.timeLimitMs || 2000;
    const memoryLimitMb = cfg.memoryLimitMb || 256;

    const execResults = await executionService.executeBatch({
      code,
      language,
      testCases,
      timeLimitMs,
      memoryLimitMb,
      attemptId: attempt.id,
      contestId,
      userId: user.userId,
      questionId,
    });
    const caseResults = [];
    let totalScore = 0;
    let earnedScore = 0;

    for (let i = 0; i < testCases.length; i++) {
      const tc = testCases[i];
      const weight = Number(tc.weight) || 1;
      totalScore += weight;

      const execResult = execResults[i] || {
        stdout: '',
        stderr: 'Execution result missing',
        verdict: SUBMISSION_VERDICT.RUNTIME_ERROR,
        timeMs: 0,
      };

      const isMatch = executionService.compareOutput(execResult.stdout, tc.expectedOutput);
      const verdict = execResult.verdict !== SUBMISSION_VERDICT.PASSED ? execResult.verdict : isMatch ? SUBMISSION_VERDICT.PASSED : SUBMISSION_VERDICT.FAILED;
      const passed = verdict === SUBMISSION_VERDICT.PASSED;

      if (passed) earnedScore += weight;

      caseResults.push({
        id: tc.id,
        isSample: !!tc.isSample,
        isHidden: !!tc.isHidden,
        verdict,
        passed,
        timeMs: execResult.timeMs,
        // Only include actual output/expected output for sample test cases!
        input: tc.isSample ? tc.input : undefined,
        expectedOutput: tc.isSample ? tc.expectedOutput : undefined,
        actualOutput: tc.isSample ? execResult.stdout : undefined,
        stderr: tc.isSample ? execResult.stderr : undefined,
      });
    }

    const passedCases = caseResults.filter((c) => c.passed).length;
    const totalCases = caseResults.length;
    const percentage = totalCases > 0 ? (passedCases / totalCases) * 100 : 0;
    const hasCompileError = caseResults.some((c) => c.verdict === SUBMISSION_VERDICT.COMPILE_ERROR);
    const hasRuntimeError = caseResults.some((c) => c.verdict === SUBMISSION_VERDICT.RUNTIME_ERROR);

    let overallVerdict = passedCases === totalCases ? SUBMISSION_VERDICT.PASSED : SUBMISSION_VERDICT.FAILED;
    if (hasCompileError) {
      overallVerdict = SUBMISSION_VERDICT.COMPILE_ERROR;
    } else if (hasRuntimeError && passedCases === 0) {
      overallVerdict = SUBMISSION_VERDICT.RUNTIME_ERROR;
    }

    const questionMarks = Number(question.marks) || totalScore || 10;
    const scaledEarnedScore = totalScore > 0 ? Math.round((earnedScore / totalScore) * questionMarks) : 0;

    const submission = await submissionRepository.create({
      attemptId: attempt.id,
      contestId,
      userId: user.userId,
      questionId,
      code,
      language,
      verdict: overallVerdict,
      caseResults,
      score: scaledEarnedScore,
      maxScore: questionMarks,
      passedCases,
      totalCases,
      percentage,
      createdAt: new Date().toISOString(),
    });

    // Also autosave current code draft
    await answerRepository.upsertAnswer(attempt.id, questionId, {
      draftCode: code,
      language,
    });

    // Strip hidden case details completely for client response
    const clientSafeCases = caseResults.map((c, idx) => ({
      caseNumber: idx + 1,
      isSample: c.isSample,
      isHidden: c.isHidden,
      verdict: c.verdict,
      passed: c.passed,
      timeMs: c.timeMs,
      input: c.isSample ? c.input : undefined,
      expectedOutput: c.isSample ? c.expectedOutput : undefined,
      actualOutput: c.isSample ? c.actualOutput : undefined,
      stderr: c.isSample ? c.stderr : undefined,
    }));

    // Emit live submission event
    const io = getSocketServer();
    if (io) {
      io.to(`admin:contest:${contestId}`).emit('submission:result', {
        submissionId: submission.id,
        userId: user.userId,
        userName: user.name,
        questionId,
        verdict: overallVerdict,
        passedCases,
        totalCases,
        score: scaledEarnedScore,
        maxScore: questionMarks,
      });
    }

    const activeVibeCtx = this.getActiveVibeStageContext(contest, attempt);
    let updatedVibeState = null;
    if (activeVibeCtx) {
      const qKey = String(questionId);
      const currentVibes = { ...(attempt.vibeStates || {}) };
      const prevVibe = currentVibes[qKey] || {};
      if (!prevVibe.debugTriggered && overallVerdict === SUBMISSION_VERDICT.PASSED) {
        const nextVibe = {
          ...prevVibe,
          phase: 'ready_for_debug',
          preDebugPassed: true,
          lastPassingCode: code,
          lastPassingLanguage: language,
          maxPrompts: activeVibeCtx.vibeConfig.maxPromptsPerQuestion,
        };
        currentVibes[qKey] = nextVibe;
        await attemptRepository.update(attempt.id, { vibeStates: currentVibes });
        updatedVibeState = sanitizeVibeStatesForStudent({ [qKey]: nextVibe })[qKey];
      } else if (prevVibe.debugTriggered && overallVerdict === SUBMISSION_VERDICT.PASSED) {
        const nextVibe = {
          ...prevVibe,
          phase: 'completed',
          debugPassed: true,
          promptLocked: true,
          completedAt: new Date().toISOString(),
        };
        currentVibes[qKey] = nextVibe;
        await attemptRepository.update(attempt.id, { vibeStates: currentVibes });
        updatedVibeState = sanitizeVibeStatesForStudent({ [qKey]: nextVibe })[qKey];
      } else {
        updatedVibeState = sanitizeVibeStatesForStudent({ [qKey]: prevVibe })[qKey];
      }
    }

    return {
      submissionId: submission.id,
      verdict: overallVerdict,
      passedCases,
      totalCases,
      earnedScore: scaledEarnedScore,
      maxScore: questionMarks,
      score: scaledEarnedScore,
      cases: clientSafeCases,
      submissionsUsed: existingCount + 1,
      maxSubmissions,
      remainingSubmissions: Math.max(0, maxSubmissions - (existingCount + 1)),
      ...(updatedVibeState ? { vibeState: updatedVibeState } : {}),
    };
  }

  getActiveVibeStageContext(contest, attempt) {
    if (!isChainedContest(contest)) return null;
    const stages = getOrderedStages(contest);
    const activeOrder = Number(attempt?.currentStage) || stages[0]?.stageOrder;
    const activeStage = stages.find((s) => Number(s.stageOrder) === activeOrder) || null;
    if (!activeStage || activeStage.stageType !== 'vibe_debug') return null;

    const rawCfg = activeStage.vibeConfig || {};
    return {
      stage: activeStage,
      vibeConfig: {
        maxPromptsPerQuestion: Math.min(30, Math.max(1, Number(rawCfg.maxPromptsPerQuestion) || 8)),
        promptCooldownSeconds: Math.min(60, Math.max(0, Number(rawCfg.promptCooldownSeconds ?? 8))),
        debugBugCount: Math.min(5, Math.max(1, Number(rawCfg.debugBugCount) || 2)),
        primaryProvider: ['auto', 'openai', 'gemini', 'groq'].includes(rawCfg.primaryProvider)
          ? rawCfg.primaryProvider
          : 'auto',
      },
    };
  }

  async generateVibeCode(contestId, user, { questionId, prompt, language }) {
    const contest = await contestRepository.findById(contestId);
    if (!contest) throw ApiError.notFound('Contest not found');
    if (contest.isTurnedOff) {
      throw ApiError.badRequest('This assessment has been turned off by the administrator.', 'CONTEST_OFF');
    }

    const attempt = await attemptRepository.findByContestAndUser(contestId, user.userId);
    if (!attempt) throw ApiError.notFound('Attempt not found');
    if (attempt.status === ATTEMPT_STATUS.SUBMITTED) {
      throw ApiError.attemptLocked();
    }
    this.assertQuestionAllowedForAttempt(attempt, contest, questionId);

    const vibeCtx = this.getActiveVibeStageContext(contest, attempt);
    if (!vibeCtx) {
      throw ApiError.badRequest('AI Vibe Coding is only available in a Vibe Coding & Debug stage.', 'VIBE_STAGE_REQUIRED');
    }

    const question = await questionRepository.findById(questionId);
    if (!question || question.type !== 'coding') {
      throw ApiError.badRequest('Invalid coding question for Vibe generation');
    }

    const qKey = String(questionId);
    const currentVibes = { ...(attempt.vibeStates || {}) };
    const existingVibe = currentVibes[qKey] || {};

    if (existingVibe.promptLocked || existingVibe.debugTriggered) {
      throw ApiError.forbidden(
        'AI Prompting is permanently locked after entering Debug mode. Fix the logical errors directly in the compiler.',
        'PROMPT_LOCKED'
      );
    }

    const maxPrompts = vibeCtx.vibeConfig.maxPromptsPerQuestion;
    const promptsUsed = Number(existingVibe.promptsUsed) || 0;
    if (promptsUsed >= maxPrompts) {
      throw ApiError.badRequest(
        `Maximum AI prompt limit (${maxPrompts}/${maxPrompts}) reached for this question.`,
        'VIBE_PROMPT_LIMIT'
      );
    }

    const cooldownSecs = vibeCtx.vibeConfig.promptCooldownSeconds;
    if (cooldownSecs > 0) {
      const redis = connectRedis();
      const cdKey = `vibe:cd:${attempt.id}:${qKey}`;
      const acquired = await redis.set(cdKey, '1', 'EX', cooldownSecs, 'NX');
      if (!acquired) {
        throw ApiError.badRequest(
          `Please wait ${cooldownSecs}s between AI prompt regenerations.`,
          'VIBE_COOLDOWN'
        );
      }
    }

    const generated = await vibeCodingService.generateFreshCode({
      question,
      language,
      prompt,
      preferredProvider: vibeCtx.vibeConfig.primaryProvider,
    });

    await answerRepository.upsertAnswer(attempt.id, questionId, {
      draftCode: generated.code,
      language,
    });

    const nextVibe = {
      phase: 'prompting',
      promptText: prompt,
      promptsUsed: promptsUsed + 1,
      maxPrompts,
      promptLocked: false,
      preDebugPassed: false,
      debugTriggered: false,
      debugPassed: false,
      debugBugCount: vibeCtx.vibeConfig.debugBugCount,
      lastGeneratedAt: new Date().toISOString(),
      provider: generated.provider,
    };
    currentVibes[qKey] = nextVibe;
    await attemptRepository.update(attempt.id, { vibeStates: currentVibes });

    return {
      code: generated.code,
      language,
      cooldownSeconds: cooldownSecs,
      vibeState: sanitizeVibeStatesForStudent({ [qKey]: nextVibe })[qKey],
    };
  }

  async triggerVibeDebug(contestId, user, { questionId, code, language }) {
    const contest = await contestRepository.findById(contestId);
    if (!contest) throw ApiError.notFound('Contest not found');
    if (contest.isTurnedOff) {
      throw ApiError.badRequest('This assessment has been turned off by the administrator.', 'CONTEST_OFF');
    }

    const attempt = await attemptRepository.findByContestAndUser(contestId, user.userId);
    if (!attempt) throw ApiError.notFound('Attempt not found');
    if (attempt.status === ATTEMPT_STATUS.SUBMITTED) {
      throw ApiError.attemptLocked();
    }
    this.assertQuestionAllowedForAttempt(attempt, contest, questionId);

    const vibeCtx = this.getActiveVibeStageContext(contest, attempt);
    if (!vibeCtx) {
      throw ApiError.badRequest('Debug challenge is only available in a Vibe Coding & Debug stage.', 'VIBE_STAGE_REQUIRED');
    }

    const question = await questionRepository.findById(questionId);
    if (!question || question.type !== 'coding') {
      throw ApiError.badRequest('Invalid coding question');
    }

    const qKey = String(questionId);
    const currentVibes = { ...(attempt.vibeStates || {}) };
    const existingVibe = currentVibes[qKey] || {};

    if (existingVibe.debugTriggered) {
      const savedAns = await answerRepository.findByAttemptAndQuestion(attempt.id, questionId);
      return {
        buggyCode: savedAns?.draftCode || existingVibe.lastDebugInjectedCode || code,
        language: savedAns?.language || language,
        vibeState: sanitizeVibeStatesForStudent({ [qKey]: existingVibe })[qKey],
      };
    }

    if (!existingVibe.preDebugPassed) {
      throw ApiError.badRequest(
        'Run your generated code and pass the sample test cases before unlocking Debug mode.',
        'PRE_DEBUG_PASS_REQUIRED'
      );
    }

    const sourceCleanCode = code || existingVibe.lastPassingCode;
    const bugCount = vibeCtx.vibeConfig.debugBugCount;
    const injected = await vibeCodingService.injectLogicalBugs({
      question,
      language,
      cleanCode: sourceCleanCode,
      bugCount,
      preferredProvider: vibeCtx.vibeConfig.primaryProvider,
    });

    await answerRepository.upsertAnswer(attempt.id, questionId, {
      draftCode: injected.buggyCode,
      language,
    });

    const nextVibe = {
      ...existingVibe,
      phase: 'debugging',
      promptLocked: true,
      debugTriggered: true,
      debugPassed: false,
      debugBugCount: injected.injectedBugCount,
      lastDebugInjectedCode: injected.buggyCode,
      debugProvider: injected.provider,
      debugStartedAt: new Date().toISOString(),
    };
    currentVibes[qKey] = nextVibe;
    await attemptRepository.update(attempt.id, { vibeStates: currentVibes });

    return {
      buggyCode: injected.buggyCode,
      language,
      vibeState: sanitizeVibeStatesForStudent({ [qKey]: nextVibe })[qKey],
    };
  }

  async advanceStage(contestId, user, reason = 'stage_submit') {
    const contest = await contestRepository.findById(contestId);
    if (!contest) throw ApiError.notFound('Contest not found');
    if (!isChainedContest(contest)) {
      const finished = await this.finishAttempt(contestId, user, reason);
      return {
        qualified: true,
        completedAllStages: true,
        attempt: finished,
      };
    }

    const attempt = await attemptRepository.findByContestAndUser(contestId, user.userId);
    if (!attempt) throw ApiError.notFound('Attempt not found');
    if (attempt.status === ATTEMPT_STATUS.SUBMITTED) {
      return {
        qualified: !attempt.disqualifiedAtStage,
        completedAllStages: true,
        stageResult: (attempt.stageResults || []).slice(-1)[0] || null,
        attempt,
      };
    }

    const stages = getOrderedStages(contest);
    const currentOrder = Number(attempt.currentStage) || stages[0].stageOrder;
    const activeIdx = stages.findIndex((s) => Number(s.stageOrder) === currentOrder);
    const activeStage = activeIdx >= 0 ? stages[activeIdx] : stages[0];
    const nextStage = activeIdx >= 0 && activeIdx + 1 < stages.length ? stages[activeIdx + 1] : null;

    const allQuestions = await questionRepository.findByContest(contestId);
    const stageIds = attempt.stageAllocations?.[String(activeStage.stageOrder)];
    const stageQuestions = Array.isArray(stageIds)
      ? allQuestions.filter((q) => new Set(stageIds.map(String)).has(String(q.id || q._id)))
      : allQuestions.filter((q) => Number(q.stageOrder) === Number(activeStage.stageOrder));

    const [answers, submissions] = await Promise.all([
      answerRepository.findByAttempt(attempt.id),
      submissionRepository.findByAttempt(attempt.id),
    ]);

    const outcome = evaluateStageOutcome({
      stage: activeStage,
      questions: stageQuestions,
      answers,
      submissions,
      vibeStates: attempt.vibeStates || {},
    });

    const mergedResults = (Array.isArray(attempt.stageResults) ? attempt.stageResults : [])
      .filter((r) => Number(r.stageOrder) !== Number(activeStage.stageOrder));
    mergedResults.push(outcome);
    mergedResults.sort((a, b) => (Number(a.stageOrder) || 0) - (Number(b.stageOrder) || 0));

    const sumMcq = mergedResults.reduce((s, r) => s + (Number(r.mcqScore) || 0), 0);
    const sumFill = mergedResults.reduce((s, r) => s + (Number(r.fillBlankScore) || 0), 0);
    const sumCoding = mergedResults.reduce((s, r) => s + (Number(r.codingScore) || 0), 0);
    const sumTotal = sumMcq + sumFill + sumCoding;

    const canShowScore = canCandidateViewScores(contest);
    const clientStageResult = canShowScore ? outcome : sanitizeStageResultForStudent(outcome);
    const sanitizeAttemptForCandidate = (att) => {
      if (!att || canShowScore) return att;
      return {
        ...att,
        totalScore: null,
        finalScore: null,
        maxScore: null,
        mcqScore: null,
        fillBlankScore: null,
        codingScore: null,
        stageResults: Array.isArray(att.stageResults)
          ? att.stageResults.map(sanitizeStageResultForStudent).filter(Boolean)
          : [],
      };
    };

    if (!outcome.qualified) {
      const failReason =
        reason === 'stage_time_expired' ? 'stage_time_expired_not_qualified' : 'stage_not_qualified';
      const finished = await this.finishAttempt(contestId, user, failReason, {
        precomputedStageResults: mergedResults,
        disqualifiedAtStage: activeStage.stageOrder,
      });
      return {
        qualified: false,
        completedAllStages: true,
        stageResult: clientStageResult,
        attempt: sanitizeAttemptForCandidate(finished),
      };
    }

    if (!nextStage) {
      const doneReason = reason === 'stage_time_expired' ? 'time_expired' : 'user_submit';
      const finished = await this.finishAttempt(contestId, user, doneReason, {
        precomputedStageResults: mergedResults,
        disqualifiedAtStage: null,
      });
      return {
        qualified: true,
        completedAllStages: true,
        stageResult: clientStageResult,
        attempt: sanitizeAttemptForCandidate(finished),
      };
    }

    const nowIso = new Date().toISOString();
    const isManual = contest.activationMode === 'manual';
    const waitSecs =
      activeStage?.nextStageWaitSeconds !== undefined
        ? Math.max(0, Number(activeStage.nextStageWaitSeconds) || 0)
        : 30;
    const unlockedSet = new Set(
      [...(Array.isArray(attempt.unlockedStages) ? attempt.unlockedStages : [activeStage.stageOrder]), nextStage.stageOrder].map(Number)
    );

    if (waitSecs > 0) {
      const waitUntilIso = new Date(Date.now() + waitSecs * 1000).toISOString();
      const nextDurationSecs = (Math.max(1, Number(nextStage.durationMinutes) || Number(contest.durationMinutes) || 30)) * 60;
      await attemptRepository.update(attempt.id, {
        currentStage: nextStage.stageOrder,
        unlockedStages: Array.from(unlockedSet).sort((a, b) => a - b),
        stageAwaitingStart: true,
        stageWaitingUntil: waitUntilIso,
        stageStartedAt: null,
        endsAt: null,
        extensionSeconds: 0,
        stageResults: mergedResults,
        mcqScore: sumMcq,
        fillBlankScore: sumFill,
        codingScore: sumCoding,
        totalScore: sumTotal,
        finalScore: sumTotal,
      });

      return {
        qualified: true,
        completedAllStages: false,
        stageAwaitingStart: true,
        stageWaitingUntil: waitUntilIso,
        waitRemainingSeconds: waitSecs,
        stageResult: clientStageResult,
        currentStage: nextStage.stageOrder,
        nextStage: {
          stageOrder: nextStage.stageOrder,
          title: nextStage.title,
          stageType: nextStage.stageType || 'standard',
          durationMinutes: nextStage.durationMinutes,
          passingCriteria: nextStage.passingCriteria,
        },
        remainingSeconds: nextDurationSecs,
        endsAt: null,
      };
    }

    const nextTiming = calculateAttemptTiming(
      nowIso,
      nextStage.durationMinutes || contest.durationMinutes,
      contest.endTime,
      contest.gracePeriodMinutes || 0,
      0,
      isManual
    );

    await attemptRepository.update(attempt.id, {
      currentStage: nextStage.stageOrder,
      unlockedStages: Array.from(unlockedSet).sort((a, b) => a - b),
      stageAwaitingStart: false,
      stageWaitingUntil: null,
      stageStartedAt: nowIso,
      endsAt: nextTiming.endsAt,
      extensionSeconds: 0,
      stageResults: mergedResults,
      mcqScore: sumMcq,
      fillBlankScore: sumFill,
      codingScore: sumCoding,
      totalScore: sumTotal,
      finalScore: sumTotal,
    });

    return {
      qualified: true,
      completedAllStages: false,
      stageAwaitingStart: false,
      stageWaitingUntil: null,
      waitRemainingSeconds: 0,
      stageResult: clientStageResult,
      currentStage: nextStage.stageOrder,
      nextStage: {
        stageOrder: nextStage.stageOrder,
        title: nextStage.title,
        stageType: nextStage.stageType || 'standard',
        durationMinutes: nextStage.durationMinutes,
        passingCriteria: nextStage.passingCriteria,
      },
      remainingSeconds: nextTiming.remainingSeconds,
      endsAt: nextTiming.endsAt,
    };
  }

  async beginStage(contestId, user) {
    const contest = await contestRepository.findById(contestId);
    if (!contest) throw ApiError.notFound('Contest not found');
    const attempt = await attemptRepository.findByContestAndUser(contestId, user.userId);
    if (!attempt) throw ApiError.notFound('Attempt not found');
    if (attempt.status === ATTEMPT_STATUS.SUBMITTED) {
      throw ApiError.attemptLocked();
    }

    if (!attempt.stageAwaitingStart) {
      const timing = this.computeAttemptTimingForStage(attempt, contest);
      return {
        currentStage: attempt.currentStage || 1,
        stageAwaitingStart: false,
        stageStartedAt: attempt.stageStartedAt || attempt.startedAt,
        endsAt: timing.endsAt,
        remainingSeconds: timing.remainingSeconds,
      };
    }

    if (attempt.stageWaitingUntil) {
      const remMs = new Date(attempt.stageWaitingUntil).getTime() - Date.now();
      if (remMs > 1500) {
        const remSecs = Math.ceil(remMs / 1000);
        throw ApiError.badRequest(
          `Please wait ${remSecs}s before starting the next round.`,
          'STAGE_WAIT_ACTIVE'
        );
      }
    }

    const stages = getOrderedStages(contest);
    const activeStage = stages.find((s) => Number(s.stageOrder) === Number(attempt.currentStage)) || stages[0];
    const nowIso = new Date().toISOString();
    const isManual = contest.activationMode === 'manual';
    const nextTiming = calculateAttemptTiming(
      nowIso,
      activeStage?.durationMinutes || contest.durationMinutes,
      contest.endTime,
      contest.gracePeriodMinutes || 0,
      0,
      isManual
    );

    await attemptRepository.update(attempt.id, {
      stageAwaitingStart: false,
      stageWaitingUntil: null,
      stageStartedAt: nowIso,
      endsAt: nextTiming.endsAt,
      extensionSeconds: 0,
    });

    return {
      currentStage: activeStage?.stageOrder || attempt.currentStage,
      stageAwaitingStart: false,
      stageStartedAt: nowIso,
      endsAt: nextTiming.endsAt,
      remainingSeconds: nextTiming.remainingSeconds,
    };
  }

  async finishAttempt(contestId, user, reason = 'user_submit', options = {}) {
    const attempt = await attemptRepository.findByContestAndUser(contestId, user.userId);
    if (!attempt) throw ApiError.notFound('Attempt not found');
    if (attempt.status === ATTEMPT_STATUS.SUBMITTED) {
      return attempt;
    }

    const contest = await contestRepository.findById(contestId);
    const chained = isChainedContest(contest);
    const answers = await answerRepository.findByAttempt(attempt.id);
    const rubric = contest?.rubricId ? await rubricRepository.findById(contest.rubricId) : null;

    if (chained) {
      const stages = getOrderedStages(contest);
      const allQuestions = await questionRepository.findByContest(contestId);
      const submissions = await submissionRepository.findByAttempt(attempt.id);

      const resultsMap = new Map(
        (Array.isArray(options?.precomputedStageResults)
          ? options.precomputedStageResults
          : Array.isArray(attempt.stageResults)
            ? attempt.stageResults
            : []
        ).map((r) => [Number(r.stageOrder), r])
      );

      const unlockedOrders = new Set(
        [
          ...(Array.isArray(attempt.unlockedStages) ? attempt.unlockedStages : [stages[0]?.stageOrder || 1]),
          attempt.currentStage || 1,
        ].map(Number)
      );

      for (const st of stages) {
        const sOrder = Number(st.stageOrder);
        if (!unlockedOrders.has(sOrder)) continue;
        if (!resultsMap.has(sOrder)) {
          const sIds = attempt.stageAllocations?.[String(sOrder)];
          const stQuestions = Array.isArray(sIds)
            ? allQuestions.filter((q) => new Set(sIds.map(String)).has(String(q.id || q._id)))
            : allQuestions.filter((q) => Number(q.stageOrder) === sOrder);
          const evaluated = evaluateStageOutcome({
            stage: st,
            questions: stQuestions,
            answers,
            submissions,
            vibeStates: attempt.vibeStates || {},
          });
          resultsMap.set(sOrder, evaluated);
        }
      }

      const stageResults = Array.from(resultsMap.values()).sort(
        (a, b) => (Number(a.stageOrder) || 0) - (Number(b.stageOrder) || 0)
      );

      const mcqScore = stageResults.reduce((s, r) => s + (Number(r.mcqScore) || 0), 0);
      const fillBlankScore = stageResults.reduce((s, r) => s + (Number(r.fillBlankScore) || 0), 0);
      const codingScore = stageResults.reduce((s, r) => s + (Number(r.codingScore) || 0), 0);
      const totalScoreEarned = mcqScore + fillBlankScore + codingScore;
      const totalMarksPossible = stageResults.reduce((s, r) => s + (Number(r.maxScore) || 0), 0);

      const totalMcq = stageResults.reduce((s, r) => s + (Number(r.mcqTotal) || 0), 0);
      const correctMcq = stageResults.reduce((s, r) => s + (Number(r.mcqCorrect) || 0), 0);
      const totalFillBlank = stageResults.reduce((s, r) => s + (Number(r.fillBlankTotal) || 0), 0);
      const correctFillBlank = stageResults.reduce((s, r) => s + (Number(r.fillBlankCorrect) || 0), 0);
      const passedSampleCases = stageResults.reduce((s, r) => s + (Number(r.samplePassed) || 0), 0);
      const totalSampleCases = stageResults.reduce((s, r) => s + (Number(r.sampleTotal) || 0), 0);
      const passedHiddenCases = stageResults.reduce((s, r) => s + (Number(r.hiddenPassed) || 0), 0);
      const totalHiddenCases = stageResults.reduce((s, r) => s + (Number(r.hiddenTotal) || 0), 0);
      const totalCases = totalSampleCases + totalHiddenCases;
      const passedCases = passedSampleCases + passedHiddenCases;

      const now = new Date();
      const startTimeMs = new Date(attempt.startedAt).getTime();
      const totalStageDurationMins = stages.reduce((s, st) => s + (Number(st.durationMinutes) || 30), 0);
      const durationMinutes = Number(contest?.durationMinutes) || totalStageDurationMins || 30;
      const maxDurationSeconds = durationMinutes * 60;
      const rawDiffSecs = Math.max(0, Math.floor((now.getTime() - startTimeMs) / 1000));
      const completionTimeSeconds = Math.min(rawDiffSecs, maxDurationSeconds);
      const submittedAt = new Date(startTimeMs + completionTimeSeconds * 1000).toISOString();

      const disqualifiedAtStage =
        options?.disqualifiedAtStage !== undefined
          ? options.disqualifiedAtStage
          : stageResults.find((r) => r.status === 'eliminated')?.stageOrder || null;

      const updatedAttempt = await attemptRepository.update(attempt.id, {
        status: ATTEMPT_STATUS.SUBMITTED,
        submittedAt,
        submissionReason: reason,
        stageResults,
        disqualifiedAtStage,
        finalScore: totalScoreEarned,
        totalScore: totalScoreEarned,
        maxScore: totalMarksPossible,
        mcqScore: Math.max(0, mcqScore),
        fillBlankScore: Math.max(0, fillBlankScore),
        codingScore: Math.max(0, codingScore),
        completionTimeSeconds,
        metrics: {
          mcqAccuracy: totalMcq > 0 ? (correctMcq / totalMcq) * 100 : 100,
          fillBlankAccuracy: totalFillBlank > 0 ? (correctFillBlank / totalFillBlank) * 100 : 100,
          sampleCasesPassedPct: totalSampleCases > 0 ? (passedSampleCases / totalSampleCases) * 100 : 100,
          hiddenCasesPassedPct: totalHiddenCases > 0 ? (passedHiddenCases / totalHiddenCases) * 100 : 100,
          passedCases,
          totalCases,
          totalMarksPossible,
        },
      });

      const attendance = await attendanceRepository.findByContestAndUser(contestId, user.userId);
      if (attendance) {
        await attendanceRepository.update(attendance.id, {
          status: 'completed',
          submitTimestamp: submittedAt,
          durationMinutes: Math.round(completionTimeSeconds / 60),
        });
      }

      const io = getSocketServer();
      if (io) {
        io.to(`contest:${contestId}`).emit('leaderboard:update', {
          contestId,
          userId: user.userId,
          finalScore: totalScoreEarned,
          totalScore: totalScoreEarned,
          completionTimeSeconds,
        });
      }

      return {
        ...updatedAttempt,
        completionTimeSeconds,
        formattedTimeTaken: formatDuration(completionTimeSeconds),
      };
    }

    let questions = filterContestEnabledQuestions(contest, await questionRepository.findByContest(contestId));
    if (attempt.assignedQuestionIds && attempt.assignedQuestionIds.length > 0) {
      const assignedSet = new Set(attempt.assignedQuestionIds.map(String));
      questions = questions.filter((q) => assignedSet.has(String(q.id)) || assignedSet.has(String(q._id)));
    }

    // Grade MCQs
    let totalMcq = 0;
    let correctMcq = 0;
    let mcqScore = 0;
    let mcqMaxScore = 0;

    const mcqQuestions = questions.filter((q) => q.type === 'mcq');
    for (const q of mcqQuestions) {
      const qMarks = Number(q.marks) || 10;
      mcqMaxScore += qMarks;
      totalMcq++;
      const ans = answers.find((a) => a.questionId === q.id);
      const selected = ans?.selectedOptions || [];
      const correctOptionIds = (q.mcqOptions || []).filter((o) => o.isCorrect).map((o) => o.id);

      const isCorrect =
        selected.length > 0 &&
        selected.length === correctOptionIds.length &&
        selected.every((id) => correctOptionIds.includes(id));

      if (isCorrect) {
        correctMcq++;
        mcqScore += qMarks;
      } else if (selected.length > 0 && q.negativeMarks) {
        mcqScore -= Number(q.negativeMarks);
      }
    }
    mcqScore = Math.max(0, mcqScore);

    const mcqAccuracy = totalMcq > 0 ? (correctMcq / totalMcq) * 100 : 100;

    // Grade Fill in the Blanks
    let totalFillBlank = 0;
    let correctFillBlank = 0;
    let fillBlankScore = 0;
    let fillBlankMaxScore = 0;

    const fillBlankQuestions = questions.filter((q) => q.type === 'fill_blank');
    for (const q of fillBlankQuestions) {
      const qMarks = Number(q.marks) || 10;
      fillBlankMaxScore += qMarks;
      totalFillBlank++;
      const ans = answers.find((a) => a.questionId === q.id);
      const rawText = ans?.textAnswer || '';
      const hasAttempt = rawText.trim().length > 0;
      if (isFillBlankAnswerCorrect(q, rawText)) {
        correctFillBlank++;
        fillBlankScore += qMarks;
      } else if (hasAttempt && q.negativeMarks) {
        fillBlankScore -= Number(q.negativeMarks);
      }
    }
    fillBlankScore = Math.max(0, fillBlankScore);
    const fillBlankAccuracy = totalFillBlank > 0 ? (correctFillBlank / totalFillBlank) * 100 : 100;

    // Grade Coding Submissions based on question-wise allocated marks
    const codingQuestions = questions.filter((q) => q.type === 'coding');
    let totalSampleCases = 0;
    let passedSampleCases = 0;
    let totalHiddenCases = 0;
    let passedHiddenCases = 0;
    let codingScore = 0;
    let codingMaxScore = 0;

    for (const q of codingQuestions) {
      const qMarks = Number(q.marks) || 10;
      codingMaxScore += qMarks;
      const latestSub = await submissionRepository.findLatestByAttemptAndQuestion(attempt.id, q.id);
      if (latestSub && latestSub.caseResults) {
        for (const tc of latestSub.caseResults) {
          if (tc.isSample) {
            totalSampleCases++;
            if (tc.passed) passedSampleCases++;
          }
          if (tc.isHidden) {
            totalHiddenCases++;
            if (tc.passed) passedHiddenCases++;
          }
        }
        // Scaled question score based on percentage of passed test cases
        const pct = latestSub.percentage !== undefined
          ? latestSub.percentage
          : (latestSub.totalCases > 0 ? (latestSub.passedCases / latestSub.totalCases) * 100 : 0);
        const earnedQMarks = Math.round((pct / 100) * qMarks);
        codingScore += earnedQMarks;
      }
    }

    const sampleCasesPassedPct = totalSampleCases > 0 ? (passedSampleCases / totalSampleCases) * 100 : 100;
    const hiddenCasesPassedPct = totalHiddenCases > 0 ? (passedHiddenCases / totalHiddenCases) * 100 : 100;
    const totalCases = totalSampleCases + totalHiddenCases;
    const passedCases = passedSampleCases + passedHiddenCases;
    const testCasesPassedPct = totalCases > 0 ? (passedCases / totalCases) * 100 : 100;

    const now = new Date();
    const startTimeMs = new Date(attempt.startedAt).getTime();
    const durationMinutes = Number(contest?.durationMinutes) > 0 ? Number(contest.durationMinutes) : 30;
    const extensionSeconds = Number(attempt.extensionSeconds) || 0;
    const maxDurationSeconds = durationMinutes * 60 + extensionSeconds;

    // Enforce strict upper bound: time taken can never exceed contest duration
    const rawDiffSecs = Math.max(0, Math.floor((now.getTime() - startTimeMs) / 1000));
    const completionTimeSeconds = Math.min(rawDiffSecs, maxDurationSeconds);
    const submittedAt = new Date(startTimeMs + completionTimeSeconds * 1000).toISOString();

    // Calculate total marks and scores obtained across each question
    const totalMarksPossible = mcqMaxScore + fillBlankMaxScore + codingMaxScore;
    const totalScoreEarned = mcqScore + fillBlankScore + codingScore;

    // Optional rubric breakdown calculation
    const rubricResult = RubricEngine.calculateScore(rubric, {
      mcqAccuracy,
      sampleCasesPassedPct,
      hiddenCasesPassedPct,
      testCasesPassedPct,
      totalDurationMinutes: contest?.durationMinutes || 60,
      completionTimeSeconds,
      wrongAttempts: 0,
      avgRuntimeMs: 80,
    });

    const scoreBreakdown = typeof rubricResult === 'object' ? rubricResult.breakdown : null;
    const finalScore = totalScoreEarned;

    const updatedAttempt = await attemptRepository.update(attempt.id, {
      status: ATTEMPT_STATUS.SUBMITTED,
      submittedAt,
      submissionReason: reason,
      finalScore,
      totalScore: totalScoreEarned,
      maxScore: totalMarksPossible,
      mcqScore: Math.max(0, mcqScore),
      fillBlankScore: Math.max(0, fillBlankScore),
      codingScore,
      completionTimeSeconds,
      scoreBreakdown,
      metrics: {
        mcqAccuracy,
        fillBlankAccuracy,
        sampleCasesPassedPct,
        hiddenCasesPassedPct,
        passedCases,
        totalCases,
        totalMarksPossible,
      },
    });

    // Update Attendance
    const attendance = await attendanceRepository.findByContestAndUser(contestId, user.userId);
    if (attendance) {
      const durationMins = Math.round(completionTimeSeconds / 60);
      await attendanceRepository.update(attendance.id, {
        status: 'completed',
        submitTimestamp: submittedAt,
        durationMinutes: durationMins,
      });
    }

    // Emit live leaderboard update
    const io = getSocketServer();
    if (io) {
      io.to(`contest:${contestId}`).emit('leaderboard:update', {
        contestId,
        userId: user.userId,
        finalScore: totalScoreEarned,
        totalScore: totalScoreEarned,
        completionTimeSeconds,
      });
    }

    return {
      ...updatedAttempt,
      completionTimeSeconds,
      formattedTimeTaken: formatDuration(completionTimeSeconds),
    };
  }

  async sweepExpiredAttempts() {
    const lockToken = await acquireRedisLock('lock:sweep_expired_attempts', 14);
    if (!lockToken) return 0;

    try {
      const inProgress = await attemptRepository.find({ status: ATTEMPT_STATUS.IN_PROGRESS });
      if (!inProgress || inProgress.length === 0) return 0;

      const contestCache = new Map();
      const io = getSocketServer();
      let submittedCount = 0;

      for (const att of inProgress) {
        try {
          let contest = contestCache.get(att.contestId);
          if (contest === undefined) {
            contest = await contestRepository.findById(att.contestId);
            contestCache.set(att.contestId, contest || null);
          }
          if (!contest) continue;

          const timing = this.computeAttemptTimingForStage(att, contest);

          if (timing.isExpired || contest.isTurnedOff) {
            if (isChainedContest(contest) && !contest.isTurnedOff) {
              const adv = await this.advanceStage(
                contest.id,
                { userId: att.userId, name: att.userName, rollNumber: att.userRoll },
                'stage_time_expired'
              );
              if (adv?.completedAllStages) {
                submittedCount++;
              }
            } else {
              const reason = contest.isTurnedOff ? 'contest_turned_off' : 'time_expired';
              await this.finishAttempt(
                contest.id,
                { userId: att.userId, name: att.userName, rollNumber: att.userRoll },
                reason
              );
              submittedCount++;

              if (io) {
                const payload = {
                  contestId: contest.id,
                  attemptId: att.id,
                  userId: att.userId,
                  reason,
                };
                io.to(`contest:${contest.id}`).emit('attempt:auto-submitted', payload);
                io.to(`attempt:${att.id}`).emit('attempt:auto-submitted', payload);
              }
            }
          }
        } catch (_) {}
      }

      return submittedCount;
    } finally {
      await releaseRedisLock('lock:sweep_expired_attempts', lockToken);
    }
  }
}

export const attemptsService = new AttemptsService();
