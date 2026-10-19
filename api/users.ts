/**
 * /api/users — player accounts on the server: wallet, activity trail and the admin's controls.
 *
 * Players (all need { userId, secret }):
 *   POST ?action=ping    { username, contact, event?: 'login' | 'register' | 'open' }   last seen, IP, device
 *   POST ?action=wallet  balance and recent ledger; settles finished rounds first
 *
 * Admin (header x-admin-key):
 *   GET  ?action=overview          headline numbers and recent activity
 *   GET  ?action=list              every player with totals and balance
 *   GET  ?action=user&id=          one player: profile, totals, ledger, footprints, accounts on the same IP
 *   GET  ?action=footprints        the activity feed
 *   GET  ?action=agents            agents with players, volume and commission
 *   GET  ?action=risk              winners, shared IPs, blocked accounts, big balances
 *   POST ?action=update   { id, status?, blockReason?, role?, agentRate?, note? }
 *   POST ?action=adjust   { id, amount, note }   credit (+) or debit (-) the wallet
 *   POST ?action=pay-agent { id }               move an agent's due commission into their wallet
 */
import { adminDenied, adminProtected, getStore, isAdmin, metaFrom, storageProblem, type ClientMeta, type KV } from './_store.js';
import { authUser, balanceOf, balancesOf, credit, debit, ledgerFeed, ledgerOf } from './_wallet.js';
import {
  accountsOnIp,
  allUserIds,
  footprintFeed,
  footprintsOf,
  getProfile,
  getProfiles,
  saveProfile,
  statsOf,
  touchProfile,
  track,
  U,
  type UserProfile,
} from './_users.js';
import { settleOpenRounds } from './live.js';

type Result = { status: number; body: unknown };
const ok = (body: unknown): Result => ({ status: 200, body });
const fail = (status: number, error: string): Result => ({ status, body: { error } });

const text = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);
/** A new visit is logged when the player comes back after this long, or from a new IP or device. */
const VISIT_GAP_MS = 30 * 60_000;
const DAY_MS = 86_400_000;

/* ------------------------------------------------------------------ players */

const ping = async (kv: KV, input: Record<string, unknown>, meta: ClientMeta): Promise<Result> => {
  const userId = input.userId as string;
  const username = text(input.username, 24);
  const { profile, created, previous } = await touchProfile(kv, { userId, username, contact: text(input.contact, 64) }, meta);
  const event = input.event === 'login' || input.event === 'register' ? input.event : created ? 'register' : null;
  if (event) await track(kv, userId, profile.username, event, event === 'register' ? 'Account created' : 'Logged in', meta);
  else if (previous && (previous.lastIp !== meta.ip || previous.lastDevice !== meta.device || Date.now() - Date.parse(previous.lastSeenAt) > VISIT_GAP_MS)) {
    await track(kv, userId, profile.username, 'visit', 'Opened the app', meta);
  }
  return ok({ status: profile.status, blockReason: profile.blockReason, role: profile.role, balance: await balanceOf(kv, userId) });
};

const wallet = async (kv: KV, userId: string): Promise<Result> => {
  await settleOpenRounds(kv, userId);
  const [balance, ledger, profile] = await Promise.all([balanceOf(kv, userId), ledgerOf(kv, userId, 30), getProfile(kv, userId)]);
  return ok({ balance, ledger, status: profile?.status ?? 'active', blockReason: profile?.blockReason ?? '' });
};

/* ------------------------------------------------------------------ admin */

const ADMIN_LIST_SIZE = 1000;

const playerRows = async (kv: KV, profiles: UserProfile[]) => {
  const ids = profiles.map((p) => p.userId);
  const [stats, balances] = await Promise.all([statsOf(kv, ids), balancesOf(kv, ids)]);
  return profiles.map((p, i) => ({
    ...p,
    stats: stats[i],
    balance: balances[i],
    /** Player's result: winnings minus stakes (positive = the player is ahead). */
    net: Math.round((stats[i].won - stats[i].staked) * 100) / 100,
  }));
};

const list = async (kv: KV) => {
  const ids = (await allUserIds(kv)).slice(-ADMIN_LIST_SIZE);
  return (await playerRows(kv, await getProfiles(kv, ids))).reverse();
};

