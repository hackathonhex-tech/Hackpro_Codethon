import { companyRepository } from './companies.repository.js';
import { ApiError } from '../../utils/ApiError.js';

function slugify(name) {
  return String(name || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

export class CompaniesService {
  async getAllCompanies(user = null) {
    const all = await companyRepository.find({});
    if (user && !user.isSuperAdmin && user.role !== 'super_admin' && user.companyId) {
      return all.filter((c) => String(c.id || c._id) === String(user.companyId));
    }
    return all.sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
  }

  async getCompanyById(id) {
    const company = await companyRepository.findById(id);
    if (!company) throw ApiError.notFound('Company not found');
    return company;
  }

  async createCompany(data) {
    const name = String(data?.name || '').trim();
    if (!name) {
      throw ApiError.badRequest('Company name is required');
    }
    const slug = slugify(data?.slug || name);
    if (!slug) {
      throw ApiError.badRequest('Company name must contain letters or numbers');
    }
    const existing = await companyRepository.findBySlug(slug);
    if (existing) {
      throw ApiError.conflict(`A company named "${existing.name}" already exists`);
    }

    return companyRepository.create({
      name,
      slug,
      description: String(data?.description || '').trim(),
      isActive: data?.isActive !== undefined ? Boolean(data.isActive) : true,
    });
  }

  async updateCompany(id, updates) {
    const company = await companyRepository.findById(id);
    if (!company) throw ApiError.notFound('Company not found');

    const patch = {};
    if (updates?.name !== undefined) {
      const name = String(updates.name).trim();
      if (!name) throw ApiError.badRequest('Company name cannot be empty');
      const slug = slugify(updates.slug || name);
      const existing = await companyRepository.findBySlug(slug);
      if (existing && String(existing.id || existing._id) !== String(id)) {
        throw ApiError.conflict(`A company named "${existing.name}" already exists`);
      }
      patch.name = name;
      patch.slug = slug;
    }
    if (updates?.description !== undefined) {
      patch.description = String(updates.description).trim();
    }
    if (updates?.isActive !== undefined) {
      patch.isActive = Boolean(updates.isActive);
    }

    return companyRepository.update(id, patch);
  }

  async deleteCompany(id) {
    const company = await companyRepository.findById(id);
    if (!company) throw ApiError.notFound('Company not found');
    return companyRepository.delete(id);
  }
}

export const companiesService = new CompaniesService();
