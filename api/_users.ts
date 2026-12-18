/**
 * Player records shared by the API routes: profile and status (blocked, agent), the activity trail
 * the admin sees as footprints, running totals per player, and agent commission.
 */
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import type { ClientMeta, KV } from './_store.js';

export type UserStatus = 'active' | 'blocked';
export type UserRole = 'player' | 'agent';

export interface UserProfile {
  userId: string;
  username: string;
  /** Masked phone or email. */
  contact: string;
  createdAt: string;
  lastSeenAt: string;
  lastIp: string;
  lastCountry: string;
  lastDevice: string;
  status: UserStatus;
  blockReason: string;
  role: UserRole;
  /** Agent commission, percent of their players' net losses (stakes minus winnings). */
  agentRate: number;
  /** The player whose invite code they joined with. */
  referredBy: string | null;
  /**
   * The agent this player belongs to: the agent whose code or domain they joined with, or the
   * agent of the player who invited them. Missing on records made before agents owned players.
   */
  agentId?: string | null;
  /** Admin-only note. */
  note: string;
}

export type FootprintType =
  | 'register'
  | 'login'
  | 'visit'
  | 'bet'
  | 'deposit_request'
  | 'deposit_approved'
  | 'deposit_rejected'
  | 'withdraw_request'
  | 'withdraw_paid'
  | 'withdraw_rejected'
  | 'withdraw_task'
  | 'referral'
  | 'offer'
  | 'adjust'
  | 'blocked'
  | 'unblocked'
  | 'role';

export interface Footprint {
  at: number;
  userId: string;
  username: string;
  type: FootprintType;
  detail: string;
  ip: string;
  country: string;
  device: string;
}

/** Running totals in cents. */
export const STAT_KEYS = ['bets', 'staked', 'won', 'deposited', 'withdrawn'] as const;
export type StatKey = (typeof STAT_KEYS)[number];
export type UserStats = Record<StatKey, number>;

export const U = {
  profile: (id: string) => `usr:${id}`,
  all: 'usr:all',
  footprints: (id: string) => `usr:fp:${id}`,
  feed: 'usr:fp:all',
  stat: (id: string, k: StatKey) => `usr:st:${id}:${k}`,
  /** Accounts seen on one IP, for spotting multi-accounting. */
  ip: (ip: string) => `usr:ip:${ip}`,
  /** Rounds this player has unsettled bets in. */
  open: (id: string) => `usr:open:${id}`,
  /** Structured per-player bet history (newest first). */
  bets: (id: string) => `usr:bets:${id}`,
  /** Server-side player login records (created by agents so players can log in from any device). */
  authPhone: (phone: string) => `usr:auth:phone:${phone}`,
  authEmail: (email: string) => `usr:auth:email:${email}`,
  authUser: (id: string) => `usr:auth:id:${id}`,
  agentVolume: (id: string) => `agt:vol:${id}`,
  agentDue: (id: string) => `agt:due:${id}`,
  agentPaid: (id: string) => `agt:paid:${id}`,
  /** Net loss of the agent's players, in cents (negative when they are ahead). */
  agentLoss: (id: string) => `agt:loss:${id}`,
  /** Players who belong to the agent, including ones invited by the agent's own players. */
  agentPlayers: (id: string) => `agt:pl:${id}`,
};

/** Share of their players' net losses a new agent earns, in percent. */
export const DEFAULT_AGENT_RATE = 75;

const parse = <T>(raw: string | null | undefined): T | null => {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
};

export const getProfile = async (kv: KV, userId: string) => parse<UserProfile>(await kv.get(U.profile(userId)));

export const getProfiles = async (kv: KV, userIds: string[]) =>
  (await kv.mget(userIds.map(U.profile))).map((r) => parse<UserProfile>(r)).filter((x): x is UserProfile => !!x);

export const saveProfile = (kv: KV, p: UserProfile) => kv.set(U.profile(p.userId), JSON.stringify(p));

/** Create the profile on first sight; afterwards refresh name and last-seen details. */
export interface Touched {
  profile: UserProfile;
  created: boolean;
  previous: UserProfile | null;
}

