/**
 * Browser game engine for static hosts (Vercel): one shared board for every device.
 *
 * - Rounds sit on fixed wall-clock boundaries (multiples of 30s / 1m / 3m / 5m), timed on the
 *   server's clock, so every device counts down together.
 * - Each period's number comes from /api/draw, the same for everyone and revealed only after the
 *   period ends.
 * - Bets and balances belong to the player on this device.
 *
 * Speaks the same events as GameEngine, so LocalSocket and the app don't change.
 */
import type {
  AdminLiveFeedPayload,
  Bet,
  BetPick,
  Choice,
  GameSettings,
  IntervalSeconds,
  PlatformStats,
  Round,
  StateSyncPayload,
  User,
} from '../types/game.ts';
import { FIXED_ODDS, payoutMultiplier, getBetCategory, MAX_BET_CATEGORIES_PER_ROUND } from './wingo.ts';
import { INTERVALS, defaultUsers, type PlaceBetResult } from './gameEngine.ts';
import { fetchDraws, localDigit, type DrawResult } from './drawSource.ts';

type Listener = (event: string, payload: unknown) => void;

const HISTORY = 20;
const LOCK_SECONDS = 5;
const roundId = (interval: number, startMs: number) => `${interval}-${startMs}`;
const parseRoundId = (id: string) => {
  const [i, s] = id.split('-').map(Number);
  return { interval: i as IntervalSeconds, startMs: s };
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const uid = () =>
  globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

export class ClockEngine {
  private readonly users = new Map<string, User>();
  private bets: Bet[];
  private readonly listeners = new Set<Listener>();
  private readonly history = {} as Record<IntervalSeconds, Round[]>;
  private readonly active = {} as Record<IntervalSeconds, Round>;
  private readonly settling = new Set<IntervalSeconds>();
  private offset = 0;
  private shared = false;
  private timer: ReturnType<typeof setInterval> | null = null;

  readonly settings: GameSettings = {
    houseCutPercent: 3,
    adminMode: 'PARI_MUTUEL_PURE',
    manualOverrideChoice: { 30: null, 60: null, 180: null, 300: null },
    isPaused: { 30: false, 60: false, 180: false, 300: false },
    marketBotsEnabled: false,
  };
  private readonly stats: PlatformStats = { totalVolume: 0, netAdminProfit: 0, activePlayers: 0, currentOpenLiability: 0 };

  /** Resolves once the board has been loaded from /api/draw (or the local fallback). */
  readonly ready: Promise<void>;

  constructor(users: User[] = defaultUsers(), bets: Bet[] = [], private readonly onBetsChanged: (bets: Bet[]) => void = () => {}) {
    users.forEach((u) => this.users.set(u.id, { ...u }));
    this.bets = bets;
    this.ready = this.init();
  }

  /** True when results come from the shared /api/draw endpoint. */
  get isShared() {
    return this.shared;
  }

  subscribe(fn: Listener) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(event: string, payload?: unknown) {
    this.listeners.forEach((fn) => fn(event, payload));
  }

  private now() {
    return Date.now() + this.offset;
  }

  // ---------------------------------------------------------------- board

  private async init() {
    const fetched = await Promise.all(INTERVALS.map((i) => fetchDraws(i, HISTORY)));
    const first = fetched.find(Boolean);
    if (first) {
      this.offset = first.offset;
      this.shared = true;
    }
    INTERVALS.forEach((interval, k) => {
      const results = fetched[k]?.results ?? this.localHistory(interval);
      this.history[interval] = results.map((r) => this.settledRound(interval, r));
      this.active[interval] = this.openRound(interval, this.currentStart(interval));
    });
    this.reconcileBets();
    this.timer = setInterval(() => this.tick(), 100);
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private currentStart(interval: IntervalSeconds) {
    const len = interval * 1000;
    return Math.floor(this.now() / len) * len;
  }

  private localHistory(interval: IntervalSeconds): DrawResult[] {
    const len = interval * 1000;
    const last = this.currentStart(interval) - len;
    return Array.from({ length: HISTORY }, (_, i) => {
      const startMs = last - i * len;
      return { startMs, digit: localDigit(interval, startMs) };
    });
  }

  private openRound(interval: IntervalSeconds, startMs: number): Round {
    const end = startMs + interval * 1000;
    const remaining = Math.max(0, Math.ceil((end - this.now()) / 1000));
    return {
      id: roundId(interval, startMs),
      interval_seconds: interval,
      status: remaining <= LOCK_SECONDS ? 'locked' : 'open',
      total_big_pool: 0,
      total_small_pool: 0,
      winning_choice: null,
      winning_digit: null,
      winning_multiplier: 1,
      house_profit: 0,
      settled_by: 'algorithm',
      starts_at: new Date(startMs).toISOString(),
      ends_at: new Date(end).toISOString(),
      remaining_seconds: remaining,
      multiplier_big: FIXED_ODDS.SIZE,
      multiplier_small: FIXED_ODDS.SIZE,
    };
  }

  private settledRound(interval: IntervalSeconds, r: DrawResult): Round {
    return {
      ...this.openRound(interval, r.startMs),
      status: 'settled',
      remaining_seconds: 0,
      winning_digit: r.digit,
      winning_choice: r.digit >= 5 ? 'BIG' : 'SMALL',
      winning_multiplier: FIXED_ODDS.SIZE,
    };
  }

  private tick() {
    for (const interval of INTERVALS) {
      const round = this.active[interval];
      if (!round || this.settling.has(interval)) continue;
      const end = Date.parse(round.ends_at);
      const remaining = Math.max(0, Math.ceil((end - this.now()) / 1000));
      if (remaining !== round.remaining_seconds) {
        round.remaining_seconds = remaining;
        if (remaining <= LOCK_SECONDS && round.status === 'open') round.status = 'locked';
        this.emit('TIMER_TICK', { roundId: round.id, intervalSeconds: interval, remainingSeconds: remaining, status: round.status });
      }
      if (this.now() >= end) void this.settle(interval, round);
    }
  }

  /** The shared result for a finished period; retries rapidly at round boundary with zero stall. */
  private async resultFor(interval: IntervalSeconds, startMs: number): Promise<number> {
    if (this.shared) {
      for (let attempt = 0; attempt < 15; attempt++) {
        const data = await fetchDraws(interval, 3);
        const hit = data?.results.find((r) => r.startMs === startMs);
        if (hit) {
          this.offset = data!.offset;
          return hit.digit;
        }
        await sleep(60);
      }
    }
    return localDigit(interval, startMs);
  }

  private async settle(interval: IntervalSeconds, round: Round) {
    this.settling.add(interval);
    const startMs = Date.parse(round.starts_at);
    const digit = await this.resultFor(interval, startMs);
    const settled = this.settledRound(interval, { startMs, digit });

    const outcomes = this.applyResult(round.id, digit);
    this.history[interval] = [settled, ...(this.history[interval] || [])].slice(0, 50);

    const userBalances: Record<string, number> = {};
    this.users.forEach((u, id) => (userBalances[id] = u.balance));
    this.emit('ROUND_RESULT', {
      roundId: round.id,
      intervalSeconds: interval,
      winningChoice: settled.winning_choice as Choice,
      winningDigit: digit,
      multiplier: FIXED_ODDS.SIZE,
      userPayout: Object.values(outcomes).reduce((s, o) => s + o.winAmount, 0),
      isWinner: Object.values(outcomes).some((o) => o.outcome === 'won'),
      totalBig: 0,
      totalSmall: 0,
      houseProfit: 0,
      settledBy: 'algorithm',
      userBalances,
      userOutcomes: outcomes,
    });

    // Next round on the clock boundary. If this tab slept through several periods, reload the board.
    const nextStart = this.currentStart(interval);
    const expected = startMs + interval * 1000;
    if (nextStart > expected) {
      const data = await fetchDraws(interval, HISTORY);
      this.history[interval] = (data?.results ?? this.localHistory(interval)).map((r) => this.settledRound(interval, r));
      this.reconcileBets();
      this.emit('RESYNC');
    }
    const next = this.openRound(interval, Math.max(nextStart, expected));
    this.active[interval] = next;
    this.settling.delete(interval);
    this.emit('NEW_ROUND', next);
    this.emit('TIMER_TICK', { roundId: next.id, intervalSeconds: interval, remainingSeconds: next.remaining_seconds, status: next.status });
  }

  /** Pay out every pending bet on a round; returns per-user outcomes. */
  private applyResult(id: string, digit: number) {
    const outcomes: Record<
      string,
      { outcome: 'won' | 'lost'; winAmount: number; lossAmount: number; choice: BetPick; stake: number; multiplier: number }
    > = {};
    const touched = new Set<string>();
    for (const bet of this.bets) {
      if (bet.round_id !== id || bet.status !== 'pending') continue;
      const mult = payoutMultiplier(bet.choice, digit);
      const payout = Number((bet.amount * mult).toFixed(2));
      bet.payout = payout;
      bet.status = payout > 0 ? 'won' : 'lost';
      const user = this.users.get(bet.user_id);
      if (user && payout > 0) user.balance = Number((user.balance + payout).toFixed(2));
      touched.add(bet.user_id);

      const o = (outcomes[bet.user_id] ??= { outcome: 'lost', winAmount: 0, lossAmount: 0, choice: bet.choice, stake: 0, multiplier: mult });
      o.stake = Number((o.stake + bet.amount).toFixed(2));
      if (payout > 0) {
        o.outcome = 'won';
        o.winAmount = Number((o.winAmount + payout).toFixed(2));
        o.multiplier = mult;
        o.choice = bet.choice;
      } else {
        o.lossAmount = Number((o.lossAmount + bet.amount).toFixed(2));
      }
    }
    if (touched.size) {
      touched.forEach((id) => this.emit('USER_UPDATED', this.users.get(id)));
      this.onBetsChanged(this.bets);
    }
    return outcomes;
  }

  /** After a reload: settle bets whose period has a known result, refund ones too old to look up. */
  private reconcileBets() {
    let changed = false;
    for (const bet of this.bets) {
      if (bet.status !== 'pending') continue;
      const { interval } = parseRoundId(bet.round_id);
      if (this.active[interval]?.id === bet.round_id) continue;
      const done = this.history[interval]?.find((r) => r.id === bet.round_id);
      if (done) {
        this.applyResult(bet.round_id, done.winning_digit ?? 0);
      } else {
        bet.status = 'refunded';
        const user = this.users.get(bet.user_id);
        if (user) user.balance = Number((user.balance + bet.amount).toFixed(2));
        changed = true;
      }
    }
    if (changed) {
      this.users.forEach((u) => this.emit('USER_UPDATED', u));
      this.onBetsChanged(this.bets);
    }
  }

  // ---------------------------------------------------------------- players

  hasUser(id: string) {
    return this.users.has(id);
  }

  getUsers() {
    return Array.from(this.users.values());
  }

  /** New players start at 0: money only arrives through approved deposits (and referral bonuses). */
  ensureUser(id: string, username: string, startingBalance = 0): User {
    let user = this.users.get(id);
    if (!user) {
      user = { id, username, balance: startingBalance, role: 'player', createdAt: new Date().toISOString() };
      this.users.set(id, user);
      this.emit('USER_UPDATED', user);
    }
    return user;
  }

  /** Mirror the server wallet (api/_wallet.ts), which is the only balance that counts. */
  setBalance(userId: string, balance: number): User | null {
    const user = this.users.get(userId);
    if (!user) return null;
    user.balance = Number(balance.toFixed(2));
    this.emit('USER_UPDATED', user);
    return user;
  }

  /** Take back a bet shown before the server answered, when the server refused it. */
  dropBet(betId: string): User | null {
    const bet = this.bets.find((b) => b.id === betId);
    if (!bet) return null;
    this.bets = this.bets.filter((b) => b.id !== betId);
    const user = this.users.get(bet.user_id);
    if (user && bet.status === 'pending') {
      user.balance = Number((user.balance + bet.amount).toFixed(2));
      this.emit('USER_UPDATED', user);
    }
    this.onBetsChanged(this.bets);
    return user ?? null;
  }

  /** The running round with this id, or one that already finished on this device. */
  private findRound(interval: IntervalSeconds, id: string): Round | null {
    const active = this.active[interval];
    if (active?.id === id) return active;
    return this.history[interval]?.find((r) => r.id === id) ?? null;
  }

  placeBet(payload: {
    userId: string;
    intervalSeconds?: IntervalSeconds;
    roundId?: string;
    choice: BetPick;
    amount: number;
    betId?: string;
  }): PlaceBetResult {
    const user = this.users.get(payload.userId);
    if (!user) return { ok: false, message: 'User account not found' };
    const amount = Number(payload.amount);
    if (isNaN(amount) || amount <= 0) return { ok: false, message: 'Invalid bet amount' };
    // A betId means the server already accepted the bet and took the stake from the wallet: record
    // it whatever this device's balance copy or timer says, or the player loses track of money they spent.
    const serverAccepted = !!payload.betId;
    if (!serverAccepted && user.balance < amount) return { ok: false, message: 'Insufficient funds. Please top up your balance.' };

    const interval: IntervalSeconds = payload.intervalSeconds || 30;
    const round = serverAccepted && payload.roundId ? this.findRound(interval, payload.roundId) : this.active[interval];
    if (!round || (!serverAccepted && this.settling.has(interval))) return { ok: false, message: 'The next period is starting. Try again in a moment.' };
    const remaining = Math.ceil((Date.parse(round.ends_at) - this.now()) / 1000);
    if (!serverAccepted && remaining <= LOCK_SECONDS) {
      return { ok: false, message: 'Betting is locked (closes 5s before round end). Wait for next round.' };
    }

    // Anti-Hedging: Max 2 categories per round (the server checks this too)
    const userRoundBets = this.bets.filter((b) => b.round_id === round.id && b.user_id === user.id);
    const activeCategories = new Set(userRoundBets.map((b) => getBetCategory(b.choice)));
    const targetCategory = getBetCategory(payload.choice);
    if (!serverAccepted && !activeCategories.has(targetCategory) && activeCategories.size >= MAX_BET_CATEGORIES_PER_ROUND) {
      return { ok: false, message: 'Max 2 bet categories allowed per round (e.g. Size + Color). Cross-hedging across all 3 is restricted.' };
    }
    if (serverAccepted && this.bets.some((b) => b.id === payload.betId)) {
      return { ok: false, message: 'Bet already recorded' };
    }

    user.balance = Number((user.balance - amount).toFixed(2));
    const bet: Bet = {
      // The app may have already registered this id with the live table
      id: payload.betId || uid(),
      round_id: round.id,
      user_id: user.id,
      username: user.username,
      choice: payload.choice,
      amount,
      payout: 0,
      created_at: new Date().toISOString(),
      status: 'pending',
    };
    this.bets.unshift(bet);
    this.bets = this.bets.slice(0, 200);
    // The server's reply came after this device already finished the round: settle it now
    if (round.status === 'settled' && round.winning_digit != null) this.applyResult(round.id, round.winning_digit);
    this.onBetsChanged(this.bets);
    this.emit('USER_UPDATED', user);
    return { ok: true, bet, updatedBalance: user.balance };
  }

  getFullState(userId: string): StateSyncPayload {
    const currentUser = this.users.get(userId) || this.users.get('user-1')!;
    const recentHistory = {} as Record<IntervalSeconds, Round[]>;
    const liveFeed = {} as Record<IntervalSeconds, AdminLiveFeedPayload>;
    INTERVALS.forEach((i) => {
      recentHistory[i] = (this.history[i] || []).slice(0, HISTORY);
      liveFeed[i] = {
        intervalSeconds: i,
        currentRoundPool: 0,
        liabilityBig: 0,
        liabilitySmall: 0,
        projectedAdminProfitIfBig: 0,
        projectedAdminProfitIfSmall: 0,
        autoSelectedWinner: 'BIG',
      };
    });
    return {
      currentUser,
      usersList: this.getUsers(),
      settings: this.settings,
      stats: this.stats,
      rounds: { ...this.active },
      recentHistory,
      userBets: this.bets.filter((b) => b.user_id === currentUser.id).slice(0, 50),
      allRecentRoundsAudit: INTERVALS.flatMap((i) => (this.history[i] || []).slice(0, 10)),
      liveFeed,
    };
  }

  // Results are shared by every device, so they can't be steered from one browser.
  forceOutcome(_: unknown) {}
  updateSettings(_: unknown) {}
  togglePause(_: unknown) {}
  forceSettleNow(_: unknown) {}
}
