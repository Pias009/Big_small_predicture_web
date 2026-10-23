/**
 * Key-value storage shared by the API routes (the leading underscore keeps Vercel from serving
 * this file as a route).
 *
 * Supports MongoDB Atlas, Upstash Redis, Local file (data/store.json), and In-Memory fallback.
 */
import 'dotenv/config';
import { config as configDotenv } from 'dotenv';
configDotenv({ path: 'atlas-credentials.env' });

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { MongoClient, type Db, type Collection } from 'mongodb';

export interface KV {
  get(key: string): Promise<string | null>;
  mget(keys: string[]): Promise<(string | null)[]>;
  /** `ttl` in seconds. */
  set(key: string, value: string, ttl?: number): Promise<void>;
  setnx(key: string, value: string, ttl?: number): Promise<boolean>;
  del(key: string): Promise<void>;
  expire(key: string, ttl: number): Promise<void>;
  rpush(key: string, value: string): Promise<void>;
  lpush(key: string, value: string): Promise<void>;
  /** Keep only items start..stop (inclusive, negative counts from the end). */
  ltrim(key: string, start: number, stop: number): Promise<void>;
  lrange(key: string, start?: number, stop?: number): Promise<string[]>;
  incrby(key: string, n: number): Promise<void>;
  /** INCRBY that returns the new value. */
  incrbyGet(key: string, n: number): Promise<number>;
  getdel(key: string): Promise<string | null>;
  zadd(key: string, score: number, member: string): Promise<void>;
  zremrangebyscore(key: string, min: number, max: number): Promise<void>;
  zcard(key: string): Promise<number>;
}

export type StorageKind = 'mongodb' | 'redis' | 'file' | 'memory';

interface KVDoc {
  _id: string;
  type: 'string' | 'list' | 'zset';
  value?: any;
  entries?: Array<{ member: string; score: number }>;
  expiresAt?: Date | null;
  updatedAt?: Date;
}

// Global MongoDB singleton state
let globalMongoClient: MongoClient | null = null;
let globalMongoDb: Db | null = null;
let globalMongoCol: Collection<KVDoc> | null = null;
let mongoInitPromise: Promise<Collection<KVDoc>> | null = null;

export async function getMongoDb(): Promise<Db | null> {
  const uri = process.env.MONGODB_URI || process.env.MONGODB_URL || process.env.MONGO_URL;
  if (!uri) return null;
  if (globalMongoDb) return globalMongoDb;
  await getMongoCol(uri);
  return globalMongoDb;
}

