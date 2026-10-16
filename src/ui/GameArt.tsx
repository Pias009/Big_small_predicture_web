import React from 'react';
import { Bomb, Gem, Rocket, Spade, Heart, Diamond, Crown, Dice5, Dice3, Dice2, Bike, Hexagon } from 'lucide-react';
import { Ball } from './Ball';

const CHIP_COLORS: Record<number, string> = { 10: '#1f63c9', 50: '#c81d2a', 100: '#161616', 500: '#6a2db0', 1000: '#e3ae1c', 5000: '#e0661c' };
const chipStyleFor = (v: number) => ({ ['--chip' as string]: CHIP_COLORS[v] ?? '#161616' }) as React.CSSProperties;

export type GameKind =
  | 'wingo'
  | 'k3'
  | 'fived'
  | 'trx'
  | 'race'
  | 'bigsmall'
  | 'roulette'
  | 'blackjack'
  | 'baccarat'
  | 'poker'
  | 'dice'
  | 'slots'
  | 'crash'
  | 'wheel'
  | 'mines'
  | 'plinko'
  | 'keno'
  | 'coinflip';

/** Roulette wheel drawn as an SVG: 18 alternating pockets, one green, gold rim. */
export const RouletteWheel: React.FC<{ className?: string }> = ({ className = '' }) => {
  const n = 19;
  const r = 46;
  const pockets = Array.from({ length: n }, (_, i) => {
    const a0 = (i / n) * Math.PI * 2;
    const a1 = ((i + 1) / n) * Math.PI * 2;
    const p = (a: number, rad: number) => `${50 + rad * Math.sin(a)} ${50 - rad * Math.cos(a)}`;
    const fill = i === 0 ? '#0f8a4f' : i % 2 ? '#c81d2a' : '#121212';
    return <path key={i} d={`M50 50 L${p(a0, r)} A${r} ${r} 0 0 1 ${p(a1, r)} Z`} fill={fill} />;
  });
  return (
    <svg viewBox="0 0 100 100" className={className} aria-hidden>
      <circle cx="50" cy="50" r="49" fill="#7a5714" />
      <circle cx="50" cy="50" r="47.5" fill="#d4a537" />
      {pockets}
      <circle cx="50" cy="50" r="30" fill="#3a2410" />
      <circle cx="50" cy="50" r="28" fill="none" stroke="#d4a537" strokeWidth="1" />
      <circle cx="50" cy="50" r="9" fill="#e9c25b" />
      <circle cx="50" cy="50" r="4" fill="#a87c1f" />
      <circle cx="50" cy="13" r="3.2" fill="#f7f1de" />
    </svg>
  );
};

const PlayingCard: React.FC<{ rank: string; suit: 'spade' | 'heart' | 'diamond'; className?: string }> = ({
  rank,
  suit,
  className = '',
}) => {
  const red = suit !== 'spade';
  const Icon = suit === 'spade' ? Spade : suit === 'heart' ? Heart : Diamond;
  return (
    <span
      className={`absolute flex h-[62%] w-[44%] flex-col justify-between rounded-lg bg-[#fbf7ea] p-1.5 shadow-[0_8px_18px_-6px_rgb(0_0_0/0.7)] ring-1 ring-black/10 ${className}`}
    >
      <span className={`font-display text-sm font-bold leading-none ${red ? 'text-[#c81d2a]' : 'text-[#111]'}`}>{rank}</span>
      <Icon className={`mx-auto h-1/2 w-1/2 ${red ? 'fill-[#c81d2a] text-[#c81d2a]' : 'fill-[#111] text-[#111]'}`} />
      <span className={`rotate-180 font-display text-sm font-bold leading-none ${red ? 'text-[#c81d2a]' : 'text-[#111]'}`}>
        {rank}
      </span>
    </span>
  );
};

const Die: React.FC<{ Icon: typeof Dice5; className?: string }> = ({ Icon, className = '' }) => (
  <span className={`absolute grid place-items-center rounded-xl bg-[#fbf7ea] shadow-[0_8px_18px_-6px_rgb(0_0_0/0.7)] ${className}`}>
    <Icon className="h-[80%] w-[80%] text-[#c81d2a]" strokeWidth={1.6} />
  </span>
);

const Chip: React.FC<{ value: number; className?: string }> = ({ value, className = '' }) => (
  <span aria-hidden style={chipStyleFor(value)} className={`casino-chip absolute ${className}`}>
    <span className="absolute inset-[24%] rounded-full border border-dashed border-white/60" />
  </span>
);

