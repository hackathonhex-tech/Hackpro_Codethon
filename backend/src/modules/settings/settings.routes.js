import { Router } from 'express';
import { settingsController } from './settings.controller.js';
import { authMiddleware } from '../../middleware/auth.middleware.js';
import { requirePermission } from '../../middleware/rbac.middleware.js';
import { validateBody } from '../../middleware/validate.middleware.js';
import { updateSiteSettingsSchema, PERMISSIONS } from '@codeathon/shared';
import { asyncHandler } from '../../utils/asyncHandler.js';

const router = Router();

// Public feature flag state (used by Student & Admin portals to show/hide temporary upload pages)
router.get(
  '/public',
  asyncHandler((req, res) => settingsController.getPublic(req, res))
);

// Authenticated admin settings
router.get(
  '/',
  authMiddleware,
  requirePermission(PERMISSIONS.SETTINGS_VIEW),
  asyncHandler((req, res) => settingsController.getAdmin(req, res))
);

router.patch(
  '/',
  authMiddleware,
  requirePermission(PERMISSIONS.SETTINGS_UPDATE),
  validateBody(updateSiteSettingsSchema),
  asyncHandler((req, res) => settingsController.updateAdmin(req, res))
);

export default router;
