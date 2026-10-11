import React from 'react';
import { Clock, Lock, Sparkles, AlertCircle, CheckCircle2 } from 'lucide-react';
import type { Round, IntervalSeconds, Choice } from '../types/game';

interface CircularCountdownProps {
  round?: Round;
  intervalSeconds: IntervalSeconds;
  remainingSeconds: number;
  lastSettledResult?: {
    winningChoice: Choice;
    winningDigit: number;
    multiplier: number;
  } | null;
}

export const CircularCountdown: React.FC<CircularCountdownProps> = ({
  round,
  intervalSeconds,
  remainingSeconds,
  lastSettledResult,
}) => {
  // Closes betting before 5s
  const isLocked = remainingSeconds <= 5;
  const isSettling = remainingSeconds === 0;

  // Circular progress calculations
  const radius = 58;
  const circumference = 2 * Math.PI * radius;
  const progressRatio = Math.max(0, Math.min(1, remainingSeconds / intervalSeconds));
  const strokeDashoffset = circumference - progressRatio * circumference;

  // Color mapping based on urgency
  const getProgressColor = () => {
    if (isSettling) return 'stroke-indigo-400';
    if (isLocked) return 'stroke-rose-500';
    if (remainingSeconds <= 10) return 'stroke-amber-400';
    return 'stroke-emerald-400';
  };

  return (
    <div className="relative flex flex-col items-center justify-center p-4 sm:p-6 bg-slate-900/60 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
      {/* Background glow effects */}
      <div
        className={`absolute -top-20 left-1/2 -translate-x-1/2 w-48 sm:w-64 h-48 sm:h-64 rounded-full blur-3xl pointer-events-none transition-opacity duration-700 ${
          isLocked ? 'bg-rose-500/15' : 'bg-emerald-500/10'
        }`}
      />

      {/* Header Metadata */}
      <div className="w-full flex items-center justify-between mb-2 sm:mb-4 text-xs">
        <div className="flex items-center gap-1.5 text-slate-400">
          <Clock className="w-3.5 h-3.5 text-slate-500" />
          <span className="font-mono text-slate-300 text-[11px] sm:text-xs">
            Round #{round ? round.id.slice(0, 8).toUpperCase() : '--------'}
          </span>
        </div>

        {/* Status Indicator */}
        <div className="flex items-center gap-1.5">
          {isLocked ? (
            <span className="inline-flex items-center gap-1 font-mono text-[10px] sm:text-[11px] font-semibold text-rose-400 bg-rose-950/80 border border-rose-800/80 px-2 py-0.5 rounded-md animate-pulse">
              <Lock className="w-3 h-3" />
              Locked (&le;5s)
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 font-mono text-[10px] sm:text-[11px] font-semibold text-emerald-400 bg-emerald-950/60 border border-emerald-800/60 px-2 py-0.5 rounded-md">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping" />
              Betting Open
            </span>
          )}
        </div>
      </div>

      {/* SVG Circular Countdown (Responsive sizing) */}
      <div className="relative flex items-center justify-center my-1 sm:my-2">
        <svg className="w-36 h-36 sm:w-44 sm:h-44 -rotate-90 transform" viewBox="0 0 140 140">
          {/* Background track */}
          <circle
            cx="70"
            cy="70"
            r={radius}
            className="stroke-slate-800/80"
            strokeWidth="7"
            fill="transparent"
          />
          {/* Animated active track */}
          <circle
            cx="70"
            cy="70"
            r={radius}
            className={`${getProgressColor()} transition-all duration-1000 ease-linear`}
            strokeWidth="7"
            strokeDasharray={circumference}
            strokeDashoffset={strokeDashoffset}
            strokeLinecap="round"
            fill="transparent"
          />
        </svg>

        {/* Center Digital Timer / Reveal */}
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
          {isSettling && lastSettledResult ? (
            <div className="flex flex-col items-center animate-in zoom-in-75 duration-300">
              <span className="text-[9px] sm:text-[10px] uppercase font-bold tracking-wider text-slate-400">Winner</span>
              <div
                className={`font-mono text-2xl sm:text-3xl font-extrabold tracking-tight px-2.5 py-0.5 sm:px-3 sm:py-1 rounded-xl my-0.5 shadow-lg ${
                  lastSettledResult.winningChoice === 'BIG'
                    ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/40'
                    : 'bg-indigo-500/20 text-indigo-400 border border-indigo-500/40'
                }`}
              >
                {lastSettledResult.winningChoice} ({lastSettledResult.winningDigit})
              </div>
              <span className="text-[10px] sm:text-[11px] font-mono text-amber-400 font-bold">
                {lastSettledResult.multiplier}x payout
              </span>
            </div>
          ) : (
            <div className="flex flex-col items-center">
              <span
                className={`font-mono text-3xl sm:text-5xl font-black tracking-tight ${
                  isLocked ? 'text-rose-400 animate-pulse' : 'text-slate-100'
                }`}
              >
                {String(Math.floor(remainingSeconds / 60)).padStart(2, '0')}:
                {String(remainingSeconds % 60).padStart(2, '0')}
              </span>
              <span className="text-[10px] sm:text-[11px] font-medium text-slate-400 mt-0.5 sm:mt-1 uppercase tracking-widest">
                {remainingSeconds}s Left
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Lock State Warning Banner (Mandatory: appears when remaining <= 5s) */}
      <div className="w-full mt-2 sm:mt-3 min-h-[44px] flex items-center justify-center">
        {isLocked ? (
          <div className="w-full flex items-center justify-center gap-2 px-3 py-2.5 bg-rose-950/80 border border-rose-800 rounded-xl text-rose-300 text-xs font-semibold animate-pulse shadow-lg shadow-rose-950/50">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            <span className="text-center">Bets Locked (&le;5s) — Calculating Result</span>
          </div>
        ) : (
          <div className="w-full flex items-center justify-between text-xs text-slate-400 px-3 py-2 bg-slate-950/50 rounded-xl border border-slate-800/60">
            <span className="flex items-center gap-1.5 text-[11px] sm:text-xs">
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
              Closes before 5s
            </span>
            <span className="font-mono text-slate-400 text-[11px] sm:text-xs">
              Cycle: {intervalSeconds}s
            </span>
          </div>
        )}
      </div>
    </div>
  );
};
