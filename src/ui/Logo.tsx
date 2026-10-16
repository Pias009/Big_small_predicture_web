import React, { useId } from 'react';

/** Apex wordmark. `onBrand` is for use on the yellow app bar. */
export const Logo: React.FC<{ onBrand?: boolean; className?: string }> = ({ onBrand = false, className = '' }) => {
  // Unique gradient ids: several logos can be on screen at once
  const uid = useId().replace(/:/g, '');
  return (
  <span className={`inline-flex items-center gap-1.5 ${className}`} aria-label="Apex">
    <svg viewBox="0 0 40 40" className="h-8 w-8 shrink-0" aria-hidden>
      <defs>
        <linearGradient id={`ring-${uid}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={onBrand ? '#ffffff' : '#ffd23f'} />
          <stop offset="1" stopColor={onBrand ? '#fff1b8' : '#f29d00'} />
        </linearGradient>
        <linearGradient id={`core-${uid}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#b07cff" />
          <stop offset="1" stopColor="#7a35e8" />
        </linearGradient>
      </defs>
      <circle cx="20" cy="20" r="19" fill={`url(#ring-${uid})`} />
      <circle cx="20" cy="20" r="14.5" fill={`url(#core-${uid})`} />
      <path d="M20 10.5 27 29h-4.2l-1.3-3.8h-3l-1.3 3.8H13zm0 6.2-1.6 5h3.2z" fill="#fff" />
    </svg>
    <span
      className={`font-display text-[22px] font-black italic leading-none tracking-tight ${
        onBrand ? 'text-white [text-shadow:0_2px_0_rgb(60_0_80/0.45)]' : 'bg-gradient-to-b from-brand-400 to-brand-600 bg-clip-text text-transparent'
      }`}
    >
      APEX
    </span>
  </span>
);
};
