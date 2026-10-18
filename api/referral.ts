/**
 * /api/referral — invite codes, referral sign-ups and referral bonuses, shared by every device.
 *
 * Accounts live on each player's device, so the referral graph is kept here instead: a player
 * registers their account id once and gets an invite code; signing up with someone's code links
 * the two accounts and credits both. Bonuses wait here until the player's app claims them into
 * its wallet, so an inviter who is offline still gets paid the next time they open Apex.
 *
 *   GET  ?action=check&code=CODE   is the code valid, and whose is it
 *   POST ?action=join   { userId, username, contact, secret, inviteCode? }   register (idempotent)
 *   POST ?action=me     { userId, secret }   code, invited friends, bonus history
 *   POST ?action=claim  { userId, secret }   take the unclaimed bonus, once
 *   GET  ?action=admin  header x-admin-key   every member, affiliate and referred sign-up
 *
 * Storage: Upstash Redis when KV_REST_API_URL + KV_REST_API_TOKEN (or UPSTASH_REDIS_REST_URL +
 * UPSTASH_REDIS_REST_TOKEN) are set, which Vercel needs; otherwise data/referrals.json for the
 * Node server. Set ADMIN_KEY to require a key for the admin list.
 */
import { createHash, randomInt } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/** Credited to the inviter for each friend who signs up with their code. */
const INVITER_BONUS = Number(process.env.REFERRAL_INVITER_BONUS) || 100;
/** Credited to a new player who signs up with an invite code. */
const WELCOME_BONUS = Number(process.env.REFERRAL_WELCOME_BONUS) || 50;

/* ------------------------------------------------------------------ storage */

interface KV {
  get(key: string): Promise<string | null>;
  mget(keys: string[]): Promise<(string | null)[]>;
  setnx(key: string, value: string): Promise<boolean>;
  rpush(key: string, value: string): Promise<void>;
  lrange(key: string): Promise<string[]>;
  incrby(key: string, n: number): Promise<void>;
  getdel(key: string): Promise<string | null>;
}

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
    setnx: async (k, v) => (await cmd('SET', k, v, 'NX')) === 'OK',
    rpush: async (k, v) => void (await cmd('RPUSH', k, v)),
    lrange: (k) => cmd('LRANGE', k, 0, -1),
    incrby: async (k, n) => void (await cmd('INCRBY', k, n)),
    getdel: (k) => cmd('GETDEL', k),
  };
};

/** In-process store, saved to `file` after every write. Single-threaded, so each call is atomic. */
const memoryKV = (file?: string): KV => {
  let data: Record<string, string | string[]> = {};
  if (file) {
    try {
      data = JSON.parse(readFileSync(file, 'utf8'));
    } catch {
      /* first run */
    }
  }
  const save = () => {
    if (!file) return;
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(data));
  };
  const str = (k: string) => (typeof data[k] === 'string' ? (data[k] as string) : null);
  const list = (k: string) => (Array.isArray(data[k]) ? (data[k] as string[]) : []);
  return {
    get: async (k) => str(k),
    mget: async (ks) => ks.map(str),
    setnx: async (k, v) => {
      if (k in data) return false;
      data[k] = v;
      save();
      return true;
    },
    rpush: async (k, v) => {
      data[k] = [...list(k), v];
      save();
    },
    lrange: async (k) => list(k),
    incrby: async (k, n) => {
      data[k] = String((Number(str(k)) || 0) + n);
      save();
    },
    getdel: async (k) => {
      const v = str(k);
      delete data[k];
      save();
      return v;
    },
  };
};

type StorageKind = 'redis' | 'file' | 'memory';
let store: { kv: KV; kind: StorageKind } | null = null;

const getStore = () => {
  if (store) return store;
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (url && token) store = { kv: redisKV(url, token), kind: 'redis' };
  // Vercel's filesystem is read-only and per-instance: without Redis nothing survives
  else if (process.env.VERCEL) store = { kv: memoryKV(), kind: 'memory' };
  else store = { kv: memoryKV(path.resolve('data/referrals.json')), kind: 'file' };
  return store;
};

/* ------------------------------------------------------------------ records */

interface Member {
  userId: string;
  username: string;
  /** Masked phone or email, for the admin list. */
  contact: string;
  code: string;
  /** userId of the inviter, when they signed up with a code. */
  referredBy: string | null;
  /** Bonuses credited at sign-up (0 without a code), kept so later rate changes don't rewrite history. */
  welcomeBonus: number;
  inviterBonus: number;
  secretHash: string;
  createdAt: string;
}

interface Reward {
  amount: number;
  kind: 'invite' | 'welcome';
  /** The friend who joined (invite) or the inviter (welcome). */
  from: string;
  at: string;
}

