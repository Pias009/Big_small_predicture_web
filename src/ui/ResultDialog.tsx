import React, { useEffect, useId, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Check, Rocket, X } from 'lucide-react';
import type { BetPick, IntervalSeconds } from '../types/game';
import { colorsOf } from '../engine/wingo';
import { money, INTERVAL_NAMES } from './format';

export interface ResultData {
  key: string;
  outcome: 'won' | 'lost';
  digit: number;
  period: string;
  interval: IntervalSeconds;
  amount: number;
  pick: BetPick;
}

const AUTO_CLOSE_MS = 3000;

const PALETTE = {
  lost: {
    card: 'linear-gradient(180deg, #f1f5fd 0%, #dbe5f6 45%, #a9bde3 100%)',
    title: '#5c7299',
    wingFrom: '#f4f7fd',
    wingTo: '#a4b9e0',
    ring: ['#eef3fc', '#9fb3dc'],
    core: ['#a8bce4', '#6f88bd'],
    ribbon: ['#d7e2f5', '#94aad6'],
    ribbonBack: '#7d93c2',
    roller: 'linear-gradient(180deg, #e9effa, #b8c8e8)',
    groove: 'rgb(0 0 0 / 0.1)',
    paper: '#f6f8fd',
    label: '#5f6f8f',
    bonus: '#5c7299',
    amount: '#5c7299',
    text: '#5f6f8f',
  },
  won: {
    card: 'linear-gradient(180deg, #ff9a6c 0%, #f9714f 35%, #ef4339 100%)',
    title: '#ffffff',
    wingFrom: '#ffffff',
    wingTo: '#ffc7a6',
    ring: ['#fff0b3', '#ff9f1c'],
    core: ['#ffc93d', '#ff8a00'],
    ribbon: ['#ffb36b', '#f26b1d'],
    ribbonBack: '#d2510f',
    roller: 'linear-gradient(180deg, #ffa27a 0%, #f2603e 55%, #d9402a 100%)',
    groove: '#a3140d',
    paper: 'linear-gradient(180deg, #ffd6d0 0%, #ffffff 38%)',
    label: '#ffffff',
    bonus: '#e2483c',
    amount: '#e0262b',
    text: '#6b6f7a',
  },
} as const;

const COLOR_HEX = { green: '#17b866', red: '#f43f5e', violet: '#9354f5' } as const;

/** Feathers per wing, back to front: [angle up from horizontal, length]. */
const FEATHERS = [
  [8, 90],
  [26, 98],
  [44, 94],
  [62, 82],
] as const;

/** Medal height; the card starts this far below the medal's top so the ribbon drapes over its edge. */
const MEDAL_H = 180;
const CARD_TOP = 125;

