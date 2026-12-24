import Redis from 'ioredis';
import { env } from './env.js';
import { logger } from '../utils/logger.js';

class InMemoryRedisMock {
  constructor() {
    this.store = new Map();
    this.sortedSets = new Map();
  }

  async get(key) {
    return this.store.get(key) || null;
  }

  async set(key, value, ...args) {
    let ttl = null;
    let onlyIfAbsent = false;
    for (let i = 0; i < args.length; i++) {
      const arg = String(args[i] || '').toUpperCase();
      if (arg === 'EX' && args[i + 1] !== undefined) {
        ttl = Number(args[i + 1]);
        i++;
      } else if (arg === 'NX') {
        onlyIfAbsent = true;
      }
    }
    if (onlyIfAbsent && this.store.has(key)) {
      return null;
    }
    this.store.set(key, value);
    if (ttl && ttl > 0) {
      setTimeout(() => this.store.delete(key), ttl * 1000);
    }
    return 'OK';
  }

  async del(key) {
    return this.store.delete(key) ? 1 : 0;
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

export const connectRedis = () => {
  if (redisClient) return redisClient;

  if (env.NODE_ENV === 'test') {
    redisClient = new InMemoryRedisMock();
    return redisClient;
  }

  try {
    const client = new Redis(env.REDIS_URL, {
      maxRetriesPerRequest: 1,
      connectTimeout: 2000,
      retryStrategy: () => null, // don't retry infinitely on dev if offline
    });

    client.on('connect', () => {
      isConnected = true;
      logger.info('Redis Connected successfully');
    });

    client.on('close', () => {
      isConnected = false;
    });

    client.on('error', () => {
      if (!isConnected) {
        logger.warn(`Redis not reachable at ${env.REDIS_URL}. Using in-memory Redis mock.`);
        redisClient = new InMemoryRedisMock();
      }
    });

    redisClient = client;
    return redisClient;
  } catch (err) {
    logger.warn('Redis connection initialization failed. Using in-memory Redis mock.');
    redisClient = new InMemoryRedisMock();
    return redisClient;
  }
};

export const getRedisStatus = () => ({
  isConnected,
  mode: isConnected ? 'redis' : 'in-memory-mock',
});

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
 * Acquire a short-lived distributed lock via Redis SET NX EX (falls back safely to InMemoryRedisMock).
 */
export const acquireRedisLock = async (key, ttlSeconds = 15, ownerToken = `${process.pid}-${Date.now()}`) => {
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
