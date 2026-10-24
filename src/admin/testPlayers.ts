/**
 * Test players for the admin's dev tools: groups of made-up players that bet on every period and
 * are paid by the real WinGo rules (payoutFor). Everything lives in the admin's browser — no
 * wallet, live table, ledger or house stat on the server is touched.
 */
import type { BetPick } from '../types/game.ts';
import { payoutFor } from '../live/board.ts';
import { payoutMultiplier } from '../engine/wingo.ts';

export type PickMode = 'BIG' | 'SMALL' | 'BIG_OR_SMALL' | 'GREEN' | 'RED' | 'VIOLET' | 'NUMBER';
export type Strategy = 'flat' | 'percent' | 'martingale';

/** One group of identical test players. */
export interface PlayerSet {
  id: string;
  name: string;
  /** Players in the group. */
  count: number;
  /** What each player starts with, taka. */
  deposit: number;
  /** flat: stake per bet · martingale: base stake (doubles after a loss) · percent: % of balance. */
  stake: number;
  strategy: Strategy;
  pick: PickMode;
  /** Chance of betting in any one period, 0-100. */
  betRate: number;
  /** Periods each player stays for. */
  rounds: number;
}

export interface TestPlayer {
  id: string;
  setId: string;
  name: string;
  deposit: number;
  balance: number;
  staked: number;
  won: number;
  bets: number;
  roundsLeft: number;
  nextStake: number;
  lossStreak: number;
  maxLossStreak: number;
  peak: number;
  status: 'playing' | 'done' | 'broke';
  /** Periods played when the balance ran out; null while they still have money. */
  brokeAt: number | null;
}

export interface TestBet {
  playerId: string;
  choice: BetPick;
  amount: number;
}

export interface RoundRow {
  startMs: number;
  digit: number;
  bets: number;
  players: number;
  staked: number;
  paid: number;
  /** House result for this period (stakes − payouts). */
  house: number;
  houseTotal: number;
  /** Bets the table limits would have refused. */
  refused: number;
  /** True when Best Random protected the admin from going into the minus by choosing the less side */
  isProtected?: boolean;
}

export interface Limits {
  maxStake: number | null;
  payoutCap: number | null;
}

/** Below this a player can't bet any more. */
export const MIN_STAKE = 1;
export const MAX_PLAYERS = 1000;

const round2 = (n: number) => Math.round(n * 100) / 100;
const uid = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

export const newSet = (patch: Partial<PlayerSet> = {}): PlayerSet => ({
  id: uid(),
  name: 'Players',
  count: 10,
  deposit: 500,
  stake: 10,
  strategy: 'flat',
  pick: 'BIG_OR_SMALL',
  betRate: 100,
  rounds: 50,
  ...patch,
});

export const createPlayers = (sets: PlayerSet[]): TestPlayer[] => {
  const players: TestPlayer[] = [];
  for (const s of sets) {
    for (let i = 1; i <= s.count && players.length < MAX_PLAYERS; i++) {
      players.push({
        id: `${s.id}:${i}`,
        setId: s.id,
        name: `${s.name} #${i}`,
        deposit: s.deposit,
        balance: s.deposit,
        staked: 0,
        won: 0,
        bets: 0,
        roundsLeft: s.rounds,
        nextStake: s.stake,
        lossStreak: 0,
        maxLossStreak: 0,
        peak: s.deposit,
        brokeAt: null,
        status: s.deposit >= MIN_STAKE && s.rounds > 0 ? 'playing' : 'done',
      });
    }
  }
  return players;
};

const pickOf = (mode: PickMode): BetPick => {
  if (mode === 'BIG_OR_SMALL') return Math.random() < 0.5 ? 'BIG' : 'SMALL';
  if (mode === 'NUMBER') return `N${Math.floor(Math.random() * 10)}` as BetPick;
  return mode;
};

