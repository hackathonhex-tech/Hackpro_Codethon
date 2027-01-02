import { attemptRepository } from '../attempts/attempts.repository.js';
import { contestRepository } from '../contests/contests.repository.js';
import { participantRepository } from '../participants/participants.repository.js';
import { userRepository } from '../users/users.repository.js';
import { teamRepository } from '../teams/teams.repository.js';
import { attemptsService } from '../attempts/attempts.service.js';
import { calculateAttemptTiming } from '../../utils/time.js';
import { LEADERBOARD_DISPLAY_MODE } from '@codeathon/shared';
import { ApiError } from '../../utils/ApiError.js';

export class LeaderboardService {
  async getLeaderboard(contestId, isStudent = false, query = {}) {
    const contest = await contestRepository.findById(contestId);
    if (!contest) throw ApiError.notFound('Contest not found');

    const config = contest.leaderboardConfig || { enabled: true, displayMode: LEADERBOARD_DISPLAY_MODE.WITH_NAMES, topN: 50 };

    if (
      (contest.mode === 'assessment_drive' ||
        !config.enabled ||
        contest.resultVisibility === 'hidden' ||
        contest.showTotalPointsEarned === false) &&
      isStudent
    ) {
      return {
        enabled: false,
        message: 'Results and standings are managed by your administrator.',
        entries: [],
      };
    }

    // Check freeze mode
    const now = Date.now();
    const endWindow = new Date(contest.endTime).getTime();
    const freezeMs = (config.freezeMinutesBeforeEnd || 0) * 60 * 1000;
    const isFrozen = freezeMs > 0 && now >= endWindow - freezeMs && now <= endWindow;

    let attempts = await attemptRepository.find({ contestId });

    // Auto-finalize and grade any in-progress attempt whose exam window / duration has expired OR contest is turned off/ended
    const isManual = contest.activationMode === 'manual';
    let hadExpired = false;
    for (const att of attempts) {
      if (att.status === 'in_progress') {
        const timing = calculateAttemptTiming(
          att.startedAt,
          contest.durationMinutes,
          contest.endTime,
          contest.gracePeriodMinutes || 0,
          att.extensionSeconds || 0,
          isManual
        );
        if (timing.isExpired || contest.isTurnedOff || contest.status === 'ended') {
          try {
            await attemptsService.finishAttempt(contestId, { userId: att.userId }, 'contest_ended');
            hadExpired = true;
          } catch (_) {}
        }
      }
    }
    if (hadExpired) {
      attempts = await attemptRepository.find({ contestId });
    }

    const allParticipants = await participantRepository.find({});
    const allUsers = await userRepository.find({});
    const allTeams = await teamRepository.find({});

    // Filter to submitted or in-progress attempts with a score or submission
    const scoredAttempts = attempts.filter((a) =>
      (a.finalScore !== undefined && a.finalScore !== null) ||
      (a.score !== undefined && a.score !== null) ||
      (a.totalScore !== undefined && a.totalScore !== null) ||
      a.status === 'submitted'
    );

    // Sort by:
    // 1. Highest Total Score descending
    // 2. Fastest Submission / Shortest completion time ascending (Tie-Breaker)
    // 3. Earlier submitted timestamp ascending (Secondary Tie-Breaker)
    scoredAttempts.sort((a, b) => {
      const scoreA = Number(a.totalScore ?? a.finalScore ?? a.score ?? 0);
      const scoreB = Number(b.totalScore ?? b.finalScore ?? b.score ?? 0);
      if (scoreB !== scoreA) {
        return scoreB - scoreA;
      }
      // Fastest Submission tie-breaker: shortest completion time in seconds
      const timeA = Number(a.completionTimeSeconds) > 0 ? Number(a.completionTimeSeconds) : 999999;
      const timeB = Number(b.completionTimeSeconds) > 0 ? Number(b.completionTimeSeconds) : 999999;
      if (timeA !== timeB) {
        return timeA - timeB;
      }
      const dateA = a.submittedAt ? new Date(a.submittedAt).getTime() : 9999999999999;
      const dateB = b.submittedAt ? new Date(b.submittedAt).getTime() : 9999999999999;
      return dateA - dateB;
    });

    // Assign global rank before optional search/pagination filtering
    const rankedAttempts = scoredAttempts.map((att, idx) => ({ att, globalRank: idx + 1 }));

    // If student, cap to topN (e.g. 50)
    let working = rankedAttempts;
    if (isStudent) {
      const studentLimit = Number(query.limit) || config.topN || 50;
      working = rankedAttempts.slice(0, studentLimit);
    }

    const formatDuration = (secs) => {
      if (!secs || secs <= 0) return '—';
      const h = Math.floor(secs / 3600);
      const m = Math.floor((secs % 3600) / 60);
      const s = secs % 60;
      if (h > 0) {
        return `${h}h ${m.toString().padStart(2, '0')}m ${s.toString().padStart(2, '0')}s`;
      }
      return `${m}m ${s.toString().padStart(2, '0')}s`;
    };

    const mapEntry = ({ att, globalRank }) => {
      const user = allUsers.find((u) =>
        String(u.id) === String(att.userId) ||
        String(u._id) === String(att.userId) ||
        (u.email && att.userEmail && u.email.toLowerCase() === att.userEmail.toLowerCase())
      );
      const participant = allParticipants.find((p) =>
        String(p.id) === String(att.userId) ||
        String(p._id) === String(att.userId) ||
        String(p.userId) === String(att.userId) ||
        (user?.email && p.email && p.email.toLowerCase() === user.email.toLowerCase()) ||
        p.email === att.userId
      );
      const team = participant?.teamId ? allTeams.find((t) => String(t.id) === String(participant.teamId) || String(t._id) === String(participant.teamId)) : null;

      const isAnonymous = isStudent && config.displayMode === LEADERBOARD_DISPLAY_MODE.ANONYMOUS;
      const candidateName = user?.name || participant?.name || participant?.fullName || att.userName || 'Candidate';
      const rawRoll = user?.rollNumber || participant?.rollNumber || att.userRoll || att.rollNumber || '';
      const rollNumber = rawRoll ? String(rawRoll).trim().replace(/^EMP/i, '') : '—';
      const score = att.totalScore ?? att.finalScore ?? att.score ?? 0;
      const timeSecs = att.completionTimeSeconds || 0;

      return {
        rank: globalRank,
        userId: isAnonymous ? `student_${globalRank}` : att.userId,
        participantId: isAnonymous ? `student_${globalRank}` : (att.userId || `part_${globalRank}`),
        name: isAnonymous ? `Participant #${globalRank}` : candidateName,
        displayName: isAnonymous ? `Participant #${globalRank}` : candidateName,
        rollNumber: isAnonymous ? undefined : rollNumber,
        teamName: isAnonymous ? undefined : team?.name,
        score,
        totalScore: score,
        mcqScore: att.mcqScore || 0,
        fillBlankScore: att.fillBlankScore || 0,
        codingScore: att.codingScore || (contest.enableMcq === false && contest.enableFillBlank !== true ? score : 0),
        completionTimeSeconds: timeSecs,
        timeTakenMinutes: Math.round(timeSecs / 60),
        formattedTimeTaken: formatDuration(timeSecs),
        status: att.status,
        submittedAt: att.submittedAt,
      };
    };

    const searchQ = !isStudent ? String(query.search || '').trim().toLowerCase() : '';
    let allEntries = null;
    if (searchQ) {
      allEntries = working.map(mapEntry).filter((e) =>
        (e.name && e.name.toLowerCase().includes(searchQ)) ||
        (e.rollNumber && e.rollNumber.toLowerCase().includes(searchQ)) ||
        (e.teamName && e.teamName.toLowerCase().includes(searchQ))
      );
    }

    const totalFiltered = allEntries ? allEntries.length : working.length;
    let entries;
    let pagination = {
      page: 1,
      limit: totalFiltered || 10,
      total: totalFiltered,
      totalPages: 1,
    };

    if (!isStudent && (query.page || query.limit)) {
      const page = Math.max(1, parseInt(query.page || '1', 10) || 1);
      const limit = Math.min(500, Math.max(1, parseInt(query.limit || '10', 10) || 10));
      const skip = (page - 1) * limit;
      entries = allEntries
        ? allEntries.slice(skip, skip + limit)
        : working.slice(skip, skip + limit).map(mapEntry);
      pagination = {
        page,
        limit,
        total: totalFiltered,
        totalPages: Math.max(1, Math.ceil(totalFiltered / limit)),
      };
    } else {
      entries = allEntries ? allEntries : working.map(mapEntry);
    }

    return {
      enabled: true,
      isFrozen,
      displayMode: config.displayMode,
      totalContestants: scoredAttempts.length,
      entries,
      pagination,
    };
  }
}

export const leaderboardService = new LeaderboardService();
