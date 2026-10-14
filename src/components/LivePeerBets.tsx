import React from 'react';
import { motion, AnimatePresence } from 'motion/react';
import type { LiveFeedBet, IntervalSeconds } from '../types/game';
import { MiniChip, SectionTitle } from './Casino';

interface LivePeerBetsProps {
  bets: LiveFeedBet[];
  activeInterval: IntervalSeconds;
  limit?: number;
}

/** Pick the chip a player would have pushed for this amount. */
const chipFor = (amount: number) =>
  amount >= 5000 ? 5000 : amount >= 1000 ? 1000 : amount >= 500 ? 500 : amount >= 100 ? 100 : amount >= 50 ? 50 : 10;

export const LivePeerBets: React.FC<LivePeerBetsProps> = ({ bets, activeInterval, limit = 8 }) => {
  const filtered = bets.filter((b) => b.intervalSeconds === activeInterval).slice(0, limit);
  const bigTotal = filtered.filter((b) => b.choice === 'BIG').reduce((s, b) => s + b.amount, 0);
  const smallTotal = filtered.filter((b) => b.choice === 'SMALL').reduce((s, b) => s + b.amount, 0);

  return (
    <section aria-label="Live bets" className="surface rounded-3xl p-4 sm:p-5">
      <SectionTitle
        sub="Players at this table"
        aside={
          <span className="inline-flex items-center gap-1.5 rounded-full border border-gold-500/40 bg-black/30 px-2.5 py-1 text-xs font-medium text-gold-300">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#3ddc84]" />
            Live
          </span>
        }
      >
        Live bets
      </SectionTitle>

      {filtered.length > 0 && (
        <div className="mb-3 grid grid-cols-2 gap-2 text-xs font-medium">
          <div className="flex items-center justify-between rounded-xl border border-gold-500/25 bg-onyx-800/80 px-3 py-2">
            <span className="text-fg-muted">On Small</span>
            <span className="font-semibold tabular text-fg">${smallTotal.toLocaleString()}</span>
          </div>
          <div className="flex items-center justify-between rounded-xl border border-gold-500/25 bg-big-950/80 px-3 py-2">
            <span className="text-big-300">On Big</span>
            <span className="font-semibold tabular text-fg">${bigTotal.toLocaleString()}</span>
          </div>
        </div>
      )}

      <ul className="divide-y divide-gold-500/10">
        {filtered.length === 0 ? (
          <li className="py-8 text-center text-sm text-fg-muted">Waiting for players to join the table…</li>
        ) : (
          <AnimatePresence initial={false}>
            {filtered.map((b) => {
              const isBig = b.choice === 'BIG';
              return (
                <motion.li
                  key={b.id}
                  layout
                  initial={{ opacity: 0, y: -8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.2 }}
                  className="flex min-h-12 items-center gap-3 px-1 py-1"
                >
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-ink-700 text-[11px] font-semibold text-gold-300 ring-1 ring-gold-500/40">
                    {b.username.slice(0, 2).toUpperCase()}
                  </span>
                  <div className="min-w-0 flex-1 leading-tight">
                    <span className="block truncate text-sm font-medium text-fg">{b.username}</span>
                    <span className="text-xs text-fg-dim">{b.time}</span>
                  </div>
                  <span
                    className={`rounded-md px-2 py-0.5 font-display text-[11px] font-semibold uppercase tracking-wider ${
                      isBig ? 'bg-big-600 text-fg' : 'bg-onyx-700 text-fg ring-1 ring-gold-500/30'
                    }`}
                  >
                    {isBig ? 'Big' : 'Small'}
                  </span>
                  <span className="flex w-20 items-center justify-end gap-1.5 text-sm font-semibold tabular text-fg">
                    <MiniChip value={chipFor(b.amount)} />${b.amount.toLocaleString()}
                  </span>
                </motion.li>
              );
            })}
          </AnimatePresence>
        )}
      </ul>
    </section>
  );
};
