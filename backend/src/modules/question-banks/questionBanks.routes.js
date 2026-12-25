import { Router } from 'express';
import { questionBanksController } from './questionBanks.controller.js';
import { authMiddleware } from '../../middleware/auth.middleware.js';
import { requirePermission } from '../../middleware/rbac.middleware.js';
import { validateBody } from '../../middleware/validate.middleware.js';
import { createQuestionBankSchema, updateQuestionBankSchema, PERMISSIONS } from '@codeathon/shared';
import { asyncHandler } from '../../utils/asyncHandler.js';

const router = Router();

router.use(authMiddleware);

router.get(
  '/',
  requirePermission(PERMISSIONS.QUESTIONS_VIEW),
  asyncHandler((req, res) => questionBanksController.getAll(req, res))
);

router.get(
  '/:id',
  requirePermission(PERMISSIONS.QUESTIONS_VIEW),
  asyncHandler((req, res) => questionBanksController.getById(req, res))
);

router.post(
  '/',
  requirePermission(PERMISSIONS.QUESTIONS_CREATE),
  validateBody(createQuestionBankSchema),
  asyncHandler((req, res) => questionBanksController.create(req, res))
);

router.patch(
  '/:id',
  requirePermission(PERMISSIONS.QUESTIONS_UPDATE),
  validateBody(updateQuestionBankSchema),
  asyncHandler((req, res) => questionBanksController.update(req, res))
);

router.delete(
  '/:id',
  requirePermission(PERMISSIONS.QUESTIONS_DELETE),
  asyncHandler((req, res) => questionBanksController.delete(req, res))
);

export default router;
