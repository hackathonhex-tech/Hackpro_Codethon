import { BaseRepository } from '../../utils/baseRepository.js';

class UserRepository extends BaseRepository {
  constructor() {
    super('users', null, [
      { keys: { email: 1 } },
      { keys: { rollNumber: 1 } },
      { keys: { role: 1 } },
    ]);
  }

  async findByEmail(email) {
    if (!email) return null;
    const cleanEmail = String(email).trim().toLowerCase();
    const direct = await this.findOne({ email: cleanEmail });
    if (direct) return direct;
    const escaped = cleanEmail.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return this.findOne({ email: { $regex: `^${escaped}$`, $options: 'i' } });
  }

  async findByIdentifier(identifier) {
    if (!identifier) return null;
    const raw = String(identifier).trim();
    const lower = raw.toLowerCase();
    const upper = raw.toUpperCase();

    // 1. Fast indexed lookups first (O(1) in MongoDB instead of full collection scan)
    let user = await this.findOne({ email: lower });
    if (user) return user;

    user = await this.findOne({ rollNumber: upper });
    if (user) return user;

    user = await this.findById(raw);
    if (user) return user;

    // Fallback case-insensitive match on email/rollNumber
    const escaped = lower.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    user = await this.findOne({ email: { $regex: `^${escaped}$`, $options: 'i' } });
    if (user) return user;

    user = await this.findOne({ rollNumber: { $regex: `^${escaped}$`, $options: 'i' } });
    if (user) return user;

    // 2. Rebrand / Domain alias matches (e.g. admin <-> admin@hackpro.dev)
    const localPart = lower.includes('@') ? lower.split('@')[0] : lower;
    const escapedLocal = localPart.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

    if (localPart === 'superadmin' || localPart === 'super_admin' || lower === 'superadmin') {
      user =
        (await this.findOne({ role: 'super_admin' })) ||
        (await this.findOne({ email: { $regex: 'superadmin', $options: 'i' } }));
      if (user) return user;
    }

    if (localPart === 'admin' || lower === 'admin') {
      user =
        (await this.findOne({ role: 'admin' })) ||
        (await this.findOne({ email: { $regex: 'admin@', $options: 'i' } }));
      if (user) return user;
    }

    user = await this.findOne({ email: { $regex: `^${escapedLocal}@`, $options: 'i' } });
    if (user) return user;

    return null;
  }
}

export const userRepository = new UserRepository();
