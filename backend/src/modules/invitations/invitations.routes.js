import { Router } from 'express';
import { invitationsController } from './invitations.controller.js';
import { authMiddleware } from '../../middleware/auth.middleware.js';
import { requireAnyPermission } from '../../middleware/rbac.middleware.js';
import { PERMISSIONS } from '@codeathon/shared';
import { asyncHandler } from '../../utils/asyncHandler.js';

const router = Router({ mergeParams: true });

router.use(authMiddleware);

router.get(
  '/',
  requireAnyPermission([PERMISSIONS.CONTESTS_VIEW, PERMISSIONS.ASSESSMENT_DRIVES_VIEW]),
  asyncHandler((req, res) => invitationsController.getStatus(req, res))
);

router.post(
  '/send',
  requireAnyPermission([PERMISSIONS.CONTESTS_UPDATE, PERMISSIONS.ASSESSMENT_DRIVES_UPDATE]),
  asyncHandler((req, res) => invitationsController.send(req, res))
);

router.post(
  '/resend-failed',
  requireAnyPermission([PERMISSIONS.CONTESTS_UPDATE, PERMISSIONS.ASSESSMENT_DRIVES_UPDATE]),
  asyncHandler((req, res) => invitationsController.resendFailed(req, res))
);

export default router;
