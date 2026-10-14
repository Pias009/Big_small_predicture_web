import type { GameKind } from './GameArt';

export type GameCategory = 'live' | 'table' | 'slots' | 'instant';

export interface GameInfo {
  id: GameKind;
  name: string;
  tagline: string;
  category: GameCategory;
  /** Background behind the card art. */
  tint: string;
}

export const CATEGORY_LABELS: Record<'all' | GameCategory, string> = {
  all: 'All games',
  live: 'Live',
  table: 'Table',
  slots: 'Slots',
  instant: 'Instant',
};

/** Tables on the floor that are not open yet. Big/Small is featured separately. */
export const COMING_SOON_GAMES: GameInfo[] = [
  { id: 'roulette', name: 'Roulette', tagline: 'European wheel', category: 'table', tint: 'bg-[radial-gradient(120%_90%_at_50%_20%,#1c6b47,#06281a)]' },
  { id: 'blackjack', name: 'Blackjack', tagline: 'Beat the dealer to 21', category: 'table', tint: 'bg-[radial-gradient(120%_90%_at_50%_20%,#13606a,#042127)]' },
  { id: 'baccarat', name: 'Live Baccarat', tagline: 'Player or banker', category: 'live', tint: 'bg-[radial-gradient(120%_90%_at_50%_20%,#23366e,#0a1230)]' },
  { id: 'dice', name: 'Lucky Dice', tagline: 'Three-dice Sic Bo', category: 'live', tint: 'bg-[radial-gradient(120%_90%_at_50%_20%,#9b1b26,#3a060c)]' },
  { id: 'slots', name: 'Golden 7s', tagline: 'Classic three reels', category: 'slots', tint: 'bg-[radial-gradient(120%_90%_at_50%_20%,#7a5016,#2a1806)]' },
  { id: 'poker', name: "Texas Hold'em", tagline: 'Best five cards win', category: 'table', tint: 'bg-[radial-gradient(120%_90%_at_50%_20%,#4d2380,#1a0a33)]' },
  { id: 'crash', name: 'Rocket Crash', tagline: 'Cash out before it bursts', category: 'instant', tint: 'bg-[radial-gradient(120%_90%_at_50%_20%,#1d2b55,#070b1d)]' },
  { id: 'wheel', name: 'Fortune Wheel', tagline: 'Spin for multipliers', category: 'instant', tint: 'bg-[radial-gradient(120%_90%_at_50%_20%,#7a1650,#2a0519)]' },
  { id: 'mines', name: 'Gem Mines', tagline: 'Find gems, dodge bombs', category: 'instant', tint: 'bg-[radial-gradient(120%_90%_at_50%_20%,#1f4d4a,#071a19)]' },
  { id: 'plinko', name: 'Plinko', tagline: 'Drop and watch it bounce', category: 'instant', tint: 'bg-[radial-gradient(120%_90%_at_50%_20%,#3c2a78,#120a2e)]' },
  { id: 'keno', name: 'Keno', tagline: 'Pick your lucky numbers', category: 'instant', tint: 'bg-[radial-gradient(120%_90%_at_50%_20%,#17603c,#052114)]' },
  { id: 'coinflip', name: 'Coin Flip', tagline: 'Heads or tails', category: 'instant', tint: 'bg-[radial-gradient(120%_90%_at_50%_20%,#5a4012,#1c1204)]' },
];
