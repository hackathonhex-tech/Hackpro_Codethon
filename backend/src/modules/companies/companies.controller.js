import { companiesService } from './companies.service.js';
import { successResponse } from '../../utils/response.js';
import { ApiError } from '../../utils/ApiError.js';
import { SYSTEM_ROLES } from '@codeathon/shared';

function assertSuperAdmin(user) {
  const isSuper = user?.isSuperAdmin || user?.role === SYSTEM_ROLES.SUPER_ADMIN;
  if (!isSuper) {
    throw ApiError.forbidden('Only Super Admin can manage companies.');
  }
}

export class CompaniesController {
  async getAll(req, res) {
    const companies = await companiesService.getAllCompanies(req.user);
    return successResponse(res, companies);
  }

  async getById(req, res) {
    const company = await companiesService.getCompanyById(req.params.id);
    return successResponse(res, company);
  }

  async create(req, res) {
    assertSuperAdmin(req.user);
    const company = await companiesService.createCompany(req.body);
    return successResponse(res, company, 201);
  }

  async update(req, res) {
    assertSuperAdmin(req.user);
    const company = await companiesService.updateCompany(req.params.id, req.body);
    return successResponse(res, company);
  }

  async delete(req, res) {
    assertSuperAdmin(req.user);
    await companiesService.deleteCompany(req.params.id);
    return successResponse(res, { message: 'Company deleted successfully' });
  }
}

export const companiesController = new CompaniesController();
