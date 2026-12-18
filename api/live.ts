/**
 * /api/live — the live table every device shares: bets placed this period, pool totals, players
 * online and the last period's winners, plus the admin figures.
 *
 * Vercel Functions can't hold WebSockets open, so devices poll this every few seconds instead.
 * Periods are the same wall-clock periods as /api/draw and results come from drawDigit, so the
 * server works out payouts and house profit itself; browsers only send their bets.
 *
 *   POST ?action=bet    { id, userId, secret, username, interval, roundId, choice, amount }   debits the wallet
 *   GET  ?action=board&interval=30[&uid=USER]   live board (uid marks the player online)
 *   GET  ?action=admin&interval=30   header x-admin-key: board, stats, liability, settled rounds
 *   POST ?action=settings  header x-admin-key  { interval?, paused?, maxStake?, payoutCap? }
 *
 * The admin can pause a table, cap a single stake and cap what one period can pay out (bets that
 * would push the worst case over the cap are refused). Results can't be changed: they come from
 * the draw, the same for everyone.
 */
import { adminProtected, getStore, metaFrom, storageProblem, type ClientMeta, type KV } from './_store.js';
import { authorizeAdmin } from './_adminAuth.js';
import { authUser, balanceOf, credit, debit } from './_wallet.js';
import { accrueAgent, bumpStat, getProfile, recordPlayerBet, track, U, type UserProfile } from './_users.js';
import { drawDigit, drawSecret } from './draw.js';
import { afterSettle, checkExposure } from './_alerts.js';
import { maskName, payoutFor, summarize, type LiveBet, type LiveBoard, type StoredBet, type TableSettings } from '../src/live/board.js';
import { colorsOf, getBetCategory, MAX_BET_CATEGORIES_PER_ROUND } from '../src/engine/wingo.js';
import {
  DEFAULT_HOUSE_RISK_SETTINGS,
  initialRolling12hStats,
  prunePlayerSessions,
  resolveRiskOptimizedDigit,
  update12hRollingBankroll,
  updatePlayerSessions,
  type HouseRiskSettings,
  type PlayerSessionStats,
  type Rolling12hStats,
} from '../src/engine/houseRiskEngine.js';

/** Instant in-process event bus so Node/Socket.IO broadcasts live changes with zero polling delay. */
export interface LiveEvent {
  action: 'bet' | 'override' | 'settings' | 'settled';
  interval: number;
  roundId?: string;
  at: number;
}
const liveListeners = new Set<(event: LiveEvent) => void>();
export const onLiveEvent = (fn: (event: LiveEvent) => void): (() => void) => {
  liveListeners.add(fn);
  return () => liveListeners.delete(fn);
};
const emitLiveEvent = (event: Omit<LiveEvent, 'at'>) => {
  const payload: LiveEvent = { ...event, at: Date.now() };
  liveListeners.forEach((fn) => {
    try {
      fn(payload);
    } catch {}
  });
};

const INTERVALS = [30, 60, 180, 300] as const;
type Interval = (typeof INTERVALS)[number];
/** The app locks betting 5s before the draw; allow 2s for clock skew and the request itself. */
const ACCEPT_UNTIL_SECONDS = 3;
const ONLINE_WINDOW_MS = 30_000;
/** Bets are kept long enough to pay a winner who comes back days later; settled markers outlive them. */
const BETS_TTL_SECONDS = 7 * 86_400;
const SETTLED_TTL_SECONDS = 30 * 86_400;
const FEED_SIZE = 40;
const PICK = /^(BIG|SMALL|GREEN|RED|VIOLET|N[0-9])$/;

const K = {
  bets: (roundId: string) => `live:bets:${roundId}`,
  betId: (id: string) => `live:bid:${id}`,
  board: (roundId: string) => `live:board:${roundId}`,
  settled: (roundId: string) => `live:settled:${roundId}`,
  audit: (interval: number) => `live:audit:${interval}`,
  override: (interval: number) => `live:override:${interval}`,
  roundDigit: (roundId: string) => `live:digit:${roundId}`,
  online: 'live:online',
  volume: 'live:volume', // cents
  count: 'live:count',
  profit: 'live:profit', // cents
  settings: 'live:settings',
  riskSettings: 'live:risk:settings',
  risk12h: 'live:risk:12h',
  riskPlayers: 'live:risk:players',
  riskApplied: (roundId: string) => `live:risk:applied:${roundId}`,
};

