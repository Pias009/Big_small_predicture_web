import React from 'react';
import { Flame } from 'lucide-react';
import type { Round, IntervalSeconds } from '../types/game';
import { SectionTitle } from './Casino';

interface RoadmapTrendsProps {
  rounds: Round[];
  intervalSeconds: IntervalSeconds;
}

export const RoadmapTrends: React.FC<RoadmapTrendsProps> = ({ rounds }) => {
  const settled = rounds.filter((r) => r.winning_choice !== null).slice(0, 30);

  const bigCount = settled.filter((r) => r.winning_choice === 'BIG').length;
  const smallCount = settled.length - bigCount;
  const bigPercent = settled.length ? Math.round((bigCount / settled.length) * 100) : 50;
  const smallPercent = 100 - bigPercent;

  // Current streak
  const streakChoice = settled[0]?.winning_choice ?? null;
  let streakCount = 0;
  for (const r of settled) {
    if (r.winning_choice === streakChoice) streakCount++;
    else break;
  }

  // Bead plate: oldest first, columns of 5
  const chronological = [...settled].reverse();
  const columns: Round[][] = [];
  for (let i = 0; i < chronological.length; i += 5) columns.push(chronological.slice(i, i + 5));

  return (
    <section aria-label="Trends" className="surface rounded-3xl p-4 sm:p-5">
      <SectionTitle
        sub={`Last ${settled.length} draws`}
        aside={
          streakCount > 1 && streakChoice ? (
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold ring-1 ring-gold-500/40 ${
                streakChoice === 'BIG' ? 'bg-big-600 text-fg' : 'bg-onyx-700 text-fg'
              }`}
            >
              <Flame className="h-3.5 w-3.5 text-gold-300" />
              {streakCount} {streakChoice === 'BIG' ? 'Big' : 'Small'} in a row
            </span>
          ) : null
        }
      >
        Scoreboard
      </SectionTitle>

      {/* Split */}
      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-2xl border border-gold-500/25 bg-[radial-gradient(120%_90%_at_30%_10%,#2a2a2a,#0b0b0b)] p-3">
          <span className="font-display text-xs font-semibold uppercase tracking-wider text-fg-muted">Small · 0–4</span>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span className="font-display text-2xl font-semibold tabular text-fg">{smallPercent}%</span>
            <span className="text-xs text-fg-dim">{smallCount} {smallCount === 1 ? 'draw' : 'draws'}</span>
          </div>
        </div>
        <div className="rounded-2xl border border-gold-500/25 bg-[radial-gradient(120%_90%_at_30%_10%,#8f1520,#3d050b)] p-3">
          <span className="font-display text-xs font-semibold uppercase tracking-wider text-big-300">Big · 5–9</span>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span className="font-display text-2xl font-semibold tabular text-fg">{bigPercent}%</span>
            <span className="text-xs text-fg-muted">{bigCount} {bigCount === 1 ? 'draw' : 'draws'}</span>
          </div>
        </div>
      </div>

      {/* Bead plate */}
      <div className="mt-4">
        <div className="mb-2 flex items-center justify-between">
          <span className="text-xs font-medium text-fg-muted">Bead plate</span>
          <span className="flex items-center gap-3 text-[11px] font-medium text-fg-dim">
            <span className="flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-full bg-onyx-700 ring-1 ring-gold-500" /> S = Small
            </span>
            <span className="flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-full bg-big-500 ring-1 ring-gold-500" /> B = Big
            </span>
          </span>
        </div>
        <div className="no-scrollbar overflow-x-auto rounded-2xl border border-gold-500/25 bg-black/30 p-3">
          {settled.length === 0 ? (
            <p className="py-6 text-center text-sm text-fg-muted">The board fills as draws settle.</p>
          ) : (
            <div className="flex min-w-max gap-1.5">
              {columns.map((col, c) => (
                <div key={c} className="flex flex-col gap-1.5">
                  {col.map((item) => {
                    const isBig = item.winning_choice === 'BIG';
                    return (
                      <span
                        key={item.id}
                        title={`#${item.id.slice(0, 6)} · ${item.winning_choice} ${item.winning_digit}`}
                        className={`grid h-7 w-7 place-items-center rounded-full text-[11px] font-bold text-fg ring-1 ring-gold-500/80 ${
                          isBig
                            ? 'bg-[radial-gradient(circle_at_35%_30%,#ff7676,#d11f2a_50%,#6e0a13)]'
                            : 'bg-[radial-gradient(circle_at_35%_30%,#5a5a5a,#1a1a1a_50%,#000)]'
                        }`}
                      >
                        {isBig ? 'B' : 'S'}
                      </span>
                    );
                  })}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
