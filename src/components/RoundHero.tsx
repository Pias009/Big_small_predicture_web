import React from 'react';
import { motion, AnimatePresence } from 'motion/react';
import type { Round, IntervalSeconds, Choice } from '../types/game';
import { NumberBall } from './NumberBall';

interface RoundHeroProps {
  round?: Round;
  intervalSeconds: IntervalSeconds;
  remainingSeconds: number;
  recentRounds: Round[];
  lastSettledResult?: {
    winningChoice: Choice;
    winningDigit: number;
    multiplier: number;
  } | null;
}

/** One clock digit that glides in from above when it changes. */
const Digit: React.FC<{ value: string; tone: string }> = ({ value, tone }) => (
  <span className="relative inline-block w-[0.72em] overflow-hidden text-center">
    <AnimatePresence mode="popLayout" initial={false}>
      <motion.span
        key={value}
        className={`inline-block ${tone}`}
        initial={{ y: '-60%', opacity: 0, filter: 'blur(4px)' }}
        animate={{ y: '0%', opacity: 1, filter: 'blur(0px)' }}
        exit={{ y: '60%', opacity: 0, filter: 'blur(4px)' }}
        transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
      >
        {value}
      </motion.span>
    </AnimatePresence>
  </span>
);

export const RoundHero: React.FC<RoundHeroProps> = ({
  round,
  intervalSeconds,
  remainingSeconds,
  recentRounds,
  lastSettledResult,
}) => {
  const isLocked = remainingSeconds <= 5;
  const isWarn = !isLocked && remainingSeconds <= 10;

  const mm = String(Math.floor(remainingSeconds / 60)).padStart(2, '0');
  const ss = String(remainingSeconds % 60).padStart(2, '0');
  const progress = Math.max(0, Math.min(1, remainingSeconds / intervalSeconds));

  const latest = recentRounds[0];
  const lastResult = lastSettledResult
    ? { choice: lastSettledResult.winningChoice, digit: lastSettledResult.winningDigit }
    : latest?.winning_choice
    ? { choice: latest.winning_choice, digit: latest.winning_digit ?? 0 }
    : null;

  const digitTone = isLocked ? 'text-loss-400' : isWarn ? 'text-gold-200' : 'gold-text';
  const barColor = isLocked ? 'bg-loss-400' : 'bg-gradient-to-r from-gold-600 to-gold-300';

  return (
    <section aria-label="Current round" className="board relative overflow-hidden rounded-3xl px-5 pb-4 pt-4">
      {/* Warm spotlight over the board */}
      <div
        className={`pointer-events-none absolute -top-24 left-1/2 h-48 w-80 -translate-x-1/2 rounded-full blur-3xl transition-colors duration-700 ${
          isLocked ? 'bg-big-500/20' : 'bg-gold-400/10'
        }`}
      />

      {/* Dealer call + round */}
      <div className="relative flex items-center justify-between gap-3">
        <span
          className={`inline-flex items-center gap-2 font-display text-[13px] font-semibold uppercase tracking-[0.16em] ${
            isLocked ? 'text-loss-300' : 'text-gold-300'
          }`}
        >
          <span className="relative flex h-1.5 w-1.5">
            {!isLocked && (
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-gold-400 opacity-70" />
            )}
            <span className={`relative inline-flex h-1.5 w-1.5 rounded-full ${isLocked ? 'bg-loss-400' : 'bg-gold-400'}`} />
          </span>
          {isLocked ? 'No more bets' : 'Place your bets'}
        </span>
        <span className="truncate font-mono text-xs text-fg-dim">
          #{round ? round.id.slice(0, 8).toUpperCase() : '--------'}
        </span>
      </div>

      {/* Clock + last draw */}
      <div className="relative mt-3 flex items-end justify-between gap-4">
        <div>
          <p className="text-xs text-fg-dim">{isLocked ? 'Drawing in' : 'Time left'}</p>
          <div
            className="-ml-1 flex items-baseline font-display text-[52px] font-normal leading-[1.1] tabular"
            aria-label={`${remainingSeconds} seconds left`}
          >
            <Digit value={mm[0]} tone={digitTone} />
            <Digit value={mm[1]} tone={digitTone} />
            <span className={`mx-0.5 -translate-y-[0.05em] text-gold-500/60 ${isLocked ? '' : 'animate-pulse'}`}>:</span>
            <Digit value={ss[0]} tone={digitTone} />
            <Digit value={ss[1]} tone={digitTone} />
          </div>
        </div>

        <div className="mb-2 flex flex-col items-end">
          <p className="mb-1.5 text-xs text-fg-dim">Last draw</p>
          {lastResult ? (
            <div className="flex items-center gap-2">
              <span
                className={`font-display text-sm font-semibold uppercase tracking-wider ${
                  lastResult.choice === 'BIG' ? 'text-big-300' : 'text-fg'
                }`}
              >
                {lastResult.choice === 'BIG' ? 'Big' : 'Small'}
              </span>
              <NumberBall digit={lastResult.digit} size="md" />
            </div>
          ) : (
            <span className="text-sm text-fg-dim">—</span>
          )}
        </div>
      </div>

      {/* Gold hairline progress */}
      <div className="relative mt-3 h-[3px] rounded-full bg-white/[0.07]">
        <div
          className={`relative h-full rounded-full transition-[width] duration-1000 ease-linear ${barColor}`}
          style={{ width: `${progress * 100}%` }}
        >
          <span
            className={`absolute -right-1 top-1/2 h-2 w-2 -translate-y-1/2 rounded-full shadow-[0_0_10px_2px] ${
              isLocked ? 'bg-loss-400 shadow-loss-400/70' : 'bg-gold-200 shadow-gold-400/80'
            }`}
          />
        </div>
      </div>

      {/* Recent draws */}
      <div className="relative mt-4 flex items-center justify-between gap-3">
        <span className="shrink-0 text-xs text-fg-dim">Recent</span>
        <div className="flex min-w-0 items-center justify-end gap-1.5 overflow-hidden p-[3px]">
          {recentRounds.length === 0 ? (
            <span className="text-xs text-fg-dim">Waiting for first draw</span>
          ) : (
            recentRounds
              .slice(0, 8)
              .reverse()
              .map((r, i, arr) => (
                <NumberBall
                  key={r.id}
                  digit={r.winning_digit ?? 0}
                  size="sm"
                  // Drop the oldest ball on very narrow phones instead of clipping it
                  className={i === 0 && arr.length === 8 ? 'max-[380px]:hidden' : ''}
                />
              ))
          )}
        </div>
      </div>
    </section>
  );
};
