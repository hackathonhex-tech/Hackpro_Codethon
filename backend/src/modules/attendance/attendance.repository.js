import { BaseRepository } from '../../utils/baseRepository.js';

class AttendanceRepository extends BaseRepository {
  constructor() {
    super('attendance', null, [
      { keys: { contestId: 1, userId: 1 } },
    ]);
  }

  async findByContestAndUser(contestId, userId) {
    return this.findOne({ contestId, userId });
  }

  async findByContest(contestId) {
    return this.find({ contestId });
  }
}

export const attendanceRepository = new AttendanceRepository();
