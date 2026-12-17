/**
 * /api/agent — full Agent Control Panel & admin agent setup:
 *
 * Public:
 *   GET  ?action=domain&host=HOST                  { code, agent } of the agent who owns this domain
 *
 * Agent (authenticated via session `token`):
 *   POST ?action=login                             { email|loginId, password }
 *   POST ?action=me                                { token }
 *   POST ?action=withdraw                          { token, method, account, amount, note? }  (send agent payout request to admin)
 *   POST ?action=change-password                   { token, currentPassword, newPassword }
 *   POST ?action=register-player                   { token, method, countryCode?, phone?, email?, username, password, note? }
 *   POST ?action=player-detail                     { token, playerId }
 *   POST ?action=player-status                     { token, playerId, status, blockReason? }
 *   POST ?action=player-note                       { token, playerId, note }
 *   POST ?action=reset-player-password             { token, playerId, password }
 *   POST ?action=transactions                      { token }
 *   POST ?action=game-history                      { token, playerId?, interval? }
 *   POST ?action=history                           { token }
 *   POST ?action=logout                            { token }
 *
 * Admin (header x-admin-key with 'agents' permission):
 *   POST ?action=create                            { email, password, username, domain?, rate? }
 *   POST ?action=edit                              { id, email?, password?, username?, domain?, rate? }
 */
import { randomBytes } from 'node:crypto';
import { getStore, metaFrom, type ClientMeta, type KV } from './_store.js';
import { authorizeAdmin } from './_adminAuth.js';
import { myRequests, myWithdrawals, requestWithdrawal, WITHDRAW_LIMITS } from './deposit.js';
import { balanceOf, balancesOf, credit, hashSecret, ledgerOf } from './_wallet.js';
import {
  A,
  accountByLogin,
  checkPassword,
  claimDomain,
  claimEmail,
  endSession,
  FAILED_LOGIN_WINDOW_SECONDS,
  getAccount,
  maskEmail,
  MAX_FAILED_LOGINS,
  normDomain,
  normEmail,
  passwordProblem,
  saveAccount,
  sessionAccount,
  startSession,
  withPassword,
  agentIdForDomain,
  type AgentAccount,
} from './_agents.js';
import {
  agentIdOf,
  agentPlayersOf,
  createPlayerAuth,
  DEFAULT_AGENT_RATE,
  findPlayerAuth,
  footprintsOf,
  getProfile,
  getProfiles,
  playerBetsOf,
  savePlayerAuth,
  saveProfile,
  statsOf,
  track,
  U,
  type Footprint,
  type PlayerBetRecord,
  type UserProfile,
} from './_users.js';
import { inviteCodeOf, registerAgentMember, registerPlayerMember, readReferralConfig } from './referral.js';
import { settleOpenRounds } from './live.js';
import { payoutFor } from '../src/live/board.js';
import type { BetPick } from '../src/types/game.js';

type Result = { status: number; body: unknown };
const ok = (body: unknown): Result => ({ status: 200, body });
const fail = (status: number, error: string): Result => ({ status, body: { error } });

const text = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);
const cents = (v: string | null) => (Number(v) || 0) / 100;

const parseRate = (v: unknown): number | null => {
  const r = Number(v);
  return v !== '' && v !== null && Number.isFinite(r) && r >= 0 && r <= 100 ? Math.round(r * 100) / 100 : null;
};

const maskContact = (method: 'phone' | 'email', id: string) => {
  if (method === 'phone') return id.length > 7 ? `${id.slice(0, 6)}****${id.slice(-3)}` : id;
  return maskEmail(id);
};

/* ------------------------------------------------------------------ helpers */