export const touchProfile = async (kv: KV, input: { userId: string; username: string; contact: string }, meta: ClientMeta): Promise<Touched> => {
  const now = new Date().toISOString();
  const existing = await getProfile(kv, input.userId);
  if (existing) {
    const next: UserProfile = {
      ...existing,
      username: input.username || existing.username,
      contact: input.contact || existing.contact,
      lastSeenAt: now,
      lastIp: meta.ip,
      lastCountry: meta.country,
      lastDevice: meta.device,
    };
    await saveProfile(kv, next);
    if (meta.ip !== existing.lastIp) await rememberIp(kv, input.userId, meta.ip);
    return { profile: next, created: false, previous: existing };
  }
  const member = parse<{ referredBy?: string | null; agentId?: string | null }>(await kv.get(`ref:m:${input.userId}`));
  const profile: UserProfile = {
    userId: input.userId,
    username: input.username,
    contact: input.contact,
    createdAt: now,
    lastSeenAt: now,
    lastIp: meta.ip,
    lastCountry: meta.country,
    lastDevice: meta.device,
    status: 'active',
    blockReason: '',
    role: 'player',
    agentRate: 0,
    referredBy: member?.referredBy ?? null,
    agentId: member?.agentId ?? null,
    note: '',
  };
  // Only the first writer adds the account to the list
  if (await kv.setnx(U.profile(input.userId), JSON.stringify(profile))) {
    await kv.rpush(U.all, input.userId);
    await rememberIp(kv, input.userId, meta.ip);
    return { profile, created: true, previous: null };
  }
  return touchProfile(kv, input, meta);
};

const rememberIp = async (kv: KV, userId: string, ip: string) => {
  if (!ip || ip === 'unknown') return;
  const seen = await kv.lrange(U.ip(ip));
  if (!seen.includes(userId)) {
    await kv.rpush(U.ip(ip), userId);
    await kv.expire(U.ip(ip), 60 * 60 * 24 * 90);
  }
};

export const accountsOnIp = (kv: KV, ip: string) => kv.lrange(U.ip(ip));

const NOISY: FootprintType[] = ['bet', 'visit'];

/** Add to the player's trail; everything except bets and visits also goes to the admin's feed. */
export const track = async (kv: KV, userId: string, username: string, type: FootprintType, detail: string, meta?: Partial<ClientMeta>) => {
  const fp: Footprint = { at: Date.now(), userId, username, type, detail, ip: meta?.ip ?? '', country: meta?.country ?? '', device: meta?.device ?? '' };
  const row = JSON.stringify(fp);
  await kv.lpush(U.footprints(userId), row);
  await kv.ltrim(U.footprints(userId), 0, 199);
  if (!NOISY.includes(type)) {
    await kv.lpush(U.feed, row);
    await kv.ltrim(U.feed, 0, 499);
  }
};

export const footprintsOf = async (kv: KV, userId: string, count = 100) =>
  (await kv.lrange(U.footprints(userId), 0, count - 1)).map((r) => parse<Footprint>(r)).filter((x): x is Footprint => !!x);

export const footprintFeed = async (kv: KV, count = 300) =>
  (await kv.lrange(U.feed, 0, count - 1)).map((r) => parse<Footprint>(r)).filter((x): x is Footprint => !!x);

export const bumpStat = (kv: KV, userId: string, key: StatKey, amountCents: number) => kv.incrby(U.stat(userId, key), amountCents);

/** Totals for each player, in taka (bets as a count). */
export const statsOf = async (kv: KV, userIds: string[]): Promise<UserStats[]> => {
  const raw = await kv.mget(userIds.flatMap((id) => STAT_KEYS.map((k) => U.stat(id, k))));
  return userIds.map((_, i) => {
    const row = {} as UserStats;
    STAT_KEYS.forEach((k, j) => {
      const v = Number(raw[i * STAT_KEYS.length + j]) || 0;
      row[k] = k === 'bets' ? v : v / 100;
    });
    return row;
  });
};

export const allUserIds = (kv: KV) => kv.lrange(U.all);

/**
 * Wagering owed on claimed offer bonuses, in cents: each bonus adds `bonus × wager multiplier`,
 * on top of the deposit turnover, before the player can withdraw (see api/offers.ts).
 */
export const bonusWagerKey = (userId: string) => `usr:st:${userId}:bonusWager`;

/** Bonus wagering owed by each player, in taka. */
export const bonusWagersOf = async (kv: KV, userIds: string[]) =>
  (await kv.mget(userIds.map(bonusWagerKey))).map((v) => (Number(v) || 0) / 100);

