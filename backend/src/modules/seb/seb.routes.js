import { Router } from 'express';
import { contestRepository } from '../contests/contests.repository.js';
import { authMiddleware } from '../../middleware/auth.middleware.js';
import { ApiError } from '../../utils/ApiError.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { successResponse } from '../../utils/response.js';
import {
  buildSebPlistDict,
  computeSebConfigKey,
  resolveSebApiBase,
  resolveSebPortalBase,
  serializeSebPlistXml,
  verifySebRequest,
} from './seb.service.js';

const router = Router();

/**
 * Unauthenticated endpoint so Safe Exam Browser (`sebs://`) can fetch the `.seb` plist directly.
 */
router.get(
  '/config/:contestId',
  asyncHandler(async (req, res) => {
    const contest = await contestRepository.findById(req.params.contestId);
    if (!contest) {
      throw ApiError.notFound('Assessment not found');
    }

    const portalBase = resolveSebPortalBase(req.query.portalUrl || undefined);
    const apiBase = resolveSebApiBase(req);
    const dict = buildSebPlistDict({ contest, portalBaseUrl: portalBase, apiBaseUrl: apiBase });
    const xml = serializeSebPlistXml(dict);
    const configKey = computeSebConfigKey(dict);

    const safeSlug = String(contest.batchCode || contest.title || contest.id || 'exam')
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .slice(0, 40);

    res.setHeader('Content-Type', 'application/seb');
    res.setHeader('Content-Disposition', `attachment; filename="HACKPRO-${safeSlug}.seb"`);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-HACKPRO-SEB-ConfigKey', configKey);
    return res.status(200).send(xml);
  })
);

/**
 * Authenticated pre-flight check so frontend can display SEB Config Key verification status.
 */
router.post(
  '/verify/:contestId',
  authMiddleware,
  asyncHandler(async (req, res) => {
    const contest = await contestRepository.findById(req.params.contestId);
    if (!contest) {
      throw ApiError.notFound('Assessment not found');
    }

    const portalBase = resolveSebPortalBase(req.headers.origin || undefined);
    const apiBase = resolveSebApiBase(req);
    const dict = buildSebPlistDict({ contest, portalBaseUrl: portalBase, apiBaseUrl: apiBase });
    const expectedConfigKey =
      (contest.sebConfig?.customConfigKey && String(contest.sebConfig.customConfigKey).trim().toLowerCase()) ||
      computeSebConfigKey(dict);

    const result = verifySebRequest({
      contest,
      headers: req.headers,
      body: req.body || {},
      portalBaseUrl: portalBase,
      apiBaseUrl: apiBase,
    });

    return successResponse(res, {
      ...result,
      configKeyPreview: expectedConfigKey.slice(0, 12),
    });
  })
);

export default router;
