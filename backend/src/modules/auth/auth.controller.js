import { authService } from './auth.service.js';
import { getCookieOptions } from '../../utils/jwt.js';
import { successResponse } from '../../utils/response.js';
import { participantRepository } from '../participants/participants.repository.js';
import { userRepository } from '../users/users.repository.js';
import { saveProfilePhoto } from '../media/media.routes.js';
import { deleteObjectFromR2 } from '../../utils/r2Storage.js';
import { ApiError } from '../../utils/ApiError.js';

export class AuthController {
  async login(req, res) {
    const { identifier, password, batchCode } = req.body;
    const result = await authService.login(identifier, password, batchCode);

    res.cookie('access_token', result.accessToken, getCookieOptions(false));
    res.cookie('refresh_token', result.refreshToken, getCookieOptions(true));

    return successResponse(res, {
      user: result.user,
      accessToken: result.accessToken,
      refreshToken: result.refreshToken,
      redirectPath: result.redirectPath,
      targetPortal: result.targetPortal,
    });
  }

  async refresh(req, res) {
    const refreshToken = req.cookies?.refresh_token || req.body?.refreshToken;
    const result = await authService.refreshToken(refreshToken);

    res.cookie('access_token', result.accessToken, getCookieOptions(false));
    res.cookie('refresh_token', result.refreshToken, getCookieOptions(true));

    return successResponse(res, {
      user: result.user,
      accessToken: result.accessToken,
      refreshToken: result.refreshToken,
      redirectPath: result.redirectPath,
      targetPortal: result.targetPortal,
    });
  }

  async logout(req, res) {
    const refreshToken = req.cookies?.refresh_token || req.body?.refreshToken;
    await authService.logout(refreshToken, req.user?.userId);

    res.clearCookie('access_token', { path: '/' });
    res.clearCookie('refresh_token', { path: '/' });

    return successResponse(res, { message: 'Logged out successfully' });
  }

  async getMe(req, res) {
    let user = { ...req.user };
    try {
      if (req.user?.userId || req.user?.email) {
        const dbUser =
          (req.user?.userId ? await userRepository.findById(req.user.userId) : null) ||
          (req.user?.email ? await userRepository.findByEmail(req.user.email) : null);
        if (dbUser) {
          user.profilePhotoUrl = dbUser.profilePhotoUrl || null;
          user.avatarChoice = dbUser.avatarChoice || (dbUser.profilePhotoUrl ? 'photo' : 'male');
        }
        const participant =
          (await participantRepository.findById(req.user?.userId)) ||
          (await participantRepository.findByEmail(req.user?.email));
        if (participant) {
          user = {
            ...user,
            department: participant.department || 'Computer Science & Engineering',
            yearOrSemester: participant.yearOrSemester || '3rd Year / Semester 6',
            teamId: participant.teamId,
            rollNumber: participant.rollNumber || user.rollNumber,
            profilePhotoUrl: user.profilePhotoUrl || participant.profilePhotoUrl || null,
          };
        }
      }
    } catch (e) {}
    return successResponse(res, { user });
  }

  async updateProfilePhoto(req, res) {
    const userId = req.user?.userId;
    if (!userId) {
      throw ApiError.unauthorized('Authentication required');
    }
    const dbUser =
      (await userRepository.findById(userId)) ||
      (req.user?.email ? await userRepository.findByEmail(req.user.email) : null);
    if (!dbUser) {
      throw ApiError.notFound('User account not found');
    }

    const saved = await saveProfilePhoto({
      dataUrl: req.body?.dataUrl,
      userId: dbUser.id,
    });

    if (dbUser.profilePhotoR2Key && dbUser.profilePhotoR2Key !== saved.r2Key) {
      await deleteObjectFromR2(dbUser.profilePhotoR2Key).catch(() => {});
    }

    await userRepository.update(dbUser.id, {
      profilePhotoUrl: saved.url,
      profilePhotoR2Key: saved.r2Key || null,
      avatarChoice: 'photo',
    });

    try {
      const participant =
        (await participantRepository.findById(dbUser.id)) ||
        (dbUser.email ? await participantRepository.findByEmail(dbUser.email) : null);
      if (participant) {
        await participantRepository.update(participant.id, {
          profilePhotoUrl: saved.url,
        });
      }
    } catch (_) {}

    return successResponse(res, {
      profilePhotoUrl: saved.url,
      avatarChoice: 'photo',
    });
  }

  async updateAvatarPreference(req, res) {
    const userId = req.user?.userId;
    if (!userId) {
      throw ApiError.unauthorized('Authentication required');
    }
    const choice = String(req.body?.avatarChoice || '').trim().toLowerCase();
    if (!['male', 'female', 'photo'].includes(choice)) {
      throw ApiError.badRequest('Invalid avatar preference. Choose male, female, or photo.');
    }
    const dbUser =
      (await userRepository.findById(userId)) ||
      (req.user?.email ? await userRepository.findByEmail(req.user.email) : null);
    if (!dbUser) {
      throw ApiError.notFound('User account not found');
    }
    await userRepository.update(dbUser.id, { avatarChoice: choice });
    return successResponse(res, { avatarChoice: choice });
  }

  async forgotPassword(req, res) {
    const { email } = req.body;
    const result = await authService.forgotPassword(email);
    return successResponse(res, result);
  }

  async resetPassword(req, res) {
    const { token, newPassword } = req.body;
    const result = await authService.resetPassword(token, newPassword);
    return successResponse(res, result);
  }
}

export const authController = new AuthController();
