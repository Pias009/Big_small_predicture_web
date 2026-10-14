import React from 'react';
import { ChevronLeft, Volume2 } from 'lucide-react';
import { Logo } from './Logo';

/** Yellow app bar for inner screens: back · centred logo · actions. */
export const AppBar: React.FC<{ onBack?: () => void; right?: React.ReactNode }> = ({ onBack, right }) => (
  <header className="brand-bar sticky top-0 z-30 flex h-14 items-center justify-between px-2">
    <div className="w-24">
      {onBack && (
        <button onClick={onBack} aria-label="Back" className="grid h-11 w-11 place-items-center rounded-full text-white hover:bg-white/15">
          <ChevronLeft className="h-7 w-7 drop-shadow" />
        </button>
      )}
    </div>
    <Logo onBrand />
    <div className="flex w-24 items-center justify-end gap-1">{right}</div>
  </header>
);

/** White bar with the logo, used on the home screen. */
export const TopBar: React.FC<{ right?: React.ReactNode }> = ({ right }) => (
  <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-line bg-card/95 px-4 backdrop-blur">
    <Logo />
    <div className="flex items-center gap-1">{right}</div>
  </header>
);

export const IconButton: React.FC<{ label: string; onClick?: () => void; children: React.ReactNode; onBrand?: boolean }> = ({
  label,
  onClick,
  children,
  onBrand,
}) => (
  <button
    onClick={onClick}
    aria-label={label}
    className={`grid h-11 w-11 place-items-center rounded-full transition-colors ${
      onBrand ? 'text-white hover:bg-white/15' : 'text-brand-600 hover:bg-brand-50'
    }`}
  >
    {children}
  </button>
);

/** Scrolling announcement strip with a Detail button. */
export const NoticeBar: React.FC<{ text: string; onDetail: () => void; className?: string }> = ({ text, onDetail, className = '' }) => (
  <div className={`card flex h-12 items-center gap-2 overflow-hidden rounded-full pl-3 pr-1.5 ${className}`}>
    <Volume2 className="h-5 w-5 shrink-0 text-brand-500" />
    <div className="relative min-w-0 flex-1 overflow-hidden">
      <p className="inline-block animate-marquee whitespace-nowrap pl-[100%] text-sm text-ink-soft">{text}</p>
    </div>
    <button onClick={onDetail} className="btn-brand h-9 shrink-0 rounded-full px-4 text-sm font-bold">
      Detail
    </button>
  </div>
);
