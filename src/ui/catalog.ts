import type { GameKind } from './GameArt';

export type Category = 'all' | 'lottery' | 'slots' | 'casino' | 'sports' | 'instant';

export interface GameTile {
  id: GameKind;
  name: string;
  tagline: string;
  category: Exclude<Category, 'all'>;
  /** Card background */
  bg: string;
  /** Only WinGo is playable today; everything else opens "coming soon". */
  live?: boolean;
}

export const LOTTERY: GameTile[] = [
  { id: 'wingo', name: 'WinGo', tagline: 'Colour · number · big/small', category: 'lottery', live: true, bg: 'bg-[linear-gradient(160deg,#3ee08f_0%,#12b366_55%,#078a4b_100%)]' },
  { id: 'k3', name: 'K3 Lottery', tagline: 'Three dice, one guess', category: 'lottery', bg: 'bg-[linear-gradient(160deg,#c49bff_0%,#9354f5_55%,#6a25d9_100%)]' },
  { id: 'fived', name: '5D Lottery', tagline: 'Five-digit draw', category: 'lottery', bg: 'bg-[linear-gradient(160deg,#ffc15a_0%,#ff8a00_55%,#e05a00_100%)]' },
  { id: 'trx', name: 'TRX Win', tagline: 'Blockchain hash draw', category: 'lottery', bg: 'bg-[linear-gradient(160deg,#ff8fa3_0%,#f43f5e_55%,#c81d3f_100%)]' },
  { id: 'race', name: 'Moto Race', tagline: 'Pick the winning bike', category: 'lottery', bg: 'bg-[linear-gradient(160deg,#7cc0ff_0%,#2f80ff_55%,#1a56d1_100%)]' },
  { id: 'keno', name: 'Keno', tagline: 'Pick your lucky numbers', category: 'lottery', bg: 'bg-[linear-gradient(160deg,#5ee7d0_0%,#14b8a6_55%,#0b8478_100%)]' },
];

export const JACKPOT: (GameTile & { multiplier: string; minBet: number })[] = [
  { id: 'slots', name: 'Golden 7s', tagline: 'Classic reels', category: 'slots', multiplier: '26X', minBet: 100, bg: 'bg-[linear-gradient(160deg,#ffd76a_0%,#f29d00_100%)]' },
  { id: 'wheel', name: 'Fortune Wheel', tagline: 'Spin for multipliers', category: 'slots', multiplier: '38.8X', minBet: 100, bg: 'bg-[linear-gradient(160deg,#ff9ac1_0%,#d6246e_100%)]' },
  { id: 'coinflip', name: 'Lucky Coin', tagline: 'Heads or tails', category: 'slots', multiplier: '53.5X', minBet: 100, bg: 'bg-[linear-gradient(160deg,#b9a2ff_0%,#6a3fd6_100%)]' },
  { id: 'plinko', name: 'Plinko Drop', tagline: 'Watch it bounce', category: 'slots', multiplier: '88X', minBet: 50, bg: 'bg-[linear-gradient(160deg,#7fd8ff_0%,#1f74e0_100%)]' },
];

export const CASINO: GameTile[] = [
  { id: 'roulette', name: 'Roulette', tagline: 'European wheel', category: 'casino', bg: 'bg-[linear-gradient(160deg,#2fbf7a_0%,#0b6b43_100%)]' },
  { id: 'blackjack', name: 'Blackjack', tagline: 'Beat the dealer to 21', category: 'casino', bg: 'bg-[linear-gradient(160deg,#3fb6c9_0%,#0e5f73_100%)]' },
  { id: 'baccarat', name: 'Baccarat', tagline: 'Player or banker', category: 'casino', bg: 'bg-[linear-gradient(160deg,#6b8bff_0%,#2a3fb0_100%)]' },
  { id: 'poker', name: "Texas Hold'em", tagline: 'Best five cards win', category: 'casino', bg: 'bg-[linear-gradient(160deg,#b06bff_0%,#5a1fb0_100%)]' },
];

export const INSTANT: GameTile[] = [
  { id: 'crash', name: 'Rocket Crash', tagline: 'Cash out in time', category: 'instant', bg: 'bg-[linear-gradient(160deg,#5b6cff_0%,#1c1f6b_100%)]' },
  { id: 'mines', name: 'Gem Mines', tagline: 'Dodge the bombs', category: 'instant', bg: 'bg-[linear-gradient(160deg,#36c9a5_0%,#0d5e52_100%)]' },
  { id: 'dice', name: 'Lucky Dice', tagline: 'Roll high or low', category: 'instant', bg: 'bg-[linear-gradient(160deg,#ff7a8a_0%,#b3122f_100%)]' },
];

export const CATEGORIES: { id: Category; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'lottery', label: 'Lottery' },
  { id: 'slots', label: 'Slots' },
  { id: 'casino', label: 'Casino' },
  { id: 'instant', label: 'Instant' },
  { id: 'sports', label: 'Sports' },
];
