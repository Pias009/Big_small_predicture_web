import React, { useState, useEffect } from 'react';
import {
  ShieldCheck,
  ShieldAlert,
  Percent,
  Sliders,
  Sparkles,
  TrendingUp,
  AlertOctagon,
  Users,
  CheckCircle2,
  RefreshCw,
  Info,
} from 'lucide-react';
import type { HouseRiskSettings, Rolling12hStats } from '../types/game';
import { DEFAULT_HOUSE_RISK_SETTINGS } from '../engine/houseRiskEngine';

interface HouseRiskControlCardProps {
  settings?: HouseRiskSettings;
  rolling12h?: Rolling12hStats;
  riskReason?: string;
  onUpdateSettings?: (patch: { houseRisk: HouseRiskSettings }) => Promise<string | null> | void;
}

export const HouseRiskControlCard: React.FC<HouseRiskControlCardProps> = ({
  settings = DEFAULT_HOUSE_RISK_SETTINGS,
  rolling12h,
  riskReason,
  onUpdateSettings,
}) => {
  const [draft, setDraft] = useState<HouseRiskSettings>({ ...DEFAULT_HOUSE_RISK_SETTINGS, ...settings });
  const [isSaving, setIsSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);

  useEffect(() => {
    if (settings) {
      setDraft((prev) => ({ ...prev, ...settings }));
    }
  }, [settings]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    setSaveSuccess(false);
    try {
      if (onUpdateSettings) {
        await onUpdateSettings({ houseRisk: draft });
      }
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 2500);
    } catch (err) {
      console.error('Failed to update house risk settings:', err);
    } finally {
      setIsSaving(false);
    }
  };

  const status = rolling12h?.status || 'HEALTHY';
  const cushionPct = rolling12h?.cushionPercentLeft ?? 100;

  return (
    <div className="bg-gradient-to-br from-slate-900 via-slate-900 to-indigo-950/40 border-2 border-amber-500/30 rounded-2xl p-4 sm:p-5 shadow-2xl space-y-4 relative overflow-hidden">
      {/* Decorative Glow */}
      <div className="absolute -top-16 -right-16 w-44 h-44 bg-amber-500/10 rounded-full blur-3xl pointer-events-none" />

      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 border-b border-slate-800 pb-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-300 shadow-md shadow-amber-500/10">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-xs sm:text-sm font-black text-white uppercase tracking-wider flex items-center gap-2">
              🛡️ WinGo House Margin Governor
              <span
                className={`text-[10px] px-2 py-0.5 rounded-full border font-mono font-bold uppercase ${
                  status === 'EMERGENCY_LOCKDOWN'
                    ? 'bg-rose-950/90 text-rose-300 border-rose-500 animate-pulse'
                    : status === 'TIGHTENING'
                    ? 'bg-amber-950/90 text-amber-300 border-amber-500'
                    : 'bg-emerald-950/90 text-emerald-300 border-emerald-500'
                }`}
              >
                {status === 'EMERGENCY_LOCKDOWN' ? '🚨 EMERGENCY CLAMP' : status === 'TIGHTENING' ? '⚠️ TIGHTENING' : '🟢 50%-60% ACTIVE'}
              </span>
            </h3>
            <p className="text-[11px] text-slate-400">
              Guarantees 50%–60% admin retention, liquidates single heavy whale bets, and governors 12h player win bankrolls.
            </p>
          </div>
        </div>

        {/* Status Badge */}
        <div className="flex items-center gap-2">
          <span className="text-xs font-mono text-slate-400">House Margin:</span>
          <span className="text-xs font-black font-mono text-emerald-400 bg-emerald-950/60 border border-emerald-500/40 px-2.5 py-1 rounded-lg">
            {draft.minHouseMarginPercent}% - {draft.maxHouseMarginPercent}%
          </span>
        </div>
      </div>

      {/* 12-Hour Bankroll & Cushion Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 font-mono text-xs">
        {/* 12h Net House Profit */}
        <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3">
          <div className="flex items-center justify-between text-[10px] uppercase text-slate-400 font-semibold mb-1">
            <span>12h House Profit</span>
            <TrendingUp className="w-3.5 h-3.5 text-emerald-400" />
          </div>
          <div className="text-lg font-black text-emerald-400">
            +৳{(rolling12h?.windowHouseProfit ?? 0).toLocaleString()}
          </div>
          <div className="text-[10px] text-slate-500 mt-0.5">
            Vol: ৳{(rolling12h?.windowVolume ?? 0).toLocaleString()} • Win Rate: {rolling12h?.houseWinRate ?? 58}%
          </div>
        </div>

        {/* 12h Rollover Cushion Pool */}
        <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3">
          <div className="flex items-center justify-between text-[10px] uppercase text-slate-400 font-semibold mb-1">
            <span>12h Cushion Pool (20%)</span>
            <Sparkles className="w-3.5 h-3.5 text-amber-400" />
          </div>
          <div className="text-lg font-black text-amber-300">
            ৳{(rolling12h?.cushionRemaining ?? 2000).toLocaleString()}{' '}
            <span className="text-xs font-normal text-slate-400">/ ৳{(rolling12h?.cushionTotal ?? 2000).toLocaleString()}</span>
          </div>
          {/* Progress Bar */}
          <div className="w-full bg-slate-800 h-1.5 rounded-full mt-1.5 overflow-hidden">
            <div
              className={`h-full transition-all duration-500 ${
                cushionPct <= 5 ? 'bg-rose-500' : cushionPct <= 10 ? 'bg-amber-500' : 'bg-emerald-500'
              }`}
              style={{ width: `${Math.max(5, Math.min(100, cushionPct))}%` }}
            />
          </div>
        </div>

        {/* Defense Mechanisms */}
        <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3">
          <div className="flex items-center justify-between text-[10px] uppercase text-slate-400 font-semibold mb-1">
            <span>Whale / Small Player Defense</span>
            <Users className="w-3.5 h-3.5 text-cyan-400" />
          </div>
          <div className="text-xs font-bold text-slate-200 mt-1 flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-emerald-400" />
            <span>Heavy Cutoff: ৳{draft.heavyBetThreshold}</span>
          </div>
          <div className="text-[10px] text-cyan-400 mt-1">
            {draft.favorSmallPlayers ? 'Small players prioritized to win' : 'Equal weighting'}
          </div>
        </div>
      </div>

      {/* Real-time Algo Rationale */}
      {riskReason && (
        <div className="flex items-center gap-2 bg-indigo-950/40 border border-indigo-500/30 rounded-xl px-3 py-2 text-xs text-indigo-200 font-mono">
          <Info className="w-4 h-4 shrink-0 text-indigo-400" />
          <span>
            <strong className="text-white">Active Round Algo Decision:</strong> {riskReason}
          </span>
        </div>
      )}

      {/* Controls Form */}
      <form onSubmit={handleSave} className="bg-slate-950/80 border border-slate-800 rounded-xl p-3.5 space-y-3">
        <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-slate-300 border-b border-slate-800 pb-2">
          <span className="flex items-center gap-1.5">
            <Sliders className="w-3.5 h-3.5 text-amber-400" />
            Algorithm Parameters & Margin Selection
          </span>
          <span className="text-[10px] text-slate-500 font-mono normal-case">
            Adjusts how the algorithm allocates wins across each board
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          {/* Target House Margin % */}
          <div>
            <label className="block text-[11px] font-semibold text-slate-300 mb-1">
              Target Admin Win Rate (%): <span className="font-mono text-emerald-400 font-bold">{draft.targetHouseMarginPercent}%</span>
            </label>
            <input
              type="range"
              min={50}
              max={80}
              step={1}
              value={draft.targetHouseMarginPercent}
              onChange={(e) =>
                setDraft((p) => ({
                  ...p,
                  targetHouseMarginPercent: Number(e.target.value),
                }))
              }
              className="w-full accent-amber-500 cursor-pointer"
            />
            <div className="flex justify-between text-[9px] text-slate-500 font-mono mt-0.5">
              <span>50% (Fair min)</span>
              <span className="text-amber-400 font-bold">55% - 60% (Optimal)</span>
              <span>80% (Max)</span>
            </div>
          </div>

          {/* Heavy Bet Threshold */}
          <div>
            <label className="block text-[11px] font-semibold text-slate-300 mb-1">
              Heavy Bet Cutoff (৳ BDT)
            </label>
            <span className="flex h-9 items-center gap-1 rounded-lg border border-slate-800 bg-slate-900 px-2.5 focus-within:border-amber-500">
              <span className="font-mono text-xs text-slate-500">৳</span>
              <input
                type="number"
                min={50}
                max={50000}
                step={50}
                value={draft.heavyBetThreshold}
                onChange={(e) => setDraft((p) => ({ ...p, heavyBetThreshold: Number(e.target.value) }))}
                className="w-full bg-transparent font-mono text-xs text-slate-100 outline-none"
              />
            </span>
            <p className="text-[9px] text-slate-500 mt-1">Single bets &ge; this amount will be forced to lose when solo.</p>
          </div>

          {/* 12h Cushion % */}
          <div>
            <label className="block text-[11px] font-semibold text-slate-300 mb-1">
              12h Rollover Cushion (%)
            </label>
            <span className="flex h-9 items-center gap-1 rounded-lg border border-slate-800 bg-slate-900 px-2.5 focus-within:border-amber-500">
              <span className="font-mono text-xs text-slate-500">%</span>
              <input
                type="number"
                min={5}
                max={40}
                step={1}
                value={draft.twelveHourCushionPercent}
                onChange={(e) => setDraft((p) => ({ ...p, twelveHourCushionPercent: Number(e.target.value) }))}
                className="w-full bg-transparent font-mono text-xs text-slate-100 outline-none"
              />
            </span>
            <p className="text-[9px] text-slate-500 mt-1">Percent of 12h profit rolled to next cycle for player wins (default 20%).</p>
          </div>
        </div>

        {/* Lower Row Controls */}
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2 border-t border-slate-800/60">
          <label className="flex items-center gap-2 cursor-pointer text-xs text-slate-300 select-none">
            <input
              type="checkbox"
              checked={draft.favorSmallPlayers}
              onChange={(e) => setDraft((p) => ({ ...p, favorSmallPlayers: e.target.checked }))}
              className="rounded accent-amber-500 w-4 h-4 cursor-pointer"
            />
            <span>
              <strong>Small Player Favoritism:</strong> Give smaller bets wins while keeping big betters losing.
            </span>
          </label>

          <button
            type="submit"
            disabled={isSaving}
            className="w-full sm:w-auto px-5 py-2 rounded-xl text-xs font-bold bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-slate-950 font-black shadow-lg shadow-amber-500/20 active:scale-95 disabled:opacity-50 transition-all flex items-center justify-center gap-1.5 cursor-pointer"
          >
            {isSaving ? (
              <>
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                <span>Applying...</span>
              </>
            ) : saveSuccess ? (
              <>
                <CheckCircle2 className="w-3.5 h-3.5 text-slate-950" />
                <span>Algorithm Updated!</span>
              </>
            ) : (
              <>
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Save Algorithm Settings</span>
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  );
};
