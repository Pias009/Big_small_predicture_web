import React, { useState, useEffect, useMemo } from 'react';
import {
  ShieldCheck,
  Check,
  CheckCircle2,
  RotateCcw,
  Zap,
  Sparkles,
  TrendingUp,
  Users,
  DollarSign,
  Bot,
  Sliders,
  Trophy,
  Flame,
  Clock,
  ArrowUpRight,
} from 'lucide-react';
import type {
  IntervalSeconds,
  Round,
  GameSettings,
  PlatformStats,
  AdminLiveFeedPayload,
  Choice,
  HouseRiskSettings,
} from '../types/game';
import type { LiveBoard } from '../live/board';
import { periodOf } from '../engine/wingo';
import { DEFAULT_HOUSE_RISK_SETTINGS } from '../engine/houseRiskEngine';
import type { SharedTableProps } from './SharedTableControls';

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
  onTogglePause?: () => void;
  onForceOutcome?: (payload: {
    intervalSeconds: IntervalSeconds;
    choice?: Choice | null;
    digit?: number | null;
    clear?: boolean;
  }) => void;
  sharedTable?: SharedTableProps;
}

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
  onForceOutcome,
}) => {
  // Pools & breakdown
  const totalBig = liveBoard?.totals?.big ?? currentRound?.total_big_pool ?? 0;
  const totalSmall = liveBoard?.totals?.small ?? currentRound?.total_small_pool ?? 0;
  const currentPool =
    liveBoard?.totals?.amount && liveBoard.totals.amount > 0
      ? liveBoard.totals.amount
      : (currentRound ? currentRound.total_big_pool + currentRound.total_small_pool : 0) ||
        totalBig + totalSmall;

  const liabilityBig = liveFeed?.liabilityBig ?? totalBig * (currentRound?.multiplier_big ?? 1.94);
  const liabilitySmall =
    liveFeed?.liabilitySmall ?? totalSmall * (currentRound?.multiplier_small ?? 1.94);

  const projProfitBig = liveFeed?.projectedAdminProfitIfBig ?? currentPool - liabilityBig;
  const projProfitSmall = liveFeed?.projectedAdminProfitIfSmall ?? currentPool - liabilitySmall;

  // Percentage split of total bets
  const bigPct = currentPool > 0 ? Math.min(100, Math.round((totalBig / currentPool) * 100)) : 50;
  const smallPct = currentPool > 0 ? 100 - bigPct : 50;

  // Active armed override state
  const currentArmedOverride =
    activeOverride ??
    liveFeed?.override ??
    (settings.manualOverrideDigit?.[activeInterval] !== null &&
    settings.manualOverrideDigit?.[activeInterval] !== undefined
      ? { choice: null, digit: settings.manualOverrideDigit[activeInterval] }
      : settings.manualOverrideChoice?.[activeInterval]
      ? { choice: settings.manualOverrideChoice[activeInterval], digit: null }
      : null);

  // House Margin / Win Rate Setting (default 60%)
  const currentTargetMargin = settings.houseRisk?.targetHouseMarginPercent ?? 60;
  const [houseMargin, setHouseMargin] = useState<number>(currentTargetMargin);
  const [isSaved, setIsSaved] = useState<boolean>(false);

  useEffect(() => {
    if (settings.houseRisk?.targetHouseMarginPercent !== undefined) {
      setHouseMargin(settings.houseRisk.targetHouseMarginPercent);
    }
  }, [settings.houseRisk?.targetHouseMarginPercent]);

  const handleSaveWinRate = (rate: number) => {
    setHouseMargin(rate);
    const existing = settings.houseRisk ?? DEFAULT_HOUSE_RISK_SETTINGS;
    const updatedRisk: HouseRiskSettings = {
      ...existing,
      targetHouseMarginPercent: rate,
      minHouseMarginPercent: Math.max(40, rate - 5),
      maxHouseMarginPercent: Math.min(95, rate + 5),
    };
    onUpdateSettings({ houseRisk: updatedRisk });
    setIsSaved(true);
    setTimeout(() => setIsSaved(false), 2000);
  };

  // Smart AI Suggestion in plain, friendly language
  const aiSuggestion = useMemo(() => {
    if (liveFeed?.algoSuggestion) {
      const isBig = liveFeed.algoSuggestion.choice === 'BIG';
      const profit = Math.max(0, liveFeed.algoSuggestion.maxProfit);
      return {
        choice: liveFeed.algoSuggestion.choice,
        digit: liveFeed.algoSuggestion.digit,
        profit,
        reason:
          currentPool > 0
            ? `More players bet on ${isBig ? 'SMALL' : 'BIG'}. Making ${isBig ? 'BIG' : 'SMALL'} win keeps +৳${profit.toLocaleString()} profit for the house with zero risk.`
            : `Balanced round. The system recommends ${liveFeed.algoSuggestion.choice} (Number ${liveFeed.algoSuggestion.digit}).`,
      };
    }

    const chooseBig = liabilityBig <= liabilitySmall;
    const choice: Choice = chooseBig ? 'BIG' : 'SMALL';
    const digit = chooseBig ? 7 : 2;
    const maxProfit = Math.max(0, chooseBig ? projProfitBig : projProfitSmall);

    return {
      choice,
      digit,
      profit: maxProfit,
      reason:
        currentPool > 0
          ? `More players bet on ${chooseBig ? 'SMALL' : 'BIG'}. Making ${choice} win keeps +৳${maxProfit.toLocaleString()} profit for the house with zero risk.`
          : `No bets placed on this round yet. Ready to draw ${choice} (Number ${digit}).`,
    };
  }, [liveFeed, liabilityBig, liabilitySmall, projProfitBig, projProfitSmall, currentPool]);

  // Check which override is currently active
  const isBigArmed =
    currentArmedOverride?.choice === 'BIG' &&
    (currentArmedOverride?.digit === null || currentArmedOverride?.digit === undefined);
  const isSmallArmed =
    currentArmedOverride?.choice === 'SMALL' &&
    (currentArmedOverride?.digit === null || currentArmedOverride?.digit === undefined);
  const armedDigit = currentArmedOverride?.digit;

  const currentPeriodStr = currentRound
    ? periodOf(currentRound)
    : `${activeInterval}s Round`;

  return (
    <div className="space-y-5 animate-in fade-in duration-200">
      {/* ========================================================================= */}
      {/* 1. TOP HEADER & STATUS BAR                                                */}
      {/* ========================================================================= */}
      <div className="bg-gradient-to-r from-slate-900 via-slate-900/90 to-slate-950 border border-slate-800 rounded-2xl p-4 sm:p-5 shadow-xl flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-2xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-400 shrink-0 shadow-lg shadow-amber-950/40">
            <Trophy className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base sm:text-lg font-black text-white tracking-tight">
                Game Control &amp; Winner Management
              </h2>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold bg-amber-500/15 border border-amber-500/30 text-amber-300">
                {activeInterval}s Table
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              Live betting overview, automatic house profit target, and winner selector.
            </p>
          </div>
        </div>

        {/* Override or Auto Status Pill */}
        <div className="flex items-center gap-2.5 self-stretch sm:self-auto justify-between sm:justify-end">
          {currentArmedOverride ? (
            <div className="flex items-center gap-2 bg-amber-400 text-slate-950 px-3.5 py-1.5 rounded-xl font-bold text-xs shadow-lg shadow-amber-400/20 animate-pulse">
              <Zap className="w-4 h-4 fill-current" />
              <span>
                Winner Forced:{' '}
                {currentArmedOverride.digit !== null && currentArmedOverride.digit !== undefined
                  ? `Number ${currentArmedOverride.digit} (${currentArmedOverride.digit >= 5 ? 'BIG' : 'SMALL'})`
                  : currentArmedOverride.choice}
              </span>
            </div>
          ) : (
            <div className="flex items-center gap-1.5 bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 px-3 py-1.5 rounded-xl text-xs font-semibold">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
              <span>Auto System Active</span>
            </div>
          )}

          {/* Market Bots Toggle */}
          <div className="flex items-center gap-1.5 bg-slate-950 px-3 py-1.5 rounded-xl border border-slate-800">
            <Bot className="w-3.5 h-3.5 text-slate-400" />
            <span className="text-xs text-slate-400 font-medium">Bots:</span>
            <button
              onClick={() => onUpdateSettings({ marketBotsEnabled: !settings.marketBotsEnabled })}
              className={`text-xs font-mono font-bold px-2 py-0.5 rounded transition-all cursor-pointer ${
                settings.marketBotsEnabled
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                  : 'bg-slate-800 text-slate-500'
              }`}
            >
              {settings.marketBotsEnabled ? 'ON' : 'OFF'}
            </button>
          </div>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 2. LIVE BOARD (WHO PLACED WHAT) - SIMPLE & VISUAL                         */}
      {/* ========================================================================= */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 sm:p-5 shadow-xl space-y-4">
        {/* Board Meta Header */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 border-b border-slate-800 pb-3">
          <div className="flex items-center gap-2">
            <Flame className="w-4 h-4 text-amber-400" />
            <h3 className="text-sm font-bold uppercase tracking-wider text-slate-200">
              Live Round Bets ({currentPeriodStr})
            </h3>
          </div>
          <div className="flex items-center gap-3 font-mono text-xs">
            <span className="text-slate-400">Total Money Bet:</span>
            <span className="text-amber-300 font-black text-base">
              ৳{currentPool.toLocaleString()}
            </span>
          </div>
        </div>

        {/* Big vs Small Comparison Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {/* BIG CARD */}
          <div className="bg-gradient-to-br from-emerald-950/40 via-slate-950 to-slate-950 border-2 border-emerald-500/40 rounded-2xl p-4 sm:p-5 relative overflow-hidden shadow-lg">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <span className="w-3 h-3 rounded-full bg-emerald-400 shadow-[0_0_8px_#34d399]" />
                <span className="text-sm font-black text-emerald-300 uppercase tracking-wider">
                  BIG (Numbers 5 - 9)
                </span>
              </div>
              <span className="px-2 py-0.5 rounded-lg bg-emerald-500/20 text-emerald-300 font-mono text-xs font-bold border border-emerald-500/30">
                {bigPct}% of bets
              </span>
            </div>

            <div className="my-2">
              <span className="text-3xl sm:text-4xl font-black font-mono text-white">
                ৳{totalBig.toLocaleString()}
              </span>
            </div>

            {/* Admin Outcome Preview */}
            <div className="mt-3 pt-2.5 border-t border-emerald-500/20 flex items-center justify-between text-xs font-mono">
              <span className="text-slate-400">If BIG Wins:</span>
              <span
                className={`font-black ${
                  projProfitBig >= 0 ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {projProfitBig >= 0 ? '+' : ''}৳{Math.round(projProfitBig).toLocaleString()} Admin Profit
              </span>
            </div>
          </div>

          {/* SMALL CARD */}
          <div className="bg-gradient-to-br from-indigo-950/40 via-slate-950 to-slate-950 border-2 border-indigo-500/40 rounded-2xl p-4 sm:p-5 relative overflow-hidden shadow-lg">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <span className="w-3 h-3 rounded-full bg-indigo-400 shadow-[0_0_8px_#818cf8]" />
                <span className="text-sm font-black text-indigo-300 uppercase tracking-wider">
                  SMALL (Numbers 0 - 4)
                </span>
              </div>
              <span className="px-2 py-0.5 rounded-lg bg-indigo-500/20 text-indigo-300 font-mono text-xs font-bold border border-indigo-500/30">
                {smallPct}% of bets
              </span>
            </div>

            <div className="my-2">
              <span className="text-3xl sm:text-4xl font-black font-mono text-white">
                ৳{totalSmall.toLocaleString()}
              </span>
            </div>

            {/* Admin Outcome Preview */}
            <div className="mt-3 pt-2.5 border-t border-indigo-500/20 flex items-center justify-between text-xs font-mono">
              <span className="text-slate-400">If SMALL Wins:</span>
              <span
                className={`font-black ${
                  projProfitSmall >= 0 ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {projProfitSmall >= 0 ? '+' : ''}৳{Math.round(projProfitSmall).toLocaleString()} Admin Profit
              </span>
            </div>
          </div>
        </div>

        {/* Visual Pool Split Bar */}
        <div className="space-y-1.5 pt-1">
          <div className="h-3 w-full bg-slate-950 rounded-full overflow-hidden flex border border-slate-800">
            <div
              style={{ width: `${bigPct}%` }}
              className="h-full bg-emerald-500 transition-all duration-500"
            />
            <div
              style={{ width: `${smallPct}%` }}
              className="h-full bg-indigo-500 transition-all duration-500"
            />
          </div>
          <div className="flex justify-between text-[11px] font-mono text-slate-400">
            <span>🟢 BIG: {bigPct}%</span>
            <span>🔵 SMALL: {smallPct}%</span>
          </div>
        </div>

        {/* Color Wagers Mini Row */}
        <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-800/80 text-xs font-mono">
          <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-2 flex items-center justify-between">
            <span className="text-emerald-400 font-bold flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-emerald-400" /> Green
            </span>
            <span className="text-white font-bold">
              ৳{(liveBoard?.totals?.green ?? 0).toLocaleString()}
            </span>
          </div>
          <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-2 flex items-center justify-between">
            <span className="text-purple-400 font-bold flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-purple-400" /> Violet
            </span>
            <span className="text-white font-bold">
              ৳{(liveBoard?.totals?.violet ?? 0).toLocaleString()}
            </span>
          </div>
          <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-2 flex items-center justify-between">
            <span className="text-rose-400 font-bold flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-rose-400" /> Red
            </span>
            <span className="text-white font-bold">
              ৳{(liveBoard?.totals?.red ?? 0).toLocaleString()}
            </span>
          </div>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 3. HOUSE PROFIT MARGIN SETTER (SUPER EASY TO UNDERSTAND)                  */}
      {/* ========================================================================= */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 sm:p-5 shadow-xl space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-800 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-400">
              <Sliders className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-bold text-white">
                House Profit Margin (Win Rate)
              </h3>
              <p className="text-xs text-slate-400">
                Choose how much percentage of all player bets the house should keep on average.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 bg-amber-400/10 border border-amber-400/30 px-3 py-1.5 rounded-xl">
            <span className="text-xs text-slate-400 font-medium">Current Target:</span>
            <span className="text-lg font-black font-mono text-amber-300">
              {houseMargin}% Profit
            </span>
          </div>
        </div>

        {/* Friendly Slider */}
        <div className="space-y-3 bg-slate-950/70 p-4 rounded-xl border border-slate-800/80">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-300">
            <span>Minimum (50% Fair)</span>
            <span className="text-amber-400 font-bold">Selected: {houseMargin}% Profit</span>
            <span>Maximum (90% Strict)</span>
          </div>

          <input
            type="range"
            min="50"
            max="90"
            step="1"
            value={houseMargin}
            onChange={(e) => setHouseMargin(Number(e.target.value))}
            className="w-full h-3 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-amber-400"
          />

          {/* Quick Presets */}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <span className="text-xs text-slate-400 font-medium mr-1">Quick Presets:</span>
            {[
              { label: '55% (Balanced)', val: 55 },
              { label: '60% (Recommended)', val: 60 },
              { label: '70% (High Profit)', val: 70 },
              { label: '80% (Aggressive)', val: 80 },
            ].map((p) => (
              <button
                key={p.val}
                type="button"
                onClick={() => handleSaveWinRate(p.val)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer border ${
                  houseMargin === p.val
                    ? 'bg-amber-400 text-slate-950 border-amber-300 shadow-md font-black'
                    : 'bg-slate-900 hover:bg-slate-800 text-slate-300 border-slate-700'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        {/* Human Explanation Box & Save Button */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-indigo-950/20 border border-indigo-500/20 rounded-xl p-3.5">
          <div className="space-y-1 text-xs text-slate-300">
            <div className="font-semibold text-white flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              <span>What this means in plain words:</span>
            </div>
            <p className="text-slate-400 text-[11px] leading-relaxed">
              For every <strong>৳10,000</strong> bet by players, the house keeps{' '}
              <strong className="text-emerald-400">৳{(10000 * (houseMargin / 100)).toLocaleString()}</strong>{' '}
              net profit, and players get back ৳{(10000 * ((100 - houseMargin) / 100)).toLocaleString()}.
              The admin <strong className="text-emerald-300">never loses money</strong>.
            </p>
          </div>

          <button
            type="button"
            onClick={() => handleSaveWinRate(houseMargin)}
            className={`px-5 py-2.5 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center justify-center gap-2 shadow-lg shrink-0 ${
              isSaved
                ? 'bg-emerald-500 text-slate-950'
                : 'bg-amber-400 hover:bg-amber-300 text-slate-950 shadow-amber-400/20'
            }`}
          >
            {isSaved ? <Check className="w-4 h-4 stroke-[3]" /> : <SaveIcon className="w-4 h-4" />}
            {isSaved ? 'SAVED & APPLIED!' : 'SAVE PROFIT RATE'}
          </button>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 4. NEXT ROUND WINNER SELECTOR (AI + MANUAL)                              */}
      {/* ========================================================================= */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 sm:p-5 shadow-xl space-y-4">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-800 pb-3">
          <div className="flex items-center gap-2">
            <Zap className="w-4 h-4 text-amber-400" />
            <h3 className="text-sm font-bold uppercase tracking-wider text-slate-200">
              Next Round Winner Control
            </h3>
          </div>

          <button
            type="button"
            onClick={() => onForceOutcome?.({ intervalSeconds: activeInterval, clear: true })}
            className="text-xs text-slate-400 hover:text-white flex items-center gap-1.5 cursor-pointer bg-slate-950 hover:bg-slate-800 px-3 py-1.5 rounded-lg border border-slate-800 transition-colors self-start sm:self-auto"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Let System Decide Automatically (Auto Mode)
          </button>
        </div>

        {/* A. SMART AI RECOMMENDATION CARD */}
        <div className="bg-gradient-to-r from-purple-950/40 via-slate-950 to-indigo-950/40 border-2 border-purple-500/40 rounded-2xl p-4 sm:p-4.5 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-xl bg-purple-500/20 border border-purple-400/40 flex items-center justify-center text-purple-300 shrink-0 mt-0.5">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2 mb-1">
                <span className="text-xs font-bold text-purple-300 uppercase tracking-wider">
                  💡 Smart AI Recommendation:
                </span>
                <span
                  className={`px-2.5 py-0.5 rounded-lg text-xs font-black font-mono ${
                    aiSuggestion.choice === 'BIG'
                      ? 'bg-emerald-500 text-slate-950'
                      : 'bg-indigo-500 text-slate-950'
                  }`}
                >
                  {aiSuggestion.choice}
                </span>
                <span className="px-2.5 py-0.5 rounded-lg bg-amber-400 text-slate-950 font-black font-mono text-xs">
                  Number #{aiSuggestion.digit}
                </span>
              </div>
              <p className="text-xs text-slate-300 font-sans leading-relaxed">
                {aiSuggestion.reason}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() =>
              onForceOutcome?.({
                intervalSeconds: activeInterval,
                choice: aiSuggestion.choice,
                digit: aiSuggestion.digit,
              })
            }
            className="w-full md:w-auto px-4 py-2.5 bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white rounded-xl text-xs font-black flex items-center justify-center gap-2 shadow-lg shadow-purple-950/50 cursor-pointer border border-purple-400/40 transition-all hover:scale-[1.02] shrink-0"
          >
            <Zap className="w-3.5 h-3.5 fill-current text-amber-300" />
            APPLY AI PICK (MAKE {aiSuggestion.choice} #{aiSuggestion.digit} WIN)
          </button>
        </div>

        {/* B. MANUAL FORCE CONTROLS */}
        <div className="space-y-3 pt-1">
          <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
            Or Choose Winner Manually:
          </div>

          {/* Size Buttons */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => onForceOutcome?.({ intervalSeconds: activeInterval, choice: 'BIG' })}
              className={`py-3 px-4 rounded-xl text-xs font-black border transition-all cursor-pointer flex items-center justify-center gap-2 ${
                isBigArmed
                  ? 'bg-emerald-500 text-slate-950 border-emerald-300 shadow-lg shadow-emerald-500/30 scale-[1.01]'
                  : 'bg-emerald-950/40 hover:bg-emerald-900/60 text-emerald-300 border-emerald-700/60'
              }`}
            >
              <Zap className="w-4 h-4 fill-current" />
              <span>👑 MAKE BIG WIN (5, 6, 7, 8, 9)</span>
              {isBigArmed && (
                <span className="text-[10px] bg-slate-950 text-emerald-300 px-2 py-0.5 rounded-full font-mono font-bold">
                  ACTIVE
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => onForceOutcome?.({ intervalSeconds: activeInterval, choice: 'SMALL' })}
              className={`py-3 px-4 rounded-xl text-xs font-black border transition-all cursor-pointer flex items-center justify-center gap-2 ${
                isSmallArmed
                  ? 'bg-indigo-500 text-slate-950 border-indigo-300 shadow-lg shadow-indigo-500/30 scale-[1.01]'
                  : 'bg-indigo-950/40 hover:bg-indigo-900/60 text-indigo-300 border-indigo-700/60'
              }`}
            >
              <Zap className="w-4 h-4 fill-current" />
              <span>👑 MAKE SMALL WIN (0, 1, 2, 3, 4)</span>
              {isSmallArmed && (
                <span className="text-[10px] bg-slate-950 text-indigo-300 px-2 py-0.5 rounded-full font-mono font-bold">
                  ACTIVE
                </span>
              )}
            </button>
          </div>

          {/* Numbers 0 - 9 */}
          <div className="pt-2">
            <div className="flex items-center justify-between text-xs text-slate-400 font-medium mb-2">
              <span>Or Pick an Exact Winning Number (0 - 9):</span>
              <span className="text-purple-400 text-[11px] font-mono">
                ⚡ Purple = Recommended by AI
              </span>
            </div>

            <div className="grid grid-cols-5 sm:grid-cols-10 gap-2">
              {Array.from({ length: 10 }, (_, d) => {
                const isBig = d >= 5;
                const isSelected = armedDigit === d;
                const isAiPick = aiSuggestion.digit === d;
                const isViolet = d === 0 || d === 5;
                const isRed = d === 2 || d === 4 || d === 6 || d === 8 || d === 0;
                const isGreen = d === 1 || d === 3 || d === 7 || d === 9 || d === 5;

                return (
                  <button
                    key={d}
                    type="button"
                    onClick={() =>
                      onForceOutcome?.({
                        intervalSeconds: activeInterval,
                        digit: d,
                        choice: isBig ? 'BIG' : 'SMALL',
                      })
                    }
                    className={`relative py-3 rounded-xl font-mono text-base font-black border-2 transition-all cursor-pointer flex flex-col items-center justify-center ${
                      isSelected
                        ? 'bg-amber-400 text-slate-950 border-amber-300 shadow-lg shadow-amber-400/40 scale-105 z-10'
                        : isAiPick
                        ? 'bg-purple-950/90 text-purple-200 border-purple-400 shadow-md shadow-purple-900/50 ring-2 ring-purple-500/40 hover:scale-105'
                        : 'bg-slate-950 hover:bg-slate-800 text-slate-200 border-slate-800 hover:border-slate-600 hover:scale-105'
                    }`}
                  >
                    <span>{d}</span>
                    <div className="flex items-center gap-1 mt-0.5">
                      {isViolet && <span className="w-1.5 h-1.5 rounded-full bg-purple-500" title="Violet" />}
                      {isGreen && <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" title="Green" />}
                      {isRed && <span className="w-1.5 h-1.5 rounded-full bg-rose-500" title="Red" />}
                      <span className="text-[8px] font-sans font-semibold opacity-70">
                        {isBig ? 'BIG' : 'SML'}
                      </span>
                    </div>

                    {isAiPick && !isSelected && (
                      <span className="absolute -top-1.5 -right-1 px-1 py-0.2 bg-purple-500 text-[8px] font-sans font-bold text-white rounded-full">
                        AI
                      </span>
                    )}
                    {isSelected && (
                      <span className="absolute -top-1.5 -right-1 px-1 py-0.2 bg-slate-950 text-[8px] font-sans font-bold text-amber-300 rounded-full border border-amber-400">
                        ARMED
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 5. SIMPLE OVERVIEW METRICS                                                */}
      {/* ========================================================================= */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {/* Total Platform Volume */}
        <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-4 flex flex-col justify-between shadow-md">
          <div className="flex items-center justify-between text-slate-400 text-xs font-medium">
            <span>Total Player Bets</span>
            <DollarSign className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="my-2">
            <span className="font-mono text-xl sm:text-2xl font-black text-white">
              ৳{stats.totalVolume.toLocaleString(undefined, { maximumFractionDigits: 0 })}
            </span>
          </div>
          <div className="text-[11px] text-slate-400">All-time wagers</div>
        </div>

        {/* Total Admin Net Profit */}
        <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-4 flex flex-col justify-between shadow-md">
          <div className="flex items-center justify-between text-slate-400 text-xs font-medium">
            <span>Admin Net Profit</span>
            <TrendingUp className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="my-2">
            <span className="font-mono text-xl sm:text-2xl font-black text-emerald-400">
              +৳{Math.abs(stats.netAdminProfit).toLocaleString(undefined, { maximumFractionDigits: 0 })}
            </span>
          </div>
          <div className="text-[11px] text-emerald-400/80 font-mono">Retained House Capital</div>
        </div>

        {/* Active Online Players */}
        <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-4 flex flex-col justify-between shadow-md">
          <div className="flex items-center justify-between text-slate-400 text-xs font-medium">
            <span>Players Online</span>
            <Users className="w-4 h-4 text-indigo-400" />
          </div>
          <div className="my-2">
            <span className="font-mono text-xl sm:text-2xl font-black text-indigo-300">
              {stats.activePlayers}
            </span>
          </div>
          <div className="text-[11px] text-slate-400">Connected now</div>
        </div>

        {/* House Safety Guarantee */}
        <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-4 flex flex-col justify-between shadow-md">
          <div className="flex items-center justify-between text-slate-400 text-xs font-medium">
            <span>House Protection</span>
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="my-2">
            <span className="font-mono text-xl sm:text-2xl font-black text-emerald-400">
              100% Safe
            </span>
          </div>
          <div className="text-[11px] text-slate-400">Zero Negative Deficit Rule</div>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 6. RECENT ROUNDS SETTLEMENT HISTORY TABLE                                 */}
      {/* ========================================================================= */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 sm:p-5 shadow-xl space-y-3">
        <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
          <h3 className="text-xs sm:text-sm font-bold uppercase tracking-wider text-slate-200">
            Recent Rounds History
          </h3>
          <span className="text-xs font-mono text-slate-500">
            {roundsAudit.length} Records
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[620px] text-left text-xs font-mono">
            <thead>
              <tr className="border-b border-slate-800 text-slate-500 text-[10px] uppercase tracking-wider">
                <th className="pb-2">Period</th>
                <th className="pb-2">Total Bets</th>
                <th className="pb-2">Outcome</th>
                <th className="pb-2">Number</th>
                <th className="pb-2">Admin Profit</th>
                <th className="pb-2 text-right">Decided By</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/40">
              {roundsAudit.slice(0, 10).map((r) => {
                const total = r.total_big_pool + r.total_small_pool;
                const isBig = r.winning_choice === 'BIG';
                const isAdmin = r.settled_by === 'admin_override';

                return (
                  <tr key={r.id} className="hover:bg-slate-800/30 transition-colors">
                    <td className="py-2.5 text-slate-300 font-semibold">{periodOf(r)}</td>
                    <td className="py-2.5 text-slate-300">৳{total.toLocaleString()}</td>
                    <td className="py-2.5">
                      <span
                        className={`px-2 py-0.5 rounded font-bold text-[10px] ${
                          isBig
                            ? 'bg-emerald-950 text-emerald-300 border border-emerald-800'
                            : 'bg-indigo-950 text-indigo-300 border border-indigo-800'
                        }`}
                      >
                        {r.winning_choice ?? '-'}
                      </span>
                    </td>
                    <td className="py-2.5 text-white font-bold">{r.winning_digit ?? '-'}</td>
                    <td className="py-2.5 font-bold text-emerald-400">
                      +{r.house_profit < 0 ? '0.00' : `৳${r.house_profit.toFixed(0)}`}
                    </td>
                    <td className="py-2.5 text-right">
                      <span
                        className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold ${
                          isAdmin
                            ? 'bg-amber-950 text-amber-300 border border-amber-800'
                            : 'bg-slate-800 text-slate-400'
                        }`}
                      >
                        {isAdmin ? 'ADMIN FORCED' : 'AUTOMATIC AI'}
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

// Inline Save Icon
function SaveIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z" />
      <polyline points="17 21 17 13 7 13 7 21" />
      <polyline points="7 3 7 8 15 8" />
    </svg>
  );
}
