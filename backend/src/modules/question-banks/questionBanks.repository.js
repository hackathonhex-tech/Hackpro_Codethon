import { BaseRepository } from '../../utils/baseRepository.js';

class QuestionBanksRepository extends BaseRepository {
  constructor() {
    super('question_banks', null, [{ keys: { code: 1 }, options: { unique: false } }]);
  }

  async findByCode(code) {
    const clean = String(code || '').trim().toUpperCase();
    if (!clean) return null;
    const all = await this.find({});
    return all.find((qb) => String(qb.code || '').trim().toUpperCase() === clean) || null;
  }
}

export const questionBanksRepository = new QuestionBanksRepository();
