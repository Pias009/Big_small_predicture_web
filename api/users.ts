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
 *   GET  ?action=agents            agents with login, domain, players, net loss and commission
 *   GET  ?action=risk              winners, shared IPs, blocked accounts, big balances
 *   POST ?action=update   { id, status?, blockReason?, role?, agentRate?, note? }
 *   POST ?action=adjust   { id, amount, note }   credit (+) or debit (-) the wallet
 *   POST ?action=pay-agent { id }               move an agent's due commission into their wallet
 */
import { adminProtected, getStore, metaFrom, storageProblem, type ClientMeta, type KV } from './_store.js';
import { authorizeAdmin, type AdminSectionId } from './_adminAuth.js';
import { authUser, balanceOf, balancesOf, credit, debit, ledgerFeed, ledgerOf } from './_wallet.js';
import { getAccounts } from './_agents.js';
import { inviteCodeOf } from './referral.js';
import {
  accountsOnIp,
  agentPlayersOf,
  allUserIds,
  checkPlayerPw,
  findPlayerAuth,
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
    profile.role === 'agent'
      ? agentPlayersOf(kv, id).then((ps) => ps.map((p) => ({ userId: p.userId, username: p.username, createdAt: p.createdAt, status: p.status })))
      : referredBy(kv, id),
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
    if (!(rate >= 0 && rate <= 100)) return fail(400, 'Commission must be between 0% and 100% of net loss');
    next.agentRate = Math.round(rate * 100) / 100;
  }
  if (input.note !== undefined) next.note = text(input.note, 500);
  await saveProfile(kv, next);
  if (next.status !== p.status) await track(kv, p.userId, p.username, next.status === 'blocked' ? 'blocked' : 'unblocked', next.blockReason || 'By admin');
  if (next.role !== p.role || next.agentRate !== p.agentRate) {
    await track(kv, p.userId, p.username, 'role', next.role === 'agent' ? `Agent · ${next.agentRate}% of net loss` : 'Player');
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
  const [vol, loss, due, paid, players, accounts, codes, balances] = await Promise.all([
    kv.mget(ids.map(U.agentVolume)),
    kv.mget(ids.map(U.agentLoss)),
    kv.mget(ids.map(U.agentDue)),
    kv.mget(ids.map(U.agentPaid)),
    Promise.all(ids.map((id) => agentPlayersOf(kv, id))),
    getAccounts(kv, ids),
    Promise.all(ids.map((id) => inviteCodeOf(kv, id))),
    balancesOf(kv, ids),
  ]);
  return profiles.map((p, i) => {
    const lossVal = (Number(loss[i]) || 0) / 100;
    const dueVal = (Number(due[i]) || 0) / 100;
    const paidVal = (Number(paid[i]) || 0) / 100;
    const commissionEarned = Math.round((dueVal + paidVal) * 100) / 100;
    const adminProfit = Math.round((lossVal - commissionEarned) * 100) / 100;
    return {
      ...p,
      email: accounts[i]?.email ?? '',
      domain: accounts[i]?.domain ?? '',
      code: codes[i],
      balance: balances[i] ?? 0,
      players: players[i].length,
      volume: (Number(vol[i]) || 0) / 100,
      loss: lossVal,
      due: dueVal,
      paid: paidVal,
      commissionEarned,
      adminProfit,
    };
  });
};

