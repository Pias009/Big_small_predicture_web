import React from 'react';
import type { Round } from '../types/game';
import { Sheet } from './Sheet';
import { NumberBall } from './NumberBall';

interface RoundDetailModalProps {
  round: Round | null;
  onClose: () => void;
}

const money = (n: number) => n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const Stat: React.FC<{ label: string; value: string; tone?: string }> = ({ label, value, tone = 'text-fg' }) => (
  <div className="rounded-2xl border border-gold-500/20 bg-black/25 p-3">
    <span className="block text-[11px] font-semibold uppercase tracking-wider text-fg-dim">{label}</span>
    <span className={`mt-0.5 block text-base font-bold tabular ${tone}`}>{value}</span>
  </div>
);

export const RoundDetailModal: React.FC<RoundDetailModalProps> = ({ round, onClose }) => {
  const isBig = round?.winning_choice === 'BIG';
  const total = round ? round.total_big_pool + round.total_small_pool : 0;
  const intervalLabel = round ? (round.interval_seconds < 60 ? `${round.interval_seconds}s` : `${round.interval_seconds / 60} min`) : '';

  return (
    <Sheet
      open={!!round}
      onClose={onClose}
      title={round ? `Round #${round.id.slice(0, 8).toUpperCase()}` : ''}
      subtitle={round ? `${intervalLabel} game · ${round.settled_by === 'admin_override' ? 'Admin settled' : 'Auto settled'}` : ''}
    >
      {round && (
        <>
          <div
            className={`mb-4 flex items-center justify-between rounded-2xl border border-gold-400/50 p-4 ${
              isBig
                ? 'bg-[radial-gradient(120%_90%_at_30%_10%,#8f1520,#3d050b)]'
                : 'bg-[radial-gradient(120%_90%_at_30%_10%,#2a2a2a,#0b0b0b)]'
            }`}
          >
            <div className="flex items-center gap-3">
              <NumberBall digit={round.winning_digit ?? 0} size="lg" />
              <div className="leading-tight">
                <span className="block text-xs font-semibold text-fg-muted">Result</span>
                <span className="font-display text-xl font-bold uppercase tracking-wider text-fg">
                  {isBig ? 'Big' : 'Small'}
                </span>
              </div>
            </div>
            <div className="text-right leading-tight">
              <span className="block text-xs font-semibold text-fg-muted">Paid out at</span>
              <span className="gold-text font-display text-xl font-bold tabular">×{round.winning_multiplier.toFixed(2)}</span>
            </div>
          </div>

          <div className="mb-5 grid grid-cols-2 gap-2">
            <Stat label="Big pool" value={`$${money(round.total_big_pool)}`} tone="text-big-300" />
            <Stat label="Small pool" value={`$${money(round.total_small_pool)}`} tone="text-fg" />
            <Stat label="Total pool" value={`$${money(total)}`} />
            <Stat label="House take" value={`$${money(round.house_profit)}`} tone="text-fg-muted" />
          </div>

          <button
            onClick={onClose}
            className="h-12 w-full rounded-2xl border border-gold-500/40 bg-black/30 font-display text-sm font-semibold uppercase tracking-[0.12em] text-gold-300 transition-colors hover:border-gold-400"
          >
            Done
          </button>
        </>
      )}
    </Sheet>
  );
};
