import { v4 as uuidv4 } from 'uuid';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import mongoose from 'mongoose';
import { logger } from './logger.js';
import { getRedis, getRedisStatus } from '../config/redis.js';

// Global registry of all instantiated repositories to sync when MongoDB connects
const repositoryRegistry = new Set();

function isMongoReady() {
  return Boolean(mongoose.connection && mongoose.connection.readyState === 1);
}

function stableStringify(obj) {
  if (obj === null || typeof obj !== 'object') return JSON.stringify(obj);
  if (Array.isArray(obj)) return `[${obj.map(stableStringify).join(',')}]`;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(',')}}`;
}

function buildIdFilter(val) {
  const strId = String(val);
  const orList = [{ id: strId }, { _id: strId }];
  if (mongoose.Types.ObjectId.isValid(strId)) {
    orList.push({ _id: new mongoose.Types.ObjectId(strId) });
  }
  return { $or: orList };
}

function toMongoFilter(query = {}) {
  const filter = {};
  const andConditions = [];

  for (const [key, val] of Object.entries(query || {})) {
    if (val === undefined) continue;

    if (key === 'id' || key === '_id') {
      if (val !== null && typeof val === 'object' && !Array.isArray(val)) {
        filter[key] = val;
      } else if (Array.isArray(val)) {
        filter.id = { $in: val.map(String) };
      } else if (val !== null) {
        andConditions.push(buildIdFilter(val));
      }
      continue;
    }

    if (Array.isArray(val)) {
      filter[key] = { $in: val };
    } else if (val !== null && typeof val === 'object') {
      filter[key] = val;
    } else {
      filter[key] = val;
    }
  }

  if (andConditions.length === 1 && Object.keys(filter).length === 0) {
    return andConditions[0];
  }
  if (andConditions.length > 0) {
    return { $and: [filter, ...andConditions] };
  }
  return filter;
}

function normalizeMongoDoc(doc) {
  if (!doc) return null;
  const id = String(doc.id || doc._id);
  const copy = { ...doc, id, _id: id };
  return copy;
}

mongoose.connection.on('connected', async () => {
  for (const repo of repositoryRegistry) {
    try {
      await repo.syncWithMongo();
    } catch (e) {
      logger.warn(`Failed to sync ${repo.name} with MongoDB: ${e.message}`);
    }
  }
});

export class BaseRepository {
  constructor(name, mongooseModel = null, indexes = [], options = {}) {
    this.name = name;
    this.mongooseModel = mongooseModel;
    this.indexes = Array.isArray(indexes) ? indexes : [];
    this.enableRedisCache = Boolean(options?.enableRedisCache);
    this.cacheTtlSeconds = Number(options?.cacheTtlSeconds) || 60;
    this.items = new Map(); // Only used in offline/test fallback when MongoDB is not connected
    this.dataDir = path.resolve(process.cwd(), 'data');
    this.filePath = path.join(this.dataDir, `${this.name}.json`);
    this._saveTimer = null;

    repositoryRegistry.add(this);

    // In offline/test fallback mode load local persisted file data;
    // when MongoDB is connected, reads always go directly to MongoDB (stateless API)
    if (!isMongoReady()) {
      this.loadFromFile();
    } else {
      this.ensureIndexes().catch(() => {});
    }
  }

  loadFromFile() {
    try {
      if (!fs.existsSync(this.dataDir)) {
        fs.mkdirSync(this.dataDir, { recursive: true });
      }
      if (fs.existsSync(this.filePath)) {
        const raw = fs.readFileSync(this.filePath, 'utf-8');
        if (raw && raw.trim().length > 0) {
          const list = JSON.parse(raw);
          if (Array.isArray(list)) {
            for (const item of list) {
              const id = String(item.id || item._id);
              if (id) {
                this.items.set(id, { ...item, id, _id: id });
              }
            }
          }
        }
      }
    } catch (err) {
      logger.warn(`Could not load local data for ${this.name}: ${err.message}`);
    }
  }

  saveToFile() {
    // Never maintain local JSON snapshots when MongoDB is actively connected
    if (isMongoReady()) {
      return;
    }
    if (process.env.NODE_ENV === 'test') {
      this._writeFileSyncNow();
      return;
    }
    if (this._saveTimer) return;
    this._saveTimer = setTimeout(async () => {
      this._saveTimer = null;
      try {
        if (!fs.existsSync(this.dataDir)) {
          await fs.promises.mkdir(this.dataDir, { recursive: true });
        }
        const list = Array.from(this.items.values());
        await fs.promises.writeFile(this.filePath, JSON.stringify(list, null, 2), 'utf-8');
      } catch (err) {
        logger.warn(`Could not save local data for ${this.name}: ${err.message}`);
      }
    }, 200);
  }

  _writeFileSyncNow() {
    try {
      if (!fs.existsSync(this.dataDir)) {
        fs.mkdirSync(this.dataDir, { recursive: true });
      }
      const list = Array.from(this.items.values());
      fs.writeFileSync(this.filePath, JSON.stringify(list, null, 2), 'utf-8');
    } catch (err) {
      logger.warn(`Could not save local data for ${this.name}: ${err.message}`);
    }
  }

  async syncWithMongo() {
    if (!isMongoReady()) return;
    try {
      const col = mongoose.connection.collection(this.name);

      // Push any startup bootstrap items (e.g. default system roles created pre-connect) if missing in Mongo
      if (this.items.size > 0) {
        for (const [id, item] of this.items.entries()) {
          await col.updateOne({ id: String(id) }, { $setOnInsert: item }, { upsert: true });
        }
        // Release per-process full-collection memory cache (stateless API)
        this.items.clear();
      }

      await this.ensureIndexes();
    } catch (err) {
      logger.warn(`Error during MongoDB init for ${this.name}: ${err.message}`);
    }
  }

  async ensureIndexes() {
    if (!isMongoReady()) return;
    const col = mongoose.connection.collection(this.name);

    try {
      await col.createIndex({ id: 1 }, { unique: true, sparse: true });
    } catch (err) {
      logger.warn(`Index {id:1} setup note for ${this.name}: ${err.message}`);
    }

    for (const idx of this.indexes) {
      try {
        await col.createIndex(idx.keys, idx.options || {});
      } catch (err) {
        logger.warn(`Index ${JSON.stringify(idx.keys)} setup note for ${this.name}: ${err.message}`);
      }
    }
  }

  async _getCacheVersion() {
    try {
      const client = getRedis();
      const ver = await client.get(`cache_ver:${this.name}`);
      return ver || '1';
    } catch {
      return '1';
    }
  }

  async _invalidateRedisCache() {
    if (!this.enableRedisCache) return;
    try {
      const status = getRedisStatus();
      if (!status.isConnected && process.env.NODE_ENV !== 'test') return;
      const client = getRedis();
      if (typeof client.incr === 'function') {
        await client.incr(`cache_ver:${this.name}`);
        if (typeof client.expire === 'function') {
          await client.expire(`cache_ver:${this.name}`, 86400);
        }
      }
    } catch (_) {}
  }

  async _readRedisCache(op, payload) {
    if (!this.enableRedisCache) return null;
    try {
      const status = getRedisStatus();
      if (!status.isConnected && process.env.NODE_ENV !== 'test') return null;
      const client = getRedis();
      const ver = await this._getCacheVersion();
      const hash = crypto
        .createHash('sha1')
        .update(stableStringify(payload))
        .digest('hex')
        .slice(0, 20);
      const key = `cache:${this.name}:v${ver}:${op}:${hash}`;
      const raw = await client.get(key);
      if (!raw) return { key, hit: false };
      const parsed = JSON.parse(raw);
      return { key, hit: true, value: parsed.data };
    } catch {
      return null;
    }
  }

  async _writeRedisCache(key, value) {
    if (!this.enableRedisCache || !key) return;
    try {
      const client = getRedis();
      await client.set(key, JSON.stringify({ data: value }), 'EX', this.cacheTtlSeconds);
    } catch (_) {}
  }

  async find(query = {}) {
    const cacheAttempt = await this._readRedisCache('find', query);
    if (cacheAttempt?.hit) {
      return Array.isArray(cacheAttempt.value) ? cacheAttempt.value.map((d) => ({ ...d })) : [];
    }

    let results;
    if (isMongoReady()) {
      const col = mongoose.connection.collection(this.name);
      const filter = toMongoFilter(query);
      const docs = await col.find(filter).toArray();
      results = docs.map(normalizeMongoDoc);
    } else {
      const list = Array.from(this.items.values());
      results = list.filter((item) => {
        for (const [key, val] of Object.entries(query || {})) {
          if (val === undefined) continue;
          if (Array.isArray(val)) {
            if (!val.includes(item[key])) return false;
          } else if (typeof val === 'object' && val !== null) {
            if (val.$in && !val.$in.includes(item[key])) return false;
            if (val.$ne && item[key] === val.$ne) return false;
            if (val.$regex && !new RegExp(val.$regex, val.$options || 'i').test(item[key])) return false;
          } else if (Array.isArray(item[key])) {
            if (!item[key].includes(val) && !item[key].map(String).includes(String(val))) return false;
          } else if (item[key] !== val && String(item[key]) !== String(val)) {
            return false;
          }
        }
        return true;
      });
    }

    if (cacheAttempt && !cacheAttempt.hit) {
      await this._writeRedisCache(cacheAttempt.key, results);
    }
    return results;
  }

  async findOne(query = {}) {
    const cacheAttempt = await this._readRedisCache('findOne', query);
    if (cacheAttempt?.hit) {
      return cacheAttempt.value ? { ...cacheAttempt.value } : null;
    }

    let doc = null;
    if (isMongoReady()) {
      const col = mongoose.connection.collection(this.name);
      const filter = toMongoFilter(query);
      const found = await col.findOne(filter);
      doc = normalizeMongoDoc(found);
    } else {
      const matches = await this.find(query);
      doc = matches.length > 0 ? { ...matches[0] } : null;
    }

    if (cacheAttempt && !cacheAttempt.hit) {
      await this._writeRedisCache(cacheAttempt.key, doc);
    }
    return doc;
  }

  async findById(id) {
    if (!id) return null;
    const strId = String(id);
    const cacheAttempt = await this._readRedisCache('findById', { id: strId });
    if (cacheAttempt?.hit) {
      return cacheAttempt.value ? { ...cacheAttempt.value } : null;
    }

    let doc = null;
    if (isMongoReady()) {
      const col = mongoose.connection.collection(this.name);
      const found = await col.findOne(buildIdFilter(strId));
      doc = normalizeMongoDoc(found);
    } else {
      let item = this.items.get(strId);
      if (!item) {
        for (const val of this.items.values()) {
          if (String(val.id) === strId || String(val._id) === strId) {
            item = val;
            break;
          }
        }
      }
      doc = item ? { ...item } : null;
    }

    if (cacheAttempt && !cacheAttempt.hit) {
      await this._writeRedisCache(cacheAttempt.key, doc);
    }
    return doc;
  }

  async create(data) {
    const id = String(data.id || data._id || uuidv4());
    const now = new Date().toISOString();
    const item = {
      ...data,
      id,
      _id: id,
      createdAt: data.createdAt || now,
      updatedAt: now,
    };

    if (isMongoReady()) {
      try {
        const col = mongoose.connection.collection(this.name);
        await col.updateOne(buildIdFilter(id), { $set: item }, { upsert: true });
      } catch (err) {
        logger.error(`Failed to persist created ${this.name} to MongoDB: ${err.message}`);
        throw new Error(`Database write failed (${this.name}): ${err.message}`);
      }
    } else {
      this.items.set(id, item);
      this.saveToFile();
    }

    await this._invalidateRedisCache();
    return { ...item };
  }

  async update(id, updates) {
    const existing = await this.findById(id);
    if (!existing) return null;

    const strId = String(id);
    const updated = {
      ...existing,
      ...updates,
      id: strId,
      _id: strId,
      updatedAt: new Date().toISOString(),
    };

    if (isMongoReady()) {
      try {
        const col = mongoose.connection.collection(this.name);
        await col.updateOne(buildIdFilter(strId), { $set: updated }, { upsert: true });
      } catch (err) {
        logger.error(`Failed to persist updated ${this.name} to MongoDB: ${err.message}`);
        throw new Error(`Database update failed (${this.name}): ${err.message}`);
      }
    } else {
      this.items.set(strId, updated);
      this.saveToFile();
    }

    await this._invalidateRedisCache();
    return { ...updated };
  }

  async createMany(records = []) {
    if (!Array.isArray(records) || records.length === 0) return [];
    const now = new Date().toISOString();
    const items = records.map((data) => {
      const id = String(data.id || data._id || uuidv4());
      return {
        ...data,
        id,
        _id: id,
        createdAt: data.createdAt || now,
        updatedAt: now,
      };
    });

    if (isMongoReady()) {
      try {
        const col = mongoose.connection.collection(this.name);
        const CHUNK_SIZE = 500;
        for (let i = 0; i < items.length; i += CHUNK_SIZE) {
          const ops = items.slice(i, i + CHUNK_SIZE).map((item) => ({
            updateOne: {
              filter: buildIdFilter(item.id),
              update: { $set: item },
              upsert: true,
            },
          }));
          await col.bulkWrite(ops, { ordered: false });
        }
        await this._invalidateRedisCache();
        return items.map((item) => ({ ...item }));
      } catch (err) {
        logger.error(`Failed to bulk persist created ${this.name} to MongoDB: ${err.message}`);
        throw new Error(`Database bulk write failed (${this.name}): ${err.message}`);
      }
    }

    for (const item of items) {
      this.items.set(item.id, item);
    }
    this.saveToFile();

    return items.map((item) => ({ ...item }));
  }

  async bulkUpdate(updatesList = []) {
    if (!Array.isArray(updatesList) || updatesList.length === 0) return [];
    const now = new Date().toISOString();
    const validEntries = updatesList.filter((entry) => entry?.id && entry?.updates);
    if (validEntries.length === 0) return [];

    if (isMongoReady()) {
      try {
        const col = mongoose.connection.collection(this.name);
        const CHUNK_SIZE = 500;
        for (let i = 0; i < validEntries.length; i += CHUNK_SIZE) {
          const ops = validEntries.slice(i, i + CHUNK_SIZE).map((entry) => ({
            updateOne: {
              filter: buildIdFilter(String(entry.id)),
              update: { $set: { ...entry.updates, updatedAt: now } },
              upsert: false,
            },
          }));
          await col.bulkWrite(ops, { ordered: false });
        }
        await this._invalidateRedisCache();
        return validEntries.map((entry) => ({
          id: String(entry.id),
          ...entry.updates,
          updatedAt: now,
        }));
      } catch (err) {
        logger.error(`Failed to bulk update ${this.name} in MongoDB: ${err.message}`);
        throw new Error(`Database bulk update failed (${this.name}): ${err.message}`);
      }
    }

    const updatedItems = [];
    for (const entry of validEntries) {
      const existing = await this.findById(entry.id);
      if (!existing) continue;
      const strId = String(existing.id || entry.id);
      const updated = {
        ...existing,
        ...entry.updates,
        id: strId,
        _id: strId,
        updatedAt: now,
      };
      this.items.set(updated.id, updated);
      updatedItems.push(updated);
    }

    if (updatedItems.length === 0) return [];
    this.saveToFile();

    return updatedItems.map((item) => ({ ...item }));
  }

  async delete(id) {
    if (!id) return false;
    const strId = String(id);

    if (isMongoReady()) {
      try {
        const col = mongoose.connection.collection(this.name);
        const res = await col.deleteOne(buildIdFilter(strId));
        await this._invalidateRedisCache();
        return (res?.deletedCount || 0) > 0;
      } catch (err) {
        logger.error(`Failed to delete ${this.name} from MongoDB: ${err.message}`);
        throw new Error(`Database delete failed (${this.name}): ${err.message}`);
      }
    }

    let deleted = this.items.delete(strId);
    for (const [k, v] of this.items.entries()) {
      if (String(v.id) === strId || String(v._id) === strId) {
        this.items.delete(k);
        deleted = true;
      }
    }
    this.saveToFile();
    await this._invalidateRedisCache();

    return deleted;
  }

  async deleteMany(query = {}) {
    if (isMongoReady()) {
      try {
        const col = mongoose.connection.collection(this.name);
        const filter = toMongoFilter(query);
        const res = await col.deleteMany(filter);
        await this._invalidateRedisCache();
        return res?.deletedCount || 0;
      } catch (err) {
        logger.error(`Failed to deleteMany ${this.name} from MongoDB: ${err.message}`);
        throw new Error(`Database deleteMany failed (${this.name}): ${err.message}`);
      }
    }

    const matches = await this.find(query);
    let count = 0;
    for (const item of matches) {
      const id = item.id || item._id;
      if (id) {
        await this.delete(id);
        count++;
      }
    }
    return count;
  }

  async count(query = {}) {
    if (isMongoReady()) {
      const col = mongoose.connection.collection(this.name);
      const filter = toMongoFilter(query);
      return col.countDocuments(filter);
    }
    const matches = await this.find(query);
    return matches.length;
  }

  async clear() {
    this.items.clear();
    this.saveToFile();
    if (isMongoReady()) {
      try {
        const col = mongoose.connection.collection(this.name);
        await col.deleteMany({});
      } catch (err) {
        logger.warn(`Failed to clear ${this.name} in MongoDB: ${err.message}`);
      }
    }
    await this._invalidateRedisCache();
  }
}
