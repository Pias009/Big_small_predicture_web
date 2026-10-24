import React, { useMemo } from 'react';
import {
  ShieldAlert,
  Sliders,
  DollarSign,
  TrendingUp,
  Users,
  AlertTriangle,
  Play,
  Pause,
  Bot,
  Zap,
  Sparkles,
  RotateCcw,
  CheckCircle2,
} from 'lucide-react';
import type {
  IntervalSeconds,
  Round,
  GameSettings,
  PlatformStats,
  AdminLiveFeedPayload,
  Choice,
} from '../types/game';
import type { LiveBoard } from '../live/board';
import { periodOf } from '../engine/wingo';
import { SharedTableControls, type SharedTableProps } from './SharedTableControls';
import { HouseRiskControlCard } from './HouseRiskControlCard';

interface AdminDashboardProps {
  activeInterval: IntervalSeconds;
  currentRound?: Round;
  settings: GameSettings;
  stats: PlatformStats;
  liveFeed?: AdminLiveFeedPayload;
  liveBoard?: LiveBoard | null;
  roundsAudit: Round[];
  activeOverride?: { choice: Choice | null; digit: number | null } | null;
  onUpdateSettings: (newSettings: Partial<GameSettings>) => void;
  onTogglePause: () => void;
  onForceOutcome?: (payload: {
    intervalSeconds: IntervalSeconds;
    choice?: Choice | null;
    digit?: number | null;
    clear?: boolean;
  }) => void;
  /** Clock mode (Vercel): table limits on the shared live table, in place of the game server's pause. */
  sharedTable?: SharedTableProps;
}

