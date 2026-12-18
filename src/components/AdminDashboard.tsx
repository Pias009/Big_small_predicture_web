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
  TrendingUp,
  Bot,
  Clock,
  CheckCircle2,
  ChevronRight,
  Pause,
  Play,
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
import type { PreviousRoundResult } from '../live/client';
import { periodOf, type BallColor } from '../engine/wingo';
import { DEFAULT_HOUSE_RISK_SETTINGS } from '../engine/houseRiskEngine';
import { tk } from '../admin/ui';
import { SharedTableControls, type SharedTableProps } from './SharedTableControls';

interface AdminDashboardProps {
  activeInterval: IntervalSeconds;
  onSelectInterval?: (interval: IntervalSeconds) => void;
  currentRound?: Round;
  settings: GameSettings;
  stats: PlatformStats;
  liveFeed?: AdminLiveFeedPayload;
  liveBoard?: LiveBoard | null;
  previousRound?: PreviousRoundResult | null;
  roundsAudit: Round[];
  activeOverride?: { choice: Choice | 'GREEN' | 'RED' | 'VIOLET' | null; digit: number | null; color?: 'GREEN' | 'RED' | 'VIOLET' | null } | null;
  onUpdateSettings: (newSettings: Partial<GameSettings>) => void;
  onTogglePause?: () => void;
  onForceOutcome?: (payload: {
    intervalSeconds: IntervalSeconds;
    choice?: Choice | 'GREEN' | 'RED' | 'VIOLET' | null;
    digit?: number | null;
    color?: 'GREEN' | 'RED' | 'VIOLET' | null;
    clear?: boolean;
  }) => void;
  sharedTable?: SharedTableProps;
}

const INTERVALS_LIST: { id: IntervalSeconds; label: string }[] = [
  { id: 30, label: '30s' },
  { id: 60, label: '1m' },
  { id: 180, label: '3m' },
  { id: 300, label: '5m' },
];

