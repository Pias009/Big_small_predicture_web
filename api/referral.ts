/**
 * /api/referral — invite codes, referral sign-ups and referral bonuses, shared by every device.
 *
 * Accounts live on each player's device, so the referral graph is kept here instead: a player
 * registers their account id once and gets an invite code; signing up with someone's code links
 * the two accounts. When the referred friend's first deposit is approved, the friend gets ৳50 and
 * the inviter ৳40, straight into their wallets (amounts set by the admin). An agent's invitees get
 * the ৳50 too, but the agent earns a share of their losses instead of the ৳40 (see _users.ts).
 * Players invited by an agent's players belong to that agent as well.
 *
 *   GET  ?action=config                                 read current referral & turnover settings
 *   POST ?action=config            header x-admin-key   update referral & turnover settings
 *   GET  ?action=check&code=CODE                        is the code valid, and whose is it
 *   POST ?action=join              { userId, username, contact, secret, inviteCode? }   register (idempotent)
 *   POST ?action=me                { userId, secret }   code, invited friends, bonus history
 *   POST ?action=claim             { userId, secret }   take the unclaimed bonus, once
 *   GET  ?action=admin             header x-admin-key   every member, affiliate, config and referred sign-up
 *
 * Storage: see _store.ts (Upstash Redis on Vercel). Set ADMIN_KEY to require a key for the admin list.
 */
import { createHash, randomBytes, randomInt } from 'node:crypto';
import { adminProtected, getStore, storageProblem, type KV, type StorageKind } from './_store.js';
import { authorizeAdmin } from './_adminAuth.js';
import { credit as walletCredit } from './_wallet.js';
import { getProfile, saveProfile, track, U } from './_users.js';

export interface ReferralConfig {
  /** Smallest first deposit, in Taka, that earns the referral bonus; 0 means any (default: 0). */
  minDepositForBonus: number;
  /** Bonus in Taka for the referred player on their first deposit (default: 50). */
  refereeBonus: number;
  /** Bonus in Taka for the inviter when the referred player makes their first deposit (default: 40). */
  referrerBonus: number;
  /** Deposit turnover multiplier required before withdrawals are allowed (e.g. 1.0 = 100% of deposited). */
  turnoverMultiplier: number;
  /** Whether the dual-sided deposit bonus is currently active. */
  bonusEnabled: boolean;
}

export const DEFAULT_REFERRAL_CONFIG: ReferralConfig = {
  minDepositForBonus: 0,
  refereeBonus: 50,
  referrerBonus: 40,
  turnoverMultiplier: 1.0,
  bonusEnabled: true,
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
  /** The agent this player belongs to (see UserProfile.agentId). */
  agentId?: string | null;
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
  config: 'ref:config',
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

/* ------------------------------------------------------------------ config */

const CONFIG_REV = 2;

export const readReferralConfig = async (kv: KV): Promise<ReferralConfig> => {
  const raw = await kv.get(K.config);
  if (!raw) return DEFAULT_REFERRAL_CONFIG;
  try {
    const parsed = JSON.parse(raw);
    // Settings saved before the first-deposit bonus became ৳40 / ৳50 on any deposit start from the new amounts
    if (parsed.rev !== CONFIG_REV) Object.assign(parsed, { minDepositForBonus: 0, refereeBonus: 50, referrerBonus: 40 });
    return {
      minDepositForBonus: Number(parsed.minDepositForBonus) >= 0 ? Number(parsed.minDepositForBonus) : DEFAULT_REFERRAL_CONFIG.minDepositForBonus,
      refereeBonus: Number(parsed.refereeBonus) >= 0 ? Number(parsed.refereeBonus) : DEFAULT_REFERRAL_CONFIG.refereeBonus,
      referrerBonus: Number(parsed.referrerBonus) >= 0 ? Number(parsed.referrerBonus) : DEFAULT_REFERRAL_CONFIG.referrerBonus,
      turnoverMultiplier: typeof parsed.turnoverMultiplier === 'number' && parsed.turnoverMultiplier >= 0 ? parsed.turnoverMultiplier : DEFAULT_REFERRAL_CONFIG.turnoverMultiplier,
      bonusEnabled: parsed.bonusEnabled !== false,
    };
  } catch {
    return DEFAULT_REFERRAL_CONFIG;
  }
};

export const saveReferralConfig = async (kv: KV, update: Record<string, unknown>): Promise<ReferralConfig> => {
  const current = await readReferralConfig(kv);
  const next: ReferralConfig = {
    minDepositForBonus: update.minDepositForBonus !== undefined && Number(update.minDepositForBonus) >= 0 ? Number(update.minDepositForBonus) : current.minDepositForBonus,
    refereeBonus: update.refereeBonus !== undefined && Number(update.refereeBonus) >= 0 ? Number(update.refereeBonus) : current.refereeBonus,
    referrerBonus: update.referrerBonus !== undefined && Number(update.referrerBonus) >= 0 ? Number(update.referrerBonus) : current.referrerBonus,
    turnoverMultiplier: update.turnoverMultiplier !== undefined && Number(update.turnoverMultiplier) >= 0 ? Number(update.turnoverMultiplier) : current.turnoverMultiplier,
    bonusEnabled: update.bonusEnabled !== undefined ? !!update.bonusEnabled : current.bonusEnabled,
  };
  await kv.set(K.config, JSON.stringify({ ...next, rev: CONFIG_REV }));
  return next;
};

/* ------------------------------------------------------------------ actions */

type Result = { status: number; body: unknown };
const ok = (body: unknown): Result => ({ status: 200, body });
const fail = (status: number, error: string): Result => ({ status, body: { error } });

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

/** Pay a bonus into the wallet. The pending counter tells the app to announce it. */
export const creditReferral = async (kv: KV, userId: string, reward: Reward, username: string) => {
  await kv.rpush(K.rewards(userId), JSON.stringify(reward));
  await walletCredit(kv, userId, reward.amount, 'referral', reward.kind, reward.kind === 'invite' ? `${reward.from} joined` : `Invited by ${reward.from}`);
  await kv.incrby(K.pending(userId), reward.amount);
  await track(kv, userId, username, 'referral', reward.kind === 'invite' ? `Invite bonus ৳${reward.amount} (${reward.from} joined)` : `Welcome bonus ৳${reward.amount} from ${reward.from}'s code`);
};

/** What a player sees on their invite page. */
const profile = async (kv: KV, m: Member) => {
  const config = await readReferralConfig(kv);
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
    bonuses: { inviter: config.referrerBonus, welcome: config.refereeBonus },
    config,
  };
};

