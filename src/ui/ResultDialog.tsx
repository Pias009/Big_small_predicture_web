import React, { useEffect, useId, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Check, Rocket, Trophy, X } from 'lucide-react';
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
    roller: 'linear-gradient(180deg, #e9effa, #b8c8e8)',
    paper: '#f6f8fd',
    text: '#5f6f8f',
  },
  won: {
    card: 'linear-gradient(180deg, #fff8e6 0%, #ffe3a3 45%, #ffb84d 100%)',
    title: '#e0480f',
    wingFrom: '#fffbe9',
    wingTo: '#ffb52e',
    ring: ['#fff1b8', '#f2a20f'],
    core: ['#ffb84d', '#ff6a00'],
    ribbon: ['#ff7d6b', '#e0263f'],
    roller: 'linear-gradient(180deg, #ffe7a8, #f4b23a)',
    paper: '#fffdf6',
    text: '#7a5a2e',
  },
} as const;

const COLOR_HEX = { green: '#17b866', red: '#f43f5e', violet: '#9354f5' } as const;

/** Winged medal with a ribbon: rocket for a loss, trophy for a win. */
const Medal: React.FC<{ won: boolean }> = ({ won }) => {
  const p = won ? PALETTE.won : PALETTE.lost;
  const id = useId().replace(/:/g, '');
  const feathers = [-26, -10, 6, 22];
  const Icon = won ? Trophy : Rocket;
  return (
    <div className="relative mx-auto h-[150px] w-[260px]">
      <svg viewBox="0 0 260 150" className="absolute inset-0 h-full w-full drop-shadow-[0_6px_10px_rgb(0_0_0/0.25)]" aria-hidden>
        <defs>
          <linearGradient id={`wing-${id}`} x1="1" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={p.wingFrom} />
            <stop offset="1" stopColor={p.wingTo} />
          </linearGradient>
          <linearGradient id={`ring-${id}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor={p.ring[0]} />
            <stop offset="1" stopColor={p.ring[1]} />
          </linearGradient>
          <linearGradient id={`core-${id}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor={p.core[0]} />
            <stop offset="1" stopColor={p.core[1]} />
          </linearGradient>
          <linearGradient id={`rib-${id}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={p.ribbon[0]} />
            <stop offset="1" stopColor={p.ribbon[1]} />
          </linearGradient>
          <g id={`wing-shape-${id}`}>
            {feathers.map((deg, i) => (
              <path
                key={deg}
                transform={`rotate(${deg} 118 82)`}
                d={`M118 82 C ${92 - i * 4} 62, ${52 - i * 6} 58, ${16 - i * 4} ${44 + i * 6} C ${44 - i * 4} ${78 + i * 2}, ${80 - i * 2} 92, 118 94 Z`}
                fill={`url(#wing-${id})`}
                stroke="#ffffff"
                strokeOpacity="0.7"
                strokeWidth="1.5"
              />
            ))}
          </g>
        </defs>
        {/* Wings, mirrored */}
        <use href={`#wing-shape-${id}`} />
        <use href={`#wing-shape-${id}`} transform="translate(260 0) scale(-1 1)" />
        {/* Medallion */}
        <circle cx="130" cy="72" r="56" fill={`url(#ring-${id})`} stroke="#ffffff" strokeWidth="3" />
        <circle cx="130" cy="72" r="44" fill={`url(#core-${id})`} stroke="#ffffff" strokeOpacity="0.8" strokeWidth="2" />
        {/* Ribbon */}
        <path d="M58 112 L34 118 L46 128 L34 140 L66 136 Z" fill={`url(#rib-${id})`} />
        <path d="M202 112 L226 118 L214 128 L226 140 L194 136 Z" fill={`url(#rib-${id})`} />
        <path d="M58 108 Q130 92 202 108 L196 134 Q130 120 64 134 Z" fill={`url(#rib-${id})`} stroke="#ffffff" strokeOpacity="0.6" strokeWidth="1.5" />
      </svg>
      <span className="absolute left-1/2 top-[72px] grid h-14 w-14 -translate-x-1/2 -translate-y-1/2 place-items-center text-white drop-shadow">
        <Icon className="h-11 w-11" strokeWidth={1.8} />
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
            <div className="relative z-10 -mb-[62px]">
              <Medal won={won} />
            </div>

            <div className="rounded-[28px] px-5 pb-5 pt-[70px] text-center shadow-2xl" style={{ background: p.card }}>
              <p className="font-display text-[26px] font-black" style={{ color: p.title }}>
                {won ? 'Congratulations' : 'Sorry'}
              </p>

              <div className="mt-3 flex items-center justify-center gap-1.5 whitespace-nowrap">
                <span className="text-[13px] font-medium" style={{ color: p.text }}>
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
                <div className="relative z-10 mx-auto h-4 w-full rounded-full shadow-[0_3px_6px_rgb(0_0_0/0.18)]" style={{ background: p.roller }}>
                  <span className="absolute inset-x-3 top-1/2 h-1 -translate-y-1/2 rounded-full bg-black/10" />
                </div>
                <div
                  className="relative mx-2 -mt-2 px-3 pb-6 pt-5 shadow-[0_8px_14px_-6px_rgb(0_0_0/0.3)]"
                  style={{ background: p.paper, clipPath: 'polygon(0 0, 100% 0, 100% 86%, 93% 100%, 50% 94%, 7% 100%, 0 86%)' }}
                >
                  {won ? (
                    <>
                      <p className="font-display text-lg font-extrabold" style={{ color: p.title }}>
                        Bonus
                      </p>
                      <p className="font-display text-[30px] font-black leading-tight tabular text-[#e5193f]">+{money(data.amount)}</p>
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