/** The agent a player belongs to, falling back to a direct agent invite on older records. */
export const agentIdOf = (p: UserProfile) => p.agentId || p.referredBy || null;

/**
 * Book an agent's share of one settled bet: `rate`% of what the player lost on it. A winning bet
 * lowers what the agent is owed by the same share, so commission follows the players' net loss.
 */
export const accrueAgent = async (kv: KV, player: UserProfile, stakeCents: number, payoutCents: number, settledAtMs = Date.now()) => {
  const agentId = agentIdOf(player);
  if (!agentId || agentId === player.userId) return;
  const agent = await getProfile(kv, agentId);
  if (!agent || agent.role !== 'agent' || agent.status !== 'active' || !(agent.agentRate > 0)) return;
  const net = stakeCents - payoutCents;
  await kv.incrby(U.agentVolume(agentId), stakeCents);
  if (!net) return;
  await kv.incrby(U.agentLoss(agentId), net);
  const share = Math.trunc((net * agent.agentRate) / 100);
  if (share) {
    const dayKey = new Date(settledAtMs).toISOString().slice(0, 10);
    const monthKey = new Date(settledAtMs).toISOString().slice(0, 7);
    await Promise.all([
      kv.incrby(U.agentDue(agentId), share),
      kv.incrby('live:agent_comm', share),
      kv.incrby(`live:agent_comm:day:${dayKey}`, share),
      kv.incrby(`live:agent_comm:month:${monthKey}`, share),
    ]);
  }
};

/** Players who belong to this agent: those who joined with the agent's code or domain, and the players they invited. */
export const agentPlayersOf = async (kv: KV, agentId: string) => {
  const [own, direct] = await Promise.all([kv.lrange(U.agentPlayers(agentId)), kv.lrange(`ref:inv:${agentId}`)]);
  const ids = [...new Set([...own, ...direct])].filter((x) => x !== agentId);
  return (await getProfiles(kv, ids)).filter((p) => agentIdOf(p) === agentId);
};

/* ------------------------------------------------------------------ server-backed player auth & bet log */

export interface PlayerAuthRecord {
  userId: string;
  username: string;
  method: 'phone' | 'email';
  phone?: string;
  email?: string;
  salt: string;
  passwordHash: string;
  secret: string;
  createdAt: string;
}

const hashPlayerPw = (password: string, salt: string) => scryptSync(password, salt, 64).toString('hex');

export const createPlayerAuth = (
  base: Omit<PlayerAuthRecord, 'salt' | 'passwordHash'>,
  password: string
): PlayerAuthRecord => {
  const salt = randomBytes(16).toString('hex');
  return { ...base, salt, passwordHash: hashPlayerPw(password, salt) };
};

export const checkPlayerPw = (rec: PlayerAuthRecord, password: string) => {
  const a = Buffer.from(hashPlayerPw(password, rec.salt), 'hex');
  const b = Buffer.from(rec.passwordHash, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
};

export const savePlayerAuth = async (kv: KV, rec: PlayerAuthRecord) => {
  const raw = JSON.stringify(rec);
  await kv.set(U.authUser(rec.userId), raw);
  if (rec.method === 'phone' && rec.phone) await kv.set(U.authPhone(rec.phone), raw);
  if (rec.method === 'email' && rec.email) await kv.set(U.authEmail(rec.email), raw);
};

export const findPlayerAuth = async (kv: KV, method: 'phone' | 'email', identifier: string) => {
  const key = method === 'phone' ? U.authPhone(identifier) : U.authEmail(identifier);
  return parse<PlayerAuthRecord>(await kv.get(key));
};

export interface PlayerBetRecord {
  id: string;
  userId: string;
  username: string;
  interval: number;
  roundId: string;
  choice: string;
  amount: number;
  at: number;
}

export const recordPlayerBet = async (kv: KV, bet: PlayerBetRecord) => {
  await kv.lpush(U.bets(bet.userId), JSON.stringify(bet));
  await kv.ltrim(U.bets(bet.userId), 0, 299);
};

export const playerBetsOf = async (kv: KV, userId: string, count = 100) =>
  (await kv.lrange(U.bets(userId), 0, count - 1)).map((r) => parse<PlayerBetRecord>(r)).filter((x): x is PlayerBetRecord => !!x);