async function getMongoCol(uri?: string, customDb?: string): Promise<Collection<KVDoc>> {
  if (globalMongoCol) return globalMongoCol;
  if (mongoInitPromise) return mongoInitPromise;

  const mongoUri = uri || process.env.MONGODB_URI || process.env.MONGODB_URL || process.env.MONGO_URL;
  if (!mongoUri) throw new Error('MONGODB_URI is not configured');

  mongoInitPromise = (async () => {
    try {
      const client = new MongoClient(mongoUri, {
        serverSelectionTimeoutMS: 8000,
        maxPoolSize: 20,
      });
      await client.connect();
      globalMongoClient = client;

      // Extract DB name from URI or fallback to big_small_app
      let dbName = customDb || 'big_small_app';
      try {
        const parsed = new URL(mongoUri.replace(/^mongodb\+srv:\/\//, 'http://'));
        const pathPart = parsed.pathname.replace(/^\//, '').split('?')[0];
        if (pathPart) dbName = pathPart;
      } catch {
        // use default
      }

      globalMongoDb = client.db(dbName);
      globalMongoCol = globalMongoDb.collection<KVDoc>('app_kv');

      // Ensure TTL index for auto-expiring keys
      globalMongoCol
        .createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0, sparse: true })
        .catch((e) => console.warn('[mongodb] index creation warning:', e.message));

      // Auto migrate local store if MongoDB app_kv collection is empty
      try {
        const count = await globalMongoCol.estimatedDocumentCount();
        if (count === 0) {
          const storeFile = path.resolve('data/store.json');
          if (existsSync(storeFile)) {
            const raw = JSON.parse(readFileSync(storeFile, 'utf8'));
            const data = raw.data || {};
            const expires = raw.expires || {};
            const now = Date.now();
            const operations: any[] = [];

            for (const [k, v] of Object.entries(data)) {
              const exp = expires[k];
              if (exp && exp <= now) continue;
              const expiresAt = exp ? new Date(exp) : null;

              if (Array.isArray(v)) {
                operations.push({
                  updateOne: {
                    filter: { _id: k },
                    update: { $set: { type: 'list', value: v, expiresAt, updatedAt: new Date() } },
                    upsert: true,
                  },
                });
              } else if (v && typeof v === 'object') {
                const entries = Object.entries(v).map(([member, score]) => ({ member, score: Number(score) }));
                operations.push({
                  updateOne: {
                    filter: { _id: k },
                    update: { $set: { type: 'zset', entries, expiresAt, updatedAt: new Date() } },
                    upsert: true,
                  },
                });
              } else {
                operations.push({
                  updateOne: {
                    filter: { _id: k },
                    update: { $set: { type: 'string', value: String(v), expiresAt, updatedAt: new Date() } },
                    upsert: true,
                  },
                });
              }
            }

            if (operations.length > 0) {
              await globalMongoCol.bulkWrite(operations);
              console.log(`[mongodb] Migrated ${operations.length} keys from local store.json to MongoDB Atlas!`);
            }
          }
        }
      } catch (migrationErr: any) {
        console.warn('[mongodb] Store migration warning:', migrationErr?.message);
      }

      console.log(`[mongodb] Connected successfully to MongoDB Atlas database "${dbName}"`);
      return globalMongoCol;
    } catch (err: any) {
      mongoInitPromise = null;
      console.error('[mongodb] Failed to connect to MongoDB Atlas:', err?.message);
      throw err;
    }
  })();

  return mongoInitPromise;
}

const slice = (l: string[], a: number, b: number) =>
  l.slice(a < 0 ? Math.max(0, l.length + a) : a, b < 0 ? l.length + b + 1 : b + 1);

const mongoKV = (uri: string, customDb?: string): KV => {
  // Trigger connection early in the background
  getMongoCol(uri, customDb).catch(() => {});

  return {
    get: async (k: string) => {
      const col = await getMongoCol(uri, customDb);
      const now = new Date();
      const doc = await col.findOne({ _id: k });
      if (!doc) return null;
      if (doc.expiresAt && doc.expiresAt <= now) {
        col.deleteOne({ _id: k }).catch(() => {});
        return null;
      }
      return typeof doc.value === 'string' ? doc.value : null;
    },

    mget: async (keys: string[]) => {
      if (!keys.length) return [];
      const col = await getMongoCol(uri, customDb);
      const now = new Date();
      const docs = await col.find({ _id: { $in: keys } }).toArray();
      const map = new Map<string, string>();
      for (const doc of docs) {
        if (doc.expiresAt && doc.expiresAt <= now) continue;
        if (typeof doc.value === 'string') {
          map.set(doc._id, doc.value);
        }
      }
      return keys.map((k) => map.get(k) ?? null);
    },

    set: async (k: string, value: string, ttl?: number) => {
      const col = await getMongoCol(uri, customDb);
      await col.updateOne(
        { _id: k },
        {
          $set: {
            type: 'string',
            value: String(value),
            expiresAt: ttl ? new Date(Date.now() + ttl * 1000) : null,
            updatedAt: new Date(),
          },
          $unset: { entries: '' },
        },
        { upsert: true }
      );
    },

    setnx: async (k: string, value: string, ttl?: number) => {
      const col = await getMongoCol(uri, customDb);
      const now = new Date();
      await col.deleteOne({ _id: k, expiresAt: { $ne: null, $lte: now } });
      const res = await col.updateOne(
        { _id: k },
        {
          $setOnInsert: {
            type: 'string',
            value: String(value),
            expiresAt: ttl ? new Date(Date.now() + ttl * 1000) : null,
            updatedAt: new Date(),
          },
        },
        { upsert: true }
      );
      return res.upsertedCount > 0;
    },

    del: async (k: string) => {
      const col = await getMongoCol(uri, customDb);
      await col.deleteOne({ _id: k });
    },

    expire: async (k: string, ttl: number) => {
      const col = await getMongoCol(uri, customDb);
      await col.updateOne(
        { _id: k },
        { $set: { expiresAt: new Date(Date.now() + ttl * 1000), updatedAt: new Date() } }
      );
    },

    rpush: async (k: string, value: string) => {
      const col = await getMongoCol(uri, customDb);
      await col.updateOne(
        { _id: k },
        {
          $set: { type: 'list', updatedAt: new Date() },
          $push: { value: String(value) } as any,
        },
        { upsert: true }
      );
    },

    lpush: async (k: string, value: string) => {
      const col = await getMongoCol(uri, customDb);
      await col.updateOne(
        { _id: k },
        {
          $set: { type: 'list', updatedAt: new Date() },
          $push: { value: { $each: [String(value)], $position: 0 } } as any,
        },
        { upsert: true }
      );
    },

    ltrim: async (k: string, start: number, stop: number) => {
      const col = await getMongoCol(uri, customDb);
      const doc = await col.findOne({ _id: k });
      if (!doc || !Array.isArray(doc.value)) return;
      const trimmed = slice(doc.value, start, stop);
      await col.updateOne({ _id: k }, { $set: { value: trimmed, updatedAt: new Date() } });
    },

    lrange: async (k: string, start = 0, stop = -1) => {
      const col = await getMongoCol(uri, customDb);
      const now = new Date();
      const doc = await col.findOne({ _id: k });
      if (!doc || !Array.isArray(doc.value)) return [];
      if (doc.expiresAt && doc.expiresAt <= now) {
        col.deleteOne({ _id: k }).catch(() => {});
        return [];
      }
      return slice(doc.value, start, stop);
    },

    incrby: async (k: string, n: number) => {
      const col = await getMongoCol(uri, customDb);
      const now = new Date();
      await col.deleteOne({ _id: k, expiresAt: { $ne: null, $lte: now } });
      await col.findOneAndUpdate(
        { _id: k },
        [
          {
            $set: {
              value: {
                $toString: {
                  $add: [
                    { $toDouble: { $ifNull: ['$value', '0'] } },
                    Math.round(n),
                  ],
                },
              },
              type: 'string',
              expiresAt: null,
              updatedAt: '$$NOW',
            },
          },
        ],
        { upsert: true }
      );
    },

    incrbyGet: async (k: string, n: number) => {
      const col = await getMongoCol(uri, customDb);
      const now = new Date();
      await col.deleteOne({ _id: k, expiresAt: { $ne: null, $lte: now } });
      const res = await col.findOneAndUpdate(
        { _id: k },
        [
          {
            $set: {
              value: {
                $toString: {
                  $add: [
                    { $toDouble: { $ifNull: ['$value', '0'] } },
                    Math.round(n),
                  ],
                },
              },
              type: 'string',
              expiresAt: null,
              updatedAt: '$$NOW',
            },
          },
        ],
        { upsert: true, returnDocument: 'after' }
      );
      return Number(res?.value || 0);
    },

    getdel: async (k: string) => {
      const col = await getMongoCol(uri, customDb);
      const doc = await col.findOneAndDelete({ _id: k });
      if (!doc) return null;
      if (doc.expiresAt && doc.expiresAt <= new Date()) return null;
      return typeof doc.value === 'string' ? doc.value : null;
    },

    zadd: async (k: string, score: number, member: string) => {
      const col = await getMongoCol(uri, customDb);
      await col.updateOne({ _id: k }, { $pull: { entries: { member } } });
      await col.updateOne(
        { _id: k },
        {
          $set: { type: 'zset', updatedAt: new Date() },
          $push: { entries: { member, score } },
        },
        { upsert: true }
      );
    },

    zremrangebyscore: async (k: string, min: number, max: number) => {
      const col = await getMongoCol(uri, customDb);
      await col.updateOne(
        { _id: k },
        {
          $pull: { entries: { score: { $gte: min, $lte: max } } },
          $set: { updatedAt: new Date() },
        }
      );
    },

    zcard: async (k: string) => {
      const col = await getMongoCol(uri, customDb);
      const doc = await col.findOne({ _id: k }, { projection: { entries: 1 } });
      return Array.isArray(doc?.entries) ? doc.entries.length : 0;
    },
  };
};

const redisKV = (url: string, token: string): KV => {
  const cmd = async (...args: (string | number)[]): Promise<any> => {
    const res = await fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify(args) });
    const body = (await res.json().catch(() => ({}))) as { result?: unknown; error?: string };
    if (!res.ok || body.error) throw new Error(body.error || `Redis HTTP ${res.status}`);
    return body.result;
  };
  return {
    get: (k) => cmd('GET', k),
    mget: async (ks) => (ks.length ? cmd('MGET', ...ks) : []),
    set: async (k, v, ttl) => void (await (ttl ? cmd('SET', k, v, 'EX', ttl) : cmd('SET', k, v))),
    setnx: async (k, v, ttl) => (await (ttl ? cmd('SET', k, v, 'NX', 'EX', ttl) : cmd('SET', k, v, 'NX'))) === 'OK',
    del: async (k) => void (await cmd('DEL', k)),
    expire: async (k, ttl) => void (await cmd('EXPIRE', k, ttl)),
    rpush: async (k, v) => void (await cmd('RPUSH', k, v)),
    lpush: async (k, v) => void (await cmd('LPUSH', k, v)),
    ltrim: async (k, a, b) => void (await cmd('LTRIM', k, a, b)),
    lrange: (k, a = 0, b = -1) => cmd('LRANGE', k, a, b),
    incrby: async (k, n) => void (await cmd('INCRBY', k, Math.round(n))),
    incrbyGet: async (k, n) => Number(await cmd('INCRBY', k, Math.round(n))),
    getdel: (k) => cmd('GETDEL', k),
    zadd: async (k, score, m) => void (await cmd('ZADD', k, score, m)),
    zremrangebyscore: async (k, min, max) => void (await cmd('ZREMRANGEBYSCORE', k, min, max)),
    zcard: async (k) => Number(await cmd('ZCARD', k)) || 0,
  };
};

