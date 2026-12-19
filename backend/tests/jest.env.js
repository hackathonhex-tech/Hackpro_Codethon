import fs from 'fs';
import path from 'path';

// Ensure completely deterministic, isolated test environment variables before any module imports env.js
process.env.NODE_ENV = 'test';
process.env.MONGO_URI = 'mongodb://127.0.0.1:27017/hackpro_test_noop';
process.env.REDIS_URL = 'redis://127.0.0.1:6379';
process.env.JWT_ACCESS_SECRET = 'test_jwt_access_secret_32_characters_ok';
process.env.JWT_REFRESH_SECRET = 'test_jwt_refresh_secret_32_characters_ok';
process.env.SUPER_ADMIN_EMAIL = 'superadmin@hackpro.dev';
process.env.SUPER_ADMIN_PASSWORD = 'SuperAdminTest@2026!';
process.env.ADMIN_EMAIL = 'admin@hackpro.dev';
process.env.ADMIN_PASSWORD = 'AdminTest@2026!';
process.env.DEFAULT_STUDENT_PASSWORD = 'StudentTest@2026!';
process.env.R2_ACCOUNT_ID = '';
process.env.R2_ENDPOINT = '';
process.env.R2_ACCESS_KEY_ID = '';
process.env.R2_SECRET_ACCESS_KEY = '';
process.env.CORS_ORIGINS = 'http://localhost:3000,http://localhost:3001';
process.env.GLOBAL_RATE_LIMIT_MAX = '10000';
process.env.AUTH_RATE_LIMIT_MAX = '1000';

// Clear any leftover local data directory before starting a Jest worker
const dataDir = path.resolve(process.cwd(), 'data');
try {
  if (fs.existsSync(dataDir)) {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
} catch {}
