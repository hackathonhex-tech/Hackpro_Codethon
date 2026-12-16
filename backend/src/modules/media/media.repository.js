import { BaseRepository } from '../../utils/baseRepository.js';

class MediaRepository extends BaseRepository {
  constructor() {
    super('media_assets');
  }
}

export const mediaRepository = new MediaRepository();
