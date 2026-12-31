import crypto from 'crypto';
import rateLimit from 'express-rate-limit';
import { env } from '../config/env.js';
import { getRedis } from '../config/redis.js';

/**
 * Redis-backed express-rate-limit v7 Store (falls back gracefully to InMemoryRedisMock in tests/dev).
 */
export class RedisRateLimitStore {
  constructor(prefix, windowMs) {
    this.prefix = prefix;
    this.windowMs = windowMs;
  }

  init(options) {
    if (options?.windowMs) {
      this.windowMs = options.windowMs;
    }
  }

  async increment(key) {
    const fullKey = `${this.prefix}${key}`;
    const client = getRedis();

    try {
      const totalHits = Number(await client.incr(fullKey));
      if (totalHits === 1 && typeof client.pexpire === 'function') {
        await client.pexpire(fullKey, this.windowMs);
      }

      let remainingMs = this.windowMs;
      if (typeof client.pttl === 'function') {
        const ttl = Number(await client.pttl(fullKey));
        if (ttl > 0) {
          remainingMs = ttl;
        } else if (typeof client.pexpire === 'function') {
          await client.pexpire(fullKey, this.windowMs);
        }
      }

      return {
        totalHits,
        resetTime: new Date(Date.now() + remainingMs),
      };
    } catch {
      // Fail-open if rate-limit store transient glitch occurs
      return {
        totalHits: 1,
        resetTime: new Date(Date.now() + this.windowMs),
      };
    }
  }

  async decrement(key) {
    const fullKey = `${this.prefix}${key}`;
    const client = getRedis();
    try {
      if (typeof client.decr === 'function') {
        await client.decr(fullKey);
      }
    } catch (_) {}
  }

  async resetKey(key) {
    const fullKey = `${this.prefix}${key}`;
    const client = getRedis();
    try {
      await client.del(fullKey);
    } catch (_) {}
  }
}

const extractGlobalKey = (req) => {
  const authHeader = req.headers?.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) {
      return 'tok:' + crypto.createHash('sha256').update(token).digest('hex').slice(0, 16);
    }
  }
  const cookieToken = req.cookies?.access_token;
  if (cookieToken) {
    return 'tok:' + crypto.createHash('sha256').update(String(cookieToken)).digest('hex').slice(0, 16);
  }
  return 'ip:' + (req.ip || 'unknown');
};

export const globalRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: env.GLOBAL_RATE_LIMIT_MAX, // 300 req/min per authenticated session or unauthenticated IP (NAT-safe)
  keyGenerator: extractGlobalKey,
  store: new RedisRateLimitStore('rl:global:', 60 * 1000),
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: {
      code: 'TOO_MANY_REQUESTS',
      message: 'Too many requests, please slow down.',
    },
  },
});

export const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 mins
  max: env.AUTH_RATE_LIMIT_MAX, // 30 attempts per 15 mins per IP+identifier (campus NAT-safe)
  keyGenerator: (req) => {
    const identifier = String(req.body?.identifier || req.body?.email || '').trim().toLowerCase();
    return `${req.ip || 'unknown'}:${identifier}`;
  },
  store: new RedisRateLimitStore('rl:auth:', 15 * 60 * 1000),
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: {
      code: 'AUTH_RATE_LIMIT',
      message: 'Too many authentication attempts, please try again later.',
    },
  },
});

// Light anti-double-click guard only — the actual per-contest cooldown (including 0 = OFF)
// is enforced dynamically by attemptsService.runCode() using contest.codeRunCooldownSeconds.
export const codeRunRateLimiter = rateLimit({
  windowMs: 2 * 1000, // 2 seconds anti-double-click window
  max: 1,
  keyGenerator: (req) => req.user?.userId || req.ip || 'unknown',
  store: new RedisRateLimitStore('rl:coderun:', 2 * 1000),
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: {
      code: 'EXECUTION_RATE_LIMIT',
      message: 'Please wait a moment before running code again.',
    },
  },
});

// Separate limiter for Submit Code so candidates can submit immediately after clicking Run
export const codeSubmitRateLimiter = rateLimit({
  windowMs: 3 * 1000, // 3 seconds anti-double-click window
  max: 1,
  keyGenerator: (req) => req.user?.userId || req.ip || 'unknown',
  store: new RedisRateLimitStore('rl:codesubmit:', 3 * 1000),
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: {
      code: 'SUBMISSION_RATE_LIMIT',
      message: 'Submission is already being processed. Please wait a moment and try again.',
    },
  },
});
