import { proctoringService } from './proctoring.service.js';
import { successResponse } from '../../utils/response.js';

export class ProctoringController {
  async logEvent(req, res) {
    const contestId = req.body.contestId || req.params.contestId;
    const result = await proctoringService.logEvent(contestId, req.user, req.body);
    return successResponse(res, result, 201);
  }

  async attachClip(req, res) {
    const result = await proctoringService.attachClipToEvents(req.user, req.body);
    return successResponse(res, result);
  }

  async getUploadUrl(req, res) {
    const data = await proctoringService.getUploadUrl(req.user, req.body);
    return successResponse(res, data);
  }

  async uploadClip(req, res) {
    const data = await proctoringService.uploadClipBuffer(req.user, {
      contestId: req.query.contestId || req.headers['x-contest-id'],
      attemptId: req.query.attemptId || req.headers['x-attempt-id'],
      contentType: req.query.contentType || req.headers['content-type'] || 'video/webm',
      buffer: req.body,
    });
    return successResponse(res, data, 201);
  }

  async getMediaUrl(req, res) {
    const data = await proctoringService.getSignedMediaUrl(req.query.key);
    return successResponse(res, data);
  }

  async getFeed(req, res) {
    const contestId = req.params.contestId || req.query.contestId;
    const feed = await proctoringService.getFeedByContest(contestId);
    return successResponse(res, feed);
  }

  async getAttemptEvents(req, res) {
    const events = await proctoringService.getEventsByAttempt(req.params.attemptId);
    return successResponse(res, events);
  }

  async getContestReports(req, res) {
    const reports = await proctoringService.getContestCandidateReports(req.params.contestId, req.query);
    return successResponse(res, reports);
  }

  async getCandidateReport(req, res) {
    const report = await proctoringService.getCandidateReport(req.params.contestId, req.params.attemptId);
    return successResponse(res, report);
  }

  async deleteCandidateReport(req, res) {
    const result = await proctoringService.deleteCandidateReport(
      req.params.contestId,
      req.params.attemptId,
      req.user
    );
    return successResponse(res, result);
  }
}

export const proctoringController = new ProctoringController();
