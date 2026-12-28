import { feedbackService } from './feedback.service.js';
import { successResponse } from '../../utils/response.js';

export class FeedbackController {
  async getMyStatus(req, res) {
    const result = await feedbackService.getMyFeedbackStatus(req.params.id, req.user);
    return successResponse(res, result);
  }

  async submit(req, res) {
    const result = await feedbackService.submitFeedback(req.params.id, req.user, req.body);
    return successResponse(res, result, result.alreadySubmitted ? 200 : 201);
  }

  async listByContest(req, res) {
    const result = await feedbackService.getContestFeedbacks(req.params.id);
    return successResponse(res, result);
  }
}

export const feedbackController = new FeedbackController();