type Value = string | string[] | Record<string, number>;

/** In-process store, saved to `file` after every write. Single-threaded, so each call is atomic. */
const memoryKV = (file?: string, legacyFile?: string): KV => {
  let data: Record<string, Value> = {};
  let expires: Record<string, number> = {};
  if (file) {
    try {
      const saved = JSON.parse(readFileSync(file, 'utf8'));
      data = saved.data ?? {};
      expires = saved.expires ?? {};
    } catch {
      // First run: pick up referrals saved by the older referral-only store
      try {
        if (legacyFile) data = JSON.parse(readFileSync(legacyFile, 'utf8'));
      } catch {
        /* nothing saved yet */
      }
    }
  }
  const save = () => {
    const now = Date.now();
    for (const k in expires) if (expires[k] <= now) delete data[k], delete expires[k];
    if (!file) return;
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify({ data, expires }));
  };
  const live = (k: string) => {
    if (expires[k] !== undefined && expires[k] <= Date.now()) delete data[k], delete expires[k];
    return data[k];
  };
  const str = (k: string) => {
    const v = live(k);
    return typeof v === 'string' ? v : null;
  };
  const list = (k: string) => {
    const v = live(k);
    return Array.isArray(v) ? v : [];
  };
  const zset = (k: string) => {
    const v = live(k);
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  };
  const put = (k: string, v: Value, ttl?: number) => {
    data[k] = v;
    if (ttl) expires[k] = Date.now() + ttl * 1000;
    else delete expires[k];
    save();
  };
  return {
    get: async (k) => str(k),
    mget: async (ks) => ks.map(str),
    set: async (k, v, ttl) => put(k, v, ttl),
    setnx: async (k, v, ttl) => {
      if (live(k) !== undefined) return false;
      put(k, v, ttl);
      return true;
    },
    del: async (k) => {
      delete data[k];
      delete expires[k];
      save();
    },
    expire: async (k, ttl) => {
      if (live(k) === undefined) return;
      expires[k] = Date.now() + ttl * 1000;
      save();
    },
    rpush: async (k, v) => {
      data[k] = [...list(k), v];
      save();
    },
    lpush: async (k, v) => {
      data[k] = [v, ...list(k)];
      save();
    },
    ltrim: async (k, a, b) => {
      data[k] = slice(list(k), a, b);
      save();
    },
    lrange: async (k, a = 0, b = -1) => slice(list(k), a, b),
    incrby: async (k, n) => {
      data[k] = String((Number(str(k)) || 0) + Math.round(n));
      save();
    },
    incrbyGet: async (k, n) => {
      const v = (Number(str(k)) || 0) + Math.round(n);
      data[k] = String(v);
      save();
      return v;
    },
    getdel: async (k) => {
      const v = str(k);
      delete data[k];
      delete expires[k];
      save();
      return v;
    },
    zadd: async (k, score, m) => {
      data[k] = { ...zset(k), [m]: score };
      save();
    },
    zremrangebyscore: async (k, min, max) => {
      data[k] = Object.fromEntries(Object.entries(zset(k)).filter(([, s]) => s < min || s > max));
      save();
    },
    zcard: async (k) => Object.keys(zset(k)).length,
  };
};

