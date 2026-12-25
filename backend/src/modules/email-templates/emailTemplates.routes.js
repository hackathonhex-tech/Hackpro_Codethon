import { Router } from 'express';
import { emailTemplatesController } from './emailTemplates.controller.js';
import { authMiddleware } from '../../middleware/auth.middleware.js';
import { requirePermission } from '../../middleware/rbac.middleware.js';
import { validateBody } from '../../middleware/validate.middleware.js';
import { createEmailTemplateSchema, updateEmailTemplateSchema, PERMISSIONS } from '@codeathon/shared';
import { asyncHandler } from '../../utils/asyncHandler.js';

const router = Router();

router.use(authMiddleware);

router.get(
  '/',
  requirePermission(PERMISSIONS.CONTESTS_VIEW),
  asyncHandler((req, res) => emailTemplatesController.getAll(req, res))
);

router.post(
  '/',
  requirePermission(PERMISSIONS.CONTESTS_CREATE),
  validateBody(createEmailTemplateSchema),
  asyncHandler((req, res) => emailTemplatesController.create(req, res))
);

router.patch(
  '/:id',
  requirePermission(PERMISSIONS.CONTESTS_UPDATE),
  validateBody(updateEmailTemplateSchema),
  asyncHandler((req, res) => emailTemplatesController.update(req, res))
);

router.delete(
  '/:id',
  requirePermission(PERMISSIONS.CONTESTS_DELETE),
  asyncHandler((req, res) => emailTemplatesController.delete(req, res))
);

export default router;