/**
 * Every playing player decides whether to bet this period. Stakes leave their balance now, as on
 * the real table; bets the table limits would refuse are counted and skipped.
 */
export const placeBets = (players: TestPlayer[], sets: PlayerSet[], limits: Limits) => {
  const setOf = new Map(sets.map((s) => [s.id, s]));
  const bets: TestBet[] = [];
  // What this period's accepted bets pay on each digit, for the payout cap
  const owed = new Array<number>(10).fill(0);
  let refused = 0;
  for (const p of players) {
    if (p.status !== 'playing') continue;
    const s = setOf.get(p.setId);
    if (!s) continue;
    p.roundsLeft--;
    if (Math.random() * 100 >= s.betRate) continue;

    const wanted = s.strategy === 'percent' ? (p.balance * s.stake) / 100 : s.strategy === 'martingale' ? p.nextStake : s.stake;
    // Can't stake more than the balance: the last bet goes all-in
    const amount = round2(Math.min(Math.max(MIN_STAKE, wanted), p.balance));
    const bet: TestBet = { playerId: p.id, choice: pickOf(s.pick), amount };
    const adds = owed.map((_, d) => amount * payoutMultiplier(bet.choice, d));
    const worst = Math.max(...owed.map((o, d) => o + adds[d]));
    if ((limits.maxStake && amount > limits.maxStake) || (limits.payoutCap && worst > limits.payoutCap)) {
      refused++;
      continue;
    }
    adds.forEach((a, d) => (owed[d] += a));
    p.balance = round2(p.balance - amount);
    p.staked = round2(p.staked + amount);
    p.bets++;
    bets.push(bet);
  }
  return { bets, refused };
};

/** Pay a period's bets on `digit` and close out players who are broke or out of rounds. */
export const settleBets = (players: TestPlayer[], sets: PlayerSet[], bets: TestBet[], digit: number) => {
  const byId = new Map(players.map((p) => [p.id, p]));
  const setOf = new Map(sets.map((s) => [s.id, s]));
  let staked = 0;
  let paid = 0;
  for (const b of bets) {
    const p = byId.get(b.playerId);
    if (!p) continue;
    const won = payoutFor([b], digit);
    staked += b.amount;
    paid += won;
    p.balance = round2(p.balance + won);
    p.won = round2(p.won + won);
    p.peak = Math.max(p.peak, p.balance);
    if (won > b.amount) {
      p.lossStreak = 0;
      p.nextStake = setOf.get(p.setId)?.stake ?? p.nextStake;
    } else {
      p.lossStreak++;
      p.maxLossStreak = Math.max(p.maxLossStreak, p.lossStreak);
      p.nextStake *= 2;
    }
  }
  for (const p of players) {
    if (p.status !== 'playing') continue;
    if (p.balance < MIN_STAKE) {
      p.status = 'broke';
      p.brokeAt = (setOf.get(p.setId)?.rounds ?? 0) - p.roundsLeft;
    } else if (p.roundsLeft <= 0) p.status = 'done';
  }
  return { staked: round2(staked), paid: round2(paid), house: round2(staked - paid), players: new Set(bets.map((b) => b.playerId)).size };
};

export type Outcome = 'wiped' | 'winning' | 'losing' | 'even';

/** Wiped out (no money left), winning (above their deposit), losing (below it, money left) or even. */
export const outcomeOf = (p: TestPlayer): Outcome =>
  p.status === 'broke' ? 'wiped' : p.balance > p.deposit ? 'winning' : p.balance < p.deposit ? 'losing' : 'even';

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};

