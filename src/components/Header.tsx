import React, { useState } from 'react';
import {
  TrendingUp,
  ShieldCheck,
  Wallet,
  PlusCircle,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { User, IntervalSeconds } from '../types/game';
import { soundManager, soundEffects } from '../utils/audio';

interface HeaderProps {
  currentUser: User;
  usersList: User[];
  activeInterval: IntervalSeconds;
  intervals: IntervalSeconds[];
  onSelectInterval: (interval: IntervalSeconds) => void;
  onSelectUser: (userId: string) => void;
  onOpenDeposit: () => void;
  viewMode: 'player' | 'admin';
  onToggleViewMode: (mode: 'player' | 'admin') => void;
  isConnected: boolean;
  intervalTimers: Record<IntervalSeconds, number>;
  balanceDelta?: { amount: number; type: 'plus' | 'minus'; id: number } | null;
}

export const Header: React.FC<HeaderProps> = ({
  currentUser,
  usersList,
  activeInterval,
  intervals,
  onSelectInterval,
  onSelectUser,
  onOpenDeposit,
  viewMode,
  onToggleViewMode,
  isConnected,
  intervalTimers,
  balanceDelta,
}) => {
  const [isMuted, setIsMuted] = useState(() => soundManager.getMuted());

  const handleToggleSound = () => {
    const next = soundManager.toggleMuted();
    setIsMuted(next);
    if (!next) soundEffects.click();
  };

  const getIntervalLabel = (sec: IntervalSeconds) => {
    switch (sec) {
      case 30:
        return '30s';
      case 60:
        return '1m';
      case 180:
        return '3m';
      case 300:
        return '5m';
      default:
        return `${sec}s`;
    }
  };

  return (
    <header className="sticky top-0 z-40 border-b border-slate-800/80 bg-slate-950/90 backdrop-blur-md">
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
        {/* Main Header Bar */}
        <div className="flex items-center justify-between h-14 sm:h-16 gap-2 sm:gap-4">
          {/* Brand Logo */}
          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-gradient-to-tr from-emerald-500 via-teal-500 to-indigo-600 flex items-center justify-center shadow-lg shadow-emerald-500/20 ring-1 ring-emerald-400/30 shrink-0">
              <TrendingUp className="w-4 h-4 sm:w-5 sm:h-5 text-slate-950 stroke-[2.5]" />
            </div>
            <div>
              <div className="flex items-center gap-1.5 sm:gap-2">
                <span className="font-extrabold text-base sm:text-lg tracking-tight bg-gradient-to-r from-white via-slate-100 to-slate-400 bg-clip-text text-transparent">
                  APEX<span className="text-emerald-400">PREDICT</span>
                </span>
                <span className="inline-flex items-center gap-1 text-[9px] sm:text-[10px] font-mono font-medium px-1.5 py-0.5 rounded bg-emerald-950/80 text-emerald-400 border border-emerald-800/60">
                  <span className={`w-1.5 h-1.5 rounded-full ${isConnected ? 'bg-emerald-400 animate-pulse' : 'bg-rose-500'}`} />
                  <span className="hidden xs:inline">{isConnected ? 'LIVE' : 'OFFLINE'}</span>
                </span>
              </div>
            </div>
          </div>

          {/* Desktop Interval Selector Tabs */}
          <div className="hidden md:flex items-center p-1 bg-slate-900/90 border border-slate-800 rounded-xl">
            {intervals.map((sec) => {
              const active = activeInterval === sec;
              const remaining = intervalTimers[sec] ?? sec;
              const isLocked = remaining <= 5;

              return (
                <button
                  key={sec}
                  onClick={() => onSelectInterval(sec)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all relative whitespace-nowrap cursor-pointer ${
                    active
                      ? 'bg-slate-800 text-white shadow-sm ring-1 ring-slate-700'
                      : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/50'
                  }`}
                >
                  <span className={active ? 'text-emerald-400' : ''}>{getIntervalLabel(sec)}</span>
                  <span
                    className={`font-mono text-[11px] px-1 rounded ${
                      isLocked
                        ? 'bg-rose-950 text-rose-400 font-bold animate-pulse'
                        : 'bg-slate-950/60 text-slate-400'
                    }`}
                  >
                    {remaining}s
                  </span>
                </button>
              );
            })}
          </div>

          {/* User Balance Display & Controls */}
          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            {/* Live Synchronized Wallet Balance Pill */}
            <div
              className={`relative flex items-center gap-1.5 sm:gap-2 px-2 sm:px-3 py-1 sm:py-1.5 rounded-xl border transition-all duration-300 ${
                balanceDelta?.type === 'plus'
                  ? 'bg-emerald-950/50 border-emerald-400 shadow-lg shadow-emerald-500/25 ring-1 ring-emerald-400'
                  : balanceDelta?.type === 'minus'
                  ? 'bg-slate-900/90 border-amber-500/70 shadow-sm'
                  : 'bg-slate-900/90 border-slate-800'
              }`}
            >
              <div className="w-5 h-5 sm:w-6 sm:h-6 rounded-lg bg-emerald-500/10 flex items-center justify-center text-emerald-400 shrink-0">
                <Wallet className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
              </div>
              <div className="flex flex-col text-right">
                <span className="text-[9px] sm:text-[10px] text-slate-400 uppercase tracking-wider font-medium hidden xs:block">
                  Wallet
                </span>
                <span className="font-mono font-bold text-xs sm:text-sm text-emerald-400 tracking-tight">
                  ${currentUser.balance.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
              </div>
              <button
                onClick={onOpenDeposit}
                title="Top up balance"
                className="p-1 rounded-md text-emerald-400 hover:text-emerald-300 hover:bg-emerald-500/10 transition-colors cursor-pointer min-h-[32px] min-w-[32px] flex items-center justify-center"
              >
                <PlusCircle className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              </button>

              {/* Floating Instant Delta Indicator */}
              {balanceDelta && (
                <div
                  key={balanceDelta.id}
                  className={`absolute -bottom-4 right-1 sm:right-2 font-mono text-[10px] font-extrabold px-1.5 py-0.5 rounded shadow-lg pointer-events-none animate-in fade-in slide-in-from-top-1 duration-200 ${
                    balanceDelta.type === 'plus'
                      ? 'bg-emerald-500 text-slate-950 ring-1 ring-emerald-300'
                      : 'bg-amber-950 text-amber-300 border border-amber-600'
                  }`}
                >
                  {balanceDelta.type === 'plus'
                    ? `+$${balanceDelta.amount.toFixed(2)}`
                    : `-$${balanceDelta.amount.toFixed(2)}`}
                </div>
              )}
            </div>

            {/* Sound Effects Toggle Button */}
            <button
              onClick={handleToggleSound}
              title={isMuted ? 'Unmute Sound FX' : 'Mute Sound FX'}
              className={`p-1.5 sm:p-2 rounded-xl border transition-colors cursor-pointer min-h-[36px] min-w-[36px] flex items-center justify-center ${
                isMuted
                  ? 'bg-slate-900 border-slate-800 text-slate-500 hover:text-slate-300'
                  : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400 hover:bg-emerald-500/20'
              }`}
            >
              {isMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
            </button>

            {/* Profile / User Switcher */}
            <div className="relative group">
              <select
                aria-label="Switch User"
                value={currentUser.id}
                onChange={(e) => onSelectUser(e.target.value)}
                className="appearance-none bg-slate-900/90 border border-slate-800 text-slate-300 text-[11px] sm:text-xs font-medium pl-6 sm:pl-7 pr-5 sm:pr-6 py-1.5 sm:py-2 rounded-xl hover:border-slate-700 cursor-pointer focus:outline-none focus:ring-1 focus:ring-emerald-500 transition-colors max-w-[85px] sm:max-w-none truncate min-h-[36px]"
              >
                {usersList.map((u) => (
                  <option key={u.id} value={u.id} className="bg-slate-900 text-slate-200">
                    {u.username}
                  </option>
                ))}
              </select>
              <div className="absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none text-slate-400">
                <Users className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
              </div>
            </div>

            {/* View Mode Toggle: Player vs Admin */}
            <button
              onClick={() => onToggleViewMode(viewMode === 'player' ? 'admin' : 'player')}
              className={`flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-xl text-[11px] sm:text-xs font-semibold border transition-all cursor-pointer min-h-[36px] ${
                viewMode === 'admin'
                  ? 'bg-amber-500/15 text-amber-400 border-amber-500/40 hover:bg-amber-500/25'
                  : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{viewMode === 'admin' ? 'Exit Admin' : 'Admin'}</span>
            </button>
          </div>
        </div>

        {/* Mobile Interval Selector Tabs Row */}
        <div className="flex md:hidden items-center justify-between pb-2.5 pt-0.5 gap-1.5 overflow-x-auto no-scrollbar">
          {intervals.map((sec) => {
            const active = activeInterval === sec;
            const remaining = intervalTimers[sec] ?? sec;
            const isLocked = remaining <= 5;

            return (
              <button
                key={sec}
                onClick={() => onSelectInterval(sec)}
                className={`flex-1 flex items-center justify-center gap-1.5 py-2 px-2 rounded-xl text-xs font-semibold transition-all cursor-pointer min-h-[44px] ${
                  active
                    ? 'bg-slate-800 text-white border border-slate-700 shadow-sm'
                    : 'bg-slate-900/80 border border-slate-800/80 text-slate-400'
                }`}
              >
                <span className={active ? 'text-emerald-400 font-bold' : ''}>{getIntervalLabel(sec)}</span>
                <span
                  className={`font-mono text-[10px] px-1.5 py-0.5 rounded ${
                    isLocked
                      ? 'bg-rose-950 text-rose-400 font-bold animate-pulse'
                      : 'bg-slate-950/80 text-slate-400'
                  }`}
                >
                  {remaining}s
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </header>
  );
};
