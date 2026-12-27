import { attemptsService } from './attempts.service.js';
import { successResponse } from '../../utils/response.js';
import { resolveSebApiBase, resolveSebPortalBase } from '../seb/seb.service.js';

export class AttemptsController {
  async joinByBatchCode(req, res) {
    const { batchCode } = req.body;
    const result = await attemptsService.joinByBatchCode(batchCode, req.user);
    return successResponse(res, result);
  }

  async getAssignedContests(req, res) {
    const list = await attemptsService.getAssignedContests(req.user);
    return successResponse(res, list);
  }

  async getContestOverview(req, res) {
    const contestId = req.params.id;
    const overview = await attemptsService.getContestOverview(contestId, req.user);
    return successResponse(res, overview);
  }

  async startAttempt(req, res) {
    const contestId = req.params.id;
    const clientSessionId = req.headers['x-exam-session-id'] || req.body?.clientSessionId || '';
    const attempt = await attemptsService.startAttempt(contestId, req.user, {
      ...(req.body || {}),
      clientSessionId: String(clientSessionId || ''),
      headers: req.headers,
      portalBaseUrl: resolveSebPortalBase(req.headers.origin || undefined),
      apiBaseUrl: resolveSebApiBase(req),
    });
    return successResponse(res, attempt);
  }

  async getAttemptState(req, res) {
    const contestId = req.params.id;
    const clientSessionId = String(req.headers['x-exam-session-id'] || req.query?.clientSessionId || '');
    const state = await attemptsService.getAttemptState(contestId, req.user, {
      clientSessionId,
      ip: req.ip,
      userAgent: req.headers['user-agent'] || '',
      headers: req.headers,
      portalBaseUrl: resolveSebPortalBase(req.headers.origin || undefined),
      apiBaseUrl: resolveSebApiBase(req),
    });
    return successResponse(res, state);
  }

  async saveAnswer(req, res) {
    const contestId = req.params.id;
    const result = await attemptsService.saveAnswer(contestId, req.user, req.body);
    return successResponse(res, result);
  }

  async saveAnswersBatch(req, res) {
    const contestId = req.params.id;
    const result = await attemptsService.saveAnswersBatch(contestId, req.user, req.body);
    return successResponse(res, result);
  }

  async runCode(req, res) {
    const contestId = req.params.id;
    const result = await attemptsService.runCode(contestId, req.user, req.body);
    return successResponse(res, result);
  }

  async submitCode(req, res) {
    const contestId = req.params.id;
    const result = await attemptsService.submitCode(contestId, req.user, req.body);
    return successResponse(res, result);
  }

  async generateVibeCode(req, res) {
    const contestId = req.params.id;
    const result = await attemptsService.generateVibeCode(contestId, req.user, req.body);
    return successResponse(res, result);
  }

  async triggerVibeDebug(req, res) {
    const contestId = req.params.id;
    const result = await attemptsService.triggerVibeDebug(contestId, req.user, req.body);
    return successResponse(res, result);
  }

  async advanceStage(req, res) {
    const contestId = req.params.id;
    const reason = req.body?.reason || 'stage_submit';
    const result = await attemptsService.advanceStage(contestId, req.user, reason);
    return successResponse(res, result);
  }

  async beginStage(req, res) {
    const contestId = req.params.id;
    const result = await attemptsService.beginStage(contestId, req.user);
    return successResponse(res, result);
  }

  async finishAttempt(req, res) {
    const contestId = req.params.id;
    const reason = req.body.reason || 'user_submit';
    const result = await attemptsService.finishAttempt(contestId, req.user, reason);
    return successResponse(res, result);
  }
}

export const attemptsController = new AttemptsController();