/** Totals for one set of players (or all of them). */
export const summarize = (players: TestPlayer[]) => {
  const deposit = players.reduce((s, p) => s + p.deposit, 0);
  const balance = players.reduce((s, p) => s + p.balance, 0);
  const wiped = players.filter((p) => outcomeOf(p) === 'wiped');
  const winning = players.filter((p) => outcomeOf(p) === 'winning');
  const losing = players.filter((p) => outcomeOf(p) === 'losing');
  return {
    players: players.length,
    deposit: round2(deposit),
    balance: round2(balance),
    staked: round2(players.reduce((s, p) => s + p.staked, 0)),
    /** What the players lost to the house (negative when they're ahead). */
    house: round2(deposit - balance),
    broke: wiped.length,
    inProfit: winning.length,
    inLoss: losing.length,
    even: players.length - wiped.length - winning.length - losing.length,
    playing: players.filter((p) => p.status === 'playing').length,
    /** Deposits the wiped-out accounts lost. */
    wipedDeposits: round2(wiped.reduce((s, p) => s + p.deposit, 0)),
    /** What the winning accounts are up, together. */
    winnersUp: round2(winning.reduce((s, p) => s + p.balance - p.deposit, 0)),
    /** What the losing (not wiped) accounts are down, together. */
    losersDown: round2(losing.reduce((s, p) => s + p.deposit - p.balance, 0)),
    /** Median periods until an account was wiped out. */
    wipeMedian: median(wiped.map((p) => p.brokeAt ?? 0)),
    /** Fastest wipe-out, in periods. */
    wipeFastest: wiped.length ? Math.min(...wiped.map((p) => p.brokeAt ?? 0)) : null,
  };
};

/** Uniform 0-9, the same odds as the real draw; for instant runs that can't wait for real periods. */
export const randomDigit = () => {
  const buf = new Uint32Array(1);
  globalThis.crypto.getRandomValues(buf);
  return buf[0] % 10;
};

export type DrawOption = 'best_random' | 'pure_random';

/**
 * Best Random algorithm for Admin Test Player:
 * Tries a natural random draw first.
 * If this draw would cause the admin/house to go minus (either this round's profit < 0
 * or cumulative houseTotal + this round's profit < 0), the algorithm intervenes to guarantee the admin
 * does NOT go into the minus ("admin dont get -").
 * It puts users into loss by selecting the outcome where user payouts are minimal ("make the less side make win").
 * If multiple candidate digits tie for minimal payout, it picks randomly among them to retain natural randomness.
 */
export const bestRandomDigit = (
  bets: TestBet[],
  currentHouseTotal: number = 0
): { digit: number; isProtected: boolean } => {
  const natural = randomDigit();
  if (!bets || bets.length === 0) {
    return { digit: natural, isProtected: false };
  }

  const staked = round2(bets.reduce((s, b) => s + b.amount, 0));
  const naturalPaid = payoutFor(bets, natural);
  const naturalProfit = round2(staked - naturalPaid);

  // If the admin is NOT going to get minus (round profit >= 0 AND cumulative profit >= 0),
  // keep the natural random digit so it behaves organically.
  if (naturalProfit >= 0 && (currentHouseTotal + naturalProfit) >= 0) {
    return { digit: natural, isProtected: false };
  }

  // Admin is about to go minus! Intervene so admin does not go minus:
  // Evaluate all 10 digits (0-9) to find the digit(s) with minimal user payout (the less side wins, users lose)
  let minPayout = Infinity;
  const payouts: number[] = [];
  for (let d = 0; d < 10; d++) {
    const p = payoutFor(bets, d);
    payouts.push(p);
    if (p < minPayout) {
      minPayout = p;
    }
  }

  // Filter candidate digits that yield minimal payout
  const candidates: number[] = [];
  for (let d = 0; d < 10; d++) {
    if (payouts[d] === minPayout) {
      candidates.push(d);
    }
  }

  // Pick randomly among minimal-payout digits (less side wins)
  const chosenDigit = candidates[Math.floor(Math.random() * candidates.length)];
  return { digit: chosenDigit, isProtected: true };
};

/* ------------------------------------------------------------------ dev gate */

const DEV_FLAG = 'apex_dev_tools';

/** Dev tools / Test players section is always enabled across all environments (including Vercel deployments). */
export const devToolsEnabled = () => true;