const userDetail = async (kv: KV, id: string): Promise<Result> => {
  const profile = await getProfile(kv, id);
  if (!profile) return fail(404, 'Player not found');
  await settleOpenRounds(kv, id);
  const [[row], ledger, footprints, sameIp, deposits, withdrawals, invited] = await Promise.all([
    playerRows(kv, [profile]),
    ledgerOf(kv, id, 100),
    footprintsOf(kv, id, 100),
    accountsOnIp(kv, profile.lastIp),
    kv.lrange(`dep:u:${id}`, -50),
    kv.lrange(`wd:u:${id}`, -50),
    referredBy(kv, id),
  ]);
  const others = await getProfiles(kv, sameIp.filter((x) => x !== id));
  const parse = <T>(rows: (string | null)[]) => rows.map((r) => (r ? (JSON.parse(r) as T) : null)).filter(Boolean);
  return ok({
    user: row,
    ledger,
    footprints,
    sameIp: others.map((o) => ({ userId: o.userId, username: o.username, status: o.status })),
    deposits: parse(await kv.mget(deposits.map((d) => `dep:r:${d}`))).reverse(),
    withdrawals: parse(await kv.mget(withdrawals.map((w) => `wd:r:${w}`))).reverse(),
    invited,
    agentDue: profile.role === 'agent' ? (Number(await kv.get(U.agentDue(id))) || 0) / 100 : 0,
  });
};

/** Players who joined with this player's invite code. */
const referredBy = async (kv: KV, id: string) => {
  const ids = await kv.lrange(`ref:inv:${id}`);
  return (await getProfiles(kv, ids)).map((p) => ({ userId: p.userId, username: p.username, createdAt: p.createdAt, status: p.status }));
};

const update = async (kv: KV, input: Record<string, unknown>): Promise<Result> => {
  const p = await getProfile(kv, String(input.id ?? ''));
  if (!p) return fail(404, 'Player not found');
  const next: UserProfile = { ...p };
  if (input.status === 'active' || input.status === 'blocked') {
    next.status = input.status;
    next.blockReason = input.status === 'blocked' ? text(input.blockReason, 140) : '';
  }
  if (input.role === 'player' || input.role === 'agent') next.role = input.role;
  if (input.agentRate !== undefined) {
    const rate = Number(input.agentRate);
    if (!(rate >= 0 && rate <= 10)) return fail(400, 'Commission must be between 0% and 10% of stakes');
    next.agentRate = Math.round(rate * 100) / 100;
  }
  if (input.note !== undefined) next.note = text(input.note, 500);
  await saveProfile(kv, next);
  if (next.status !== p.status) await track(kv, p.userId, p.username, next.status === 'blocked' ? 'blocked' : 'unblocked', next.blockReason || 'By admin');
  if (next.role !== p.role || next.agentRate !== p.agentRate) {
    await track(kv, p.userId, p.username, 'role', next.role === 'agent' ? `Agent · ${next.agentRate}% commission` : 'Player');
  }
  return ok({ user: next });
};

const adjust = async (kv: KV, input: Record<string, unknown>): Promise<Result> => {
  const p = await getProfile(kv, String(input.id ?? ''));
  if (!p) return fail(404, 'Player not found');
  const amount = Math.round(Number(input.amount) * 100) / 100;
  const note = text(input.note, 140);
  if (!amount || Math.abs(amount) > 1_000_000) return fail(400, 'Enter an amount, positive to add or negative to take away');
  if (!note) return fail(400, 'Add a reason; it is kept in the ledger');
  const balance = amount > 0 ? await credit(kv, p.userId, amount, 'adjust', 'admin', note) : await debit(kv, p.userId, -amount, 'adjust', 'admin', note);
  if (balance === null) return fail(409, `The wallet only has ৳${(await balanceOf(kv, p.userId)).toLocaleString()}`);
  await track(kv, p.userId, p.username, 'adjust', `${amount > 0 ? '+' : '-'}৳${Math.abs(amount)} · ${note}`);
  return ok({ balance });
};

