import { BaseRepository } from '../../utils/baseRepository.js';

class EmailTemplatesRepository extends BaseRepository {
  constructor() {
    super('email_templates', null, [{ keys: { templateId: 1 }, options: { unique: false } }]);
  }

  async findByTemplateId(templateId) {
    const clean = String(templateId || '').trim().toUpperCase();
    if (!clean) return null;
    const all = await this.find({});
    return all.find((t) => String(t.templateId || '').trim().toUpperCase() === clean) || null;
  }
}

export const emailTemplatesRepository = new EmailTemplatesRepository();