const resolveGameHistoryForPlayers = async (
  kv: KV,
  players: UserProfile[],
  filterInterval?: number,
  perPlayerLimit = 60
) => {
  const rawLists = await Promise.all(players.map((p) => playerBetsOf(kv, p.userId, perPlayerLimit)));
  const allBets: PlayerBetRecord[] = rawLists.flat();

  // Fallback: reconstruct from wallet bet ledger if usr:bets has fewer records for older players
  const seenIds = new Set(allBets.map((b) => `${b.userId}:${b.roundId}:${b.choice}:${b.at}`));
  const ledgers = await Promise.all(players.map((p) => ledgerOf(kv, p.userId, 50)));
  players.forEach((p, idx) => {
    for (const entry of ledgers[idx]) {
      if (entry.type !== 'bet' || !entry.ref) continue;
      const [intPart] = entry.ref.split('-');
      const interval = Number(intPart) || 30;
      const choice = entry.note || 'BIG';
      const sig = `${p.userId}:${entry.ref}:${choice}:${entry.at}`;
      // Skip if a structured bet record exists around the same second
      const hasClose = allBets.some(
        (b) => b.userId === p.userId && b.roundId === entry.ref && b.choice === choice && Math.abs(b.at - entry.at) < 3000
      );
      if (hasClose || seenIds.has(sig)) continue;
      allBets.push({
        id: entry.id,
        userId: p.userId,
        username: p.username,
        interval,
        roundId: entry.ref,
        choice,
        amount: Math.abs(entry.amount),
        at: entry.at,
      });
    }
  });

  const filtered = filterInterval ? allBets.filter((b) => b.interval === filterInterval) : allBets;
  const roundIds = [...new Set(filtered.map((b) => b.roundId))];
  const [digitsRaw, settledRaw] = await Promise.all([
    roundIds.length ? kv.mget(roundIds.map((r) => `live:digit:${r}`)) : Promise.resolve([]),
    roundIds.length ? kv.mget(roundIds.map((r) => `live:settled:${r}`)) : Promise.resolve([]),
  ]);
  const digitMap = new Map<string, number | null>();
  const settledMap = new Map<string, boolean>();
  roundIds.forEach((r, i) => {
    const d = digitsRaw[i];
    digitMap.set(r, d !== null && d !== undefined && d !== '' && !Number.isNaN(Number(d)) ? Number(d) : null);
    settledMap.set(r, !!settledRaw[i]);
  });

  return filtered
    .map((b) => {
      const digit = digitMap.get(b.roundId) ?? null;
      const isSettled = settledMap.get(b.roundId) || digit !== null;
      const payout = digit !== null ? payoutFor([{ choice: b.choice as BetPick, amount: b.amount }], digit) : 0;
      const status: 'won' | 'lost' | 'pending' = !isSettled ? 'pending' : payout > 0 ? 'won' : 'lost';
      const net = status === 'pending' ? 0 : Math.round((payout - b.amount) * 100) / 100;
      return {
        id: b.id,
        userId: b.userId,
        username: b.username,
        interval: b.interval,
        roundId: b.roundId,
        choice: b.choice,
        amount: b.amount,
        digit,
        payout,
        net,
        status,
        at: b.at,
      };
    })
    .sort((a, b) => b.at - a.at)
    .slice(0, 300);
};

/* ------------------------------------------------------------------ dashboard */

