import { questionStagesService } from './questionStages.service.js';
import { sendSuccess } from '../../utils/response.js';

export class QuestionStagesController {
  async getAll(req, res) {
    const stages = await questionStagesService.getAll();
    return sendSuccess(res, stages);
  }

  async getById(req, res) {
    const stage = await questionStagesService.getById(req.params.id);
    return sendSuccess(res, stage);
  }

  async create(req, res) {
    const created = await questionStagesService.create(req.body);
    return sendSuccess(res, created, 201);
  }

  async update(req, res) {
    const updated = await questionStagesService.update(req.params.id, req.body);
    return sendSuccess(res, updated);
  }

  async delete(req, res) {
    await questionStagesService.delete(req.params.id);
    return sendSuccess(res, { message: 'Question stage deleted' });
  }
}

export const questionStagesController = new QuestionStagesController();
