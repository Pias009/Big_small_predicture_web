import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  CalendarCheck,
  ChevronLeft,
  ChevronRight,
  Download,
  Gamepad2,
  Gift,
  Headset,
  LayoutGrid,
  Lock,
  Ticket,
  Trophy,
  Tv,
  Volleyball,
  X,
  Zap,
} from 'lucide-react';
import { TopBar, IconButton, NoticeBar } from '../ui/Bars';
import { Ball } from '../ui/Ball';
import { GameArt } from '../ui/GameArt';
import { CASINO, CATEGORIES, INSTANT, JACKPOT, LOTTERY, type Category, type GameTile } from '../ui/catalog';
import { clock, money } from '../ui/format';
import { useInstallPrompt } from '../ui/install';

interface HomePageProps {
  nextDrawSeconds: number;
  recentDigits: number[];
  notice: string;
  onPlay: () => void;
  onSoon: (tile: GameTile | { name: string }) => void;
  onNoticeDetail: () => void;
  onSupport: () => void;
  onInstallHelp: () => void;
}

const CATEGORY_ICON: Record<Category, typeof Ticket> = {
  all: LayoutGrid,
  lottery: Ticket,
  slots: Gamepad2,
  casino: Tv,
  instant: Zap,
  sports: Volleyball,
};

/* ------------------------------------------------------------------ banners */

interface Slide {
  id: string;
  eyebrow: string;
  title: string;
  body: string;
  bg: string;
  art: React.ReactNode;
}

const Banners: React.FC<{ onPlay: () => void; nextDrawSeconds: number; recentDigits: number[] }> = ({
  onPlay,
  nextDrawSeconds,
  recentDigits,
}) => {
  const trackRef = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const reduce = useReducedMotion();

  const slides: Slide[] = [
    {
      id: 'wingo',
      eyebrow: 'Live now',
      title: 'WinGo · Big or Small',
      body: `Next draw in ${clock(nextDrawSeconds)}`,
      bg: 'bg-[linear-gradient(120deg,#7a35e8_0%,#b44fe0_45%,#ff5fa2_100%)]',
      art: (
        <>
          {recentDigits.slice(0, 3).map((d, i) => (
            <Ball
              key={i}
              digit={d}
              size={[64, 48, 40][i]}
              className={`absolute drop-shadow-xl ${['right-[10%] top-[14%]', 'right-[36%] top-[46%]', 'right-[4%] top-[58%]'][i]}`}
            />
          ))}
        </>
      ),
    },
    {
      id: 'streak',
      eyebrow: 'Member activities',
      title: 'Winning Streak',
      body: 'Earn more with every win and climb the leaderboard',
      bg: 'bg-[linear-gradient(120deg,#ff7a00_0%,#ffb000_55%,#ffd84a_100%)]',
      art: (
        <Trophy
          className="absolute right-[8%] top-1/2 h-[70%] w-auto -translate-y-1/2 text-white drop-shadow-[0_8px_16px_rgb(184_80_0/0.5)]"
          strokeWidth={1.4}
        />
      ),
    },
    {
      id: 'welcome',
      eyebrow: 'New member',
      title: 'Welcome Bonus',
      body: 'Sign up, pick a colour and play your first round',
      bg: 'bg-[linear-gradient(120deg,#0a9a52_0%,#17b866_45%,#5ee7a8_100%)]',
      art: <Gift className="absolute right-[8%] top-1/2 h-[66%] w-auto -translate-y-1/2 text-white drop-shadow-xl" strokeWidth={1.4} />,
    },
    {
      id: 'checkin',
      eyebrow: 'Every day',
      title: 'Daily Check-in',
      body: 'Come back daily and keep your streak going',
      bg: 'bg-[linear-gradient(120deg,#1f63e0_0%,#2f80ff_45%,#5ee0ff_100%)]',
      art: (
        <CalendarCheck className="absolute right-[8%] top-1/2 h-[64%] w-auto -translate-y-1/2 text-white drop-shadow-xl" strokeWidth={1.4} />
      ),
    },
  ];

  const goTo = useCallback((i: number) => {
    const track = trackRef.current;
    if (!track) return;
    const n = track.children.length;
    const target = track.children[((i % n) + n) % n] as HTMLElement;
    track.scrollTo({ left: target.offsetLeft - track.offsetLeft, behavior: 'smooth' });
  }, []);

  useEffect(() => {
    if (paused || reduce) return;
    const t = setTimeout(() => goTo(index + 1), 4500);
    return () => clearTimeout(t);
  }, [index, paused, reduce, goTo]);

  return (
    <section
      aria-roledescription="carousel"
      aria-label="Featured"
      className="relative"
      onPointerEnter={() => setPaused(true)}
      onPointerLeave={() => setPaused(false)}
      onTouchStart={() => setPaused(true)}
      onTouchEnd={() => setTimeout(() => setPaused(false), 4000)}
    >
      <div
        ref={trackRef}
        onScroll={(e) => {
          const t = e.currentTarget;
          const i = Math.round(t.scrollLeft / t.clientWidth);
          if (i !== index) setIndex(i);
        }}
        className="no-scrollbar flex snap-x snap-mandatory overflow-x-auto rounded-3xl shadow-[0_0_40px_-10px_rgb(224_33_138/0.7)] ring-1 ring-white/15"
      >
        {slides.map((s, i) => (
          <button
            key={s.id}
            onClick={onPlay}
            aria-label={`${s.title} — play WinGo`}
            tabIndex={i === index ? 0 : -1}
            className={`relative aspect-[2.2/1] w-full shrink-0 snap-center overflow-hidden text-left ${s.bg}`}
          >
            {/* Soft light shapes */}
            <span className="absolute -left-10 -top-16 h-40 w-40 rounded-full bg-white/15" />
            <span className="absolute -bottom-20 left-1/3 h-44 w-44 rounded-full bg-white/10" />
            <span aria-hidden className="absolute inset-y-0 right-0 w-[44%] animate-float">
              {s.art}
            </span>
            <span className="relative flex h-full max-w-[60%] flex-col justify-center p-4">
              <span className="text-[11px] font-bold uppercase tracking-[0.18em] text-white/85">{s.eyebrow}</span>
              <span className="mt-1 font-display text-[22px] font-black leading-[1.05] text-white [text-shadow:0_2px_10px_rgb(0_0_0/0.18)]">
                {s.title}
              </span>
              <span className="mt-1 text-xs leading-snug text-white/90">{s.body}</span>
              <span className="mt-2.5 inline-flex w-max items-center shine rounded-full bg-white px-3.5 py-1.5 text-xs font-extrabold text-night shadow">
                Play now
              </span>
            </span>
          </button>
        ))}
      </div>
      <div className="pointer-events-none absolute inset-x-0 bottom-2 flex justify-center gap-1.5">
        {slides.map((s, i) => (
          <span key={s.id} className={`h-1.5 rounded-full bg-white transition-all ${i === index ? 'w-5' : 'w-1.5 opacity-60'}`} />
        ))}
      </div>
    </section>
  );
};

