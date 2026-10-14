import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { Bell, BellRing, Gift, Home, LayoutGrid, Lock, Trophy, Users, Wallet, Coins, Radio, Megaphone } from 'lucide-react';
import type { IntervalSeconds, LiveFeedBet, PlatformStats, Round, User } from '../../types/game';
import { NumberBall } from '../NumberBall';
import { SectionTitle } from '../Casino';
import { Sheet } from '../Sheet';
import { BannerCarousel } from './BannerCarousel';
import { GameArt } from './GameArt';
import { CATEGORY_LABELS, COMING_SOON_GAMES, type GameCategory, type GameInfo } from './games';

interface LobbyProps {
  currentUser: User;
  stats: PlatformStats;
  intervals: IntervalSeconds[];
  intervalTimers: Record<IntervalSeconds, number>;
  recentRounds: Round[];
  liveBets: LiveFeedBet[];
  onPlay: (interval?: IntervalSeconds) => void;
  onOpenCashier: () => void;
  notify: (type: 'success' | 'error' | 'info', message: string) => void;
}

const INTERVAL_LABELS: Record<IntervalSeconds, string> = { 30: '30 Sec', 60: '1 Min', 180: '3 Min', 300: '5 Min' };
const formatClock = (sec: number) =>
  `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;
const compactMoney = (n: number) =>
  n >= 1_000_000 ? `$${(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `$${(n / 1000).toFixed(1)}K` : `$${Math.round(n)}`;

const NOTIFY_KEY = 'apex_notify_games';
const readNotify = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(NOTIFY_KEY) || '[]');
  } catch {
    return [];
  }
};

const PROMOS = [
  { title: 'Weekend reload', body: '50% extra chips every Saturday and Sunday.', Icon: Gift, tint: 'from-[#8f1520] to-[#3d050b]' },
  { title: 'Big/Small Masters', body: 'Climb the leaderboard for a share of the prize pool.', Icon: Trophy, tint: 'from-[#7a5016] to-[#2a1806]' },
  { title: 'Bring a friend', body: 'You both get bonus chips when they place a first bet.', Icon: Users, tint: 'from-[#23366e] to-[#0a1230]' },
];

type NavId = 'home' | 'games' | 'promos';

