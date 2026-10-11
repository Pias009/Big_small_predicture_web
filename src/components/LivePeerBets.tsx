import React from 'react';
import { Users2, ArrowUpRight, ShieldCheck } from 'lucide-react';
import type { LiveFeedBet, IntervalSeconds } from '../types/game';

interface LivePeerBetsProps {
  bets: LiveFeedBet[];
  activeInterval: IntervalSeconds;
}

export const LivePeerBets: React.FC<LivePeerBetsProps> = ({ bets, activeInterval }) => {
  const filteredBets = bets.filter((b) => b.intervalSeconds === activeInterval).slice(0, 15);

  return (
    <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-4 sm:p-5 flex flex-col gap-3.5 shadow-lg">
      <div className="flex items-center justify-between border-b border-slate-800/80 pb-3">
        <div className="flex items-center gap-2">
          <Users2 className="w-4 h-4 text-emerald-400" />
          <h3 className="text-xs sm:text-sm font-bold uppercase tracking-wider text-slate-200">
            Live Peer Wagers ({activeInterval}s)
          </h3>
        </div>
        <span className="flex items-center gap-1.5 text-[11px] font-mono text-emerald-400">
          <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
          Streaming Live
        </span>
      </div>

      <div className="space-y-1.5 max-h-[300px] overflow-y-auto scrollbar-thin pr-1">
        {filteredBets.length === 0 ? (
          <div className="text-center py-6 text-xs text-slate-500">
            Awaiting player activity in this round...
          </div>
        ) : (
          filteredBets.map((b) => {
            const isBig = b.choice === 'BIG';
            return (
              <div
                key={b.id}
                className="flex items-center justify-between py-2 px-3 bg-slate-950/70 border border-slate-800/80 rounded-xl text-xs font-mono transition-all hover:border-slate-700 animate-in fade-in slide-in-from-top-1 duration-200"
              >
                <div className="flex items-center gap-2.5">
                  <div className="w-6 h-6 rounded-full bg-slate-800 border border-slate-700 flex items-center justify-center text-[10px] font-bold text-slate-300">
                    {b.username.slice(0, 2).toUpperCase()}
                  </div>
                  <div>
                    <span className="text-slate-300 font-medium block text-xs leading-none">
                      {b.username}
                    </span>
                    <span className="text-[10px] text-slate-500">{b.time}</span>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <span
                    className={`px-2 py-0.5 rounded font-black text-[10px] ${
                      isBig
                        ? 'bg-emerald-950/80 text-emerald-400 border border-emerald-800'
                        : 'bg-indigo-950/80 text-indigo-400 border border-indigo-800'
                    }`}
                  >
                    {b.choice}
                  </span>
                  <span className="font-bold text-slate-200 text-xs">
                    ${b.amount.toLocaleString()}
                  </span>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