/** Illustration for a game tile. Fills its (relative) parent. */
export const GameArt: React.FC<{ kind: GameKind }> = ({ kind }) => {
  switch (kind) {
    case 'wingo':
    case 'bigsmall':
      return (
        <div className="absolute inset-0">
          <Ball digit={9} size={48} className="absolute right-[14%] top-[10%] drop-shadow-lg" />
          <Ball digit={0} size={38} className="absolute right-[34%] top-[38%] drop-shadow-lg" />
          <Ball digit={4} size={32} className="absolute left-[12%] top-[34%] drop-shadow-lg" />
        </div>
      );
    case 'k3':
      return (
        <div className="absolute inset-0">
          <Die Icon={Dice5} className="left-[14%] top-[16%] h-[36%] w-auto aspect-square -rotate-12" />
          <Die Icon={Dice3} className="right-[14%] top-[10%] h-[32%] w-auto aspect-square rotate-12" />
          <Die Icon={Dice2} className="left-[38%] top-[42%] h-[30%] w-auto aspect-square rotate-6" />
        </div>
      );
    case 'fived':
      return (
        <div className="absolute inset-0">
          {['A', 'B', 'C', 'D', 'E'].map((l, i) => (
            <span
              key={l}
              className="absolute grid aspect-square place-items-center rounded-full font-display font-black text-white shadow-lg ring-2 ring-white/80"
              style={{
                height: `${[30, 26, 34, 24, 28][i]}%`,
                left: `${[10, 58, 30, 70, 46][i]}%`,
                top: `${[14, 8, 40, 46, 20][i]}%`,
                background: ['#9354f5', '#17b866', '#f43f5e', '#2f80ff', '#ff8a00'][i],
                fontSize: 14,
              }}
            >
              {l}
            </span>
          ))}
        </div>
      );
    case 'trx':
      return (
        <div className="absolute inset-0 grid place-items-center">
          <Hexagon className="h-[64%] w-auto fill-[#f43f5e] text-white drop-shadow-lg" strokeWidth={1.5} />
          <span className="absolute font-display text-lg font-black text-white">TRX</span>
        </div>
      );
    case 'race':
      return (
        <div className="absolute inset-0 grid place-items-center">
          <span className="absolute inset-x-[8%] bottom-[18%] h-1.5 rounded-full bg-white/70" />
          <Bike className="h-[58%] w-auto text-white drop-shadow-lg" strokeWidth={1.8} />
        </div>
      );
    case 'roulette':
      return <RouletteWheel className="absolute left-1/2 top-1/2 h-[78%] -translate-x-1/2 -translate-y-1/2 drop-shadow-[0_10px_20px_rgb(0_0_0/0.6)]" />;
    case 'blackjack':
      return (
        <div className="absolute inset-0">
          <PlayingCard rank="A" suit="spade" className="left-[16%] top-[18%] -rotate-12" />
          <PlayingCard rank="K" suit="heart" className="right-[16%] top-[20%] rotate-12" />
        </div>
      );
    case 'baccarat':
      return (
        <div className="absolute inset-0">
          <PlayingCard rank="9" suit="diamond" className="left-[16%] top-[20%] -rotate-6" />
          <PlayingCard rank="8" suit="spade" className="right-[16%] top-[16%] rotate-6" />
          <Chip value={500} className="bottom-[8%] left-1/2 h-[22%] w-auto aspect-square -translate-x-1/2" />
        </div>
      );
    case 'poker':
      return (
        <div className="absolute inset-0">
          <PlayingCard rank="Q" suit="heart" className="left-[10%] top-[24%] -rotate-[18deg]" />
          <PlayingCard rank="J" suit="spade" className="left-[28%] top-[16%]" />
          <PlayingCard rank="10" suit="diamond" className="right-[10%] top-[24%] rotate-[18deg]" />
        </div>
      );
    case 'dice':
      return (
        <div className="absolute inset-0">
          <Die Icon={Dice5} className="left-[16%] top-[22%] h-[34%] w-auto aspect-square -rotate-12" />
          <Die Icon={Dice3} className="right-[16%] top-[36%] h-[30%] w-auto aspect-square rotate-12" />
        </div>
      );
    case 'slots':
      return (
        <div className="absolute inset-x-[10%] top-1/2 flex -translate-y-1/2 gap-1.5 rounded-xl bg-black/50 p-1.5 ring-1 ring-gold-400/70">
          {[0, 1, 2].map((i) => (
            <span
              key={i}
              className="grid flex-1 place-items-center rounded-md bg-gradient-to-b from-[#fbf7ea] via-white to-[#d9d2bd] py-2 font-display text-3xl font-black leading-none text-[#c81d2a] [text-shadow:0_2px_0_#7a5714]"
            >
              7
            </span>
          ))}
        </div>
      );
    case 'crash':
      return (
        <div className="absolute inset-x-[10%] bottom-[10%] top-[30%]">
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full" aria-hidden>
            <defs>
              <linearGradient id="crash-fill" x1="0" x2="0" y1="0" y2="1">
                <stop offset="0" stopColor="#e9c25b" stopOpacity="0.45" />
                <stop offset="1" stopColor="#e9c25b" stopOpacity="0" />
              </linearGradient>
            </defs>
            <path d="M0 100 C40 98 62 74 86 16 L86 100 Z" fill="url(#crash-fill)" />
            <path d="M0 100 C40 98 62 74 86 16" fill="none" stroke="#f6dc8a" strokeWidth="3" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
          </svg>
          <Rocket className="absolute right-[2%] top-[2%] h-[30%] w-auto fill-[#c81d2a] text-[#fbf7ea]" />
        </div>
      );
    case 'wheel':
      return (
        <div className="absolute left-1/2 top-1/2 aspect-square h-[76%] -translate-x-1/2 -translate-y-1/2">
          <div className="absolute inset-0 rounded-full bg-[conic-gradient(#c81d2a_0_45deg,#e3ae1c_45deg_90deg,#1f63c9_90deg_135deg,#0f8a4f_135deg_180deg,#c81d2a_180deg_225deg,#e3ae1c_225deg_270deg,#6a2db0_270deg_315deg,#e0661c_315deg_360deg)] ring-4 ring-gold-500 shadow-[0_10px_20px_rgb(0_0_0/0.6)]" />
          <div className="absolute inset-[38%] rounded-full bg-gold-400 ring-2 ring-gold-700" />
          <div className="absolute -top-2 left-1/2 h-0 w-0 -translate-x-1/2 border-x-[7px] border-t-[12px] border-x-transparent border-t-[#fbf7ea]" />
        </div>
      );
    case 'mines':
      return (
        <div className="absolute inset-[16%] grid grid-cols-3 gap-1.5">
          {Array.from({ length: 9 }, (_, i) => (
            <span
              key={i}
              className={`grid place-items-center rounded-md ${
                i === 4 ? 'bg-[#c81d2a]' : [1, 6, 8].includes(i) ? 'bg-[#0f8a4f]' : 'bg-white/10 ring-1 ring-white/15'
              }`}
            >
              {i === 4 ? (
                <Bomb className="h-3/5 w-3/5 text-[#fbf7ea]" />
              ) : [1, 6, 8].includes(i) ? (
                <Gem className="h-3/5 w-3/5 text-[#c8ffe0]" />
              ) : null}
            </span>
          ))}
        </div>
      );
    case 'plinko':
      return (
        <svg viewBox="0 0 100 100" className="absolute inset-[8%]" aria-hidden>
          {Array.from({ length: 5 }, (_, row) =>
            Array.from({ length: row + 3 }, (_, col) => (
              <circle
                key={`${row}-${col}`}
                cx={50 + (col - (row + 2) / 2) * 13}
                cy={16 + row * 16}
                r="2.4"
                fill="#f7f1de"
                opacity="0.85"
              />
            ))
          )}
          <circle cx="56" cy="40" r="5.5" fill="#e9c25b" stroke="#7a5714" strokeWidth="1" />
        </svg>
      );
    case 'keno':
      return (
        <div className="absolute inset-x-[12%] top-1/2 grid -translate-y-1/2 grid-cols-5 gap-1.5">
          {Array.from({ length: 15 }, (_, i) => {
            const hit = [2, 6, 8, 11, 14].includes(i);
            return (
              <span
                key={i}
                className={`grid aspect-square place-items-center rounded-full text-[10px] font-bold ${
                  hit ? 'bg-brand-400 text-ink ring-1 ring-brand-700' : 'bg-white/20 text-white'
                }`}
              >
                {i + 1}
              </span>
            );
          })}
        </div>
      );
    case 'coinflip':
      return (
        <div className="btn-gold absolute left-1/2 top-1/2 grid aspect-square h-[58%] -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full ring-4 ring-gold-700/60">
          <Crown className="h-1/2 w-1/2" />
        </div>
      );
  }
};
