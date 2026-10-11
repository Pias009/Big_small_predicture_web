import React from 'react';
import { History, ChevronRight } from 'lucide-react';
import type { Round } from '../types/game';

interface HistoryRibbonProps {
  rounds: Round[];
  onSelectRound?: (round: Round) => void;
}

export const HistoryRibbon: React.FC<HistoryRibbonProps> = ({ rounds, onSelectRound }) => {
  // Recent 20 rounds
  const recent20 = rounds.slice(0, 20);

  // Quick stats over the recent 20
  const bigCount = recent20.filter((r) => r.winning_choice === 'BIG').length;
  const smallCount = recent20.filter((r) => r.winning_choice === 'SMALL').length;

  return (
    <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-3.5 sm:p-4 flex flex-col gap-2.5 sm:gap-3 shadow-lg">
      {/* Ribbon Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5 sm:gap-2">
          <History className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-400" />
          <span className="text-[11px] sm:text-xs font-bold uppercase tracking-wider text-slate-300">
            Recent 20 Rounds
          </span>
        </div>

        {/* Big / Small Distribution count */}
        <div className="flex items-center gap-2 sm:gap-3 text-[11px] sm:text-xs font-mono">
          <span className="text-emerald-400 font-semibold">
            B: {bigCount} ({recent20.length ? Math.round((bigCount / recent20.length) * 100) : 0}%)
          </span>
          <span className="text-slate-600">/</span>
          <span className="text-indigo-400 font-semibold">
            S: {smallCount} ({recent20.length ? Math.round((smallCount / recent20.length) * 100) : 0}%)
          </span>
        </div>
      </div>

      {/* Horizontal Scroll Ribbon with smooth touch scrolling */}
      <div className="flex items-center gap-2 overflow-x-auto py-1 scrollbar-thin touch-pan-x -mx-1 px-1">
        {recent20.length === 0 ? (
          <div className="text-xs text-slate-500 italic py-2">No settled rounds yet...</div>
        ) : (
          recent20.map((r, idx) => {
            const isBig = r.winning_choice === 'BIG';
            return (
              <button
                key={r.id || idx}
                onClick={() => onSelectRound?.(r)}
                title={`Round #${r.id.slice(0, 8)} | Result: ${r.winning_choice} (${r.winning_digit}) | Multiplier: ${r.winning_multiplier}x | House Profit: $${r.house_profit}`}
                className={`group relative shrink-0 flex flex-col items-center justify-center w-10 h-12 sm:w-11 sm:h-13 rounded-xl border transition-all cursor-pointer min-h-[44px] ${
                  isBig
                    ? 'bg-emerald-950/40 border-emerald-800/80 hover:border-emerald-400 text-emerald-400 hover:bg-emerald-900/50'
                    : 'bg-indigo-950/40 border-indigo-800/80 hover:border-indigo-400 text-indigo-400 hover:bg-indigo-900/50'
                }`}
              >
                {/* Badge Indicator 'B' or 'S' */}
                <span className="font-mono text-sm sm:text-base font-black tracking-tight leading-none">
                  {isBig ? 'B' : 'S'}
                </span>
                {/* Digit subscript */}
                <span className="text-[10px] font-mono text-slate-400 mt-0.5">
                  {r.winning_digit ?? '-'}
                </span>

                {/* Latest badge glow */}
                {idx === 0 && (
                  <span className="absolute -top-1 -right-1 w-2.5 h-2.5 bg-amber-400 rounded-full ring-2 ring-slate-900 animate-ping" />
                )}
              </button>
            );
          })
        )}
      </div>
    </div>
  );
};
