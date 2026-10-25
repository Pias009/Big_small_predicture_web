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

  // AI Recommendation calculation in simple, plain terms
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
            ? `Players bet more on ${isBig ? 'SMALL' : 'BIG'}. Drawing ${isBig ? 'BIG' : 'SMALL'} (#${liveFeed.algoSuggestion.digit}) keeps ৳${Math.max(0, liveFeed.algoSuggestion.maxProfit).toFixed(0)} for Admin with zero risk.`
            : `Balanced round. Drawing ${liveFeed.algoSuggestion.choice} (#${liveFeed.algoSuggestion.digit}) maintains optimal house safety.`,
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
          ? `Players bet more on ${chooseBig ? 'SMALL' : 'BIG'} (৳${oppLiab.toFixed(0)} risk). Drawing ${choice} (#${digit}) leaves +৳${Math.max(0, maxProfit).toFixed(0)} profit for Admin.`
          : `No bets on this round yet. Drawing ${choice} (#${digit}) is ready.`,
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
    <div className="space-y-4">
      {/* ========================================================================= */}
      {/* 1. PER-BOARD WIN RATE & AUTO-CALCULATED DAILY WIN RATE                   */}
      {/* ========================================================================= */}
      <div className="bg-gradient-to-br from-slate-900 via-slate-900/90 to-slate-950 border-2 border-amber-500/40 rounded-2xl p-4 sm:p-5 shadow-xl relative overflow-hidden">
        {/* Glow accent */}
        <div className="absolute top-0 right-0 w-64 h-64 bg-amber-500/10 rounded-full blur-3xl pointer-events-none" />

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-800 pb-3 mb-4">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-400">
              <Sliders className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-black text-white flex items-center gap-2">
                WIN RATE CUSTOMIZER &amp; DAILY CALCULATOR
              </h3>
              <p className="text-[11px] text-slate-400">
                Set per-board house margin. Daily win rate and returns are automatically calculated.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-[11px] font-mono text-slate-400">Active Board:</span>
            <span className="px-2.5 py-1 rounded-lg bg-amber-500/20 border border-amber-500/30 text-amber-300 font-mono font-bold text-xs">
              {activeInterval}s WIN GO
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          {/* Left: Per Board Win Rate Slider & Controls (7 cols) */}
          <div className="lg:col-span-7 space-y-4 bg-slate-950/60 border border-slate-800/80 rounded-xl p-4 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                  <Percent className="w-3.5 h-3.5 text-amber-400" />
                  Per-Board House Win Rate:
                </label>
                <div className="flex items-center gap-1">
                  <span className="text-2xl font-black font-mono text-amber-300">
                    {boardWinRate}%
                  </span>
                  <span className="text-[10px] text-slate-400 font-mono">margin</span>
                </div>
              </div>

              {/* Slider */}
              <div className="py-2">
                <input
                  type="range"
                  min="50"
                  max="90"
                  step="1"
                  value={boardWinRate}
                  onChange={(e) => setBoardWinRate(Number(e.target.value))}
                  className="w-full h-2.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-amber-400"
                />
                <div className="flex justify-between text-[10px] font-mono text-slate-500 mt-1">
                  <span>50% (Standard)</span>
                  <span className="text-amber-400 font-bold">60% (Optimal)</span>
                  <span>70% (High)</span>
                  <span>90% (Maximum)</span>
                </div>
              </div>

              {/* Quick Presets */}
              <div className="mt-3 flex flex-wrap gap-2">
                {[
                  { label: '55% Balanced', value: 55 },
                  { label: '60% Optimal', value: 60 },
                  { label: '70% High Profit', value: 70 },
                  { label: '80% Aggressive', value: 80 },
                ].map((p) => (
                  <button
                    key={p.value}
                    type="button"
                    onClick={() => handleSaveWinRate(p.value)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-mono font-bold transition-all cursor-pointer border ${
                      boardWinRate === p.value
                        ? 'bg-amber-400 text-slate-950 border-amber-300 shadow-md shadow-amber-400/20'
                        : 'bg-slate-900 hover:bg-slate-800 text-slate-300 border-slate-700'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Save Button */}
            <div className="pt-2 flex items-center justify-between border-t border-slate-800/80">
              <span className="text-[11px] text-slate-400">
                {isSaved ? (
                  <span className="text-emerald-400 font-bold flex items-center gap-1">
                    <Check className="w-3.5 h-3.5" /> Saved &amp; Applied to Game Engine!
                  </span>
                ) : (
                  <span>Adjust slider or choose preset, then click Save.</span>
                )}
              </span>

              <button
                type="button"
                onClick={() => handleSaveWinRate(boardWinRate)}
                className={`px-4 py-2 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 shadow-lg ${
                  isSaved
                    ? 'bg-emerald-500 text-slate-950 shadow-emerald-500/30'
                    : 'bg-amber-400 hover:bg-amber-300 text-slate-950 shadow-amber-400/20 hover:scale-[1.02]'
                }`}
              >
                {isSaved ? <CheckCircle2 className="w-4 h-4" /> : <SaveIcon className="w-4 h-4" />}
                {isSaved ? 'SAVED!' : 'SAVE WIN RATE'}
              </button>
            </div>
          </div>

          {/* Right: Auto-Calculated Daily Win Rate & Projections (5 cols) */}
          <div className="lg:col-span-5 bg-gradient-to-br from-indigo-950/40 via-slate-950 to-slate-950 border border-indigo-500/30 rounded-xl p-4 flex flex-col justify-between">
            <div>
              <div className="text-[10px] font-bold uppercase tracking-wider text-indigo-300 flex items-center gap-1.5 mb-2">
                <TrendingUp className="w-3.5 h-3.5" />
                AUTO-CALCULATED DAILY PROJECTION
              </div>

              {/* Big Metric Display */}
              <div className="bg-slate-900/90 border border-slate-800 rounded-xl p-3 mb-3">
                <div className="text-[10px] uppercase text-slate-400 font-semibold">
                  Daily House Win Rate:
                </div>
                <div className="text-2xl font-black text-emerald-400 font-mono mt-0.5 flex items-baseline gap-2">
                  <span>{dailyMetrics.dailyWinRate}%</span>
                  <span className="text-[11px] text-slate-400 font-sans font-normal">
                    (Auto-Synced)
                  </span>
                </div>
                <div className="text-[11px] text-slate-300 mt-1 font-mono flex items-center justify-between border-t border-slate-800/80 pt-1.5">
                  <span>Admin Share: <strong className="text-emerald-400">{dailyMetrics.houseRetentionPct}%</strong></span>
                  <span>Player Payouts: <strong className="text-indigo-400">{dailyMetrics.playerPayoutPct}%</strong></span>
                </div>
              </div>

              {/* Financial Benchmark Preview */}
              <div className="space-y-1.5 text-xs font-mono">
                <div className="text-[10px] uppercase text-slate-400 font-semibold">
                  Per ৳10,000 Volume Projection:
                </div>
                <div className="flex justify-between items-center bg-slate-900/60 px-2.5 py-1.5 rounded-lg border border-slate-800">
                  <span className="text-slate-400">Admin Net Profit:</span>
                  <span className="text-emerald-400 font-black">+৳{dailyMetrics.sampleProfit.toLocaleString()}</span>
                </div>
                <div className="flex justify-between items-center bg-slate-900/60 px-2.5 py-1.5 rounded-lg border border-slate-800">
                  <span className="text-slate-400">Paid to Players:</span>
                  <span className="text-indigo-300 font-bold">৳{dailyMetrics.samplePayout.toLocaleString()}</span>
                </div>
              </div>
            </div>

            <div className="mt-3 pt-2 border-t border-slate-800 flex items-center gap-1.5 text-[10px] text-emerald-400 font-mono">
              <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
              <span>Capital Protected: Admin never enters negative profit on any round.</span>
            </div>
          </div>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 2. CRYSTAL CLEAR AI NEXT WINNER RECOMMENDATION                            */}
      {/* ========================================================================= */}
      <div className="bg-gradient-to-r from-purple-950/50 via-slate-900 to-indigo-950/50 border-2 border-purple-500/50 rounded-2xl p-4 sm:p-5 shadow-xl relative overflow-hidden">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-purple-500/20 border border-purple-400/40 flex items-center justify-center text-purple-300 shrink-0 mt-0.5">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2 mb-1">
                <span className="text-xs font-bold uppercase tracking-wider text-purple-300 flex items-center gap-1">
                  🔮 AI RECOMMENDED NEXT WINNER:
                </span>
                <span
                  className={`px-3 py-1 rounded-lg text-xs font-black font-mono shadow ${
                    aiSuggestion.choice === 'BIG'
                      ? 'bg-emerald-500 text-slate-950'
                      : 'bg-indigo-500 text-slate-950'
                  }`}
                >
                  {aiSuggestion.choice} (Digits {aiSuggestion.choice === 'BIG' ? '5 - 9' : '0 - 4'})
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-amber-400 text-slate-950 font-black font-mono text-xs shadow">
                  Digit #{aiSuggestion.digit}
                </span>
              </div>
              <p className="text-xs text-slate-300 font-sans mt-1">
                <strong className="text-purple-300">Why this wins: </strong>
                {aiSuggestion.reason}
              </p>
            </div>
          </div>

          {/* Quick Apply Button */}
          <button
            type="button"
            onClick={() =>
              onForceOutcome?.({
                intervalSeconds: activeInterval,
                choice: aiSuggestion.choice,
                digit: aiSuggestion.digit,
              })
            }
            className="w-full md:w-auto px-5 py-2.5 bg-gradient-to-r from-purple-500 to-indigo-600 hover:from-purple-400 hover:to-indigo-500 text-white rounded-xl text-xs font-black flex items-center justify-center gap-2 shadow-lg shadow-purple-950/50 cursor-pointer border border-purple-400/40 transition-all hover:scale-[1.02] shrink-0"
          >
            <Zap className="w-4 h-4 fill-current text-amber-300" />
            APPLY AI PICK (FORCE {aiSuggestion.choice} #{aiSuggestion.digit})
          </button>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 3. INSTANT FORCE WIN CONTROLS                                             */}
      {/* ========================================================================= */}
      <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-4 sm:p-5 shadow-lg space-y-4">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 border-b border-slate-800 pb-3">
          <div className="flex items-center gap-2">
            <Zap className="w-4 h-4 text-amber-400" />
            <h3 className="text-xs sm:text-sm font-bold uppercase tracking-wider text-slate-200">
              Instant Force Win Controls ({activeInterval}s)
            </h3>
            {activeOverride && (
              <span className="text-[10px] bg-amber-400 text-slate-950 font-bold px-2 py-0.5 rounded font-mono">
                OVERRIDE ARMED
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={() => onForceOutcome?.({ intervalSeconds: activeInterval, clear: true })}
            className="text-xs font-mono text-slate-400 hover:text-white flex items-center gap-1.5 cursor-pointer transition-colors bg-slate-950 hover:bg-slate-800 px-3 py-1.5 rounded-lg border border-slate-800"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset to Fair / Auto Draw
          </button>
        </div>

        {/* Big/Small Quick Buttons */}
        <div>
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2">
            1. Force Size (Big or Small):
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => onForceOutcome?.({ intervalSeconds: activeInterval, choice: 'BIG' })}
              className={`py-3 px-4 rounded-xl text-xs font-bold border transition-all cursor-pointer flex items-center justify-center gap-2 ${
                isBigArmed
                  ? 'bg-emerald-500 text-slate-950 font-black border-emerald-300 shadow-lg shadow-emerald-500/40 scale-[1.01]'
                  : 'bg-emerald-950/40 hover:bg-emerald-900/50 text-emerald-300 border-emerald-700/60'
              }`}
            >
              <Zap className="w-4 h-4 fill-current" />
              <span>FORCE BIG (5 - 9)</span>
              {isBigArmed && <span className="text-[10px] bg-slate-950 text-emerald-300 px-1.5 py-0.5 rounded font-mono">ARMED</span>}
            </button>

            <button
              type="button"
              onClick={() => onForceOutcome?.({ intervalSeconds: activeInterval, choice: 'SMALL' })}
              className={`py-3 px-4 rounded-xl text-xs font-bold border transition-all cursor-pointer flex items-center justify-center gap-2 ${
                isSmallArmed
                  ? 'bg-indigo-500 text-slate-950 font-black border-indigo-300 shadow-lg shadow-indigo-500/40 scale-[1.01]'
                  : 'bg-indigo-950/40 hover:bg-indigo-900/50 text-indigo-300 border-indigo-700/60'
              }`}
            >
              <Zap className="w-4 h-4 fill-current" />
              <span>FORCE SMALL (0 - 4)</span>
              {isSmallArmed && <span className="text-[10px] bg-slate-950 text-indigo-300 px-1.5 py-0.5 rounded font-mono">ARMED</span>}
            </button>
          </div>
        </div>

        {/* 0-9 Digit Quick Matrix */}
        <div>
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2 flex items-center justify-between">
            <span>2. Or Force Exact Winning Number (0 - 9):</span>
            <span className="text-[10px] text-purple-400 font-mono font-normal">
              ⚡ Purple glow = AI suggested number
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
                      ? 'bg-purple-950 text-purple-200 border-purple-400 shadow-md shadow-purple-900/50 ring-2 ring-purple-500/40'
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

                  {/* AI Pick Indicator */}
                  {isAiPick && !isSelected && (
                    <span className="absolute -top-1.5 -right-1.5 px-1 py-0.2 bg-purple-500 text-[8px] font-sans font-bold text-white rounded-full shadow">
                      AI
                    </span>
                  )}
                  {isSelected && (
                    <span className="absolute -top-1.5 -right-1.5 px-1 py-0.2 bg-slate-950 text-[8px] font-sans font-bold text-amber-300 rounded-full border border-amber-400">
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

// Inline helper icon
function SaveIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z" />
      <polyline points="17 21 17 13 7 13 7 21" />
      <polyline points="7 3 7 8 15 8" />
    </svg>
  );
}