export const Lobby: React.FC<LobbyProps> = ({
  currentUser,
  stats,
  intervals,
  intervalTimers,
  recentRounds,
  liveBets,
  onPlay,
  onOpenCashier,
  notify,
}) => {
  const [category, setCategory] = useState<'all' | GameCategory>('all');
  const [soonGame, setSoonGame] = useState<GameInfo | null>(null);
  const [notifyList, setNotifyList] = useState<string[]>(readNotify);
  const [nav, setNav] = useState<NavId>('home');

  const games = useMemo(
    () => (category === 'all' ? COMING_SOON_GAMES : COMING_SOON_GAMES.filter((g) => g.category === category)),
    [category]
  );

  const toggleNotify = (id: string, name: string) => {
    const next = notifyList.includes(id) ? notifyList.filter((g) => g !== id) : [...notifyList, id];
    setNotifyList(next);
    try {
      localStorage.setItem(NOTIFY_KEY, JSON.stringify(next));
    } catch {
      /* per-viewer convenience only */
    }
    if (!notifyList.includes(id)) notify('success', `We'll let you know when ${name} opens`);
  };

  const scrollToId = (id: NavId) => {
    setNav(id);
    if (id === 'home') window.scrollTo({ top: 0, behavior: 'smooth' });
    else document.getElementById(`lobby-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const ticker = liveBets.slice(0, 12);

  return (
    <>
      <div className="space-y-6 lg:space-y-8">
        {/* Greeting */}
        <div className="flex items-end justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs text-fg-dim">Welcome back,</p>
            <h1 className="truncate font-display text-xl font-bold tracking-[0.04em] text-fg">{currentUser.username}</h1>
          </div>
          <button
            onClick={onOpenCashier}
            className="flex h-10 shrink-0 items-center gap-2 rounded-full border border-gold-500/45 bg-black/30 px-4 text-sm font-semibold text-gold-200 transition-colors hover:border-gold-400"
          >
            <Wallet className="h-4 w-4" />
            Cashier
          </button>
        </div>

        <BannerCarousel
          nextDrawSeconds={intervalTimers[30] ?? 30}
          recentRounds={recentRounds}
          onPlay={() => onPlay(30)}
        />

        {/* Floor stats + live ticker */}
        <section aria-label="Casino floor" onClick={() => onPlay(30)} className="surface cursor-pointer overflow-hidden rounded-3xl transition-colors hover:border-gold-400/60">
          <div className="grid grid-cols-3 divide-x divide-gold-500/15">
            {[
              { label: 'Players online', value: stats.activePlayers.toLocaleString(), Icon: Users },
              { label: 'Total wagered', value: compactMoney(stats.totalVolume), Icon: Coins },
              { label: 'Live tables', value: String(intervals.length), Icon: Radio },
            ].map(({ label, value, Icon }) => (
              <div key={label} className="flex flex-col items-center px-2 py-3 text-center">
                <Icon className="mb-1 h-4 w-4 text-gold-400" />
                <span className="font-display text-lg font-semibold tabular text-fg">{value}</span>
                <span className="text-[11px] text-fg-dim">{label}</span>
              </div>
            ))}
          </div>
          <div className="flex items-center gap-3 border-t border-gold-500/15 bg-black/30 py-2.5 pl-4">
            <span className="flex shrink-0 items-center gap-1.5 font-display text-[11px] font-semibold uppercase tracking-[0.16em] text-gold-300">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#3ddc84]" />
              Live
            </span>
            <div className={`relative min-w-0 flex-1 overflow-hidden ${ticker.length ? '[mask-image:linear-gradient(90deg,transparent,#000_8%,#000_92%,transparent)]' : ''}`}>
              {ticker.length === 0 ? (
                <span className="block truncate pr-4 text-xs text-fg-muted">Bets will stream in here as players join the tables</span>
              ) : (
                <div className="flex w-max animate-marquee gap-6 pr-6">
                  {[...ticker, ...ticker].map((b, i) => (
                    <span key={`${b.id}-${i}`} className="flex shrink-0 items-center gap-1.5 text-xs text-fg-muted">
                      <span className="font-semibold text-fg">{b.username}</span>
                      bet
                      <span className="font-semibold tabular text-gold-300">${b.amount.toLocaleString()}</span>
                      on
                      <span className={b.choice === 'BIG' ? 'font-semibold text-big-300' : 'font-semibold text-fg'}>
                        {b.choice === 'BIG' ? 'Big' : 'Small'}
                      </span>
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Featured live game */}
        <section aria-label="Live now" className="board relative overflow-hidden rounded-3xl p-4 sm:p-6">
          <div className="pointer-events-none absolute -right-20 -top-24 h-64 w-64 rounded-full bg-big-600/25 blur-3xl" />
          <div className="relative flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
            <button onClick={() => onPlay(30)} aria-label="Play Big/Small" className="flex items-center gap-4 rounded-2xl text-left">
              <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-2xl border border-gold-500/50 bg-[radial-gradient(120%_120%_at_30%_20%,#8f1520,#2a0508)]">
                <GameArt kind="bigsmall" />
              </div>
              <div className="min-w-0">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#0f8a4f]/20 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-[#7ff0b4] ring-1 ring-[#3ddc84]/40">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#3ddc84]" />
                  Live now
                </span>
                <h2 className="mt-1.5 font-display text-2xl font-bold tracking-[0.04em] text-fg">
                  Big <span className="gold-text">/</span> Small
                </h2>
                <div className="mt-1 flex items-center gap-1">
                  {recentRounds.slice(0, 6).map((r) => (
                    <NumberBall key={r.id} digit={r.winning_digit ?? 0} size="sm" />
                  ))}
                  {recentRounds.length === 0 && <span className="text-xs text-fg-dim">Numbers 0–9 · first draw soon</span>}
                </div>
              </div>
            </button>

            <div className="lg:w-[52%]">
              <p className="mb-2 text-xs text-fg-dim">Choose a table to join</p>
              <div className="grid grid-cols-4 gap-2">
                {intervals.map((sec) => {
                  const remaining = intervalTimers[sec] ?? sec;
                  const locked = remaining <= 5;
                  return (
                    <button
                      key={sec}
                      onClick={() => onPlay(sec)}
                      className="flex min-h-14 flex-col items-center justify-center rounded-xl border border-gold-500/35 bg-black/40 transition-colors hover:border-gold-300 hover:bg-gold-500/10"
                    >
                      <span className="font-display text-[13px] font-bold text-fg">{INTERVAL_LABELS[sec]}</span>
                      <span className={`mt-0.5 text-xs font-semibold tabular ${locked ? 'text-loss-400' : 'text-gold-300'}`}>
                        {formatClock(remaining)}
                      </span>
                    </button>
                  );
                })}
              </div>
              <button
                onClick={() => onPlay(30)}
                className="btn-gold mt-3 h-12 w-full rounded-2xl font-display text-sm font-bold uppercase tracking-[0.1em] transition-transform active:scale-[0.98]"
              >
                Play Big/Small now
              </button>
            </div>
          </div>
        </section>

        {/* Games */}
        <section id="lobby-games" aria-label="Games" className="scroll-mt-20">
          <SectionTitle sub="New tables open regularly">Game floor</SectionTitle>

          <div className="no-scrollbar -mx-4 mb-4 flex gap-2 overflow-x-auto px-4">
            {(Object.keys(CATEGORY_LABELS) as ('all' | GameCategory)[]).map((c) => {
              const active = category === c;
              return (
                <button
                  key={c}
                  onClick={() => setCategory(c)}
                  aria-pressed={active}
                  className={`h-10 shrink-0 rounded-full px-4 text-sm font-semibold transition-colors ${
                    active ? 'btn-gold' : 'border border-gold-500/30 bg-black/25 text-fg-muted hover:border-gold-400/60 hover:text-fg'
                  }`}
                >
                  {CATEGORY_LABELS[c]}
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
            {(category === 'all' || category === 'live') && (
              <motion.button
                key="bigsmall"
                layout
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.3 }}
                onClick={() => onPlay(30)}
                className="group overflow-hidden rounded-2xl border border-gold-400/80 bg-ink-900 text-left shadow-[0_0_24px_-8px_rgb(233_194_91/0.6)] transition-[border-color,transform] duration-200 hover:-translate-y-1 hover:border-gold-300 active:scale-[0.98]"
              >
                <div className="relative aspect-[4/3] bg-[radial-gradient(120%_90%_at_50%_20%,#8f1520,#2a0508)]">
                  <GameArt kind="bigsmall" />
                  <span className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-full bg-[#0f8a4f] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white ring-1 ring-[#3ddc84]">
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" />
                    Live
                  </span>
                </div>
                <div className="border-t border-gold-500/30 px-3 py-2.5">
                  <span className="block truncate font-display text-[14px] font-semibold tracking-[0.03em] text-gold-200">Big / Small</span>
                  <span className="block truncate text-xs text-fg-muted">Play now · draws every 30s</span>
                </div>
              </motion.button>
            )}
            {games.map((g, i) => (
              <motion.button
                key={g.id}
                layout
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.3, delay: Math.min(i, 8) * 0.03 }}
                onClick={() => setSoonGame(g)}
                className="group overflow-hidden rounded-2xl border border-gold-500/30 bg-ink-900 text-left shadow-[0_14px_30px_-18px_rgb(0_0_0/0.9)] transition-[border-color,transform] duration-200 hover:-translate-y-1 hover:border-gold-400/80 active:scale-[0.98]"
              >
                <div className={`relative aspect-[4/3] ${g.tint}`}>
                  <GameArt kind={g.id} />
                  <span className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-full bg-black/60 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-gold-200 ring-1 ring-gold-500/40 backdrop-blur">
                    <Lock className="h-3 w-3" />
                    Soon
                  </span>
                </div>
                <div className="border-t border-gold-500/20 px-3 py-2.5">
                  <span className="block truncate font-display text-[14px] font-semibold tracking-[0.03em] text-fg">{g.name}</span>
                  <span className="block truncate text-xs text-fg-dim">{g.tagline}</span>
                </div>
              </motion.button>
            ))}
          </div>
        </section>

        {/* Promotions */}
        <section id="lobby-promos" aria-label="Promotions" className="scroll-mt-20">
          <SectionTitle sub="Offers for players at our tables">Promotions</SectionTitle>
          <div className="no-scrollbar -mx-4 flex snap-x gap-3 overflow-x-auto px-4 lg:mx-0 lg:grid lg:grid-cols-3 lg:px-0">
            {PROMOS.map(({ title, body, Icon, tint }) => (
              <button
                key={title}
                onClick={() => onPlay(30)}
                className={`relative w-[78%] shrink-0 snap-start overflow-hidden rounded-2xl border border-gold-500/35 bg-gradient-to-br p-4 text-left transition-colors hover:border-gold-300 sm:w-[46%] lg:w-auto ${tint}`}
              >
                <Icon className="absolute -right-3 -top-3 h-24 w-24 text-gold-300/15" strokeWidth={1.2} />
                <span className="btn-gold mb-3 grid h-10 w-10 place-items-center rounded-full">
                  <Icon className="h-5 w-5" />
                </span>
                <span className="block font-display text-base font-bold tracking-[0.03em] text-fg">{title}</span>
                <span className="mt-1 block text-sm leading-snug text-fg-muted">{body}</span>
                <span className="mt-3 inline-block text-xs font-semibold uppercase tracking-[0.14em] text-gold-300">Play Big/Small →</span>
              </button>
            ))}
          </div>
        </section>

        {/* Responsible play */}
        <section className="rounded-3xl border border-gold-500/20 bg-black/25 p-4 text-center sm:p-5">
          <p className="font-display text-sm font-semibold uppercase tracking-[0.16em] text-gold-300">18+ · Play responsibly</p>
          <p className="mx-auto mt-1 max-w-md text-balance text-xs leading-relaxed text-fg-dim">
            Set a budget before you sit down and take regular breaks. Gambling should stay fun.
          </p>
        </section>
      </div>

      {/* Lobby tab bar (mobile) */}
      <nav aria-label="Lobby" className="rail pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-gold-500/30 lg:hidden">
        <div className="mx-auto grid h-16 max-w-md grid-cols-4">
          {(
            [
              { id: 'home', label: 'Home', Icon: Home, onClick: () => scrollToId('home') },
              { id: 'games', label: 'Games', Icon: LayoutGrid, onClick: () => scrollToId('games') },
              { id: 'promos', label: 'Promos', Icon: Megaphone, onClick: () => scrollToId('promos') },
              { id: 'cashier', label: 'Cashier', Icon: Wallet, onClick: onOpenCashier },
            ] as const
          ).map(({ id, label, Icon, onClick }) => {
            const active = nav === id;
            return (
              <button key={id} onClick={onClick} aria-current={active ? 'page' : undefined} className="relative flex flex-col items-center justify-center gap-1">
                {active && <span className="absolute top-0 h-0.5 w-10 rounded-full bg-gradient-to-r from-gold-600 via-gold-300 to-gold-600" />}
                <Icon className={`h-[22px] w-[22px] ${active ? 'text-gold-300' : 'text-fg-dim'}`} />
                <span className={`font-display text-[11px] font-semibold uppercase tracking-[0.1em] ${active ? 'text-gold-200' : 'text-fg-dim'}`}>
                  {label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Coming soon */}
      <Sheet
        open={!!soonGame}
        onClose={() => setSoonGame(null)}
        title={soonGame?.name ?? ''}
        subtitle={soonGame ? `${CATEGORY_LABELS[soonGame.category]} · ${soonGame.tagline}` : ''}
      >
        {soonGame && (
          <>
            <div className={`relative mb-4 aspect-[16/9] overflow-hidden rounded-2xl border border-gold-500/40 ${soonGame.tint}`}>
              <GameArt kind={soonGame.id} />
              <span className="btn-gold absolute left-3 top-3 rounded-full px-3 py-1 font-display text-[11px] font-bold uppercase tracking-[0.14em]">
                Coming soon
              </span>
            </div>
            <p className="mb-5 text-sm leading-relaxed text-fg-muted">
              The dealer is still shuffling. {soonGame.name} opens on the floor soon. Tap below and we'll tell you the
              moment the table is live.
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => toggleNotify(soonGame.id, soonGame.name)}
                aria-pressed={notifyList.includes(soonGame.id)}
                className={`flex h-12 items-center justify-center gap-2 rounded-2xl border text-sm font-semibold transition-colors ${
                  notifyList.includes(soonGame.id)
                    ? 'border-gold-300 bg-gold-500/15 text-gold-200'
                    : 'border-gold-500/40 bg-black/30 text-fg hover:border-gold-400'
                }`}
              >
                {notifyList.includes(soonGame.id) ? <BellRing className="h-4 w-4" /> : <Bell className="h-4 w-4" />}
                {notifyList.includes(soonGame.id) ? 'On the list' : 'Notify me'}
              </button>
              <button
                onClick={() => {
                  setSoonGame(null);
                  onPlay(30);
                }}
                className="btn-gold h-12 rounded-2xl font-display text-[13px] font-bold uppercase tracking-[0.08em]"
              >
                Play Big/Small
              </button>
            </div>
          </>
        )}
      </Sheet>
    </>
  );
};