const readRiskState = async (kv: KV): Promise<{
  riskSettings: HouseRiskSettings;
  stats12h: Rolling12hStats;
  playerSessions: Map<string, PlayerSessionStats>;
}> => {
  let riskSettings: HouseRiskSettings = DEFAULT_HOUSE_RISK_SETTINGS;
  let stats12h: Rolling12hStats = initialRolling12hStats();
  const playerSessions = new Map<string, PlayerSessionStats>();

  const [rawSettings, raw12h, rawPlayers] = await Promise.all([
    kv.get(K.riskSettings).catch(() => null),
    kv.get(K.risk12h).catch(() => null),
    kv.get(K.riskPlayers).catch(() => null),
  ]);

  try {
    if (rawSettings) riskSettings = { ...DEFAULT_HOUSE_RISK_SETTINGS, ...JSON.parse(rawSettings) };
  } catch {}
  try {
    if (raw12h) stats12h = { ...initialRolling12hStats(), ...JSON.parse(raw12h) };
  } catch {}
  try {
    if (rawPlayers) {
      const parsed = JSON.parse(rawPlayers) as Record<string, PlayerSessionStats>;
      for (const [uid, st] of Object.entries(parsed)) playerSessions.set(uid, st);
    }
  } catch {}

  return { riskSettings, stats12h, playerSessions };
};

const DEFAULT_SETTINGS: TableSettings = { paused: {}, maxStake: null, payoutCap: null };

const readSettings = async (kv: KV): Promise<TableSettings> => {
  try {
    return { ...DEFAULT_SETTINGS, ...JSON.parse((await kv.get(K.settings)) || '{}') };
  } catch {
    return DEFAULT_SETTINGS;
  }
};

/** Worst payout over every possible draw. */
const worstPayout = (bets: Pick<LiveBet, 'choice' | 'amount'>[]) => Math.max(...Array.from({ length: 10 }, (_, d) => payoutFor(bets, d)));

const period = (interval: number, now = Date.now()) => {
  const len = interval * 1000;
  const start = Math.floor(now / len) * len;
  return { start, end: start + len, id: `${interval}-${start}`, prevStart: start - len, prevId: `${interval}-${start - len}` };
};

const parseInterval = (v: unknown): Interval | null => {
  const n = Number(v);
  return (INTERVALS as readonly number[]).includes(n) ? (n as Interval) : null;
};

const parseBets = (rows: string[]) =>
  rows
    .map((r) => {
      try {
        return JSON.parse(r) as StoredBet;
      } catch {
        return null;
      }
    })
    .filter((b): b is StoredBet => !!b);

const toPublic = ({ id, name, choice, amount, at }: StoredBet): LiveBet => ({ id, name: maskName(name), choice, amount, at });

export interface AuditRow {
  roundId: string;
  interval: number;
  startMs: number;
  digit: number;
  pool: number;
  big: number;
  small: number;
  bets: number;
  players: number;
  paidOut: number;
  profit: number;
  settledBy?: 'algorithm' | 'admin_override';
}