/** What an agent sees on their control panel. */
const dashboard = async (kv: KV, account: AgentAccount, profile: UserProfile) => {
  const id = account.userId;
  const [code, balance, ledger, withdrawals, vol, loss, due, paid, players] = await Promise.all([
    inviteCodeOf(kv, id),
    balanceOf(kv, id),
    ledgerOf(kv, id, 60),
    myWithdrawals(kv, id, 30),
    kv.get(U.agentVolume(id)),
    kv.get(U.agentLoss(id)),
    kv.get(U.agentDue(id)),
    kv.get(U.agentPaid(id)),
    agentPlayersOf(kv, id),
  ]);
  const playerIds = players.map((p) => p.userId);
  const [stats, balances, depLists, wdLists, fpLists] = await Promise.all([
    statsOf(kv, playerIds),
    balancesOf(kv, playerIds),
    Promise.all(playerIds.map((pid) => myRequests(kv, pid, 20))),
    Promise.all(playerIds.map((pid) => myWithdrawals(kv, pid, 20))),
    Promise.all(playerIds.slice(0, 80).map((pid) => footprintsOf(kv, pid, 15))),
  ]);

  const inviters = new Map(
    (await getProfiles(kv, [...new Set(players.map((p) => p.referredBy).filter((x): x is string => !!x && x !== id))])).map((p) => [
      p.userId,
      p.username,
    ])
  );

  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const todayMs = todayStart.getTime();

  const allDeps = depLists.flat();
  const allWds = wdLists.flat();
  const approvedDeps = allDeps.filter((d) => d.status === 'approved');
  const paidWds = allWds.filter((w) => w.status === 'paid');

  const recentActivity: Footprint[] = fpLists
    .flat()
    .sort((a, b) => b.at - a.at)
    .slice(0, 40);

  const dueVal = cents(due);
  const paidVal = cents(paid);
  const lossVal = cents(loss);
  const commissionEarned = Math.round((dueVal + paidVal) * 100) / 100;
  const adminProfit = Math.round((lossVal - commissionEarned) * 100) / 100;
  const stakedTotal = Math.round(stats.reduce((s, st) => s + st.staked, 0) * 100) / 100;
  const wonTotal = Math.round(stats.reduce((s, st) => s + st.won, 0) * 100) / 100;
  const pendingAgentWithdrawals = withdrawals.filter((w) => w.status === 'pending');

  return {
    agent: {
      userId: id,
      username: profile.username,
      email: account.email,
      domain: account.domain,
      rate: profile.agentRate,
      status: profile.status,
      createdAt: account.createdAt,
    },
    code,
    balance,
    ledger,
    withdrawals: withdrawals.map(({ id: wid, method, account: to, amount, status, payoutTrx, note, createdAt }) => ({
      id: wid,
      method,
      account: to,
      amount,
      status,
      payoutTrx,
      note,
      createdAt,
    })),
    withdrawLimits: WITHDRAW_LIMITS,
    totals: {
      players: players.length,
      activePlayers: players.filter((p) => p.status === 'active').length,
      blockedPlayers: players.filter((p) => p.status === 'blocked').length,
      volume: cents(vol),
      stakedTotal,
      wonTotal,
      loss: lossVal,
      due: dueVal,
      paid: paidVal,
      commissionEarned,
      adminProfit,
      pendingPayoutCount: pendingAgentWithdrawals.length,
      pendingPayoutAmount: Math.round(pendingAgentWithdrawals.reduce((s, w) => s + w.amount, 0) * 100) / 100,
      depositedTotal: Math.round(stats.reduce((s, st) => s + st.deposited, 0) * 100) / 100,
      withdrawnTotal: Math.round(stats.reduce((s, st) => s + st.withdrawn, 0) * 100) / 100,
      depositedToday: Math.round(
        approvedDeps.filter((d) => Date.parse(d.reviewedAt || d.createdAt) >= todayMs).reduce((s, d) => s + (d.credited || d.amount), 0) * 100
      ) / 100,
      withdrawnToday: Math.round(
        paidWds.filter((w) => Date.parse(w.reviewedAt || w.createdAt) >= todayMs).reduce((s, w) => s + w.amount, 0) * 100
      ) / 100,
      pendingDeposits: allDeps.filter((d) => d.status === 'pending').length,
      pendingWithdrawals: allWds.filter((w) => w.status === 'pending').length,
    },
    players: players
      .map((p, i) => ({
        userId: p.userId,
        username: p.username,
        contact: p.contact,
        joinedAt: p.createdAt,
        lastSeenAt: p.lastSeenAt,
        lastIp: p.lastIp,
        lastDevice: p.lastDevice,
        status: p.status,
        blockReason: p.blockReason,
        note: p.note,
        /** Who invited them, when it wasn't the agent directly. */
        via: p.referredBy && p.referredBy !== id ? inviters.get(p.referredBy) ?? null : null,
        balance: balances[i] ?? 0,
        bets: stats[i].bets,
        staked: stats[i].staked,
        won: stats[i].won,
        loss: Math.round((stats[i].staked - stats[i].won) * 100) / 100,
        deposited: stats[i].deposited,
        withdrawn: stats[i].withdrawn,
      }))
      .sort((a, b) => b.joinedAt.localeCompare(a.joinedAt))
      .slice(0, 500),
    recentActivity,
  };
};

const login = async (kv: KV, input: Record<string, unknown>): Promise<Result> => {
  const rawLogin = String(input.email ?? input.loginId ?? '').trim();
  const password = typeof input.password === 'string' ? input.password : '';
  if (!rawLogin || !password) return fail(400, 'Enter your email/ID and password');
  const rateKey = rawLogin.toLowerCase().slice(0, 120);
  const failed = Number(await kv.get(A.failedLogins(rateKey))) || 0;
  if (failed >= MAX_FAILED_LOGINS) return fail(429, 'Too many attempts. Try again in 15 minutes.');

  const account = await accountByLogin(kv, rawLogin);
  const profile = account ? await getProfile(kv, account.userId) : null;
  if (!account || !profile || profile.role !== 'agent' || !checkPassword(account, password)) {
    const n = await kv.incrbyGet(A.failedLogins(rateKey), 1);
    if (n === 1) await kv.expire(A.failedLogins(rateKey), FAILED_LOGIN_WINDOW_SECONDS);
    return fail(401, 'Wrong login ID/email or password');
  }
  if (profile.status === 'blocked') return fail(403, 'This agent account is suspended');
  await kv.del(A.failedLogins(rateKey));
  const token = await startSession(kv, account.userId);
  await track(kv, account.userId, profile.username, 'login', 'Agent panel');
  return ok({ token, ...(await dashboard(kv, account, profile)) });
};

