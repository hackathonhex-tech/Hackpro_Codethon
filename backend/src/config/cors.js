import cors from 'cors';
import { env } from './env.js';

export const corsOptions = {
  origin: (origin, callback) => {
    // Allow requests with no origin (like mobile apps, curl, postman)
    if (!origin) return callback(null, true);

    const allowed = new Set(
      env.CORS_ORIGINS.split(',')
        .map((o) => o.trim().replace(/\/+$/, ''))
        .filter(Boolean)
    );
    if (env.STUDENT_PORTAL_URL) allowed.add(env.STUDENT_PORTAL_URL.trim().replace(/\/+$/, ''));
    if (env.ADMIN_PORTAL_URL) allowed.add(env.ADMIN_PORTAL_URL.trim().replace(/\/+$/, ''));

    const normalizedOrigin = String(origin).trim().replace(/\/+$/, '');
    if (allowed.has(normalizedOrigin) || allowed.has('*')) {
      return callback(null, true);
    }

    // Strict hostname check for official hackpro.in subdomains only (prevents hackpro.in.evil.com)
    try {
      const parsed = new URL(normalizedOrigin);
      const host = parsed.hostname.toLowerCase();
      if (parsed.protocol === 'https:' && (host === 'hackpro.in' || host.endsWith('.hackpro.in'))) {
        return callback(null, true);
      }
      // Allow localhost with any port in non-production
      if (
        env.NODE_ENV !== 'production' &&
        (host === 'localhost' || host === '127.0.0.1') &&
        (parsed.protocol === 'http:' || parsed.protocol === 'https:')
      ) {
        return callback(null, true);
      }
      // Support explicit wildcard entries in CORS_ORIGINS (e.g. https://*.vercel.app) safely by exact suffix match
      for (const entry of allowed) {
        if (entry.startsWith('https://*.')) {
          const suffix = entry.slice('https://*'.length).toLowerCase();
          if (parsed.protocol === 'https:' && host.endsWith(suffix) && host.length > suffix.length) {
            return callback(null, true);
          }
        }
      }
    } catch {
      return callback(null, false);
    }

    // Return false instead of throwing so Express does not return a 500 error for disallowed origins
    return callback(null, false);
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: [
    'Content-Type',
    'Authorization',
    'X-Requested-With',
    'X-Request-Id',
    'X-Exam-Session-Id',
    'X-SafeExamBrowser-ConfigKeyHash',
    'X-SafeExamBrowser-RequestHash',
    'X-SafeExamBrowser-PageUrl',
    'X-Question-Id',
    'X-Viva-Transcript',
  ],
  exposedHeaders: ['X-HACKPRO-SEB-ConfigKey'],
};

export const corsMiddleware = cors(corsOptions);