/** Determine the drawn digit for a finished round, checking for admin override first. */
export const resolveRoundDigit = async (
  kv: KV,
  interval: Interval,
  startMs: number,
  bets: StoredBet[] = []
): Promise<{ digit: number; settledBy: 'algorithm' | 'admin_override' }> => {
  const roundId = `${interval}-${startMs}`;
  const stored = await kv.get(K.roundDigit(roundId));
  if (stored !== null && stored !== undefined && stored !== '') {
    const d = Number(stored);
    if (!isNaN(d)) return { digit: d, settledBy: 'admin_override' };
  }

  const overrideRaw = await kv.get(K.override(interval));
  if (overrideRaw) {
    try {
      const o = JSON.parse(overrideRaw);
      const roundEndMs = startMs + interval * 1000;
      const appliesToThisRound =
        (!o.targetRoundId || o.targetRoundId === roundId) &&
        (!o.setAt || Number(o.setAt) <= roundEndMs);
      let forcedDigit: number | null = null;
      if (!appliesToThisRound) {
        // Override belongs to a newer round; never let an old unsettled round consume it
      } else if (typeof o.digit === 'number' && o.digit >= 0 && o.digit <= 9) {
        forcedDigit = o.digit;
      } else if (o.choice === 'BIG') {
        const bigDigits = [5, 6, 7, 8, 9];
        let minPayout = Infinity;
        let best = 7;
        for (const d of bigDigits) {
          const p = payoutFor(bets, d);
          if (p < minPayout) {
            minPayout = p;
            best = d;
          }
        }
        forcedDigit = best;
      } else if (o.choice === 'SMALL') {
        const smallDigits = [0, 1, 2, 3, 4];
        let minPayout = Infinity;
        let best = 2;
        for (const d of smallDigits) {
          const p = payoutFor(bets, d);
          if (p < minPayout) {
            minPayout = p;
            best = d;
          }
        }
        forcedDigit = best;
      } else if (o.color === 'GREEN' || o.choice === 'GREEN') {
        const greenDigits = [1, 3, 5, 7, 9];
        let minPayout = Infinity;
        let best = 7;
        for (const d of greenDigits) {
          const p = payoutFor(bets, d);
          if (p < minPayout) {
            minPayout = p;
            best = d;
          }
        }
        forcedDigit = best;
      } else if (o.color === 'RED' || o.choice === 'RED') {
        const redDigits = [0, 2, 4, 6, 8];
        let minPayout = Infinity;
        let best = 2;
        for (const d of redDigits) {
          const p = payoutFor(bets, d);
          if (p < minPayout) {
            minPayout = p;
            best = d;
          }
        }
        forcedDigit = best;
      } else if (o.color === 'VIOLET' || o.choice === 'VIOLET') {
        const violetDigits = [0, 5];
        let minPayout = Infinity;
        let best = 5;
        for (const d of violetDigits) {
          const p = payoutFor(bets, d);
          if (p < minPayout) {
            minPayout = p;
            best = d;
          }
        }
        forcedDigit = best;
      }

      if (forcedDigit !== null) {
        const final = await lockRoundDigit(kv, roundId, forcedDigit);
        if (final === forcedDigit) await kv.del(K.override(interval));
        return { digit: final, settledBy: 'admin_override' };
      }
    } catch {}
  }

  const natural = drawDigit(drawSecret(), interval, startMs);
  let resolvedDigit = natural;
  let settledBy: 'algorithm' | 'admin_override' = 'algorithm';

  if (bets.length > 0) {
    const { riskSettings, stats12h, playerSessions } = await readRiskState(kv);
    const minimalBets = bets.map((b) => ({ userId: b.userId, choice: b.choice, amount: b.amount }));
    const riskResult = resolveRiskOptimizedDigit(
      minimalBets,
      natural,
      riskSettings,
      stats12h,
      undefined,
      playerSessions,
      roundId
    );
    resolvedDigit = await lockRoundDigit(kv, roundId, riskResult.digit);
    settledBy = riskResult.settledBy;

    // Apply rolling 12h bankroll & player session updates strictly once per round
    if (resolvedDigit === riskResult.digit && (await kv.setnx(K.riskApplied(roundId), '1', SETTLED_TTL_SECONDS))) {
      const pool = bets.reduce((s, b) => s + b.amount, 0);
      const updated12h = update12hRollingBankroll(stats12h, pool, riskResult.houseProfit, Date.now(), riskSettings);
      updatePlayerSessions(playerSessions, minimalBets, resolvedDigit);
      await Promise.all([
        kv.set(K.risk12h, JSON.stringify(updated12h)).catch(() => {}),
        kv.set(K.riskPlayers, JSON.stringify(prunePlayerSessions(playerSessions))).catch(() => {}),
      ]);
    }
  } else {
    resolvedDigit = await lockRoundDigit(kv, roundId, natural);
  }

  return { digit: resolvedDigit, settledBy };
};

/**
 * Store a round's result once: the first request to finish wins and every later one (the
 * screen's /api/draw, the wallet's settlement, the admin board) reads that same number back.
 */
const lockRoundDigit = async (kv: KV, roundId: string, digit: number): Promise<number> => {
  if (await kv.setnx(K.roundDigit(roundId), String(digit), SETTLED_TTL_SECONDS)) return digit;
  const stored = Number(await kv.get(K.roundDigit(roundId)));
  return Number.isInteger(stored) && stored >= 0 && stored <= 9 ? stored : digit;
};

