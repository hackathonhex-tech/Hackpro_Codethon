import { BaseRepository } from '../../utils/baseRepository.js';

export const SETTINGS_DOC_ID = 'platform_settings';

export const DEFAULT_SITE_SETTINGS = {
  tempUploadEnabled: false,
  tempUploadAllowAllCreatedRoles: true,
  tempUploadAllowedRoleIds: [],
  tempUploadAllowRoleDownload: false,
  tempUploadMaxFileSizeMb: 50,
  tempUploadRetentionDays: 7,
};

class SettingsRepository extends BaseRepository {
  constructor() {
    super('site_settings');
  }

  async getPlatformSettings() {
    const existing = await this.findById(SETTINGS_DOC_ID);
    if (!existing) {
      return {
        id: SETTINGS_DOC_ID,
        ...DEFAULT_SITE_SETTINGS,
        updatedAt: null,
        updatedBy: null,
      };
    }
    return {
      ...DEFAULT_SITE_SETTINGS,
      ...existing,
      tempUploadAllowedRoleIds: Array.isArray(existing.tempUploadAllowedRoleIds)
        ? existing.tempUploadAllowedRoleIds
        : [],
      id: SETTINGS_DOC_ID,
    };
  }

  async savePlatformSettings(updates, updatedBy = null) {
    const current = await this.getPlatformSettings();
    const merged = {
      ...current,
      ...updates,
      id: SETTINGS_DOC_ID,
      updatedAt: new Date().toISOString(),
      updatedBy,
    };
    const existing = await this.findById(SETTINGS_DOC_ID);
    if (!existing) {
      return this.create(merged);
    }
    return this.update(SETTINGS_DOC_ID, merged);
  }
}

export const settingsRepository = new SettingsRepository();
