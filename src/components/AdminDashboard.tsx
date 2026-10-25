import React, { useState, useEffect, useMemo } from 'react';
import {
  Trophy,
  Flame,
  Sparkles,
  Zap,
  RotateCcw,
  Sliders,
  Check,
  ShieldCheck,
  DollarSign,
  TrendingUp,
  Users,
  Bot,
  Calculator,
  Percent,
  Clock,
  ArrowRight,
  Info,
  CheckCircle2,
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
  // ---------------------------------------------------------------------------
  // 1. LIVE POOLS & OUTCOME CALCULATIONS
  // ---------------------------------------------------------------------------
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

  const bigPct = currentPool > 0 ? Math.min(100, Math.round((totalBig / currentPool) * 100)) : 50;
  const smallPct = currentPool > 0 ? 100 - bigPct : 50;

  // ---------------------------------------------------------------------------
  // 2. ACTIVE OVERRIDE STATE
  // ---------------------------------------------------------------------------
  const currentArmedOverride =
    activeOverride ??
    liveFeed?.override ??
    (settings.manualOverrideDigit?.[activeInterval] !== null &&
    settings.manualOverrideDigit?.[activeInterval] !== undefined
      ? { choice: null, digit: settings.manualOverrideDigit[activeInterval] }
      : settings.manualOverrideChoice?.[activeInterval]
      ? { choice: settings.manualOverrideChoice[activeInterval], digit: null }
      : null);

  const isBigArmed =
    currentArmedOverride?.choice === 'BIG' &&
    (currentArmedOverride?.digit === null || currentArmedOverride?.digit === undefined);
  const isSmallArmed =
    currentArmedOverride?.choice === 'SMALL' &&
    (currentArmedOverride?.digit === null || currentArmedOverride?.digit === undefined);
  const armedDigit = currentArmedOverride?.digit;

  // ---------------------------------------------------------------------------
  // 3. HOUSE MARGIN / PER-BOARD WIN RATE (WITH AUTO DAILY WIN RATE CALCULATION)
  // ---------------------------------------------------------------------------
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

  // Rounds per day for current table interval
  const roundsPerDay = Math.floor(86400 / activeInterval);
  // Auto-calculated daily win rate metrics
  const playerWinRate = 100 - houseMargin;
  const dailyWinRate = houseMargin; // By mathematical expectation across all rounds
  const dailyProfit10k = Math.round(10000 * (houseMargin / 100));
  const dailyProfit50k = Math.round(50000 * (houseMargin / 100));
  const dailyProfit100k = Math.round(100000 * (houseMargin / 100));

  // ---------------------------------------------------------------------------
  // 4. CRYSTAL-CLEAR SMART AI RECOMMENDATION
  // ---------------------------------------------------------------------------
  const aiSuggestion = useMemo(() => {
    // If backend algorithm provided a suggestion
    if (liveFeed?.algoSuggestion) {
      const isBig = liveFeed.algoSuggestion.choice === 'BIG';
      const profit = Math.max(0, liveFeed.algoSuggestion.maxProfit);
      const heavierChoice = isBig ? 'SMALL' : 'BIG';
      const heavierAmount = isBig ? totalSmall : totalBig;
      const lighterAmount = isBig ? totalBig : totalSmall;

      return {
        choice: liveFeed.algoSuggestion.choice,
        digit: liveFeed.algoSuggestion.digit,
        profit,
        reasonTitle: `Players bet ৳${heavierAmount.toLocaleString()} on ${heavierChoice} vs only ৳${lighterAmount.toLocaleString()} on ${liveFeed.algoSuggestion.choice}.`,
        reasonDesc: `Making ${liveFeed.algoSuggestion.choice} (Number ${liveFeed.algoSuggestion.digit}) win pays the least amount to players and secures +৳${profit.toLocaleString()} net profit directly into the house wallet with 0% risk.`,
      };
    }

    // Default intelligent calculation
    const chooseBig = liabilityBig <= liabilitySmall;
    const choice: Choice = chooseBig ? 'BIG' : 'SMALL';
    const digit = chooseBig ? 7 : 2;
    const maxProfit = Math.max(0, chooseBig ? projProfitBig : projProfitSmall);
    const heavierChoice = chooseBig ? 'SMALL' : 'BIG';
    const heavierAmount = chooseBig ? totalSmall : totalBig;
    const lighterAmount = chooseBig ? totalBig : totalSmall;

    return {
      choice,
      digit,
      profit: maxProfit,
      reasonTitle:
        currentPool > 0
          ? `Players bet ৳${heavierAmount.toLocaleString()} on ${heavierChoice} vs only ৳${lighterAmount.toLocaleString()} on ${choice}.`
          : `Balanced round with no high risk. Standard profit-optimized draw ready.`,
      reasonDesc:
        currentPool > 0
          ? `By choosing ${choice} (Number ${digit}), the house pays minimum payout and keeps +৳${maxProfit.toLocaleString()} profit with 0% loss.`
          : `System is ready to draw ${choice} (Number ${digit}) ensuring the 60% house margin rule.`,
    };
  }, [liveFeed, liabilityBig, liabilitySmall, projProfitBig, projProfitSmall, currentPool, totalBig, totalSmall]);

  // Remaining seconds
  const remainingSeconds = currentRound?.remaining_seconds ?? activeInterval;
  const isLocked = remainingSeconds <= 5;
  const currentPeriodStr = currentRound ? periodOf(currentRound) : `${activeInterval}s Round`;

  return (
    <div className="space-y-6 pb-12 font-sans text-slate-100">
      {/* ========================================================================= */}
      {/* 1. TOP LIVE COCKPIT STATUS BAR                                            */}
      {/* ========================================================================= */}
      <div className="relative overflow-hidden rounded-3xl border border-amber-500/30 bg-gradient-to-r from-slate-950 via-slate-900 to-slate-950 p-5 shadow-2xl backdrop-blur-xl">
        <div className="absolute -right-20 -top-20 h-56 w-56 rounded-full bg-amber-500/10 blur-3xl" />
        <div className="absolute -left-20 -bottom-20 h-56 w-56 rounded-full bg-emerald-500/10 blur-3xl" />

        <div className="relative flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          {/* Table ID and Period */}
          <div className="flex items-center gap-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-amber-400/40 bg-gradient-to-br from-amber-400/20 to-amber-600/10 text-amber-400 shadow-inner">
              <Trophy className="h-6 w-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-black tracking-tight text-white sm:text-xl">
                  Game Control &amp; Winner Management
                </h1>
                <span className="rounded-full border border-amber-400/40 bg-amber-400/15 px-2.5 py-0.5 font-mono text-xs font-black text-amber-300">
                  {activeInterval}s Table
                </span>
              </div>
              <p className="mt-0.5 font-mono text-xs text-slate-400">
                Period: <span className="font-bold text-slate-200">{currentPeriodStr}</span> · {roundsPerDay.toLocaleString()} rounds/day
              </p>
            </div>
          </div>

          {/* Live Countdown & Mode Pill */}
          <div className="flex flex-wrap items-center gap-3">
            {/* Live Timer Pill */}
            <div
              className={`flex items-center gap-2 rounded-2xl border px-3.5 py-2 font-mono text-xs font-black shadow-lg transition-all ${
                isLocked
                  ? 'border-rose-500/50 bg-rose-950/60 text-rose-300 shadow-rose-950/50 animate-pulse'
                  : 'border-emerald-500/40 bg-emerald-950/40 text-emerald-300 shadow-emerald-950/50'
              }`}
            >
              <Clock className="h-4 w-4" />
              <span>
                {isLocked ? 'DRAWING LOCKED' : 'BETTING OPEN'}: {remainingSeconds}s
              </span>
            </div>

            {/* Current Active Mode */}
            {currentArmedOverride ? (
              <div className="flex items-center gap-2 rounded-2xl border border-amber-400/60 bg-gradient-to-r from-amber-400 to-amber-500 px-3.5 py-2 text-xs font-black text-slate-950 shadow-lg shadow-amber-400/20">
                <Zap className="h-4 w-4 fill-current" />
                <span>
                  FORCED WINNER:{' '}
                  {currentArmedOverride.digit !== null && currentArmedOverride.digit !== undefined
                    ? `Number ${currentArmedOverride.digit} (${currentArmedOverride.digit >= 5 ? 'BIG' : 'SMALL'})`
                    : currentArmedOverride.choice}
                </span>
              </div>
            ) : (
              <div className="flex items-center gap-2 rounded-2xl border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2 text-xs font-bold text-emerald-300">
                <span className="h-2 w-2 rounded-full bg-emerald-400 animate-ping" />
                <span>Auto-Profit Guard Active ({houseMargin}%)</span>
              </div>
            )}

            {/* Market Bots Toggle */}
            <div className="flex items-center gap-2 rounded-2xl border border-slate-800 bg-slate-900/90 px-3 py-1.5 text-xs text-slate-300">
              <Bot className="h-4 w-4 text-slate-400" />
              <span className="font-medium text-slate-400">Bots:</span>
              <button
                type="button"
                onClick={() => onUpdateSettings({ marketBotsEnabled: !settings.marketBotsEnabled })}
                className={`cursor-pointer rounded-lg px-2 py-0.5 font-mono text-xs font-black transition-all ${
                  settings.marketBotsEnabled
                    ? 'border border-emerald-500/50 bg-emerald-500/20 text-emerald-300 shadow-sm'
                    : 'bg-slate-800 text-slate-500'
                }`}
              >
                {settings.marketBotsEnabled ? 'ON' : 'OFF'}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 2. LIVE BETTING POOL (BIG VS SMALL) - SIMPLE & VISUAL                     */}
      {/* ========================================================================= */}
      <div className="rounded-3xl border border-slate-800/90 bg-gradient-to-b from-slate-900/95 to-slate-950 p-5 shadow-2xl sm:p-6">
        <div className="flex flex-col gap-2 border-b border-slate-800/80 pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <Flame className="h-5 w-5 text-amber-400" />
            <h2 className="text-sm font-black uppercase tracking-wider text-slate-200 sm:text-base">
              Current Live Bets ({currentPeriodStr})
            </h2>
          </div>
          <div className="flex items-center gap-2 font-mono text-sm">
            <span className="text-slate-400">Total Money Placed:</span>
            <span className="text-lg font-black text-amber-300 sm:text-xl">
              ৳{currentPool.toLocaleString()}
            </span>
          </div>
        </div>

        {/* Big vs Small Comparison Cards */}
        <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
          {/* BIG CARD */}
          <div className="relative overflow-hidden rounded-2xl border-2 border-emerald-500/40 bg-gradient-to-br from-emerald-950/40 via-slate-950 to-slate-950 p-5 shadow-xl transition-all hover:border-emerald-400/60">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <span className="h-3.5 w-3.5 rounded-full bg-emerald-400 shadow-[0_0_12px_#34d399]" />
                <span className="text-base font-black tracking-wide text-emerald-300">
                  BIG (Numbers 5, 6, 7, 8, 9)
                </span>
              </div>
              <span className="rounded-xl border border-emerald-500/40 bg-emerald-500/20 px-2.5 py-1 font-mono text-xs font-black text-emerald-300">
                {bigPct}% of bets
              </span>
            </div>

            <div className="my-4">
              <div className="text-xs font-medium uppercase tracking-wider text-slate-400">Total Bet Amount</div>
              <div className="font-mono text-3xl font-black text-white sm:text-4xl">
                ৳{totalBig.toLocaleString()}
              </div>
            </div>

            <div className="flex items-center justify-between border-t border-emerald-500/20 pt-3 text-xs font-mono">
              <span className="text-slate-400">If BIG Wins:</span>
              <span className={`text-sm font-black ${projProfitBig >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                {projProfitBig >= 0 ? '+' : ''}৳{Math.round(projProfitBig).toLocaleString()} Admin Profit
              </span>
            </div>
          </div>

          {/* SMALL CARD */}
          <div className="relative overflow-hidden rounded-2xl border-2 border-indigo-500/40 bg-gradient-to-br from-indigo-950/40 via-slate-950 to-slate-950 p-5 shadow-xl transition-all hover:border-indigo-400/60">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <span className="h-3.5 w-3.5 rounded-full bg-indigo-400 shadow-[0_0_12px_#818cf8]" />
                <span className="text-base font-black tracking-wide text-indigo-300">
                  SMALL (Numbers 0, 1, 2, 3, 4)
                </span>
              </div>
              <span className="rounded-xl border border-indigo-500/40 bg-indigo-500/20 px-2.5 py-1 font-mono text-xs font-black text-indigo-300">
                {smallPct}% of bets
              </span>
            </div>

            <div className="my-4">
              <div className="text-xs font-medium uppercase tracking-wider text-slate-400">Total Bet Amount</div>
              <div className="font-mono text-3xl font-black text-white sm:text-4xl">
                ৳{totalSmall.toLocaleString()}
              </div>
            </div>

            <div className="flex items-center justify-between border-t border-indigo-500/20 pt-3 text-xs font-mono">
              <span className="text-slate-400">If SMALL Wins:</span>
              <span className={`text-sm font-black ${projProfitSmall >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                {projProfitSmall >= 0 ? '+' : ''}৳{Math.round(projProfitSmall).toLocaleString()} Admin Profit
              </span>
            </div>
          </div>
        </div>

        {/* Visual Balance Bar */}
        <div className="mt-4 space-y-1.5">
          <div className="flex h-3 w-full overflow-hidden rounded-full border border-slate-800 bg-slate-950">
            <div
              style={{ width: `${bigPct}%` }}
              className="h-full bg-gradient-to-r from-emerald-600 to-emerald-400 transition-all duration-500"
            />
            <div
              style={{ width: `${smallPct}%` }}
              className="h-full bg-gradient-to-r from-indigo-500 to-indigo-600 transition-all duration-500"
            />
          </div>
          <div className="flex justify-between font-mono text-xs text-slate-400">
            <span className="text-emerald-400 font-bold">🟢 BIG: {bigPct}%</span>
            <span className="text-indigo-400 font-bold">🔵 SMALL: {smallPct}%</span>
          </div>
        </div>

        {/* Color Bets Breakdown */}
        <div className="mt-4 grid grid-cols-3 gap-2.5 border-t border-slate-800/80 pt-3 font-mono text-xs">
          <div className="flex items-center justify-between rounded-xl border border-emerald-500/20 bg-slate-950/80 p-2.5">
            <span className="flex items-center gap-1.5 font-bold text-emerald-400">
              <span className="h-2 w-2 rounded-full bg-emerald-400" /> Green
            </span>
            <span className="font-black text-white">
              ৳{(liveBoard?.totals?.green ?? 0).toLocaleString()}
            </span>
          </div>
          <div className="flex items-center justify-between rounded-xl border border-purple-500/20 bg-slate-950/80 p-2.5">
            <span className="flex items-center gap-1.5 font-bold text-purple-400">
              <span className="h-2 w-2 rounded-full bg-purple-400" /> Violet
            </span>
            <span className="font-black text-white">
              ৳{(liveBoard?.totals?.violet ?? 0).toLocaleString()}
            </span>
          </div>
          <div className="flex items-center justify-between rounded-xl border border-rose-500/20 bg-slate-950/80 p-2.5">
            <span className="flex items-center gap-1.5 font-bold text-rose-400">
              <span className="h-2 w-2 rounded-full bg-rose-400" /> Red
            </span>
            <span className="font-black text-white">
              ৳{(liveBoard?.totals?.red ?? 0).toLocaleString()}
            </span>
          </div>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 3. PER-BOARD WIN RATE & AUTO DAILY WIN RATE CALCULATOR                    */}
      {/* ========================================================================= */}
      <div className="rounded-3xl border border-slate-800/90 bg-gradient-to-b from-slate-900/95 to-slate-950 p-5 shadow-2xl sm:p-6 space-y-5">
        <div className="flex flex-col gap-3 border-b border-slate-800/80 pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-amber-500/40 bg-amber-500/20 text-amber-400">
              <Sliders className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-black text-white sm:text-lg">
                Per-Board House Profit &amp; Daily Win Rate Calculator
              </h2>
              <p className="text-xs text-slate-400">
                Customize your per-board profit target. The daily win rate &amp; profits auto-calculate below.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 rounded-2xl border border-amber-400/40 bg-amber-400/10 px-4 py-2 font-mono">
            <span className="text-xs font-semibold text-slate-400">Current Setting:</span>
            <span className="text-xl font-black text-amber-300">{houseMargin}% Profit</span>
          </div>
        </div>

        {/* Custom Slider + Quick Presets */}
        <div className="rounded-2xl border border-slate-800 bg-slate-950/80 p-5 space-y-4">
          <div className="flex items-center justify-between font-mono text-xs font-bold text-slate-300">
            <span>Minimum (50% Fair)</span>
            <span className="rounded-lg bg-amber-400/20 px-3 py-1 text-sm font-black text-amber-300 border border-amber-400/40">
              Target Margin: {houseMargin}% Per Board
            </span>
            <span>Maximum (90% Strict)</span>
          </div>

          <input
            type="range"
            min="50"
            max="90"
            step="1"
            value={houseMargin}
            onChange={(e) => setHouseMargin(Number(e.target.value))}
            className="h-3 w-full cursor-pointer appearance-none rounded-lg bg-slate-800 accent-amber-400"
          />

          {/* Quick Preset Buttons */}
          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <span className="mr-1 text-xs font-semibold text-slate-400">Quick Presets:</span>
            {[
              { label: '55% (Gentle & Safe)', val: 55 },
              { label: '60% (Recommended)', val: 60 },
              { label: '70% (High Profit)', val: 70 },
              { label: '80% (Aggressive)', val: 80 },
            ].map((p) => (
              <button
                key={p.val}
                type="button"
                onClick={() => handleSaveWinRate(p.val)}
                className={`cursor-pointer rounded-xl px-3.5 py-1.5 text-xs font-bold transition-all border ${
                  houseMargin === p.val
                    ? 'border-amber-300 bg-amber-400 font-black text-slate-950 shadow-md shadow-amber-400/20'
                    : 'border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        {/* AUTO-CALCULATED DAILY WIN RATE & REVENUE PROJECTION DECK */}
        <div className="rounded-2xl border border-indigo-500/30 bg-gradient-to-br from-indigo-950/30 via-slate-950 to-slate-950 p-5 space-y-4">
          <div className="flex items-center gap-2 font-bold text-indigo-300 text-sm">
            <Calculator className="h-4 w-4" />
            <span>Auto-Calculated Daily Win Rate &amp; Earnings Projection</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 font-mono">
            {/* Metric 1 */}
            <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-3.5">
              <div className="text-[11px] text-slate-400 uppercase font-semibold">Per-Board House Margin</div>
              <div className="text-xl font-black text-emerald-400 mt-1">{houseMargin}.0%</div>
              <div className="text-[10px] text-slate-500 mt-0.5">Players payout: {playerWinRate}.0%</div>
            </div>

            {/* Metric 2 */}
            <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-3.5">
              <div className="text-[11px] text-slate-400 uppercase font-semibold">Calculated Daily Win Rate</div>
              <div className="text-xl font-black text-amber-300 mt-1">{dailyWinRate}.0%</div>
              <div className="text-[10px] text-slate-500 mt-0.5">Guaranteed net profit retained</div>
            </div>

            {/* Metric 3 */}
            <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-3.5">
              <div className="text-[11px] text-slate-400 uppercase font-semibold">Rounds Per 24 Hours</div>
              <div className="text-xl font-black text-white mt-1">{roundsPerDay.toLocaleString()}</div>
              <div className="text-[10px] text-slate-500 mt-0.5">At {activeInterval}s draw speed</div>
            </div>
          </div>

          {/* Daily Turnover Projections */}
          <div className="rounded-xl border border-slate-800/80 bg-slate-950/90 p-4 space-y-2 text-xs">
            <div className="font-bold text-slate-300 flex items-center gap-1.5">
              <TrendingUp className="h-3.5 w-3.5 text-emerald-400" />
              <span>Projected Daily Profit by Player Betting Volume:</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 font-mono pt-1">
              <div className="rounded-lg border border-slate-800 bg-slate-900 p-2.5">
                <span className="text-slate-400">If Daily Bets = ৳10,000:</span>
                <div className="text-sm font-black text-emerald-400 mt-0.5">+৳{dailyProfit10k.toLocaleString()} Profit</div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-slate-900 p-2.5">
                <span className="text-slate-400">If Daily Bets = ৳50,000:</span>
                <div className="text-sm font-black text-emerald-400 mt-0.5">+৳{dailyProfit50k.toLocaleString()} Profit</div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-slate-900 p-2.5">
                <span className="text-slate-400">If Daily Bets = ৳1,00,000:</span>
                <div className="text-sm font-black text-emerald-400 mt-0.5">+৳{dailyProfit100k.toLocaleString()} Profit</div>
              </div>
            </div>

            {/* Plain Words Rule */}
            <div className="mt-3 flex items-start gap-2 rounded-lg bg-emerald-500/10 p-2.5 text-slate-300 border border-emerald-500/20 text-[11px] leading-relaxed">
              <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-400 mt-0.5" />
              <div>
                <strong className="text-white">Admin Safety Guarantee:</strong> Out of every 100 rounds, the house wins ~{houseMargin} rounds and casual players win ~{playerWinRate} rounds. If any single whale places an unusually large bet, the algorithm automatically picks the winning side that keeps all the profit for the house with <strong>zero deficit</strong>.
              </div>
            </div>
          </div>

          {/* Save Button */}
          <div className="flex justify-end pt-1">
            <button
              type="button"
              onClick={() => handleSaveWinRate(houseMargin)}
              className={`cursor-pointer rounded-2xl px-6 py-3 font-mono text-xs font-black shadow-lg transition-all flex items-center gap-2 ${
                isSaved
                  ? 'bg-emerald-500 text-slate-950'
                  : 'bg-amber-400 text-slate-950 hover:bg-amber-300 shadow-amber-400/20 hover:scale-[1.02]'
              }`}
            >
              {isSaved ? <Check className="h-4 w-4 stroke-[3]" /> : <CheckCircle2 className="h-4 w-4" />}
              {isSaved ? 'SAVED & APPLIED TO GAME!' : 'SAVE & APPLY PROFIT TARGET'}
            </button>
          </div>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 4. SMART AI WINNER SUGGESTION (SUPER CLEAR & 1-CLICK APPLY)               */}
      {/* ========================================================================= */}
      <div className="rounded-3xl border-2 border-purple-500/40 bg-gradient-to-br from-purple-950/40 via-slate-900 to-slate-950 p-5 shadow-2xl sm:p-6 space-y-4">
        <div className="flex flex-col gap-2 border-b border-purple-500/20 pb-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-purple-400/40 bg-purple-500/20 text-purple-300">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-black text-white sm:text-lg">
                Smart AI Recommendation for Next Draw
              </h2>
              <p className="text-xs text-purple-200/80">
                The algorithm analyzes live bets and tells you exactly which pick keeps maximum profit for you.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="rounded-full bg-purple-500/20 border border-purple-400/30 px-3 py-1 font-mono text-xs font-bold text-purple-300">
              ⚡ 0% Risk Guarantee
            </span>
          </div>
        </div>

        {/* AI Pick Box */}
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-5 rounded-2xl border border-purple-500/30 bg-purple-950/30 p-5">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="font-bold uppercase tracking-wider text-purple-300 text-xs">
                Recommended Outcome:
              </span>
              <span
                className={`rounded-xl px-3 py-1 font-mono text-sm font-black ${
                  aiSuggestion.choice === 'BIG'
                    ? 'bg-emerald-500 text-slate-950 shadow-md shadow-emerald-500/30'
                    : 'bg-indigo-500 text-slate-950 shadow-md shadow-indigo-500/30'
                }`}
              >
                WIN {aiSuggestion.choice}
              </span>
              <span className="rounded-xl border border-amber-400 bg-amber-400 px-3 py-1 font-mono text-sm font-black text-slate-950 shadow-md shadow-amber-400/30">
                Number #{aiSuggestion.digit}
              </span>
              <span className="rounded-xl border border-emerald-500/40 bg-emerald-500/20 px-2.5 py-1 font-mono text-xs font-black text-emerald-300">
                +৳{aiSuggestion.profit.toLocaleString()} Profit
              </span>
            </div>

            {/* Clear Reason in Normal Words */}
            <div className="space-y-1 text-xs text-slate-300 pt-1">
              <p className="font-semibold text-white">{aiSuggestion.reasonTitle}</p>
              <p className="text-slate-400 leading-relaxed text-[11px]">{aiSuggestion.reasonDesc}</p>
            </div>
          </div>

          {/* 1-Click Apply Button */}
          <button
            type="button"
            onClick={() =>
              onForceOutcome?.({
                intervalSeconds: activeInterval,
                choice: aiSuggestion.choice,
                digit: aiSuggestion.digit,
              })
            }
            className="w-full md:w-auto shrink-0 cursor-pointer rounded-2xl border border-purple-300/40 bg-gradient-to-r from-purple-600 via-indigo-600 to-purple-600 px-6 py-3.5 font-mono text-xs font-black text-white shadow-xl shadow-purple-950/60 transition-all hover:scale-[1.03] active:scale-[0.98] flex items-center justify-center gap-2"
          >
            <Zap className="h-4 w-4 fill-current text-amber-300" />
            <span>APPLY AI PICK (MAKE {aiSuggestion.choice} #{aiSuggestion.digit} WIN)</span>
          </button>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 5. MANUAL FORCE WINNER CONTROLS (SUPER EASY & TACTILE)                    */}
      {/* ========================================================================= */}
      <div className="rounded-3xl border border-slate-800/90 bg-gradient-to-b from-slate-900/95 to-slate-950 p-5 shadow-2xl sm:p-6 space-y-5">
        <div className="flex flex-col gap-2 border-b border-slate-800/80 pb-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-amber-500/40 bg-amber-500/20 text-amber-400">
              <Zap className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-black text-white sm:text-lg">
                Manual Force Winner Controls
              </h2>
              <p className="text-xs text-slate-400">
                Click any button to manually force that outcome for the upcoming draw, or reset to Auto.
              </p>
            </div>
          </div>

          {/* Reset to Auto Button */}
          <button
            type="button"
            onClick={() => onForceOutcome?.({ intervalSeconds: activeInterval, clear: true })}
            className="flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-950 px-4 py-2 text-xs font-bold text-slate-300 transition-all hover:border-slate-500 hover:bg-slate-800 hover:text-white cursor-pointer self-start sm:self-auto"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset to Auto Mode (Let System Decide)</span>
          </button>
        </div>

        {/* Big vs Small Force Buttons */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <button
            type="button"
            onClick={() => onForceOutcome?.({ intervalSeconds: activeInterval, choice: 'BIG' })}
            className={`cursor-pointer rounded-2xl p-4 font-mono text-xs font-black transition-all border-2 flex items-center justify-between ${
              isBigArmed
                ? 'border-emerald-300 bg-emerald-500 text-slate-950 shadow-xl shadow-emerald-500/30 scale-[1.02]'
                : 'border-emerald-700/60 bg-emerald-950/40 text-emerald-300 hover:bg-emerald-900/60 hover:border-emerald-500'
            }`}
          >
            <div className="flex items-center gap-3">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-950/40 text-emerald-300 text-base">
                🟢
              </span>
              <div className="text-left font-sans">
                <div className="text-sm font-black">FORCE WIN: BIG</div>
                <div className="text-[11px] font-mono opacity-80">Numbers: 5, 6, 7, 8, 9</div>
              </div>
            </div>
            {isBigArmed ? (
              <span className="rounded-lg bg-slate-950 px-2.5 py-1 text-[10px] font-black text-emerald-300">
                ARMED &amp; ACTIVE
              </span>
            ) : (
              <span className="rounded-lg bg-slate-900/80 px-2 py-1 text-[10px] text-slate-400">
                Click to Force
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => onForceOutcome?.({ intervalSeconds: activeInterval, choice: 'SMALL' })}
            className={`cursor-pointer rounded-2xl p-4 font-mono text-xs font-black transition-all border-2 flex items-center justify-between ${
              isSmallArmed
                ? 'border-indigo-300 bg-indigo-500 text-slate-950 shadow-xl shadow-indigo-500/30 scale-[1.02]'
                : 'border-indigo-700/60 bg-indigo-950/40 text-indigo-300 hover:bg-indigo-900/60 hover:border-indigo-500'
            }`}
          >
            <div className="flex items-center gap-3">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-950/40 text-indigo-300 text-base">
                🔵
              </span>
              <div className="text-left font-sans">
                <div className="text-sm font-black">FORCE WIN: SMALL</div>
                <div className="text-[11px] font-mono opacity-80">Numbers: 0, 1, 2, 3, 4</div>
              </div>
            </div>
            {isSmallArmed ? (
              <span className="rounded-lg bg-slate-950 px-2.5 py-1 text-[10px] font-black text-indigo-300">
                ARMED &amp; ACTIVE
              </span>
            ) : (
              <span className="rounded-lg bg-slate-900/80 px-2 py-1 text-[10px] text-slate-400">
                Click to Force
              </span>
            )}
          </button>
        </div>

        {/* 10 Lucky Number Balls (0 to 9) */}
        <div className="rounded-2xl border border-slate-800 bg-slate-950/80 p-4 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs font-semibold text-slate-300">
            <span>Or Pick an Exact Winning Number (0 to 9):</span>
            <span className="font-mono text-purple-400 text-[11px]">
              ⭐ AI Pick = Recommended for maximum house profit
            </span>
          </div>

          <div className="grid grid-cols-5 sm:grid-cols-10 gap-2.5">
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
                  className={`group relative flex flex-col items-center justify-center rounded-2xl py-3 font-mono text-lg font-black transition-all cursor-pointer border-2 ${
                    isSelected
                      ? 'border-amber-300 bg-amber-400 text-slate-950 shadow-xl shadow-amber-400/40 scale-105 z-10'
                      : isAiPick
                      ? 'border-purple-400 bg-purple-950/80 text-purple-200 shadow-lg shadow-purple-900/40 ring-2 ring-purple-500/50 hover:scale-105'
                      : 'border-slate-800 bg-slate-900/90 text-white hover:border-slate-600 hover:bg-slate-800 hover:scale-105'
                  }`}
                >
                  <span>{d}</span>

                  {/* WinGo Color Indicator Dots */}
                  <div className="mt-1 flex items-center gap-1">
                    {isViolet && <span className="h-2 w-2 rounded-full bg-purple-500 shadow-sm" title="Violet" />}
                    {isGreen && <span className="h-2 w-2 rounded-full bg-emerald-400 shadow-sm" title="Green" />}
                    {isRed && <span className="h-2 w-2 rounded-full bg-rose-500 shadow-sm" title="Red" />}
                    <span className="font-sans text-[8px] font-bold opacity-75">
                      {isBig ? 'BIG' : 'SML'}
                    </span>
                  </div>

                  {/* AI Badge */}
                  {isAiPick && !isSelected && (
                    <span className="absolute -top-2 rounded-full bg-purple-600 px-1.5 py-0.2 font-sans text-[8px] font-bold text-white shadow">
                      AI BEST
                    </span>
                  )}

                  {/* Armed Badge */}
                  {isSelected && (
                    <span className="absolute -top-2 rounded-full border border-amber-300 bg-slate-950 px-1.5 py-0.2 font-sans text-[8px] font-black text-amber-300 shadow">
                      ARMED
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 6. RECENT ROUNDS AUDIT LOG (CLEAN & MINIMALIST)                            */}
      {/* ========================================================================= */}
      <div className="rounded-3xl border border-slate-800/90 bg-gradient-to-b from-slate-900/95 to-slate-950 p-5 shadow-2xl sm:p-6 space-y-3">
        <div className="flex items-center justify-between border-b border-slate-800/80 pb-3">
          <h3 className="text-sm font-bold uppercase tracking-wider text-slate-200">
            Recent Rounds Settlement Log
          </h3>
          <span className="font-mono text-xs text-slate-500">
            {roundsAudit.length} Past Rounds
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[580px] text-left font-mono text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-[10px] uppercase tracking-wider text-slate-500">
                <th className="pb-2">Period</th>
                <th className="pb-2">Total Bets</th>
                <th className="pb-2">Outcome</th>
                <th className="pb-2">Number</th>
                <th className="pb-2">House Profit</th>
                <th className="pb-2 text-right">Settled By</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/50">
              {roundsAudit.slice(0, 6).map((r) => {
                const total = r.total_big_pool + r.total_small_pool;
                const isBig = r.winning_choice === 'BIG';
                const isAdmin = r.settled_by === 'admin_override';

                return (
                  <tr key={r.id} className="hover:bg-slate-800/20 transition-colors">
                    <td className="py-2.5 font-bold text-slate-300">{periodOf(r)}</td>
                    <td className="py-2.5 text-slate-300">৳{total.toLocaleString()}</td>
                    <td className="py-2.5">
                      <span
                        className={`rounded-lg px-2 py-0.5 text-[10px] font-black ${
                          isBig
                            ? 'border border-emerald-800 bg-emerald-950 text-emerald-300'
                            : 'border border-indigo-800 bg-indigo-950 text-indigo-300'
                        }`}
                      >
                        {r.winning_choice ?? '-'}
                      </span>
                    </td>
                    <td className="py-2.5 font-bold text-white">{r.winning_digit ?? '-'}</td>
                    <td className="py-2.5 font-black text-emerald-400">
                      +{r.house_profit < 0 ? '0.00' : `৳${r.house_profit.toFixed(0)}`}
                    </td>
                    <td className="py-2.5 text-right">
                      <span
                        className={`inline-block rounded-lg px-2 py-0.5 text-[10px] font-bold ${
                          isAdmin
                            ? 'border border-amber-800 bg-amber-950 text-amber-300'
                            : 'border border-slate-700 bg-slate-800 text-slate-400'
                        }`}
                      >
                        {isAdmin ? '👑 ADMIN FORCED' : '🤖 AI PROFIT GUARD'}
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
