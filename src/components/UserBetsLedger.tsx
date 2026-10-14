import React from 'react';
import { Clock } from 'lucide-react';
import type { Bet, Round } from '../types/game';
import { SectionTitle } from './Casino';

interface UserBetsLedgerProps {
  bets: Bet[];
  currentRound?: Round;
}

const money = (n: number) => n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const ChoiceBadge: React.FC<{ choice: Bet['choice'] }> = ({ choice }) => (
  <span
    className={`grid h-9 w-9 shrink-0 place-items-center rounded-full font-display text-sm font-bold text-fg ring-[1.5px] ring-gold-500/80 ${
      choice === 'BIG'
        ? 'bg-[radial-gradient(circle_at_35%_30%,#ff7676,#d11f2a_50%,#6e0a13)]'
        : 'bg-[radial-gradient(circle_at_35%_30%,#5a5a5a,#1a1a1a_50%,#000)]'
    }`}
  >
    {choice === 'BIG' ? 'B' : 'S'}
  </span>
);

const Stat: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div className="rounded-2xl border border-gold-500/20 bg-black/25 p-3">
    <span className="block text-[10px] font-semibold uppercase tracking-[0.14em] text-fg-dim">{label}</span>
    {children}
  </div>
);

export const UserBetsLedger: React.FC<UserBetsLedgerProps> = ({ bets, currentRound }) => {
  const activeBets = currentRound
    ? bets.filter((b) => b.round_id === currentRound.id && b.status === 'pending')
    : [];
  const pastBets = bets.filter((b) => b.status !== 'pending');
  const settled = pastBets.filter((b) => b.status === 'won' || b.status === 'lost');

  const wins = settled.filter((b) => b.status === 'won').length;
  const winRate = settled.length ? Math.round((wins / settled.length) * 100) : 0;
  const net = settled.reduce((s, b) => s + (b.status === 'won' ? b.payout - b.amount : -b.amount), 0);

  return (
    <section aria-label="My bets" className="surface rounded-3xl p-4 sm:p-5">
      <SectionTitle aside={<span className="text-xs text-fg-dim">{bets.length} total</span>}>My bets</SectionTitle>

      {/* Summary */}
      <div className="mb-4 grid grid-cols-3 gap-2">
        <Stat label="Net">
          <span
            className={`mt-0.5 block truncate font-display text-base font-semibold tabular ${
              net > 0 ? 'gold-text' : net < 0 ? 'text-loss-400' : 'text-fg'
            }`}
          >
            {net >= 0 ? '+' : '−'}${money(Math.abs(net))}
          </span>
        </Stat>
        <Stat label="Win rate">
          <span className="mt-0.5 block font-display text-base font-semibold tabular text-fg">{winRate}%</span>
        </Stat>
        <Stat label="Settled">
          <span className="mt-0.5 block font-display text-base font-semibold tabular text-fg">{settled.length}</span>
        </Stat>
      </div>

      {/* In this round */}
      {activeBets.length > 0 && (
        <div className="mb-4 rounded-2xl border border-gold-400/50 bg-gold-950/50 p-3">
          <div className="mb-2 flex items-center justify-between text-xs font-semibold">
            <span className="flex items-center gap-1.5 font-display uppercase tracking-[0.12em] text-gold-300">
              <Clock className="h-3.5 w-3.5" />
              On the table
            </span>
            <span className="tabular text-fg">${money(activeBets.reduce((s, b) => s + b.amount, 0))} staked</span>
          </div>
          <ul className="space-y-1">
            {activeBets.map((b) => {
              const mult =
                b.choice === 'BIG' ? currentRound?.multiplier_big ?? 1.95 : currentRound?.multiplier_small ?? 1.95;
              return (
                <li key={b.id} className="flex min-h-11 items-center gap-3">
                  <ChoiceBadge choice={b.choice} />
                  <div className="min-w-0 flex-1 leading-tight">
                    <span className="block text-sm font-medium text-fg">
                      {b.choice === 'BIG' ? 'Big' : 'Small'} · ${money(b.amount)}
                    </span>
                    <span className="text-xs text-fg-dim">Awaiting draw</span>
                  </div>
                  <div className="text-right leading-tight">
                    <span className="block text-[11px] text-fg-dim">Could win</span>
                    <span className="text-sm font-bold tabular text-gold-300">${money(b.amount * mult)}</span>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {/* History */}
      {pastBets.length === 0 && activeBets.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-gold-500/30 py-10 text-center">
          <p className="font-display text-sm font-semibold uppercase tracking-[0.12em] text-gold-300">No bets yet</p>
          <p className="mt-1 text-sm text-fg-muted">Pick Big or Small, drop a chip and place your first bet.</p>
        </div>
      ) : (
        <ul className="divide-y divide-gold-500/10">
          {pastBets.slice(0, 15).map((b) => {
            const won = b.status === 'won';
            const refunded = b.status === 'refunded';
            return (
              <li key={b.id} className="flex min-h-14 items-center gap-3 py-2">
                <ChoiceBadge choice={b.choice} />
                <div className="min-w-0 flex-1 leading-tight">
                  <span className="block text-sm font-medium text-fg">
                    {b.choice === 'BIG' ? 'Big' : 'Small'} · ${money(b.amount)}
                  </span>
                  <span className="font-mono text-xs text-fg-dim">#{b.round_id.slice(0, 8).toUpperCase()}</span>
                </div>
                <div className="text-right leading-tight">
                  <span
                    className={`block text-sm font-bold tabular ${
                      won ? 'text-gold-300' : refunded ? 'text-fg-muted' : 'text-loss-400'
                    }`}
                  >
                    {won ? `+$${money(b.payout)}` : refunded ? `$${money(b.amount)}` : `−$${money(b.amount)}`}
                  </span>
                  <span
                    className={`font-display text-[10px] font-semibold uppercase tracking-[0.14em] ${
                      won ? 'text-gold-400' : refunded ? 'text-fg-dim' : 'text-loss-400'
                    }`}
                  >
                    {won ? 'Won' : refunded ? 'Refunded' : 'Lost'}
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
};
