import { Router } from 'express';
import { contestsController } from './contests.controller.js';
import { authMiddleware } from '../../middleware/auth.middleware.js';
import { requirePermission, requireAnyPermission } from '../../middleware/rbac.middleware.js';
import { checkContestScope } from '../../middleware/contestScope.middleware.js';
import { validateBody } from '../../middleware/validate.middleware.js';
import { createContestSchema, updateContestSchema, adjustTimingSchema, PERMISSIONS } from '@codeathon/shared';
import { feedbackController } from '../feedback/feedback.controller.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { logAudit } from '../../middleware/audit.middleware.js';

const router = Router();

router.use(authMiddleware);

router.get(
  '/',
  requireAnyPermission([PERMISSIONS.CONTESTS_VIEW, PERMISSIONS.ASSESSMENT_DRIVES_VIEW]),
  asyncHandler((req, res) => contestsController.getAll(req, res))
);

router.get(
  '/:id',
  requireAnyPermission([PERMISSIONS.CONTESTS_VIEW, PERMISSIONS.ASSESSMENT_DRIVES_VIEW]),
  checkContestScope('id'),
  asyncHandler((req, res) => contestsController.getById(req, res))
);

router.post(
  '/',
  requireAnyPermission([PERMISSIONS.CONTESTS_CREATE, PERMISSIONS.ASSESSMENT_DRIVES_CREATE]),
  validateBody(createContestSchema),
  logAudit('CONTEST_CREATED', (req) => ({ contestTitle: req.body.title })),
  asyncHandler((req, res) => contestsController.create(req, res))
);

router.patch(
  '/:id',
  requireAnyPermission([PERMISSIONS.CONTESTS_UPDATE, PERMISSIONS.ASSESSMENT_DRIVES_UPDATE]),
  checkContestScope('id'),
  validateBody(updateContestSchema),
  logAudit('CONTEST_UPDATED', (req) => ({ contestId: req.params.id })),
  asyncHandler((req, res) => contestsController.update(req, res))
);

router.patch(
  '/:id/toggle-status',
  requireAnyPermission([PERMISSIONS.CONTESTS_UPDATE, PERMISSIONS.ASSESSMENT_DRIVES_PUBLISH]),
  checkContestScope('id'),
  logAudit('CONTEST_STATUS_TOGGLED', (req) => ({ contestId: req.params.id, isTurnedOff: req.body.isTurnedOff })),
  asyncHandler((req, res) => contestsController.toggleStatus(req, res))
);

router.post(
  '/:id/timing',
  requireAnyPermission([PERMISSIONS.CONTESTS_ADJUST_TIMING, PERMISSIONS.ASSESSMENT_DRIVES_ADJUST_TIMING]),
  checkContestScope('id'),
  validateBody(adjustTimingSchema),
  logAudit('CONTEST_TIMING_ADJUSTED', (req) => ({
    contestId: req.params.id,
    extensionMinutes: req.body.extensionMinutes,
    reason: req.body.reason,
  })),
  asyncHandler((req, res) => contestsController.adjustTiming(req, res))
);

router.post(
  '/:id/duplicate',
  requireAnyPermission([PERMISSIONS.CONTESTS_CREATE, PERMISSIONS.ASSESSMENT_DRIVES_CREATE]),
  logAudit('CONTEST_DUPLICATED', (req) => ({ originalId: req.params.id })),
  asyncHandler((req, res) => contestsController.duplicate(req, res))
);

router.get(
  '/:id/feedback',
  requirePermission(PERMISSIONS.CONTESTS_VIEW),
  checkContestScope('id'),
  asyncHandler((req, res) => feedbackController.listByContest(req, res))
);

router.delete(
  '/:id',
  requireAnyPermission([PERMISSIONS.CONTESTS_DELETE, PERMISSIONS.ASSESSMENT_DRIVES_DELETE]),
  checkContestScope('id'),
  logAudit('CONTEST_DELETED', (req) => ({ contestId: req.params.id })),
  asyncHandler((req, res) => contestsController.delete(req, res))
);

export default router;
