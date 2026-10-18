import React from 'react';
import {
  ShieldAlert,
  Sliders,
  DollarSign,
  TrendingUp,
  Users,
  AlertTriangle,
  Play,
  Pause,
  RotateCcw,
  Bot,
  Percent,
  CheckCircle2,
  Zap,
} from 'lucide-react';
import type {
  Choice,
  IntervalSeconds,
  Round,
  GameSettings,
  PlatformStats,
  AdminLiveFeedPayload,
  AdminMode,
} from '../types/game';
import { periodOf } from '../engine/wingo';

interface AdminDashboardProps {
  activeInterval: IntervalSeconds;
  currentRound?: Round;
  settings: GameSettings;
  stats: PlatformStats;
  liveFeed?: AdminLiveFeedPayload;
  roundsAudit: Round[];
  onForceOutcome: (choice: Choice | null) => void;
  onUpdateSettings: (newSettings: Partial<GameSettings>) => void;
  onTogglePause: () => void;
  onForceSettleNow?: () => void;
}

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  activeInterval,
  currentRound,
  settings,
  stats,
  liveFeed,
  roundsAudit,
  onForceOutcome,
  onUpdateSettings,
  onTogglePause,
  onForceSettleNow,
}) => {
  const currentPool = currentRound
    ? currentRound.total_big_pool + currentRound.total_small_pool
    : 0;
  const forcedChoice = settings.manualOverrideChoice[activeInterval];
  const isPaused = settings.isPaused[activeInterval];

  const liabilityBig = liveFeed?.liabilityBig ?? 0;
  const liabilitySmall = liveFeed?.liabilitySmall ?? 0;
  const currentOpenLiability = Math.max(liabilityBig, liabilitySmall);

  const autoWinner = liveFeed?.autoSelectedWinner ?? (liabilityBig <= liabilitySmall ? 'BIG' : 'SMALL');
  const projProfitBig = liveFeed?.projectedAdminProfitIfBig ?? (currentPool - liabilityBig);
  const projProfitSmall = liveFeed?.projectedAdminProfitIfSmall ?? (currentPool - liabilitySmall);

  const handleHouseEdgeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = parseFloat(e.target.value);
    onUpdateSettings({ houseCutPercent: val });
  };

  const handleModeChange = (mode: AdminMode) => {
    onUpdateSettings({ adminMode: mode });
  };

  return (
    <div className="space-y-4 sm:space-y-6 animate-in fade-in duration-300">
      {/* Top Banner / Mode Badge */}
      <div className="p-3.5 sm:p-4 bg-gradient-to-r from-amber-950/40 via-slate-900 to-amber-950/30 border border-amber-500/30 rounded-2xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 sm:gap-4 shadow-lg">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-400 shrink-0">
            <ShieldAlert className="w-4 h-4 sm:w-5 sm:h-5" />
          </div>
          <div>
            <h2 className="text-sm sm:text-base font-bold text-slate-100 flex flex-wrap items-center gap-1.5 sm:gap-2">
              Admin Risk Monitor & Control Center
              <span className="font-mono text-[10px] sm:text-xs px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30 font-bold">
                MODE: {settings.adminMode}
              </span>
            </h2>
            <p className="text-[11px] sm:text-xs text-slate-400">
              Real-time liquidity management, automated max-profit steering & operator overrides.
            </p>
          </div>
        </div>

        {/* Market Bots Toggle */}
        <div className="flex items-center gap-2 self-stretch sm:self-auto justify-between sm:justify-start bg-slate-900 px-3 py-1.5 rounded-xl border border-slate-800">
          <div className="flex items-center gap-1.5">
            <Bot className="w-4 h-4 text-emerald-400" />
            <span className="text-xs font-medium text-slate-300">Market Bots:</span>
          </div>
          <button
            onClick={() => onUpdateSettings({ marketBotsEnabled: !settings.marketBotsEnabled })}
            className={`text-xs font-mono font-bold px-2.5 py-1 rounded transition-colors cursor-pointer min-h-[32px] ${
              settings.marketBotsEnabled
                ? 'bg-emerald-950 text-emerald-400 border border-emerald-800'
                : 'bg-slate-800 text-slate-500'
            }`}
          >
            {settings.marketBotsEnabled ? 'ACTIVE' : 'OFF'}
          </button>
        </div>
      </div>

      {/* RUNNING BOARD SECTION - Current Active Round */}
      <div className="bg-gradient-to-r from-slate-900 via-slate-950 to-slate-900 border-2 border-cyan-500/40 rounded-2xl p-4 sm:p-5 shadow-xl shadow-cyan-950/30">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <span className="w-3 h-3 rounded-full bg-cyan-400 animate-pulse"></span>
            <h2 className="text-base sm:text-lg font-black text-cyan-300 uppercase tracking-wider">🔥 RUNNING BOARD</h2>
          </div>
          <div className="font-mono text-xs text-slate-400 bg-slate-800 px-2 py-1 rounded">
            {activeInterval}s • {currentRound ? periodOf(currentRound) : '---'}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:gap-4">
          <div className="relative p-4 sm:p-6 bg-gradient-to-br from-emerald-500/30 to-emerald-700/10 border-3 border-emerald-400 rounded-2xl overflow-hidden">
            <div className="absolute top-2 right-2 text-emerald-400 text-xs font-black opacity-40">BIG</div>
            <div className="text-emerald-300 text-xs sm:text-sm font-bold uppercase tracking-widest mb-1">5 - 9</div>
            <div className="font-mono text-3xl sm:text-5xl font-black text-white tracking-tight drop-shadow-2xl">
              ${(currentRound?.total_big_pool ?? 0).toLocaleString()}
            </div>
            <div className="text-emerald-200 text-xs mt-2 font-mono">Pool • {currentRound?.multiplier_big.toFixed(2)}x</div>
            <div className="text-rose-400 text-xs mt-1 font-mono">Liability: ${liabilityBig.toFixed(0)}</div>
          </div>
          <div className="relative p-4 sm:p-6 bg-gradient-to-br from-indigo-500/30 to-indigo-700/10 border-3 border-indigo-400 rounded-2xl overflow-hidden">
            <div className="absolute top-2 right-2 text-indigo-400 text-xs font-black opacity-40">SMALL</div>
            <div className="text-indigo-300 text-xs sm:text-sm font-bold uppercase tracking-widest mb-1">0 - 4</div>
            <div className="font-mono text-3xl sm:text-5xl font-black text-white tracking-tight drop-shadow-2xl">
              ${(currentRound?.total_small_pool ?? 0).toLocaleString()}
            </div>
            <div className="text-indigo-200 text-xs mt-2 font-mono">Pool • {currentRound?.multiplier_small.toFixed(2)}x</div>
            <div className="text-rose-400 text-xs mt-1 font-mono">Liability: ${liabilitySmall.toFixed(0)}</div>
          </div>
        </div>
        <div className="mt-3 flex items-center justify-between text-sm font-mono">
          <span className="text-slate-400">Total Pool:</span>
          <span className="text-cyan-300 font-black text-lg">${currentPool.toLocaleString()}</span>
        </div>
      </div>

      {/* Emergency Active Override Banner (High visibility if set) */}
      {forcedChoice && (
        <div className="p-3 bg-rose-950/90 border-2 border-rose-500 rounded-xl flex items-center justify-between text-xs text-rose-200 animate-pulse shadow-xl shadow-rose-950/50">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0" />
            <span className="font-black text-sm">
              🚨 FORCED WIN ACTIVE: RUNNING BOARD WILL WIN AS <span className="text-white text-base">{forcedChoice}</span> (ADMIN OVERRIDE)
            </span>
          </div>
          <button
            onClick={() => onForceOutcome(null)}
            className="text-xs font-mono underline hover:text-white cursor-pointer ml-3 bg-rose-800 px-3 py-1.5 rounded-lg font-bold"
          >
            CANCEL FORCE WIN
          </button>
        </div>
      )}

      {/* Overview Cards (Responsive 2-col on mobile, 4-col on desktop) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
        {/* Total Platform Volume */}
        <div className="bg-slate-900/70 border border-slate-800 rounded-2xl p-3 sm:p-4 flex flex-col justify-between shadow-md">
          <div className="flex items-center justify-between text-slate-400 text-[10px] sm:text-xs">
            <span className="font-medium uppercase tracking-wider truncate">Volume</span>
            <DollarSign className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          </div>
          <div className="my-1.5 sm:my-2">
            <span className="font-mono text-lg sm:text-2xl font-bold text-slate-100">
              ${stats.totalVolume.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 0 })}
            </span>
          </div>
          <div className="text-[10px] sm:text-[11px] text-emerald-400 font-mono truncate">
            Cumulative Wagers
          </div>
        </div>

        {/* Net Admin Profit Retained */}
        <div className="bg-slate-900/70 border border-slate-800 rounded-2xl p-3 sm:p-4 flex flex-col justify-between shadow-md">
          <div className="flex items-center justify-between text-slate-400 text-[10px] sm:text-xs">
            <span className="font-medium uppercase tracking-wider truncate">House Profit</span>
            <TrendingUp className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          </div>
          <div className="my-1.5 sm:my-2">
            <span className="font-mono text-lg sm:text-2xl font-bold text-emerald-400">
              {stats.netAdminProfit < 0 ? '-' : ''}${Math.abs(stats.netAdminProfit).toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 0 })}
            </span>
          </div>
          <div className="text-[10px] sm:text-[11px] text-slate-400 font-mono truncate">
            House Edge: {settings.houseCutPercent.toFixed(1)}%
          </div>
        </div>

        {/* Active Concurrent Players */}
        <div className="bg-slate-900/70 border border-slate-800 rounded-2xl p-3 sm:p-4 flex flex-col justify-between shadow-md">
          <div className="flex items-center justify-between text-slate-400 text-[10px] sm:text-xs">
            <span className="font-medium uppercase tracking-wider truncate">Players</span>
            <Users className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
          </div>
          <div className="my-1.5 sm:my-2">
            <span className="font-mono text-lg sm:text-2xl font-bold text-indigo-300">
              {stats.activePlayers}
            </span>
          </div>
          <div className="text-[10px] sm:text-[11px] text-slate-400 font-mono truncate">
            Online now
          </div>
        </div>

        {/* Current Round Open Liability */}
        <div className="bg-slate-900/70 border border-slate-800 rounded-2xl p-3 sm:p-4 flex flex-col justify-between shadow-md">
          <div className="flex items-center justify-between text-slate-400 text-[10px] sm:text-xs">
            <span className="font-medium uppercase tracking-wider truncate">Liability</span>
            <AlertTriangle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
          </div>
          <div className="my-1.5 sm:my-2">
            <span className="font-mono text-lg sm:text-2xl font-bold text-rose-400">
              ${currentOpenLiability.toFixed(0)}
            </span>
          </div>
          <div className="text-[10px] sm:text-[11px] text-slate-400 font-mono truncate">
            Max round risk
          </div>
        </div>
      </div>

      {/* Live Risk Monitor & Intervention Controls Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6">
        {/* Live Risk Monitor (7 Cols) */}
        <div className="lg:col-span-7 bg-slate-900/60 border border-slate-800 rounded-2xl p-4 sm:p-5 flex flex-col gap-4 sm:gap-5 shadow-lg">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-ping" />
              <h3 className="text-xs sm:text-sm font-bold uppercase tracking-wider text-slate-200">
                Live Risk Monitor ({activeInterval}s)
              </h3>
            </div>
            <span className="font-mono text-xs text-slate-400">
              Pool: <strong className="text-white">${currentPool.toFixed(0)}</strong>
            </span>
          </div>

          {/* Running Board - Current Round Pools */}
          <div className="grid grid-cols-2 gap-2.5 sm:gap-4">
            {/* BIG Pool - Running Board */}
            <div className="p-3 sm:p-5 bg-gradient-to-br from-emerald-950/40 to-emerald-900/20 border-2 border-emerald-500/40 rounded-2xl space-y-1.5 sm:space-y-3 shadow-lg shadow-emerald-950/30">
              <div className="flex items-center justify-between text-[11px] sm:text-sm text-emerald-400 font-bold uppercase tracking-wider">
                <span className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
                  BIG (5-9)
                </span>
                <span className="font-mono text-slate-300">{currentRound?.multiplier_big.toFixed(2)}x</span>
              </div>
              <div className="font-mono text-2xl sm:text-4xl font-black text-white tracking-tight">
                ${(currentRound?.total_big_pool ?? 0).toLocaleString()}
              </div>
              <div className="text-[10px] sm:text-xs font-mono text-emerald-200/80 flex items-center justify-between">
                <span>Pool Amount</span>
                <span className="text-rose-400">Liab: ${liabilityBig.toFixed(0)}</span>
              </div>
            </div>

            {/* SMALL Pool - Running Board */}
            <div className="p-3 sm:p-5 bg-gradient-to-br from-indigo-950/40 to-indigo-900/20 border-2 border-indigo-500/40 rounded-2xl space-y-1.5 sm:space-y-3 shadow-lg shadow-indigo-950/30">
              <div className="flex items-center justify-between text-[11px] sm:text-sm text-indigo-400 font-bold uppercase tracking-wider">
                <span className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-indigo-400 animate-pulse"></span>
                  SMALL (0-4)
                </span>
                <span className="font-mono text-slate-300">{currentRound?.multiplier_small.toFixed(2)}x</span>
              </div>
              <div className="font-mono text-2xl sm:text-4xl font-black text-white tracking-tight">
                ${(currentRound?.total_small_pool ?? 0).toLocaleString()}
              </div>
              <div className="text-[10px] sm:text-xs font-mono text-indigo-200/80 flex items-center justify-between">
                <span>Pool Amount</span>
                <span className="text-rose-400">Liab: ${liabilitySmall.toFixed(0)}</span>
              </div>
            </div>
          </div>

          {/* auto_selected_winner indicator */}
          <div className="p-3 sm:p-4 bg-slate-950/70 border border-slate-800 rounded-xl space-y-2.5 sm:space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-[11px] sm:text-xs font-semibold text-slate-400 uppercase tracking-wider">
                Max-Profit Target Outcome
              </span>
              <span
                className={`font-mono text-xs font-extrabold px-2.5 py-1 rounded-md ${
                  autoWinner === 'BIG'
                    ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/40'
                    : 'bg-indigo-500/20 text-indigo-400 border border-indigo-500/40'
                }`}
              >
                TARGET: {autoWinner}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 sm:gap-3 text-[11px] sm:text-xs font-mono">
              <div className="p-2 sm:p-2.5 bg-slate-900 rounded-lg border border-slate-800">
                <span className="text-slate-500 block text-[9px] sm:text-[10px] uppercase">If BIG Wins</span>
                <span className={`font-bold ${projProfitBig >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                  ${projProfitBig.toFixed(0)}
                </span>
              </div>
              <div className="p-2 sm:p-2.5 bg-slate-900 rounded-lg border border-slate-800">
                <span className="text-slate-500 block text-[9px] sm:text-[10px] uppercase">If SMALL Wins</span>
                <span className={`font-bold ${projProfitSmall >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                  ${projProfitSmall.toFixed(0)}
                </span>
              </div>
            </div>

            <div className="text-[10px] sm:text-[11px] text-slate-500 flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0" />
              Under MAX_PROFIT, system forces outcome that leaves lowest total payout liability to players.
            </div>
          </div>

          {/* Force Win on Running Round */}
          <div className="p-3 sm:p-4 bg-gradient-to-r from-rose-950/40 to-slate-950/60 border-2 border-rose-500/40 rounded-xl space-y-2.5 shadow-lg">
            <div className="flex items-center justify-between">
              <span className="text-[11px] sm:text-xs font-bold text-rose-300 uppercase tracking-wider flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-rose-400 animate-pulse"></span>
                FORCE WIN ON RUNNING BOARD
              </span>
              {currentRound && (
                <span className="font-mono text-[10px] text-slate-400">
                  Period: {periodOf(currentRound)}
                </span>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2 sm:gap-3">
              <button
                onClick={() => onForceOutcome(forcedChoice === 'BIG' ? null : 'BIG')}
                className={`flex flex-col items-center justify-center gap-0.5 py-3 px-3 rounded-xl font-bold text-xs border-2 transition-all cursor-pointer min-h-[52px] ${
                  forcedChoice === 'BIG'
                    ? 'bg-emerald-600 text-white border-emerald-400 shadow-lg shadow-emerald-950 ring-2 ring-emerald-400/50'
                    : 'bg-emerald-950/60 text-emerald-400 border-emerald-500/60 hover:bg-emerald-900/60 hover:scale-[1.02]'
                }`}
              >
                <span className="text-sm font-black uppercase tracking-wider">Force BIG Win</span>
                <span className="text-[10px] opacity-90 font-mono">(5-9) NOW</span>
              </button>
              <button
                onClick={() => onForceOutcome(forcedChoice === 'SMALL' ? null : 'SMALL')}
                className={`flex flex-col items-center justify-center gap-0.5 py-3 px-3 rounded-xl font-bold text-xs border-2 transition-all cursor-pointer min-h-[52px] ${
                  forcedChoice === 'SMALL'
                    ? 'bg-indigo-600 text-white border-indigo-400 shadow-lg shadow-indigo-950 ring-2 ring-indigo-400/50'
                    : 'bg-indigo-950/60 text-indigo-400 border-indigo-500/60 hover:bg-indigo-900/60 hover:scale-[1.02]'
                }`}
              >
                <span className="text-sm font-black uppercase tracking-wider">Force SMALL Win</span>
                <span className="text-[10px] opacity-90 font-mono">(0-4) NOW</span>
              </button>
            </div>
            {forcedChoice && (
              <div className="text-[10px] sm:text-xs text-rose-200 text-center font-mono bg-rose-950/60 p-1.5 rounded-lg border border-rose-500/40">
                ⚠️ {forcedChoice} win will be enforced on the running round
              </div>
            )}
          </div>
        </div>

        {/* Intervention Controls (5 Cols) */}
        <div className="lg:col-span-5 bg-slate-900/60 border border-slate-800 rounded-2xl p-4 sm:p-5 flex flex-col gap-4 sm:gap-5 shadow-lg">
          <div className="border-b border-slate-800 pb-3 flex items-center justify-between">
            <h3 className="text-xs sm:text-sm font-bold uppercase tracking-wider text-slate-200 flex items-center gap-2">
              <Sliders className="w-4 h-4 text-amber-400" />
              Intervention Controls
            </h3>
            {forcedChoice && (
              <span className="text-[10px] font-mono bg-rose-950 text-rose-300 border border-rose-800 px-2 py-0.5 rounded font-bold animate-pulse">
                OVERRIDE: {forcedChoice}
              </span>
            )}
          </div>

          {/* Mode Selector */}
          <div>
            <label className="text-[11px] sm:text-xs font-semibold text-slate-400 uppercase tracking-wider block mb-2">
              Settlement Mode
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(['MAX_PROFIT', 'MANUAL_OVERRIDE', 'PARI_MUTUEL_PURE'] as AdminMode[]).map((mode) => (
                <button
                  key={mode}
                  onClick={() => handleModeChange(mode)}
                  className={`p-2 rounded-xl text-[10px] sm:text-[11px] font-mono font-bold border transition-all text-center cursor-pointer min-h-[44px] flex items-center justify-center ${
                    settings.adminMode === mode
                      ? 'bg-amber-500/20 text-amber-300 border-amber-500/60 shadow-md ring-1 ring-amber-500/30'
                      : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700'
                  }`}
                >
                  {mode === 'MAX_PROFIT'
                    ? 'Max Profit'
                    : mode === 'MANUAL_OVERRIDE'
                    ? 'Manual'
                    : 'Pari-Mutuel'}
                </button>
              ))}
            </div>
          </div>

          {/* Emergency Force Buttons */}
          <div>
            <label className="text-[11px] sm:text-xs font-semibold text-slate-400 uppercase tracking-wider block mb-2">
              Emergency Force Outcome (Bypasses rules)
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => onForceOutcome(forcedChoice === 'BIG' ? null : 'BIG')}
                className={`flex items-center justify-center gap-1.5 py-3 px-3 rounded-xl font-bold text-xs border transition-all cursor-pointer min-h-[44px] ${
                  forcedChoice === 'BIG'
                    ? 'bg-emerald-600 text-white border-emerald-400 shadow-lg shadow-emerald-950 ring-2 ring-emerald-400/50'
                    : 'bg-emerald-950/40 text-emerald-400 border-emerald-800/80 hover:bg-emerald-900/50'
                }`}
              >
                {forcedChoice === 'BIG' ? <CheckCircle2 className="w-3.5 h-3.5" /> : null}
                Force BIG (5-9)
              </button>

              <button
                onClick={() => onForceOutcome(forcedChoice === 'SMALL' ? null : 'SMALL')}
                className={`flex items-center justify-center gap-1.5 py-3 px-3 rounded-xl font-bold text-xs border transition-all cursor-pointer min-h-[44px] ${
                  forcedChoice === 'SMALL'
                    ? 'bg-indigo-600 text-white border-indigo-400 shadow-lg shadow-indigo-950 ring-2 ring-indigo-400/50'
                    : 'bg-indigo-950/40 text-indigo-400 border-indigo-800/80 hover:bg-indigo-900/50'
                }`}
              >
                {forcedChoice === 'SMALL' ? <CheckCircle2 className="w-3.5 h-3.5" /> : null}
                Force SMALL (0-4)
              </button>
            </div>
            {forcedChoice && (
              <button
                onClick={() => onForceOutcome(null)}
                className="mt-2 w-full text-xs font-mono text-slate-400 hover:text-slate-200 flex items-center justify-center gap-1 py-1.5 cursor-pointer min-h-[36px]"
              >
                <RotateCcw className="w-3 h-3" />
                Clear Override (Return to Algorithm)
              </button>
            )}
          </div>

          {/* Instant Force Settle Testing Button */}
          {onForceSettleNow && (
            <div className="pt-1">
              <button
                onClick={onForceSettleNow}
                title="Immediately concludes and settles the current round"
                className="w-full flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl text-xs font-mono font-bold bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/40 transition-colors cursor-pointer min-h-[40px]"
              >
                <Zap className="w-3.5 h-3.5 fill-current" />
                Trigger Instant Settlement Now ({activeInterval}s)
              </button>
            </div>
          )}

          {/* House Edge Slider (1.0% to 20.0%) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-400 uppercase tracking-wider flex items-center gap-1">
                <Percent className="w-3.5 h-3.5 text-amber-400" />
                House Edge Cut
              </span>
              <span className="font-mono font-bold text-amber-400 text-sm">
                {settings.houseCutPercent.toFixed(1)}%
              </span>
            </div>
            <input
              type="range"
              min="1.0"
              max="20.0"
              step="0.5"
              value={settings.houseCutPercent}
              onChange={handleHouseEdgeChange}
              className="w-full h-2 bg-slate-950 rounded-lg appearance-none cursor-pointer accent-amber-500"
            />
            <div className="flex justify-between text-[10px] font-mono text-slate-500">
              <span>1.0% (Tight)</span>
              <span>5.0% (Default)</span>
              <span>20.0% (Max)</span>
            </div>
          </div>

          {/* Pause Game & Refund Switch */}
          <div className="pt-2 border-t border-slate-800">
            <button
              onClick={onTogglePause}
              className={`w-full flex items-center justify-center gap-2 py-3 px-4 rounded-xl text-xs font-bold border transition-all cursor-pointer min-h-[44px] ${
                isPaused
                  ? 'bg-emerald-600 hover:bg-emerald-500 text-white border-emerald-400 shadow-lg shadow-emerald-950'
                  : 'bg-rose-950/40 hover:bg-rose-900/50 text-rose-300 border-rose-800/80'
              }`}
            >
              {isPaused ? (
                <>
                  <Play className="w-4 h-4 fill-current" />
                  Resume Countdown Engine ({activeInterval}s)
                </>
              ) : (
                <>
                  <Pause className="w-4 h-4 fill-current" />
                  Emergency Pause & Refund Active Bets
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Rounds Audit Ledger Table */}
      <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-4 sm:p-5 space-y-3 sm:space-y-4 shadow-lg">
        <div className="flex items-center justify-between">
          <h3 className="text-xs sm:text-sm font-bold uppercase tracking-wider text-slate-200">
            Settlement Audit Ledger
          </h3>
          <span className="text-[11px] sm:text-xs font-mono text-slate-500">
            {roundsAudit.length} Historical Records
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs font-mono">
            <thead>
              <tr className="border-b border-slate-800 text-slate-500 text-[10px] sm:text-[11px] uppercase tracking-wider">
                <th className="pb-2.5">Period</th>
                <th className="pb-2.5">Interval</th>
                <th className="pb-2.5">Total Pool</th>
                <th className="pb-2.5">Outcome</th>
                <th className="pb-2.5">Digit</th>
                <th className="pb-2.5">Multiplier</th>
                <th className="pb-2.5">House Profit</th>
                <th className="pb-2.5 text-right">Settled By</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/50">
              {roundsAudit.slice(0, 15).map((r) => {
                const total = r.total_big_pool + r.total_small_pool;
                const isBig = r.winning_choice === 'BIG';
                const isAdmin = r.settled_by === 'admin_override';

                return (
                  <tr key={r.id} className="hover:bg-slate-800/30 transition-colors">
                    <td className="py-2.5 text-slate-300 font-semibold">
                      {periodOf(r)}
                    </td>
                    <td className="py-2.5 text-slate-400">{r.interval_seconds}s</td>
                    <td className="py-2.5 text-slate-300">${total.toLocaleString()}</td>
                    <td className="py-2.5">
                      <span
                        className={`px-2 py-0.5 rounded font-bold text-[10px] ${
                          isBig
                            ? 'bg-emerald-950/80 text-emerald-300 border border-emerald-800'
                            : 'bg-indigo-950/80 text-indigo-300 border border-indigo-800'
                        }`}
                      >
                        {r.winning_choice ?? '-'}
                      </span>
                    </td>
                    <td className="py-2.5 text-slate-400">{r.winning_digit ?? '-'}</td>
                    <td className="py-2.5 text-slate-300">{r.winning_multiplier.toFixed(2)}x</td>
                    <td className={`py-2.5 font-bold ${r.house_profit < 0 ? 'text-red-400' : 'text-emerald-400'}`}>
                      {r.house_profit < 0 ? '-' : '+'}${Math.abs(r.house_profit).toFixed(2)}
                    </td>
                    <td className="py-2.5 text-right">
                      <span
                        className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold ${
                          isAdmin
                            ? 'bg-amber-950/80 text-amber-300 border border-amber-800'
                            : 'bg-slate-800 text-slate-400 border border-slate-700'
                        }`}
                      >
                        {isAdmin ? 'ADMIN_OVERRIDE' : 'ALGORITHM'}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
