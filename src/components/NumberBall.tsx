import React from 'react';

interface NumberBallProps {
  digit: number;
  /** `custom` leaves sizing to `className`. */
  size?: 'sm' | 'md' | 'lg' | 'custom';
  className?: string;
}

const SIZES = {
  sm: 'h-[26px] w-[26px] text-[12px]',
  md: 'h-8 w-8 text-sm',
  lg: 'h-10 w-10 text-base',
  custom: '',
};

/** A drawn result as a lacquered ball with a gold ring. 0–4 SMALL (black), 5–9 BIG (red). */
export const NumberBall: React.FC<NumberBallProps> = ({ digit, size = 'md', className = '' }) => {
  const isBig = digit >= 5;
  return (
    <span
      aria-label={`${digit}, ${isBig ? 'big' : 'small'}`}
      className={`grid shrink-0 place-items-center rounded-full font-semibold tabular leading-none text-fg ring-[1.5px] ring-gold-500/90 shadow-[0_2px_6px_rgb(0_0_0/0.5)] ${
        isBig
          ? 'bg-[radial-gradient(circle_at_35%_30%,#ff7676,#d11f2a_45%,#6e0a13)]'
          : 'bg-[radial-gradient(circle_at_35%_30%,#6a6a6a,#1a1a1a_50%,#000)]'
      } ${SIZES[size]} ${className}`}
    >
      {digit}
    </span>
  );
};