const agents = async (kv: KV) => {
  const profiles = (await getProfiles(kv, await allUserIds(kv))).filter((p) => p.role === 'agent');
  const ids = profiles.map((p) => p.userId);
  const [vol, due, paid, players] = await Promise.all([
    kv.mget(ids.map(U.agentVolume)),
    kv.mget(ids.map(U.agentDue)),
    kv.mget(ids.map(U.agentPaid)),
    Promise.all(ids.map((id) => kv.lrange(`ref:inv:${id}`))),
  ]);
  return profiles.map((p, i) => ({
    ...p,
    players: players[i].length,
    volume: (Number(vol[i]) || 0) / 100,
    due: (Number(due[i]) || 0) / 100,
    paid: (Number(paid[i]) || 0) / 100,
  }));
};

const payAgent = async (kv: KV, input: Record<string, unknown>): Promise<Result> => {
  const p = await getProfile(kv, String(input.id ?? ''));
  if (!p || p.role !== 'agent') return fail(404, 'Agent not found');
  const due = Number(await kv.getdel(U.agentDue(p.userId))) || 0;
  if (due <= 0) return fail(409, 'No commission is due');
  const amount = due / 100;
  await kv.incrby(U.agentPaid(p.userId), due);
  const balance = await credit(kv, p.userId, amount, 'commission', 'agent', 'Agent commission');
  await track(kv, p.userId, p.username, 'adjust', `Commission paid ৳${amount}`);
  return ok({ paid: amount, balance });
};

const sinceToday = () => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

const overview = async (kv: KV) => {
  const rows = await list(kv);
  const today = sinceToday();
  const [volume, profit, betCount, online, feed, depIds, wdIds, money] = await Promise.all([
    kv.get('live:volume'),
    kv.get('live:profit'),
    kv.get('live:count'),
    kv.zcard('live:online'),
    footprintFeed(kv, 15),
    kv.lrange('dep:reqs', -200),
    kv.lrange('wd:reqs', -200),
    ledgerFeed(kv, 500),
  ]);
  const [deps, wds] = await Promise.all([kv.mget(depIds.map((d) => `dep:r:${d}`)), kv.mget(wdIds.map((w) => `wd:r:${w}`))]);
  const depRows = deps.filter(Boolean).map((r) => JSON.parse(r!) as { status: string; amount: number; credited: number; reviewedAt: string | null });
  const wdRows = wds.filter(Boolean).map((r) => JSON.parse(r!) as { status: string; amount: number; reviewedAt: string | null });
  const isToday = (iso: string | null) => !!iso && Date.parse(iso) >= today;
  return {
    users: {
      total: rows.length,
      newToday: rows.filter((r) => Date.parse(r.createdAt) >= today).length,
      activeToday: rows.filter((r) => Date.parse(r.lastSeenAt) >= today).length,
      online,
      blocked: rows.filter((r) => r.status === 'blocked').length,
      agents: rows.filter((r) => r.role === 'agent').length,
    },
    game: {
      volume: (Number(volume) || 0) / 100,
      houseProfit: (Number(profit) || 0) / 100,
      bets: Number(betCount) || 0,
    },
    money: {
      walletTotal: Math.round(rows.reduce((s, r) => s + r.balance, 0) * 100) / 100,
      depositsPending: depRows.filter((r) => r.status === 'pending').length,
      depositsPendingAmount: depRows.filter((r) => r.status === 'pending').reduce((s, r) => s + r.amount, 0),
      depositsToday: depRows.filter((r) => r.status === 'approved' && isToday(r.reviewedAt)).reduce((s, r) => s + r.credited, 0),
      withdrawalsPending: wdRows.filter((r) => r.status === 'pending').length,
      withdrawalsPendingAmount: wdRows.filter((r) => r.status === 'pending').reduce((s, r) => s + r.amount, 0),
      withdrawalsToday: wdRows.filter((r) => r.status === 'paid' && isToday(r.reviewedAt)).reduce((s, r) => s + r.amount, 0),
      bonusesToday: money.filter((e) => (e.type === 'referral' || e.type === 'commission') && e.at >= today).reduce((s, e) => s + e.amount, 0),
    },
    activity: feed,
  };
};