/** Winged coin with a rocket, on a ribbon draped over the card's top edge. */
const Medal: React.FC<{ won: boolean }> = ({ won }) => {
  const p = won ? PALETTE.won : PALETTE.lost;
  const id = useId().replace(/:/g, '');
  return (
    <div className="relative left-1/2 w-[340px] -translate-x-1/2" style={{ height: MEDAL_H }}>
      <svg viewBox="0 -10 340 180" className="absolute inset-0 h-full w-full drop-shadow-[0_6px_10px_rgb(0_0_0/0.22)]" aria-hidden>
        <defs>
          <linearGradient id={`wing-${id}`} x1="1" y1="1" x2="0" y2="0">
            <stop offset="0" stopColor={p.wingTo} />
            <stop offset="0.7" stopColor={p.wingFrom} />
          </linearGradient>
          <linearGradient id={`ring-${id}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor={p.ring[0]} />
            <stop offset="1" stopColor={p.ring[1]} />
          </linearGradient>
          <radialGradient id={`core-${id}`} cx="0.4" cy="0.35" r="0.75">
            <stop offset="0" stopColor={p.core[0]} />
            <stop offset="1" stopColor={p.core[1]} />
          </radialGradient>
          <linearGradient id={`rib-${id}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={p.ribbon[0]} />
            <stop offset="1" stopColor={p.ribbon[1]} />
          </linearGradient>
          <g id={`wing-shape-${id}`}>
            {FEATHERS.map(([deg, len]) => (
              <path
                key={deg}
                transform={`translate(148 74) rotate(${deg})`}
                d={`M0 0 C -14 -26, ${-len * 0.6} -32, ${-len} -12 C ${-len * 0.62} 8, -22 16, 0 12 Z`}
                fill={`url(#wing-${id})`}
                stroke="#ffffff"
                strokeOpacity="0.85"
                strokeWidth="1.5"
              />
            ))}
          </g>
        </defs>
        {/* Wings, mirrored */}
        <use href={`#wing-shape-${id}`} />
        <use href={`#wing-shape-${id}`} transform="translate(340 0) scale(-1 1)" />
        {/* Ribbon tails curling behind the card edge */}
        <path d="M36 98 L6 110 L18 128 L4 150 L42 140 Z" fill={p.ribbonBack} />
        <path d="M304 98 L334 110 L322 128 L336 150 L298 140 Z" fill={p.ribbonBack} />
        {/* Ribbon band, arched behind the coin */}
        <path
          d="M22 98 Q170 46 318 98 L310 140 Q170 98 30 140 Z"
          fill={`url(#rib-${id})`}
          stroke="#ffffff"
          strokeOpacity="0.45"
          strokeWidth="1.5"
        />
        {/* Coin */}
        <circle cx="170" cy="80" r="56" fill={`url(#ring-${id})`} stroke="#ffffff" strokeOpacity="0.9" strokeWidth="3" />
        <circle cx="170" cy="80" r="44" fill={`url(#core-${id})`} />
        <circle cx="170" cy="80" r="38" fill="none" stroke="#ffffff" strokeOpacity="0.55" strokeWidth="2" />
      </svg>
      <span className="absolute left-1/2 top-[90px] grid h-14 w-14 -translate-x-1/2 -translate-y-1/2 place-items-center text-white drop-shadow">
        <Rocket className="h-11 w-11 -rotate-45" strokeWidth={1.8} />
      </span>
    </div>
  );
};

/** Result card after a round you played. Closes itself after 3s unless auto close is unticked. */
export const ResultDialog: React.FC<{ data: ResultData | null; onClose: () => void }> = ({ data, onClose }) => {
  const [autoClose, setAutoClose] = useState(true);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (!data || !autoClose) return;
    const t = setTimeout(() => closeRef.current(), AUTO_CLOSE_MS);
    return () => clearTimeout(t);
  }, [data?.key, autoClose]);

  const won = data?.outcome === 'won';
  const p = won ? PALETTE.won : PALETTE.lost;
  const colors = data ? colorsOf(data.digit) : [];
  const main = data ? COLOR_HEX[colors[0]] : '#17b866';

  return (
    <AnimatePresence>
      {data && (
        <motion.div
          key={data.key}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black/65 px-8"
          role="alertdialog"
          aria-label={won ? 'You won' : 'Round lost'}
        >
          <motion.div
            initial={{ scale: 0.7, y: 30, opacity: 0 }}
            animate={{ scale: 1, y: 0, opacity: 1 }}
            exit={{ scale: 0.9, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 360, damping: 22 }}
            className="relative w-full max-w-[300px]"
          >
            <div className="relative z-10" style={{ marginBottom: CARD_TOP - MEDAL_H }}>
              <Medal won={won} />
            </div>

            <div className="rounded-[32px] px-5 pb-6 pt-[46px] text-center shadow-2xl" style={{ background: p.card }}>
              <p className="font-display text-[26px] font-black [text-shadow:0_2px_4px_rgb(0_0_0/0.15)]" style={{ color: p.title }}>
                {won ? 'Congratulations' : 'Sorry'}
              </p>

              <div className="mt-3 flex items-center justify-center gap-1.5 whitespace-nowrap">
                <span className="text-[13px] font-medium" style={{ color: p.label }}>
                  Lottery results
                </span>
                <span
                  className="rounded-md px-2.5 py-1 text-[13px] font-semibold capitalize text-white"
                  style={{
                    background:
                      colors.length > 1 ? `linear-gradient(90deg, ${COLOR_HEX[colors[0]]} 50%, ${COLOR_HEX[colors[1]]} 50%)` : main,
                  }}
                >
                  {colors.join(' ')}
                </span>
                <span className="grid h-7 w-7 place-items-center rounded-full text-[13px] font-bold text-white" style={{ background: main }}>
                  {data.digit}
                </span>
                <span className="rounded-md px-2.5 py-1 text-[13px] font-semibold text-white" style={{ background: main }}>
                  {data.digit >= 5 ? 'Big' : 'Small'}
                </span>
              </div>

              {/* Paper scroll */}
              <div className="relative mt-5">
                <div className="relative z-10 mx-auto h-5 w-full rounded-full shadow-[0_3px_6px_rgb(0_0_0/0.2)]" style={{ background: p.roller }}>
                  <span className="absolute inset-x-3 top-1/2 h-1.5 -translate-y-1/2 rounded-full" style={{ background: p.groove }} />
                </div>
                <div
                  className="relative mx-2.5 -mt-2.5 px-3 pb-6 pt-5 shadow-[0_8px_14px_-6px_rgb(0_0_0/0.3)]"
                  style={{ background: p.paper, clipPath: 'polygon(0 0, 100% 0, 100% 86%, 93% 100%, 50% 94%, 7% 100%, 0 86%)' }}
                >
                  {won ? (
                    <>
                      <p className="font-display text-lg font-extrabold" style={{ color: p.bonus }}>
                        Bonus
                      </p>
                      <p className="font-display text-[30px] font-black leading-tight tabular" style={{ color: p.amount }}>
                        {money(data.amount)}
                      </p>
                    </>
                  ) : (
                    <p className="font-display text-[34px] font-black leading-tight" style={{ color: p.text }}>
                      Lose
                    </p>
                  )}
                  <p className="mt-2 text-[13px] leading-snug" style={{ color: p.text }}>
                    Period: WinGo {INTERVAL_NAMES[data.interval]}
                    <br />
                    {data.period}
                  </p>
                </div>
              </div>

              <label className="mt-5 flex cursor-pointer items-center gap-2 text-[15px] text-white [text-shadow:0_1px_2px_rgb(0_0_0/0.25)]">
                <input type="checkbox" checked={autoClose} onChange={(e) => setAutoClose(e.target.checked)} className="peer sr-only" />
                <span className="grid h-7 w-7 place-items-center rounded-full border-2 border-white/90 transition-colors peer-checked:bg-white/25 peer-focus-visible:ring-2 peer-focus-visible:ring-white">
                  {autoClose && <Check className="h-4 w-4" strokeWidth={3} />}
                </span>
                3 seconds auto close
              </label>
            </div>
          </motion.div>

          <motion.button
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.15 }}
            onClick={onClose}
            aria-label="Close"
            className="mt-5 grid h-11 w-11 place-items-center rounded-full border-2 border-white/90 text-white hover:bg-white/10"
          >
            <X className="h-6 w-6" strokeWidth={2.2} />
          </motion.button>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
