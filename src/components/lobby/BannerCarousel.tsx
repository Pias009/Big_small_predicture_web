import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useReducedMotion } from 'motion/react';
import { ChevronLeft, ChevronRight, Crown, Gift, RotateCcw, Sparkles } from 'lucide-react';
import type { Round } from '../../types/game';
import { NumberBall } from '../NumberBall';
import { chipStyleFor } from '../Casino';
import { RouletteWheel } from './GameArt';

interface BannerCarouselProps {
  nextDrawSeconds: number;
  recentRounds: Round[];
  onPlay: () => void;
  onCashier: () => void;
  onSoon: (what: string) => void;
}

const formatClock = (sec: number) =>
  `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;

const StackChip: React.FC<{ value: number; className: string }> = ({ value, className }) => (
  <span aria-hidden style={chipStyleFor(value)} className={`casino-chip absolute aspect-square ${className}`}>
    <span className="absolute inset-[24%] rounded-full border border-dashed border-white/60" />
  </span>
);

interface Slide {
  id: string;
  eyebrow: string;
  title: React.ReactNode;
  body: string;
  cta: string;
  onCta: () => void;
  bg: string;
  art: React.ReactNode;
  fine?: string;
  extra?: React.ReactNode;
}

const AUTOPLAY_MS = 5500;

export const BannerCarousel: React.FC<BannerCarouselProps> = ({ nextDrawSeconds, recentRounds, onPlay, onCashier, onSoon }) => {
  const trackRef = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const reduceMotion = useReducedMotion();

  const slides: Slide[] = [
    {
      id: 'bigsmall',
      eyebrow: 'Live now',
      title: (
        <>
          Big <span className="text-gold-400">or</span> Small?
        </>
      ),
      body: 'Call the next number. A fresh draw every 30 seconds.',
      cta: 'Play now',
      onCta: onPlay,
      bg: 'bg-[radial-gradient(120%_120%_at_85%_30%,#8f1520_0%,#3d050b_45%,#0b0405_100%)]',
      extra: (
        <div className="mt-3 flex items-center gap-2">
          <span className="rounded-full border border-gold-500/50 bg-black/40 px-2.5 py-1 text-xs font-semibold tabular text-gold-200">
            Next draw {formatClock(nextDrawSeconds)}
          </span>
          <span className="hidden items-center gap-1 min-[400px]:flex">
            {recentRounds.slice(0, 4).map((r) => (
              <NumberBall key={r.id} digit={r.winning_digit ?? 0} size="sm" />
            ))}
          </span>
        </div>
      ),
      art: (
        <>
          <NumberBall digit={8} size="custom" className="absolute right-[22%] top-[12%] h-[40%] w-auto aspect-square text-4xl sm:text-5xl" />
          <NumberBall digit={3} size="custom" className="absolute right-[4%] top-[42%] h-[30%] w-auto aspect-square text-3xl sm:text-4xl" />
          <StackChip value={1000} className="bottom-[8%] right-[30%] h-[22%]" />
          <StackChip value={50} className="bottom-[14%] right-[52%] h-[16%] rotate-12" />
        </>
      ),
    },
    {
      id: 'welcome',
      eyebrow: 'Welcome bonus',
      title: (
        <>
          <span className="text-gold-300">100%</span> match up to $1,000
        </>
      ),
      body: 'Double your first chip purchase and hit the tables.',
      cta: 'Claim bonus',
      onCta: onCashier,
      fine: 'T&Cs apply · 18+',
      bg: 'bg-[radial-gradient(120%_120%_at_85%_30%,#1c6b47_0%,#06281a_50%,#020c08_100%)]',
      art: (
        <>
          <span className="btn-gold absolute right-[10%] top-[16%] grid aspect-square h-[50%] place-items-center rounded-full ring-4 ring-gold-700/50">
            <Gift className="h-1/2 w-1/2" />
          </span>
          <StackChip value={500} className="bottom-[10%] right-[38%] h-[24%] -rotate-12" />
          <StackChip value={100} className="bottom-[20%] right-[4%] h-[20%]" />
        </>
      ),
    },
    {
      id: 'cashback',
      eyebrow: 'Every day',
      title: (
        <>
          <span className="text-gold-300">10%</span> daily cashback
        </>
      ),
      body: 'A slice of yesterday’s losses back in your stack, every morning.',
      cta: 'Learn more',
      onCta: () => onSoon('Daily cashback'),
      fine: 'T&Cs apply · 18+',
      bg: 'bg-[radial-gradient(120%_120%_at_85%_30%,#23366e_0%,#0a1230_50%,#03060f_100%)]',
      art: (
        <>
          <span className="absolute right-[8%] top-[12%] grid aspect-square h-[58%] place-items-center rounded-full border-2 border-dashed border-gold-400/60">
            <span className="btn-gold grid aspect-square h-[72%] place-items-center rounded-full">
              <RotateCcw className="h-1/2 w-1/2" />
            </span>
          </span>
          <StackChip value={10} className="bottom-[8%] right-[42%] h-[22%]" />
        </>
      ),
    },
    {
      id: 'vip',
      eyebrow: 'VIP club',
      title: (
        <>
          Rise to <span className="text-gold-300">Gold</span>
        </>
      ),
      body: 'Faster cashouts, a personal host and invitations to private tables.',
      cta: 'Join the club',
      onCta: () => onSoon('VIP club'),
      bg: 'bg-[radial-gradient(120%_120%_at_85%_30%,#4d2380_0%,#1a0a33_50%,#07030f_100%)]',
      art: (
        <>
          <Crown className="absolute right-[10%] top-[14%] h-[56%] w-auto text-gold-300 drop-shadow-[0_0_24px_rgb(233_194_91/0.6)]" strokeWidth={1.4} />
          <Sparkles className="absolute right-[4%] top-[8%] h-[16%] w-auto text-gold-200" />
          <Sparkles className="absolute bottom-[14%] right-[40%] h-[12%] w-auto text-gold-400" />
        </>
      ),
    },
    {
      id: 'roulette',
      eyebrow: 'Opening soon',
      title: (
        <>
          Roulette <span className="text-gold-300">is coming</span>
        </>
      ),
      body: 'The European wheel joins the floor. Be first at the table.',
      cta: 'Notify me',
      onCta: () => onSoon('Roulette'),
      bg: 'bg-[radial-gradient(120%_120%_at_85%_30%,#14523a_0%,#062016_50%,#010604_100%)]',
      art: <RouletteWheel className="absolute -right-[40%] top-1/2 h-[96%] -translate-y-1/2 drop-shadow-[0_10px_30px_rgb(0_0_0/0.7)] sm:-right-[8%] sm:h-[112%]" />,
    },
  ];

  const goTo = useCallback((i: number) => {
    const track = trackRef.current;
    if (!track) return;
    const n = track.children.length;
    const target = track.children[((i % n) + n) % n] as HTMLElement;
    track.scrollTo({ left: target.offsetLeft - track.offsetLeft, behavior: 'smooth' });
  }, []);

  // Track which slide is in view
  const onScroll = () => {
    const track = trackRef.current;
    if (!track) return;
    const i = Math.round(track.scrollLeft / track.clientWidth);
    if (i !== index) setIndex(i);
  };

  // Autoplay, paused while the user is interacting or prefers reduced motion
  useEffect(() => {
    if (paused || reduceMotion) return;
    const t = setTimeout(() => goTo(index + 1), AUTOPLAY_MS);
    return () => clearTimeout(t);
  }, [index, paused, reduceMotion, goTo]);

  return (
    <section
      aria-roledescription="carousel"
      aria-label="Featured"
      className="relative"
      onPointerEnter={() => setPaused(true)}
      onPointerLeave={() => setPaused(false)}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={() => setPaused(false)}
      onTouchStart={() => setPaused(true)}
      onTouchEnd={() => setTimeout(() => setPaused(false), 4000)}
    >
      <div
        ref={trackRef}
        onScroll={onScroll}
        className="no-scrollbar flex snap-x snap-mandatory overflow-x-auto rounded-3xl border border-gold-500/45 shadow-[0_24px_50px_-24px_rgb(0_0_0/0.9)]"
      >
        {slides.map((s, i) => (
          <div
            key={s.id}
            role="group"
            aria-roledescription="slide"
            aria-label={`${i + 1} of ${slides.length}`}
            className={`relative flex min-h-[220px] w-full shrink-0 snap-center overflow-hidden sm:min-h-[270px] lg:min-h-[310px] ${s.bg}`}
          >
            {/* Art sits on the right half, text on the left */}
            <div aria-hidden className="pointer-events-none absolute inset-y-0 right-0 w-[42%] sm:w-[46%]">
              {s.art}
            </div>
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-black/55 via-black/10 to-transparent" />

            <div className="relative flex max-w-[62%] flex-col justify-center p-5 sm:max-w-[56%] sm:p-8 lg:p-10">
              <span className="font-display text-[11px] font-semibold uppercase tracking-[0.22em] text-gold-300">
                {s.eyebrow}
              </span>
              <h3 className="mt-1.5 text-balance font-display text-[22px] font-bold leading-[1.15] text-fg sm:text-3xl lg:text-4xl">
                {s.title}
              </h3>
              <p className="mt-2 text-[13px] leading-snug text-fg-muted sm:text-sm">{s.body}</p>
              {s.extra}
              <div className="mt-4">
                <button
                  onClick={s.onCta}
                  tabIndex={i === index ? 0 : -1}
                  className="btn-gold h-11 whitespace-nowrap rounded-full px-5 font-display text-[13px] font-bold uppercase tracking-[0.1em] transition-transform active:scale-95"
                >
                  {s.cta}
                </button>
                {s.fine && <span className="mt-1.5 block text-[10px] text-fg-dim">{s.fine}</span>}
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Desktop arrows */}
      <div className="absolute bottom-14 right-4 hidden gap-2 lg:flex">
        <button
          onClick={() => goTo(index - 1)}
          aria-label="Previous banner"
          className="grid h-11 w-11 place-items-center rounded-full border border-gold-500/50 bg-black/50 text-gold-200 backdrop-blur transition-colors hover:bg-black/70"
        >
          <ChevronLeft className="h-5 w-5" />
        </button>
        <button
          onClick={() => goTo(index + 1)}
          aria-label="Next banner"
          className="grid h-11 w-11 place-items-center rounded-full border border-gold-500/50 bg-black/50 text-gold-200 backdrop-blur transition-colors hover:bg-black/70"
        >
          <ChevronRight className="h-5 w-5" />
        </button>
      </div>

      {/* Dots */}
      <div className="mt-1 flex justify-center">
        {slides.map((s, i) => (
          <button
            key={s.id}
            onClick={() => goTo(i)}
            aria-label={`Show banner ${i + 1}`}
            aria-current={i === index}
            className="grid h-8 w-7 place-items-center"
          >
            <span
              className={`h-1.5 rounded-full transition-all duration-300 ${
                i === index ? 'w-5 bg-gold-400' : 'w-1.5 bg-fg-dim/50'
              }`}
            />
          </button>
        ))}
      </div>
    </section>
  );
};
