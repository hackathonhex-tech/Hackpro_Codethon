import { v4 as uuidv4 } from 'uuid';
import { ATTEMPT_STATUS, CONTEST_FEEDBACK_SECTIONS } from '@codeathon/shared';
import { feedbackRepository } from './feedback.repository.js';
import { contestRepository } from '../contests/contests.repository.js';
import { attemptRepository } from '../attempts/attempts.repository.js';
import { ApiError } from '../../utils/ApiError.js';

export class FeedbackService {
  async getMyFeedbackStatus(contestId, user) {
    const contest = await contestRepository.findById(contestId);
    if (!contest) throw ApiError.notFound('Contest not found');

    const feedbackEnabled = contest.mode !== 'assessment_drive' && Boolean(contest.feedbackEnabled);
    if (!feedbackEnabled) {
      return {
        feedbackEnabled: false,
        mode: contest.mode || 'contest',
        submitted: false,
        feedback: null,
      };
    }

    const userId = String(user.userId || user.id || user._id);
    const attempt = await attemptRepository.findByContestAndUser(contestId, userId);
    const existing = attempt
      ? await feedbackRepository.findByContestAndAttempt(contestId, String(attempt.id || attempt._id))
      : await feedbackRepository.findByContestAndUser(contestId, userId);

    return {
      feedbackEnabled: true,
      mode: contest.mode || 'contest',
      submitted: Boolean(existing),
      feedback: existing || null,
    };
  }

  async submitFeedback(contestId, user, payload) {
    const contest = await contestRepository.findById(contestId);
    if (!contest) throw ApiError.notFound('Contest not found');

    if (contest.mode === 'assessment_drive') {
      throw ApiError.badRequest('Feedback form is only available for contests, not assessment drives.');
    }

    if (!contest.feedbackEnabled) {
      throw ApiError.badRequest('Feedback form is disabled for this contest.');
    }

    const userId = String(user.userId || user.id || user._id);
    const attempt = await attemptRepository.findByContestAndUser(contestId, userId);
    if (!attempt) {
      throw ApiError.badRequest('No contest attempt found for this candidate.');
    }

    if (attempt.status !== ATTEMPT_STATUS.SUBMITTED && attempt.status !== ATTEMPT_STATUS.GRADED) {
      throw ApiError.badRequest('Please submit your contest before submitting feedback.');
    }

    const attemptId = String(attempt.id || attempt._id);
    const existing = await feedbackRepository.findByContestAndAttempt(contestId, attemptId);
    if (existing) {
      return {
        alreadySubmitted: true,
        feedback: existing,
      };
    }

    const record = await feedbackRepository.create({
      id: `fb_${uuidv4().slice(0, 12)}`,
      contestId: String(contest.id || contest._id),
      contestTitle: contest.title || '',
      attemptId,
      userId,
      participantName: attempt.userName || user.name || '',
      participantEmail: user.email || '',
      rollNumber: attempt.rollNumber || user.rollNumber || '',
      responses: payload.responses,
      submittedAt: new Date().toISOString(),
    });

    return {
      alreadySubmitted: false,
      feedback: record,
    };
  }

  async getContestFeedbacks(contestId) {
    const contest = await contestRepository.findById(contestId);
    if (!contest) throw ApiError.notFound('Contest not found');

    const rows = await feedbackRepository.findByContest(contestId);
    rows.sort((a, b) => new Date(b.submittedAt || 0).getTime() - new Date(a.submittedAt || 0).getTime());

    const summary = {};
    for (const section of CONTEST_FEEDBACK_SECTIONS) {
      for (const q of section.questions) {
        if (q.type === 'text') continue;
        const counts = {};
        for (const row of rows) {
          const val = row?.responses?.[q.id];
          if (Array.isArray(val)) {
            for (const item of val) {
              if (item) counts[item] = (counts[item] || 0) + 1;
            }
          } else if (typeof val === 'string' && val.trim()) {
            counts[val] = (counts[val] || 0) + 1;
          }
        }
        summary[q.id] = counts;
      }
    }

    return {
      contestId,
      contestTitle: contest.title || '',
      mode: contest.mode || 'contest',
      feedbackEnabled: contest.mode !== 'assessment_drive' && Boolean(contest.feedbackEnabled),
      totalResponses: rows.length,
      summary,
      feedbacks: rows,
    };
  }
}

export const feedbackService = new FeedbackService();
