import { settingsService } from './settings.service.js';
import { successResponse } from '../../utils/response.js';

export class SettingsController {
  async getPublic(req, res) {
    const data = await settingsService.getPublicSettings();
    return successResponse(res, data);
  }

  async getAdmin(req, res) {
    const data = await settingsService.getAdminSettings();
    return successResponse(res, data);
  }

  async updateAdmin(req, res) {
    const data = await settingsService.updateAdminSettings(req.user, req.body || {});
    return successResponse(res, data);
  }
}

export const settingsController = new SettingsController();