/* ------------------------------------------------------------------ tiles */

const reveal = (i: number) => ({
  initial: { opacity: 0, y: 18, scale: 0.96 },
  whileInView: { opacity: 1, y: 0, scale: 1 },
  viewport: { once: true, margin: '-20px' },
  transition: { duration: 0.45, delay: (i % 6) * 0.05, ease: [0.22, 1, 0.36, 1] as const },
});

const LotteryCard: React.FC<{ tile: GameTile; onClick: () => void; i?: number }> = ({ tile, onClick, i = 0 }) => (
  <motion.button
    {...reveal(i)}
    whileHover={{ y: -4 }}
    whileTap={{ scale: 0.95 }}
    onClick={onClick}
    className={`shine relative aspect-[0.92] overflow-hidden rounded-2xl text-left ring-1 ring-white/15 ${
      tile.live ? 'shadow-[0_0_28px_-6px_rgb(77_255_166/0.8)]' : 'shadow-[0_12px_24px_-12px_rgb(0_0_0/0.8)]'
    } ${tile.bg}`}
  >
    <span className="absolute -right-6 -top-6 h-20 w-20 rounded-full bg-white/15" />
    <span className="absolute -left-8 bottom-6 h-16 w-16 rounded-full bg-white/10" />
    <span className="absolute inset-x-0 top-0 h-[72%]">
      <GameArt kind={tile.id} />
    </span>
    {tile.live ? (
      <span className="absolute left-2 top-2 z-[2] inline-flex items-center gap-1 rounded-full bg-white px-2 py-0.5 text-[10px] font-extrabold uppercase text-green-600 shadow">
        <span className="relative flex h-1.5 w-1.5">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-green-500" />
          <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-green-500" />
        </span>
        Live
      </span>
    ) : (
      <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-full bg-black/35 px-2 py-0.5 text-[10px] font-bold uppercase text-white backdrop-blur">
        <Lock className="h-2.5 w-2.5" /> Soon
      </span>
    )}
    <span className="absolute inset-x-0 bottom-0 p-2 text-center font-display text-[15px] font-black uppercase leading-tight tracking-wide text-white [text-shadow:0_2px_6px_rgb(0_0_0/0.3)]">
      {tile.name}
    </span>
  </motion.button>
);

