import React, { useState, useEffect, useMemo } from 'react';
import {
  Zap,
  Sparkles,
  Sliders,
  CheckCircle2,
  RotateCcw,
  TrendingUp,
  ShieldCheck,
  Percent,
  Check,
  Flame,
} from 'lucide-react';
import type {
  Choice,
  IntervalSeconds,
  GameSettings,
  HouseRiskSettings,
  AdminLiveFeedPayload,
} from '../types/game';
import { DEFAULT_HOUSE_RISK_SETTINGS } from '../engine/houseRiskEngine';

interface SimpleGameControlCenterProps {
  activeInterval: IntervalSeconds;
  settings: GameSettings;
  liveFeed?: AdminLiveFeedPayload;
  activeOverride?: { choice: Choice | null; digit: number | null } | null;
  onUpdateSettings: (newSettings: Partial<GameSettings>) => void;
  onForceOutcome?: (payload: {
    intervalSeconds: IntervalSeconds;
    choice?: Choice | null;
    digit?: number | null;
    clear?: boolean;
  }) => void;
  currentPool: number;
  liabilityBig: number;
  liabilitySmall: number;
  projProfitBig: number;
  projProfitSmall: number;
  totalVolume?: number;
}

export const SimpleGameControlCenter: React.FC<SimpleGameControlCenterProps> = ({
  activeInterval,
  settings,
  liveFeed,
  activeOverride,
  onUpdateSettings,
  onForceOutcome,
  currentPool,
  liabilityBig,
  liabilitySmall,
  projProfitBig,
  projProfitSmall,
  totalVolume = 0,
}) => {
  // Current target house margin (defaults to 60% if not set)
  const currentMargin = settings.houseRisk?.targetHouseMarginPercent ?? 60;
  const [boardWinRate, setBoardWinRate] = useState<number>(currentMargin);
  const [isSaved, setIsSaved] = useState<boolean>(false);

  useEffect(() => {
    if (settings.houseRisk?.targetHouseMarginPercent !== undefined) {
      setBoardWinRate(settings.houseRisk.targetHouseMarginPercent);
    }
  }, [settings.houseRisk?.targetHouseMarginPercent]);

  // Handle saving the customized per-board win rate
  const handleSaveWinRate = (newRate: number) => {
    setBoardWinRate(newRate);
    const existing = settings.houseRisk ?? DEFAULT_HOUSE_RISK_SETTINGS;
    const updatedRisk: HouseRiskSettings = {
      ...existing,
      targetHouseMarginPercent: newRate,
      minHouseMarginPercent: Math.max(40, newRate - 5),
      maxHouseMarginPercent: Math.min(95, newRate + 5),
    };
    onUpdateSettings({ houseRisk: updatedRisk });
    setIsSaved(true);
    setTimeout(() => setIsSaved(false), 2000);
  };

  // Auto-calculated Daily Projections based on the chosen board win rate
  const dailyMetrics = useMemo(() => {
    const houseMargin = boardWinRate; // e.g. 60%
    const playerPayoutRate = Math.max(0, 100 - houseMargin); // e.g. 40%

    // Reference volume benchmarks
    const sample10k = 10000;
    const sample10kProfit = sample10k * (houseMargin / 100);
    const sample10kPayout = sample10k * (playerPayoutRate / 100);

    // Approximate player round win frequency (at 1.94x fixed odds)
    const playerWinFrequency = Math.round((playerPayoutRate / 1.94) * 10) / 10;

    return {
      dailyWinRate: houseMargin.toFixed(1),
      houseRetentionPct: houseMargin,
      playerPayoutPct: playerPayoutRate,
      sampleProfit: sample10kProfit,
      samplePayout: sample10kPayout,
      playerWinFrequency,
    };
  }, [boardWinRate]);

  // AI Recommendation calculation in crystal-clear human terms
  const aiSuggestion = useMemo(() => {
    if (liveFeed?.algoSuggestion) {
      const isBig = liveFeed.algoSuggestion.choice === 'BIG';
      const oppositeLiab = isBig ? liabilitySmall : liabilityBig;
      return {
        choice: liveFeed.algoSuggestion.choice,
        digit: liveFeed.algoSuggestion.digit,
        profit: Math.max(0, liveFeed.algoSuggestion.maxProfit),
        reason:
          currentPool > 0
            ? `Players placed more wagers on ${isBig ? 'SMALL' : 'BIG'}. Drawing ${isBig ? 'BIG' : 'SMALL'} (#${liveFeed.algoSuggestion.digit}) secures ৳${Math.max(0, liveFeed.algoSuggestion.maxProfit).toFixed(0)} net profit for Admin with 0 risk.`
            : `Balanced round. Drawing ${liveFeed.algoSuggestion.choice} (#${liveFeed.algoSuggestion.digit}) maximizes house safety margin.`,
      };
    }

    const chooseBig = liabilityBig <= liabilitySmall;
    const choice: Choice = chooseBig ? 'BIG' : 'SMALL';
    const digit = chooseBig ? 7 : 2;
    const maxProfit = chooseBig ? projProfitBig : projProfitSmall;
    const oppLiab = chooseBig ? liabilitySmall : liabilityBig;

    return {
      choice,
      digit,
      profit: Math.max(0, maxProfit),
      reason:
        currentPool > 0
          ? `Players bet heavier on ${chooseBig ? 'SMALL' : 'BIG'} (৳${oppLiab.toFixed(0)} risk). Drawing ${choice} (#${digit}) leaves +৳${Math.max(0, maxProfit).toFixed(0)} profit for Admin.`
          : `No active bets on this round yet. Drawing ${choice} (#${digit}) is ready.`,
    };
  }, [liveFeed, liabilityBig, liabilitySmall, projProfitBig, projProfitSmall, currentPool]);

  // Check which override is currently armed
  const isBigArmed =
    activeOverride?.choice === 'BIG' &&
    (activeOverride?.digit === null || activeOverride?.digit === undefined);
  const isSmallArmed =
    activeOverride?.choice === 'SMALL' &&
    (activeOverride?.digit === null || activeOverride?.digit === undefined);
  const armedDigit = activeOverride?.digit;

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* ========================================================================= */}
      {/* 1. PER-BOARD WIN RATE & AUTO-CALCULATED DAILY PROJECTION (ANTIGRAVITY GLASS)*/}
      {/* ========================================================================= */}
      <div className="relative rounded-2xl p-4 sm:p-6 bg-gradient-to-br from-slate-900/90 via-slate-900/60 to-slate-950/90 backdrop-blur-xl border border-amber-500/30 shadow-[0_20px_50px_rgba(0,0,0,0.6)] shadow-amber-950/20 overflow-hidden transition-all duration-300">
        {/* Floating Ambient Aura Orbs */}
        <div className="absolute -top-12 -right-12 w-48 h-48 bg-amber-500/15 rounded-full blur-3xl pointer-events-none animate-pulse" />
        <div className="absolute -bottom-12 -left-12 w-48 h-48 bg-indigo-500/10 rounded-full blur-3xl pointer-events-none" />

        {/* Section Header */}
        <div className="relative z-10 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/10 pb-4 mb-5">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-amber-500/20 border border-amber-400/40 flex items-center justify-center text-amber-400 shadow-[0_0_15px_rgba(245,158,11,0.25)]">
              <Sliders className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-black text-white flex items-center gap-2 tracking-wide">
                WIN RATE CUSTOMIZER &amp; DAILY CALCULATOR
              </h3>
              <p className="text-[11px] text-slate-400">
                Set per-board house margin. Daily win rate and returns are automatically calculated.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 self-start sm:self-auto">
            <span className="text-[11px] font-mono text-slate-400">Target Board:</span>
            <span className="px-3 py-1 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-300 font-mono font-bold text-xs shadow-[0_0_10px_rgba(245,158,11,0.2)]">
              {activeInterval}s WIN GO
            </span>
          </div>
        </div>

        {/* 2-Column Responsive Layout */}
        <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          {/* Left Column: Slider & Quick Presets (7 cols) */}
          <div className="lg:col-span-7 bg-slate-950/70 backdrop-blur-md border border-white/10 rounded-2xl p-4 sm:p-5 flex flex-col justify-between shadow-inner">
            <div className="space-y-4">
              {/* Header inside Left Card */}
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                  <Percent className="w-3.5 h-3.5 text-amber-400" />
                  Per-Board House Win Rate:
                </label>
                <div className="flex items-baseline gap-1.5 px-3 py-1 bg-amber-500/10 border border-amber-500/30 rounded-xl shadow-[0_0_15px_rgba(245,158,11,0.2)]">
                  <span className="text-2xl font-black font-mono text-amber-300">
                    {boardWinRate}%
                  </span>
                  <span className="text-[10px] text-amber-200/70 font-mono uppercase font-bold">
                    Margin
                  </span>
                </div>
              </div>

              {/* Luminous Interactive Slider */}
              <div className="py-2 space-y-2">
                <input
                  type="range"
                  min="50"
                  max="90"
                  step="1"
                  value={boardWinRate}
                  onChange={(e) => setBoardWinRate(Number(e.target.value))}
                  style={{
                    background: `linear-gradient(to right, #f59e0b 0%, #10b981 ${((boardWinRate - 50) / 40) * 100}%, #1e293b ${((boardWinRate - 50) / 40) * 100}%, #1e293b 100%)`,
                  }}
                  className="w-full h-3 rounded-lg appearance-none cursor-pointer accent-amber-400 transition-all duration-150"
                />
                <div className="flex justify-between text-[10px] font-mono text-slate-400 px-1">
                  <span>50% (Standard)</span>
                  <span className="text-amber-300 font-bold">60% (Optimal)</span>
                  <span>70% (High Profit)</span>
                  <span>90% (Maximum)</span>
                </div>
              </div>

              {/* Quick Presets (Tactile floating pill buttons) */}
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-2">
                  Quick Win Rate Presets:
                </span>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {[
                    { label: '55% Balanced', value: 55 },
                    { label: '60% Optimal', value: 60 },
                    { label: '70% High Profit', value: 70 },
                    { label: '80% Aggressive', value: 80 },
                  ].map((p) => {
                    const isCurrent = boardWinRate === p.value;
                    return (
                      <button
                        key={p.value}
                        type="button"
                        onClick={() => handleSaveWinRate(p.value)}
                        className={`py-2 px-2.5 rounded-xl text-xs font-mono font-bold transition-all duration-200 cursor-pointer border text-center ${
                          isCurrent
                            ? 'bg-amber-400 text-slate-950 border-amber-300 shadow-[0_0_15px_rgba(245,158,11,0.4)] scale-[1.02] font-black'
                            : 'bg-slate-900/80 hover:bg-slate-800 text-slate-300 border-white/10 hover:border-amber-400/50 hover:-translate-y-0.5'
                        }`}
                      >
                        {p.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Save Button with Spring Animation */}
            <div className="pt-4 mt-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-t border-white/10">
              <span className="text-[11px] text-slate-400">
                {isSaved ? (
                  <span className="text-emerald-400 font-bold flex items-center gap-1.5 animate-in fade-in">
                    <Check className="w-4 h-4 text-emerald-400" /> Saved &amp; Active on Game Engine!
                  </span>
                ) : (
                  <span>Adjust slider or choose preset, then click Save.</span>
                )}
              </span>

              <button
                type="button"
                onClick={() => handleSaveWinRate(boardWinRate)}
                className={`w-full sm:w-auto px-5 py-2.5 rounded-xl text-xs font-black transition-all duration-200 cursor-pointer flex items-center justify-center gap-2 shadow-lg active:scale-95 ${
                  isSaved
                    ? 'bg-emerald-500 text-slate-950 shadow-emerald-500/30'
                    : 'bg-gradient-to-r from-amber-400 to-amber-500 hover:from-amber-300 hover:to-amber-400 text-slate-950 shadow-[0_0_20px_rgba(245,158,11,0.3)] hover:scale-[1.02]'
                }`}
              >
                {isSaved ? <CheckCircle2 className="w-4 h-4" /> : <SaveIcon className="w-4 h-4" />}
                {isSaved ? 'SAVED SUCCESSFULLY' : 'SAVE WIN RATE'}
              </button>
            </div>
          </div>

          {/* Right Column: Auto-Calculated Daily Win Rate Telemetry (5 cols) */}
          <div className="lg:col-span-5 bg-gradient-to-br from-indigo-950/50 via-slate-950/80 to-slate-950 border border-indigo-500/30 rounded-2xl p-4 sm:p-5 flex flex-col justify-between shadow-[0_15px_35px_rgba(0,0,0,0.5)]">
            <div className="space-y-3.5">
              <div className="text-[10px] font-bold uppercase tracking-wider text-indigo-300 flex items-center gap-1.5">
                <TrendingUp className="w-3.5 h-3.5" />
                AUTO-CALCULATED DAILY PROJECTION
              </div>

              {/* Big Metric Display */}
              <div className="bg-slate-900/80 backdrop-blur-md border border-white/10 rounded-xl p-3.5 shadow-inner">
                <div className="text-[10px] uppercase text-slate-400 font-semibold tracking-wider">
                  Daily House Win Rate:
                </div>
                <div className="text-3xl font-black font-mono mt-1 flex items-baseline gap-2">
                  <span className="bg-clip-text text-transparent bg-gradient-to-r from-emerald-400 via-teal-300 to-cyan-400">
                    {dailyMetrics.dailyWinRate}%
                  </span>
                  <span className="text-[10px] text-slate-400 font-sans font-normal">
                    (Auto-Synced)
                  </span>
                </div>

                {/* Split Bar */}
                <div className="mt-3 space-y-1.5">
                  <div className="h-2 w-full bg-slate-800 rounded-full overflow-hidden flex">
                    <div
                      style={{ width: `${dailyMetrics.houseRetentionPct}%` }}
                      className="h-full bg-gradient-to-r from-emerald-500 to-teal-400 transition-all duration-300"
                    />
                    <div
                      style={{ width: `${dailyMetrics.playerPayoutPct}%` }}
                      className="h-full bg-gradient-to-r from-indigo-500 to-purple-500 transition-all duration-300"
                    />
                  </div>
                  <div className="flex justify-between text-[10px] font-mono">
                    <span className="text-emerald-400 font-bold">
                      House: {dailyMetrics.houseRetentionPct}%
                    </span>
                    <span className="text-indigo-300 font-bold">
                      Players: {dailyMetrics.playerPayoutPct}%
                    </span>
                  </div>
                </div>
              </div>

              {/* Financial Benchmark Preview */}
              <div className="space-y-1.5 text-xs font-mono">
                <div className="text-[10px] uppercase text-slate-400 font-semibold">
                  Per ৳10,000 Wagers Benchmark:
                </div>
                <div className="flex justify-between items-center bg-slate-900/60 px-3 py-2 rounded-xl border border-white/5">
                  <span className="text-slate-400">House Profit Retained:</span>
                  <span className="text-emerald-400 font-black">+৳{dailyMetrics.sampleProfit.toLocaleString()}</span>
                </div>
                <div className="flex justify-between items-center bg-slate-900/60 px-3 py-2 rounded-xl border border-white/5">
                  <span className="text-slate-400">Total Paid to Players:</span>
                  <span className="text-indigo-300 font-bold">৳{dailyMetrics.samplePayout.toLocaleString()}</span>
                </div>
              </div>
            </div>

            <div className="mt-4 pt-2.5 border-t border-white/10 flex items-center gap-2 text-[10px] text-emerald-400 font-mono">
              <ShieldCheck className="w-4 h-4 shrink-0 text-emerald-400" />
              <span>Capital Protected: Admin never enters negative profit on any round.</span>
            </div>
          </div>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 2. CRYSTAL CLEAR AI NEXT WINNER RECOMMENDATION (WEIGHTLESS HOLOGRAPHIC)   */}
      {/* ========================================================================= */}
      <div className="relative rounded-2xl p-4 sm:p-5 bg-gradient-to-r from-purple-950/60 via-slate-900/80 to-indigo-950/60 backdrop-blur-xl border border-purple-500/40 shadow-[0_15px_35px_rgba(0,0,0,0.5)] shadow-purple-950/20 overflow-hidden">
        {/* Ambient Glow Aura */}
        <div className="absolute top-0 right-1/4 w-40 h-40 bg-purple-500/10 rounded-full blur-3xl pointer-events-none" />

        <div className="relative z-10 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-purple-500/20 border border-purple-400/50 flex items-center justify-center text-purple-300 shrink-0 mt-0.5 shadow-[0_0_15px_rgba(168,85,247,0.3)]">
              <Sparkles className="w-5 h-5 animate-pulse" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2 mb-1.5">
                <span className="text-xs font-bold uppercase tracking-wider text-purple-300 flex items-center gap-1.5">
                  🔮 AI RECOMMENDED NEXT WINNER:
                </span>
                <span
                  className={`px-3 py-1 rounded-xl text-xs font-black font-mono shadow-[0_0_15px_rgba(0,0,0,0.3)] ${
                    aiSuggestion.choice === 'BIG'
                      ? 'bg-emerald-500 text-slate-950 border border-emerald-300'
                      : 'bg-indigo-500 text-slate-950 border border-indigo-300'
                  }`}
                >
                  {aiSuggestion.choice} ({aiSuggestion.choice === 'BIG' ? '5 - 9' : '0 - 4'})
                </span>
                <span className="px-3 py-1 rounded-xl bg-amber-400 text-slate-950 font-black font-mono text-xs border border-amber-300 shadow-[0_0_10px_rgba(245,158,11,0.3)]">
                  Digit #{aiSuggestion.digit}
                </span>
              </div>
              <p className="text-xs text-slate-300 font-sans leading-relaxed">
                <strong className="text-purple-300">Why this wins: </strong>
                {aiSuggestion.reason}
              </p>
            </div>
          </div>

          {/* Quick Apply Button with Luminous Border */}
          <button
            type="button"
            onClick={() =>
              onForceOutcome?.({
                intervalSeconds: activeInterval,
                choice: aiSuggestion.choice,
                digit: aiSuggestion.digit,
              })
            }
            className="w-full md:w-auto px-5 py-3 bg-gradient-to-r from-purple-600 via-indigo-600 to-purple-600 hover:from-purple-500 hover:to-indigo-500 text-white rounded-xl text-xs font-black flex items-center justify-center gap-2 shadow-[0_0_25px_rgba(147,51,234,0.35)] cursor-pointer border border-purple-400/50 transition-all duration-200 hover:scale-[1.02] active:scale-95 shrink-0"
          >
            <Zap className="w-4 h-4 fill-current text-amber-300" />
            APPLY AI PICK (FORCE {aiSuggestion.choice} #{aiSuggestion.digit})
          </button>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 3. INSTANT FORCE WIN CONTROLS (TACTILE 3D HAPTIC TILES)                    */}
      {/* ========================================================================= */}
      <div className="relative rounded-2xl p-4 sm:p-6 bg-slate-900/80 backdrop-blur-xl border border-white/10 shadow-[0_20px_50px_rgba(0,0,0,0.5)] space-y-4">
        {/* Header with Override Status */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 border-b border-white/10 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-amber-500/20 border border-amber-400/40 flex items-center justify-center text-amber-400">
              <Zap className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-xs sm:text-sm font-bold uppercase tracking-wider text-slate-200 flex items-center gap-2">
                Instant Force Win Controls ({activeInterval}s)
                {activeOverride && (
                  <span className="text-[10px] bg-amber-400 text-slate-950 font-black px-2.5 py-0.5 rounded-full font-mono shadow-[0_0_10px_rgba(245,158,11,0.4)] animate-pulse">
                    ⚡ OVERRIDE ARMED
                  </span>
                )}
              </h3>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onForceOutcome?.({ intervalSeconds: activeInterval, clear: true })}
            className="text-xs font-mono text-slate-400 hover:text-white flex items-center gap-1.5 cursor-pointer transition-all duration-200 bg-slate-950/80 hover:bg-slate-800 px-3.5 py-2 rounded-xl border border-white/10 hover:border-slate-600 active:scale-95 shadow-sm"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset to Fair / Auto Draw
          </button>
        </div>

        {/* 1. Force Size (Big or Small) */}
        <div>
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2.5">
            1. Force Size (Big or Small):
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => onForceOutcome?.({ intervalSeconds: activeInterval, choice: 'BIG' })}
              className={`py-3.5 px-4 rounded-xl text-xs font-bold border transition-all duration-200 cursor-pointer flex items-center justify-center gap-2.5 active:scale-98 ${
                isBigArmed
                  ? 'bg-emerald-500 text-slate-950 font-black border-emerald-300 shadow-[0_0_25px_rgba(16,185,129,0.5)] scale-[1.01]'
                  : 'bg-emerald-950/40 hover:bg-emerald-900/50 text-emerald-300 border-emerald-700/50 hover:shadow-[0_0_15px_rgba(16,185,129,0.2)] hover:-translate-y-0.5'
              }`}
            >
              <Zap className="w-4 h-4 fill-current" />
              <span>FORCE BIG (5 - 9)</span>
              {isBigArmed && (
                <span className="text-[10px] bg-slate-950 text-emerald-300 px-2 py-0.5 rounded-full font-mono font-bold shadow">
                  ARMED
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => onForceOutcome?.({ intervalSeconds: activeInterval, choice: 'SMALL' })}
              className={`py-3.5 px-4 rounded-xl text-xs font-bold border transition-all duration-200 cursor-pointer flex items-center justify-center gap-2.5 active:scale-98 ${
                isSmallArmed
                  ? 'bg-indigo-500 text-slate-950 font-black border-indigo-300 shadow-[0_0_25px_rgba(99,102,241,0.5)] scale-[1.01]'
                  : 'bg-indigo-950/40 hover:bg-indigo-900/50 text-indigo-300 border-indigo-700/50 hover:shadow-[0_0_15px_rgba(99,102,241,0.2)] hover:-translate-y-0.5'
              }`}
            >
              <Zap className="w-4 h-4 fill-current" />
              <span>FORCE SMALL (0 - 4)</span>
              {isSmallArmed && (
                <span className="text-[10px] bg-slate-950 text-indigo-300 px-2 py-0.5 rounded-full font-mono font-bold shadow">
                  ARMED
                </span>
              )}
            </button>
          </div>
        </div>

        {/* 2. Force Exact Number Matrix (0 - 9) */}
        <div>
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2.5 flex items-center justify-between">
            <span>2. Or Force Exact Winning Number (0 - 9):</span>
            <span className="text-[10px] text-purple-400 font-mono font-normal flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-purple-400 animate-ping inline-block" />
              Purple aura = AI suggested number
            </span>
          </div>

          <div className="grid grid-cols-5 sm:grid-cols-10 gap-2 sm:gap-2.5">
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
                  className={`relative py-3 rounded-xl font-mono text-base font-black border-2 transition-all duration-200 cursor-pointer flex flex-col items-center justify-center active:scale-90 ${
                    isSelected
                      ? 'bg-amber-400 text-slate-950 border-amber-300 shadow-[0_0_20px_rgba(245,158,11,0.6)] scale-105 z-10'
                      : isAiPick
                      ? 'bg-purple-950/90 text-purple-200 border-purple-400 shadow-[0_0_15px_rgba(168,85,247,0.4)] ring-2 ring-purple-500/50 hover:scale-105'
                      : 'bg-slate-950/80 hover:bg-slate-800 text-slate-200 border-white/10 hover:border-slate-500 hover:-translate-y-1 hover:shadow-md'
                  }`}
                >
                  <span>{d}</span>
                  <div className="flex items-center gap-1 mt-0.5">
                    {isViolet && <span className="w-1.5 h-1.5 rounded-full bg-purple-500 shadow-[0_0_5px_#a855f7]" title="Violet" />}
                    {isGreen && <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shadow-[0_0_5px_#10b981]" title="Green" />}
                    {isRed && <span className="w-1.5 h-1.5 rounded-full bg-rose-500 shadow-[0_0_5px_#f43f5e]" title="Red" />}
                    <span className="text-[8px] font-sans font-semibold opacity-70">
                      {isBig ? 'BIG' : 'SML'}
                    </span>
                  </div>

                  {/* AI Pick Badge */}
                  {isAiPick && !isSelected && (
                    <span className="absolute -top-2 -right-1 px-1.5 py-0.2 bg-gradient-to-r from-purple-500 to-indigo-500 text-[8px] font-sans font-bold text-white rounded-full shadow-md">
                      AI
                    </span>
                  )}

                  {/* Armed Badge */}
                  {isSelected && (
                    <span className="absolute -top-2 -right-1 px-1.5 py-0.2 bg-slate-950 text-[8px] font-sans font-black text-amber-300 rounded-full border border-amber-400 shadow">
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
  );
};

// Inline SVG Icon for Save
function SaveIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z" />
      <polyline points="17 21 17 13 7 13 7 21" />
      <polyline points="7 3 7 8 15 8" />
    </svg>
  );
}
