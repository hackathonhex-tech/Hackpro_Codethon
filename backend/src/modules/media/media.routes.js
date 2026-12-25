import { Router } from 'express';
import { authMiddleware } from '../../middleware/auth.middleware.js';
import { ApiError } from '../../utils/ApiError.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { successResponse } from '../../utils/response.js';
import { mediaRepository } from './media.repository.js';
import { isR2Configured, getObjectBufferFromR2 } from '../../utils/r2Storage.js';

const router = Router();
const r2AssetCache = new Map();

const ALLOWED_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
]);
const MAX_IMAGE_BYTES = 2.5 * 1024 * 1024; // 2.5 MB decoded image cap

/**
 * Parse and persist a base64 image data URL into media_assets and return its record.
 */
export async function saveDataUrlMedia({ dataUrl, filename = 'image.png', purpose = 'general', uploadedBy = null }) {
  if (typeof dataUrl !== 'string') {
    throw ApiError.badRequest('Invalid image payload.');
  }
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/s);
  if (!match) {
    throw ApiError.badRequest('Image must be a valid base64 data URL.');
  }
  const mime = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
  if (!ALLOWED_MIME_TYPES.has(mime)) {
    throw ApiError.badRequest('Only PNG, JPEG, WEBP, and GIF images are allowed.');
  }
  const base64Data = match[2].replace(/\s+/g, '');
  const buffer = Buffer.from(base64Data, 'base64');
  if (!buffer.length || buffer.length > MAX_IMAGE_BYTES) {
    throw ApiError.badRequest('Image size must be between 1 byte and 2.5 MB.');
  }

  const asset = await mediaRepository.create({
    contentType: mime,
    base64: base64Data,
    byteLength: buffer.length,
    filename: String(filename || 'image').slice(0, 120),
    purpose: String(purpose || 'general').slice(0, 60),
    uploadedBy: uploadedBy || null,
    createdAt: new Date().toISOString(),
  });

  return {
    id: asset.id,
    contentType: asset.contentType,
    byteLength: asset.byteLength,
    url: `/api/v1/media/${asset.id}`,
  };
}

// Authenticated upload endpoint for question output images and candidate calibration photos
router.post(
  '/upload',
  authMiddleware,
  asyncHandler(async (req, res) => {
    const { dataUrl, filename, purpose } = req.body || {};
    const saved = await saveDataUrlMedia({
      dataUrl,
      filename,
      purpose,
      uploadedBy: req.user?.userId || null,
    });
    return successResponse(res, saved, 201);
  })
);

// Public static branding asset delivery backed by Cloudflare R2
router.get(
  '/assets/:filename',
  asyncHandler(async (req, res) => {
    const filename = String(req.params.filename || '').trim();
    if (!/^[a-zA-Z0-9._-]+$/.test(filename)) {
      throw ApiError.badRequest('Invalid asset filename');
    }
    if (!isR2Configured()) {
      throw ApiError.notFound('Cloud R2 storage is not configured');
    }
    const key = `assets/${filename}`;
    let buffer = r2AssetCache.get(key);
    if (!buffer) {
      buffer = await getObjectBufferFromR2(key);
      if (!buffer || !buffer.length) {
        throw ApiError.notFound('Asset not found');
      }
      r2AssetCache.set(key, buffer);
    }
    const ext = filename.split('.').pop()?.toLowerCase();
    const contentType =
      ext === 'png'
        ? 'image/png'
        : ext === 'webp'
        ? 'image/webp'
        : ext === 'svg'
        ? 'image/svg+xml'
        : 'image/jpeg';
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    return res.send(buffer);
  })
);

// Public asset delivery (unpredictable UUID IDs, cross-origin img safe)
router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const asset = await mediaRepository.findById(req.params.id);
    if (!asset || !asset.base64) {
      throw ApiError.notFound('Media asset not found');
    }
    const buffer = Buffer.from(asset.base64, 'base64');
    res.setHeader('Content-Type', asset.contentType || 'image/png');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    return res.send(buffer);
  })
);

export default router;