const risk = async (kv: KV) => {
  const rows = await list(kv);
  // Accounts sharing their last IP with another account
  const byIp = new Map<string, typeof rows>();
  rows.forEach((r) => r.lastIp && r.lastIp !== 'unknown' && byIp.set(r.lastIp, [...(byIp.get(r.lastIp) ?? []), r]));
  const sharedIps = [...byIp.entries()]
    .filter(([, users]) => users.length > 1)
    .map(([ip, users]) => ({ ip, users: users.map((u) => ({ userId: u.userId, username: u.username, status: u.status, referredBy: u.referredBy })) }))
    .sort((a, b) => b.users.length - a.users.length)
    .slice(0, 30);
  const pick = (r: (typeof rows)[number]) => ({
    userId: r.userId,
    username: r.username,
    status: r.status,
    balance: r.balance,
    net: r.net,
    staked: r.stats.staked,
    deposited: r.stats.deposited,
    withdrawn: r.stats.withdrawn,
    lastSeenAt: r.lastSeenAt,
  });
  return {
    topWinners: rows.filter((r) => r.net > 0).sort((a, b) => b.net - a.net).slice(0, 15).map(pick),
    // Asking for more than they ever put in, with little play
    withdrawHeavy: rows
      .filter((r) => r.stats.withdrawn > r.stats.deposited && r.stats.staked < r.stats.withdrawn)
      .sort((a, b) => b.stats.withdrawn - b.stats.deposited - (a.stats.withdrawn - a.stats.deposited))
      .slice(0, 15)
      .map(pick),
    bigBalances: rows.sort((a, b) => b.balance - a.balance).slice(0, 10).filter((r) => r.balance > 0).map(pick),
    blocked: rows.filter((r) => r.status === 'blocked').map((r) => ({ ...pick(r), blockReason: r.blockReason })),
    sharedIps,
  };
};

/** Shared by the Vercel Function below and server.ts. */
export async function handleUsers(
  method: string,
  action: string,
  input: Record<string, unknown>,
  adminKey?: string | null,
  meta: ClientMeta = { ip: '', country: '', device: '' }
): Promise<Result> {
  const { kv, kind } = getStore();
  try {
    if (action === 'ping' || action === 'wallet') {
      if (method !== 'POST') return fail(405, 'Use POST');
      if (storageProblem()) return fail(503, 'Accounts are not open yet. Please check back soon.');
      if (!(await authUser(kv, input.userId, input.secret))) return fail(403, 'Please log in again');
      return action === 'ping' ? ping(kv, input, meta) : wallet(kv, input.userId as string);
    }

    if (!isAdmin(adminKey)) return fail(401, adminDenied());
    const info = { storage: kind, storageProblem: storageProblem(), protected: adminProtected() };
    if (method === 'GET') {
      if (action === 'overview') return ok({ ...info, ...(await overview(kv)) });
      if (action === 'list') return ok({ ...info, users: await list(kv) });
      if (action === 'user') return userDetail(kv, String(input.id ?? ''));
      if (action === 'footprints') {
        const ledger = await ledgerFeed(kv, 300);
        const names = Object.fromEntries((await getProfiles(kv, [...new Set(ledger.map((e) => e.userId))])).map((p) => [p.userId, p.username]));
        return ok({ ...info, footprints: await footprintFeed(kv, 500), ledger, names });
      }
      if (action === 'agents') return ok({ ...info, agents: await agents(kv) });
      if (action === 'risk') return ok({ ...info, ...(await risk(kv)) });
    }
    if (method === 'POST') {
      if (storageProblem()) return fail(503, storageProblem()!);
      if (action === 'update') return update(kv, input);
      if (action === 'adjust') return adjust(kv, input);
      if (action === 'pay-agent') return payAgent(kv, input);
    }
    return fail(400, 'Unknown action');
  } catch (err) {
    console.error('[users]', err);
    return fail(500, 'Account service unavailable');
  }
}

const respond = async (request: Request, input: Record<string, unknown>) => {
  const url = new URL(request.url);
  const r = await handleUsers(request.method, url.searchParams.get('action') || '', input, request.headers.get('x-admin-key'), metaFrom((n) => request.headers.get(n)));
  return Response.json(r.body, { status: r.status, headers: { 'Cache-Control': 'no-store' } });
};

export function GET(request: Request) {
  return respond(request, Object.fromEntries(new URL(request.url).searchParams));
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  return respond(request, body && typeof body === 'object' ? body : {});
}
