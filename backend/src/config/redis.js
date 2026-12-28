import Redis from 'ioredis';
import { env } from './env.js';
import { logger } from '../utils/logger.js';

class InMemoryRedisMock {
  constructor() {
    this.store = new Map();
    this.expiries = new Map();
    this.sortedSets = new Map();
  }

  _purgeIfExpired(key) {
    const exp = this.expiries.get(key);
    if (exp !== undefined && Date.now() > exp) {
      this.store.delete(key);
      this.expiries.delete(key);
      return true;
    }
    return false;
  }

  async get(key) {
    this._purgeIfExpired(key);
    return this.store.has(key) ? this.store.get(key) : null;
  }

  async set(key, value, ...args) {
    this._purgeIfExpired(key);
    let ttlMs = null;
    let onlyIfAbsent = false;
    for (let i = 0; i < args.length; i++) {
      const arg = String(args[i] || '').toUpperCase();
      if (arg === 'EX' && args[i + 1] !== undefined) {
        ttlMs = Number(args[i + 1]) * 1000;
        i++;
      } else if (arg === 'PX' && args[i + 1] !== undefined) {
        ttlMs = Number(args[i + 1]);
        i++;
      } else if (arg === 'NX') {
        onlyIfAbsent = true;
      }
    }
    if (onlyIfAbsent && this.store.has(key)) {
      return null;
    }
    this.store.set(key, String(value));
    if (ttlMs && ttlMs > 0) {
      this.expiries.set(key, Date.now() + ttlMs);
    } else {
      this.expiries.delete(key);
    }
    return 'OK';
  }

  async incr(key) {
    this._purgeIfExpired(key);
    const cur = Number(this.store.get(key) || 0);
    const next = cur + 1;
    this.store.set(key, String(next));
    return next;
  }

  async decr(key) {
    this._purgeIfExpired(key);
    const cur = Number(this.store.get(key) || 0);
    const next = cur - 1;
    this.store.set(key, String(next));
    return next;
  }

  async expire(key, seconds) {
    if (!this.store.has(key)) return 0;
    this.expiries.set(key, Date.now() + Number(seconds) * 1000);
    return 1;
  }

  async pexpire(key, ms) {
    if (!this.store.has(key)) return 0;
    this.expiries.set(key, Date.now() + Number(ms));
    return 1;
  }

  async pttl(key) {
    this._purgeIfExpired(key);
    if (!this.store.has(key)) return -2;
    const exp = this.expiries.get(key);
    if (exp === undefined) return -1;
    return Math.max(0, exp - Date.now());
  }

  async del(key) {
    this.expiries.delete(key);
    return this.store.delete(key) ? 1 : 0;
  }

  async ping() {
    return 'PONG';
  }

  async zadd(key, score, member) {
    if (!this.sortedSets.has(key)) {
      this.sortedSets.set(key, new Map());
    }
    const set = this.sortedSets.get(key);
    set.set(member, Number(score));
    return 1;
  }

  async zrevrange(key, start, stop, withScores) {
    if (!this.sortedSets.has(key)) return [];
    const set = this.sortedSets.get(key);
    const sorted = Array.from(set.entries()).sort((a, b) => b[1] - a[1]);
    const sliced = sorted.slice(start, stop === -1 ? undefined : stop + 1);
    if (withScores === 'WITHSCORES') {
      const result = [];
      sliced.forEach(([member, score]) => {
        result.push(member, String(score));
      });
      return result;
    }
    return sliced.map(([member]) => member);
  }

  async zrevrank(key, member) {
    if (!this.sortedSets.has(key)) return null;
    const set = this.sortedSets.get(key);
    const sorted = Array.from(set.entries()).sort((a, b) => b[1] - a[1]);
    const index = sorted.findIndex(([m]) => m === member);
    return index >= 0 ? index : null;
  }

  async zscore(key, member) {
    if (!this.sortedSets.has(key)) return null;
    const score = this.sortedSets.get(key).get(member);
    return score !== undefined ? String(score) : null;
  }
}

let redisClient = null;
let isConnected = false;

export const createRedisConnection = (extraOptions = {}) => {
  const isStrictProd =
    env.NODE_ENV === 'production' && process.env.ALLOW_IN_MEMORY_REDIS !== 'true';
  return new Redis(env.REDIS_URL, {
    maxRetriesPerRequest: extraOptions.maxRetriesPerRequest ?? 1,
    connectTimeout: 3000,
    enableReadyCheck: true,
    retryStrategy: isStrictProd
      ? (times) => Math.min(times * 250, 3000)
      : () => null,
    ...extraOptions,
  });
};

export const connectRedis = () => {
  if (redisClient) return redisClient;

  if (env.NODE_ENV === 'test') {
    redisClient = new InMemoryRedisMock();
    return redisClient;
  }

  const isStrictProd =
    env.NODE_ENV === 'production' && process.env.ALLOW_IN_MEMORY_REDIS !== 'true';

  try {
    const client = createRedisConnection();

    client.on('ready', () => {
      isConnected = true;
      logger.info('Redis Connected successfully');
    });

    client.on('connect', () => {
      if (client.status === 'ready') isConnected = true;
    });

    client.on('close', () => {
      isConnected = false;
    });

    client.on('end', () => {
      isConnected = false;
    });

    client.on('error', (err) => {
      isConnected = false;
      if (isStrictProd) {
        logger.error(`Redis connection error in production: ${err?.message || 'unreachable'}`);
      } else if (!(redisClient instanceof InMemoryRedisMock)) {
        logger.warn(`Redis not reachable at ${env.REDIS_URL}. Using in-memory Redis mock for dev.`);
        redisClient = new InMemoryRedisMock();
      }
    });

    redisClient = client;
    return redisClient;
  } catch (err) {
    if (isStrictProd) {
      logger.error('FATAL: Redis connection initialization failed in production.', {
        error: err.message,
      });
      throw err;
    }
    logger.warn('Redis connection initialization failed. Using in-memory Redis mock.');
    redisClient = new InMemoryRedisMock();
    return redisClient;
  }
};

export const getRedisStatus = () => {
  const ready =
    Boolean(redisClient) &&
    !(redisClient instanceof InMemoryRedisMock) &&
    (isConnected || redisClient.status === 'ready');
  return {
    isConnected: ready,
    mode:
      redisClient instanceof InMemoryRedisMock
        ? 'in-memory-mock'
        : ready
          ? 'redis'
          : 'disconnected',
  };
};

export const disconnectRedis = async () => {
  if (!redisClient) return;
  try {
    if (typeof redisClient.quit === 'function') {
      await redisClient.quit().catch(() => redisClient.disconnect?.());
    }
  } catch (_) {}
  isConnected = false;
  redisClient = null;
};

export const getRedis = () => {
  if (!redisClient) {
    return connectRedis();
  }
  return redisClient;
};

/**
 * Acquire a short-lived distributed lock via Redis SET NX EX.
 */
export const acquireRedisLock = async (
  key,
  ttlSeconds = 15,
  ownerToken = `${process.pid}-${Date.now()}`
) => {
  try {
    const client = getRedis();
    const res = await client.set(key, ownerToken, 'EX', ttlSeconds, 'NX');
    return res === 'OK' ? ownerToken : null;
  } catch {
    return null;
  }
};

export const releaseRedisLock = async (key, ownerToken = null) => {
  try {
    const client = getRedis();
    if (!ownerToken) {
      await client.del(key);
      return;
    }
    const current = await client.get(key);
    if (current === ownerToken) {
      await client.del(key);
    }
  } catch (_) {}
};
