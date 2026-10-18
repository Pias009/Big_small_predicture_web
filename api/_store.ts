/**
 * Key-value storage shared by the API routes (the leading underscore keeps Vercel from serving
 * this file as a route).
 *
 * Upstash Redis when KV_REST_API_URL + KV_REST_API_TOKEN (or UPSTASH_REDIS_REST_URL +
 * UPSTASH_REDIS_REST_TOKEN) are set, which Vercel needs; otherwise data/store.json for the Node
 * server. On Vercel without Redis it falls back to memory, which each function instance keeps to
 * itself and loses on cold start, so nothing is really shared.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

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
  getdel(key: string): Promise<string | null>;
  zadd(key: string, score: number, member: string): Promise<void>;
  zremrangebyscore(key: string, min: number, max: number): Promise<void>;
  zcard(key: string): Promise<number>;
}

export type StorageKind = 'redis' | 'file' | 'memory';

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
  // Redis-style indexes: negative counts from the end, stop inclusive
  const slice = (l: string[], a: number, b: number) => l.slice(a < 0 ? Math.max(0, l.length + a) : a, b < 0 ? l.length + b + 1 : b + 1);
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
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (url && token) store = { kv: redisKV(url, token), kind: 'redis' };
  // Vercel's filesystem is read-only and per-instance: without Redis nothing survives
  else if (process.env.VERCEL) store = { kv: memoryKV(), kind: 'memory' };
  else store = { kv: memoryKV(path.resolve('data/store.json'), path.resolve('data/referrals.json')), kind: 'file' };
  return store;
};

/** True when the request carries the ADMIN_KEY (or none is configured). */
export const isAdmin = (key: string | null | undefined) => !process.env.ADMIN_KEY || key === process.env.ADMIN_KEY;
export const adminProtected = () => !!process.env.ADMIN_KEY;
