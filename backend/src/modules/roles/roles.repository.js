import { BaseRepository } from '../../utils/baseRepository.js';
import { PREDEFINED_SUB_ROLES, ALL_PERMISSIONS, SYSTEM_ROLES } from '@codeathon/shared';

class RoleRepository extends BaseRepository {
  constructor() {
    super('roles');
    this.seedDefaultRoles();
  }

  getDefaultRoleSeeds() {
    const seeds = [
      {
        id: SYSTEM_ROLES.SUPER_ADMIN,
        name: 'Super Admin',
        description: 'System owner with full unconstrained access',
        permissions: ALL_PERMISSIONS,
        isSystem: true,
      },
      {
        id: SYSTEM_ROLES.ADMIN,
        name: 'Admin',
        description: 'Standard administrator with full operational privileges',
        permissions: ALL_PERMISSIONS.filter((p) => !p.endsWith('.revoke') && !p.startsWith('users_roles.')),
        isSystem: true,
      },
      {
        id: SYSTEM_ROLES.STUDENT,
        name: 'Student',
        description: 'Participant account for contests',
        permissions: [],
        isSystem: true,
      },
    ];

    PREDEFINED_SUB_ROLES.forEach((subRole) => {
      seeds.push({
        id: subRole.name.toLowerCase().replace(/\s+/g, '_'),
        name: subRole.name,
        description: subRole.description,
        permissions: subRole.permissions,
        isSystem: false,
      });
    });

    return seeds;
  }

  seedDefaultRoles() {
    const now = new Date().toISOString();
    for (const role of this.getDefaultRoleSeeds()) {
      const id = String(role.id);
      if (!this.items.has(id)) {
        this.items.set(id, {
          ...role,
          id,
          _id: id,
          createdAt: now,
          updatedAt: now,
        });
      }
    }
  }

  async syncWithMongo() {
    this.seedDefaultRoles();
    await super.syncWithMongo();
  }
}

export const roleRepository = new RoleRepository();
