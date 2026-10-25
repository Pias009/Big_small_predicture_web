/** WinGo rules shared by the engine and the UI. */
import type { BetPick, Digit, IntervalSeconds, Round } from '../types/game.ts';

export type BallColor = 'green' | 'red' | 'violet';

/** 1,3,7,9 green · 2,4,6,8 red · 0 red+violet · 5 green+violet */
export const colorsOf = (digit: number): BallColor[] => {
  if (digit === 0) return ['red', 'violet'];
  if (digit === 5) return ['green', 'violet'];
  return digit % 2 === 1 ? ['green'] : ['red'];
};

/**
 * Payouts (stake × multiplier). Even-money bets (Big, Small, Green, Red) return the stake plus
 * 94% profit; violet and exact numbers keep their long-shot odds.
 */
export const FIXED_ODDS = {
  SIZE: 1.94,
  GREEN: 1.94,
  RED: 1.94,
  /** Green/red paid at a reduced rate when the number is also violet (5 or 0). */
  COLOR_ON_VIOLET: 1.5,
  VIOLET: 4.5,
  NUMBER: 9,
} as const;

export const isNumberPick = (pick: BetPick): pick is `N${Digit}` => pick.startsWith('N');

export type BetCategory = 'SIZE' | 'COLOR' | 'NUMBER';

export const MAX_BET_CATEGORIES_PER_ROUND = 2;

export const getBetCategory = (pick: BetPick): BetCategory => {
  if (pick === 'BIG' || pick === 'SMALL') return 'SIZE';
  if (pick === 'GREEN' || pick === 'RED' || pick === 'VIOLET') return 'COLOR';
  return 'NUMBER';
};

/** Payout multiplier for a pick given the drawn digit; 0 when the pick lost. */
export const payoutMultiplier = (pick: BetPick, digit: number): number => {
  const colors = colorsOf(digit);
  switch (pick) {
    case 'BIG':
      return digit >= 5 ? FIXED_ODDS.SIZE : 0;
    case 'SMALL':
      return digit <= 4 ? FIXED_ODDS.SIZE : 0;
    case 'GREEN':
      return colors.includes('green') ? (digit === 5 ? FIXED_ODDS.COLOR_ON_VIOLET : FIXED_ODDS.GREEN) : 0;
    case 'RED':
      return colors.includes('red') ? (digit === 0 ? FIXED_ODDS.COLOR_ON_VIOLET : FIXED_ODDS.RED) : 0;
    case 'VIOLET':
      return colors.includes('violet') ? FIXED_ODDS.VIOLET : 0;
    default:
      return Number(pick.slice(1)) === digit ? FIXED_ODDS.NUMBER : 0;
  }
};

export const pickLabel = (pick: BetPick): string => {
  switch (pick) {
    case 'BIG':
      return 'Big';
    case 'SMALL':
      return 'Small';
    case 'GREEN':
      return 'Green';
    case 'RED':
      return 'Red';
    case 'VIOLET':
      return 'Violet';
    default:
      return pick.slice(1);
  }
};

const INTERVAL_CODE: Record<IntervalSeconds, string> = { 30: '1', 60: '2', 180: '3', 300: '4' };

/** Periods are numbered in Bangladesh time (UTC+6) so every device agrees, whatever its time zone. */
const BD_OFFSET_MS = 6 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** 12-digit period number: YYMMDD + table digit + draw number of the day (e.g. 261016101274). */
export const periodOf = (round: Pick<Round, 'starts_at' | 'interval_seconds'>): string => {
  const local = Date.parse(round.starts_at) + BD_OFFSET_MS;
  const d = new Date(local);
  const seq = Math.floor((local % DAY_MS) / (round.interval_seconds * 1000)) + 1;
  const ymd = `${String(d.getUTCFullYear()).slice(-2)}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;
  return `${ymd}${INTERVAL_CODE[round.interval_seconds]}${String(seq).padStart(5, '0')}`;
};
