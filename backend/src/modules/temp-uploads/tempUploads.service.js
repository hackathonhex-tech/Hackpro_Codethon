import fs from 'fs';
import path from 'path';
import { v4 as uuidv4 } from 'uuid';
import { tempUploadsRepository } from './tempUploads.repository.js';
import { settingsRepository } from '../settings/settings.repository.js';
import { userRepository } from '../users/users.repository.js';
import { roleRepository } from '../roles/roles.repository.js';
import { auditRepository } from '../audit/audit.repository.js';
import { ApiError } from '../../utils/ApiError.js';
import { PERMISSIONS } from '@codeathon/shared';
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

  async _hasStaffPermission(user, permissionKey) {
    if (!user) return false;
    const roleStr = String(user.role || '').toLowerCase();
    const roleNameStr = String(user.roleName || '').toLowerCase();

    if (
      roleStr === 'super_admin' ||
      roleStr === 'superadmin' ||
      user.isSuperAdmin === true ||
      roleNameStr.includes('super')
    ) {
      return true;
    }

    if (roleStr === 'admin' || roleNameStr === 'admin' || roleNameStr === 'administrator') {
      return true;
    }

    if (roleStr === 'student') {
      return false;
    }

    let permissions = Array.isArray(user.permissions) ? user.permissions : [];
    const freshUser = await userRepository.findById(user.userId || user.id);
    if (freshUser) {
      if (!freshUser.isActive) return false;
      const freshRoleStr = String(freshUser.role || '').toLowerCase();
      if (freshRoleStr === 'super_admin' || freshRoleStr === 'superadmin' || freshUser.isSuperAdmin) {
        return true;
      }
      if (freshRoleStr === 'admin') return true;
      const freshRole = await roleRepository.findById(freshUser.roleId || freshUser.role);
      if (freshRole && Array.isArray(freshRole.permissions)) {
        permissions = freshRole.permissions;
      }
    }

    return permissions.includes(permissionKey);
  }

  async _assertStaffPermission(user, permissionKey) {
    const allowed = await this._hasStaffPermission(user, permissionKey);
    if (!allowed) {
      throw ApiError.forbidden(
        `Access denied. Missing required permission (${permissionKey}).`,
        'PERMISSION_DENIED',
        { requiredPermission: permissionKey }
      );
    }
  }

  _isStudent(user) {
    return String(user?.role || '').toLowerCase() === 'student';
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
    const settings = await settingsRepository.getPlatformSettings();
    await this._ensureFeatureEnabled(settings);

    const isStudent = this._isStudent(user);
    if (isStudent) {
      if (!settings.tempUploadAllowStudentUploads) {
        throw ApiError.forbidden('Student file uploads are currently disabled by administrator.');
      }
    } else {
      await this._assertStaffPermission(user, PERMISSIONS.TEMP_UPLOADS_UPLOAD);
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
      const safeRole = isStudent ? 'student' : 'staff';
      const safeUser = userId.replace(/[^a-zA-Z0-9_-]/g, '');
      const key = `temp-uploads/${safeRole}/${safeUser}/${Date.now()}-${uploadId.slice(0, 8)}-${filename}`;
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
    const settings = await settingsRepository.getPlatformSettings();
    await this._ensureFeatureEnabled(settings);

    const isStudent = this._isStudent(user);
    if (isStudent) {
      if (!settings.tempUploadAllowStudentUploads) {
        throw ApiError.forbidden('Student file uploads are currently disabled by administrator.');
      }
    } else {
      await this._assertStaffPermission(user, PERMISSIONS.TEMP_UPLOADS_UPLOAD);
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
      uploaderName: user.name || user.email || 'User',
      uploaderEmail: user.email || '',
      uploaderRole: isStudent ? 'student' : (user.roleName || user.role || 'staff'),
      uploaderRoleType: isStudent ? 'student' : 'admin',
      createdAt: now.toISOString(),
      expiresAt,
    });

    return record;
  }

  async listUploads(user, query = {}) {
    const settings = await settingsRepository.getPlatformSettings();
    await this._ensureFeatureEnabled(settings);

    const isStudent = this._isStudent(user);
    if (!isStudent) {
      await this._assertStaffPermission(user, PERMISSIONS.TEMP_UPLOADS_VIEW);
    }

    const userId = String(user.userId || user.id);
    let items = isStudent
      ? await tempUploadsRepository.findByUploader(userId)
      : await tempUploadsRepository.findAll();

    // Filter out expired records in default view unless requested
    const nowMs = Date.now();
    const includeExpired = query.includeExpired === 'true';
    if (!includeExpired) {
      items = items.filter((item) => !item.expiresAt || new Date(item.expiresAt).getTime() > nowMs);
    }

    if (!isStudent && query.roleType && ['student', 'admin'].includes(query.roleType)) {
      items = items.filter((item) => item.uploaderRoleType === query.roleType);
    }

    if (query.search && String(query.search).trim()) {
      const q = String(query.search).trim().toLowerCase();
      items = items.filter((item) =>
        (item.filename || '').toLowerCase().includes(q) ||
        (item.folderName || '').toLowerCase().includes(q) ||
        (item.relativePath || '').toLowerCase().includes(q) ||
        (item.uploaderName || '').toLowerCase().includes(q) ||
        (item.uploaderEmail || '').toLowerCase().includes(q) ||
        (item.note || '').toLowerCase().includes(q)
      );
    }

    items.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());

    return {
      items,
      settings: {
        tempUploadEnabled: Boolean(settings.tempUploadEnabled),
        tempUploadAllowStudentUploads: Boolean(settings.tempUploadAllowStudentUploads),
        tempUploadAllowStudentDelete: Boolean(settings.tempUploadAllowStudentDelete),
        tempUploadMaxFileSizeMb: Number(settings.tempUploadMaxFileSizeMb) || 50,
        tempUploadRetentionDays: Number(settings.tempUploadRetentionDays) || 7,
      },
    };
  }

  async _getAuthorizedFile(user, fileId, action = 'download') {
    const record = await tempUploadsRepository.findById(fileId);
    if (!record) {
      throw ApiError.notFound('Uploaded file not found.');
    }

    const userId = String(user.userId || user.id);
    const isStudent = this._isStudent(user);

    if (isStudent) {
      const settings = await settingsRepository.getPlatformSettings();
      await this._ensureFeatureEnabled(settings);
      if (record.uploadedBy !== userId) {
        throw ApiError.forbidden('You can only access your own uploaded files.');
      }
      if (action === 'delete' && !settings.tempUploadAllowStudentDelete) {
        throw ApiError.forbidden('Only administrators have permission to delete uploaded files.');
      }
      return record;
    }

    const permNeeded = action === 'delete'
      ? PERMISSIONS.TEMP_UPLOADS_DELETE
      : PERMISSIONS.TEMP_UPLOADS_DOWNLOAD;
    await this._assertStaffPermission(user, permNeeded);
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
    const files = await tempUploadsRepository.findByFolderGroupId(folderGroupId);
    if (!files || files.length === 0) {
      throw ApiError.notFound('Folder not found or empty.');
    }

    const userId = String(user.userId || user.id);
    const isStudent = this._isStudent(user);
    if (isStudent) {
      const settings = await settingsRepository.getPlatformSettings();
      await this._ensureFeatureEnabled(settings);
      if (files.some((f) => f.uploadedBy !== userId)) {
        throw ApiError.forbidden('You can only download folders you uploaded.');
      }
    } else {
      await this._assertStaffPermission(user, PERMISSIONS.TEMP_UPLOADS_DOWNLOAD);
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

    if (!this._isStudent(user)) {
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
    }

    return { deleted: true, id: fileId };
  }

  async deleteFolder(user, folderGroupId) {
    const files = await tempUploadsRepository.findByFolderGroupId(folderGroupId);
    if (!files || files.length === 0) {
      throw ApiError.notFound('Folder not found.');
    }

    const userId = String(user.userId || user.id);
    const isStudent = this._isStudent(user);
    if (isStudent) {
      const settings = await settingsRepository.getPlatformSettings();
      await this._ensureFeatureEnabled(settings);
      if (!settings.tempUploadAllowStudentDelete) {
        throw ApiError.forbidden('Only administrators have permission to delete uploaded folders.');
      }
      if (files.some((f) => f.uploadedBy !== userId)) {
        throw ApiError.forbidden('You can only delete folders you uploaded.');
      }
    } else {
      await this._assertStaffPermission(user, PERMISSIONS.TEMP_UPLOADS_DELETE);
    }

    for (const file of files) {
      await this._removeStoredObject(file);
    }

    if (!isStudent) {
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
    }

    return { deleted: true, folderGroupId, deletedCount: files.length };
  }

  async purgeExpired(user) {
    await this._assertStaffPermission(user, PERMISSIONS.TEMP_UPLOADS_DELETE);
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