const K = {
  member: (id: string) => `ref:m:${id}`,
  code: (code: string) => `ref:c:${code}`,
  members: 'ref:members',
  invitees: (id: string) => `ref:inv:${id}`,
  rewards: (id: string) => `ref:rw:${id}`,
  pending: (id: string) => `ref:p:${id}`,
};

const parse = <T>(raw: string | null | undefined): T | null => {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
};

const hash = (secret: string) => createHash('sha256').update(secret).digest('hex');

// No 0/O or 1/I, so codes survive being read out loud
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newCode = () => Array.from({ length: 6 }, () => CODE_CHARS[randomInt(CODE_CHARS.length)]).join('');
const normCode = (v: unknown) => {
  const c = String(v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return c.length >= 4 && c.length <= 12 ? c : '';
};

const text = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);
const validId = (v: unknown): v is string => typeof v === 'string' && /^[\w-]{4,64}$/.test(v);
const validSecret = (v: unknown): v is string => typeof v === 'string' && v.length >= 16 && v.length <= 128;

/* ------------------------------------------------------------------ actions */

type Result = { status: number; body: unknown };
const ok = (body: unknown): Result => ({ status: 200, body });
const fail = (status: number, error: string): Result => ({ status, body: { error } });

const bonuses = () => ({ inviter: INVITER_BONUS, welcome: WELCOME_BONUS });

const getMember = async (kv: KV, id: string) => parse<Member>(await kv.get(K.member(id)));

const memberByCode = async (kv: KV, code: string) => {
  const id = await kv.get(K.code(code));
  return id ? getMember(kv, id) : null;
};

/** The member behind `userId`, if `secret` is theirs. */
const authed = async (kv: KV, input: Record<string, unknown>) => {
  if (!validId(input.userId) || !validSecret(input.secret)) return null;
  const m = await getMember(kv, input.userId);
  return m && m.secretHash === hash(input.secret) ? m : null;
};

const credit = async (kv: KV, userId: string, reward: Reward) => {
  await kv.rpush(K.rewards(userId), JSON.stringify(reward));
  await kv.incrby(K.pending(userId), reward.amount);
};

/** What a player sees on their invite page. */
const profile = async (kv: KV, m: Member) => {
  const [inviteeIds, rewardRows, pending, inviter] = await Promise.all([
    kv.lrange(K.invitees(m.userId)),
    kv.lrange(K.rewards(m.userId)),
    kv.get(K.pending(m.userId)),
    m.referredBy ? getMember(kv, m.referredBy) : null,
  ]);
  const invitees = (await kv.mget(inviteeIds.map(K.member)))
    .map((raw) => parse<Member>(raw))
    .filter((x): x is Member => !!x)
    .map((f) => ({ username: f.username, joinedAt: f.createdAt, bonus: f.inviterBonus }))
    .reverse();
  const rewards = rewardRows
    .map((raw) => parse<Reward>(raw))
    .filter((x): x is Reward => !!x)
    .reverse();
  return {
    code: m.code,
    username: m.username,
    referredBy: inviter?.username ?? null,
    invitees,
    rewards,
    totalEarned: rewards.reduce((s, r) => s + r.amount, 0),
    pending: Number(pending) || 0,
    bonuses: bonuses(),
  };
};

const join = async (kv: KV, input: Record<string, unknown>): Promise<Result> => {
  if (!validId(input.userId) || !validSecret(input.secret)) return fail(400, 'Missing account details');
  const userId = input.userId;
  const username = text(input.username, 24);
  if (!username) return fail(400, 'Missing username');

  // Joining twice (e.g. a retry after a dropped response) returns the same profile, with no new bonus
  const existing = await getMember(kv, userId);
  if (existing) return existing.secretHash === hash(input.secret) ? ok(await profile(kv, existing)) : fail(403, 'Account mismatch');

  const inviteCode = normCode(input.inviteCode);
  const inviter = inviteCode ? await memberByCode(kv, inviteCode) : null;
  if (inviteCode && !inviter) return fail(404, 'Invite code not found');

  let code = '';
  for (let i = 0; i < 10 && !code; i++) {
    const c = newCode();
    if (await kv.setnx(K.code(c), userId)) code = c;
  }
  if (!code) return fail(503, 'Could not create an invite code, try again');

  const member: Member = {
    userId,
    username,
    contact: text(input.contact, 64),
    code,
    referredBy: inviter?.userId ?? null,
    welcomeBonus: inviter ? WELCOME_BONUS : 0,
    inviterBonus: inviter ? INVITER_BONUS : 0,
    secretHash: hash(input.secret),
    createdAt: new Date().toISOString(),
  };
  // Two joins racing for the same account: only the first one is credited
  if (!(await kv.setnx(K.member(userId), JSON.stringify(member)))) return join(kv, input);

  await kv.rpush(K.members, userId);
  if (inviter) {
    await kv.rpush(K.invitees(inviter.userId), userId);
    await credit(kv, inviter.userId, { amount: INVITER_BONUS, kind: 'invite', from: username, at: member.createdAt });
    await credit(kv, userId, { amount: WELCOME_BONUS, kind: 'welcome', from: inviter.username, at: member.createdAt });
  }
  return ok(await profile(kv, member));
};