/** The agent someone invited by `inviter` belongs to: the inviter, if an agent, otherwise the inviter's own agent. */
const agentFor = async (kv: KV, inviter: Member) => {
  const p = await getProfile(kv, inviter.userId);
  if (p?.role === 'agent') return inviter.userId;
  return inviter.agentId ?? p?.agentId ?? null;
};

/** Put the inviter and agent on the player's profile, if the profile has neither yet. */
const linkProfile = async (kv: KV, userId: string, inviterId: string, agentId: string | null) => {
  const prof = await getProfile(kv, userId);
  if (prof && !prof.referredBy) {
    prof.referredBy = inviterId;
    prof.agentId = agentId;
    await saveProfile(kv, prof);
  }
};

const join = async (kv: KV, input: Record<string, unknown>): Promise<Result> => {
  if (!validId(input.userId) || !validSecret(input.secret)) return fail(400, 'Missing account details');
  const userId = input.userId;
  const username = text(input.username, 24);
  if (!username) return fail(400, 'Missing username');

  const inviteCode = normCode(input.inviteCode);
  const inviter = inviteCode ? await memberByCode(kv, inviteCode) : null;
  if (inviteCode && !inviter) return fail(404, 'Invite code not found');

  // Joining twice (e.g. a retry after a dropped response) returns the same profile
  const existing = await getMember(kv, userId);
  if (existing) {
    if (existing.secretHash !== hash(input.secret)) return fail(403, 'Account mismatch');
    // If existing account has no referredBy and valid inviter is provided, link them now!
    if (!existing.referredBy && inviter && inviter.userId !== userId) {
      existing.referredBy = inviter.userId;
      existing.agentId = await agentFor(kv, inviter);
      await kv.set(K.member(userId), JSON.stringify(existing));
      await kv.rpush(K.invitees(inviter.userId), userId);
      if (existing.agentId) await kv.rpush(U.agentPlayers(existing.agentId), userId);
      await linkProfile(kv, userId, inviter.userId, existing.agentId);
    }
    return ok(await profile(kv, existing));
  }

  let code = '';
  for (let i = 0; i < 10 && !code; i++) {
    const c = newCode();
    if (await kv.setnx(K.code(c), userId)) code = c;
  }
  if (!code) return fail(503, 'Could not create an invite code, try again');

  const isReferred = !!inviter && inviter.userId !== userId;
  const agentId = isReferred ? await agentFor(kv, inviter) : null;
  const member: Member = {
    userId,
    username,
    contact: text(input.contact, 64),
    code,
    referredBy: isReferred ? inviter.userId : null,
    agentId,
    welcomeBonus: 0,
    inviterBonus: 0,
    secretHash: hash(input.secret),
    createdAt: new Date().toISOString(),
  };

  // Two joins racing for the same account: only the first one wins
  if (!(await kv.setnx(K.member(userId), JSON.stringify(member)))) return join(kv, input);

  await kv.rpush(K.members, userId);
  if (isReferred) {
    await kv.rpush(K.invitees(inviter.userId), userId);
    if (agentId) await kv.rpush(U.agentPlayers(agentId), userId);
    await linkProfile(kv, userId, inviter.userId, agentId);
  }
  return ok(await profile(kv, member));
};

