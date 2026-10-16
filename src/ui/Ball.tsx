import React, { useId } from 'react';
import { colorsOf, type BallColor } from '../engine/wingo';

const RING: Record<string, string> = {
  green: '#17b866',
  red: '#f43f5e',
  violet: '#9354f5',
};

/** Sphere shading per WinGo colour: lit top-left, base, shadowed rim. */
const SPHERE: Record<BallColor, { light: string; base: string; dark: string; glow: string }> = {
  green: { light: '#a6ffd2', base: '#1fd67c', dark: '#056b39', glow: '31 214 124' },
  red: { light: '#ffb0c0', base: '#ff3d63', dark: '#93092a', glow: '255 61 99' },
  violet: { light: '#e2c6ff', base: '#a35cff', dark: '#4d14b0', glow: '163 92 255' },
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
  /** Slow gloss sweep across the ball (bet board); off under reduced motion. */
  shine?: boolean;
}

/** WinGo number ball: glossy 3D sphere in its colour(s), raised white digit. */
export const Ball: React.FC<BallProps> = ({ digit, size = 28, className = '', shine = false }) => {
  // Everything is SVG: CSS gradient text breaks inside scrolled, composited layers in Chrome
  const id = useId().replace(/:/g, '');
  const [ca, cb] = colorsOf(digit);
  const a = SPHERE[ca];
  const b = cb ? SPHERE[cb] : undefined;
  const body = (key: string, c: (typeof SPHERE)[BallColor]) => (
    // One light source for both halves, so a split ball still reads as a single sphere
    <radialGradient id={`${key}-${id}`} cx="34" cy="28" r="78" gradientUnits="userSpaceOnUse">
      <stop offset="0" stopColor={c.light} />
      <stop offset="0.45" stopColor={c.base} />
      <stop offset="1" stopColor={c.dark} />
    </radialGradient>
  );

  return (
    // Outer span takes the caller's layout classes (e.g. `absolute ...`); the inner one is the ball
    <span aria-label={`${digit}`} className={`inline-block shrink-0 rounded-full ${className}`} style={{ width: size, height: size }}>
      <span
        className="block h-full w-full rounded-full"
        style={{
          borderRadius: '50%',
          boxShadow: `0 ${Math.max(2, size * 0.1)}px ${Math.max(5, size * 0.28)}px -${Math.max(2, size * 0.08)}px rgb(${(b ?? a).glow} / 0.75)`,
        }}
      >
        <svg viewBox="0 0 100 100" className="block h-full w-full overflow-visible" aria-hidden>
          <defs>
            {body('a', a)}
            {b && body('b', b)}
            <clipPath id={`c-${id}`}>
              <circle cx="50" cy="50" r="48" />
            </clipPath>
            <radialGradient id={`hl-${id}`} cx="0.5" cy="0.5" r="0.5">
              <stop offset="0" stopColor="#fff" stopOpacity="0.95" />
              <stop offset="1" stopColor="#fff" stopOpacity="0" />
            </radialGradient>
            <linearGradient id={`band-${id}`} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0" stopColor="#fff" stopOpacity="0" />
              <stop offset="0.5" stopColor="#fff" stopOpacity="0.55" />
              <stop offset="1" stopColor="#fff" stopOpacity="0" />
            </linearGradient>
          </defs>

          <g clipPath={`url(#c-${id})`}>
            <rect width="100" height="100" fill={`url(#a-${id})`} />
            {b && <polygon points="100,0 100,100 0,100" fill={`url(#b-${id})`} />}
            {/* Inset face with a bright rim, like a casino chip */}
            <circle cx="50" cy="50" r="36" fill="rgb(0 0 0 / 0.12)" stroke="rgb(255 255 255 / 0.5)" strokeWidth="2.5" />
            {/* Soft bounce light along the bottom edge */}
            <path d="M18 74 A40 40 0 0 0 82 74" fill="none" stroke="rgb(255 255 255 / 0.35)" strokeWidth="3" strokeLinecap="round" />
            <ellipse cx="36" cy="24" rx="24" ry="13" transform="rotate(-24 36 24)" fill={`url(#hl-${id})`} />
            {shine && (
              <rect
                x="0"
                y="-20"
                width="26"
                height="140"
                fill={`url(#band-${id})`}
                className="ball-shine"
                style={{ animationDelay: `${digit * 0.22}s` }}
              />
            )}
          </g>

          {/* Raised digit: drop shadow, dark outline (one colour, so split balls stay clean), white face */}
          <text x="50" y="56" textAnchor="middle" dominantBaseline="central" fontSize="58" fontWeight="900" fontFamily="Outfit, 'Plus Jakarta Sans', sans-serif" fill="rgb(0 0 0 / 0.35)">
            {digit}
          </text>
          <text
            x="50"
            y="52"
            textAnchor="middle"
            dominantBaseline="central"
            fontSize="58"
            fontWeight="900"
            fontFamily="Outfit, 'Plus Jakarta Sans', sans-serif"
            fill="#fff"
            stroke={a.dark}
            strokeWidth="7"
            strokeLinejoin="round"
            paintOrder="stroke"
          >
            {digit}
          </text>
          <ellipse cx="30" cy="20" rx="7" ry="4" transform="rotate(-30 30 20)" fill="#fff" opacity="0.85" />
        </svg>
      </span>
    </span>
  );
};