export const WINGO_NUMBERS = [
  { digit: 0, isBig: false, colorClass: 'from-rose-500 to-purple-600', ringColor: 'ring-purple-400', colorName: 'Red/Violet', dotBg: 'bg-purple-500' },
  { digit: 1, isBig: false, colorClass: 'from-emerald-500 to-emerald-600', ringColor: 'ring-emerald-400', colorName: 'Green', dotBg: 'bg-emerald-500' },
  { digit: 2, isBig: false, colorClass: 'from-rose-500 to-rose-600', ringColor: 'ring-rose-400', colorName: 'Red', dotBg: 'bg-rose-500' },
  { digit: 3, isBig: false, colorClass: 'from-emerald-500 to-emerald-600', ringColor: 'ring-emerald-400', colorName: 'Green', dotBg: 'bg-emerald-500' },
  { digit: 4, isBig: false, colorClass: 'from-rose-500 to-rose-600', ringColor: 'ring-rose-400', colorName: 'Red', dotBg: 'bg-rose-500' },
  { digit: 5, isBig: true, colorClass: 'from-emerald-500 to-purple-600', ringColor: 'ring-emerald-400', colorName: 'Green/Violet', dotBg: 'bg-purple-500' },
  { digit: 6, isBig: true, colorClass: 'from-rose-500 to-rose-600', ringColor: 'ring-rose-400', colorName: 'Red', dotBg: 'bg-rose-500' },
  { digit: 7, isBig: true, colorClass: 'from-emerald-500 to-emerald-600', ringColor: 'ring-emerald-400', colorName: 'Green', dotBg: 'bg-emerald-500' },
  { digit: 8, isBig: true, colorClass: 'from-rose-500 to-rose-600', ringColor: 'ring-rose-400', colorName: 'Red', dotBg: 'bg-rose-500' },
  { digit: 9, isBig: true, colorClass: 'from-emerald-500 to-emerald-600', ringColor: 'ring-emerald-400', colorName: 'Green', dotBg: 'bg-emerald-500' },
];

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  activeInterval,
  onSelectInterval,
  currentRound,
  settings,
  stats,
  liveFeed,
  liveBoard,
  previousRound,
  roundsAudit,
  activeOverride,
  onUpdateSettings,
  onTogglePause,
  onForceOutcome,
  sharedTable,
}) => {
  // ---------------------------------------------------------------------------
  // 1. POOLS & EXPOSURE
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

  const armedDigit = currentArmedOverride?.digit;
  const armedChoice = currentArmedOverride?.choice;
  const armedColor = (currentArmedOverride as any)?.color;

  const isBigArmed = armedChoice === 'BIG' && (armedDigit === null || armedDigit === undefined);
  const isSmallArmed = armedChoice === 'SMALL' && (armedDigit === null || armedDigit === undefined);
  const isGreenArmed = (armedChoice === 'GREEN' || armedColor === 'GREEN') && (armedDigit === null || armedDigit === undefined);
  const isVioletArmed = (armedChoice === 'VIOLET' || armedColor === 'VIOLET') && (armedDigit === null || armedDigit === undefined);
  const isRedArmed = (armedChoice === 'RED' || armedColor === 'RED') && (armedDigit === null || armedDigit === undefined);

  // Active states (armed directly OR via exact winning number belonging to that side/color)
  const isBigActive = isBigArmed || (armedDigit !== null && armedDigit !== undefined && armedDigit >= 5);
  const isSmallActive = isSmallArmed || (armedDigit !== null && armedDigit !== undefined && armedDigit < 5);

  const isGreenActive = isGreenArmed || (armedDigit !== null && armedDigit !== undefined && [1, 3, 5, 7, 9].includes(armedDigit));
  const isVioletActive = isVioletArmed || (armedDigit !== null && armedDigit !== undefined && [0, 5].includes(armedDigit));
  const isRedActive = isRedArmed || (armedDigit !== null && armedDigit !== undefined && [0, 2, 4, 6, 8].includes(armedDigit));

  const isAnyArmed = currentArmedOverride != null && ((armedDigit !== null && armedDigit !== undefined) || armedChoice != null || armedColor != null);

  // ---------------------------------------------------------------------------
  // 3. HOUSE MARGIN / WIN RATE (AUTO DAILY CALCULATION)
  // ---------------------------------------------------------------------------
  const currentTargetMargin = settings.houseRisk?.targetHouseMarginPercent ?? DEFAULT_HOUSE_RISK_SETTINGS.targetHouseMarginPercent;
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
      minHouseMarginPercent: Math.max(10, rate - 10),
      maxHouseMarginPercent: Math.min(90, rate + 10),
    };
    onUpdateSettings({ houseRisk: updatedRisk });
    setIsSaved(true);
    setTimeout(() => setIsSaved(false), 2000);
  };

  const roundsPerDay = Math.floor(86400 / activeInterval);
  const playerWinRate = 100 - houseMargin;
  const profitAt50k = Math.round(50000 * (houseMargin / 100));
  const profitAt100k = Math.round(100000 * (houseMargin / 100));

  // ---------------------------------------------------------------------------
  // 4. CLEAN AI SUGGESTION
  // ---------------------------------------------------------------------------
  const aiSuggestion = useMemo(() => {
    if (liveFeed?.algoSuggestion) {
      const isBig = liveFeed.algoSuggestion.choice === 'BIG';
      const profit = Math.max(0, liveFeed.algoSuggestion.maxProfit);
      return {
        choice: liveFeed.algoSuggestion.choice,
        digit: liveFeed.algoSuggestion.digit,
        profit,
        metric: `Spread Capture: +৳${profit.toLocaleString()}`,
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
      metric: `Spread Capture: +৳${maxProfit.toLocaleString()}`,
    };
  }, [liveFeed, liabilityBig, liabilitySmall, projProfitBig, projProfitSmall]);

  const remainingSeconds = currentRound?.remaining_seconds ?? activeInterval;
  const isLocked = remainingSeconds <= 5;
  const currentPeriodStr = currentRound ? periodOf(currentRound) : `${activeInterval}s`;
  const runningBoardId = liveBoard?.roundId || currentRound?.id || currentPeriodStr;
  const countdownPct = Math.max(0, Math.min(100, Math.round((remainingSeconds / activeInterval) * 100)));
  const prevWinNumMeta =
    previousRound && previousRound.digit >= 0 && previousRound.digit <= 9 ? WINGO_NUMBERS[previousRound.digit] : null;
  const prevPeriodStr = previousRound ? periodOf({ interval_seconds: previousRound.interval, starts_at: new Date(previousRound.startMs).toISOString() }) : null;
  const colorPillStyle: Record<BallColor, string> = {
    green: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
    red: 'border-rose-500/40 bg-rose-500/15 text-rose-300',
    violet: 'border-purple-500/40 bg-purple-500/15 text-purple-300',
  };

  return (
    <div className="space-y-4 font-sans text-slate-100">
      {/* ========================================================================= */}
      {/* 1. TOP COCKPIT COMMAND BAR                                                */}
      {/* ========================================================================= */}
      <div className="flex flex-col gap-3 rounded-2xl border border-white/[0.08] bg-slate-950/80 p-3.5 backdrop-blur-md shadow-xl sm:flex-row sm:items-center sm:justify-between">
        {/* Left: Table Switcher & Round Period */}
        <div className="flex flex-wrap items-center gap-2.5">
          {onSelectInterval && (
            <div className="flex items-center rounded-xl bg-slate-900/90 p-1 border border-white/[0.06]">
              {INTERVALS_LIST.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onSelectInterval(tab.id)}
                  className={`cursor-pointer rounded-lg px-3 py-1 text-xs font-mono font-bold transition-all ${
                    activeInterval === tab.id
                      ? 'bg-amber-400 text-slate-950 shadow-sm font-black'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          )}

          <div className="flex items-center gap-2 font-mono text-xs text-slate-300">
            <span className="text-slate-500">PERIOD:</span>
            <span className="font-bold text-white bg-slate-900 border border-white/[0.06] px-2.5 py-1 rounded-lg">
              #{currentPeriodStr}
            </span>
          </div>
        </div>

        {/* Right: Live Timer, Armed Mode & Bots */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Live Timer Pill */}
          <div
            className={`flex items-center gap-2 rounded-xl px-3 py-1 font-mono text-xs font-bold border transition-colors ${
              isLocked
                ? 'border-rose-500/40 bg-rose-950/40 text-rose-300 animate-pulse'
                : 'border-emerald-500/40 bg-emerald-950/30 text-emerald-300'
            }`}
          >
            <Clock className="h-3.5 w-3.5" />
            <span>{isLocked ? 'LOCKED' : 'LIVE'}: {remainingSeconds}s</span>
          </div>

          {/* Mode Pill */}
          {currentArmedOverride ? (
            <div className="flex items-center gap-1.5 rounded-xl border border-amber-400/50 bg-amber-400 px-3 py-1 text-xs font-black font-mono text-slate-950 shadow-sm">
              <Zap className="h-3.5 w-3.5 fill-current" />
              <span>
                OVERRIDE:{' '}
                {currentArmedOverride.digit !== null && currentArmedOverride.digit !== undefined
                  ? `#${currentArmedOverride.digit} (${currentArmedOverride.digit >= 5 ? 'BIG' : 'SML'})`
                  : currentArmedOverride.choice}
              </span>
            </div>
          ) : (
            <div className="flex items-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-950/20 px-3 py-1 text-xs font-mono font-bold text-emerald-400">
              <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
              <span>AUTO YIELD ({houseMargin}%)</span>
            </div>
          )}

          {/* Live Table Pause Toggle (clockMode) or Market Bots Toggle (local mode) */}
          {sharedTable ? (
            <button
              type="button"
              onClick={() => onTogglePause?.()}
              className={`flex items-center gap-1.5 rounded-xl border px-2.5 py-1 font-mono text-xs font-bold cursor-pointer transition-colors ${
                sharedTable.settings?.paused?.[activeInterval]
                  ? 'border-rose-500/60 bg-rose-950/60 text-rose-300'
                  : 'border-emerald-500/40 bg-emerald-950/20 text-emerald-300'
              }`}
            >
              {sharedTable.settings?.paused?.[activeInterval] ? (
                <Play className="h-3.5 w-3.5" />
              ) : (
                <Pause className="h-3.5 w-3.5" />
              )}
              <span>{sharedTable.settings?.paused?.[activeInterval] ? 'PAUSED · RESUME' : 'TABLE: OPEN'}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onUpdateSettings({ marketBotsEnabled: !settings.marketBotsEnabled })}
              className={`flex items-center gap-1.5 rounded-xl border px-2.5 py-1 font-mono text-xs font-bold cursor-pointer transition-colors ${
                settings.marketBotsEnabled
                  ? 'border-emerald-500/40 bg-emerald-950/20 text-emerald-300'
                  : 'border-slate-800 bg-slate-900 text-slate-500'
              }`}
            >
              <Bot className="h-3.5 w-3.5" />
              <span>BOTS: {settings.marketBotsEnabled ? 'ON' : 'OFF'}</span>
            </button>
          )}
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 1B. LIVE RUNNING BOARD + PREVIOUS BOARD WINNING RESULT (PUSH SECTION)     */}
      {/* ========================================================================= */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        {/* Running Game Board & Counting Number */}
        <div className="rounded-2xl border border-amber-500/25 bg-slate-950/85 p-3.5 sm:p-4 backdrop-blur-md shadow-lg space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-400 animate-pulse" />
              <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-slate-300">
                Running Game Board ({activeInterval}s)
              </span>
            </div>
            <span className="rounded-md border border-emerald-500/30 bg-emerald-950/40 px-2 py-0.5 font-mono text-[10px] font-bold text-emerald-300">
              LIVE UPDATE
            </span>
          </div>

          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[10px] font-mono uppercase text-slate-500">Current Board ID</div>
              <div className="text-lg sm:text-xl font-black font-mono text-white tracking-tight truncate">
                #{currentPeriodStr}
              </div>
              <div className="text-[11px] font-mono text-slate-400 truncate">ID: {runningBoardId}</div>
            </div>

            <div
              className={`shrink-0 flex flex-col items-center justify-center rounded-xl border px-4 py-2 font-mono min-w-[92px] ${
                isLocked
                  ? 'border-rose-500/60 bg-rose-950/50 text-rose-300 animate-pulse'
                  : 'border-amber-400/40 bg-amber-400/10 text-amber-300'
              }`}
            >
              <span className="text-[9px] font-bold uppercase tracking-widest opacity-80">
                {isLocked ? 'Locked' : 'Counting'}
              </span>
              <span className="text-2xl sm:text-3xl font-black tabular-nums leading-none mt-0.5">
                {String(remainingSeconds).padStart(2, '0')}s
              </span>
            </div>
          </div>

          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-900 border border-white/[0.05]">
            <div
              className={`h-full transition-all duration-300 ${isLocked ? 'bg-rose-500' : 'bg-gradient-to-r from-emerald-400 to-amber-400'}`}
              style={{ width: `${countdownPct}%` }}
            />
          </div>
        </div>

        {/* Previous Board Winning Result (Side, Color & Number) */}
        <div className="rounded-2xl border border-white/[0.08] bg-slate-950/85 p-3.5 sm:p-4 backdrop-blur-md shadow-lg flex flex-col justify-between gap-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Trophy className="h-4 w-4 text-amber-400" />
              <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-slate-300">
                Previous Board Winning Result
              </span>
            </div>
            {previousRound ? (
              <span
                className={`rounded-md px-2 py-0.5 font-mono text-[10px] font-bold border ${
                  previousRound.settledBy === 'admin_override'
                    ? 'border-amber-400/40 bg-amber-400/15 text-amber-300'
                    : 'border-slate-700 bg-slate-900 text-slate-300'
                }`}
              >
                {previousRound.settledBy === 'admin_override' ? 'MANUAL PUSH' : 'AUTO-AI'}
              </span>
            ) : null}
          </div>

          {previousRound && prevWinNumMeta ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-gradient-to-br ${prevWinNumMeta.colorClass} text-white font-mono text-2xl font-black shadow-lg ring-2 ring-white/20`}
                  title={`Winning Number ${previousRound.digit}`}
                >
                  {previousRound.digit}
                </div>
                <div className="min-w-0 font-mono">
                  <div className="text-xs font-bold text-white truncate">
                    #{prevPeriodStr}{' '}
                    <span className="text-[10px] font-normal text-slate-400">({previousRound.roundId})</span>
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    <span
                      className={`rounded-md px-2 py-0.5 text-[11px] font-black border ${
                        previousRound.side === 'BIG'
                          ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-300'
                          : 'border-indigo-400/50 bg-indigo-500/20 text-indigo-300'
                      }`}
                    >
                      SIDE: {previousRound.side}
                    </span>
                    {previousRound.colors.map((c) => (
                      <span key={c} className={`rounded-md px-2 py-0.5 text-[11px] font-bold uppercase border ${colorPillStyle[c]}`}>
                        {c}
                      </span>
                    ))}
                    <span className="rounded-md border border-amber-400/40 bg-amber-400/15 px-2 py-0.5 text-[11px] font-black text-amber-300">
                      NO: #{previousRound.digit}
                    </span>
                  </div>
                </div>
              </div>

              <div className="text-right font-mono text-[11px] text-slate-400">
                <div>
                  Pool: <strong className="text-slate-200">৳{previousRound.pool.toLocaleString()}</strong>
                </div>
                <div>
                  Paid: <strong className="text-emerald-400">৳{previousRound.paidOut.toLocaleString()}</strong>
                  {previousRound.winners > 0 ? ` (${previousRound.winners}w)` : ''}
                </div>
              </div>
            </div>
          ) : (
            <div className="text-xs font-mono text-slate-500 py-3">Waiting for previous board data…</div>
          )}
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 2. SEPARATED PROFIT METRICS: LIVE BOARD vs DAILY vs MONTHLY               */}
      {/* ========================================================================= */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/20 px-4 py-2.5 flex items-center justify-between font-mono shadow-sm">
          <div className="flex items-center gap-2">
            <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
            <span className="text-[11px] font-bold text-emerald-300 uppercase">Live Board Running Profit</span>
          </div>
          <span className="text-sm font-black text-emerald-400">
            +{tk(aiSuggestion.profit || stats.liveBoardRunningProfit || 0)}
          </span>
        </div>

        <div className="rounded-xl border border-amber-500/30 bg-amber-950/20 px-4 py-2.5 flex items-center justify-between font-mono shadow-sm">
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-bold text-amber-300 uppercase">Today's House Profit</span>
          </div>
          <span className="text-sm font-black text-amber-300">
            {stats.dailyHouseProfit !== undefined && stats.dailyHouseProfit < 0 ? '-' : '+'}
            {tk(stats.dailyHouseProfit ?? stats.netAdminProfit, 0)}
          </span>
        </div>

        <div className="rounded-xl border border-sky-500/30 bg-sky-950/20 px-4 py-2.5 flex items-center justify-between font-mono shadow-sm">
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-bold text-sky-300 uppercase">Monthly House Profit</span>
          </div>
          <span className="text-sm font-black text-sky-300">
            {stats.monthlyHouseProfit !== undefined && stats.monthlyHouseProfit < 0 ? '-' : '+'}
            {tk(stats.monthlyHouseProfit ?? stats.netAdminProfit, 0)}
          </span>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 3. MAIN 2-COLUMN GRID: POOL RADAR vs HOUSE YIELD TARGET                   */}
      {/* ========================================================================= */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* LEFT: LIVE POOL & INTERACTIVE WINNER DISPATCH */}
        <div className="rounded-2xl border border-white/[0.08] bg-slate-950/80 p-4 sm:p-5 backdrop-blur-md shadow-lg flex flex-col justify-between space-y-4">
          <div className="flex items-center justify-between border-b border-white/[0.06] pb-3">
            <div className="flex items-center gap-2">
              <Flame className="h-4 w-4 text-amber-400" />
              <span className="text-xs font-mono font-bold uppercase tracking-wider text-slate-300">
                Live Pool &amp; Exposure
              </span>
            </div>
            <div className="flex items-center gap-2 font-mono text-xs">
              {isAnyArmed && (
                <button
                  type="button"
                  onClick={() => onForceOutcome?.({ intervalSeconds: activeInterval, clear: true })}
                  className="flex items-center gap-1 rounded-md border border-rose-500/40 bg-rose-500/10 px-2 py-0.5 text-[10px] font-bold text-rose-300 hover:bg-rose-500/20 transition-all cursor-pointer shadow-sm"
                  title="Clear manual override and restore Auto Draw Mode"
                >
                  <RotateCcw className="h-2.5 w-2.5" />
                  <span>RESET AUTO</span>
                </button>
              )}
              <div>
                <span className="text-slate-400">Total: </span>
                <span className="text-sm font-black text-white">৳{currentPool.toLocaleString()}</span>
              </div>
            </div>
          </div>

          {/* Big vs Small Interactive Force-Win Cards */}
          <div className="grid grid-cols-2 gap-3">
            {/* BIG CARD (CLICK TO FORCE BIG WIN) */}
            <button
              type="button"
              onClick={() => onForceOutcome?.({ intervalSeconds: activeInterval, choice: 'BIG' })}
              className={`group relative rounded-xl p-3.5 text-left transition-all duration-200 cursor-pointer border ${
                isBigActive
                  ? 'border-emerald-400 bg-gradient-to-br from-emerald-950/80 via-emerald-900/40 to-slate-950 ring-2 ring-emerald-500/50 shadow-[0_0_24px_rgba(16,185,129,0.25)]'
                  : 'border-emerald-500/30 bg-gradient-to-br from-emerald-950/20 to-slate-950 hover:border-emerald-400/60 hover:bg-emerald-950/40'
              }`}
              title="Click to force BIG (5-9) to win this round"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-black font-mono text-emerald-400">🟢 BIG (5–9)</span>
                  {isBigArmed && (
                    <span className="rounded bg-emerald-400 px-1.5 py-0.2 text-[9px] font-black text-slate-950 uppercase tracking-wider animate-pulse">
                      ARMED
                    </span>
                  )}
                  {!isBigArmed && armedDigit !== null && armedDigit !== undefined && armedDigit >= 5 && (
                    <span className="rounded bg-emerald-500/20 border border-emerald-400/40 px-1.5 py-0.2 text-[9px] font-black text-emerald-300">
                      #{armedDigit}
                    </span>
                  )}
                </div>
                <span className="font-mono text-[11px] font-bold text-emerald-300 bg-emerald-500/15 px-2 py-0.5 rounded-full border border-emerald-500/30">
                  {bigPct}%
                </span>
              </div>

              <div className="mt-2 flex items-baseline justify-between">
                <div className="text-2xl font-black font-mono text-white">
                  ৳{totalBig.toLocaleString()}
                </div>
                <span className="text-[10px] font-mono text-emerald-400/80 font-bold opacity-80 group-hover:opacity-100 transition-opacity">
                  {isBigActive ? 'ARMED TO WIN' : 'Click to Force Win →'}
                </span>
              </div>

              <div className="mt-2 text-[11px] font-mono border-t border-emerald-500/20 pt-1.5 flex justify-between">
                <span className="text-slate-400">Yield:</span>
                <span className={`font-black ${projProfitBig >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                  {projProfitBig >= 0 ? '+' : ''}৳{Math.round(projProfitBig).toLocaleString()}
                </span>
              </div>
            </button>

            {/* SMALL CARD (CLICK TO FORCE SMALL WIN) */}
            <button
              type="button"
              onClick={() => onForceOutcome?.({ intervalSeconds: activeInterval, choice: 'SMALL' })}
              className={`group relative rounded-xl p-3.5 text-left transition-all duration-200 cursor-pointer border ${
                isSmallActive
                  ? 'border-indigo-400 bg-gradient-to-br from-indigo-950/80 via-indigo-900/40 to-slate-950 ring-2 ring-indigo-500/50 shadow-[0_0_24px_rgba(99,102,241,0.25)]'
                  : 'border-indigo-500/30 bg-gradient-to-br from-indigo-950/20 to-slate-950 hover:border-indigo-400/60 hover:bg-indigo-950/40'
              }`}
              title="Click to force SMALL (0-4) to win this round"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-black font-mono text-indigo-400">🔵 SMALL (0–4)</span>
                  {isSmallArmed && (
                    <span className="rounded bg-indigo-400 px-1.5 py-0.2 text-[9px] font-black text-slate-950 uppercase tracking-wider animate-pulse">
                      ARMED
                    </span>
                  )}
                  {!isSmallArmed && armedDigit !== null && armedDigit !== undefined && armedDigit < 5 && (
                    <span className="rounded bg-indigo-500/20 border border-indigo-400/40 px-1.5 py-0.2 text-[9px] font-black text-indigo-300">
                      #{armedDigit}
                    </span>
                  )}
                </div>
                <span className="font-mono text-[11px] font-bold text-indigo-300 bg-indigo-500/15 px-2 py-0.5 rounded-full border border-indigo-500/30">
                  {smallPct}%
                </span>
              </div>

              <div className="mt-2 flex items-baseline justify-between">
                <div className="text-2xl font-black font-mono text-white">
                  ৳{totalSmall.toLocaleString()}
                </div>
                <span className="text-[10px] font-mono text-indigo-400/80 font-bold opacity-80 group-hover:opacity-100 transition-opacity">
                  {isSmallActive ? 'ARMED TO WIN' : 'Click to Force Win →'}
                </span>
              </div>

              <div className="mt-2 text-[11px] font-mono border-t border-indigo-500/20 pt-1.5 flex justify-between">
                <span className="text-slate-400">Yield:</span>
                <span className={`font-black ${projProfitSmall >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                  {projProfitSmall >= 0 ? '+' : ''}৳{Math.round(projProfitSmall).toLocaleString()}
                </span>
              </div>
            </button>
          </div>

          {/* Visual 2-Tone Ratio Bar */}
          <div className="space-y-1">
            <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-slate-900 border border-white/[0.06]">
              <div style={{ width: `${bigPct}%` }} className="h-full bg-emerald-500 transition-all duration-300" />
              <div style={{ width: `${smallPct}%` }} className="h-full bg-indigo-500 transition-all duration-300" />
            </div>
          </div>

          {/* Colors Breakdown & 1-Click Winner Strip */}
          <div className="grid grid-cols-3 gap-2 border-t border-white/[0.06] pt-3 font-mono text-xs">
            {/* Green Button */}
            <button
              type="button"
              onClick={() => onForceOutcome?.({ intervalSeconds: activeInterval, choice: 'GREEN', color: 'GREEN' })}
              className={`flex items-center justify-between rounded-lg px-2.5 py-2 cursor-pointer transition-all border ${
                isGreenActive
                  ? 'border-emerald-400 bg-emerald-950/70 text-emerald-200 ring-1 ring-emerald-400 shadow-[0_0_12px_rgba(16,185,129,0.3)]'
                  : 'border-white/[0.06] bg-slate-900/80 text-slate-300 hover:border-emerald-500/40 hover:bg-slate-800'
              }`}
              title="Click to force GREEN outcome"
            >
              <div className="flex items-center gap-1.5">
                <span className="text-emerald-400 font-black">🟢 Green</span>
                {isGreenActive && (
                  <span className="rounded bg-emerald-400 px-1 text-[8px] font-black text-slate-950">ARMED</span>
                )}
              </div>
              <span className="text-white font-bold">৳{(liveBoard?.totals?.green ?? 0).toLocaleString()}</span>
            </button>

            {/* Violet Button */}
            <button
              type="button"
              onClick={() => onForceOutcome?.({ intervalSeconds: activeInterval, choice: 'VIOLET', color: 'VIOLET' })}
              className={`flex items-center justify-between rounded-lg px-2.5 py-2 cursor-pointer transition-all border ${
                isVioletActive
                  ? 'border-purple-400 bg-purple-950/70 text-purple-200 ring-1 ring-purple-400 shadow-[0_0_12px_rgba(168,85,247,0.3)]'
                  : 'border-white/[0.06] bg-slate-900/80 text-slate-300 hover:border-purple-500/40 hover:bg-slate-800'
              }`}
              title="Click to force VIOLET outcome (0 or 5)"
            >
              <div className="flex items-center gap-1.5">
                <span className="text-purple-400 font-black">🟣 Violet</span>
                {isVioletActive && (
                  <span className="rounded bg-purple-400 px-1 text-[8px] font-black text-slate-950">ARMED</span>
                )}
              </div>
              <span className="text-white font-bold">৳{(liveBoard?.totals?.violet ?? 0).toLocaleString()}</span>
            </button>

            {/* Red Button */}
            <button
              type="button"
              onClick={() => onForceOutcome?.({ intervalSeconds: activeInterval, choice: 'RED', color: 'RED' })}
              className={`flex items-center justify-between rounded-lg px-2.5 py-2 cursor-pointer transition-all border ${
                isRedActive
                  ? 'border-rose-400 bg-rose-950/70 text-rose-200 ring-1 ring-rose-400 shadow-[0_0_12px_rgba(244,63,94,0.3)]'
                  : 'border-white/[0.06] bg-slate-900/80 text-slate-300 hover:border-rose-500/40 hover:bg-slate-800'
              }`}
              title="Click to force RED outcome"
            >
              <div className="flex items-center gap-1.5">
                <span className="text-rose-400 font-black">🔴 Red</span>
                {isRedActive && (
                  <span className="rounded bg-rose-400 px-1 text-[8px] font-black text-slate-950">ARMED</span>
                )}
              </div>
              <span className="text-white font-bold">৳{(liveBoard?.totals?.red ?? 0).toLocaleString()}</span>
            </button>
          </div>

          {/* Numbers 0–9 Casino Ball Strip */}
          <div className="border-t border-white/[0.06] pt-3 space-y-2">
            <div className="flex items-center justify-between font-mono text-[11px]">
              <div className="flex items-center gap-1.5 text-slate-300 font-bold uppercase tracking-wider">
                <span>🎯 WinGo Numbers (0–9)</span>
                <span className="text-slate-500 text-[10px] lowercase font-normal">(click to force number)</span>
              </div>
              {armedDigit !== null && armedDigit !== undefined && (
                <span className="rounded bg-amber-400/20 border border-amber-400/40 px-2 py-0.5 text-[10px] font-black text-amber-300">
                  Armed: #{armedDigit} ({armedDigit >= 5 ? 'BIG' : 'SMALL'})
                </span>
              )}
            </div>

            <div className="grid grid-cols-5 sm:grid-cols-10 gap-1.5">
              {WINGO_NUMBERS.map((n) => {
                const isSelected = armedDigit === n.digit;
                const isAiPick = aiSuggestion.digit === n.digit;

                return (
                  <button
                    key={n.digit}
                    type="button"
                    onClick={() =>
                      onForceOutcome?.({
                        intervalSeconds: activeInterval,
                        digit: n.digit,
                        choice: n.isBig ? 'BIG' : 'SMALL',
                      })
                    }
                    className={`group relative flex flex-col items-center justify-center rounded-xl py-2 px-1 font-mono transition-all duration-200 cursor-pointer border ${
                      isSelected
                        ? 'border-amber-300 bg-amber-400 text-slate-950 ring-2 ring-amber-300 shadow-[0_0_16px_rgba(251,191,36,0.5)] scale-105 z-10 font-black'
                        : `border-white/[0.08] bg-slate-900/90 text-white hover:border-white/30 hover:scale-105 active:scale-95`
                    }`}
                    title={`Force Number ${n.digit} (${n.colorName} · ${n.isBig ? 'BIG' : 'SMALL'})`}
                  >
                    {/* Authentic WinGo Color Badge Token */}
                    <div
                      className={`flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-br ${n.colorClass} text-white font-black text-sm shadow-sm ${
                        isSelected ? 'ring-2 ring-slate-950' : ''
                      }`}
                    >
                      {n.digit}
                    </div>

                    {/* Subtext: Size Indicator (BIG / SML) */}
                    <div className="mt-1 flex items-center gap-0.5 text-[9px] font-bold opacity-80">
                      <span className={isSelected ? 'text-slate-950 font-black' : n.isBig ? 'text-emerald-400' : 'text-indigo-400'}>
                        {n.isBig ? 'BIG' : 'SML'}
                      </span>
                    </div>

                    {/* AI Recommended Badge */}
                    {isAiPick && !isSelected && (
                      <span className="absolute -top-1.5 rounded-full bg-purple-600 px-1 text-[7px] font-bold text-white shadow">
                        AI
                      </span>
                    )}

                    {/* Armed Badge */}
                    {isSelected && (
                      <span className="absolute -top-1.5 rounded-full bg-slate-950 px-1 text-[7px] font-black text-amber-300 shadow border border-amber-300/40">
                        WIN
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* RIGHT: HOUSE YIELD & DAILY RETENTION ENGINE */}
        <div className="rounded-2xl border border-white/[0.08] bg-slate-950/80 p-4 sm:p-5 backdrop-blur-md shadow-lg flex flex-col justify-between space-y-4">
          <div className="flex items-center justify-between border-b border-white/[0.06] pb-3">
            <div className="flex items-center gap-2">
              <Sliders className="h-4 w-4 text-amber-400" />
              <span className="text-xs font-mono font-bold uppercase tracking-wider text-slate-300">
                House Yield &amp; Retention
              </span>
            </div>
            <div className="flex items-center gap-2">
              <span className="font-mono text-xs text-amber-300 font-black">{houseMargin}% Target</span>
              <button
                type="button"
                onClick={() => handleSaveWinRate(houseMargin)}
                className={`cursor-pointer rounded-lg px-2.5 py-1 font-mono text-[11px] font-black transition-all border flex items-center gap-1 ${
                  isSaved
                    ? 'border-emerald-400 bg-emerald-500 text-slate-950'
                    : 'border-amber-400/50 bg-amber-400/10 text-amber-300 hover:bg-amber-400 hover:text-slate-950'
                }`}
              >
                {isSaved ? <Check className="h-3 w-3 stroke-[3]" /> : null}
                <span>{isSaved ? 'APPLIED' : 'SAVE'}</span>
              </button>
            </div>
          </div>

          {/* Segmented Preset Selector */}
          <div className="space-y-2">
            <div className="grid grid-cols-4 gap-1.5">
              {[35, 50, 60, 70].map((rate) => (
                <button
                  key={rate}
                  type="button"
                  onClick={() => handleSaveWinRate(rate)}
                  className={`cursor-pointer rounded-xl py-2 font-mono text-xs font-bold transition-all border ${
                    houseMargin === rate
                      ? 'border-amber-300 bg-amber-400 font-black text-slate-950 shadow-md'
                      : 'border-white/[0.06] bg-slate-900/90 text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  {rate}%
                </button>
              ))}
            </div>

            {/* Precision Range Slider */}
            <input
              type="range"
              min="15"
              max="85"
              step="1"
              value={houseMargin}
              onChange={(e) => setHouseMargin(Number(e.target.value))}
              className="h-2 w-full cursor-pointer appearance-none rounded-lg bg-slate-900 accent-amber-400 border border-white/[0.06]"
            />
          </div>

          {/* Calculated 3-Metric Data Strip */}
          <div className="grid grid-cols-3 gap-2 font-mono text-xs">
            <div className="rounded-xl border border-white/[0.06] bg-slate-900/80 p-2.5">
              <div className="text-[10px] uppercase font-bold text-slate-400">24h Retention</div>
              <div className="mt-1 text-base font-black text-amber-300">{houseMargin}.0%</div>
              <div className="text-[10px] text-slate-500 mt-0.5">Player: {playerWinRate}%</div>
            </div>

            <div className="rounded-xl border border-white/[0.06] bg-slate-900/80 p-2.5">
              <div className="text-[10px] uppercase font-bold text-slate-400">Rounds / Day</div>
              <div className="mt-1 text-base font-black text-white">{roundsPerDay.toLocaleString()}</div>
              <div className="text-[10px] text-slate-500 mt-0.5">{activeInterval}s speed</div>
            </div>

            <div className="rounded-xl border border-emerald-500/20 bg-emerald-950/20 p-2.5">
              <div className="text-[10px] uppercase font-bold text-emerald-400">Whale Defense</div>
              <div className="mt-1 text-base font-black text-emerald-300">ACTIVE</div>
              <div className="text-[10px] text-emerald-500/80 mt-0.5">0% deficit</div>
            </div>
          </div>

          {/* Quick Turnover Yield Estimation Strip */}
          <div className="rounded-xl border border-white/[0.06] bg-slate-900/90 px-3 py-2 font-mono text-[11px] flex items-center justify-between">
            <span className="text-slate-400">EST. DAILY YIELD:</span>
            <span className="text-slate-300">
              @ ৳50k: <strong className="text-emerald-400">+৳{profitAt50k.toLocaleString()}</strong> · @ 100k: <strong className="text-emerald-400">+৳{profitAt100k.toLocaleString()}</strong>
            </span>
          </div>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 3. AI TARGET DISPATCH DECK                                                 */}
      {/* ========================================================================= */}
      <div className="rounded-2xl border border-white/[0.08] bg-slate-950/80 p-4 sm:p-5 backdrop-blur-md shadow-lg space-y-3">
        {/* Header with 1-Click Reset to Auto */}
        <div className="flex items-center justify-between border-b border-white/[0.06] pb-3">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-purple-400" />
            <span className="text-xs font-mono font-bold uppercase tracking-wider text-slate-300">
              AI Risk-Optimized Recommendation
            </span>
          </div>

          <button
            type="button"
            onClick={() => onForceOutcome?.({ intervalSeconds: activeInterval, clear: true })}
            className="flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-slate-900 px-3 py-1 font-mono text-xs font-bold text-slate-300 hover:border-white/20 hover:text-white cursor-pointer transition-colors"
          >
            <RotateCcw className="h-3 w-3" />
            <span>AUTO DRAW MODE</span>
          </button>
        </div>

        {/* AI TARGET DECK (COMPACT & 1-CLICK) */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 rounded-xl border border-purple-500/30 bg-purple-950/20 p-3 sm:p-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-purple-400/40 bg-purple-500/20 text-purple-300">
              <Zap className="h-4 w-4 text-amber-300" />
            </div>
            <div className="font-mono text-xs">
              <div className="flex items-center gap-2">
                <span className="text-purple-300 font-bold uppercase">Optimal Target:</span>
                <span className={`px-2 py-0.5 rounded font-black text-slate-950 ${aiSuggestion.choice === 'BIG' ? 'bg-emerald-400' : 'bg-indigo-400'}`}>
                  {aiSuggestion.choice}
                </span>
                <span className="px-2 py-0.5 rounded bg-amber-400 font-black text-slate-950">
                  #{aiSuggestion.digit}
                </span>
              </div>
              <div className="text-slate-400 text-[11px] mt-0.5">{aiSuggestion.metric} · 0% Deficit Risk</div>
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
            className="w-full sm:w-auto cursor-pointer rounded-xl border border-purple-400/40 bg-gradient-to-r from-purple-600 to-indigo-600 px-4 py-2 font-mono text-xs font-black text-white shadow-md hover:brightness-110 active:scale-95 transition-all flex items-center justify-center gap-1.5"
          >
            <Zap className="h-3.5 w-3.5 fill-current text-amber-300" />
            <span>APPLY AI TARGET ({aiSuggestion.choice} #{aiSuggestion.digit})</span>
          </button>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 4. RECENT ROUNDS SETTLEMENT LOG (CLEAN LEDGER)                             */}
      {/* ========================================================================= */}
      <div className="rounded-2xl border border-white/[0.08] bg-slate-950/80 p-4 sm:p-5 backdrop-blur-md shadow-lg space-y-2.5">
        <div className="flex items-center justify-between border-b border-white/[0.06] pb-2.5">
          <span className="text-xs font-mono font-bold uppercase tracking-wider text-slate-400">
            Recent Rounds Settlement Ledger
          </span>
          <span className="font-mono text-[11px] text-slate-500">
            {roundsAudit.length} Records Logged
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[500px] text-left font-mono text-xs">
            <thead>
              <tr className="border-b border-white/[0.04] text-[10px] uppercase text-slate-500">
                <th className="pb-2">Period</th>
                <th className="pb-2">Total Bets</th>
                <th className="pb-2">Outcome</th>
                <th className="pb-2">Digit</th>
                <th className="pb-2">House Yield</th>
                <th className="pb-2 text-right">Settled By</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.04]">
              {roundsAudit.slice(0, 5).map((r) => {
                const total = r.total_big_pool + r.total_small_pool;
                const isBig = r.winning_choice === 'BIG';
                const isAdmin = r.settled_by === 'admin_override';

                return (
                  <tr key={r.id} className="hover:bg-white/[0.02]">
                    <td className="py-2 text-slate-300 font-semibold">{periodOf(r)}</td>
                    <td className="py-2 text-slate-400">৳{total.toLocaleString()}</td>
                    <td className="py-2">
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-black ${
                          isBig ? 'bg-emerald-950 text-emerald-300 border border-emerald-800' : 'bg-indigo-950 text-indigo-300 border border-indigo-800'
                        }`}
                      >
                        {r.winning_choice ?? '-'}
                      </span>
                    </td>
                    <td className="py-2 font-bold text-white">{r.winning_digit ?? '-'}</td>
                    <td className={`py-2 font-black ${r.house_profit >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                      {r.house_profit >= 0 ? `+৳${r.house_profit.toFixed(0)}` : `-৳${Math.abs(r.house_profit).toFixed(0)}`}
                    </td>
                    <td className="py-2 text-right">
                      <span
                        className={`inline-block rounded px-2 py-0.5 text-[9px] font-bold ${
                          isAdmin ? 'bg-amber-950 text-amber-300 border border-amber-800' : 'bg-slate-900 text-slate-400 border border-white/[0.06]'
                        }`}
                      >
                        {isAdmin ? 'MANUAL' : 'AUTO-AI'}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {sharedTable && <SharedTableControls activeInterval={activeInterval} {...sharedTable} />}
    </div>
  );
};
