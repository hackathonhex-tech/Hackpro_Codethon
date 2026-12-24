import { BaseRepository } from '../../utils/baseRepository.js';

class AttemptRepository extends BaseRepository {
  constructor() {
    super('attempts', null, [
      { keys: { contestId: 1, userId: 1 } },
      { keys: { status: 1 } },
      { keys: { contestId: 1, status: 1 } },
    ]);
  }

  async findByContestAndUser(contestId, userId) {
    return this.findOne({ contestId, userId });
  }

  async findActiveByContest(contestId) {
    return this.find({ contestId, status: 'in_progress' });
  }

  async findSubmittedByContest(contestId) {
    return this.find({ contestId, status: 'submitted' });
  }
}

export const attemptRepository = new AttemptRepository();