const WideCard: React.FC<{ tile: GameTile; onClick: () => void; i?: number }> = ({ tile, onClick, i = 0 }) => (
  <motion.button
    {...reveal(i)}
    whileHover={{ y: -4 }}
    whileTap={{ scale: 0.97 }}
    onClick={onClick}
    className="card overflow-hidden text-left"
  >
    <span className={`shine relative block aspect-[16/10] ${tile.bg}`}>
      <GameArt kind={tile.id} />
      <span className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-full bg-black/35 px-2 py-0.5 text-[10px] font-bold uppercase text-white backdrop-blur">
        <Lock className="h-2.5 w-2.5" /> Soon
      </span>
    </span>
    <span className="block px-3 py-2">
      <span className="block truncate font-display text-sm font-bold text-ink">{tile.name}</span>
      <span className="block truncate text-xs text-ink-mute">{tile.tagline}</span>
    </span>
  </motion.button>
);

const SectionHead: React.FC<{ icon: React.ReactNode; title: string; count?: number; right?: React.ReactNode }> = ({
  icon,
  title,
  count,
  right,
}) => (
  <div className="mb-3 flex items-center justify-between">
    <div className="flex items-center gap-2">
      <span className="btn-brand grid h-7 w-7 place-items-center rounded-full">
        {icon}
      </span>
      <h2 className="font-display text-lg font-extrabold text-ink">{title}</h2>
      {count !== undefined && (
        <span className="rounded-lg bg-card px-2.5 py-0.5 text-xs font-semibold text-ink-mute shadow-sm">
          ALL <span className="text-ink">{count}</span>
        </span>
      )}
    </div>
    {right}
  </div>
);

/* ------------------------------------------------------------------ page */