/** The signed-in agent, or the error to send back. */
const signedIn = async (kv: KV, token: unknown): Promise<{ account: AgentAccount; profile: UserProfile } | Result> => {
  const account = await sessionAccount(kv, token);
  const profile = account ? await getProfile(kv, account.userId) : null;
  if (!account || !profile || profile.role !== 'agent') return fail(401, 'Please sign in again');
  if (profile.status === 'blocked') return fail(403, 'This agent account is suspended');
  return { account, profile };
};

const me = async (kv: KV, input: Record<string, unknown>): Promise<Result> => {
  const s = await signedIn(kv, input.token);
  if ('status' in s) return s;
  return ok(await dashboard(kv, s.account, s.profile));
};

/** Send an agent payout request to the admin's withdrawal queue (uses wallet + any positive commission due). */
const withdraw = async (kv: KV, input: Record<string, unknown>, meta: ClientMeta): Promise<Result> => {
  const s = await signedIn(kv, input.token);
  if ('status' in s) return s;

  const amount = Number(input.amount);
  if (!Number.isInteger(amount) || amount < WITHDRAW_LIMITS.min || amount > WITHDRAW_LIMITS.max) {
    return fail(400, `Payout must be a whole amount between ৳${WITHDRAW_LIMITS.min.toLocaleString()} and ৳${WITHDRAW_LIMITS.max.toLocaleString()}`);
  }

  const walletBal = await balanceOf(kv, s.account.userId);
  const dueCents = Math.max(0, Number(await kv.get(U.agentDue(s.account.userId))) || 0);
  const totalAvailable = Math.round((walletBal + dueCents / 100) * 100) / 100;
  if (amount > totalAvailable) {
    return fail(409, `Insufficient available payout balance (wallet + commission due: ৳${totalAvailable.toLocaleString()})`);
  }

  // If wallet doesn't cover the full payout, claim the needed portion from commission due into the wallet first
  let claimedCents = 0;
  if (amount > walletBal && dueCents > 0) {
    const neededCents = Math.min(dueCents, Math.round((amount - walletBal) * 100));
    if (neededCents > 0) {
      await kv.incrby(U.agentDue(s.account.userId), -neededCents);
      await kv.incrby(U.agentPaid(s.account.userId), neededCents);
      await credit(kv, s.account.userId, neededCents / 100, 'commission', 'agent', 'Commission claimed for payout request');
      claimedCents = neededCents;
    }
  }

  const r = await requestWithdrawal(
    kv,
    {
      userId: s.account.userId,
      username: s.profile.username,
      userRole: 'agent',
      method: input.method,
      account: input.account,
      amount,
      note: input.note,
    },
    meta
  );
  if (r.status !== 200) {
    // Roll back commission claim if requestWithdrawal validation failed (e.g. invalid phone/address or max pending)
    if (claimedCents > 0) {
      await kv.incrby(U.agentDue(s.account.userId), claimedCents);
      await kv.incrby(U.agentPaid(s.account.userId), -claimedCents);
      const { debit } = await import('./_wallet.js');
      await debit(kv, s.account.userId, claimedCents / 100, 'adjust', 'agent', 'Reverted commission claim');
    }
    return r;
  }
  return ok(await dashboard(kv, s.account, s.profile));
};

const changePassword = async (kv: KV, input: Record<string, unknown>): Promise<Result> => {
  const s = await signedIn(kv, input.token);
  if ('status' in s) return s;
  const current = typeof input.currentPassword === 'string' ? input.currentPassword : '';
  const nextPw = input.newPassword;
  if (!checkPassword(s.account, current)) return fail(401, 'Current password is incorrect');
  const pwErr = passwordProblem(nextPw);
  if (pwErr) return fail(400, pwErr);
  const updated = withPassword(
    {
      userId: s.account.userId,
      email: s.account.email,
      username: s.account.username,
      domain: s.account.domain,
      createdAt: s.account.createdAt,
    },
    nextPw as string
  );
  await saveAccount(kv, updated);
  const token = await startSession(kv, s.account.userId);
  return ok({ token, dashboard: await dashboard(kv, updated, s.profile) });
};

