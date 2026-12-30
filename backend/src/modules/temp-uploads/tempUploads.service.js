import fs from 'fs';
import path from 'path';
import { v4 as uuidv4 } from 'uuid';
import { tempUploadsRepository } from './tempUploads.repository.js';
import { settingsRepository } from '../settings/settings.repository.js';
import { userRepository } from '../users/users.repository.js';
import { roleRepository } from '../roles/roles.repository.js';
import { auditRepository } from '../audit/audit.repository.js';
import { ApiError } from '../../utils/ApiError.js';
import { PERMISSIONS, SYSTEM_ROLES } from '@codeathon/shared';
import {
  isR2Configured,
  createPresignedUploadUrl,
  createPresignedReadUrl,
  getObjectBufferFromR2,
  deleteObjectFromR2,
} from '../../utils/r2Storage.js';
import { buildZipBuffer } from '../../utils/zipBuilder.js';

const LOCAL_BLOB_DIR = path.resolve(process.cwd(), 'data', 'temp_upload_blobs');

function sanitizeFilename(name) {
  const base = path.basename(String(name || 'file').trim());
  const cleaned = base.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 180);
  return cleaned || 'file';
}

function sanitizeRelativePath(relPath, fallbackName) {
  if (!relPath || typeof relPath !== 'string') return fallbackName;
  const parts = relPath
    .replace(/\\/g, '/')
    .split('/')
    .map((p) => p.trim())
    .filter((p) => p && p !== '.' && p !== '..');
  if (parts.length === 0) return fallbackName;
  return parts.map(sanitizeFilename).join('/').slice(0, 500);
}

export class TempUploadsService {
  constructor() {
    this.pendingLocalUploads = new Map();
  }

  _assertNotStudent(user) {
    const roleStr = String(user?.role || '').toLowerCase();
    const roleIdStr = String(user?.roleId || '').toLowerCase();
    const roleNameStr = String(user?.roleName || '').toLowerCase();
    if (
      !user ||
      roleStr === 'student' ||
      roleStr === 'candidate' ||
      roleStr === 'participant' ||
      roleIdStr === 'student' ||
      roleNameStr.includes('student') ||
      roleNameStr.includes('candidate') ||
      roleNameStr.includes('participant')
    ) {
      throw ApiError.forbidden(
        'Students are not permitted to upload or access temporary files.'
      );
    }
  }

  async _resolveStaffContext(user) {
    this._assertNotStudent(user);

    const roleStr = String(user.role || '').toLowerCase();
    const roleNameStr = String(user.roleName || '').toLowerCase();

    if (
      roleStr === SYSTEM_ROLES.SUPER_ADMIN ||
      roleStr === 'superadmin' ||
      user.isSuperAdmin === true ||
      user.roleId === SYSTEM_ROLES.SUPER_ADMIN
    ) {
      return { isFullAdmin: true, permissions: [], roleId: SYSTEM_ROLES.SUPER_ADMIN };
    }

    if (roleStr === 'admin' || roleNameStr === 'admin' || roleNameStr === 'administrator') {
      return { isFullAdmin: true, permissions: [], roleId: SYSTEM_ROLES.ADMIN };
    }

    let permissions = Array.isArray(user.permissions) ? user.permissions : [];
    let roleId = user.roleId || user.role || null;

    const freshUser = await userRepository.findById(user.userId || user.id);
    if (freshUser) {
      if (!freshUser.isActive) {
        throw ApiError.unauthorized('Account deactivated or deleted');
      }
      this._assertNotStudent(freshUser);
      const freshRoleStr = String(freshUser.role || '').toLowerCase();
      if (freshRoleStr === 'super_admin' || freshRoleStr === 'superadmin' || freshUser.isSuperAdmin) {
        return { isFullAdmin: true, permissions: [], roleId: SYSTEM_ROLES.SUPER_ADMIN };
      }
      if (freshRoleStr === 'admin') {
        return { isFullAdmin: true, permissions: [], roleId: SYSTEM_ROLES.ADMIN };
      }
      roleId = freshUser.roleId || freshUser.role || roleId;
      const freshRole = await roleRepository.findById(roleId);
      if (freshRole && Array.isArray(freshRole.permissions)) {
        permissions = freshRole.permissions;
      }
    }

    return { isFullAdmin: false, permissions, roleId };
  }