let store: { kv: KV; kind: StorageKind } | null = null;

export const getStore = () => {
  if (store) return store;

  const mongoUri = process.env.MONGODB_URI || process.env.MONGODB_URL || process.env.MONGO_URL;
  if (mongoUri) {
    store = { kv: mongoKV(mongoUri), kind: 'mongodb' };
    return store;
  }

  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (url && token) {
    store = { kv: redisKV(url, token), kind: 'redis' };
    return store;
  }

  // Vercel's filesystem is read-only and per-instance: without Redis/MongoDB nothing survives
  if (process.env.VERCEL) {
    store = { kv: memoryKV(), kind: 'memory' };
  } else {
    store = { kv: memoryKV(path.resolve('data/store.json'), path.resolve('data/referrals.json')), kind: 'file' };
  }

  return store;
};

/**
 * True when the request carries the ADMIN_KEY. Without one configured, only the local Node server
 * lets admin calls through; a deployed site refuses them, since they move real money.
 */
export const isAdmin = (key: string | null | undefined) => (process.env.ADMIN_KEY ? key === process.env.ADMIN_KEY : !process.env.VERCEL);
export const adminProtected = () => !!process.env.ADMIN_KEY;
export const ADMIN_KEY_MISSING = 'Set an ADMIN_KEY environment variable in Vercel and redeploy to use the admin panel.';
/** Error for a refused admin call. */
export const adminDenied = () => (!process.env.ADMIN_KEY && process.env.VERCEL ? ADMIN_KEY_MISSING : 'Admin key required');

