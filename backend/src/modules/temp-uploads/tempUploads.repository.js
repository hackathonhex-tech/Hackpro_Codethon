import { BaseRepository } from '../../utils/baseRepository.js';

class TempUploadsRepository extends BaseRepository {
  constructor() {
    super('temp_uploads');
  }

  async findAll() {
    return this.find({});
  }

  async findByUploader(userId) {
    return this.find({ uploadedBy: userId });
  }

  async findByFolderGroupId(folderGroupId) {
    if (!folderGroupId) return [];
    return this.find({ folderGroupId });
  }
}

export const tempUploadsRepository = new TempUploadsRepository();
