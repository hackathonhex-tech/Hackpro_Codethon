import { BaseRepository } from '../../utils/baseRepository.js';

class CompanyRepository extends BaseRepository {
  constructor() {
    super('companies', null, [
      { keys: { slug: 1 }, unique: true },
    ]);
  }

  async findBySlug(slug) {
    if (!slug) return null;
    return this.findOne({ slug: String(slug).trim().toLowerCase() });
  }
}

export const companyRepository = new CompanyRepository();
