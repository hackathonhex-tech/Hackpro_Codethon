import { settingsRepository } from './settings.repository.js';
import { auditRepository } from '../audit/audit.repository.js';

export class SettingsService {
  async getPublicSettings() {
    const settings = await settingsRepository.getPlatformSettings();
    return {
      tempUploadEnabled: Boolean(settings.tempUploadEnabled),
      tempUploadAllowAllCreatedRoles: settings.tempUploadAllowAllCreatedRoles !== false,
      tempUploadAllowedRoleIds: Array.isArray(settings.tempUploadAllowedRoleIds)
        ? settings.tempUploadAllowedRoleIds
        : [],
      tempUploadAllowRoleDownload: Boolean(settings.tempUploadAllowRoleDownload),
      tempUploadMaxFileSizeMb: Number(settings.tempUploadMaxFileSizeMb) || 50,
      tempUploadRetentionDays: Number(settings.tempUploadRetentionDays) || 7,
      updatedAt: settings.updatedAt || null,
    };
  }

  async getAdminSettings() {
    return settingsRepository.getPlatformSettings();
  }

  async updateAdminSettings(user, payload) {
    const updated = await settingsRepository.savePlatformSettings(payload, user.userId || user.id || null);
    try {
      await auditRepository.create({
        userId: user.userId || user.id || null,
        userName: user.name || user.email || 'Admin',
        action: 'SETTINGS_UPDATED',
        resource: 'site_settings',
        resourceId: updated.id,
        details: payload,
        createdAt: new Date().toISOString(),
      });
    } catch (_) {}
    return updated;
  }
}

export const settingsService = new SettingsService();
