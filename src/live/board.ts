/**
 * The live table: shapes and totals shared by api/live.ts and the app, so the numbers are worked
 * out the same way on both sides.
 */
import type { BetPick, IntervalSeconds } from '../types/game.ts';
// .js so the compiled Vercel function resolves it (Vite and tsx map it to the .ts file)
import { payoutMultiplier } from '../engine/wingo.js';

export interface LiveBet {
  id: string;
  /** Masked display name, e.g. Mem***11. */
  name: string;
  choice: BetPick;
  amount: number;
  /** Epoch ms the bet was placed. */
  at: number;
}

export interface LiveTotals {
  /** Number of bets. */
  count: number;
  /** Distinct players. */
  players: number;
  /** Total staked. */
  amount: number;
  big: number;
  small: number;
  green: number;
  red: number;
  violet: number;
  numbers: number;
}

export interface LiveBoard {
  interval: IntervalSeconds;
  roundId: string;
  /** Players with the game open in the last 30 seconds. */
  online: number;
  /** Operator limits on this table. */
  table?: { paused: boolean; maxStake: number | null };
  /** Newest first. */
  bets: LiveBet[];
  totals: LiveTotals;
  /** The period that just ended, when anyone bet on it. */
  last: { roundId: string; digit: number; totals: LiveTotals; winners: number; paidOut: number } | null;
}

/** Limits the admin sets on the shared tables. */
export interface TableSettings {
  /** Betting paused, per interval. */
  paused: Partial<Record<string, boolean>>;
  /** Largest single bet; null for no limit. */
  maxStake: number | null;
  /** Most one period may pay out in the worst case; bets beyond it are refused. null for no cap. */
  payoutCap: number | null;
}

/** A bet as stored: the live view plus who placed it. */
export interface StoredBet extends LiveBet {
  userId: string;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export const summarize = (bets: Pick<StoredBet, 'userId' | 'choice' | 'amount'>[]): LiveTotals => {
  const t: LiveTotals = { count: bets.length, players: new Set(bets.map((b) => b.userId)).size, amount: 0, big: 0, small: 0, green: 0, red: 0, violet: 0, numbers: 0 };
  for (const b of bets) {
    t.amount += b.amount;
    const key = b.choice.startsWith('N') ? 'numbers' : (b.choice.toLowerCase() as 'big' | 'small' | 'green' | 'red' | 'violet');
    t[key] += b.amount;
  }
  (['amount', 'big', 'small', 'green', 'red', 'violet', 'numbers'] as const).forEach((k) => (t[k] = round2(t[k])));
  return t;
};

/** What the house pays out if `digit` is drawn. */
export const payoutFor = (bets: Pick<LiveBet, 'choice' | 'amount'>[], digit: number) =>
  round2(bets.reduce((s, b) => s + b.amount * payoutMultiplier(b.choice, digit), 0));

/** "Member1111" → "Mem***11", "Rahim" → "Ra***m", so the public feed doesn't show full names. */
export const maskName = (name: string) =>
  name.length <= 4 ? `${name.slice(0, 1)}***` : name.length <= 7 ? `${name.slice(0, 2)}***${name.slice(-1)}` : `${name.slice(0, 3)}***${name.slice(-2)}`;

export const EMPTY_TOTALS: LiveTotals = summarize([]);
