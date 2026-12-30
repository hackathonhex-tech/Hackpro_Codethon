import { Router } from 'express';
import { questionStagesController } from './questionStages.controller.js';
import { authMiddleware } from '../../middleware/auth.middleware.js';
import { requirePermission } from '../../middleware/rbac.middleware.js';
import { validateBody } from '../../middleware/validate.middleware.js';
import { createQuestionStageSchema, updateQuestionStageSchema, PERMISSIONS } from '@codeathon/shared';
import { asyncHandler } from '../../utils/asyncHandler.js';

const router = Router();

router.use(authMiddleware);

router.get(
  '/',
  requirePermission(PERMISSIONS.QUESTIONS_VIEW),
  asyncHandler((req, res) => questionStagesController.getAll(req, res))
);

router.get(
  '/:id',
  requirePermission(PERMISSIONS.QUESTIONS_VIEW),
  asyncHandler((req, res) => questionStagesController.getById(req, res))
);

router.post(
  '/',
  requirePermission(PERMISSIONS.QUESTIONS_CREATE),
  validateBody(createQuestionStageSchema),
  asyncHandler((req, res) => questionStagesController.create(req, res))
);

router.patch(
  '/:id',
  requirePermission(PERMISSIONS.QUESTIONS_UPDATE),
  validateBody(updateQuestionStageSchema),
  asyncHandler((req, res) => questionStagesController.update(req, res))
);

router.delete(
  '/:id',
  requirePermission(PERMISSIONS.QUESTIONS_DELETE),
  asyncHandler((req, res) => questionStagesController.delete(req, res))
);

export default router;