/** Pay a finished period's winners into their wallets and book the house result, exactly once. */
const settle = async (
  kv: KV,
  interval: Interval,
  startMs: number,
  bets: StoredBet[],
  digit: number,
  settledBy: 'algorithm' | 'admin_override' = 'algorithm'
) => {
  if (!bets.length) return;
  const roundId = `${interval}-${startMs}`;
  if (!(await kv.setnx(K.settled(roundId), '1', SETTLED_TTL_SECONDS))) return;
  const players = new Map<string, UserProfile | null>();
  for (const b of bets) {
    const won = payoutFor([b], digit);
    if (won > 0) {
      await credit(kv, b.userId, won, 'win', roundId, `${b.choice} on ${digit}`);
      await bumpStat(kv, b.userId, 'won', Math.round(won * 100));
    }
    // The agent's share is booked on the result, so it follows what the player actually lost
    if (!players.has(b.userId)) players.set(b.userId, await getProfile(kv, b.userId));
    const player = players.get(b.userId);
    if (player) await accrueAgent(kv, player, Math.round(b.amount * 100), Math.round(won * 100), startMs);
  }
  const totals = summarize(bets);
  const paidOut = payoutFor(bets, digit);
  const profit = Math.round((totals.amount - paidOut) * 100) / 100;
  const row: AuditRow = {
    roundId,
    interval,
    startMs,
    digit,
    pool: totals.amount,
    big: totals.big,
    small: totals.small,
    bets: totals.count,
    players: totals.players,
    paidOut,
    profit,
    settledBy,
  };
  const todayKey = new Date(startMs).toISOString().slice(0, 10);
  const monthKey = new Date(startMs).toISOString().slice(0, 7);
  const [, dayProfitCents] = await Promise.all([
    kv.incrby(K.profit, Math.round(profit * 100)),
    kv.incrbyGet(`live:profit:day:${todayKey}`, Math.round(profit * 100)),
    kv.incrby(`live:profit:month:${monthKey}`, Math.round(profit * 100)),
    kv.incrby(`live:volume:day:${todayKey}`, Math.round(totals.amount * 100)),
    kv.incrby(`live:volume:month:${monthKey}`, Math.round(totals.amount * 100)),
    kv.incrby(`live:count:day:${todayKey}`, totals.count),
    kv.incrby(`live:count:month:${monthKey}`, totals.count),
  ]);
  await kv.lpush(K.audit(interval), JSON.stringify(row));
  await kv.ltrim(K.audit(interval), 0, 19);
  emitLiveEvent({ action: 'settled', interval, roundId });
  await afterSettle(kv, { roundId, interval, bets, digit, pool: totals.amount, profit, dayProfit: dayProfitCents / 100, day: todayKey });
};

/** Settle one finished round from its id (`<interval>-<startMs>`); a no-op if it already was. */
export const settleRound = async (kv: KV, roundId: string) => {
  const [i, start] = roundId.split('-').map(Number);
  const interval = parseInterval(i);
  if (!interval || !(start + interval * 1000 <= Date.now())) return;
  if (await kv.get(K.settled(roundId))) return;
  const bets = parseBets(await kv.lrange(K.bets(roundId)));
  const { digit, settledBy } = await resolveRoundDigit(kv, interval, start, bets);
  await settle(kv, interval, start, bets, digit, settledBy);
};

/** Settle every finished round this player has bets in, so a wallet read always includes their wins. */
export const settleOpenRounds = async (kv: KV, userId: string) => {
  const open = [...new Set(await kv.lrange(U.open(userId)))];
  const now = Date.now();
  const recent = open.filter((id) => Number(id.split('-')[1]) > now - 6 * 86_400_000);
  for (const id of recent) await settleRound(kv, id);
  // Keep only rounds that are still running
  const running = recent.filter((id) => {
    const [i, start] = id.split('-').map(Number);
    return start + i * 1000 > now;
  });
  if (running.length !== open.length) {
    await kv.del(U.open(userId));
    for (const id of running) await kv.rpush(U.open(userId), id);
  }
};