  _isRoleAllowedBySettings(ctx, settings) {
    if (ctx.isFullAdmin) return true;
    if (!settings.tempUploadEnabled) return false;
    if (settings.tempUploadAllowAllCreatedRoles !== false) return true;
    const allowedIds = Array.isArray(settings.tempUploadAllowedRoleIds)
      ? settings.tempUploadAllowedRoleIds.map(String)
      : [];
    return Boolean(ctx.roleId && allowedIds.includes(String(ctx.roleId)));
  }

  async _ensureFeatureEnabled(settings) {
    if (!settings.tempUploadEnabled) {
      throw ApiError.forbidden(
        'Temporary File Upload feature is currently turned OFF in Settings.',
        'FEATURE_DISABLED'
      );
    }
  }

  async presignUpload(user, payload) {
    const ctx = await this._resolveStaffContext(user);
    const settings = await settingsRepository.getPlatformSettings();
    await this._ensureFeatureEnabled(settings);

    const canUpload =
      ctx.isFullAdmin ||
      ctx.permissions.includes(PERMISSIONS.TEMP_UPLOADS_UPLOAD) ||
      this._isRoleAllowedBySettings(ctx, settings);

    if (!canUpload) {
      throw ApiError.forbidden(
        'Your role does not have permission to upload temporary files.',
        'PERMISSION_DENIED'
      );
    }

    const maxBytes = (Number(settings.tempUploadMaxFileSizeMb) || 50) * 1024 * 1024;
    const sizeBytes = Number(payload.sizeBytes) || 0;
    if (sizeBytes < 0 || sizeBytes > maxBytes) {
      throw ApiError.badRequest(`File size exceeds allowed limit of ${settings.tempUploadMaxFileSizeMb || 50} MB.`);
    }

    const filename = sanitizeFilename(payload.filename);
    const relativePath = sanitizeRelativePath(payload.relativePath, filename);
    const folderName = payload.folderName ? sanitizeFilename(payload.folderName) : null;
    const contentType = String(payload.contentType || '').trim() || 'application/octet-stream';
    const uploadId = uuidv4();
    const userId = String(user.userId || user.id);

    if (isR2Configured()) {
      const safeUser = userId.replace(/[^a-zA-Z0-9_-]/g, '');
      const key = `temp-uploads/staff/${safeUser}/${Date.now()}-${uploadId.slice(0, 8)}-${filename}`;
      const signed = await createPresignedUploadUrl({
        key,
        contentType,
        expiresIn: 600,
      });
      return {
        mode: 'r2',
        uploadId,
        key,
        uploadUrl: signed.uploadUrl,
        contentType,
        filename,
        relativePath,
        folderName,
        expiresIn: signed.expiresIn,
      };
    }

    const key = `local-temp/${uploadId}-${filename}`;
    this.pendingLocalUploads.set(uploadId, {
      userId,
      key,
      maxBytes,
      expiresAt: Date.now() + 15 * 60 * 1000,
    });

    return {
      mode: 'local',
      uploadId,
      key,
      uploadUrl: `/temp-uploads/local-upload/${uploadId}`,
      contentType,
      filename,
      relativePath,
      folderName,
      expiresIn: 900,
    };
  }

  async saveLocalBlob(user, uploadId, buffer) {
    this._assertNotStudent(user);
    const pending = this.pendingLocalUploads.get(uploadId);
    const userId = String(user.userId || user.id);
    if (!pending || pending.userId !== userId || pending.expiresAt < Date.now()) {
      throw ApiError.badRequest('Upload session expired or invalid.');
    }
    if (!Buffer.isBuffer(buffer)) {
      throw ApiError.badRequest('Invalid binary payload.');
    }
    if (buffer.length > pending.maxBytes) {
      throw ApiError.badRequest('File exceeds maximum allowed size.');
    }

    if (!fs.existsSync(LOCAL_BLOB_DIR)) {
      await fs.promises.mkdir(LOCAL_BLOB_DIR, { recursive: true });
    }
    const safeId = path.basename(uploadId).replace(/[^a-zA-Z0-9_-]/g, '');
    const blobPath = path.join(LOCAL_BLOB_DIR, safeId);
    await fs.promises.writeFile(blobPath, buffer);
    this.pendingLocalUploads.delete(uploadId);

    return { uploadId: safeId, sizeBytes: buffer.length };
  }