/** Who is calling, for the activity log: IP, country (on Vercel) and a short device summary. */
export interface ClientMeta {
  ip: string;
  country: string;
  device: string;
}

export const deviceOf = (ua: string) => {
  const os = /Android/i.test(ua) ? 'Android' : /iPhone|iPad|iPod/i.test(ua) ? 'iOS' : /Windows/i.test(ua) ? 'Windows' : /Mac OS/i.test(ua) ? 'macOS' : /Linux/i.test(ua) ? 'Linux' : 'Other';
  const browser = /EdgA?\//i.test(ua) ? 'Edge' : /OPR\//i.test(ua) ? 'Opera' : /SamsungBrowser/i.test(ua) ? 'Samsung' : /Chrome\//i.test(ua) ? 'Chrome' : /Firefox\//i.test(ua) ? 'Firefox' : /Safari\//i.test(ua) ? 'Safari' : 'Browser';
  return `${browser} · ${os}`;
};

export const metaFrom = (get: (name: string) => string | null | undefined, fallbackIp = ''): ClientMeta => ({
  ip: (get('x-forwarded-for') || '').split(',')[0].trim() || get('x-real-ip') || fallbackIp || 'unknown',
  country: get('x-vercel-ip-country') || '',
  device: deviceOf(get('user-agent') || ''),
});

/** What's wrong with storage, in words an admin can act on; null when it's shared and durable. */
export const storageProblem = (): string | null => {
  // Without it the draw falls back to a secret in the source code, so results could be worked out in advance
  if (process.env.VERCEL && !process.env.DRAW_SECRET) {
    return 'DRAW_SECRET is not set, so anyone with the code could work out results in advance. Add a long random DRAW_SECRET in Vercel (set it once, never change it) and redeploy.';
  }
  const currentStore = getStore();
  if (currentStore.kind === 'mongodb') return null;
  if (currentStore.kind === 'redis') return null;
  if (currentStore.kind === 'file') return null;
  if (process.env.REDIS_URL || process.env.KV_URL) {
    return 'Found REDIS_URL but no REST credentials. Connect Upstash Redis (it adds KV_REST_API_URL and KV_REST_API_TOKEN) or set MONGODB_URI and redeploy.';
  }
  return 'No persistent cloud database connected, so players on different devices are not shared. Connect MongoDB Atlas (MONGODB_URI) and redeploy.';
};
