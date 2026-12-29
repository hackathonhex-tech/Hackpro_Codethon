import express, { Router } from 'express';
import { proctoringController } from './proctoring.controller.js';
import { authMiddleware } from '../../middleware/auth.middleware.js';
import { requirePermission } from '../../middleware/rbac.middleware.js';
import { validateBody } from '../../middleware/validate.middleware.js';
import { logProctorEventSchema, attachProctorClipSchema, presignProctorUploadSchema, PERMISSIONS } from '@codeathon/shared';
import { asyncHandler } from '../../utils/asyncHandler.js';

const router = Router();

router.use(authMiddleware);

// Presigned direct-to-R2 upload URL (or local fallback)
router.post(
  '/upload-url',
  validateBody(presignProctorUploadSchema),
  asyncHandler((req, res) => proctoringController.getUploadUrl(req, res))
);

// Server-side proxy fallback for 30s before/after video clips when direct-to-R2 PUT is blocked by CORS/SEB/network
router.post(
  '/upload-clip',
  express.raw({ type: ['video/webm', 'application/octet-stream'], limit: '15mb' }),
  asyncHandler((req, res) => proctoringController.uploadClip(req, res))
);

// Signed read URL for private R2 proctoring artifacts
router.get(
  '/media-url',
  requirePermission(PERMISSIONS.PROCTORING_VIEW),
  asyncHandler((req, res) => proctoringController.getMediaUrl(req, res))
);

// Student logs violation or periodic compliant event
router.post(
  '/events',
  validateBody(logProctorEventSchema),
  asyncHandler((req, res) => proctoringController.logEvent(req, res))
);

// Student attaches 30s before/after video clips once post-violation buffer completes
router.post(
  '/events/attach-clip',
  validateBody(attachProctorClipSchema),
  asyncHandler((req, res) => proctoringController.attachClip(req, res))
);

// Admin views live feed
router.get(
  '/feed',
  requirePermission(PERMISSIONS.PROCTORING_VIEW),
  asyncHandler((req, res) => proctoringController.getFeed(req, res))
);

router.get(
  '/attempt/:attemptId',
  requirePermission(PERMISSIONS.PROCTORING_VIEW),
  asyncHandler((req, res) => proctoringController.getAttemptEvents(req, res))
);

router.get(
  '/reports/:contestId',
  requirePermission(PERMISSIONS.PROCTORING_VIEW),
  asyncHandler((req, res) => proctoringController.getContestReports(req, res))
);

router.get(
  '/report/:contestId/:attemptId',
  requirePermission(PERMISSIONS.PROCTORING_VIEW),
  asyncHandler((req, res) => proctoringController.getCandidateReport(req, res))
);

router.delete(
  '/report/:contestId/:attemptId',
  requirePermission(PERMISSIONS.PROCTORING_ACT_VIOLATIONS),
  asyncHandler((req, res) => proctoringController.deleteCandidateReport(req, res))
);

export default router;