  async confirmUpload(user, payload) {
    const ctx = await this._resolveStaffContext(user);
    const settings = await settingsRepository.getPlatformSettings();
    await this._ensureFeatureEnabled(settings);

    const canUpload =
      ctx.isFullAdmin ||
      ctx.permissions.includes(PERMISSIONS.TEMP_UPLOADS_UPLOAD) ||
      this._isRoleAllowedBySettings(ctx, settings);

    if (!canUpload) {
      throw ApiError.forbidden(
        'Your role does not have permission to upload temporary files.',
        'PERMISSION_DENIED'
      );
    }

    const maxBytes = (Number(settings.tempUploadMaxFileSizeMb) || 50) * 1024 * 1024;
    const sizeBytes = Number(payload.sizeBytes) || 0;
    if (sizeBytes < 0 || sizeBytes > maxBytes) {
      throw ApiError.badRequest(`File size exceeds allowed limit of ${settings.tempUploadMaxFileSizeMb || 50} MB.`);
    }

    const filename = sanitizeFilename(payload.filename);
    const relativePath = sanitizeRelativePath(payload.relativePath, filename);
    const folderName = payload.folderName ? sanitizeFilename(payload.folderName) : null;
    const retentionDays = Number(settings.tempUploadRetentionDays) || 7;
    const now = new Date();
    const expiresAt = new Date(now.getTime() + retentionDays * 24 * 60 * 60 * 1000).toISOString();

    const record = await tempUploadsRepository.create({
      id: payload.uploadId,
      key: payload.key,
      storageMode: payload.storageMode || (isR2Configured() ? 'r2' : 'local'),
      filename,
      relativePath,
      folderName,
      folderGroupId: payload.folderGroupId || null,
      contentType: String(payload.contentType || 'application/octet-stream'),
      sizeBytes,
      note: payload.note ? String(payload.note).slice(0, 500) : '',
      contestId: payload.contestId || null,
      uploadedBy: String(user.userId || user.id),
      uploaderName: user.name || user.email || 'Admin',
      uploaderEmail: user.email || '',
      uploaderRole: user.roleName || user.role || 'Staff',
      uploaderRoleId: ctx.roleId || null,
      uploaderRoleType: ctx.isFullAdmin ? 'admin' : 'staff',
      createdAt: now.toISOString(),
      expiresAt,
    });

    return record;
  }

  async listUploads(user, query = {}) {
    const ctx = await this._resolveStaffContext(user);
    const settings = await settingsRepository.getPlatformSettings();
    await this._ensureFeatureEnabled(settings);

    const canViewAll = ctx.isFullAdmin || ctx.permissions.includes(PERMISSIONS.TEMP_UPLOADS_VIEW);
    const allowedViaSettings = this._isRoleAllowedBySettings(ctx, settings);

    if (!canViewAll && !allowedViaSettings) {
      throw ApiError.forbidden(
        'Access denied. Missing permission to view temporary uploads.',
        'PERMISSION_DENIED'
      );
    }

    const userId = String(user.userId || user.id);
    let items = canViewAll
      ? await tempUploadsRepository.findAll()
      : await tempUploadsRepository.findByUploader(userId);

    const nowMs = Date.now();
    const includeExpired = query.includeExpired === 'true';
    if (!includeExpired) {
      items = items.filter((item) => !item.expiresAt || new Date(item.expiresAt).getTime() > nowMs);
    }

    if (query.mine === 'true') {
      items = items.filter((item) => item.uploadedBy === userId);
    }

    if (query.search && String(query.search).trim()) {
      const q = String(query.search).trim().toLowerCase();
      items = items.filter((item) =>
        (item.filename || '').toLowerCase().includes(q) ||
        (item.folderName || '').toLowerCase().includes(q) ||
        (item.relativePath || '').toLowerCase().includes(q) ||
        (item.uploaderName || '').toLowerCase().includes(q) ||
        (item.uploaderEmail || '').toLowerCase().includes(q) ||
        (item.uploaderRole || '').toLowerCase().includes(q) ||
        (item.note || '').toLowerCase().includes(q)
      );
    }

    items.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());

