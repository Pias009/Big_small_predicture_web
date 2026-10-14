import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Plus, Volume2, VolumeX, ShieldCheck, Check, ChevronDown, ChevronLeft, Gamepad2, Spade } from 'lucide-react';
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
  /** Lobby hides the table selector; game shows a back-to-lobby button. */
  variant: 'lobby' | 'game';
  onHome: () => void;
}

const INTERVAL_LABELS: Record<IntervalSeconds, string> = {
  30: '30 Sec',
  60: '1 Min',
  180: '3 Min',
  300: '5 Min',
};

const formatClock = (sec: number) =>
  `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;

const formatMoney = (n: number) =>
  n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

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
  variant,
  onHome,
}) => {
  const [isMuted, setIsMuted] = useState(() => soundManager.getMuted());
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointer = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMenuOpen(false);
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  const handleToggleSound = () => {
    const next = soundManager.toggleMuted();
    setIsMuted(next);
    if (!next) soundEffects.click();
  };

  const initials = currentUser.username.slice(0, 2).toUpperCase();

  return (
    <header className="rail sticky top-0 z-40 border-b border-gold-500/40 shadow-[0_10px_30px_-12px_rgb(0_0_0/0.9)]">
      <div className="mx-auto max-w-6xl px-4 lg:px-6">
        {/* App bar */}
        <div className="flex h-14 items-center justify-between gap-3">
          {/* Brand */}
          <div className="flex min-w-0 items-center gap-2.5">
            {variant === 'game' && (
              <button
                onClick={onHome}
                aria-label="Back to lobby"
                className="-ml-2 grid h-11 w-9 shrink-0 place-items-center rounded-full text-gold-300 transition-colors hover:bg-gold-500/10"
              >
                <ChevronLeft className="h-6 w-6" />
              </button>
            )}
            <button onClick={onHome} aria-label="ApexPredict lobby" className="flex min-w-0 items-center gap-2.5 rounded-full text-left">
            <div className="relative shrink-0">
              <div className="btn-gold grid h-9 w-9 place-items-center rounded-full ring-2 ring-gold-700/60">
                <Spade className="h-4 w-4 fill-current" />
              </div>
              <span
                aria-label={isConnected ? 'Live' : 'Offline'}
                className={`absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full ring-2 ring-rail-900 sm:hidden ${
                  isConnected ? 'bg-[#3ddc84]' : 'bg-loss-400'
                }`}
              />
            </div>
            <div className="hidden min-w-0 leading-tight sm:block">
              <div className="font-display text-[17px] font-bold tracking-[0.06em]">
                <span className="gold-text">APEX</span>
                <span className="text-fg"> PREDICT</span>
              </div>
              <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.2em] text-fg-dim">
                <span className={`h-1.5 w-1.5 rounded-full ${isConnected ? 'bg-[#3ddc84]' : 'bg-loss-400'}`} />
                {isConnected ? 'Live casino' : 'Offline'}
              </div>
            </div>
            </button>
          </div>

          {/* Wallet + account */}
          <div className="flex shrink-0 items-center gap-2">
            <div
              className={`relative flex h-10 items-center rounded-full border bg-black/40 pl-3.5 pr-1 transition-colors duration-300 ${
                balanceDelta?.type === 'plus'
                  ? 'border-gold-300 shadow-[0_0_18px_-4px] shadow-gold-400'
                  : 'border-gold-500/45'
              }`}
            >
              <div className="mr-2 flex flex-col items-end leading-none">
                <span className="text-[9px] font-semibold uppercase tracking-[0.18em] text-fg-dim">Chips</span>
                <span className="mt-0.5 font-display text-[15px] font-bold tabular text-fg">
                  ${formatMoney(currentUser.balance)}
                </span>
              </div>
              <button
                onClick={onOpenDeposit}
                aria-label="Open cashier"
                className="btn-gold grid h-8 w-8 place-items-center rounded-full transition-transform active:scale-90"
              >
                <Plus className="h-4 w-4 stroke-[3]" />
              </button>

              <AnimatePresence>
                {balanceDelta && (
                  <motion.span
                    key={balanceDelta.id}
                    initial={{ opacity: 0, y: -4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 4 }}
                    transition={{ duration: 0.2 }}
                    className={`pointer-events-none absolute -bottom-3.5 right-10 rounded-full px-2 py-0.5 text-[11px] font-bold tabular shadow-lg ${
                      balanceDelta.type === 'plus' ? 'btn-gold' : 'bg-rail-800 text-fg-muted ring-1 ring-gold-500/40'
                    }`}
                  >
                    {balanceDelta.type === 'plus' ? '+' : '−'}${balanceDelta.amount.toFixed(2)}
                  </motion.span>
                )}
              </AnimatePresence>
            </div>

            {/* Account menu */}
            <div className="relative" ref={menuRef}>
              <button
                onClick={() => setMenuOpen((o) => !o)}
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                aria-label="Account menu"
                className="flex h-10 items-center gap-1 rounded-full border border-gold-500/45 bg-black/40 pl-1 pr-2 transition-colors hover:border-gold-400"
              >
                <span className="grid h-8 w-8 place-items-center rounded-full bg-ink-700 text-xs font-bold text-gold-300 ring-1 ring-gold-500/50">
                  {initials}
                </span>
                <ChevronDown
                  className={`h-3.5 w-3.5 text-fg-muted transition-transform ${menuOpen ? 'rotate-180' : ''}`}
                />
              </button>

              <AnimatePresence>
                {menuOpen && (
                  <motion.div
                    role="menu"
                    initial={{ opacity: 0, y: -6, scale: 0.97 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: -6, scale: 0.97 }}
                    transition={{ duration: 0.16 }}
                    className="board absolute right-0 top-12 w-64 origin-top-right rounded-2xl p-2"
                  >
                    <p className="px-2.5 pb-1.5 pt-1.5 font-display text-[11px] font-semibold uppercase tracking-[0.16em] text-gold-400">
                      Switch player
                    </p>
                    <div className="max-h-56 overflow-y-auto">
                      {usersList.map((u) => {
                        const active = u.id === currentUser.id;
                        return (
                          <button
                            key={u.id}
                            role="menuitemradio"
                            aria-checked={active}
                            onClick={() => {
                              onSelectUser(u.id);
                              setMenuOpen(false);
                            }}
                            className={`flex min-h-11 w-full items-center gap-2.5 rounded-xl px-2.5 text-left text-sm transition-colors ${
                              active ? 'bg-gold-500/10 text-fg' : 'text-fg-muted hover:bg-white/[0.04]'
                            }`}
                          >
                            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-ink-700 text-[11px] font-bold text-gold-300 ring-1 ring-gold-500/40">
                              {u.username.slice(0, 2).toUpperCase()}
                            </span>
                            <span className="min-w-0 flex-1 truncate font-medium">{u.username}</span>
                            {active && <Check className="h-4 w-4 text-gold-400" />}
                          </button>
                        );
                      })}
                    </div>

                    <div className="my-1.5 h-px bg-gold-500/20" />

                    <button
                      role="menuitemcheckbox"
                      aria-checked={!isMuted}
                      onClick={handleToggleSound}
                      className="flex min-h-11 w-full items-center gap-2.5 rounded-xl px-2.5 text-sm text-fg-muted transition-colors hover:bg-white/[0.04]"
                    >
                      {isMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4 text-gold-400" />}
                      <span className="flex-1 text-left font-medium">Table sounds</span>
                      <span className={`text-xs font-semibold ${isMuted ? 'text-fg-dim' : 'text-gold-400'}`}>
                        {isMuted ? 'Off' : 'On'}
                      </span>
                    </button>

                    <button
                      role="menuitem"
                      onClick={() => {
                        onToggleViewMode(viewMode === 'player' ? 'admin' : 'player');
                        setMenuOpen(false);
                      }}
                      className="flex min-h-11 w-full items-center gap-2.5 rounded-xl px-2.5 text-sm text-fg-muted transition-colors hover:bg-white/[0.04]"
                    >
                      {viewMode === 'admin' ? <Gamepad2 className="h-4 w-4" /> : <ShieldCheck className="h-4 w-4" />}
                      <span className="flex-1 text-left font-medium">
                        {viewMode === 'admin' ? 'Back to table' : 'Pit boss console'}
                      </span>
                    </button>

                    <p className="px-2.5 pb-1 pt-2 text-[11px] text-fg-dim">18+ · Please play responsibly</p>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </div>

        {/* Table selector */}
        {variant === 'game' && (
        <nav aria-label="Game table" className="pb-3">
          <div className="grid grid-cols-4 gap-1 rounded-2xl border border-gold-500/30 bg-black/35 p-1">
            {intervals.map((sec) => {
              const active = activeInterval === sec;
              const remaining = intervalTimers[sec] ?? sec;
              const locked = remaining <= 5;

              return (
                <button
                  key={sec}
                  onClick={() => onSelectInterval(sec)}
                  aria-pressed={active}
                  className="relative flex min-h-12 flex-col items-center justify-center rounded-xl px-1 py-1.5"
                >
                  {active && (
                    <motion.span
                      layoutId="interval-pill"
                      transition={{ type: 'spring', stiffness: 500, damping: 38 }}
                      className="btn-gold absolute inset-0 rounded-xl"
                    />
                  )}
                  <span
                    className={`relative font-display text-[13px] font-bold leading-none tracking-wide ${
                      active ? 'text-[#2a1a02]' : 'text-fg-muted'
                    }`}
                  >
                    {INTERVAL_LABELS[sec]}
                  </span>
                  <span
                    className={`relative mt-1 text-[12px] font-semibold leading-none tabular ${
                      active ? (locked ? 'text-big-700' : 'text-[#4a3205]') : locked ? 'text-loss-400' : 'text-fg-dim'
                    }`}
                  >
                    {formatClock(remaining)}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>
        )}
      </div>
    </header>
  );
};
