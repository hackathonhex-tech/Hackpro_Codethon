import { BaseRepository } from '../../utils/baseRepository.js';

class TempUploadsRepository extends BaseRepository {
  constructor() {
    super('temp_uploads', null, [
      { keys: { uploadedBy: 1 } },
      { keys: { folderGroupId: 1 } },
      { keys: { expiresAt: 1 } },
    ]);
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
