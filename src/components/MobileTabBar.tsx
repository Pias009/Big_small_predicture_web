import React from 'react';
import { motion } from 'motion/react';
import { Gamepad2, BarChart3, ReceiptText } from 'lucide-react';

export type MobileTab = 'arena' | 'trends' | 'ledger';

interface MobileTabBarProps {
  active: MobileTab;
  onChange: (tab: MobileTab) => void;
  pendingBets: number;
}

const TABS: { id: MobileTab; label: string; Icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'arena', label: 'Play', Icon: Gamepad2 },
  { id: 'trends', label: 'Trends', Icon: BarChart3 },
  { id: 'ledger', label: 'My bets', Icon: ReceiptText },
];

export const MobileTabBar: React.FC<MobileTabBarProps> = ({ active, onChange, pendingBets }) => (
  <nav
    aria-label="Sections"
    className="rail pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-gold-500/30 lg:hidden"
  >
    <div className="mx-auto grid h-16 max-w-md grid-cols-3">
      {TABS.map(({ id, label, Icon }) => {
        const isActive = active === id;
        return (
          <button
            key={id}
            onClick={() => onChange(id)}
            aria-current={isActive ? 'page' : undefined}
            className="relative flex flex-col items-center justify-center gap-1"
          >
            {isActive && (
              <motion.span
                layoutId="tab-indicator"
                transition={{ type: 'spring', stiffness: 500, damping: 40 }}
                className="absolute top-0 h-0.5 w-10 rounded-full bg-gradient-to-r from-gold-600 via-gold-300 to-gold-600"
              />
            )}
            <span className="relative">
              <Icon className={`h-[22px] w-[22px] transition-colors ${isActive ? 'text-gold-300' : 'text-fg-dim'}`} />
              {id === 'ledger' && pendingBets > 0 && (
                <span className="absolute -right-2 -top-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-big-500 px-1 text-[10px] font-bold leading-none text-fg ring-1 ring-gold-400">
                  {pendingBets}
                </span>
              )}
            </span>
            <span className={`font-display text-[11px] font-semibold uppercase tracking-[0.1em] ${isActive ? 'text-gold-200' : 'text-fg-dim'}`}>{label}</span>
          </button>
        );
      })}
    </div>
  </nav>
);
