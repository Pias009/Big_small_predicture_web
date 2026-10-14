import React, { useState } from 'react';
import { ChevronRight } from 'lucide-react';
import type { Round } from '../types/game';
import { NumberBall } from './NumberBall';
import { SectionTitle } from './Casino';

interface HistoryRibbonProps {
  rounds: Round[];
  onSelectRound?: (round: Round) => void;
}

/** Tappable table of recent draws: round · number · size · payout. */
export const HistoryRibbon: React.FC<HistoryRibbonProps> = ({ rounds, onSelectRound }) => {
  const [expanded, setExpanded] = useState(false);
  const recent = rounds.slice(0, 20);
  const visible = expanded ? recent : recent.slice(0, 8);

  return (
    <section aria-label="Round history" className="surface rounded-3xl p-4 sm:p-5">
      <SectionTitle aside={<span className="text-xs text-fg-dim">Last {recent.length} draws</span>}>
        Draw history
      </SectionTitle>

      {recent.length === 0 ? (
        <p className="py-8 text-center text-sm text-fg-muted">No draws yet. The first ball drops soon.</p>
      ) : (
        <>
          <div className="grid grid-cols-[1fr_auto_4.5rem_3.5rem_1rem] items-center gap-x-3 border-b border-gold-500/20 px-2 pb-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-fg-dim">
            <span>Round</span>
            <span>No.</span>
            <span>Result</span>
            <span className="text-right">Paid</span>
            <span />
          </div>
          <ul className="mt-1 space-y-0.5">
            {visible.map((r) => {
              const isBig = r.winning_choice === 'BIG';
              return (
                <li key={r.id}>
                  <button
                    onClick={() => onSelectRound?.(r)}
                    className="grid min-h-12 w-full grid-cols-[1fr_auto_4.5rem_3.5rem_1rem] items-center gap-x-3 rounded-xl px-2 text-left transition-colors hover:bg-gold-500/[0.06]"
                  >
                    <span className="truncate font-mono text-xs text-fg-muted">#{r.id.slice(0, 8).toUpperCase()}</span>
                    <NumberBall digit={r.winning_digit ?? 0} size="md" />
                    <span
                      className={`font-display text-[13px] font-semibold uppercase tracking-wider ${
                        isBig ? 'text-big-400' : 'text-fg'
                      }`}
                    >
                      {isBig ? 'Big' : 'Small'}
                    </span>
                    <span className="text-right text-sm font-semibold tabular text-gold-300">
                      ×{r.winning_multiplier.toFixed(2)}
                    </span>
                    <ChevronRight className="h-4 w-4 text-gold-600" />
                  </button>
                </li>
              );
            })}
          </ul>
          {recent.length > 8 && (
            <button
              onClick={() => setExpanded((e) => !e)}
              className="mt-2 min-h-11 w-full rounded-xl border border-gold-500/30 font-display text-xs font-semibold uppercase tracking-[0.14em] text-gold-300 transition-colors hover:border-gold-400 hover:bg-gold-500/[0.06]"
            >
              {expanded ? 'Show less' : `Show all ${recent.length}`}
            </button>
          )}
        </>
      )}
    </section>
  );
};