/* ------------------------------------------------------------------ agent player management */

const assertAgentPlayer = async (kv: KV, agentId: string, playerId: string): Promise<UserProfile | Result> => {
  if (!playerId) return fail(400, 'Missing playerId');
  const player = await getProfile(kv, playerId);
  if (!player || agentIdOf(player) !== agentId) return fail(404, 'Player not found in your network');
  return player;
};

const registerPlayer = async (kv: KV, input: Record<string, unknown>, meta: ClientMeta): Promise<Result> => {
  const s = await signedIn(kv, input.token);
  if ('status' in s) return s;

  const method = input.method === 'email' ? 'email' : 'phone';
  const username = text(input.username, 24);
  const password = typeof input.password === 'string' ? input.password : '';
  const note = text(input.note, 200);

  if (!username || username.length < 2) return fail(400, 'Enter a username (at least 2 characters)');
  if (password.length < 6 || password.length > 64) return fail(400, 'Password must be 6 to 64 characters');

  let identifier = '';
  if (method === 'phone') {
    const cc = String(input.countryCode || '+880').trim();
    const digits = String(input.phone ?? '').replace(/\D/g, '').replace(/^0+/, '');
    if (!/^\d{6,15}$/.test(digits)) return fail(400, 'Enter a valid phone number');
    identifier = `${cc}${digits}`;
  } else {
    const email = normEmail(input.email);
    if (!email) return fail(400, 'Enter a valid email address');
    identifier = email;
  }

  if (await findPlayerAuth(kv, method, identifier)) {
    return fail(409, `An account with this ${method} already exists`);
  }

  const userId = `acct-${randomBytes(8).toString('hex')}`;
  const secret = randomBytes(24).toString('hex');
  const contact = maskContact(method, identifier);
  const now = new Date().toISOString();

  await kv.set(`wal:s:${userId}`, hashSecret(secret));
  const authRec = createPlayerAuth(
    {
      userId,
      username,
      method,
      ...(method === 'phone' ? { phone: identifier } : { email: identifier }),
      secret,
      createdAt: now,
    },
    password
  );
  await savePlayerAuth(kv, authRec);

  const profile: UserProfile = {
    userId,
    username,
    contact,
    createdAt: now,
    lastSeenAt: now,
    lastIp: meta.ip,
    lastCountry: meta.country,
    lastDevice: `Registered by Agent ${s.profile.username}`,
    status: 'active',
    blockReason: '',
    role: 'player',
    agentRate: 0,
    referredBy: s.account.userId,
    agentId: s.account.userId,
    note,
  };
  await saveProfile(kv, profile);
  await kv.rpush(U.all, userId);
  const playerInviteCode = await registerPlayerMember(kv, {
    userId,
    username,
    contact,
    secret,
    agentId: s.account.userId,
  });
  await track(kv, userId, username, 'register', `Registered by agent ${s.profile.username}`, meta);

  return ok({
    createdPlayer: {
      userId,
      username,
      method,
      identifier,
      inviteCode: playerInviteCode,
    },
    dashboard: await dashboard(kv, s.account, s.profile),
  });
};

const playerDetail = async (kv: KV, input: Record<string, unknown>): Promise<Result> => {
  const s = await signedIn(kv, input.token);
  if ('status' in s) return s;
  const playerId = String(input.playerId ?? '');
  const profile = await assertAgentPlayer(kv, s.account.userId, playerId);
  if ('body' in profile) return profile;

  await settleOpenRounds(kv, playerId);
  const [[stat], balance, ledger, footprints, deposits, withdrawals, gameHistory, refConfig] = await Promise.all([
    statsOf(kv, [playerId]),
    balanceOf(kv, playerId),
    ledgerOf(kv, playerId, 100),
    footprintsOf(kv, playerId, 100),
    myRequests(kv, playerId, 50),
    myWithdrawals(kv, playerId, 50),
    resolveGameHistoryForPlayers(kv, [profile], undefined, 150),
    readReferralConfig(kv),
  ]);

  const deposited = stat?.deposited ?? 0;
  const staked = stat?.staked ?? 0;
  const required = Math.round(deposited * refConfig.turnoverMultiplier);

  return ok({
    player: {
      ...profile,
      balance,
      stats: stat,
      net: Math.round((stat.won - stat.staked) * 100) / 100,
      turnover: {
        required,
        achieved: staked,
        remaining: Math.max(0, required - Math.floor(staked)),
        unlocked: staked >= required,
      },
    },
    ledger,
    footprints,
    deposits,
    withdrawals,
    gameHistory,
  });
};

