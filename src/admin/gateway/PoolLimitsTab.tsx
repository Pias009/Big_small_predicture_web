import React, { useState, useEffect } from 'react';
import {
  PieChart,
  Clock,
  Gauge,
  TrendingUp,
  AlertTriangle,
  CheckCircle2,
  Shield,
  Layers,
  ArrowRight,
  Sparkles,
} from 'lucide-react';
import { type SimPoolAnalyticsDto } from './api';

interface PoolLimitsTabProps {
  analytics: SimPoolAnalyticsDto | null;
  loading: boolean;
  onRefresh: () => void;
}

export const PoolLimitsTab: React.FC<PoolLimitsTabProps> = ({
  analytics,
  loading,
  onRefresh,
}) => {
  const [countdown, setCountdown] = useState(analytics?.resetInSeconds || 0);

  useEffect(() => {
    if (analytics?.resetInSeconds) {
      setCountdown(analytics.resetInSeconds);
    }
  }, [analytics?.resetInSeconds]);

  useEffect(() => {
    const timer = setInterval(() => {
      setCountdown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const formatCountdown = (sec: number) => {
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s
      .toString()
      .padStart(2, '0')}`;
  };

  const items = analytics?.items || [];

  const totalCapacity = items.reduce((sum, item) => sum + item.dailyLimit, 0);
  const totalReceived = items.reduce((sum, item) => sum + item.dailyReceived, 0);
  const totalTxCount = items.reduce((sum, item) => sum + item.txCount, 0);
  const totalPercentage = totalCapacity > 0 ? Math.round((totalReceived / totalCapacity) * 100) : 0;

  const providerColor = (provider: string) => {
    switch (provider?.toUpperCase()) {
      case 'BKASH':
        return 'text-[#E2136E] bg-[#E2136E]/10 border-[#E2136E]/30';
      case 'NAGAD':
        return 'text-[#F7941D] bg-[#F7941D]/10 border-[#F7941D]/30';
      case 'ROCKET':
        return 'text-[#C084FC] bg-[#8C3494]/10 border-[#8C3494]/30';
      default:
        return 'text-slate-300 bg-slate-800 border-slate-700';
    }
  };

  const getBarColor = (pct: number) => {
    if (pct >= 90) return 'bg-rose-500 shadow-[0_0_12px_rgba(244,63,94,0.5)]';
    if (pct >= 70) return 'bg-amber-500 shadow-[0_0_12px_rgba(245,158,11,0.5)]';
    return 'bg-emerald-500 shadow-[0_0_12px_rgba(16,185,129,0.5)]';
  };

  return (
    <div className="space-y-6">
      {/* Top Pool Balancer Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Metric 1: Countdown to BST Reset */}
        <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-5 relative overflow-hidden">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span className="font-semibold uppercase tracking-wider">BST Reset Countdown</span>
            <Clock className="h-4 w-4 text-amber-400" />
          </div>
          <p className="mt-3 text-2xl font-black font-mono text-white tracking-wider">
            {formatCountdown(countdown)}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            Daily limit clears at 00:00:01 AM BST
          </p>
          <div className="absolute -right-4 -bottom-4 w-20 h-20 bg-amber-500/5 rounded-full blur-xl pointer-events-none" />
        </div>

        {/* Metric 2: Total Pool Volume */}
        <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-5 relative overflow-hidden">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span className="font-semibold uppercase tracking-wider">Total Daily Volume</span>
            <TrendingUp className="h-4 w-4 text-emerald-400" />
          </div>
          <p className="mt-3 text-2xl font-black font-mono text-white">
            ৳{totalReceived.toLocaleString()}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            of ৳{totalCapacity.toLocaleString()} total capacity ({totalPercentage}%)
          </p>
          <div className="absolute -right-4 -bottom-4 w-20 h-20 bg-emerald-500/5 rounded-full blur-xl pointer-events-none" />
        </div>

        {/* Metric 3: Total Transactions Today */}
        <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-5 relative overflow-hidden">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span className="font-semibold uppercase tracking-wider">Processed Receptions</span>
            <Gauge className="h-4 w-4 text-cyan-400" />
          </div>
          <p className="mt-3 text-2xl font-black font-mono text-white">
            {totalTxCount} <span className="text-sm font-normal text-slate-400">tx</span>
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            Spread across {items.length} active SIM cards
          </p>
          <div className="absolute -right-4 -bottom-4 w-20 h-20 bg-cyan-500/5 rounded-full blur-xl pointer-events-none" />
        </div>

        {/* Metric 4: Cap Health Guard */}
        <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-5 relative overflow-hidden">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span className="font-semibold uppercase tracking-wider">MFS Anti-Cap Status</span>
            <Shield className="h-4 w-4 text-indigo-400" />
          </div>
          <div className="mt-3 flex items-center gap-2">
            <CheckCircle2 className="h-6 w-6 text-emerald-400" />
            <span className="text-base font-bold text-white">Protected</span>
          </div>
          <p className="mt-1 text-[11px] text-slate-500">
            Automatic overflow routing prevents personal SIM limits
          </p>
          <div className="absolute -right-4 -bottom-4 w-20 h-20 bg-indigo-500/5 rounded-full blur-xl pointer-events-none" />
        </div>
      </div>

      {/* SIM Pool Limit Balancer Cards */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900 overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-800 bg-slate-950/60 px-6 py-4">
          <div>
            <h3 className="text-sm font-bold text-white">Active SIM Capacity & Limit Balancer</h3>
            <p className="text-xs text-slate-400">
              Visual meters monitoring daily intake vs operator caps (৳25,000 / 50 tx per personal SIM)
            </p>
          </div>
          <span className="rounded-full bg-slate-800 px-3 py-1 text-xs font-semibold text-slate-300">
            {items.length} SIM Channels
          </span>
        </div>

        <div className="p-6 space-y-6">
          {items.length === 0 ? (
            <div className="py-12 text-center text-slate-500 text-xs">
              No SIM channels configured. Please register a device with at least one SIM.
            </div>
          ) : (
            items.map((item, index) => {
              const isOverLimit = item.percentage >= 100;
              const isNearLimit = item.percentage >= 80;

              return (
                <div
                  key={item.channelId}
                  className="rounded-xl border border-slate-800/80 bg-slate-950/60 p-5 space-y-4 hover:border-slate-700 transition-colors"
                >
                  {/* Top SIM Info */}
                  <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
                    <div className="flex items-center gap-3">
                      <span className="grid h-8 w-8 place-items-center rounded-lg bg-slate-800 font-mono text-xs font-bold text-slate-400">
                        #{index + 1}
                      </span>
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-sm font-bold text-white">
                            {item.phoneNumber}
                          </span>
                          <span
                            className={`rounded border px-2 py-0.5 text-[10px] font-bold ${providerColor(
                              item.provider
                            )}`}
                          >
                            {item.provider}
                          </span>
                          <span className="text-[11px] text-slate-400 uppercase font-mono">
                            Slot {item.simSlot} • {item.channelType}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          Host Device: <span className="text-slate-300">{item.deviceName}</span> ({item.deviceKey})
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {isOverLimit ? (
                        <span className="flex items-center gap-1 rounded-full bg-rose-500/15 border border-rose-500/30 px-2.5 py-1 text-[11px] font-bold text-rose-400">
                          <AlertTriangle className="h-3.5 w-3.5" />
                          DAILY LIMIT REACHED
                        </span>
                      ) : isNearLimit ? (
                        <span className="flex items-center gap-1 rounded-full bg-amber-500/15 border border-amber-500/30 px-2.5 py-1 text-[11px] font-bold text-amber-400">
                          <AlertTriangle className="h-3.5 w-3.5" />
                          NEAR CAP (&gt;80%)
                        </span>
                      ) : (
                        <span className="flex items-center gap-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-1 text-[11px] font-bold text-emerald-400">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          CAPACITY HEALTHY
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Meter 1: Daily Volume */}
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-xs">
                      <span className="text-slate-400">
                        Daily Volume: <strong className="text-white font-mono">৳{item.dailyReceived.toLocaleString()}</strong> / ৳{item.dailyLimit.toLocaleString()}
                      </span>
                      <span className="font-mono font-bold text-slate-200">{item.percentage}%</span>
                    </div>
                    <div className="h-2.5 w-full rounded-full bg-slate-900 overflow-hidden border border-slate-800">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${getBarColor(
                          item.percentage
                        )}`}
                        style={{ width: `${Math.min(100, item.percentage)}%` }}
                      />
                    </div>
                  </div>

                  {/* Meter 2: Tx Count */}
                  <div className="flex items-center justify-between text-xs pt-1 border-t border-slate-800/60">
                    <span className="text-slate-400">
                      Daily Inbound Transactions:{' '}
                      <strong className="text-white font-mono">{item.txCount}</strong> / {item.txMax} max
                    </span>
                    <span className="text-[11px] text-slate-500">
                      Remaining Safe Receptions:{' '}
                      <strong className="text-slate-300 font-mono">
                        {Math.max(0, item.txMax - item.txCount)}
                      </strong>
                    </span>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