const buildBoard = async (kv: KV, interval: Interval): Promise<LiveBoard> => {
  const p = period(interval);

  await kv.zremrangebyscore(K.online, 0, Date.now() - ONLINE_WINDOW_MS);
  const [current, previous, online, settings] = await Promise.all([
    kv.lrange(K.bets(p.id)),
    kv.lrange(K.bets(p.prevId)),
    kv.zcard(K.online),
    readSettings(kv),
  ]);
  const bets = parseBets(current);
  const prevBets = parseBets(previous);
  const { digit, settledBy } = await resolveRoundDigit(kv, interval, p.prevStart, prevBets);
  await settle(kv, interval, p.prevStart, prevBets, digit, settledBy);

  const board: LiveBoard = {
    interval,
    roundId: p.id,
    online,
    table: { paused: !!settings.paused[interval], maxStake: settings.maxStake },
    bets: bets.slice(-FEED_SIZE).reverse().map(toPublic),
    totals: summarize(bets),
    last: prevBets.length
      ? {
          roundId: p.prevId,
          digit,
          totals: summarize(prevBets),
          winners: new Set(prevBets.filter((b) => payoutFor([b], digit) > 0).map((b) => b.userId)).size,
          paidOut: payoutFor(prevBets, digit),
        }
      : null,
  };
  return board;
};

type Result = { status: number; body: unknown };
const ok = (body: unknown): Result => ({ status: 200, body });
const fail = (status: number, error: string): Result => ({ status, body: { error } });

const placeBet = async (kv: KV, input: Record<string, unknown>, meta: ClientMeta): Promise<Result> => {
  const interval = parseInterval(input.interval);
  const id = String(input.id ?? '');
  const userId = String(input.userId ?? '');
  const name = String(input.username ?? '').trim().slice(0, 24);
  const choice = String(input.choice ?? '');
  const amount = Math.round(Number(input.amount) * 100) / 100;
  if (!interval || !/^[\w-]{6,64}$/.test(id) || !/^[\w-]{4,64}$/.test(userId) || !name) return fail(400, 'Missing bet details');
  if (!PICK.test(choice)) return fail(400, 'Unknown pick');
  if (!(amount > 0 && amount <= 1_000_000_000)) return fail(400, 'Invalid amount');
  const now = Date.now();
  const p = period(interval, now);
  if (input.roundId !== p.id) return fail(409, 'That period has ended');
  if (p.end - now <= ACCEPT_UNTIL_SECONDS * 1000) return fail(409, 'Betting is closed for this period');

  // Independent reads, fetched together so a bet placed just before the lock still gets in
  const [authed, profile, settings, placedRaw] = await Promise.all([
    authUser(kv, userId, input.secret),
    getProfile(kv, userId),
    readSettings(kv),
    kv.lrange(K.bets(p.id)),
  ]);
  if (!authed) return fail(403, 'Please log in again');
  if (profile?.status === 'blocked') return fail(403, 'Your account is suspended. Please contact customer service.');
  if (settings.paused[interval]) return fail(409, 'Betting on this table is paused. Please try again later.');
  if (settings.maxStake && amount > settings.maxStake) return fail(409, `The maximum bet is ৳${settings.maxStake.toLocaleString()}`);
  const placed = parseBets(placedRaw);

  // Anti-Hedging: Restrict each player to a maximum of 2 categories per round (Size, Color, Number)
  const userRoundBets = placed.filter((b) => b.userId === userId);
  const activeCategories = new Set(userRoundBets.map((b) => getBetCategory(b.choice)));
  const targetCategory = getBetCategory(choice as StoredBet['choice']);
  if (!activeCategories.has(targetCategory) && activeCategories.size >= MAX_BET_CATEGORIES_PER_ROUND) {
    return fail(400, 'Max 2 bet categories allowed per round (e.g. Size + Color). Cross-hedging across all 3 is restricted.');
  }

  if (settings.payoutCap) {
    if (worstPayout([...placed, { choice: choice as StoredBet['choice'], amount }]) > settings.payoutCap) {
      return fail(409, 'This period is full. Please bet on the next one.');
    }
  }
  // Retries of the same bet are ignored
  if (!(await kv.setnx(K.betId(id), '1', 3600))) return ok({ duplicate: true, balance: await balanceOf(kv, userId) });

  const balance = await debit(kv, userId, amount, 'bet', p.id, choice);
  if (balance === null) {
    await kv.del(K.betId(id));
    return fail(409, 'Not enough balance. Please deposit to keep playing.');
  }

  const bet: StoredBet = { id, userId, name, choice: choice as StoredBet['choice'], amount, at: now };
  await Promise.all([kv.rpush(K.bets(p.id), JSON.stringify(bet)), kv.rpush(U.open(userId), p.id)]);
  const stake = Math.round(amount * 100);
  await Promise.all([
    kv.expire(K.bets(p.id), BETS_TTL_SECONDS),
    kv.incrby(K.volume, stake),
    kv.incrby(K.count, 1),
    kv.zadd(K.online, now, userId),
    kv.del(K.board(p.id)),
    bumpStat(kv, userId, 'bets', 1),
    bumpStat(kv, userId, 'staked', stake),
    recordPlayerBet(kv, { id, userId, username: name, interval, roundId: p.id, choice, amount, at: now }),
    track(kv, userId, name, 'bet', `${choice} ৳${amount} · ${interval}s`, meta),
  ]);
  // Warn the admin when this round could cost the house more than their limit
  const roundBets = [...placed, bet];
  await checkExposure(kv, {
    roundId: p.id,
    interval,
    pool: roundBets.reduce((s, b) => s + b.amount, 0),
    worstPayout: worstPayout(roundBets),
  });
  // Pay this player's earlier rounds now rather than on the next poll
  await settleOpenRounds(kv, userId);
  emitLiveEvent({ action: 'bet', interval, roundId: p.id });
  return ok({ accepted: true, balance: await balanceOf(kv, userId) });
};

