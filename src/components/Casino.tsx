import React from 'react';

/** Chip face colours by denomination, as on a real table. */
export const CHIP_COLORS: Record<number, { chip: string; ink: string }> = {
  10: { chip: '#1f63c9', ink: '#ffffff' },
  50: { chip: '#c81d2a', ink: '#ffffff' },
  100: { chip: '#161616', ink: '#ffffff' },
  500: { chip: '#6a2db0', ink: '#ffffff' },
  1000: { chip: '#e3ae1c', ink: '#2a1a02' },
  5000: { chip: '#e0661c', ink: '#ffffff' },
};

const chipStyleFor = (value: number) => {
  const c = CHIP_COLORS[value] ?? CHIP_COLORS[100];
  return { ['--chip' as string]: c.chip, ['--chip-ink' as string]: c.ink } as React.CSSProperties;
};

export const chipLabel = (v: number) => (v >= 1000 ? `${v / 1000}K` : String(v));

/** Static casino chip, used as a stake marker. */
export const MiniChip: React.FC<{ value?: number; className?: string }> = ({ value = 100, className = '' }) => (
  <span
    aria-hidden
    style={chipStyleFor(value)}
    className={`casino-chip inline-block h-4 w-4 shrink-0 shadow-none ${className}`}
  />
);

export { chipStyleFor };

/** Gold, engraved section heading with diamond ornaments. */
export const SectionTitle: React.FC<{ children: React.ReactNode; aside?: React.ReactNode; sub?: string }> = ({
  children,
  aside,
  sub,
}) => (
  <div className="mb-4 flex items-center justify-between gap-3">
    <div className="min-w-0">
      <h2 className="flex items-center gap-2 font-display text-[15px] font-semibold uppercase tracking-[0.14em]">
        <span aria-hidden className="h-1.5 w-1.5 rotate-45 bg-gold-500" />
        <span className="gold-text">{children}</span>
      </h2>
      {sub && <p className="mt-0.5 pl-3.5 text-xs text-fg-dim">{sub}</p>}
    </div>
    {aside}
  </div>
);
