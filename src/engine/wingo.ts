/** WinGo rules shared by the engine and the UI. */
import type { BetPick, Digit, IntervalSeconds, Round } from '../types/game.ts';

export type BallColor = 'green' | 'red' | 'violet';

/** 1,3,7,9 green · 2,4,6,8 red · 0 red+violet · 5 green+violet */
export const colorsOf = (digit: number): BallColor[] => {
  if (digit === 0) return ['red', 'violet'];
  if (digit === 5) return ['green', 'violet'];
  return digit % 2 === 1 ? ['green'] : ['red'];
};

/** Fixed payouts for colour and number bets (stake × multiplier). */
export const FIXED_ODDS = {
  GREEN: 2,
  RED: 2,
  /** Green/red paid at a reduced rate when the number is also violet (5 or 0). */
  COLOR_ON_VIOLET: 1.5,
  VIOLET: 4.5,
  NUMBER: 9,
} as const;

export const isNumberPick = (pick: BetPick): pick is `N${Digit}` => pick.startsWith('N');

/**
 * Payout multiplier for a pick given the drawn digit; 0 when the pick lost.
 * Big/Small pays the round's live pari-mutuel multiplier.
 */
export const payoutMultiplier = (pick: BetPick, digit: number, sizeMultiplier: number): number => {
  const colors = colorsOf(digit);
  switch (pick) {
    case 'BIG':
      return digit >= 5 ? sizeMultiplier : 0;
    case 'SMALL':
      return digit <= 4 ? sizeMultiplier : 0;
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

const INTERVAL_CODE: Record<IntervalSeconds, string> = { 30: '1005', 60: '1000', 180: '1001', 300: '1002' };

/** Period number shown to players: date + table code + draw sequence of the day. */
export const periodOf = (round: Pick<Round, 'starts_at' | 'interval_seconds'>): string => {
  const start = new Date(round.starts_at);
  const midnight = new Date(start);
  midnight.setHours(0, 0, 0, 0);
  const seq = Math.floor((start.getTime() - midnight.getTime()) / (round.interval_seconds * 1000)) + 1;
  const ymd = `${start.getFullYear()}${String(start.getMonth() + 1).padStart(2, '0')}${String(start.getDate()).padStart(2, '0')}`;
  return `${ymd}${INTERVAL_CODE[round.interval_seconds]}${String(seq).padStart(5, '0')}`;
};
