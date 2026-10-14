import React, { useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Crown, X } from 'lucide-react';
import type { Choice, IntervalSeconds } from '../types/game';
import { NumberBall } from './NumberBall';

export interface ResultPopupData {
  roundId: string;
  intervalSeconds: IntervalSeconds;
  winningChoice: Choice;
  winningDigit: number;
  multiplier: number;
  userOutcome: 'won' | 'lost' | 'spectator';
  winAmount: number;
  lossAmount: number;
  playerChoice?: Choice;
  totalStake?: number;
  timestamp?: number;
}

interface ResultPopupProps {
  data: ResultPopupData | null;
  onClose: () => void;
  durationMs?: number;
}

const money = (n: number) => n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const ResultPopup: React.FC<ResultPopupProps> = ({ data, onClose, durationMs = 2000 }) => {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!data) return;
    const timer = setTimeout(() => onCloseRef.current(), durationMs);
    return () => clearTimeout(timer);
  }, [data?.roundId, data?.timestamp, durationMs]);

  const key = data ? `${data.roundId}-${data.timestamp}` : 'none';
  const isSpectator = data?.userOutcome === 'spectator';
  const isWin = data?.userOutcome === 'won';
  const isBig = data?.winningChoice === 'BIG';

  return (
    <AnimatePresence>
      {data && isSpectator && (
        /* Non-blocking dealer call for rounds the player sat out */
        <motion.div
          key={key}
          initial={{ opacity: 0, y: -12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -12 }}
          transition={{ duration: 0.2 }}
          className="pointer-events-none fixed inset-x-0 top-[132px] z-50 flex justify-center px-4"
          role="status"
        >
          <div className="board pointer-events-auto flex items-center gap-3 rounded-full py-1.5 pl-1.5 pr-4">
            <NumberBall digit={data.winningDigit} size="md" />
            <span className="font-display text-sm font-semibold uppercase tracking-[0.12em] text-fg">
              {data.winningDigit} · <span className={isBig ? 'text-big-300' : 'text-fg'}>{isBig ? 'Big' : 'Small'}</span> wins
            </span>
            <span className="text-sm font-bold tabular text-gold-300">×{data.multiplier.toFixed(2)}</span>
          </div>
        </motion.div>
      )}

      {data && !isSpectator && (
        <motion.div
          key={key}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.15 }}
          onClick={onClose}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-6"
          role="alertdialog"
          aria-label={isWin ? 'You won' : 'You lost'}
        >
          <motion.div
            initial={{ scale: 0.88, y: 12 }}
            animate={{ scale: 1, y: 0 }}
            exit={{ scale: 0.95, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 420, damping: 28 }}
            onClick={(e) => e.stopPropagation()}
            className={`board relative w-full max-w-[340px] overflow-hidden rounded-3xl p-6 text-center ${
              isWin ? 'shadow-[0_0_60px_-10px_rgb(233_194_91/0.6)]' : ''
            }`}
          >
            {/* Auto-close timer */}
            <div className="absolute inset-x-0 top-0 h-1 bg-white/[0.06]">
              <motion.div
                initial={{ width: '100%' }}
                animate={{ width: '0%' }}
                transition={{ duration: durationMs / 1000, ease: 'linear' }}
                className={`h-full ${isWin ? 'bg-gold-400' : 'bg-loss-400'}`}
              />
            </div>

            <div
              className={`pointer-events-none absolute -top-24 left-1/2 h-48 w-56 -translate-x-1/2 rounded-full blur-3xl ${
                isWin ? 'bg-gold-400/30' : 'bg-big-600/20'
              }`}
            />

            <button
              onClick={onClose}
              aria-label="Close"
              className="absolute right-2 top-3 grid h-11 w-11 place-items-center rounded-full text-fg-muted hover:bg-gold-500/10 hover:text-gold-300"
            >
              <X className="h-4 w-4" />
            </button>

            {isWin ? (
              <div className="btn-gold relative mx-auto grid h-16 w-16 place-items-center rounded-full ring-4 ring-gold-700/40">
                <Crown className="h-8 w-8" />
              </div>
            ) : (
              <div className="relative mx-auto">
                <NumberBall digit={data.winningDigit} size="custom" className="mx-auto h-16 w-16 text-2xl" />
              </div>
            )}

            <p
              className={`relative mt-4 font-display text-2xl font-bold uppercase tracking-[0.18em] ${
                isWin ? 'gold-text' : 'text-fg-muted'
              }`}
            >
              {isWin ? 'Winner' : 'House wins'}
            </p>
            <p className={`relative mt-1 font-display text-4xl font-semibold tabular ${isWin ? 'text-gold-200' : 'text-fg'}`}>
              {isWin ? `+$${money(data.winAmount)}` : `−$${money(data.lossAmount)}`}
            </p>
            {!isWin && <p className="relative mt-1 text-sm text-fg-dim">Better luck next round</p>}

            <div className="relative mt-5 flex items-center justify-between rounded-2xl border border-gold-500/25 bg-black/40 p-3 text-left">
              <div className="flex items-center gap-2.5">
                <NumberBall digit={data.winningDigit} size="md" />
                <div className="leading-tight">
                  <span className="block text-[10px] font-semibold uppercase tracking-[0.14em] text-fg-dim">Result</span>
                  <span className={`text-sm font-bold ${isBig ? 'text-big-300' : 'text-fg'}`}>
                    {isBig ? 'Big' : 'Small'} · <span className="text-gold-300">×{data.multiplier.toFixed(2)}</span>
                  </span>
                </div>
              </div>
              {data.playerChoice && (
                <div className="text-right leading-tight">
                  <span className="block text-[10px] font-semibold uppercase tracking-[0.14em] text-fg-dim">Your bet</span>
                  <span className="text-sm font-bold text-fg">
                    {data.playerChoice === 'BIG' ? 'Big' : 'Small'} · ${money(data.totalStake ?? 0)}
                  </span>
                </div>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