const admin = async (kv: KV, interval: Interval, kind: string): Promise<Result> => {
  const p = period(interval);
  const todayKey = new Date().toISOString().slice(0, 10);
  const monthKey = new Date().toISOString().slice(0, 7);
  const [board, volume, count, profit, profitDay, profitMonth, current, overrideRaw, ...audits] = await Promise.all([
    buildBoard(kv, interval),
    kv.get(K.volume),
    kv.get(K.count),
    kv.get(K.profit),
    kv.get(`live:profit:day:${todayKey}`),
    kv.get(`live:profit:month:${monthKey}`),
    kv.lrange(K.bets(p.id)),
    kv.get(K.override(interval)),
    ...INTERVALS.map((i) => kv.lrange(K.audit(i))),
  ]);
  const bets = parseBets(current);
  // Ensure we always return the immediately previous round's winning outcome (even with 0 bets)
  const intervalAuditRaw = audits[INTERVALS.indexOf(interval)] ?? [];
  const intervalAudits = intervalAuditRaw
    .map((r) => {
      try { return JSON.parse(r) as AuditRow; } catch { return null; }
    })
    .filter((x): x is AuditRow => !!x);
  let prevAudit = intervalAudits.find((r) => r.roundId === p.prevId) ?? null;
  let prevDigit: number;
  let prevSettledBy: 'algorithm' | 'admin_override';
  let prevPool = 0;
  let prevPaidOut = 0;
  let prevWinners = 0;
  if (prevAudit) {
    prevDigit = prevAudit.digit;
    prevSettledBy = prevAudit.settledBy ?? 'algorithm';
    prevPool = prevAudit.pool;
    prevPaidOut = prevAudit.paidOut;
    if (board.last?.roundId === p.prevId) {
      prevWinners = board.last.winners;
    } else if (prevPool > 0) {
      const prevBets = parseBets(await kv.lrange(K.bets(p.prevId)));
      prevWinners = new Set(prevBets.filter((b) => payoutFor([b], prevDigit) > 0).map((b) => b.userId)).size;
    }
  } else {
    const resolvedPrev = await resolveRoundDigit(kv, interval, p.prevStart, []);
    prevDigit = resolvedPrev.digit;
    prevSettledBy = resolvedPrev.settledBy;
  }
  const previousRound = {
    roundId: p.prevId,
    interval,
    startMs: p.prevStart,
    digit: prevDigit,
    side: (prevDigit >= 5 ? 'BIG' : 'SMALL') as 'BIG' | 'SMALL',
    colors: colorsOf(prevDigit),
    settledBy: prevSettledBy,
    pool: prevPool,
    paidOut: prevPaidOut,
    winners: prevWinners,
  };
  // Worst case for the house on each side of the draw
  const payouts = Array.from({ length: 10 }, (_, d) => payoutFor(bets, d));
  const liabilityBig = Math.max(...payouts.slice(5));
  const liabilitySmall = Math.max(...payouts.slice(0, 5));
  const pool = board.totals.amount;

  const settings = await readSettings(kv);
  const activeOverride = overrideRaw ? JSON.parse(overrideRaw) : null;
  const { riskSettings, stats12h, playerSessions } = await readRiskState(kv);

  const naturalCurrent = drawDigit(drawSecret(), interval, p.start);
  const riskSuggestion = resolveRiskOptimizedDigit(
    bets.map((b) => ({ userId: b.userId, choice: b.choice, amount: b.amount })),
    naturalCurrent,
    riskSettings,
    stats12h,
    activeOverride ? { digit: activeOverride.digit, choice: activeOverride.choice } : undefined,
    playerSessions,
    p.id
  );
  const bestDigit = riskSuggestion.digit;
  const minPayout = Math.round(riskSuggestion.payout * 100) / 100;
  const algoChoice: 'BIG' | 'SMALL' = bestDigit >= 5 ? 'BIG' : 'SMALL';
  const algoProfit = Math.round(riskSuggestion.houseProfit * 100) / 100;
  const audit = audits
    .flat()
    .map((r) => {
      try { return JSON.parse(r) as AuditRow; } catch { return null; }
    })
    .filter((x): x is AuditRow => !!x);

  const sinceMidnight = new Date(); sinceMidnight.setHours(0, 0, 0, 0);
  const todayMs = sinceMidnight.getTime();
  const sinceMonthStart = new Date(); sinceMonthStart.setDate(1); sinceMonthStart.setHours(0, 0, 0, 0);
  const monthMs = sinceMonthStart.getTime();

  const auditDayProfit = audit.filter((r) => r.startMs >= todayMs).reduce((s, r) => s + (r.profit || 0), 0);
  const auditMonthProfit = audit.filter((r) => r.startMs >= monthMs).reduce((s, r) => s + (r.profit || 0), 0);
  const netProfitTotal = (Number(profit) || 0) / 100;
  const dailyProfit = profitDay != null ? (Number(profitDay) || 0) / 100 : (auditDayProfit > 0 ? auditDayProfit : netProfitTotal);
  const monthlyProfit = profitMonth != null ? (Number(profitMonth) || 0) / 100 : (auditMonthProfit > 0 ? auditMonthProfit : netProfitTotal);

  return ok({
    storage: kind,
    storageProblem: storageProblem(),
    protected: adminProtected(),
    settings,
    houseRisk: riskSettings,
    rolling12h: stats12h,
    board,
    previousRound,
    override: activeOverride,
    suggestion: {
      choice: algoChoice,
      digit: bestDigit,
      expectedProfit: algoProfit,
      minPayout,
      digitPayouts: payouts,
    },
    stats: {
      totalVolume: (Number(volume) || 0) / 100,
      totalBets: Number(count) || 0,
      netProfit: netProfitTotal,
      dailyProfit,
      monthlyProfit,
      liveBoardRunningProfit: Math.max(0, algoProfit),
    },
    liability: {
      pool,
      liabilityBig,
      liabilitySmall,
      projectedIfBig: Math.round((pool - liabilityBig) * 100) / 100,
      projectedIfSmall: Math.round((pool - liabilitySmall) * 100) / 100,
    },
    audit,
  });
};

