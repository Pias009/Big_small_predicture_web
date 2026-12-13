/**
 * Big/Small game engine for the Node game server (server.ts): rounds, fixed odds, market bots,
 * settlement. Broadcasts go out over socket.io to every client.
 *
 * Each round's number comes from `draw` (server.ts passes the same HMAC draw as /api/draw), worked
 * out from the round's start time alone. Bets, pools and admin settings can't change it.
 */
import type {
  BetPick,
  Choice,
  IntervalSeconds,
  Round,
  Bet,
  User,
  GameSettings,
  PlatformStats,
  AdminLiveFeedPayload,
  OddsUpdatePayload,
  StateSyncPayload,
} from '../types/game.ts';
import { FIXED_ODDS, payoutMultiplier, getBetCategory, MAX_BET_CATEGORIES_PER_ROUND } from './wingo.ts';
import {
  DEFAULT_HOUSE_RISK_SETTINGS,
  initialRolling12hStats,
  resolveRiskOptimizedDigit,
  update12hRollingBankroll,
  updatePlayerSessions,
  type HouseRiskSettings,
  type PlayerSessionStats,
  type Rolling12hStats,
} from './houseRiskEngine.ts';

export const INTERVALS: IntervalSeconds[] = [30, 60, 180, 300];

type Broadcast = (event: string, payload: unknown) => void;

/** The drawn number (0-9) for the round of `interval` that started at `startMs`. */
export type DrawFn = (interval: IntervalSeconds, startMs: number) => number;

/** Fallback draw when none is given: a fresh random number per round. */
const randomDraw: DrawFn = () => {
  const buf = new Uint32Array(1);
  globalThis.crypto.getRandomValues(buf);
  return buf[0] % 10;
};

export type PlaceBetResult =
  | { ok: true; bet: Bet; updatedBalance: number }
  | { ok: false; message: string };

// crypto.randomUUID only exists in secure contexts (https/localhost); plain-http LAN access falls back.
const uid = (): string =>
  globalThis.crypto?.randomUUID?.() ??
  'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });

const timeLabel = () => new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

const PEER_NAMES = [
  'alpha_trader', 'satoshi_99', 'bullish_whale', 'quant_v',
  'degen_king', 'luna_phoenix', 'sol_sniper', 'neo_matrix',
  'vip_diamond', 'tiger_claw', 'fortune_hunter', 'apex_bull',
];

export const defaultUsers = (): User[] => {
  const now = new Date().toISOString();
  return [
    { id: 'user-1', username: 'apex_trader', balance: 5000.0, role: 'player', createdAt: now },
    { id: 'user-2', username: 'whale_highroller', balance: 25000.0, role: 'player', createdAt: now },
    { id: 'user-3', username: 'crypto_quant', balance: 3200.0, role: 'player', createdAt: now },
    { id: 'admin-1', username: 'admin_desk', balance: 100000.0, role: 'admin', createdAt: now },
  ];
};

export class GameEngine {
  private readonly users = new Map<string, User>();
  readonly settings: GameSettings = {
    houseCutPercent: 5.0,
    adminMode: 'PARI_MUTUEL_PURE',
    manualOverrideChoice: { 30: null, 60: null, 180: null, 300: null },
    isPaused: { 30: false, 60: false, 180: false, 300: false },
    marketBotsEnabled: false,
    houseRisk: { ...DEFAULT_HOUSE_RISK_SETTINGS },
  };
  private readonly stats: PlatformStats = {
    totalVolume: 0,
    netAdminProfit: 0,
    activePlayers: 0,
    currentOpenLiability: 0.0,
    rolling12h: initialRolling12hStats(),
  };
  private readonly activeRounds = new Map<IntervalSeconds, Round>();
  private readonly recentHistory = new Map<IntervalSeconds, Round[]>();
  private readonly betsLedger: Bet[] = [];
  private readonly allRoundsAudit: Round[] = [];
  private readonly playerSessions = new Map<string, PlayerSessionStats>();
  private readonly listeners = new Set<Broadcast>();
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(
    users: User[] = defaultUsers(),
    private readonly draw: DrawFn = randomDraw
  ) {
    users.forEach((u) => this.users.set(u.id, { ...u }));
    this.seedHistory();
    for (const interval of INTERVALS) this.createNewRound(interval);
  }

