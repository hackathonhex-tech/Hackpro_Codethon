import { ApiError } from '../utils/ApiError.js';
import { ATTEMPT_STATUS } from '@codeathon/shared';
import { attemptRepository } from '../modules/attempts/attempts.repository.js';
import { contestRepository } from '../modules/contests/contests.repository.js';
import { attemptsService } from '../modules/attempts/attempts.service.js';
import { assignmentsService } from '../modules/assignments/assignments.service.js';
import { getOrderedStages, isChainedContest } from '../modules/attempts/attemptHelpers.js';
import { calculateAttemptTiming } from '../utils/time.js';

export const attemptGuard = async (req, res, next) => {
  try {
    const userId = req.user?.userId;
    const contestId = req.params.contestId || req.body.contestId || req.params.id;

    if (!userId || !contestId) {
      return next(ApiError.badRequest('Missing user or contest ID for attempt guard'));
    }

    const attempt = await attemptRepository.findByContestAndUser(contestId, userId);
    if (!attempt) {
      return next(ApiError.notFound('Test attempt has not been started yet. Please click Start Test.', 'ATTEMPT_NOT_FOUND'));
    }

    if (attempt.status === ATTEMPT_STATUS.SUBMITTED) {
      return next(ApiError.attemptLocked());
    }

    const contest = await contestRepository.findById(contestId);
    if (!contest) {
      return next(ApiError.notFound('Contest not found', 'CONTEST_NOT_FOUND'));
    }

    if (contest.mode === 'assessment_drive' && !req.user?.isSuperAdmin && req.user?.role !== 'admin') {
      const enrolled = await assignmentsService.isUserEnrolled(contestId, req.user);
      if (!enrolled) {
        return next(
          ApiError.forbidden('Your access to this assessment has been removed.', 'NOT_ENROLLED')
        );
      }
    }

    const isManual = contest.activationMode === 'manual';
    const chained = isChainedContest(contest);
    let timing;

    if (chained) {
      if (attempt.stageAwaitingStart) {
        const isAutosaveRoute = req.path?.endsWith('/answers') || req.path?.endsWith('/answers/batch');
        if (!isAutosaveRoute) {
          return next(
            ApiError.badRequest(
              'Please wait for the next round cooldown to finish and click Start before submitting.',
              'STAGE_AWAITING_START'
            )
          );
        }
        req.attempt = attempt;
        req.contest = contest;
        req.remainingSeconds = attemptsService.computeAttemptTimingForStage(attempt, contest).remainingSeconds;
        return next();
      }

      timing = attemptsService.computeAttemptTimingForStage(attempt, contest);
      if (timing.isExpired) {
        try {
          const adv = await attemptsService.advanceStage(contestId, { userId }, 'stage_time_expired');
          if (!adv?.qualified || adv?.completedAllStages) {
            return next(ApiError.attemptLocked('Stage time expired. Your assessment has been closed.'));
          }
          const refreshed = await attemptRepository.findByContestAndUser(contestId, userId);
          req.attempt = refreshed || attempt;
          req.contest = contest;
          req.remainingSeconds = adv.remainingSeconds ?? 0;
          return next();
        } catch (_) {
          return next(ApiError.attemptLocked('Stage time expired. Your assessment has been submitted automatically.'));
        }
      }
    } else {
      timing = calculateAttemptTiming(
        attempt.startedAt,
        contest.durationMinutes,
        contest.endTime,
        contest.gracePeriodMinutes || 0,
        attempt.extensionSeconds || 0,
        isManual
      );

      if (timing.isExpired) {
        // Auto-submit and grade attempt immediately
        try {
          await attemptsService.finishAttempt(contestId, { userId }, 'time_expired');
        } catch (_) {
          const startMs = attempt.startedAt ? new Date(attempt.startedAt).getTime() : NaN;
          const nowMs = Date.now();
          const fallbackDurationSecs = Number.isFinite(startMs)
            ? Math.max(0, Math.floor((nowMs - startMs) / 1000))
            : 0;
          await attemptRepository.update(attempt.id, {
            status: ATTEMPT_STATUS.SUBMITTED,
            submittedAt: new Date(nowMs).toISOString(),
            submissionReason: 'time_expired',
            completionTimeSeconds: fallbackDurationSecs,
          });
        }
        return next(ApiError.attemptLocked('Contest time has expired. Your test has been submitted automatically.'));
      }
    }

    req.attempt = attempt;
    req.contest = contest;
    req.remainingSeconds = timing.remainingSeconds;
    next();
  } catch (err) {
    next(err);
  }
};
