import { emailTemplatesService } from './emailTemplates.service.js';
import { successResponse } from '../../utils/response.js';

export class EmailTemplatesController {
  async getAll(req, res) {
    const list = await emailTemplatesService.getAll();
    return successResponse(res, list);
  }

  async create(req, res) {
    const created = await emailTemplatesService.create(req.body);
    return successResponse(res, created, 201);
  }

  async update(req, res) {
    const updated = await emailTemplatesService.update(req.params.id, req.body);
    return successResponse(res, updated);
  }

  async delete(req, res) {
    await emailTemplatesService.delete(req.params.id);
    return successResponse(res, { message: 'Email template deleted successfully' });
  }
}

export const emailTemplatesController = new EmailTemplatesController();
