import React from 'react';
import { X } from 'lucide-react';
import type { Round } from '../types/game';

interface RoundDetailModalProps {
  round: Round | null;
  onClose: () => void;
}

export const RoundDetailModal: React.FC<RoundDetailModalProps> = ({ round, onClose }) => {
  if (!round) return null;

  const isBig = round.winning_choice === 'BIG';
  const total = round.total_big_pool + round.total_small_pool;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/75 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="bg-slate-900 border border-slate-800 w-full max-w-md rounded-2xl p-4 sm:p-6 shadow-2xl relative space-y-4 sm:space-y-5">
        <button
          onClick={onClose}
          className="absolute top-3 right-3 sm:top-4 sm:right-4 p-2 rounded-lg text-slate-400 hover:text-slate-200 hover:bg-slate-800 transition-colors cursor-pointer min-h-[36px] min-w-[36px] flex items-center justify-center"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="flex items-center gap-3">
          <div
            className={`w-9 h-9 sm:w-10 sm:h-10 rounded-xl flex items-center justify-center font-mono font-black text-base sm:text-lg shrink-0 ${
              isBig
                ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                : 'bg-indigo-500/20 text-indigo-400 border border-indigo-500/30'
            }`}
          >
            {round.winning_choice ? (isBig ? 'B' : 'S') : '?'}
          </div>
          <div>
            <h3 className="text-sm sm:text-base font-bold text-slate-100 flex items-center gap-2">
              Round #{round.id.slice(0, 8).toUpperCase()}
            </h3>
            <p className="text-[11px] sm:text-xs text-slate-400">
              Interval: {round.interval_seconds}s | Status: {round.status}
            </p>
          </div>
        </div>

        {/* Outcome Banner */}
        <div
          className={`p-3.5 sm:p-4 rounded-xl border flex items-center justify-between ${
            isBig
              ? 'bg-emerald-950/40 border-emerald-800/80'
              : 'bg-indigo-950/40 border-indigo-800/80'
          }`}
        >
          <div>
            <span className="text-[10px] uppercase font-bold text-slate-400 block tracking-wider">
              Settled Winner
            </span>
            <span
              className={`text-lg sm:text-xl font-mono font-black ${
                isBig ? 'text-emerald-400' : 'text-indigo-400'
              }`}
            >
              {round.winning_choice} (Digit {round.winning_digit})
            </span>
          </div>

          <div className="text-right">
            <span className="text-[10px] uppercase font-bold text-slate-400 block tracking-wider">
              Winning Odds
            </span>
            <span className="text-lg sm:text-xl font-mono font-black text-amber-400">
              {round.winning_multiplier.toFixed(2)}x
            </span>
          </div>
        </div>

        {/* Pool Breakdown */}
        <div className="grid grid-cols-2 gap-2.5 sm:gap-3 text-xs font-mono">
          <div className="p-2.5 sm:p-3 bg-slate-950/60 rounded-xl border border-slate-800">
            <span className="text-slate-500 block text-[9px] sm:text-[10px]">BIG POOL STAKE</span>
            <span className="font-bold text-emerald-400 text-xs sm:text-sm">
              ${round.total_big_pool.toLocaleString()}
            </span>
          </div>
          <div className="p-2.5 sm:p-3 bg-slate-950/60 rounded-xl border border-slate-800">
            <span className="text-slate-500 block text-[9px] sm:text-[10px]">SMALL POOL STAKE</span>
            <span className="font-bold text-indigo-400 text-xs sm:text-sm">
              ${round.total_small_pool.toLocaleString()}
            </span>
          </div>
          <div className="p-2.5 sm:p-3 bg-slate-950/60 rounded-xl border border-slate-800">
            <span className="text-slate-500 block text-[9px] sm:text-[10px]">TOTAL POOL</span>
            <span className="font-bold text-slate-200 text-xs sm:text-sm">
              ${total.toLocaleString()}
            </span>
          </div>
          <div className="p-2.5 sm:p-3 bg-slate-950/60 rounded-xl border border-slate-800">
            <span className="text-slate-500 block text-[9px] sm:text-[10px]">HOUSE PROFIT</span>
            <span className="font-bold text-emerald-400 text-xs sm:text-sm">
              +${round.house_profit.toFixed(2)}
            </span>
          </div>
        </div>

        {/* Settlement Type & Timestamp */}
        <div className="p-2.5 sm:p-3 bg-slate-950/60 rounded-xl border border-slate-800 flex items-center justify-between text-xs font-mono">
          <span className="text-slate-500 text-[11px] sm:text-xs">Settled Method:</span>
          <span
            className={`px-2 py-0.5 rounded font-bold text-[10px] ${
              round.settled_by === 'admin_override'
                ? 'bg-amber-950 text-amber-300 border border-amber-800'
                : 'bg-slate-800 text-slate-300'
            }`}
          >
            {round.settled_by.toUpperCase()}
          </span>
        </div>

        <button
          onClick={onClose}
          className="w-full py-3 rounded-xl text-xs font-bold bg-slate-800 hover:bg-slate-700 text-slate-300 transition-colors cursor-pointer min-h-[44px]"
        >
          Close Inspector
        </button>
      </div>
    </div>
  );
};
