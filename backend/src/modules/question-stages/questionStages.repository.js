import { BaseRepository } from '../../utils/baseRepository.js';

class QuestionStagesRepository extends BaseRepository {
  constructor() {
    super('question_stages', null, [{ keys: { stageCode: 1 }, options: { unique: false } }]);
  }

  async findByCode(code) {
    const clean = String(code || '').trim().toUpperCase();
    if (!clean) return null;
    const all = await this.find({});
    return all.find((st) => String(st.stageCode || '').trim().toUpperCase() === clean) || null;
  }
}

export const questionStagesRepository = new QuestionStagesRepository();
