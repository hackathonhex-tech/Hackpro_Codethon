import express, { Router } from 'express';
import { tempUploadsController } from './tempUploads.controller.js';
import { authMiddleware } from '../../middleware/auth.middleware.js';
import { requirePermission } from '../../middleware/rbac.middleware.js';
import { validateBody } from '../../middleware/validate.middleware.js';
import {
  presignTempUploadSchema,
  confirmTempUploadSchema,
  PERMISSIONS,
} from '@codeathon/shared';
import { asyncHandler } from '../../utils/asyncHandler.js';

const router = Router();

router.use(authMiddleware);

router.post(
  '/presign',
  validateBody(presignTempUploadSchema),
  asyncHandler((req, res) => tempUploadsController.presign(req, res))
);

// Local binary upload fallback when R2 is not configured
router.put(
  '/local-upload/:uploadId',
  express.raw({ type: () => true, limit: '260mb' }),
  asyncHandler((req, res) => tempUploadsController.uploadLocalBlob(req, res))
);

router.post(
  '/confirm',
  validateBody(confirmTempUploadSchema),
  asyncHandler((req, res) => tempUploadsController.confirm(req, res))
);

router.get(
  '/',
  asyncHandler((req, res) => tempUploadsController.list(req, res))
);

router.get(
  '/local-download/:id',
  asyncHandler((req, res) => tempUploadsController.streamLocalDownload(req, res))
);

router.get(
  '/folder/:folderGroupId/download',
  asyncHandler((req, res) => tempUploadsController.downloadFolderZip(req, res))
);

router.delete(
  '/folder/:folderGroupId',
  asyncHandler((req, res) => tempUploadsController.removeFolder(req, res))
);

router.post(
  '/purge-expired',
  requirePermission(PERMISSIONS.TEMP_UPLOADS_DELETE),
  asyncHandler((req, res) => tempUploadsController.purgeExpired(req, res))
);

router.get(
  '/:id/download',
  asyncHandler((req, res) => tempUploadsController.getDownloadInfo(req, res))
);

router.delete(
  '/:id',
  asyncHandler((req, res) => tempUploadsController.remove(req, res))
);

export default router;