const updateOverride = async (kv: KV, input: Record<string, unknown>): Promise<Result> => {
  const interval = parseInterval(input.interval);
  if (!interval) return fail(400, 'interval must be 30, 60, 180 or 300');
  const p = period(interval);
  if (input.clear) {
    await Promise.all([kv.del(K.override(interval)), kv.del(K.board(p.id))]);
    emitLiveEvent({ action: 'override', interval, roundId: p.id });
    return ok({ cleared: true, interval });
  }
  const choice =
    input.choice === 'BIG' ||
    input.choice === 'SMALL' ||
    input.choice === 'GREEN' ||
    input.choice === 'RED' ||
    input.choice === 'VIOLET'
      ? input.choice
      : null;
  const color =
    input.color === 'GREEN' || input.color === 'RED' || input.color === 'VIOLET'
      ? input.color
      : (choice === 'GREEN' || choice === 'RED' || choice === 'VIOLET' ? choice : null);
  const digit = typeof input.digit === 'number' && input.digit >= 0 && input.digit <= 9 ? input.digit : null;
  if (!choice && !color && digit === null) {
    await Promise.all([kv.del(K.override(interval)), kv.del(K.board(p.id))]);
    emitLiveEvent({ action: 'override', interval, roundId: p.id });
    return ok({ cleared: true, interval });
  }
  const payload = { choice, color, digit, setAt: Date.now(), targetRoundId: p.id };
  await Promise.all([kv.set(K.override(interval), JSON.stringify(payload), 3600), kv.del(K.board(p.id))]);
  emitLiveEvent({ action: 'override', interval, roundId: p.id });
  return ok({ success: true, interval, override: payload });
};