const playerStatus = async (kv: KV, input: Record<string, unknown>): Promise<Result> => {
  const s = await signedIn(kv, input.token);
  if ('status' in s) return s;
  const playerId = String(input.playerId ?? '');
  const player = await assertAgentPlayer(kv, s.account.userId, playerId);
  if ('body' in player) return player;
  if (input.status !== 'active' && input.status !== 'blocked') return fail(400, 'Invalid status');

  const next: UserProfile = {
    ...player,
    status: input.status,
    blockReason: input.status === 'blocked' ? text(input.blockReason, 140) : '',
  };
  await saveProfile(kv, next);
  if (next.status !== player.status) {
    await track(
      kv,
      player.userId,
      player.username,
      next.status === 'blocked' ? 'blocked' : 'unblocked',
      next.blockReason || `By agent ${s.profile.username}`
    );
  }
  return ok({ player: next, dashboard: await dashboard(kv, s.account, s.profile) });
};

const playerNote = async (kv: KV, input: Record<string, unknown>): Promise<Result> => {
  const s = await signedIn(kv, input.token);
  if ('status' in s) return s;
  const playerId = String(input.playerId ?? '');
  const player = await assertAgentPlayer(kv, s.account.userId, playerId);
  if ('body' in player) return player;
  const next = { ...player, note: text(input.note, 500) };
  await saveProfile(kv, next);
  return ok({ player: next });
};

const resetPlayerPassword = async (kv: KV, input: Record<string, unknown>): Promise<Result> => {
  const s = await signedIn(kv, input.token);
  if ('status' in s) return s;
  const playerId = String(input.playerId ?? '');
  const player = await assertAgentPlayer(kv, s.account.userId, playerId);
  if ('body' in player) return player;

  const password = typeof input.password === 'string' ? input.password : '';
  if (password.length < 6 || password.length > 64) return fail(400, 'Password must be 6 to 64 characters');

  const raw = await kv.get(U.authUser(playerId));
  if (!raw) return fail(400, 'This player registered on their own device; only agent-registered players can have passwords reset here.');
  const existing = JSON.parse(raw);
  const updated = createPlayerAuth(
    {
      userId: existing.userId,
      username: existing.username,
      method: existing.method,
      phone: existing.phone,
      email: existing.email,
      secret: existing.secret,
      createdAt: existing.createdAt,
    },
    password
  );
  await savePlayerAuth(kv, updated);
  await track(kv, player.userId, player.username, 'adjust', `Password reset by agent ${s.profile.username}`);
  return ok({ ok: true });
};

const transactions = async (kv: KV, input: Record<string, unknown>): Promise<Result> => {
  const s = await signedIn(kv, input.token);
  if ('status' in s) return s;
  const players = await agentPlayersOf(kv, s.account.userId);
  const ids = players.map((p) => p.userId);
  const [depLists, wdLists] = await Promise.all([
    Promise.all(ids.map((pid) => myRequests(kv, pid, 50))),
    Promise.all(ids.map((pid) => myWithdrawals(kv, pid, 50))),
  ]);
  const deposits = depLists.flat().sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 300);
  const withdrawals = wdLists.flat().sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 300);

  return ok({
    deposits,
    withdrawals,
    totals: {
      depositPending: deposits.filter((d) => d.status === 'pending').length,
      depositApprovedAmount: Math.round(deposits.filter((d) => d.status === 'approved').reduce((acc, d) => acc + (d.credited || d.amount), 0) * 100) / 100,
      withdrawPending: withdrawals.filter((w) => w.status === 'pending').length,
      withdrawPaidAmount: Math.round(withdrawals.filter((w) => w.status === 'paid').reduce((acc, w) => acc + w.amount, 0) * 100) / 100,
    },
  });
};

