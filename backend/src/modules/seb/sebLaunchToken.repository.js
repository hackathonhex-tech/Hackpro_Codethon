import { BaseRepository } from '../../utils/baseRepository.js';

class SebLaunchTokenRepository extends BaseRepository {
  constructor() {
    super('seb_launch_tokens', null, [
      { keys: { token: 1 }, options: { unique: true } },
      { keys: { contestId: 1, userId: 1 } },
    ]);
  }

  async findByToken(token) {
    if (!token) return null;
    return this.findOne({ token: String(token).trim() });
  }

  async findActiveByContestAndUser(contestId, userId) {
    const all = await this.find({
      contestId: String(contestId),
      userId: String(userId),
    });
    const now = Date.now();
    return (all || []).filter(
      (t) => !t.expiresAt || new Date(t.expiresAt).getTime() > now
    );
  }
}

export const sebLaunchTokenRepository = new SebLaunchTokenRepository();