  /** Receive every broadcast event. Returns an unsubscribe function. */
  subscribe(fn: Broadcast): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(event: string, payload: unknown) {
    this.listeners.forEach((fn) => fn(event, payload));
  }

  start() {
    if (!this.timer) this.timer = setInterval(() => this.tick(), 1000);
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Connected clients, reported by the socket server. */
  setActivePlayers(n: number) {
    this.stats.activePlayers = n;
  }

  hasUser(id: string) {
    return this.users.has(id);
  }

  getUsers(): User[] {
    return Array.from(this.users.values());
  }

  // ---------------------------------------------------------------- rounds

  /** Fill the ribbons and trend boards with the draws for the periods before start-up. */
  private seedHistory() {
    for (const interval of INTERVALS) {
      const list: Round[] = [];
      const now = Date.now();
      for (let i = 20; i >= 1; i--) {
        const startMs = now - (i + 1) * interval * 1000;
        const digit = this.draw(interval, startMs);
        const r: Round = {
          id: uid(),
          interval_seconds: interval,
          status: 'settled',
          total_big_pool: 0,
          total_small_pool: 0,
          winning_choice: digit >= 5 ? 'BIG' : 'SMALL',
          winning_digit: digit,
          winning_multiplier: FIXED_ODDS.SIZE,
          house_profit: 0,
          settled_by: 'algorithm',
          starts_at: new Date(startMs).toISOString(),
          ends_at: new Date(startMs + interval * 1000).toISOString(),
          remaining_seconds: 0,
          multiplier_big: FIXED_ODDS.SIZE,
          multiplier_small: FIXED_ODDS.SIZE,
        };
        list.unshift(r);
        this.allRoundsAudit.push(r);
      }
      this.recentHistory.set(interval, list);
    }
  }

  /** Big/Small pay a fixed ×1.94: the stake back plus 94% profit. */
  private calculateOdds(interval: IntervalSeconds) {
    const multBig = FIXED_ODDS.SIZE;
    const multSmall = FIXED_ODDS.SIZE;
    const round = this.activeRounds.get(interval);
    if (round) {
      round.multiplier_big = multBig;
      round.multiplier_small = multSmall;
    }
    return { multBig, multSmall };
  }

  private createNewRound(interval: IntervalSeconds): Round {
    const now = new Date();
    const baseMult = FIXED_ODDS.SIZE;

    const round: Round = {
      id: uid(),
      interval_seconds: interval,
      status: 'open',
      // Pools show real stakes only (plus market bots, when an admin turns them on)
      total_big_pool: 0,
      total_small_pool: 0,
      winning_choice: null,
      winning_digit: null,
      winning_multiplier: 1.0,
      house_profit: 0.0,
      settled_by: 'algorithm',
      starts_at: now.toISOString(),
      ends_at: new Date(now.getTime() + interval * 1000).toISOString(),
      remaining_seconds: interval,
      multiplier_big: baseMult,
      multiplier_small: baseMult,
    };

    this.activeRounds.set(interval, round);
    this.calculateOdds(interval);
    return round;
  }

  private getAdminLiveFeedPayload(interval: IntervalSeconds): AdminLiveFeedPayload {
    const round = this.activeRounds.get(interval);
    const currentPool = round ? round.total_big_pool + round.total_small_pool : 0;
    const roundBets = round ? this.betsLedger.filter((b) => b.round_id === round.id) : [];
    const totalBigStake = roundBets.filter((b) => b.choice === 'BIG').reduce((s, b) => s + b.amount, 0);
    const totalSmallStake = roundBets.filter((b) => b.choice === 'SMALL').reduce((s, b) => s + b.amount, 0);

    const odds = this.calculateOdds(interval);
    const liabilityBig = totalBigStake * odds.multBig;
    const liabilitySmall = totalSmallStake * odds.multSmall;

    const overrideChoice = this.settings.manualOverrideChoice[interval] ?? null;
    const overrideDigit = this.settings.manualOverrideDigit?.[interval] ?? null;

    const naturalDigit = round ? this.draw(interval, Date.parse(round.starts_at)) : 0;
    const riskResult = resolveRiskOptimizedDigit(
      roundBets.map((b) => ({ userId: b.user_id, choice: b.choice, amount: b.amount })),
      naturalDigit,
      this.settings.houseRisk,
      this.stats.rolling12h,
      { digit: overrideDigit, choice: overrideChoice },
      this.playerSessions,
      round?.id
    );
    const algoWinner: Choice = riskResult.digit >= 5 ? 'BIG' : 'SMALL';

    return {
      intervalSeconds: interval,
      currentRoundPool: Number(currentPool.toFixed(2)),
      liabilityBig: Number(liabilityBig.toFixed(2)),
      liabilitySmall: Number(liabilitySmall.toFixed(2)),
      projectedAdminProfitIfBig: Number((currentPool - liabilityBig).toFixed(2)),
      projectedAdminProfitIfSmall: Number((currentPool - liabilitySmall).toFixed(2)),
      autoSelectedWinner: liabilityBig <= liabilitySmall ? 'BIG' : 'SMALL',
      override: overrideChoice || (overrideDigit !== null && overrideDigit !== undefined) ? { choice: overrideChoice, digit: overrideDigit } : null,
      algoSuggestion: {
        choice: algoWinner,
        digit: riskResult.digit,
        maxProfit: Number(riskResult.houseProfit.toFixed(2)),
        minLiability: Number(riskResult.payout.toFixed(2)),
      },
      riskReason: riskResult.reason,
    };
  }

  private broadcastAdminFeed(interval: IntervalSeconds) {
    this.emit('ADMIN_LIVE_FEED', this.getAdminLiveFeedPayload(interval));
  }

  private broadcastOdds(interval: IntervalSeconds) {
    const round = this.activeRounds.get(interval);
    if (!round) return;
    const odds = this.calculateOdds(interval);
    const payload: OddsUpdatePayload = {
      roundId: round.id,
      intervalSeconds: interval,
      totalBig: round.total_big_pool,
      totalSmall: round.total_small_pool,
      multiplierBig: odds.multBig,
      multiplierSmall: odds.multSmall,
    };
    this.emit('ODDS_UPDATE', payload);
  }

  private settleRound(interval: IntervalSeconds) {
    const round = this.activeRounds.get(interval);
    if (!round) return;

    round.status = 'settled';
    const roundBets = this.betsLedger.filter((b) => b.round_id === round.id);
    const { multBig, multSmall } = this.calculateOdds(interval);

    const overrideDigit = this.settings.manualOverrideDigit?.[interval];
    const overrideChoice = this.settings.manualOverrideChoice?.[interval];
    const naturalDigit = this.draw(interval, Date.parse(round.starts_at));

    const minimalBets = roundBets.map((b) => ({ userId: b.user_id, choice: b.choice, amount: b.amount }));
    const riskResult = resolveRiskOptimizedDigit(
      minimalBets,
      naturalDigit,
      this.settings.houseRisk,
      this.stats.rolling12h,
      { digit: overrideDigit, choice: overrideChoice },
      this.playerSessions,
      round.id
    );

    const winningDigit = riskResult.digit;
    const settledBy = riskResult.settledBy;

    // Reset one-time overrides after settlement
    if (this.settings.manualOverrideDigit) this.settings.manualOverrideDigit[interval] = null;
    if (this.settings.manualOverrideChoice) this.settings.manualOverrideChoice[interval] = null;

    const winningChoice: Choice = winningDigit >= 5 ? 'BIG' : 'SMALL';
    const winningMultiplier = winningChoice === 'BIG' ? multBig : multSmall;

    const userOutcomes: Record<
      string,
      { outcome: 'won' | 'lost'; winAmount: number; lossAmount: number; choice: BetPick; stake: number; multiplier: number }
    > = {};

    let totalUserPayout = 0;
    for (const bet of roundBets) {
      const mult = payoutMultiplier(bet.choice, winningDigit);
      const payout = Number((bet.amount * mult).toFixed(2));
      bet.payout = payout;
      bet.status = payout > 0 ? 'won' : 'lost';
      totalUserPayout += payout;

      if (payout > 0) {
        const user = this.users.get(bet.user_id);
        if (user) user.balance = Number((user.balance + payout).toFixed(2));
      }

      const o = (userOutcomes[bet.user_id] ??= {
        outcome: 'lost', winAmount: 0, lossAmount: 0, choice: bet.choice, stake: 0, multiplier: mult,
      });
      o.stake = Number((o.stake + bet.amount).toFixed(2));
      if (payout > 0) {
        o.winAmount = Number((o.winAmount + payout).toFixed(2));
        o.outcome = 'won';
        o.multiplier = mult;
        o.choice = bet.choice; // report the pick that paid
      } else {
        o.lossAmount = Number((o.lossAmount + bet.amount).toFixed(2));
      }
    }

    const userBetsTotal = roundBets.reduce((sum, b) => sum + b.amount, 0);
    const houseProfit = Number((userBetsTotal - totalUserPayout).toFixed(2));

    round.winning_choice = winningChoice;
    round.winning_digit = winningDigit;
    round.winning_multiplier = winningMultiplier;
    round.house_profit = houseProfit;
    round.settled_by = settledBy;
    round.remaining_seconds = 0;

    this.stats.totalVolume = Number((this.stats.totalVolume + userBetsTotal).toFixed(2));
    this.stats.netAdminProfit = Number((this.stats.netAdminProfit + houseProfit).toFixed(2));
    if (this.stats.rolling12h) {
      this.stats.rolling12h = update12hRollingBankroll(
        this.stats.rolling12h,
        userBetsTotal,
        houseProfit,
        Date.now(),
        this.settings.houseRisk
      );
    }
    if (minimalBets.length > 0) {
      updatePlayerSessions(this.playerSessions, minimalBets, winningDigit);
    }

    const historyList = this.recentHistory.get(interval) || [];
    historyList.unshift({ ...round });
    if (historyList.length > 50) historyList.pop();
    this.recentHistory.set(interval, historyList);
    this.allRoundsAudit.unshift({ ...round });

    this.users.forEach((u) => this.emit('USER_UPDATED', u));

    const userBalances: Record<string, number> = {};
    this.users.forEach((u, id) => (userBalances[id] = u.balance));

    this.emit('ROUND_RESULT', {
      roundId: round.id,
      intervalSeconds: interval,
      winningChoice,
      winningDigit,
      multiplier: winningMultiplier,
      userPayout: totalUserPayout,
      isWinner: totalUserPayout > 0,
      totalBig: round.total_big_pool,
      totalSmall: round.total_small_pool,
      houseProfit,
      settledBy,
      userBalances,
      userOutcomes,
    });

    // Roll straight into the next round
    const nextRound = this.createNewRound(interval);
    this.broadcastOdds(interval);
    this.broadcastAdminFeed(interval);
    this.emit('NEW_ROUND', nextRound);
    this.emit('TIMER_TICK', { roundId: nextRound.id, intervalSeconds: interval, remainingSeconds: interval, status: 'open' });
  }

  /** One-second engine tick: countdowns, lock window, settlement, market bots. */
  private tick() {
    for (const interval of INTERVALS) {
      if (this.settings.isPaused[interval]) continue;
      const round = this.activeRounds.get(interval);
      if (!round || round.status === 'settled') continue;

      round.remaining_seconds -= 1;
      if (round.remaining_seconds <= 5 && round.status === 'open') round.status = 'locked';

      this.emit('TIMER_TICK', {
        roundId: round.id,
        intervalSeconds: interval,
        remainingSeconds: Math.max(0, round.remaining_seconds),
        status: round.status,
      });
      this.broadcastAdminFeed(interval);

      if (round.remaining_seconds <= 0) {
        this.settleRound(interval);
      } else if (this.settings.marketBotsEnabled && round.status === 'open' && Math.random() < 0.38) {
        const botChoice: Choice = Math.random() < 0.5 ? 'BIG' : 'SMALL';
        const botAmount = Math.floor(10 + Math.random() * 220);
        if (botChoice === 'BIG') round.total_big_pool = Number((round.total_big_pool + botAmount).toFixed(2));
        else round.total_small_pool = Number((round.total_small_pool + botAmount).toFixed(2));
        this.calculateOdds(interval);
        this.broadcastOdds(interval);
        this.broadcastAdminFeed(interval);
        const roll = Math.random();
        const feedPick: BetPick =
          roll < 0.7 ? botChoice : roll < 0.9 ? (['GREEN', 'RED', 'VIOLET'] as const)[Math.floor(Math.random() * 3)] : (`N${Math.floor(Math.random() * 10)}` as BetPick);
        this.emit('LIVE_PEER_BET', {
          id: uid(),
          username: PEER_NAMES[Math.floor(Math.random() * PEER_NAMES.length)],
          choice: feedPick,
          amount: botAmount,
          time: timeLabel(),
          intervalSeconds: interval,
        });
      }
    }
  }

  // ---------------------------------------------------------------- queries & commands

  getFullState(userId: string): StateSyncPayload {
    const currentUser = this.users.get(userId) || this.users.get('user-1')!;
    const rounds = {} as Record<IntervalSeconds, Round>;
    const recentHistory = {} as Record<IntervalSeconds, Round[]>;
    const liveFeed = {} as Record<IntervalSeconds, AdminLiveFeedPayload>;

    for (const interval of INTERVALS) {
      const r = this.activeRounds.get(interval);
      if (r) rounds[interval] = r;
      recentHistory[interval] = (this.recentHistory.get(interval) || []).slice(0, 20);
      liveFeed[interval] = this.getAdminLiveFeedPayload(interval);
    }

    return {
      currentUser,
      usersList: this.getUsers(),
      settings: this.settings,
      stats: { ...this.stats },
      rounds,
      recentHistory,
      userBets: this.betsLedger.filter((b) => b.user_id === currentUser.id).slice(0, 30),
      allRecentRoundsAudit: this.allRoundsAudit.slice(0, 40),
      liveFeed,
    };
  }

  placeBet(payload: { userId: string; intervalSeconds?: IntervalSeconds; choice: BetPick; amount: number }): PlaceBetResult {
    const user = this.users.get(payload.userId);
    if (!user) return { ok: false, message: 'User account not found' };

    const amount = Number(payload.amount);
    if (isNaN(amount) || amount <= 0) return { ok: false, message: 'Invalid bet amount' };
    if (user.balance < amount) return { ok: false, message: 'Insufficient funds. Please top up your balance.' };

    const interval: IntervalSeconds = payload.intervalSeconds || 30;
    let round = this.activeRounds.get(interval);
    if (!round || round.status === 'settled') round = this.createNewRound(interval);

    if (round.status === 'paused') return { ok: false, message: 'Round is currently paused by admin.' };
    if (round.status === 'locked' || round.remaining_seconds <= 5) {
      return { ok: false, message: 'Betting is locked (closes 5s before round end). Wait for next round.' };
    }

    // Anti-Hedging: Max 2 categories per round
    const userRoundBets = this.betsLedger.filter((b) => b.round_id === round.id && b.user_id === user.id);
    const activeCategories = new Set(userRoundBets.map((b) => getBetCategory(b.choice)));
    const targetCategory = getBetCategory(payload.choice);
    if (!activeCategories.has(targetCategory) && activeCategories.size >= MAX_BET_CATEGORIES_PER_ROUND) {
      return { ok: false, message: 'Max 2 bet categories allowed per round (e.g. Size + Color). Cross-hedging across all 3 is restricted.' };
    }

    user.balance = Number((user.balance - amount).toFixed(2));
    // Size bets feed the pari-mutuel pools; colour and number bets are fixed-odds
    if (payload.choice === 'BIG') round.total_big_pool = Number((round.total_big_pool + amount).toFixed(2));
    else if (payload.choice === 'SMALL') round.total_small_pool = Number((round.total_small_pool + amount).toFixed(2));

    const bet: Bet = {
      id: uid(),
      round_id: round.id,
      user_id: user.id,
      username: user.username,
      choice: payload.choice,
      amount,
      payout: 0,
      created_at: new Date().toISOString(),
      status: 'pending',
    };
    this.betsLedger.unshift(bet);

    this.calculateOdds(round.interval_seconds);
    this.broadcastOdds(round.interval_seconds);
    this.broadcastAdminFeed(round.interval_seconds);
    this.emit('USER_UPDATED', user);
    this.emit('LIVE_PEER_BET', {
      id: bet.id,
      username: user.username,
      choice: payload.choice,
      amount,
      time: timeLabel(),
      intervalSeconds: round.interval_seconds,
    });

    return { ok: true, bet, updatedBalance: user.balance };
  }

  updateSettings(payload: {
    houseCutPercent?: number;
    marketBotsEnabled?: boolean;
    houseRisk?: Partial<HouseRiskSettings>;
  }) {
    if (payload.houseCutPercent !== undefined) {
      this.settings.houseCutPercent = Math.min(Math.max(Number(payload.houseCutPercent), 1.0), 20.0);
    }
    if (payload.marketBotsEnabled !== undefined) this.settings.marketBotsEnabled = payload.marketBotsEnabled;
    if (payload.houseRisk) {
      this.settings.houseRisk = {
        ...(this.settings.houseRisk || DEFAULT_HOUSE_RISK_SETTINGS),
        ...payload.houseRisk,
      };
    }

    for (const interval of INTERVALS) {
      this.calculateOdds(interval);
      this.broadcastOdds(interval);
      this.broadcastAdminFeed(interval);
    }
    this.emit('SETTINGS_UPDATED', this.settings);
  }

  /** Pause refunds the round's pending bets; resume reopens it. */
  togglePause(payload: { intervalSeconds: IntervalSeconds }) {
    const interval = payload.intervalSeconds;
    this.settings.isPaused[interval] = !this.settings.isPaused[interval];

    const round = this.activeRounds.get(interval);
    if (round) {
      if (this.settings.isPaused[interval]) {
        round.status = 'paused';
        const refunded = new Set<string>();
        for (const b of this.betsLedger.filter((b) => b.round_id === round.id && b.status === 'pending')) {
          b.status = 'refunded';
          const u = this.users.get(b.user_id);
          if (u) {
            u.balance = Number((u.balance + b.amount).toFixed(2));
            refunded.add(u.id);
          }
        }
        refunded.forEach((id) => this.emit('USER_UPDATED', this.users.get(id)));
      } else {
        round.status = 'open';
      }
      this.emit('TIMER_TICK', {
        roundId: round.id,
        intervalSeconds: interval,
        remainingSeconds: round.remaining_seconds,
        status: round.status,
      });
    }
    this.emit('SETTINGS_UPDATED', this.settings);
  }

  forceOutcome(payload: {
    intervalSeconds: IntervalSeconds;
    choice?: Choice | 'GREEN' | 'RED' | 'VIOLET' | null;
    digit?: number | null;
    color?: 'GREEN' | 'RED' | 'VIOLET' | null;
    clear?: boolean;
  }) {
    const interval = payload.intervalSeconds;
    if (!this.settings.manualOverrideDigit) {
      this.settings.manualOverrideDigit = { 30: null, 60: null, 180: null, 300: null };
    }
    if (payload.clear) {
      this.settings.manualOverrideChoice[interval] = null;
      this.settings.manualOverrideDigit[interval] = null;
    } else if (typeof payload.digit === 'number' && payload.digit >= 0 && payload.digit <= 9) {
      this.settings.manualOverrideDigit[interval] = payload.digit;
      this.settings.manualOverrideChoice[interval] = payload.choice ?? (payload.digit >= 5 ? 'BIG' : 'SMALL');
    } else {
      // Clear any previously forced digit when switching to a side/color override
      this.settings.manualOverrideDigit[interval] = null;
      this.settings.manualOverrideChoice[interval] = payload.choice ?? payload.color ?? null;
    }
    this.broadcastAdminFeed(interval);
    this.emit('SETTINGS_UPDATED', this.settings);
  }

  /** Create a player account on first sign-in at 0 (money arrives through approved deposits); existing accounts are left untouched. */
  ensureUser(id: string, username: string, startingBalance = 0): User {
    let user = this.users.get(id);
    if (!user) {
      user = { id, username, balance: startingBalance, role: 'player', createdAt: new Date().toISOString() };
      this.users.set(id, user);
      this.emit('USER_UPDATED', user);
    }
    return user;
  }

  topUp(userId: string, amount: number): User | null {
    const user = this.users.get(userId);
    if (!user) return null;
    user.balance = Number((user.balance + (Number(amount) || 1000)).toFixed(2));
    this.emit('USER_UPDATED', user);
    return user;
  }

  setBalance(userId: string, balance: number): User | null {
    const user = this.users.get(userId);
    if (!user) return null;
    user.balance = Number(Number(balance).toFixed(2));
    this.emit('USER_UPDATED', user);
    return user;
  }
}