const gameHistory = async (kv: KV, input: Record<string, unknown>): Promise<Result> => {
  const s = await signedIn(kv, input.token);
  if ('status' in s) return s;
  const allPlayers = await agentPlayersOf(kv, s.account.userId);
  const targetId = input.playerId ? String(input.playerId) : '';
  const players = targetId ? allPlayers.filter((p) => p.userId === targetId) : allPlayers;
  const interval = input.interval ? Number(input.interval) : undefined;
  const bets = await resolveGameHistoryForPlayers(kv, players, interval, targetId ? 150 : 50);

  const settled = bets.filter((b) => b.status !== 'pending');
  const totalStaked = Math.round(bets.reduce((acc, b) => acc + b.amount, 0) * 100) / 100;
  const totalPayout = Math.round(settled.reduce((acc, b) => acc + b.payout, 0) * 100) / 100;

  return ok({
    bets,
    summary: {
      count: bets.length,
      totalStaked,
      totalPayout,
      houseNet: Math.round((totalStaked - totalPayout) * 100) / 100,
    },
  });
};

const networkHistory = async (kv: KV, input: Record<string, unknown>): Promise<Result> => {
  const s = await signedIn(kv, input.token);
  if ('status' in s) return s;
  const players = await agentPlayersOf(kv, s.account.userId);
  const [agentLedger, fpLists] = await Promise.all([
    ledgerOf(kv, s.account.userId, 150),
    Promise.all(players.map((p) => footprintsOf(kv, p.userId, 30))),
  ]);
  const footprints = fpLists
    .flat()
    .sort((a, b) => b.at - a.at)
    .slice(0, 250);
  return ok({ ledger: agentLedger, footprints });
};

/* ------------------------------------------------------------------ admin */

const create = async (kv: KV, input: Record<string, unknown>): Promise<Result> => {
  const email = normEmail(input.email);
  const username = text(input.username, 24);
  const domain = input.domain ? normDomain(input.domain) : '';
  const rate = input.rate === undefined || input.rate === '' ? DEFAULT_AGENT_RATE : parseRate(input.rate);
  if (!email) return fail(400, 'Enter a valid email address');
  if (!username) return fail(400, 'Enter a username for the agent');
  const pwError = passwordProblem(input.password);
  if (pwError) return fail(400, pwError);
  if (input.domain && !domain) return fail(400, 'Enter a domain like agent1.example.com');
  if (rate === null) return fail(400, 'Commission must be between 0% and 100% of net loss');

  const userId = `agent-${randomBytes(8).toString('hex')}`;
  if (!(await claimEmail(kv, userId, '', email))) return fail(409, 'Another agent already uses this email');
  if (domain && !(await claimDomain(kv, userId, '', domain))) {
    await kv.del(A.email(email));
    return fail(409, 'Another agent already uses this domain');
  }

  const now = new Date().toISOString();
  const profile: UserProfile = {
    userId,
    username,
    contact: maskEmail(email),
    createdAt: now,
    lastSeenAt: now,
    lastIp: '',
    lastCountry: '',
    lastDevice: '',
    status: 'active',
    blockReason: '',
    role: 'agent',
    agentRate: rate,
    referredBy: null,
    agentId: null,
    note: '',
  };
  const account = withPassword({ userId, email, username, domain, createdAt: now }, input.password as string);
  await saveAccount(kv, account);
  await kv.set(A.username(username.toLowerCase()), userId);
  await saveProfile(kv, profile);
  await kv.rpush(U.all, userId);
  await kv.rpush(A.list, userId);
  const code = await registerAgentMember(kv, { userId, username, contact: profile.contact });
  await track(kv, userId, username, 'role', `Agent created · ${rate}% of players' net loss${domain ? ` · ${domain}` : ''}`);
  return ok({ agent: { userId, username, email, domain, rate, code } });
};

