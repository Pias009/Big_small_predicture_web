/**
 * Big/Small game engine: rounds, pari-mutuel odds, market bots, settlement.
 *
 * Runs unchanged in two places:
 *  - server.ts, where broadcasts go out over socket.io to every client;
 *  - the browser (see localSocket.ts) when no game server is reachable, e.g. a static Vercel deploy.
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
import { payoutMultiplier } from './wingo.ts';

export const INTERVALS: IntervalSeconds[] = [30, 60, 180, 300];

type Broadcast = (event: string, payload: unknown) => void;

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
    adminMode: 'MAX_PROFIT',
    manualOverrideChoice: { 30: null, 60: null, 180: null, 300: null },
    isPaused: { 30: false, 60: false, 180: false, 300: false },
    marketBotsEnabled: true,
  };
  private readonly stats: PlatformStats = {
    totalVolume: 84520.0,
    netAdminProfit: 7120.5,
    activePlayers: 42,
    currentOpenLiability: 0.0,
  };
  private readonly activeRounds = new Map<IntervalSeconds, Round>();
  private readonly recentHistory = new Map<IntervalSeconds, Round[]>();
  private readonly betsLedger: Bet[] = [];
  private readonly allRoundsAudit: Round[] = [];
  private readonly listeners = new Set<Broadcast>();
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(users: User[] = defaultUsers()) {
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

  hasUser(id: string) {
    return this.users.has(id);
  }

  getUsers(): User[] {
    return Array.from(this.users.values());
  }

  // ---------------------------------------------------------------- rounds

  /** Seed history so the ribbons and trend boards are full on start. */
  private seedHistory() {
    const choices: Choice[] = ['BIG', 'SMALL'];
    for (const interval of INTERVALS) {
      const list: Round[] = [];
      const now = Date.now();
      for (let i = 20; i >= 1; i--) {
        const choice = choices[Math.floor(Math.random() * choices.length)];
        const digit = choice === 'BIG' ? 5 + Math.floor(Math.random() * 5) : Math.floor(Math.random() * 5);
        const bigPool = Math.round((400 + Math.random() * 1600) * 100) / 100;
        const smallPool = Math.round((400 + Math.random() * 1600) * 100) / 100;
        const total = bigPool + smallPool;
        const net = total * (1 - this.settings.houseCutPercent / 100);
        const mult = choice === 'BIG' ? net / (bigPool || 1) : net / (smallPool || 1);
        const winningMult = Math.min(Math.max(Number(mult.toFixed(2)), 1.2), 3.5);
        const houseCut = total * (this.settings.houseCutPercent / 100);

        const r: Round = {
          id: uid(),
          interval_seconds: interval,
          status: 'settled',
          total_big_pool: bigPool,
          total_small_pool: smallPool,
          winning_choice: choice,
          winning_digit: digit,
          winning_multiplier: winningMult,
          house_profit: Number(houseCut.toFixed(2)),
          settled_by: Math.random() > 0.8 ? 'admin_override' : 'algorithm',
          starts_at: new Date(now - (i + 1) * interval * 1000).toISOString(),
          ends_at: new Date(now - i * interval * 1000).toISOString(),
          remaining_seconds: 0,
          multiplier_big: Number((net / (bigPool || 1)).toFixed(2)),
          multiplier_small: Number((net / (smallPool || 1)).toFixed(2)),
        };
        list.unshift(r);
        this.allRoundsAudit.push(r);
      }
      this.recentHistory.set(interval, list);
    }
  }

  /** Pari-mutuel multipliers: net pool / winning side, bounded to [1.05x, 10x]. */
  private calculateOdds(interval: IntervalSeconds) {
    const round = this.activeRounds.get(interval);
    if (!round) return { multBig: 1.95, multSmall: 1.95 };

    const houseCut = this.settings.houseCutPercent / 100;
    const big = round.total_big_pool;
    const small = round.total_small_pool;
    const total = big + small;

    if (total === 0) {
      const baseMult = Number((2 * (1 - houseCut)).toFixed(2));
      return { multBig: baseMult, multSmall: baseMult };
    }

    const netPool = total * (1 - houseCut);
    let multBig = big > 0 ? netPool / big : 2 * (1 - houseCut);
    let multSmall = small > 0 ? netPool / small : 2 * (1 - houseCut);
    multBig = Math.min(Math.max(Number(multBig.toFixed(2)), 1.05), 10.0);
    multSmall = Math.min(Math.max(Number(multSmall.toFixed(2)), 1.05), 10.0);

    round.multiplier_big = multBig;
    round.multiplier_small = multSmall;
    return { multBig, multSmall };
  }

  private createNewRound(interval: IntervalSeconds): Round {
    const now = new Date();
    const houseCut = this.settings.houseCutPercent / 100;
    const baseMult = Number((2 * (1 - houseCut)).toFixed(2));

    const round: Round = {
      id: uid(),
      interval_seconds: interval,
      status: 'open',
      // Base liquidity for a realistic market
      total_big_pool: Math.floor(100 + Math.random() * 200),
      total_small_pool: Math.floor(100 + Math.random() * 200),
      winning_choice: null,
      winning_digit: null,
      winning_multiplier: 1.0,
      house_profit: 0.0,
      settled_by: 'algorithm',
      forced_choice: this.settings.manualOverrideChoice[interval] || null,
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

    return {
      intervalSeconds: interval,
      currentRoundPool: Number(currentPool.toFixed(2)),
      liabilityBig: Number(liabilityBig.toFixed(2)),
      liabilitySmall: Number(liabilitySmall.toFixed(2)),
      projectedAdminProfitIfBig: Number((currentPool - liabilityBig).toFixed(2)),
      projectedAdminProfitIfSmall: Number((currentPool - liabilitySmall).toFixed(2)),
      autoSelectedWinner: liabilityBig <= liabilitySmall ? 'BIG' : 'SMALL',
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

    const totalBigStake = roundBets.filter((b) => b.choice === 'BIG').reduce((s, b) => s + b.amount, 0);
    const totalSmallStake = roundBets.filter((b) => b.choice === 'SMALL').reduce((s, b) => s + b.amount, 0);
    const totalPool = round.total_big_pool + round.total_small_pool;
    const houseEdgePercent = this.settings.houseCutPercent / 100;

    const liabilityBig = totalBigStake * multBig;
    const liabilitySmall = totalSmallStake * multSmall;

    let winningChoice: Choice = 'BIG';
    let settledBy: 'algorithm' | 'admin_override' = 'algorithm';

    const forced = this.settings.manualOverrideChoice[interval] || round.forced_choice;
    if (forced) {
      winningChoice = forced;
      settledBy = 'admin_override';
    } else if (this.settings.adminMode === 'MAX_PROFIT') {
      // Outcome with the lowest payout liability to players
      if (liabilityBig < liabilitySmall) winningChoice = 'BIG';
      else if (liabilitySmall < liabilityBig) winningChoice = 'SMALL';
      else winningChoice = totalBigStake <= totalSmallStake ? 'BIG' : 'SMALL';
    } else if (this.settings.adminMode === 'MANUAL_OVERRIDE') {
      winningChoice = Math.random() < 0.5 ? 'BIG' : 'SMALL';
      settledBy = 'admin_override';
    } else {
      // PARI_MUTUEL_PURE: fair roll
      winningChoice = Math.random() < 0.5 ? 'BIG' : 'SMALL';
    }

    const winningDigit =
      winningChoice === 'BIG' ? 5 + Math.floor(Math.random() * 5) : Math.floor(Math.random() * 5);
    const winningMultiplier = winningChoice === 'BIG' ? multBig : multSmall;

    const userOutcomes: Record<
      string,
      { outcome: 'won' | 'lost'; winAmount: number; lossAmount: number; choice: BetPick; stake: number; multiplier: number }
    > = {};

    let totalUserPayout = 0;
    for (const bet of roundBets) {
      const sizeMult = bet.choice === 'BIG' ? multBig : multSmall;
      const mult = payoutMultiplier(bet.choice, winningDigit, sizeMult);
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
    const houseProfit = Number((totalPool * houseEdgePercent + (userBetsTotal - totalUserPayout)).toFixed(2));

    round.winning_choice = winningChoice;
    round.winning_digit = winningDigit;
    round.winning_multiplier = winningMultiplier;
    round.house_profit = houseProfit;
    round.settled_by = settledBy;
    round.remaining_seconds = 0;

    this.stats.totalVolume = Number((this.stats.totalVolume + totalPool).toFixed(2));
    this.stats.netAdminProfit = Number((this.stats.netAdminProfit + Math.max(houseProfit, 0)).toFixed(2));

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

    // A manual override applies to one round only
    this.settings.manualOverrideChoice[interval] = null;
    this.emit('SETTINGS_UPDATED', this.settings);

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
      stats: { ...this.stats, activePlayers: Math.floor(35 + Math.random() * 20) },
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

  forceOutcome(payload: { intervalSeconds?: IntervalSeconds; forcedChoice: Choice | null }) {
    const interval = payload.intervalSeconds || 30;
    this.settings.manualOverrideChoice[interval] = payload.forcedChoice;
    const round = this.activeRounds.get(interval);
    if (round) {
      round.forced_choice = payload.forcedChoice;
      if (payload.forcedChoice) round.settled_by = 'admin_override';
    }
    this.broadcastAdminFeed(interval);
    this.emit('SETTINGS_UPDATED', this.settings);
  }

  updateSettings(payload: { houseCutPercent?: number; adminMode?: GameSettings['adminMode']; marketBotsEnabled?: boolean }) {
    if (payload.houseCutPercent !== undefined) {
      this.settings.houseCutPercent = Math.min(Math.max(Number(payload.houseCutPercent), 1.0), 20.0);
    }
    if (payload.adminMode !== undefined) this.settings.adminMode = payload.adminMode;
    if (payload.marketBotsEnabled !== undefined) this.settings.marketBotsEnabled = payload.marketBotsEnabled;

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

  forceSettleNow(payload: { intervalSeconds?: IntervalSeconds }) {
    this.settleRound(payload.intervalSeconds || 30);
  }

  /** Create a player account on first sign-in; existing accounts are left untouched. */
  ensureUser(id: string, username: string, startingBalance = 1000): User {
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
}
