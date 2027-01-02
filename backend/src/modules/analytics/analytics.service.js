import { contestRepository } from '../contests/contests.repository.js';
import { attemptRepository } from '../attempts/attempts.repository.js';
import { assignmentRepository } from '../assignments/assignments.repository.js';
import { questionRepository } from '../questions/questions.repository.js';
import { submissionRepository } from '../submissions/submissions.repository.js';
import { proctorEventRepository } from '../proctoring/proctoring.repository.js';
import { participantRepository } from '../participants/participants.repository.js';
import { teamRepository } from '../teams/teams.repository.js';
import { attendanceService } from '../attendance/attendance.service.js';
import { toCsv } from '../../utils/csv.js';

export class AnalyticsService {
  async getDashboardAnalytics(contestId) {
    const contests = contestId ? [await contestRepository.findById(contestId)] : await contestRepository.find({});
    const activeContest = contests[0];

    const attempts = contestId
      ? await attemptRepository.find({ contestId })
      : await attemptRepository.find({});

    const assignments = contestId
      ? await assignmentRepository.findByContest(contestId)
      : await assignmentRepository.find({});

    const allParticipants = await participantRepository.find({});
    const participantIdSet = new Set(allParticipants.map((p) => p.id));
    const allTeams = await teamRepository.find({});
    const teamIdSet = new Set(allTeams.map((t) => t.id));

    // Deduplicate assignments by unique candidate (participantId) or team (teamId)
    // so re-imports or duplicate assignment rows never inflate the Registered count.
    const uniqueParticipantIds = new Set();
    const uniqueTeamIds = new Set();
    for (const a of assignments) {
      if (a.participantId && participantIdSet.has(a.participantId)) {
        uniqueParticipantIds.add(String(a.participantId));
      } else if (a.teamId && teamIdSet.has(a.teamId)) {
        uniqueTeamIds.add(String(a.teamId));
      }
    }

    // Deduplicate attempts per user (prefer submitted / highest score record)
    const attemptsByUser = new Map();
    for (const att of attempts) {
      const uid = String(att.userId || att.participantId || att.id);
      const prev = attemptsByUser.get(uid);
      if (!prev) {
        attemptsByUser.set(uid, att);
      } else {
        const prevDone = prev.status === 'submitted';
        const curDone = att.status === 'submitted';
        if (curDone && !prevDone) {
          attemptsByUser.set(uid, att);
        } else if (curDone === prevDone && Number(att.finalScore ?? 0) > Number(prev.finalScore ?? 0)) {
          attemptsByUser.set(uid, att);
        }
      }
    }
    const uniqueAttempts = Array.from(attemptsByUser.values());

    // When scoped to a specific contest, use AttendanceService as the single source of truth
    // so Registered / Started / In Progress / Submitted / Absent match Live Attendance 100%.
    let totalRegistered;
    let started;
    let currentlyAttempting;
    let submitted;
    let absent;

    if (contestId) {
      const attendanceData = await attendanceService.getAttendanceByContest(contestId);
      totalRegistered = attendanceData.totalAssigned;
      started = attendanceData.totalPresent;
      currentlyAttempting = attendanceData.totalStarted;
      submitted = attendanceData.totalSubmitted;
      absent = attendanceData.totalAbsent;
    } else {
      totalRegistered = uniqueParticipantIds.size + uniqueTeamIds.size;
      started = uniqueAttempts.length;
      currentlyAttempting = uniqueAttempts.filter((a) => a.status === 'in_progress').length;
      submitted = uniqueAttempts.filter((a) => a.status === 'submitted').length;
      absent = Math.max(0, totalRegistered - started);
    }

    // Scores (deduplicated per candidate)
    const scoredAttempts = uniqueAttempts.filter((a) => a.finalScore !== undefined && a.finalScore !== null);
    const scores = scoredAttempts.map((a) => Number(a.finalScore) || 0);
    const avgScore = scores.length ? Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 10) / 10 : 0;
    const highestScore = scores.length ? Math.max(...scores) : 0;

    // Score distribution normalized to percentage of maxScore (0-20%, 21-40%, 41-60%, 61-80%, 81-100%)
    const fallbackMax = highestScore > 0 ? highestScore : 100;
    const percentages = scoredAttempts.map((a) => {
      const maxForAttempt = Number(a.maxScore ?? a.metrics?.totalMarksPossible) || fallbackMax;
      const pct = maxForAttempt > 0 ? (Number(a.finalScore || 0) / maxForAttempt) * 100 : 0;
      return Math.min(100, Math.max(0, pct));
    });
    const scoreDistribution = {
      '0-20%': percentages.filter((p) => p <= 20).length,
      '21-40%': percentages.filter((p) => p > 20 && p <= 40).length,
      '41-60%': percentages.filter((p) => p > 40 && p <= 60).length,
      '61-80%': percentages.filter((p) => p > 60 && p <= 80).length,
      '81-100%': percentages.filter((p) => p > 80).length,
    };

    // Average time in minutes
    const times = uniqueAttempts.filter((a) => a.completionTimeSeconds).map((a) => Math.round(a.completionTimeSeconds / 60));
    const avgTimeMinutes = times.length ? Math.round(times.reduce((a, b) => a + b, 0) / times.length) : 0;

    // Language usage
    const submissions = contestId
      ? await submissionRepository.find({ contestId })
      : await submissionRepository.find({});

    const languageUsage = {};
    submissions.forEach((s) => {
      const lang = s.language || 'unknown';
      languageUsage[lang] = (languageUsage[lang] || 0) + 1;
    });

    // Violations summary
    const violations = contestId
      ? await proctorEventRepository.find({ contestId })
      : await proctorEventRepository.find({});

    const violationSummary = {
      total: violations.length,
      byType: {},
    };
    violations.forEach((v) => {
      violationSummary.byType[v.type] = (violationSummary.byType[v.type] || 0) + 1;
    });

    // Top performers (deduplicated per candidate)
    const sortedAttempts = [...scoredAttempts]
      .sort((a, b) => Number(b.finalScore || 0) - Number(a.finalScore || 0) || (a.completionTimeSeconds || 0) - (b.completionTimeSeconds || 0))
      .slice(0, 10);

    const topPerformers = sortedAttempts.map((a, idx) => ({
      rank: idx + 1,
      userId: a.userId,
      name: a.userName,
      rollNumber: a.userRoll,
      score: a.finalScore,
      timeTakenMinutes: Math.round((a.completionTimeSeconds || 0) / 60),
    }));

    return {
      contestId: activeContest?.id || null,
      contestTitle: activeContest?.title || 'All Contests',
      stats: {
        totalRegistered,
        started,
        currentlyAttempting,
        submitted,
        absent,
        averageScore: avgScore,
        highestScore,
        averageTimeMinutes: avgTimeMinutes,
      },
      scoreDistribution,
      languageUsage,
      violationSummary,
      topPerformers,
    };
  }

  async exportCsv(contestId) {
    const data = await this.getDashboardAnalytics(contestId);
    const summaryRow = [
      {
        Contest: data.contestTitle,
        Registered: data.stats.totalRegistered,
        Started: data.stats.started,
        CurrentlyAttempting: data.stats.currentlyAttempting,
        Submitted: data.stats.submitted,
        NotStartedAbsent: data.stats.absent,
        AverageScore: data.stats.averageScore,
        HighestScore: data.stats.highestScore,
        AverageTimeMinutes: data.stats.averageTimeMinutes,
      },
    ];
    return toCsv(summaryRow);
  }
}

export const analyticsService = new AnalyticsService();
