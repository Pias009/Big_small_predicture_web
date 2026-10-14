import React from 'react';
import { Home, CalendarCheck, BadgePercent, CircleUserRound } from 'lucide-react';

export type NavTab = 'home' | 'activity' | 'promotion' | 'account';

interface BottomNavProps {
  active: NavTab | null;
  onNavigate: (tab: NavTab) => void;
  onPlay: () => void;
}

const SIDE: { id: NavTab; label: string; Icon: typeof Home }[][] = [
  [
    { id: 'home', label: 'Home', Icon: Home },
    { id: 'activity', label: 'Activity', Icon: CalendarCheck },
  ],
  [
    { id: 'promotion', label: 'Promotion', Icon: BadgePercent },
    { id: 'account', label: 'Account', Icon: CircleUserRound },
  ],
];

/** Five-slot bottom bar with a raised, spinning "Play" wheel in the middle. */
export const BottomNav: React.FC<BottomNavProps> = ({ active, onNavigate, onPlay }) => {
  const item = ({ id, label, Icon }: (typeof SIDE)[number][number]) => {
    const on = active === id;
    return (
      <button
        key={id}
        onClick={() => onNavigate(id)}
        aria-current={on ? 'page' : undefined}
        className="flex flex-1 flex-col items-center justify-center gap-0.5"
      >
        <span className={`grid h-8 w-12 place-items-center rounded-full transition-colors ${on ? 'bg-brand-100 shadow-[0_0_14px_-2px_rgb(255_92_184/0.7)]' : ''}`}>
          <Icon className={`h-[22px] w-[22px] ${on ? 'text-brand-600' : 'text-ink-mute'}`} strokeWidth={on ? 2.4 : 2} />
        </span>
        <span className={`text-[11px] font-semibold ${on ? 'text-brand-700' : 'text-ink-mute'}`}>{label}</span>
      </button>
    );
  };

  return (
    <nav
      aria-label="Main"
      className="pb-safe fixed inset-x-0 bottom-0 z-30 mx-auto max-w-[480px] rounded-t-3xl bg-card/95 shadow-[0_-10px_30px_-12px_rgb(127_51_240/0.6)] ring-1 ring-white/10 backdrop-blur"
    >
      <div className="relative flex h-16 items-stretch">
        {SIDE[0].map(item)}
        <div className="relative w-20 shrink-0">
          <button
            onClick={onPlay}
            aria-label="Play WinGo"
            className="absolute -top-7 left-1/2 flex -translate-x-1/2 flex-col items-center"
          >
            <span className="relative grid h-[66px] w-[66px] animate-glow place-items-center rounded-full bg-gradient-to-b from-[#8b3dff] to-[#e0218a] p-1 shadow-[0_0_26px_-4px_rgb(224_33_138/0.9)] ring-4 ring-card">
              <span className="absolute inset-1 animate-spin-slow rounded-full bg-[conic-gradient(#f43f5e_0_45deg,#ffbb00_45deg_90deg,#17b866_90deg_135deg,#2f80ff_135deg_180deg,#9354f5_180deg_225deg,#ff8a00_225deg_270deg,#17b866_270deg_315deg,#f43f5e_315deg)]" />
              <span className="relative grid h-9 w-9 place-items-center rounded-full bg-gradient-to-b from-white to-[#ffe2f2] font-display text-[13px] font-black text-[#b0127a] shadow">
                GO
              </span>
            </span>
            <span className="mt-1 whitespace-nowrap font-display text-[12px] font-bold text-brand-700">Play WinGo</span>
          </button>
        </div>
        {SIDE[1].map(item)}
      </div>
    </nav>
  );
};