const updateSettings = async (kv: KV, input: Record<string, unknown>): Promise<Result> => {
  const settings = await readSettings(kv);
  const interval = parseInterval(input.interval);
  if (typeof input.paused === 'boolean') {
    if (!interval) return fail(400, 'interval must be 30, 60, 180 or 300');
    settings.paused = { ...settings.paused, [interval]: input.paused };
  }
  // A number sets the limit; null or 0 removes it
  const limit = (v: unknown, max: number) => {
    if (v === null || v === 0 || v === '') return null;
    const n = Math.floor(Number(v));
    return n >= 1 && n <= max ? n : undefined;
  };
  if ('maxStake' in input) {
    const v = limit(input.maxStake, 10_000_000);
    if (v === undefined) return fail(400, 'Max stake must be between 1 and 10,000,000');
    settings.maxStake = v;
  }
  if ('payoutCap' in input) {
    const v = limit(input.payoutCap, 1_000_000_000);
    if (v === undefined) return fail(400, 'Payout cap must be between 1 and 1,000,000,000');
    settings.payoutCap = v;
  }
  if ('houseRisk' in input && typeof input.houseRisk === 'object' && input.houseRisk !== null) {
    let currentRisk = DEFAULT_HOUSE_RISK_SETTINGS;
    try {
      const raw = await kv.get(K.riskSettings);
      if (raw) currentRisk = { ...DEFAULT_HOUSE_RISK_SETTINGS, ...JSON.parse(raw) };
    } catch {}
    const updatedRisk = { ...currentRisk, ...(input.houseRisk as Partial<HouseRiskSettings>) };
    await kv.set(K.riskSettings, JSON.stringify(updatedRisk));
  }
  await kv.set(K.settings, JSON.stringify(settings));
  // Drop any cached board snapshots and notify all live listeners immediately
  await Promise.all(INTERVALS.map((i) => kv.del(K.board(period(i).id))));
  emitLiveEvent({ action: 'settings', interval: interval ?? 30 });
  return ok(settings);
};

/** Shared by the Vercel Function below and server.ts. */
export async function handleLive(method: string, action: string, input: Record<string, unknown>, adminKey?: string | null, meta: ClientMeta = { ip: '', country: '', device: '' }): Promise<Result> {
  const { kv, kind } = getStore();
  try {
    if (method === 'POST' && action === 'bet') {
      return placeBet(kv, input, meta);
    }
    if (method === 'POST' && (action === 'settings' || action === 'override')) {
      const auth = await authorizeAdmin(kv, adminKey, ['game', 'risk']);
      if (!auth.ok) return fail(auth.status, auth.error);
      return action === 'settings' ? updateSettings(kv, input) : updateOverride(kv, input);
    }
    const interval = parseInterval(input.interval);
    if (method === 'GET' && action === 'board') {
      if (!interval) return fail(400, 'interval must be 30, 60, 180 or 300');
      const uid = String(input.uid ?? '');
      if (/^[\w-]{4,64}$/.test(uid)) await kv.zadd(K.online, Date.now(), uid);
      return ok(await buildBoard(kv, interval));
    }
    if (method === 'GET' && action === 'admin') {
      const auth = await authorizeAdmin(kv, adminKey, ['game', 'risk', 'overview']);
      if (!auth.ok) return fail(auth.status, auth.error);
      if (!interval) return fail(400, 'interval must be 30, 60, 180 or 300');
      return admin(kv, interval, kind);
    }
    return fail(400, 'Unknown action');
  } catch (err) {
    console.error('[live]', err);
    return fail(500, 'Live service unavailable');
  }
}

const respond = async (request: Request, input: Record<string, unknown>) => {
  const url = new URL(request.url);
  const r = await handleLive(request.method, url.searchParams.get('action') || '', input, request.headers.get('x-admin-key'), metaFrom((n) => request.headers.get(n)));
  return Response.json(r.body, { status: r.status, headers: { 'Cache-Control': 'no-store' } });
};

export function GET(request: Request) {
  return respond(request, Object.fromEntries(new URL(request.url).searchParams));
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  return respond(request, body && typeof body === 'object' ? body : {});
}