/** Give an agent account (made by the admin, not on a device) an invite code; returns the code. */
export const registerAgentMember = async (kv: KV, input: { userId: string; username: string; contact: string }) => {
  const existing = await getMember(kv, input.userId);
  if (existing) return existing.code;
  for (let i = 0; i < 10; i++) {
    const code = newCode();
    if (!(await kv.setnx(K.code(code), input.userId))) continue;
    const member: Member = {
      ...input,
      code,
      referredBy: null,
      agentId: null,
      welcomeBonus: 0,
      inviterBonus: 0,
      // Nobody holds this secret: agents use /api/agent, never the player endpoints
      secretHash: hash(randomBytes(32).toString('hex')),
      createdAt: new Date().toISOString(),
    };
    await kv.set(K.member(input.userId), JSON.stringify(member));
    await kv.rpush(K.members, input.userId);
    return code;
  }
  throw new Error('Could not create an invite code');
};

export const inviteCodeOf = async (kv: KV, userId: string) => (await getMember(kv, userId))?.code ?? null;

/** Register a referral member for a player created by an agent so they get their own invite code and link to the agent. */
export const registerPlayerMember = async (
  kv: KV,
  input: { userId: string; username: string; contact: string; secret: string; agentId: string }
) => {
  const existing = await getMember(kv, input.userId);
  if (existing) return existing.code;
  for (let i = 0; i < 10; i++) {
    const code = newCode();
    if (!(await kv.setnx(K.code(code), input.userId))) continue;
    const member: Member = {
      userId: input.userId,
      username: input.username,
      contact: input.contact,
      code,
      referredBy: input.agentId,
      agentId: input.agentId,
      welcomeBonus: 0,
      inviterBonus: 0,
      secretHash: hash(input.secret),
      createdAt: new Date().toISOString(),
    };
    await kv.set(K.member(input.userId), JSON.stringify(member));
    await kv.rpush(K.members, input.userId);
    await kv.rpush(K.invitees(input.agentId), input.userId);
    await kv.rpush(U.agentPlayers(input.agentId), input.userId);
    return code;
  }
  throw new Error('Could not create an invite code');
};

/* ------------------------------------------------------------ first deposit */

/**
 * Pay the referral bonus on a player's first approved deposit: the player gets the welcome bonus
 * and their inviter the invite bonus (unless the inviter is an agent, who earns commission
 * instead). Runs at most once per player, and only for the very first deposit; call it after the
 * deposit has been credited and added to the player's `deposited` total.
 */
