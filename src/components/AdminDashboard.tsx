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
  Bot,
} from 'lucide-react';
import type {
  IntervalSeconds,
  Round,
  GameSettings,
  PlatformStats,
  AdminLiveFeedPayload,
} from '../types/game';
import { periodOf } from '../engine/wingo';
import { SharedTableControls, type SharedTableProps } from './SharedTableControls';

interface AdminDashboardProps {
  activeInterval: IntervalSeconds;
  currentRound?: Round;
  settings: GameSettings;
  stats: PlatformStats;
  liveFeed?: AdminLiveFeedPayload;
  roundsAudit: Round[];
  onUpdateSettings: (newSettings: Partial<GameSettings>) => void;
  onTogglePause: () => void;
  /** Clock mode (Vercel): table limits on the shared live table, in place of the game server's pause. */
  sharedTable?: SharedTableProps;
}

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  activeInterval,
  currentRound,
  settings,
  stats,
  liveFeed,
  roundsAudit,
  onUpdateSettings,
  onTogglePause,
  sharedTable,
}) => {
  const currentPool = currentRound
    ? currentRound.total_big_pool + currentRound.total_small_pool
    : 0;
  const isPaused = settings.isPaused[activeInterval];

  const liabilityBig = liveFeed?.liabilityBig ?? 0;
  const liabilitySmall = liveFeed?.liabilitySmall ?? 0;
  const currentOpenLiability = Math.max(liabilityBig, liabilitySmall);

  const projProfitBig = liveFeed?.projectedAdminProfitIfBig ?? (currentPool - liabilityBig);
  const projProfitSmall = liveFeed?.projectedAdminProfitIfSmall ?? (currentPool - liabilitySmall);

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
                MODE: FAIR DRAW
              </span>
            </h2>
            <p className="text-[11px] sm:text-xs text-slate-400">
              {sharedTable
                ? 'Live pools, liability and table limits for the shared draw.'
                : "Live pools, liability and pause control. Results come from the draw and can't be changed."}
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
              ৳{(currentRound?.total_big_pool ?? 0).toLocaleString()}
            </div>
            <div className="text-emerald-200 text-xs mt-2 font-mono">Pool • {currentRound?.multiplier_big.toFixed(2)}x</div>
            <div className="text-rose-400 text-xs mt-1 font-mono">Liability: ৳{liabilityBig.toFixed(0)}</div>
          </div>
          <div className="relative p-4 sm:p-6 bg-gradient-to-br from-indigo-500/30 to-indigo-700/10 border-3 border-indigo-400 rounded-2xl overflow-hidden">
            <div className="absolute top-2 right-2 text-indigo-400 text-xs font-black opacity-40">SMALL</div>
            <div className="text-indigo-300 text-xs sm:text-sm font-bold uppercase tracking-widest mb-1">0 - 4</div>
            <div className="font-mono text-3xl sm:text-5xl font-black text-white tracking-tight drop-shadow-2xl">
              ৳{(currentRound?.total_small_pool ?? 0).toLocaleString()}
            </div>
            <div className="text-indigo-200 text-xs mt-2 font-mono">Pool • {currentRound?.multiplier_small.toFixed(2)}x</div>
            <div className="text-rose-400 text-xs mt-1 font-mono">Liability: ৳{liabilitySmall.toFixed(0)}</div>
          </div>
        </div>
        <div className="mt-3 flex items-center justify-between text-sm font-mono">
          <span className="text-slate-400">Total Pool:</span>
          <span className="text-cyan-300 font-black text-lg">৳{currentPool.toLocaleString()}</span>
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
            Fixed odds · Big/Small ×1.94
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
              Pool: <strong className="text-white">৳{currentPool.toFixed(0)}</strong>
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
                ৳{(currentRound?.total_big_pool ?? 0).toLocaleString()}
              </div>
              <div className="text-[10px] sm:text-xs font-mono text-emerald-200/80 flex items-center justify-between">
                <span>Pool Amount</span>
                <span className="text-rose-400">Liab: ৳{liabilityBig.toFixed(0)}</span>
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
                ৳{(currentRound?.total_small_pool ?? 0).toLocaleString()}
              </div>
              <div className="text-[10px] sm:text-xs font-mono text-indigo-200/80 flex items-center justify-between">
                <span>Pool Amount</span>
                <span className="text-rose-400">Liab: ৳{liabilitySmall.toFixed(0)}</span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:gap-3 font-mono text-[11px] sm:text-xs">
            {[
              ['House result if BIG (5-9)', projProfitBig],
              ['House result if SMALL (0-4)', projProfitSmall],
            ].map(([label, v]) => (
              <div key={label as string} className="rounded-lg border border-slate-800 bg-slate-950/70 p-2.5">
                <span className="block text-[9px] uppercase text-slate-500 sm:text-[10px]">{label}</span>
                <span className={`font-bold ${(v as number) >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                  {(v as number) < 0 ? '-' : '+'}৳{Math.abs(v as number).toFixed(0)}
                </span>
              </div>
            ))}
          </div>
        </div>

        {sharedTable ? (
          <SharedTableControls activeInterval={activeInterval} {...sharedTable} />
        ) : (
          <>
            {/* Table Controls (5 Cols) */}
            <div className="lg:col-span-5 bg-slate-900/60 border border-slate-800 rounded-2xl p-4 sm:p-5 flex flex-col gap-4 sm:gap-5 shadow-lg">
              <div className="border-b border-slate-800 pb-3 flex items-center justify-between">
                <h3 className="text-xs sm:text-sm font-bold uppercase tracking-wider text-slate-200 flex items-center gap-2">
                  <Sliders className="w-4 h-4 text-amber-400" />
                  Table Controls
                </h3>
              </div>
    
              {/* Pause Game & Refund Switch */}
              <p className="text-[11px] sm:text-xs text-slate-500">
                Pausing stops this table's countdown and refunds every bet on the running round.
              </p>
              <div>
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
          </>
        )}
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
