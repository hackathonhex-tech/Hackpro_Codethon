import { BaseRepository } from '../../utils/baseRepository.js';

class RubricRepository extends BaseRepository {
  constructor() {
    super('rubrics', null, [{ keys: { isDefault: 1 } }], { enableRedisCache: true });
  }
}

export const rubricRepository = new RubricRepository();