export const applyFirstDepositBonus = async (kv: KV, d: { userId: string; username: string; amount: number; ref: string }) => {
  if (!(await kv.setnx(`ref:firstdep:${d.userId}`, String(d.amount)))) return;
  // Already paid under the old rule, or deposited before this rule existed: not a first deposit
  if (await kv.get(`ref:depbonused:${d.userId}`)) return;
  const depositedBefore = (Number(await kv.get(U.stat(d.userId, 'deposited'))) || 0) - Math.round(d.amount * 100);
  if (depositedBefore > 0) return;

  const config = await readReferralConfig(kv);
  if (!config.bonusEnabled || d.amount < config.minDepositForBonus) return;

  const [prof, member] = await Promise.all([getProfile(kv, d.userId), getMember(kv, d.userId)]);
  const inviterId = prof?.referredBy || member?.referredBy;
  if (!inviterId || inviterId === d.userId) return;
  if (!(await kv.setnx(`ref:depbonused:${d.userId}`, '1'))) return;

  const [inviterProf, inviterMember] = await Promise.all([getProfile(kv, inviterId), getMember(kv, inviterId)]);
  const inviterName = inviterProf?.username || inviterMember?.username || 'Referrer';
  const username = prof?.username || d.username || 'Player';
  const inviterPaid = inviterProf?.role !== 'agent' && config.referrerBonus > 0 ? config.referrerBonus : 0;
  const at = new Date().toISOString();

  if (config.refereeBonus > 0) {
    await walletCredit(kv, d.userId, config.refereeBonus, 'referral_deposit_bonus', d.ref, `First deposit bonus ৳${config.refereeBonus} (deposit ৳${d.amount})`);
    await kv.incrby(K.pending(d.userId), config.refereeBonus);
    await kv.incrby(`dep:p:${d.userId}`, config.refereeBonus);
    await kv.rpush(K.rewards(d.userId), JSON.stringify({ amount: config.refereeBonus, kind: 'welcome', from: inviterName, at } satisfies Reward));
    await track(kv, d.userId, username, 'referral', `First deposit bonus ৳${config.refereeBonus} (deposit ৳${d.amount}, invited by ${inviterName})`);
  }
  if (inviterPaid > 0) {
    await walletCredit(kv, inviterId, inviterPaid, 'referral_deposit_commission', d.ref, `Referral bonus: ${username} made their first deposit`);
    await kv.incrby(K.pending(inviterId), inviterPaid);
    await kv.incrby(`dep:p:${inviterId}`, inviterPaid);
    await kv.rpush(K.rewards(inviterId), JSON.stringify({ amount: inviterPaid, kind: 'invite', from: username, at } satisfies Reward));
    await track(kv, inviterId, inviterName, 'referral', `Referral bonus ৳${inviterPaid}: ${username} made their first deposit of ৳${d.amount}`);
  }
  if (member) {
    await kv.set(K.member(d.userId), JSON.stringify({ ...member, welcomeBonus: config.refereeBonus, inviterBonus: inviterPaid }));
  }
};

const admin = async (kv: KV, kind: StorageKind, adminKey: string | null | undefined): Promise<Result> => {
  const auth = await authorizeAdmin(kv, adminKey, ['affiliates']);
  if (!auth.ok) return fail(auth.status, auth.error);

  const config = await readReferralConfig(kv);
  const ids = await kv.lrange(K.members);
  const members = (await kv.mget(ids.map(K.member))).map((raw) => parse<Member>(raw)).filter((x): x is Member => !!x);
  const pending = await kv.mget(members.map((m) => K.pending(m.userId)));
  const unclaimedOf = new Map(members.map((m, i) => [m.userId, Number(pending[i]) || 0]));
  const byId = new Map(members.map((m) => [m.userId, m]));
  const invitesOf = new Map<string, Member[]>();
  members.forEach((m) => m.referredBy && invitesOf.set(m.referredBy, [...(invitesOf.get(m.referredBy) ?? []), m]));

  const rewardsOf = await Promise.all(members.map((m) => kv.lrange(K.rewards(m.userId))));
  const earnedOf = new Map(
    members.map((m, i) => [
      m.userId,
      rewardsOf[i]
        .map((r) => parse<Reward>(r))
        .filter((r): r is Reward => !!r)
        .reduce((s, r) => s + r.amount, 0),
    ])
  );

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
        earned: earnedOf.get(m.userId) ?? 0,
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

  const totalBonusCredited = [...earnedOf.values()].reduce((s, n) => s + n, 0);

  return ok({
    storage: kind,
    storageProblem: storageProblem(),
    protected: adminProtected(),
    bonuses: { inviter: config.referrerBonus, welcome: config.refereeBonus },
    config,
    totals: {
      members: members.length,
      affiliates: affiliates.length,
      referred: referred.length,
      bonusCredited: totalBonusCredited,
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
    if (method === 'GET' && action === 'admin') return admin(kv, kind, adminKey);

    if (action === 'config') {
      if (method === 'GET') return ok({ config: await readReferralConfig(kv) });
      if (method === 'POST') {
        const auth = await authorizeAdmin(kv, adminKey, ['affiliates']);
        if (!auth.ok) return fail(auth.status, auth.error);
        return ok({ config: await saveReferralConfig(kv, input) });
      }
    }

    if (method === 'GET' && action === 'check') {
      const code = normCode(input.code);
      const inviter = code ? await memberByCode(kv, code) : null;
      const config = await readReferralConfig(kv);
      return inviter
        ? ok({
            code,
            inviter: inviter.username,
            bonuses: { inviter: config.referrerBonus, welcome: config.refereeBonus },
            config,
          })
        : fail(404, 'Invite code not found');
    }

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
