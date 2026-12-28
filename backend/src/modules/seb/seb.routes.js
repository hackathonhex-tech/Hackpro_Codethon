import { Router } from 'express';
import { contestRepository } from '../contests/contests.repository.js';
import { assignmentsService } from '../assignments/assignments.service.js';
import { authMiddleware } from '../../middleware/auth.middleware.js';
import { ApiError } from '../../utils/ApiError.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { successResponse } from '../../utils/response.js';
import { getCookieOptions } from '../../utils/jwt.js';
import { sebLaunchTokenRepository } from './sebLaunchToken.repository.js';
import {
  buildSebPlistDict,
  computeSebConfigKey,
  exchangeSebLaunchToken,
  issueSebLaunchSession,
  resolveOfficialSebInstallers,
  resolveSebApiBase,
  resolveSebPortalBase,
  serializeSebPlistXml,
  verifySebRequest,
} from './seb.service.js';

const router = Router();

/**
 * Public metadata endpoint returning official Safe Exam Browser installer links
 * (Windows .exe and macOS .dmg) for rendering HACKPRO's in-portal SEB setup page.
 */
router.get(
  '/installers',
  asyncHandler(async (_req, res) => {
    const installers = await resolveOfficialSebInstallers();
    return successResponse(res, installers);
  })
);

/**
 * Direct installer download redirector so candidates never have to leave HACKPRO
 * to hunt through external GitHub/SafeExamBrowser pages.
 */
router.get(
  '/installers/download/:platform',
  asyncHandler(async (req, res) => {
    const platform = String(req.params.platform || '').toLowerCase();
    if (platform !== 'windows' && platform !== 'macos') {
      throw ApiError.badRequest('Supported platforms are windows and macos.');
    }
    const installers = await resolveOfficialSebInstallers();
    const target = installers[platform];
    if (!target?.url) {
      throw ApiError.notFound('SEB installer not available');
    }
    return res.redirect(302, target.url);
  })
);

/**
 * Authenticated endpoint creating a personalized `.seb` launch URL so the student doesn't have to
 * log in again inside Safe Exam Browser.
 */
router.post(
  '/launch/:contestId',
  authMiddleware,
  asyncHandler(async (req, res) => {
    const contest = await contestRepository.findById(req.params.contestId);
    if (!contest) {
      throw ApiError.notFound('Assessment not found');
    }

    if (contest.mode === 'assessment_drive' && !req.user?.isSuperAdmin && req.user?.role !== 'admin') {
      const enrolled = await assignmentsService.isUserEnrolled(contest.id, req.user);
      if (!enrolled) {
        throw ApiError.forbidden(
          'You are not enrolled in this assessment or your access has been removed.',
          'NOT_ENROLLED'
        );
      }
    }

    const portalBase = resolveSebPortalBase(req.body?.portalUrl || req.headers.origin || undefined);
    const apiBase = resolveSebApiBase(req);
    const { launchToken, configKey } = await issueSebLaunchSession({
      contest,
      user: req.user,
      portalBaseUrl: portalBase,
      apiBaseUrl: apiBase,
    });

    const query = `portalUrl=${encodeURIComponent(portalBase)}&lt=${encodeURIComponent(launchToken)}`;
    const downloadUrl = `${apiBase}/api/v1/seb/config/${contest.id}?${query}`;
    const deepLinkUrl = downloadUrl.startsWith('https://')
      ? downloadUrl.replace(/^https:\/\//i, 'sebs://')
      : downloadUrl.replace(/^http:\/\//i, 'seb://');

    return successResponse(res, {
      launchToken,
      configKey,
      downloadUrl,
      deepLinkUrl,
    });
  })
);

/**
 * Unauthenticated endpoint inside SEB to exchange the short-lived `sebToken` for standard auth tokens.
 */
router.post(
  '/exchange',
  asyncHandler(async (req, res) => {
    const { sebToken, contestId, sebDetected, sebConfigKeyHash, sebPageUrl } = req.body || {};
    const result = await exchangeSebLaunchToken({
      sebToken,
      contestId,
      headers: req.headers,
      sebDetected,
      sebConfigKeyHash,
      sebPageUrl,
    });

    res.cookie('access_token', result.accessToken, getCookieOptions(false));
    res.cookie('refresh_token', result.refreshToken, getCookieOptions(true));

    return successResponse(res, {
      user: result.user,
      accessToken: result.accessToken,
      refreshToken: result.refreshToken,
    });
  })
);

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

    let launchToken = '';
    const lt = String(req.query.lt || '').trim();
    if (lt) {
      const record = await sebLaunchTokenRepository.findByToken(lt);
      const isValidToken =
        record &&
        String(record.contestId) === String(contest.id) &&
        (!record.expiresAt || new Date(record.expiresAt).getTime() > Date.now());
      if (!isValidToken) {
        if (contest.mode === 'assessment_drive') {
          throw ApiError.forbidden(
            'Your SEB launch link has expired or your enrollment was removed.',
            'NOT_ENROLLED'
          );
        }
      } else {
        if (contest.mode === 'assessment_drive') {
          const enrolled = await assignmentsService.isUserEnrolled(contest.id, {
            userId: record.userId,
          });
          if (!enrolled) {
            await sebLaunchTokenRepository.delete(record.id || record._id).catch(() => {});
            throw ApiError.forbidden(
              'You are not enrolled in this assessment or your access has been removed.',
              'NOT_ENROLLED'
            );
          }
        }
        launchToken = record.token;
      }
    }

    const portalBase = resolveSebPortalBase(req.query.portalUrl || undefined);
    const apiBase = resolveSebApiBase(req);
    const dict = buildSebPlistDict({
      contest,
      portalBaseUrl: portalBase,
      apiBaseUrl: apiBase,
      launchToken,
    });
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

    if (contest.mode === 'assessment_drive' && !req.user?.isSuperAdmin && req.user?.role !== 'admin') {
      const enrolled = await assignmentsService.isUserEnrolled(contest.id, req.user);
      if (!enrolled) {
        throw ApiError.forbidden(
          'You are not enrolled in this assessment or your access has been removed.',
          'NOT_ENROLLED'
        );
      }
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
