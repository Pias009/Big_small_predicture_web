import React, { useEffect, useState, useRef } from 'react';
import { Trophy, TrendingDown, Clock, X, Zap } from 'lucide-react';
import type { Choice, IntervalSeconds } from '../types/game';

export interface ResultPopupData {
  roundId: string;
  intervalSeconds: IntervalSeconds;
  winningChoice: Choice;
  winningDigit: number;
  multiplier: number;
  userOutcome: 'won' | 'lost' | 'spectator';
  winAmount: number;
  lossAmount: number;
  playerChoice?: Choice;
  totalStake?: number;
  timestamp?: number;
}

interface ResultPopupProps {
  data: ResultPopupData | null;
  onClose: () => void;
  durationMs?: number; // 2000ms (2s)
}

export const ResultPopup: React.FC<ResultPopupProps> = ({
  data,
  onClose,
  durationMs = 2000,
}) => {
  const [progress, setProgress] = useState(100);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Auto-close strictly after 2 seconds (2000ms) with a smooth progress bar
  useEffect(() => {
    if (!data) return;

    setProgress(100);
    const startTime = Date.now();

    const interval = setInterval(() => {
      const elapsed = Date.now() - startTime;
      const remainingPct = Math.max(0, 100 - (elapsed / durationMs) * 100);
      setProgress(remainingPct);
    }, 16);

    const timer = setTimeout(() => {
      onCloseRef.current();
    }, durationMs);

    return () => {
      clearInterval(interval);
      clearTimeout(timer);
    };
  }, [data?.roundId, data?.timestamp, durationMs]);

  if (!data) return null;

  const isWin = data.userOutcome === 'won';
  const isLoss = data.userOutcome === 'lost';
  const isBig = data.winningChoice === 'BIG';

  return (
    /* Floating container with ZERO background blur - user background stays 100% visible and sharp */
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/20 pointer-events-auto animate-in fade-in zoom-in-95 duration-150 cursor-pointer"
      style={{ backdropFilter: 'none', WebkitBackdropFilter: 'none' }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-[340px] sm:max-w-sm rounded-3xl p-5 sm:p-6 shadow-2xl relative border-2 overflow-hidden transition-all cursor-default bg-slate-900 ${
          isWin
            ? 'border-emerald-400 shadow-emerald-950/90 ring-4 ring-emerald-500/20'
            : isLoss
            ? 'border-rose-500 shadow-rose-950/90 ring-4 ring-rose-500/20'
            : 'border-indigo-400 shadow-indigo-950/80 ring-4 ring-indigo-500/20'
        }`}
      >
        {/* Close Button top-right */}
        <button
          onClick={onClose}
          className="absolute top-3 right-3 p-1.5 rounded-full text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer z-10"
          aria-label="Close"
        >
          <X className="w-4 h-4" />
        </button>

        {/* 2-Second Progress Countdown Bar at the very top */}
        <div className="absolute top-0 left-0 right-0 h-1.5 bg-slate-950">
          <div
            className={`h-full transition-all duration-75 ease-linear ${
              isWin ? 'bg-emerald-400' : isLoss ? 'bg-rose-500' : 'bg-indigo-400'
            }`}
            style={{ width: `${progress}%` }}
          />
        </div>

        {/* Content Box */}
        <div className="flex flex-col items-center text-center space-y-3 pt-1">
          {/* Status Icon */}
          <div
            className={`w-14 h-14 sm:w-16 sm:h-16 rounded-2xl flex items-center justify-center shadow-lg ${
              isWin
                ? 'bg-emerald-500/20 border border-emerald-400/50 text-emerald-400 animate-bounce'
                : isLoss
                ? 'bg-rose-500/20 border border-rose-400/50 text-rose-400'
                : 'bg-indigo-500/20 border border-indigo-400/50 text-indigo-400'
            }`}
          >
            {isWin ? (
              <Trophy className="w-7 h-7 sm:w-8 sm:h-8 stroke-[2.2]" />
            ) : isLoss ? (
              <TrendingDown className="w-7 h-7 sm:w-8 sm:h-8 stroke-[2.2]" />
            ) : (
              <Zap className="w-7 h-7 sm:w-8 sm:h-8 stroke-[2.2]" />
            )}
          </div>

          {/* Heading */}
          <div>
            <span
              className={`text-[11px] font-mono uppercase tracking-widest font-black ${
                isWin ? 'text-emerald-400' : isLoss ? 'text-rose-400' : 'text-indigo-400'
              }`}
            >
              {isWin ? '🎉 YOU WON!' : isLoss ? '💔 YOU LOST' : '🎯 ROUND SETTLED'}
            </span>
            <div className="mt-0.5">
              {isWin ? (
                <div className="text-emerald-400 font-mono text-3xl sm:text-4xl font-black tracking-tight">
                  +${data.winAmount.toFixed(2)}
                </div>
              ) : isLoss ? (
                <div className="text-rose-400 font-mono text-3xl sm:text-4xl font-black tracking-tight">
                  -${data.lossAmount.toFixed(2)}
                </div>
              ) : (
                <div className="text-slate-100 font-mono text-2xl sm:text-3xl font-black tracking-tight">
                  {data.winningChoice} ({data.winningDigit})
                </div>
              )}
            </div>
          </div>

          {/* Result Badge Details Table */}
          <div className="w-full bg-slate-950 border border-slate-800 rounded-2xl p-3 space-y-2 text-xs font-mono">
            <div className="flex items-center justify-between">
              <span className="text-slate-400">Winning Result:</span>
              <span
                className={`font-black px-2 py-0.5 rounded text-xs ${
                  isBig
                    ? 'bg-emerald-950 text-emerald-300 border border-emerald-800'
                    : 'bg-indigo-950 text-indigo-300 border border-indigo-800'
                }`}
              >
                {data.winningChoice} (Digit {data.winningDigit})
              </span>
            </div>

            <div className="flex items-center justify-between">
              <span className="text-slate-400">Odds Multiplier:</span>
              <span className="font-bold text-amber-400">{data.multiplier.toFixed(2)}x</span>
            </div>

            {data.playerChoice && (
              <div className="flex items-center justify-between pt-1 border-t border-slate-800/80">
                <span className="text-slate-400">Your Prediction:</span>
                <span className={`font-bold ${data.playerChoice === data.winningChoice ? 'text-emerald-400' : 'text-rose-400'}`}>
                  {data.playerChoice} (${data.totalStake ?? 0})
                </span>
              </div>
            )}
          </div>

          {/* 2s Timer Indicator Text & Tap to close */}
          <div className="w-full flex items-center justify-between text-[11px] font-mono text-slate-500 pt-0.5">
            <span className="flex items-center gap-1 text-[11px]">
              <Clock className="w-3 h-3 text-slate-400 animate-spin" />
              Auto-closing in 2s
            </span>
            <button
              onClick={onClose}
              className="text-slate-400 hover:text-slate-200 transition-colors cursor-pointer underline text-[11px]"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
