import React from 'react';
import { ListFilter, CheckCircle2, XCircle, Clock } from 'lucide-react';
import type { Bet, Round } from '../types/game';

interface UserBetsLedgerProps {
  bets: Bet[];
  currentRound?: Round;
}

export const UserBetsLedger: React.FC<UserBetsLedgerProps> = ({ bets, currentRound }) => {
  const currentRoundBets = currentRound
    ? bets.filter((b) => b.round_id === currentRound.id && b.status === 'pending')
    : [];
  const pastBets = bets.filter((b) => b.status !== 'pending');

  return (
    <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-4 sm:p-5 flex flex-col gap-3.5 sm:gap-4 shadow-lg">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <ListFilter className="w-4 h-4 text-emerald-400" />
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300">
            My Betting Ledger
          </h3>
        </div>
        <span className="text-xs font-mono text-slate-500">
          {bets.length} entries
        </span>
      </div>

      {/* Active Bets in Current Round */}
      {currentRoundBets.length > 0 && (
        <div className="p-3 bg-slate-950/80 border border-emerald-900/40 rounded-xl space-y-2">
          <div className="flex items-center justify-between text-xs text-emerald-400 font-semibold">
            <span className="flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 animate-spin" />
              Active This Round
            </span>
            <span className="font-mono">
              Total: ${currentRoundBets.reduce((s, b) => s + b.amount, 0).toLocaleString()}
            </span>
          </div>

          <div className="space-y-1.5">
            {currentRoundBets.map((b) => {
              const isBig = b.choice === 'BIG';
              const mult = isBig
                ? currentRound?.multiplier_big ?? 1.95
                : currentRound?.multiplier_small ?? 1.95;
              const estWin = (b.amount * mult).toFixed(2);

              return (
                <div
                  key={b.id}
                  className="flex items-center justify-between text-xs py-2 px-2.5 bg-slate-900/90 rounded-lg border border-slate-800/80"
                >
                  <div className="flex items-center gap-2">
                    <span
                      className={`font-mono font-bold px-1.5 py-0.5 rounded text-[10px] ${
                        isBig
                          ? 'bg-emerald-950 text-emerald-300 border border-emerald-800'
                          : 'bg-indigo-950 text-indigo-300 border border-indigo-800'
                      }`}
                    >
                      {b.choice}
                    </span>
                    <span className="font-mono text-slate-200 font-bold">${b.amount}</span>
                  </div>
                  <div className="font-mono text-slate-400 text-[11px]">
                    Est. Return: <span className="text-emerald-400 font-bold">${estWin}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Mobile Card List (Visible on < 640px) */}
      <div className="block sm:hidden space-y-2">
        {pastBets.length === 0 && currentRoundBets.length === 0 ? (
          <div className="text-center py-6 text-xs text-slate-500">
            No bets placed yet. Tap BIG or SMALL above to place your first bet!
          </div>
        ) : (
          pastBets.slice(0, 10).map((b) => {
            const won = b.status === 'won';
            const isBig = b.choice === 'BIG';

            return (
              <div
                key={b.id}
                className="p-3 bg-slate-950/70 border border-slate-800/80 rounded-xl flex items-center justify-between text-xs font-mono"
              >
                <div className="flex items-center gap-2.5">
                  <span
                    className={`px-2 py-0.5 rounded font-black text-[11px] ${
                      isBig
                        ? 'bg-emerald-950/80 text-emerald-400 border border-emerald-800'
                        : 'bg-indigo-950/80 text-indigo-400 border border-indigo-800'
                    }`}
                  >
                    {b.choice}
                  </span>
                  <div>
                    <span className="text-slate-400 block text-[10px]">
                      #{b.round_id.slice(0, 6).toUpperCase()}
                    </span>
                    <span className="text-slate-200 font-bold">${b.amount} stake</span>
                  </div>
                </div>

                <div className="text-right">
                  {won ? (
                    <div>
                      <span className="text-emerald-400 font-bold block text-sm">
                        +${b.payout.toFixed(2)}
                      </span>
                      <span className="inline-flex items-center gap-1 text-[10px] text-emerald-400 font-bold">
                        <CheckCircle2 className="w-3 h-3" /> WIN
                      </span>
                    </div>
                  ) : b.status === 'refunded' ? (
                    <span className="text-amber-400 font-semibold text-xs">REFUNDED</span>
                  ) : (
                    <div>
                      <span className="text-slate-500 block text-sm">$0.00</span>
                      <span className="inline-flex items-center gap-1 text-[10px] text-rose-400">
                        <XCircle className="w-3 h-3" /> LOSS
                      </span>
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Desktop Table View (Hidden on mobile) */}
      <div className="hidden sm:block overflow-x-auto">
        {pastBets.length === 0 && currentRoundBets.length === 0 ? (
          <div className="text-center py-8 text-xs text-slate-500">
            No bets placed yet. Choose BIG or SMALL above to place your first prediction!
          </div>
        ) : (
          <table className="w-full text-left text-xs font-mono">
            <thead>
              <tr className="border-b border-slate-800 text-slate-500 text-[11px] uppercase tracking-wider">
                <th className="pb-2">Round</th>
                <th className="pb-2">Choice</th>
                <th className="pb-2">Wager</th>
                <th className="pb-2">Payout</th>
                <th className="pb-2 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/50">
              {pastBets.slice(0, 10).map((b) => {
                const won = b.status === 'won';
                const isBig = b.choice === 'BIG';

                return (
                  <tr key={b.id} className="hover:bg-slate-800/30 transition-colors">
                    <td className="py-2.5 text-slate-400">
                      #{b.round_id.slice(0, 8).toUpperCase()}
                    </td>
                    <td className="py-2.5">
                      <span
                        className={`px-1.5 py-0.5 rounded font-bold text-[10px] ${
                          isBig
                            ? 'bg-emerald-950/60 text-emerald-400 border border-emerald-800/50'
                            : 'bg-indigo-950/60 text-indigo-400 border border-indigo-800/50'
                        }`}
                      >
                        {b.choice}
                      </span>
                    </td>
                    <td className="py-2.5 text-slate-300 font-semibold">${b.amount}</td>
                    <td className="py-2.5">
                      {won ? (
                        <span className="text-emerald-400 font-bold">+${b.payout.toFixed(2)}</span>
                      ) : b.status === 'refunded' ? (
                        <span className="text-amber-400">Refunded</span>
                      ) : (
                        <span className="text-slate-500">$0.00</span>
                      )}
                    </td>
                    <td className="py-2.5 text-right">
                      {won ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-400 bg-emerald-950/40 px-2 py-0.5 rounded border border-emerald-800/50">
                          <CheckCircle2 className="w-3 h-3" />
                          WIN
                        </span>
                      ) : b.status === 'refunded' ? (
                        <span className="text-amber-400 text-[11px]">REFUND</span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-400 bg-rose-950/40 px-2 py-0.5 rounded border border-rose-800/50">
                          <XCircle className="w-3 h-3" />
                          LOSS
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
};