export const HomePage: React.FC<HomePageProps> = ({
  nextDrawSeconds,
  recentDigits,
  notice,
  onPlay,
  onSoon,
  onNoticeDetail,
  onSupport,
  onInstallHelp,
}) => {
  const [category, setCategory] = useState<Category>('all');
  const [hideInstall, setHideInstall] = useState(false);
  const jackpotRef = useRef<HTMLDivElement>(null);
  const { canInstall, install } = useInstallPrompt();

  const open = (tile: GameTile) => (tile.live ? onPlay() : onSoon(tile));
  const show = (c: Exclude<Category, 'all'>) => category === 'all' || category === c;

  return (
    <>
      <TopBar
        right={
          <>
            <IconButton label="Add Apex to your home screen" onClick={() => (canInstall ? install() : onInstallHelp())}>
              <Download className="h-6 w-6" strokeWidth={2.4} />
            </IconButton>
            <IconButton label="Customer service" onClick={onSupport}>
              <Headset className="h-6 w-6" strokeWidth={2.2} />
            </IconButton>
          </>
        }
      />

      <div className="space-y-4 px-3 pb-6 pt-3">
        <Banners onPlay={onPlay} nextDrawSeconds={nextDrawSeconds} recentDigits={recentDigits.length ? recentDigits : [9, 0, 4]} />

        <NoticeBar text={notice} onDetail={onNoticeDetail} />

        {/* Category tabs */}
        <nav aria-label="Game categories" className="card grid grid-cols-6 gap-1 p-1.5">
          {CATEGORIES.map(({ id, label }) => {
            const Icon = CATEGORY_ICON[id];
            const on = category === id;
            return (
              <button
                key={id}
                onClick={() => setCategory(id)}
                aria-pressed={on}
                className={`relative flex min-w-0 flex-col items-center gap-1 rounded-2xl px-0.5 py-2.5 transition-colors ${
                  on ? '' : 'hover:bg-page'
                }`}
              >
                {on && (
                  <motion.span
                    layoutId="home-category"
                    transition={{ type: 'spring', stiffness: 500, damping: 38 }}
                    className="btn-brand absolute inset-0 rounded-2xl"
                  />
                )}
                <Icon className={`relative h-6 w-6 ${on ? 'text-white' : 'text-accent-400'}`} strokeWidth={2.2} />
                <span className={`relative max-w-full truncate text-[12px] font-semibold ${on ? 'text-white' : 'text-ink-mute'}`}>{label}</span>
              </button>
            );
          })}
        </nav>

        {show('lottery') && (
          <section aria-label="Lottery">
            <SectionHead icon={<Ticket className="h-4 w-4" />} title="Lottery" count={LOTTERY.length} />
            <div className="grid grid-cols-3 gap-2.5">
              {LOTTERY.map((t, i) => (
                <LotteryCard key={t.id} tile={t} i={i} onClick={() => open(t)} />
              ))}
            </div>
          </section>
        )}

        {show('slots') && (
          <section aria-label="Super Jackpot">
            <SectionHead
              icon={<Trophy className="h-4 w-4" />}
              title="Super Jackpot"
              right={
                <div className="flex gap-1.5">
                  {[ChevronLeft, ChevronRight].map((Icon, i) => (
                    <button
                      key={i}
                      aria-label={i ? 'Scroll right' : 'Scroll left'}
                      onClick={() => jackpotRef.current?.scrollBy({ left: i ? 200 : -200, behavior: 'smooth' })}
                      className="btn-brand grid h-9 w-9 place-items-center rounded-lg"
                    >
                      <Icon className="h-5 w-5" />
                    </button>
                  ))}
                </div>
              }
            />
            <p className="-mt-1 mb-3 text-sm text-ink-soft">
              Hit a jackpot multiplier for extra rewards. Highest <span className="text-gold font-bold">{money(3000)}</span>
            </p>
            <div ref={jackpotRef} className="no-scrollbar -mx-3 flex snap-x scroll-px-3 gap-2.5 overflow-x-auto px-3">
              {JACKPOT.map((t) => (
                <button key={t.id} onClick={() => onSoon(t)} className="w-[31%] shrink-0 snap-start text-left">
                  <span className={`shine relative block aspect-[0.8] overflow-hidden rounded-2xl shadow-[0_12px_24px_-12px_rgb(0_0_0/0.8)] ring-1 ring-white/15 transition-transform hover:-translate-y-1 ${t.bg}`}>
                    <GameArt kind={t.id} />
                    <span className="absolute left-0 top-0 z-[2] rounded-br-xl bg-gradient-to-r from-[#8b3dff] to-[#e0218a] px-2 py-0.5 font-display text-sm font-black text-white shadow-[0_0_14px_rgb(224_33_138/0.8)]">
                      {t.multiplier}
                    </span>
                  </span>
                  <span className="mt-1.5 block truncate text-sm font-semibold text-ink">{t.name}</span>
                  <span className="text-gold block text-sm font-bold">{money(t.minBet)}</span>
                </button>
              ))}
            </div>
            <button
              onClick={() => onSoon({ name: 'Super Jackpot' })}
              className="btn-brand shine mt-3 h-11 w-full rounded-full text-sm font-bold"
            >
              Look Super Jackpot
            </button>
          </section>
        )}

        {show('casino') && (
          <section aria-label="Casino">
            <SectionHead icon={<Tv className="h-4 w-4" />} title="Casino" count={CASINO.length} />
            <div className="grid grid-cols-2 gap-2.5">
              {CASINO.map((t, i) => (
                <WideCard key={t.id} tile={t} i={i} onClick={() => onSoon(t)} />
              ))}
            </div>
          </section>
        )}

        {show('instant') && (
          <section aria-label="Instant games">
            <SectionHead icon={<Zap className="h-4 w-4" />} title="Instant" count={INSTANT.length} />
            <div className="grid grid-cols-3 gap-2.5">
              {INSTANT.map((t, i) => (
                <LotteryCard key={t.id} tile={t} i={i} onClick={() => onSoon(t)} />
              ))}
            </div>
          </section>
        )}

        {category === 'sports' && (
          <section className="card flex flex-col items-center px-6 py-10 text-center">
            <span className="grid h-16 w-16 animate-glow place-items-center rounded-full bg-gradient-to-b from-green-400 to-green-600 text-night shadow-lg">
              <Volleyball className="h-8 w-8" />
            </span>
            <h2 className="mt-3 font-display text-lg font-extrabold text-ink">Sports is coming soon</h2>
            <p className="mt-1 text-sm text-ink-soft">Live football and cricket markets are on the way. WinGo is open now.</p>
            <button onClick={onPlay} className="btn-brand shine mt-4 h-11 rounded-full px-6 text-sm font-bold">
              Play WinGo
            </button>
          </section>
        )}

        <p className="pt-2 text-center text-xs text-ink-mute">18+ · Play responsibly · Apex</p>
      </div>

      {/* Add to home screen */}
      {canInstall && !hideInstall && (
        <div className="fixed inset-x-0 bottom-24 z-20 mx-auto flex max-w-[480px] justify-center px-6">
          <div className="btn-brand flex items-center gap-2 rounded-full py-1.5 pl-4 pr-1.5 shadow-lg">
            <button onClick={install} className="flex items-center gap-2 text-sm font-bold">
              <Download className="h-4 w-4" /> Add to home screen
            </button>
            <button onClick={() => setHideInstall(true)} aria-label="Dismiss" className="grid h-8 w-8 place-items-center rounded-full hover:bg-white/30">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}
    </>
  );
};
