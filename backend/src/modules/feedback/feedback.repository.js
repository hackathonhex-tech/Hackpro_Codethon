import { BaseRepository } from '../../utils/baseRepository.js';

class FeedbackRepository extends BaseRepository {
  constructor() {
    super('contest_feedbacks', null, [
      { keys: { contestId: 1, attemptId: 1 } },
      { keys: { contestId: 1, userId: 1 } },
      { keys: { contestId: 1, submittedAt: -1 } },
    ]);
  }

  async findByContestAndAttempt(contestId, attemptId) {
    return this.findOne({ contestId, attemptId });
  }

  async findByContestAndUser(contestId, userId) {
    return this.findOne({ contestId, userId });
  }

  async findByContest(contestId) {
    return this.find({ contestId });
  }
}

export const feedbackRepository = new FeedbackRepository();
