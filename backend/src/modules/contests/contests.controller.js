import { contestsService } from './contests.service.js';
import { successResponse } from '../../utils/response.js';
import { getPagination } from '../../utils/pagination.js';

export class ContestsController {
  async getAll(req, res) {
    const isSuperAdmin = Boolean(req.user?.isSuperAdmin || req.user?.role === 'super_admin');
    const { page, limit, skip } = getPagination(req.query);
    const all = await contestsService.getAllContests({
      status: req.query.status,
      search: req.query.search,
      mode: req.query.mode,
      companyId: isSuperAdmin ? req.query.companyId : req.user?.companyId,
      isSuperAdmin,
      userCompanyId: req.user?.companyId || null,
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
    const contest = await contestsService.getContestById(req.params.id);
    const isSuperAdmin = Boolean(req.user?.isSuperAdmin || req.user?.role === 'super_admin');
    if (
      !isSuperAdmin &&
      req.user?.companyId &&
      contest.companyId &&
      String(contest.companyId) !== String(req.user.companyId)
    ) {
      return res.status(403).json({
        success: false,
        error: { code: 'FORBIDDEN_COMPANY', message: 'You do not have access to another company’s assessment.' },
      });
    }
    return successResponse(res, contest);
  }

  async create(req, res) {
    const isSuperAdmin = Boolean(req.user?.isSuperAdmin || req.user?.role === 'super_admin');
    const payload = { ...req.body };
    if (!isSuperAdmin && req.user?.companyId) {
      payload.companyId = req.user.companyId;
      payload.companyName = req.user.companyName || null;
    }
    const contest = await contestsService.createContest(payload);
    return successResponse(res, contest, 201);
  }

  async update(req, res) {
    const existing = await contestsService.getContestById(req.params.id);
    const isSuperAdmin = Boolean(req.user?.isSuperAdmin || req.user?.role === 'super_admin');
    if (
      !isSuperAdmin &&
      req.user?.companyId &&
      existing.companyId &&
      String(existing.companyId) !== String(req.user.companyId)
    ) {
      return res.status(403).json({
        success: false,
        error: { code: 'FORBIDDEN_COMPANY', message: 'You cannot edit another company’s assessment.' },
      });
    }
    const contest = await contestsService.updateContest(req.params.id, req.body);
    return successResponse(res, contest);
  }

  async toggleStatus(req, res) {
    const { isTurnedOff } = req.body;
    const result = await contestsService.toggleContestStatus(req.params.id, isTurnedOff);
    return successResponse(res, result);
  }

  async adjustTiming(req, res) {
    const { extensionMinutes, reason } = req.body;
    const result = await contestsService.adjustTiming(req.params.id, extensionMinutes, reason);
    return successResponse(res, result);
  }

  async duplicate(req, res) {
    const duplicated = await contestsService.duplicateContest(req.params.id);
    return successResponse(res, duplicated, 201);
  }

  async delete(req, res) {
    await contestsService.deleteContest(req.params.id);
    return successResponse(res, { message: 'Contest deleted successfully' });
  }
}

export const contestsController = new ContestsController();
