import { BaseRepository } from '../../utils/baseRepository.js';

class ContestRepository extends BaseRepository {
  constructor() {
    super(
      'contests',
      null,
      [
        { keys: { batchCode: 1 } },
        { keys: { status: 1 } },
        { keys: { mode: 1 } },
      ],
      { enableRedisCache: true }
    );
  }

  async findActiveContests() {
    return this.find({ status: { $in: ['scheduled', 'live'] } });
  }
}

export const contestRepository = new ContestRepository();