const edit = async (kv: KV, input: Record<string, unknown>): Promise<Result> => {
  const id = String(input.id ?? '');
  const profile = await getProfile(kv, id);
  if (!profile || profile.role !== 'agent') return fail(404, 'Agent not found');
  let account = await getAccount(kv, id);

  const email = input.email !== undefined ? normEmail(input.email) : account?.email ?? '';
  const username = input.username !== undefined ? text(input.username, 24) : profile.username;
  const domain = input.domain !== undefined ? (input.domain ? normDomain(input.domain) : '') : account?.domain ?? '';
  const password = typeof input.password === 'string' && input.password ? input.password : null;
  const rate = input.rate !== undefined ? parseRate(input.rate) : profile.agentRate;

  if (input.email !== undefined && !email) return fail(400, 'Enter a valid email address');
  if (!username) return fail(400, 'Enter a username for the agent');
  if (input.domain && !domain) return fail(400, 'Enter a domain like agent1.example.com');
  if (rate === null) return fail(400, 'Commission must be between 0% and 100% of net loss');
  if (password) {
    const pwError = passwordProblem(password);
    if (pwError) return fail(400, pwError);
  }
  if (!account && (!email || !password)) return fail(400, 'Set an email and password so this agent can sign in');

  const prevEmail = account?.email ?? '';
  const prevDomain = account?.domain ?? '';
  const prevUsername = account?.username ?? profile.username;
  if (email && !(await claimEmail(kv, id, prevEmail, email))) return fail(409, 'Another agent already uses this email');
  if (!(await claimDomain(kv, id, prevDomain, domain))) return fail(409, 'Another agent already uses this domain');

  const base = { userId: id, email, username, domain, createdAt: account?.createdAt ?? new Date().toISOString() };
  account = password ? withPassword(base, password) : { ...account!, ...base };
  await saveAccount(kv, account);
  if (prevUsername && prevUsername.toLowerCase() !== username.toLowerCase()) {
    await kv.del(A.username(prevUsername.toLowerCase()));
  }
  await kv.set(A.username(username.toLowerCase()), id);
  if (!prevEmail) await kv.rpush(A.list, id);

  const changes: string[] = [];
  if (rate !== profile.agentRate) changes.push(`${rate}% of net loss`);
  if (domain !== prevDomain) changes.push(domain ? `domain ${domain}` : 'domain removed');
  if (password) changes.push('password reset');
  await saveProfile(kv, { ...profile, username, agentRate: rate, contact: maskEmail(email) });
  if (!(await inviteCodeOf(kv, id))) await registerAgentMember(kv, { userId: id, username, contact: maskEmail(email) });
  if (changes.length) await track(kv, id, username, 'role', `Agent · ${changes.join(' · ')}`);
  return ok({ agent: { userId: id, username, email, domain, rate } });
};

/* ------------------------------------------------------------------ route */

/** Shared by the Vercel Function below and server.ts. */
export async function handleAgent(
  method: string,
  action: string,
  input: Record<string, unknown>,
  adminKey?: string | null,
  meta: ClientMeta = { ip: '', country: '', device: '' }
): Promise<Result> {
  const { kv } = getStore();
  try {
    if (method === 'GET' && action === 'domain') {
      const id = await agentIdForDomain(kv, input.host);
      const [profile, code] = id ? await Promise.all([getProfile(kv, id), inviteCodeOf(kv, id)]) : [null, null];
      if (!profile || profile.role !== 'agent' || profile.status !== 'active' || !code) return fail(404, 'No agent on this domain');
      return ok({ code, agent: profile.username });
    }
    if (method !== 'POST') return fail(405, 'Use POST');
    if (action === 'login') return login(kv, input);
    if (action === 'me') return me(kv, input);
    if (action === 'withdraw') return withdraw(kv, input, meta);
    if (action === 'change-password') return changePassword(kv, input);
    if (action === 'register-player') return registerPlayer(kv, input, meta);
    if (action === 'player-detail') return playerDetail(kv, input);
    if (action === 'player-deposit' || action === 'player-withdraw') {
      return fail(403, 'Agents cannot add or debit player balances. Only admins can adjust user balances.');
    }
    if (action === 'player-status') return playerStatus(kv, input);
    if (action === 'player-note') return playerNote(kv, input);
    if (action === 'reset-player-password') return resetPlayerPassword(kv, input);
    if (action === 'transactions') return transactions(kv, input);
    if (action === 'game-history') return gameHistory(kv, input);
    if (action === 'history') return networkHistory(kv, input);
    if (action === 'logout') {
      await endSession(kv, input.token);
      return ok({ ok: true });
    }

    const auth = await authorizeAdmin(kv, adminKey, ['agents']);
    if (!auth.ok) return fail(auth.status, auth.error);
    if (action === 'create') return create(kv, input);
    if (action === 'edit') return edit(kv, input);
    return fail(400, 'Unknown action');
  } catch (err) {
    console.error('[agent]', err);
    return fail(500, 'Agent service unavailable');
  }
}

const respond = async (request: Request, input: Record<string, unknown>) => {
  const url = new URL(request.url);
  const r = await handleAgent(
    request.method,
    url.searchParams.get('action') || '',
    input,
    request.headers.get('x-admin-key'),
    metaFrom((n) => request.headers.get(n))
  );
  return Response.json(r.body, { status: r.status, headers: { 'Cache-Control': 'no-store' } });
};

export function GET(request: Request) {
  return respond(request, Object.fromEntries(new URL(request.url).searchParams));
};

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  return respond(request, body && typeof body === 'object' ? body : {});
};
