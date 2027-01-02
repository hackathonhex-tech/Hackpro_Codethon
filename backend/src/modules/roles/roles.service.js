import { roleRepository } from './roles.repository.js';
import { companyRepository } from '../companies/companies.repository.js';
import { ApiError } from '../../utils/ApiError.js';
import { MODULE_PERMISSIONS, ALL_PERMISSIONS } from '@codeathon/shared';

export class RolesService {
  async getAllRoles(options = {}) {
    let roles = await roleRepository.find({});
    const filterCompanyId = options.companyId;
    if (options.isSuperAdmin) {
      if (filterCompanyId === 'global') {
        roles = roles.filter((r) => !r.companyId);
      } else if (filterCompanyId) {
        roles = roles.filter((r) => String(r.companyId || '') === String(filterCompanyId));
      }
    } else if (options.userCompanyId) {
      roles = roles.filter((r) => String(r.companyId || '') === String(options.userCompanyId));
    }
    return roles;
  }

  async getRoleById(id) {
    const role = await roleRepository.findById(id);
    if (!role) throw ApiError.notFound('Role not found');
    return role;
  }

  async createRole(data, actor = null) {
    const isSuper = actor?.isSuperAdmin || actor?.role === 'super_admin';
    const companyId = isSuper ? (data.companyId || null) : (actor?.companyId || data.companyId || null);
    let companyName = data.companyName || null;
    if (companyId && !companyName) {
      const comp = await companyRepository.findById(companyId);
      if (!comp) throw ApiError.badRequest('Selected company was not found');
      companyName = comp.name;
    }

    const allRoles = await roleRepository.find({});
    const nameLower = String(data.name || '').trim().toLowerCase();
    const existing = allRoles.find(
      (r) =>
        String(r.name || '').trim().toLowerCase() === nameLower &&
        String(r.companyId || '') === String(companyId || '')
    );
    if (existing) {
      throw ApiError.conflict(
        companyName
          ? `A role named "${data.name}" already exists in ${companyName}`
          : 'A role with this name already exists'
      );
    }

    return roleRepository.create({
      ...data,
      name: String(data.name || '').trim(),
      companyId: companyId || null,
      companyName: companyId ? companyName : null,
      isSystem: false,
    });
  }

  async updateRole(id, updates) {
    const role = await roleRepository.findById(id);
    if (!role) throw ApiError.notFound('Role not found');
    if (role.isSystem && updates.name && updates.name !== role.name) {
      throw ApiError.badRequest('Cannot rename a protected system role');
    }

    return roleRepository.update(id, updates);
  }

  async deleteRole(id) {
    const role = await roleRepository.findById(id);
    if (!role) throw ApiError.notFound('Role not found');
    if (role.isSystem) {
      throw ApiError.badRequest('System roles cannot be deleted');
    }
    return roleRepository.delete(id);
  }

  getPermissionMatrix() {
    return {
      modules: MODULE_PERMISSIONS,
      allKeys: ALL_PERMISSIONS,
    };
  }
}

export const rolesService = new RolesService();
