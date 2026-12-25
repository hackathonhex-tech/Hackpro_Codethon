import { questionBanksService } from './questionBanks.service.js';
import { successResponse } from '../../utils/response.js';

export class QuestionBanksController {
  async getAll(req, res) {
    const list = await questionBanksService.getAll();
    return successResponse(res, list);
  }

  async getById(req, res) {
    const bank = await questionBanksService.getById(req.params.id);
    return successResponse(res, bank);
  }

  async create(req, res) {
    const bank = await questionBanksService.create(req.body);
    return successResponse(res, bank, 201);
  }

  async update(req, res) {
    const bank = await questionBanksService.update(req.params.id, req.body);
    return successResponse(res, bank);
  }

  async delete(req, res) {
    await questionBanksService.delete(req.params.id);
    return successResponse(res, { message: 'Question bank deleted successfully' });
  }
}

export const questionBanksController = new QuestionBanksController();