const payAgent = async (kv: KV, input: Record<string, unknown>): Promise<Result> => {
  const p = await getProfile(kv, String(input.id ?? ''));
  if (!p || p.role !== 'agent') return fail(404, 'Agent not found');
  // Take only what is owed now; bets settling meanwhile keep adding to the balance, and a negative
  // balance (players ahead) carries over until their losses cover it
  const due = Number(await kv.get(U.agentDue(p.userId))) || 0;
  if (due <= 0) return fail(409, 'No commission is due');
  await kv.incrby(U.agentDue(p.userId), -due);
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

const sinceMonth = () => {
  const d = new Date();
  d.setDate(1);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

const overview = async (kv: KV) => {
  const rows = await list(kv);
  const today = sinceToday();
  const startOfMonth = sinceMonth();
  const todayKey = new Date().toISOString().slice(0, 10);
  const monthKey = new Date().toISOString().slice(0, 7);

  const agentIds = rows.filter((r) => r.role === 'agent').map((r) => r.userId);
  const [
    volume,
    profit,
    betCount,
    online,
    feed,
    depIds,
    wdIds,
    money,
    profitTodayCents,
    profitMonthCents,
    volumeTodayCents,
    volumeMonthCents,
    betsTodayCount,
    commTodayCents,
    commMonthCents,
    agentDuesRaw,
    agentPaidsRaw,
    agentLossesRaw,
    ...audits
  ] = await Promise.all([
    kv.get('live:volume'),
    kv.get('live:profit'),
    kv.get('live:count'),
    kv.zcard('live:online'),
    footprintFeed(kv, 20),
    kv.lrange('dep:reqs', 0, -1),
    kv.lrange('wd:reqs', 0, -1),
    ledgerFeed(kv, 1000),
    kv.get(`live:profit:day:${todayKey}`),
    kv.get(`live:profit:month:${monthKey}`),
    kv.get(`live:volume:day:${todayKey}`),
    kv.get(`live:volume:month:${monthKey}`),
    kv.get(`live:count:day:${todayKey}`),
    kv.get(`live:agent_comm:day:${todayKey}`),
    kv.get(`live:agent_comm:month:${monthKey}`),
    agentIds.length ? kv.mget(agentIds.map(U.agentDue)) : Promise.resolve([]),
    agentIds.length ? kv.mget(agentIds.map(U.agentPaid)) : Promise.resolve([]),
    agentIds.length ? kv.mget(agentIds.map(U.agentLoss)) : Promise.resolve([]),
    ...[30, 60, 180, 300].map((i) => kv.lrange(`live:audit:${i}`, 0, 50)),
  ]);

  const [deps, wds] = await Promise.all([
    depIds.length ? kv.mget(depIds.map((d) => `dep:r:${d}`)) : Promise.resolve([]),
    wdIds.length ? kv.mget(wdIds.map((w) => `wd:r:${w}`)) : Promise.resolve([]),
  ]);

  const depRows = deps.filter(Boolean).map((r) => {
    try {
      return JSON.parse(r!) as { status: string; amount: number; credited: number; reviewedAt: string | null; createdAt: string };
    } catch {
      return null;
    }
  }).filter(Boolean) as { status: string; amount: number; credited: number; reviewedAt: string | null; createdAt: string }[];

  const wdRows = wds.filter(Boolean).map((r) => {
    try {
      return JSON.parse(r!) as { status: string; amount: number; userRole?: string; reviewedAt: string | null; createdAt: string };
    } catch {
      return null;
    }
  }).filter(Boolean) as { status: string; amount: number; userRole?: string; reviewedAt: string | null; createdAt: string }[];

  const isToday = (iso: string | null) => !!iso && Date.parse(iso) >= today;
  const isMonth = (iso: string | null) => !!iso && Date.parse(iso) >= startOfMonth;

  const approvedDeps = depRows.filter((r) => r.status === 'approved');
  const paidWds = wdRows.filter((r) => r.status === 'paid');

  const depositsPending = depRows.filter((r) => r.status === 'pending').length;
  const depositsPendingAmount = depRows.filter((r) => r.status === 'pending').reduce((s, r) => s + r.amount, 0);
  const depositsToday = approvedDeps.filter((r) => isToday(r.reviewedAt)).reduce((s, r) => s + (r.credited || r.amount), 0);
  const depositsAcceptedCountToday = approvedDeps.filter((r) => isToday(r.reviewedAt)).length;
  const depositsMonth = approvedDeps.filter((r) => isMonth(r.reviewedAt)).reduce((s, r) => s + (r.credited || r.amount), 0);
  const depositsAllTime = approvedDeps.reduce((s, r) => s + (r.credited || r.amount), 0);
  const depositsAcceptedCountTotal = approvedDeps.length;

  const withdrawalsPending = wdRows.filter((r) => r.status === 'pending').length;
  const withdrawalsPendingAmount = wdRows.filter((r) => r.status === 'pending').reduce((s, r) => s + r.amount, 0);
  const agentPayoutsPending = wdRows.filter((r) => r.status === 'pending' && r.userRole === 'agent').length;
  const agentPayoutsPendingAmount = wdRows.filter((r) => r.status === 'pending' && r.userRole === 'agent').reduce((s, r) => s + r.amount, 0);
  const withdrawalsToday = paidWds.filter((r) => isToday(r.reviewedAt)).reduce((s, r) => s + r.amount, 0);
  const withdrawalsAcceptedCountToday = paidWds.filter((r) => isToday(r.reviewedAt)).length;
  const withdrawalsMonth = paidWds.filter((r) => isMonth(r.reviewedAt)).reduce((s, r) => s + r.amount, 0);
  const withdrawalsAllTime = paidWds.reduce((s, r) => s + r.amount, 0);
  const withdrawalsAcceptedCountTotal = paidWds.length;

  // Affiliate & Commissions
  const isBonusType = (t: string) => t === 'referral' || t === 'commission' || t === 'referral_deposit_bonus' || t === 'referral_deposit_commission';
  const isReferralType = (t: string) => t === 'referral' || t === 'referral_deposit_bonus';
  const isCommissionType = (t: string) => t === 'commission' || t === 'referral_deposit_commission';

  const bonusesToday = money.filter((e) => isBonusType(e.type) && e.at >= today).reduce((s, e) => s + e.amount, 0);
  const bonusesMonth = money.filter((e) => isBonusType(e.type) && e.at >= startOfMonth).reduce((s, e) => s + e.amount, 0);
  const bonusesTotal = money.filter((e) => isBonusType(e.type)).reduce((s, e) => s + e.amount, 0);

  const referralsToday = money.filter((e) => isReferralType(e.type) && e.at >= today).reduce((s, e) => s + e.amount, 0);
  const commissionsToday = money.filter((e) => isCommissionType(e.type) && e.at >= today).reduce((s, e) => s + e.amount, 0);

  // Audit Records & House Profit
  interface AuditRowLite { roundId: string; interval: number; startMs: number; pool: number; profit: number; bets: number; }
  const allAuditRows = audits.flat().map((r) => {
    try { return JSON.parse(r) as AuditRowLite; } catch { return null; }
  }).filter((x): x is AuditRowLite => !!x);

  const todayAudits = allAuditRows.filter((r) => r.startMs >= today);
  const monthAudits = allAuditRows.filter((r) => r.startMs >= startOfMonth);

  const auditTodayProfit = todayAudits.reduce((s, r) => s + (r.profit || 0), 0);
  const auditMonthProfit = monthAudits.reduce((s, r) => s + (r.profit || 0), 0);
  const auditTodayVolume = todayAudits.reduce((s, r) => s + (r.pool || 0), 0);
  const auditMonthVolume = monthAudits.reduce((s, r) => s + (r.pool || 0), 0);
  const auditTodayBets = todayAudits.reduce((s, r) => s + (r.bets || 0), 0);

  const allTimeProfit = (Number(profit) || 0) / 100;
  const allTimeVolume = (Number(volume) || 0) / 100;
  const allTimeBets = Number(betCount) || 0;

  const houseProfitToday = profitTodayCents != null ? (Number(profitTodayCents) || 0) / 100 : (auditTodayProfit !== 0 ? auditTodayProfit : allTimeProfit);
  const houseProfitMonth = profitMonthCents != null ? (Number(profitMonthCents) || 0) / 100 : (auditMonthProfit !== 0 ? auditMonthProfit : allTimeProfit);
  const volumeToday = volumeTodayCents != null ? (Number(volumeTodayCents) || 0) / 100 : (auditTodayVolume > 0 ? auditTodayVolume : allTimeVolume);
  const volumeMonth = volumeMonthCents != null ? (Number(volumeMonthCents) || 0) / 100 : (auditMonthVolume > 0 ? auditMonthVolume : allTimeVolume);
  const betsToday = betsTodayCount != null ? Number(betsTodayCount) : (auditTodayBets > 0 ? auditTodayBets : allTimeBets);

  // Overall User Losses, Agent Commissions & Admin Net Profit
  const agentCommissionDue = Math.round(agentDuesRaw.reduce((s, v) => s + (Number(v) || 0), 0)) / 100;
  const agentCommissionPaid = Math.round(agentPaidsRaw.reduce((s, v) => s + (Number(v) || 0), 0)) / 100;
  const agentPlayersNetLoss = Math.round(agentLossesRaw.reduce((s, v) => s + (Number(v) || 0), 0)) / 100;
  const agentCommissionTotal = Math.round((agentCommissionDue + agentCommissionPaid) * 100) / 100;
  const agentCommissionToday = (Number(commTodayCents) || 0) / 100;
  const agentCommissionMonth = (Number(commMonthCents) || 0) / 100;
  const adminNetProfit = Math.round((allTimeProfit - agentCommissionTotal) * 100) / 100;
  const adminNetProfitToday = Math.round((houseProfitToday - agentCommissionToday) * 100) / 100;
  const adminNetProfitMonth = Math.round((houseProfitMonth - agentCommissionMonth) * 100) / 100;

  // Live active round running profit estimation across active tables
  let liveBoardRunningProfit = 0;
  for (const interval of [30, 60, 180, 300]) {
    const pId = `${interval}-${Math.floor(Date.now() / (interval * 1000)) * (interval * 1000)}`;
    const bRaw = await kv.get(`live:board:${pId}`);
    if (bRaw) {
      try {
        const b = JSON.parse(bRaw);
        if (b.totals?.amount) {
          liveBoardRunningProfit += Math.round(b.totals.amount * 0.6);
        }
      } catch {}
    }
  }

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
      volume: allTimeVolume,
      volumeToday,
      volumeMonth,
      houseProfit: allTimeProfit,
      houseProfitToday,
      houseProfitMonth,
      adminNetProfit,
      adminNetProfitToday,
      adminNetProfitMonth,
      agentCommissionTotal,
      agentCommissionToday,
      agentCommissionMonth,
      agentCommissionDue,
      agentCommissionPaid,
      agentPlayersNetLoss,
      liveBoardRunningProfit,
      bets: allTimeBets,
      betsToday,
    },
    money: {
      walletTotal: Math.round(rows.reduce((s, r) => s + r.balance, 0) * 100) / 100,
      depositsPending,
      depositsPendingAmount,
      depositsToday,
      depositsMonth,
      depositsAllTime,
      depositsAcceptedCountToday,
      depositsAcceptedCountTotal,
      withdrawalsPending,
      withdrawalsPendingAmount,
      agentPayoutsPending,
      agentPayoutsPendingAmount,
      withdrawalsToday,
      withdrawalsMonth,
      withdrawalsAllTime,
      withdrawalsAcceptedCountToday,
      withdrawalsAcceptedCountTotal,
      bonusesToday,
      bonusesMonth,
      bonusesTotal,
      referralsToday,
      commissionsToday,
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

const playerLogin = async (kv: KV, input: Record<string, unknown>): Promise<Result> => {
  const method = input.method === 'email' ? 'email' : 'phone';
  const identifier = String(input.identifier ?? '').trim();
  const password = typeof input.password === 'string' ? input.password : '';
  if (!identifier || !password) return fail(400, 'Enter your account and password');
  const rec = await findPlayerAuth(kv, method, method === 'email' ? identifier.toLowerCase() : identifier);
  if (!rec || !checkPlayerPw(rec, password)) return fail(401, 'Incorrect account or password');
  const [profile, code] = await Promise.all([getProfile(kv, rec.userId), inviteCodeOf(kv, rec.userId)]);
  if (profile?.status === 'blocked') return fail(403, profile.blockReason ? `Account suspended: ${profile.blockReason}` : 'Your account is suspended');
  return ok({
    userId: rec.userId,
    username: profile?.username ?? rec.username,
    method: rec.method,
    phone: rec.phone,
    email: rec.email,
    secret: rec.secret,
    code: code ?? undefined,
    createdAt: rec.createdAt,
  });
};

const checkIdentifier = async (kv: KV, input: Record<string, unknown>): Promise<Result> => {
  const method = input.method === 'email' ? 'email' : 'phone';
  const identifier = String(input.identifier ?? '').trim();
  if (!identifier) return ok({ exists: false });
  const rec = await findPlayerAuth(kv, method, method === 'email' ? identifier.toLowerCase() : identifier);
  return ok({ exists: !!rec });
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
    if (method === 'POST' && action === 'player-login') return playerLogin(kv, input);
    if (method === 'POST' && action === 'check-identifier') return checkIdentifier(kv, input);

    if (action === 'ping' || action === 'wallet') {
      if (method !== 'POST') return fail(405, 'Use POST');
      if (!(await authUser(kv, input.userId, input.secret))) return fail(403, 'Please log in again');
      return action === 'ping' ? ping(kv, input, meta) : wallet(kv, input.userId as string);
    }

    const sectionMap: Record<string, AdminSectionId[]> = {
      overview: ['overview'],
      list: ['users'],
      user: ['users', 'risk', 'requests', 'footprints', 'agents', 'overview'],
      footprints: ['footprints'],
      agents: ['agents'],
      risk: ['risk'],
      update: ['users', 'agents'],
      adjust: ['users'],
      'pay-agent': ['agents'],
    };
    const required = sectionMap[action];
    if (!required) return fail(400, 'Unknown action');
    const auth = await authorizeAdmin(kv, adminKey, required);
    if (!auth.ok) return fail(auth.status, auth.error);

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