const WaveSvg: React.FC<{ color: string; opacity?: number; duration?: string; reverse?: boolean }> = ({
  color,
  opacity = 0.5,
  duration = '5s',
  reverse = false,
}) => (
  <div
    className="absolute -top-3.5 left-0 w-[200%] h-4 pointer-events-none overflow-hidden"
    style={{
      animation: `${reverse ? 'liquidWaveReverse' : 'liquidWave'} ${duration} linear infinite`,
    }}
  >
    <svg viewBox="0 0 1200 120" preserveAspectRatio="none" className="w-full h-full" style={{ fill: color, opacity }}>
      <path d="M0,0 C150,90 350,-40 500,40 C650,110 900,10 1200,40 L1200,120 L0,120 Z" />
    </svg>
  </div>
);

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  activeInterval,
  currentRound,
  settings,
  stats,
  liveFeed,
  liveBoard,
  roundsAudit,
  activeOverride,
  onUpdateSettings,
  onTogglePause,
  onForceOutcome,
  sharedTable,
}) => {
  const isPaused = settings.isPaused[activeInterval];

  // Pools & breakdown
  const totalBig = liveBoard?.totals?.big ?? currentRound?.total_big_pool ?? 0;
  const totalSmall = liveBoard?.totals?.small ?? currentRound?.total_small_pool ?? 0;
  const currentPool = (liveBoard?.totals?.amount && liveBoard.totals.amount > 0)
    ? liveBoard.totals.amount
    : ((currentRound ? currentRound.total_big_pool + currentRound.total_small_pool : 0) || (totalBig + totalSmall));

  const liabilityBig = liveFeed?.liabilityBig ?? (totalBig * (currentRound?.multiplier_big ?? 1.94));
  const liabilitySmall = liveFeed?.liabilitySmall ?? (totalSmall * (currentRound?.multiplier_small ?? 1.94));
  const currentOpenLiability = Math.max(liabilityBig, liabilitySmall);

  const projProfitBig = liveFeed?.projectedAdminProfitIfBig ?? (currentPool - liabilityBig);
  const projProfitSmall = liveFeed?.projectedAdminProfitIfSmall ?? (currentPool - liabilitySmall);

  // Exact liquid share percentage based on user betting
  const bigPct = currentPool > 0 ? Math.min(100, Math.max(0, Math.round((totalBig / currentPool) * 100))) : 0;
  const smallPct = currentPool > 0 ? Math.min(100, Math.max(0, Math.round((totalSmall / currentPool) * 100))) : 0;

  // Active armed override state
  const currentArmedOverride = activeOverride ?? liveFeed?.override ?? (
    settings.manualOverrideDigit?.[activeInterval] !== null && settings.manualOverrideDigit?.[activeInterval] !== undefined
      ? { choice: null, digit: settings.manualOverrideDigit[activeInterval] }
      : settings.manualOverrideChoice?.[activeInterval]
      ? { choice: settings.manualOverrideChoice[activeInterval], digit: null }
      : null
  );

  // Algorithmic Suggestion Calculation
  const algo = useMemo(() => {
    if (liveFeed?.algoSuggestion) {
      return {
        choice: liveFeed.algoSuggestion.choice,
        digit: liveFeed.algoSuggestion.digit,
        maxProfit: liveFeed.algoSuggestion.maxProfit,
        minLiability: liveFeed.algoSuggestion.minLiability,
        rationale: `Minimizes house payout liability to ৳${liveFeed.algoSuggestion.minLiability.toFixed(0)} while capturing opposite pool.`,
      };
    }
    // Calculate based on liability comparison
    const chooseBig = liabilityBig <= liabilitySmall;
    const choice: Choice = chooseBig ? 'BIG' : 'SMALL';
    const suggestedDigit = chooseBig ? 7 : 2;
    const maxProfit = chooseBig ? projProfitBig : projProfitSmall;
    const minLiability = chooseBig ? liabilityBig : liabilitySmall;
    return {
      choice,
      digit: suggestedDigit,
      maxProfit,
      minLiability,
      rationale: chooseBig
        ? `SMALL pool liability (৳${liabilitySmall.toFixed(0)}) exceeds BIG (৳${liabilityBig.toFixed(0)}). Drawing BIG maximizes house retention.`
        : `BIG pool liability (৳${liabilityBig.toFixed(0)}) exceeds SMALL (৳${liabilitySmall.toFixed(0)}). Drawing SMALL maximizes house retention.`,
    };
  }, [liveFeed, liabilityBig, liabilitySmall, projProfitBig, projProfitSmall]);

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
              Admin Risk & Live Betting Command Center
              <span className="font-mono text-[10px] sm:text-xs px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30 font-bold">
                {currentArmedOverride ? 'STATUS: OVERRIDE ARMED' : 'STATUS: LIVE ALGO MONITOR'}
              </span>
            </h2>
            <p className="text-[11px] sm:text-xs text-slate-400">
              Real-time liquid betting reservoir, automated quant house suggestions, and precision force-win intervention.
            </p>
          </div>
        </div>

        {/* Market Bots Toggle (only the Node game server has bots) */}
        {!sharedTable && (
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
        )}
      </div>

      {/* ACTIVE ARMED OVERRIDE BANNER */}
      {currentArmedOverride && (
        <div className="p-3.5 bg-gradient-to-r from-amber-950/70 via-amber-900/40 to-slate-900 border-2 border-amber-500/80 rounded-2xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-lg shadow-amber-950/50">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-amber-500/30 border border-amber-400 flex items-center justify-center text-amber-300 shrink-0 animate-pulse">
              <AlertTriangle className="w-4 h-4" />
            </div>
            <div>
              <div className="text-xs sm:text-sm font-black text-amber-200 uppercase tracking-wider flex items-center gap-2">
                ⚡ FORCE WIN ARMED FOR ROUND
                <span className="bg-amber-400 text-slate-950 font-mono text-[11px] px-2.5 py-0.5 rounded font-black tracking-normal shadow">
                  {currentArmedOverride.digit !== null && currentArmedOverride.digit !== undefined
                    ? `DIGIT ${currentArmedOverride.digit} (${currentArmedOverride.digit >= 5 ? 'BIG' : 'SMALL'})`
                    : currentArmedOverride.choice}
                </span>
              </div>
              <p className="text-[11px] text-amber-200/80">
                This outcome is locked for {activeInterval}s. When round countdown reaches 0s, the server will settle with this winner.
              </p>
            </div>
          </div>
          <button
            onClick={() => onForceOutcome?.({ intervalSeconds: activeInterval, clear: true })}
            className="w-full sm:w-auto px-3.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-amber-300 border border-amber-500/50 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap"
          >
            Cancel / Clear Override
          </button>
        </div>
      )}

      {/* RUNNING BOARD SECTION - LIVE LIQUID FILL BOXES */}
      <div className="bg-gradient-to-r from-slate-900 via-slate-950 to-slate-900 border-2 border-cyan-500/40 rounded-2xl p-4 sm:p-5 shadow-xl shadow-cyan-950/30">
        <div className="flex items-center justify-between mb-3.5">
          <div className="flex items-center gap-2">
            <span className="w-3 h-3 rounded-full bg-cyan-400 animate-pulse"></span>
            <h2 className="text-base sm:text-lg font-black text-cyan-300 uppercase tracking-wider flex items-center gap-2">
              🔥 RUNNING BOARD
              <span className="text-[10px] font-mono font-normal text-cyan-400/80 border border-cyan-500/30 px-2 py-0.5 rounded">
                LIVE LIQUID RESERVOIR
              </span>
            </h2>
          </div>
          <div className="font-mono text-xs text-slate-300 bg-slate-800 px-3 py-1 rounded-lg border border-slate-700">
            {activeInterval}s Table • {currentRound ? periodOf(currentRound) : 'Active'}
          </div>
        </div>

        {/* Dual Liquid Tanks */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 sm:gap-4">
          {/* BIG LIQUID TANK */}
          <div className="relative min-h-[220px] sm:min-h-[240px] bg-slate-950/90 border-3 border-emerald-400/80 rounded-2xl overflow-hidden shadow-lg shadow-emerald-950/40 flex flex-col justify-between p-4 sm:p-5">
            {/* Graduated Measure Ticks on the Right */}
            <div className="absolute right-2 top-0 bottom-0 flex flex-col justify-between py-3 text-[9px] font-mono text-slate-600 pointer-events-none select-none z-20">
              <span>100%</span>
              <span>75%</span>
              <span>50%</span>
              <span>25%</span>
              <span>0%</span>
            </div>

            {/* Liquid Fill Layer */}
            <div
              className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-emerald-950 via-emerald-700/80 to-teal-500/70 border-t-2 border-emerald-300 shadow-[0_0_20px_rgba(16,185,129,0.5)] transition-all duration-700 ease-out z-0"
              style={{ height: `${Math.max(bigPct > 0 ? bigPct : 3, 0)}%` }}
            >
              {/* Undulating Animated Wave Crest */}
              <WaveSvg color="#34d399" opacity={0.65} duration="4s" />
              <WaveSvg color="#10b981" opacity={0.4} duration="6.5s" reverse />

              {/* Rising bubbles */}
              <div className="absolute inset-0 overflow-hidden pointer-events-none">
                {[15, 38, 62, 85].map((left, idx) => (
                  <span
                    key={idx}
                    className="absolute bottom-1 w-1.5 h-1.5 rounded-full bg-white/50"
                    style={{
                      left: `${left}%`,
                      animation: `bubbleRise ${2 + idx * 0.7}s ease-in-out infinite`,
                      animationDelay: `${idx * 0.4}s`,
                    }}
                  />
                ))}
              </div>
            </div>

            {/* Glass Face Light Reflection */}
            <div className="absolute inset-0 bg-gradient-to-tr from-white/[0.03] via-transparent to-transparent pointer-events-none z-10" />

            {/* Foreground Content */}
            <div className="relative z-20 flex items-start justify-between">
              <div>
                <div className="text-emerald-300 text-xs sm:text-sm font-black uppercase tracking-widest flex items-center gap-1.5 drop-shadow-md">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse" />
                  BIG (5 - 9)
                </div>
                <div className="text-[11px] text-emerald-200/80 font-mono mt-0.5">
                  Pool • {currentRound?.multiplier_big.toFixed(2) ?? '1.94'}x Fixed Odds
                </div>
              </div>
              <div className="px-2.5 py-1 rounded-lg bg-emerald-950/80 border border-emerald-500/40 text-emerald-300 font-mono text-xs font-black shadow-md">
                {bigPct}% LIQUID
              </div>
            </div>

            {/* Big Amount Figure */}
            <div className="relative z-20 my-auto py-2">
              <div className="font-mono text-3xl sm:text-5xl font-black text-white tracking-tight drop-shadow-[0_2px_10px_rgba(0,0,0,0.8)]">
                ৳{totalBig.toLocaleString()}
              </div>
              <div className="flex items-center justify-between text-xs font-mono mt-1 text-slate-300 drop-shadow">
                <span>Liability: <strong className="text-rose-400">৳{liabilityBig.toFixed(0)}</strong></span>
                <span>House if win: <strong className={projProfitBig >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                  {projProfitBig < 0 ? '-' : '+'}৳{Math.abs(projProfitBig).toFixed(0)}
                </strong></span>
              </div>
            </div>

            {/* Force Button Inside Tank */}
            <div className="relative z-20 pt-2">
              <button
                onClick={() => onForceOutcome?.({ intervalSeconds: activeInterval, choice: 'BIG' })}
                className={`w-full py-2.5 px-3 rounded-xl font-bold text-xs flex items-center justify-center gap-2 transition-all shadow-md cursor-pointer ${
                  currentArmedOverride?.choice === 'BIG' && currentArmedOverride?.digit === null
                    ? 'bg-amber-400 text-slate-950 font-black shadow-amber-400/40 animate-pulse border-2 border-amber-300'
                    : 'bg-emerald-600/40 hover:bg-emerald-500 text-emerald-200 hover:text-white border border-emerald-400/50 hover:shadow-emerald-500/30'
                }`}
              >
                <Zap className="w-3.5 h-3.5 fill-current" />
                {currentArmedOverride?.choice === 'BIG' && currentArmedOverride?.digit === null
                  ? 'ARMED TO WIN 🎯 (Click to cancel)'
                  : '⚡ FORCE BIG TO WIN'}
              </button>
            </div>
          </div>

          {/* SMALL LIQUID TANK */}
          <div className="relative min-h-[220px] sm:min-h-[240px] bg-slate-950/90 border-3 border-indigo-400/80 rounded-2xl overflow-hidden shadow-lg shadow-indigo-950/40 flex flex-col justify-between p-4 sm:p-5">
            {/* Graduated Measure Ticks on the Right */}
            <div className="absolute right-2 top-0 bottom-0 flex flex-col justify-between py-3 text-[9px] font-mono text-slate-600 pointer-events-none select-none z-20">
              <span>100%</span>
              <span>75%</span>
              <span>50%</span>
              <span>25%</span>
              <span>0%</span>
            </div>

            {/* Liquid Fill Layer */}
            <div
              className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-indigo-950 via-purple-700/80 to-indigo-500/70 border-t-2 border-indigo-300 shadow-[0_0_20px_rgba(99,102,241,0.5)] transition-all duration-700 ease-out z-0"
              style={{ height: `${Math.max(smallPct > 0 ? smallPct : 3, 0)}%` }}
            >
              {/* Undulating Animated Wave Crest */}
              <WaveSvg color="#818cf8" opacity={0.65} duration="4.2s" />
              <WaveSvg color="#6366f1" opacity={0.4} duration="6.8s" reverse />

              {/* Rising bubbles */}
              <div className="absolute inset-0 overflow-hidden pointer-events-none">
                {[12, 35, 60, 82].map((left, idx) => (
                  <span
                    key={idx}
                    className="absolute bottom-1 w-1.5 h-1.5 rounded-full bg-white/50"
                    style={{
                      left: `${left}%`,
                      animation: `bubbleRise ${2 + idx * 0.7}s ease-in-out infinite`,
                      animationDelay: `${idx * 0.4}s`,
                    }}
                  />
                ))}
              </div>
            </div>

            {/* Glass Face Light Reflection */}
            <div className="absolute inset-0 bg-gradient-to-tr from-white/[0.03] via-transparent to-transparent pointer-events-none z-10" />

            {/* Foreground Content */}
            <div className="relative z-20 flex items-start justify-between">
              <div>
                <div className="text-indigo-300 text-xs sm:text-sm font-black uppercase tracking-widest flex items-center gap-1.5 drop-shadow-md">
                  <span className="w-2.5 h-2.5 rounded-full bg-indigo-400 animate-pulse" />
                  SMALL (0 - 4)
                </div>
                <div className="text-[11px] text-indigo-200/80 font-mono mt-0.5">
                  Pool • {currentRound?.multiplier_small.toFixed(2) ?? '1.94'}x Fixed Odds
                </div>
              </div>
              <div className="px-2.5 py-1 rounded-lg bg-indigo-950/80 border border-indigo-500/40 text-indigo-300 font-mono text-xs font-black shadow-md">
                {smallPct}% LIQUID
              </div>
            </div>

            {/* Small Amount Figure */}
            <div className="relative z-20 my-auto py-2">
              <div className="font-mono text-3xl sm:text-5xl font-black text-white tracking-tight drop-shadow-[0_2px_10px_rgba(0,0,0,0.8)]">
                ৳{totalSmall.toLocaleString()}
              </div>
              <div className="flex items-center justify-between text-xs font-mono mt-1 text-slate-300 drop-shadow">
                <span>Liability: <strong className="text-rose-400">৳{liabilitySmall.toFixed(0)}</strong></span>
                <span>House if win: <strong className={projProfitSmall >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                  {projProfitSmall < 0 ? '-' : '+'}৳{Math.abs(projProfitSmall).toFixed(0)}
                </strong></span>
              </div>
            </div>

            {/* Force Button Inside Tank */}
            <div className="relative z-20 pt-2">
              <button
                onClick={() => onForceOutcome?.({ intervalSeconds: activeInterval, choice: 'SMALL' })}
                className={`w-full py-2.5 px-3 rounded-xl font-bold text-xs flex items-center justify-center gap-2 transition-all shadow-md cursor-pointer ${
                  currentArmedOverride?.choice === 'SMALL' && currentArmedOverride?.digit === null
                    ? 'bg-amber-400 text-slate-950 font-black shadow-amber-400/40 animate-pulse border-2 border-amber-300'
                    : 'bg-indigo-600/40 hover:bg-indigo-500 text-indigo-200 hover:text-white border border-indigo-400/50 hover:shadow-indigo-500/30'
                }`}
              >
                <Zap className="w-3.5 h-3.5 fill-current" />
                {currentArmedOverride?.choice === 'SMALL' && currentArmedOverride?.digit === null
                  ? 'ARMED TO WIN 🎯 (Click to cancel)'
                  : '⚡ FORCE SMALL TO WIN'}
              </button>
            </div>
          </div>
        </div>

        {/* Bottom Pool Summary Bar */}
        <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 p-3 bg-slate-950/70 border border-slate-800 rounded-xl font-mono text-xs">
          <div className="flex items-center gap-2 text-slate-400">
            <span>Total Live Pool:</span>
            <span className="text-cyan-300 font-black text-base">৳{currentPool.toLocaleString()}</span>
          </div>
          <div className="flex items-center gap-4 text-slate-400">
            <span>BIG Share: <strong className="text-emerald-400">{bigPct}%</strong></span>
            <span>SMALL Share: <strong className="text-indigo-400">{smallPct}%</strong></span>
          </div>
        </div>

        {/* Color Pools Horizontal Mini-Liquid Breakdown */}
        <div className="mt-4 pt-3.5 border-t border-slate-800/80">
          <div className="text-[11px] uppercase tracking-wider text-slate-400 font-bold mb-2 flex items-center gap-2">
            <span>🎨 Color Pools Live Fill</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {[
              {
                name: 'GREEN (1,3,7,9 + 5)',
                color: '#1fd67c',
                bg: 'from-emerald-950 to-emerald-600',
                amount: liveBoard?.totals?.green ?? 0,
              },
              {
                name: 'VIOLET (0, 5)',
                color: '#a35cff',
                bg: 'from-purple-950 to-purple-600',
                amount: liveBoard?.totals?.violet ?? 0,
              },
              {
                name: 'RED (2,4,6,8 + 0)',
                color: '#ff3d63',
                bg: 'from-rose-950 to-rose-600',
                amount: liveBoard?.totals?.red ?? 0,
              },
            ].map((c) => {
              const colorPct = currentPool > 0 ? Math.min(100, Math.round((c.amount / currentPool) * 100)) : 0;
              return (
                <div key={c.name} className="relative bg-slate-950/80 border border-slate-800 rounded-xl p-2.5 overflow-hidden shadow">
                  <div
                    className={`absolute inset-y-0 left-0 bg-gradient-to-r ${c.bg} opacity-30 transition-all duration-700`}
                    style={{ width: `${Math.max(colorPct, 2)}%` }}
                  />
                  <div className="relative z-10 flex items-center justify-between text-[11px] font-mono">
                    <span style={{ color: c.color }} className="font-bold">{c.name.split(' ')[0]}</span>
                    <span className="text-white font-black">৳{c.amount.toLocaleString()}</span>
                  </div>
                  <div className="relative z-10 text-[10px] text-slate-400 font-mono mt-0.5">
                    {colorPct}% of total pool
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* 50%-60% HOUSE RETENTION & 12H BANKROLL GOVERNOR (USER RULES) */}
      <HouseRiskControlCard
        settings={settings.houseRisk}
        rolling12h={stats.rolling12h}
        riskReason={liveFeed?.riskReason}
        onUpdateSettings={onUpdateSettings}
      />

      {/* ALGORITHM SUGGESTION / AI RISK OPTIMIZER CARD */}
      <div className="bg-gradient-to-r from-purple-950/40 via-slate-900 to-indigo-950/40 border-2 border-purple-500/40 rounded-2xl p-4 sm:p-5 shadow-xl relative overflow-hidden">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 mb-3 border-b border-purple-500/20 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-purple-500/20 border border-purple-400/40 flex items-center justify-center text-purple-300">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-xs sm:text-sm font-bold text-white flex items-center gap-2">
                🤖 QUANT RISK ENGINE • ALGO SUGGESTION
                <span className="text-[10px] bg-purple-500/20 text-purple-300 px-2 py-0.5 rounded-full border border-purple-500/30 font-mono font-bold">
                  OPTIMAL HOUSE WINNER
                </span>
              </h3>
              <p className="text-[11px] text-slate-400">
                Calculates payout liabilities across all picks to maximize net profit retained by the house.
              </p>
            </div>
          </div>

          <button
            onClick={() => onForceOutcome?.({ intervalSeconds: activeInterval, choice: algo.choice, digit: algo.digit })}
            className="w-full sm:w-auto px-4 py-2 bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white rounded-xl text-xs font-black flex items-center justify-center gap-2 shadow-lg shadow-purple-950/50 cursor-pointer border border-purple-400/40 transition-all hover:scale-[1.02]"
          >
            <Zap className="w-3.5 h-3.5 fill-current text-amber-300" />
            APPLY ALGO SUGGESTION (FORCE {algo.choice} #{algo.digit})
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 font-mono text-xs">
          <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3">
            <div className="text-[10px] uppercase text-slate-400 font-semibold">Recommended Outcome</div>
            <div className="text-lg font-black text-amber-300 flex items-center gap-2 mt-0.5">
              <span className={`px-2 py-0.5 rounded text-xs font-bold ${algo.choice === 'BIG' ? 'bg-emerald-950 text-emerald-300 border border-emerald-800' : 'bg-indigo-950 text-indigo-300 border border-indigo-800'}`}>
                {algo.choice}
              </span>
              <span>Digit {algo.digit}</span>
            </div>
          </div>

          <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3">
            <div className="text-[10px] uppercase text-slate-400 font-semibold">Projected Net House Profit</div>
            <div className="text-lg font-black text-emerald-400 mt-0.5">
              +৳{Math.max(0, algo.maxProfit).toFixed(0)}
            </div>
          </div>

          <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3">
            <div className="text-[10px] uppercase text-slate-400 font-semibold">Minimized Liability</div>
            <div className="text-lg font-black text-cyan-300 mt-0.5">
              ৳{algo.minLiability.toFixed(0)}
            </div>
          </div>
        </div>

        <div className="mt-2.5 text-[11px] text-slate-300 font-mono flex items-center gap-1.5">
          <span className="text-purple-400 font-bold">Strategy:</span>
          {algo.rationale}
        </div>
      </div>

      {/* ADMIN FORCE WIN INTERVENTION PANEL */}
      <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-4 sm:p-5 shadow-lg space-y-4">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div className="flex items-center gap-2">
            <Zap className="w-4 h-4 text-amber-400" />
            <h3 className="text-xs sm:text-sm font-bold uppercase tracking-wider text-slate-200">
              Admin Force Win Precision Controls ({activeInterval}s)
            </h3>
          </div>
          <button
            onClick={() => onForceOutcome?.({ intervalSeconds: activeInterval, clear: true })}
            className="text-xs font-mono text-slate-400 hover:text-white flex items-center gap-1 cursor-pointer transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset to Fair Draw
          </button>
        </div>

        {/* Big/Small Quick Buttons */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            onClick={() => onForceOutcome?.({ intervalSeconds: activeInterval, choice: 'BIG' })}
            className={`py-3 px-4 rounded-xl text-xs font-bold border transition-all cursor-pointer flex items-center justify-center gap-2 ${
              currentArmedOverride?.choice === 'BIG' && (currentArmedOverride?.digit === null || currentArmedOverride?.digit === undefined)
                ? 'bg-emerald-500 text-slate-950 font-black border-emerald-300 shadow-lg shadow-emerald-500/30'
                : 'bg-emerald-950/50 hover:bg-emerald-900/60 text-emerald-300 border-emerald-700/60'
            }`}
          >
            <Zap className="w-4 h-4" />
            FORCE BIG (5 - 9)
          </button>
          <button
            onClick={() => onForceOutcome?.({ intervalSeconds: activeInterval, choice: 'SMALL' })}
            className={`py-3 px-4 rounded-xl text-xs font-bold border transition-all cursor-pointer flex items-center justify-center gap-2 ${
              currentArmedOverride?.choice === 'SMALL' && (currentArmedOverride?.digit === null || currentArmedOverride?.digit === undefined)
                ? 'bg-indigo-500 text-slate-950 font-black border-indigo-300 shadow-lg shadow-indigo-500/30'
                : 'bg-indigo-950/50 hover:bg-indigo-900/60 text-indigo-300 border-indigo-700/60'
            }`}
          >
            <Zap className="w-4 h-4" />
            FORCE SMALL (0 - 4)
          </button>
        </div>

        {/* 0-9 Digit Quick Matrix */}
        <div>
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2 flex items-center justify-between">
            <span>Force Exact Winning Digit (0 - 9):</span>
            <span className="text-[10px] text-purple-400 font-mono font-normal">
              ⚡ Purple glow = Algo recommended
            </span>
          </div>
          <div className="grid grid-cols-5 sm:grid-cols-10 gap-2">
            {Array.from({ length: 10 }, (_, d) => {
              const isBig = d >= 5;
              const isSelected = currentArmedOverride?.digit === d;
              const isAlgoRecommended = algo.digit === d;
              const colorBorder = d === 0 || d === 5 ? 'border-purple-500' : (d % 2 === 0 ? 'border-rose-500' : 'border-emerald-500');

              return (
                <button
                  key={d}
                  onClick={() => onForceOutcome?.({ intervalSeconds: activeInterval, digit: d, choice: isBig ? 'BIG' : 'SMALL' })}
                  className={`relative py-2.5 rounded-xl font-mono text-sm font-black border-2 transition-all cursor-pointer flex flex-col items-center justify-center ${
                    isSelected
                      ? 'bg-amber-400 text-slate-950 border-amber-300 shadow-lg shadow-amber-400/40 scale-105'
                      : isAlgoRecommended
                      ? `bg-purple-950/80 text-purple-200 border-purple-400 shadow-md shadow-purple-900/50 ring-2 ring-purple-500/40`
                      : `bg-slate-950 hover:bg-slate-800 text-slate-200 ${colorBorder} hover:scale-105`
                  }`}
                >
                  <span>{d}</span>
                  <span className="text-[9px] font-sans font-semibold opacity-70">
                    {isBig ? 'BIG' : 'SML'}
                  </span>
                  {isAlgoRecommended && !isSelected && (
                    <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-purple-400 ring-2 ring-slate-900 animate-pulse" />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>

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
              ৳{stats.totalVolume.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 0 })}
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
              {stats.netAdminProfit < 0 ? '-' : ''}৳{Math.abs(stats.netAdminProfit).toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 0 })}
            </span>
          </div>
          <div className="text-[10px] sm:text-[11px] text-slate-400 font-mono truncate">
            Retained Margin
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
              ৳{currentOpenLiability.toFixed(0)}
            </span>
          </div>
          <div className="text-[10px] sm:text-[11px] text-slate-400 font-mono truncate">
            Max round risk
          </div>
        </div>
      </div>

      {/* Pause / Emergency Control */}
      {sharedTable ? (
        <SharedTableControls activeInterval={activeInterval} {...sharedTable} />
      ) : (
        <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row items-center justify-between gap-4 shadow-lg">
          <div>
            <h3 className="text-xs sm:text-sm font-bold uppercase tracking-wider text-slate-200 flex items-center gap-2">
              <Sliders className="w-4 h-4 text-amber-400" />
              Table Pause & Refund Control
            </h3>
            <p className="text-[11px] sm:text-xs text-slate-400 mt-0.5">
              Pausing stops this table's countdown and refunds every bet on the running round immediately.
            </p>
          </div>
          <button
            onClick={onTogglePause}
            className={`w-full sm:w-auto px-5 py-2.5 rounded-xl text-xs font-bold border transition-all cursor-pointer min-h-[40px] flex items-center justify-center gap-2 ${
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
                Emergency Pause & Refund
              </>
            )}
          </button>
        </div>
      )}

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
          <table className="w-full min-w-[680px] text-left text-xs font-mono">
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
                    <td className="py-2.5 text-slate-300">৳{total.toLocaleString()}</td>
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
                      {r.house_profit < 0 ? '-' : '+'}৳{Math.abs(r.house_profit).toFixed(2)}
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