const admin = async (kv: KV, kind: StorageKind, adminKey: string | null | undefined): Promise<Result> => {
  const required = process.env.ADMIN_KEY;
  if (required && adminKey !== required) return fail(401, 'Admin key required');

  const ids = await kv.lrange(K.members);
  const members = (await kv.mget(ids.map(K.member))).map((raw) => parse<Member>(raw)).filter((x): x is Member => !!x);
  const pending = await kv.mget(members.map((m) => K.pending(m.userId)));
  const unclaimedOf = new Map(members.map((m, i) => [m.userId, Number(pending[i]) || 0]));
  const byId = new Map(members.map((m) => [m.userId, m]));
  const invitesOf = new Map<string, Member[]>();
  members.forEach((m) => m.referredBy && invitesOf.set(m.referredBy, [...(invitesOf.get(m.referredBy) ?? []), m]));

  const affiliates = members
    .filter((m) => invitesOf.has(m.userId))
    .map((m) => {
      const friends = invitesOf.get(m.userId)!;
      return {
        userId: m.userId,
        username: m.username,
        contact: m.contact,
        code: m.code,
        joinedAt: m.createdAt,
        invites: friends.length,
        earned: friends.reduce((s, f) => s + f.inviterBonus, 0),
        unclaimed: unclaimedOf.get(m.userId) ?? 0,
        lastInviteAt: friends[friends.length - 1].createdAt,
      };
    })
    .sort((a, b) => b.invites - a.invites || b.earned - a.earned);

  const referred = members
    .filter((m) => m.referredBy)
    .map((m) => {
      const inv = byId.get(m.referredBy!);
      return {
        userId: m.userId,
        username: m.username,
        contact: m.contact,
        joinedAt: m.createdAt,
        inviter: inv ? { username: inv.username, code: inv.code } : null,
        welcomeBonus: m.welcomeBonus,
        inviterBonus: m.inviterBonus,
      };
    })
    .reverse();

  return ok({
    storage: kind,
    protected: !!required,
    bonuses: bonuses(),
    totals: {
      members: members.length,
      affiliates: affiliates.length,
      referred: referred.length,
      bonusCredited: referred.reduce((s, r) => s + r.welcomeBonus + r.inviterBonus, 0),
      unclaimed: [...unclaimedOf.values()].reduce((s, n) => s + n, 0),
    },
    affiliates,
    referred,
  });
};

/** Shared by the Vercel Function below and server.ts. */
export async function handleReferral(
  method: string,
  action: string,
  input: Record<string, unknown>,
  adminKey?: string | null
): Promise<Result> {
  const { kv, kind } = getStore();
  try {
    if (method === 'GET' && action === 'check') {
      const code = normCode(input.code);
      const inviter = code ? await memberByCode(kv, code) : null;
      return inviter ? ok({ code, inviter: inviter.username, bonuses: bonuses() }) : fail(404, 'Invite code not found');
    }
    if (method === 'GET' && action === 'admin') return admin(kv, kind, adminKey);
    if (method === 'POST' && action === 'join') return join(kv, input);
    if (method === 'POST' && (action === 'me' || action === 'claim')) {
      if (!validId(input.userId)) return fail(400, 'Missing account details');
      const m = await authed(kv, input);
      if (!m) return (await getMember(kv, input.userId)) ? fail(403, 'Account mismatch') : fail(404, 'Not joined yet');
      if (action === 'me') return ok(await profile(kv, m));
      const amount = Number(await kv.getdel(K.pending(m.userId))) || 0;
      return ok({ amount, profile: await profile(kv, m) });
    }
    return fail(400, 'Unknown action');
  } catch (err) {
    console.error('[referral]', err);
    return fail(500, 'Referral service unavailable');
  }
}

const respond = async (request: Request, input: Record<string, unknown>) => {
  const url = new URL(request.url);
  const r = await handleReferral(request.method, url.searchParams.get('action') || '', input, request.headers.get('x-admin-key'));
  return Response.json(r.body, { status: r.status, headers: { 'Cache-Control': 'no-store' } });
};

export function GET(request: Request) {
  return respond(request, Object.fromEntries(new URL(request.url).searchParams));
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  return respond(request, body && typeof body === 'object' ? body : {});
}
