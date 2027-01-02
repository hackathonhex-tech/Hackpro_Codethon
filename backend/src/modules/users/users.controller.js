import { usersService } from './users.service.js';
import { successResponse } from '../../utils/response.js';
import { getPagination } from '../../utils/pagination.js';

export class UsersController {
  async getAll(req, res) {
    const isSuperAdmin = Boolean(req.user?.isSuperAdmin || req.user?.role === 'super_admin');
    const { page, limit, skip } = getPagination({ limit: 1000, ...req.query });
    const all = await usersService.getAllUsers({
      role: req.query.role,
      search: req.query.search,
      companyId: isSuperAdmin ? req.query.companyId : req.user?.companyId,
      isSuperAdmin,
      userCompanyId: req.user?.companyId || null,
      includeStudents: req.query.includeStudents === 'true',
    });
    const items = all.slice(skip, skip + limit);
    return res.status(200).json({
      success: true,
      data: items,
      pagination: {
        page,
        limit,
        total: all.length,
        totalPages: Math.ceil(all.length / limit) || 1,
      },
    });
  }

  async getById(req, res) {
    const user = await usersService.getUserById(req.params.id);
    return successResponse(res, user);
  }

  async create(req, res) {
    const isSuperAdmin = Boolean(req.user?.isSuperAdmin || req.user?.role === 'super_admin');
    const payload = { ...req.body };
    if (!isSuperAdmin && req.user?.companyId) {
      payload.companyId = req.user.companyId;
      payload.companyName = req.user.companyName || null;
    }
    const user = await usersService.createUser(payload);
    return successResponse(res, user, 201);
  }

  async update(req, res) {
    const user = await usersService.updateUser(req.params.id, req.body);
    return successResponse(res, user);
  }

  async delete(req, res) {
    await usersService.deleteUser(req.params.id);
    return successResponse(res, { message: 'User deleted successfully' });
  }
}

export const usersController = new UsersController();