    return {
      items,
      settings: {
        tempUploadEnabled: Boolean(settings.tempUploadEnabled),
        tempUploadAllowAllCreatedRoles: settings.tempUploadAllowAllCreatedRoles !== false,
        tempUploadAllowedRoleIds: Array.isArray(settings.tempUploadAllowedRoleIds)
          ? settings.tempUploadAllowedRoleIds
          : [],
        tempUploadAllowRoleDownload: Boolean(settings.tempUploadAllowRoleDownload),
        tempUploadMaxFileSizeMb: Number(settings.tempUploadMaxFileSizeMb) || 50,
        tempUploadRetentionDays: Number(settings.tempUploadRetentionDays) || 7,
      },
    };
  }

  async _getAuthorizedFile(user, fileId, action = 'download') {
    const ctx = await this._resolveStaffContext(user);
    const record = await tempUploadsRepository.findById(fileId);
    if (!record) {
      throw ApiError.notFound('Uploaded file not found.');
    }

    if (ctx.isFullAdmin) return record;

    if (action === 'delete') {
      if (!ctx.permissions.includes(PERMISSIONS.TEMP_UPLOADS_DELETE)) {
        throw ApiError.forbidden('Only Administrators or roles with delete permission can delete files.');
      }
      return record;
    }

    // Download action
    const settings = await settingsRepository.getPlatformSettings();
    const userId = String(user.userId || user.id);
    const hasExplicitDownload = ctx.permissions.includes(PERMISSIONS.TEMP_UPLOADS_DOWNLOAD);
    const canRoleDownload =
      this._isRoleAllowedBySettings(ctx, settings) &&
      (settings.tempUploadAllowRoleDownload || record.uploadedBy === userId);

    if (!hasExplicitDownload && !canRoleDownload) {
      throw ApiError.forbidden('You do not have permission to download this file.');
    }
    return record;
  }

  async getDownloadInfo(user, fileId) {
    const record = await this._getAuthorizedFile(user, fileId, 'download');
    if (record.storageMode === 'r2' && isR2Configured()) {
      const downloadUrl = await createPresignedReadUrl({
        key: record.key,
        expiresIn: 900,
        downloadFilename: record.filename,
      });
      return {
        mode: 'r2',
        downloadUrl,
        filename: record.filename,
      };
    }

    return {
      mode: 'local',
      downloadPath: `/temp-uploads/local-download/${record.id}`,
      filename: record.filename,
    };
  }

  async getLocalFileStreamInfo(user, fileId) {
    const record = await this._getAuthorizedFile(user, fileId, 'download');
    const safeId = path.basename(record.id).replace(/[^a-zA-Z0-9_-]/g, '');
    const blobPath = path.join(LOCAL_BLOB_DIR, safeId);
    if (!fs.existsSync(blobPath)) {
      throw ApiError.notFound('Stored file data not found on server.');
    }
    return { record, blobPath };
  }

  async buildFolderZip(user, folderGroupId) {
    const ctx = await this._resolveStaffContext(user);
    const files = await tempUploadsRepository.findByFolderGroupId(folderGroupId);
    if (!files || files.length === 0) {
      throw ApiError.notFound('Folder not found or empty.');
    }

    if (!ctx.isFullAdmin) {
      const settings = await settingsRepository.getPlatformSettings();
      const userId = String(user.userId || user.id);
      const hasExplicitDownload = ctx.permissions.includes(PERMISSIONS.TEMP_UPLOADS_DOWNLOAD);
      const isOwn = files.every((f) => f.uploadedBy === userId);
      const canRoleDownload =
        this._isRoleAllowedBySettings(ctx, settings) &&
        (settings.tempUploadAllowRoleDownload || isOwn);

      if (!hasExplicitDownload && !canRoleDownload) {
        throw ApiError.forbidden('You do not have permission to download this folder.');
      }
    }

    const entries = [];
    for (const file of files) {
      let buffer = null;
      if (file.storageMode === 'r2' && isR2Configured()) {
        try {
          buffer = await getObjectBufferFromR2(file.key);
        } catch (_) {}
      } else {
        const safeId = path.basename(file.id).replace(/[^a-zA-Z0-9_-]/g, '');
        const blobPath = path.join(LOCAL_BLOB_DIR, safeId);
        if (fs.existsSync(blobPath)) {
          buffer = await fs.promises.readFile(blobPath);
        }
      }
      if (buffer) {
        entries.push({
          name: file.relativePath || file.filename,
          data: buffer,
        });
      }
    }

    if (entries.length === 0) {
      throw ApiError.notFound('No readable file contents found for this folder.');
    }

    const folderLabel = sanitizeFilename(files[0].folderName || `folder-${folderGroupId.slice(0, 8)}`);
    const zipBuffer = buildZipBuffer(entries);
    return {
      filename: `${folderLabel}.zip`,
      zipBuffer,
    };
  }

  async _removeStoredObject(record) {
    if (record.storageMode === 'r2' && isR2Configured()) {
      try {
        await deleteObjectFromR2(record.key);
      } catch (_) {}
    } else {
      const safeId = path.basename(record.id).replace(/[^a-zA-Z0-9_-]/g, '');
      const blobPath = path.join(LOCAL_BLOB_DIR, safeId);
      if (fs.existsSync(blobPath)) {
        try {
          await fs.promises.unlink(blobPath);
        } catch (_) {}
      }
    }
    await tempUploadsRepository.delete(record.id);
  }

  async deleteFile(user, fileId) {
    const record = await this._getAuthorizedFile(user, fileId, 'delete');
    await this._removeStoredObject(record);

    try {
      await auditRepository.create({
        userId: user.userId || user.id || null,
        userName: user.name || user.email || 'Admin',
        action: 'TEMP_FILE_DELETED',
        resource: 'temp_uploads',
        resourceId: fileId,
        details: { filename: record.filename, uploadedBy: record.uploaderEmail || record.uploadedBy },
        createdAt: new Date().toISOString(),
      });
    } catch (_) {}

    return { deleted: true, id: fileId };
  }

  async deleteFolder(user, folderGroupId) {
    const ctx = await this._resolveStaffContext(user);
    if (!ctx.isFullAdmin && !ctx.permissions.includes(PERMISSIONS.TEMP_UPLOADS_DELETE)) {
      throw ApiError.forbidden('Only Administrators or roles with delete permission can delete folders.');
    }

    const files = await tempUploadsRepository.findByFolderGroupId(folderGroupId);
    if (!files || files.length === 0) {
      throw ApiError.notFound('Folder not found.');
    }

    for (const file of files) {
      await this._removeStoredObject(file);
    }

    try {
      await auditRepository.create({
        userId: user.userId || user.id || null,
        userName: user.name || user.email || 'Admin',
        action: 'TEMP_FOLDER_DELETED',
        resource: 'temp_uploads',
        resourceId: folderGroupId,
        details: { folderName: files[0]?.folderName, fileCount: files.length },
        createdAt: new Date().toISOString(),
      });
    } catch (_) {}

    return { deleted: true, folderGroupId, deletedCount: files.length };
  }

  async purgeExpired(user) {
    const ctx = await this._resolveStaffContext(user);
    if (!ctx.isFullAdmin && !ctx.permissions.includes(PERMISSIONS.TEMP_UPLOADS_DELETE)) {
      throw ApiError.forbidden('Only Administrators or roles with delete permission can purge files.');
    }

    const all = await tempUploadsRepository.findAll();
    const nowMs = Date.now();
    const expired = all.filter((item) => item.expiresAt && new Date(item.expiresAt).getTime() <= nowMs);
    for (const item of expired) {
      await this._removeStoredObject(item);
    }
    return { purgedCount: expired.length };
  }
}

export const tempUploadsService = new TempUploadsService();
