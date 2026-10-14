import React, { useId } from 'react';
import { colorsOf } from '../engine/wingo';

const RING: Record<string, string> = {
  green: '#17b866',
  red: '#f43f5e',
  violet: '#9354f5',
};

const ringGradient = (digit: number) => {
  const [a, b] = colorsOf(digit).map((c) => RING[c]);
  return b ? `linear-gradient(135deg, ${a} 0 50%, ${b} 50% 100%)` : `linear-gradient(135deg, ${a}, ${a})`;
};

/** Text gradient for a result digit, split for 0 and 5 like the balls. */
export const digitTextStyle = (digit: number): React.CSSProperties => {
  const [a, b] = colorsOf(digit).map((c) => RING[c]);
  return {
    background: b ? `linear-gradient(180deg, ${a} 0 50%, ${b} 50% 100%)` : a,
    WebkitBackgroundClip: 'text',
    backgroundClip: 'text',
    color: 'transparent',
  };
};

interface BallProps {
  digit: number;
  size?: number;
  className?: string;
}

/** WinGo number ball: coloured ring, pearl centre, coloured digit. */
export const Ball: React.FC<BallProps> = ({ digit, size = 28, className = '' }) => {
  // The digit is SVG text: CSS gradient text breaks inside scrolled, composited layers in Chrome
  const id = useId().replace(/:/g, '');
  const [a, b] = colorsOf(digit).map((c) => RING[c]);
  return (
    // Outer span takes the caller's layout classes (e.g. `absolute ...`); the inner one is the ball
    <span aria-label={`${digit}`} className={`inline-block shrink-0 rounded-full ${className}`} style={{ width: size, height: size }}>
      <span
        className="relative grid h-full w-full place-items-center rounded-full"
        style={{ background: ringGradient(digit), boxShadow: '0 3px 8px -3px rgb(29 26 47 / 0.45), inset 0 -2px 3px rgb(0 0 0 / 0.15)' }}
      >
        <span
          className="absolute rounded-full"
          style={{
            inset: Math.max(2, size * 0.1),
            background: 'radial-gradient(circle at 35% 30%, #ffffff 0%, #f6f4fb 55%, #e3dfef 100%)',
            boxShadow: 'inset 0 1px 2px rgb(255 255 255 / 0.9)',
          }}
        />
        <svg viewBox="0 0 100 100" className="relative h-full w-full" aria-hidden>
          <defs>
            <linearGradient id={`d-${id}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0.5" stopColor={a} />
              <stop offset="0.5" stopColor={b ?? a} />
            </linearGradient>
          </defs>
          <text
            x="50"
            y="53"
            textAnchor="middle"
            dominantBaseline="central"
            fontSize="56"
            fontWeight="900"
            fontFamily="Outfit, 'Plus Jakarta Sans', sans-serif"
            fill={`url(#d-${id})`}
          >
            {digit}
          </text>
        </svg>
      </span>
    </span>
  );
};
