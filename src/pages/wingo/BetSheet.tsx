import React, { useEffect, useState } from 'react';
import { Check, Minus, Plus } from 'lucide-react';
import type { BetPick, IntervalSeconds } from '../../types/game';
import { Sheet } from '../../ui/Sheet';
import { isNumberPick, pickLabel, colorsOf } from '../../engine/wingo';
import { INTERVAL_NAMES, money } from '../../ui/format';

export const MULTIPLIERS = [1, 5, 10, 20, 50, 100];
const BASE_AMOUNTS = [1, 5, 10, 20, 50, 100];

/** Header colour for each pick. */
/** `text` is the readable label colour on that gradient (neon green needs dark text). */
export const pickTheme = (pick: BetPick): { bar: string; button: string; text: string } => {
  const byColor = {
    green: { bar: 'from-green-400 to-green-600', button: 'from-green-400 to-green-600', text: 'text-night' },
    red: { bar: 'from-red-400 to-red-600', button: 'from-red-500 to-red-600', text: 'text-white' },
    violet: { bar: 'from-violet-400 to-violet-600', button: 'from-violet-500 to-violet-600', text: 'text-white' },
  };
  if (pick === 'BIG') return { bar: 'from-big-400 to-big-600', button: 'from-big-500 to-big-600', text: 'text-white' };
  if (pick === 'SMALL') return { bar: 'from-small-400 to-small-600', button: 'from-small-500 to-small-600', text: 'text-white' };
  if (pick === 'GREEN') return byColor.green;
  if (pick === 'RED') return byColor.red;
  if (pick === 'VIOLET') return byColor.violet;
  return byColor[colorsOf(Number(pick.slice(1)))[0]];
};

interface BetSheetProps {
  pick: BetPick | null;
  interval: IntervalSeconds;
  balance: number;
  defaultMultiplier: number;
  onClose: () => void;
  onConfirm: (pick: BetPick, amount: number) => void;
  onRules: () => void;
}

export const BetSheet: React.FC<BetSheetProps> = ({ pick, interval, balance, defaultMultiplier, onClose, onConfirm, onRules }) => {
  const [base, setBase] = useState(1);
  // Kept as text so the box can be cleared and retyped; empty counts as 0 until it loses focus
  const [qtyText, setQtyText] = useState('1');
  const qty = Number(qtyText) || 0;
  const setQty = (fn: (q: number) => number) => setQtyText(String(fn(Math.max(1, qty))));
  const [mult, setMult] = useState(defaultMultiplier);
  const [agree, setAgree] = useState(true);

  // Each time the sheet opens, start from the board's multiplier
  useEffect(() => {
    if (pick) {
      setQtyText('1');
      setMult(defaultMultiplier);
    }
  }, [pick, defaultMultiplier]);

  const total = base * qty * mult;
  const theme = pick ? pickTheme(pick) : pickTheme('GREEN');
  const tooMuch = total > balance;

  const chip = (on: boolean, compact = false) =>
    `h-9 rounded-lg text-sm font-bold transition-colors ${compact ? 'min-w-9 sm:min-w-10 px-2' : 'min-w-11 sm:min-w-12 px-3'} ${
      on ? `bg-gradient-to-b ${theme.button} ${theme.text} shadow` : 'bg-page text-ink-soft hover:bg-line'
    }`;

  return (
    <Sheet
      open={!!pick}
      onClose={onClose}
      header={
        pick && (
          <div className={`relative bg-gradient-to-b ${theme.bar} px-4 pb-10 pt-4 text-center ${theme.text}`}>
            <p className="font-display text-xl font-extrabold">WinGo {INTERVAL_NAMES[interval]}</p>
            <p className="mx-auto mt-2 w-max rounded-full bg-white px-5 py-1.5 text-sm font-bold text-night">
              Select <span className="text-night">{isNumberPick(pick) ? `number ${pickLabel(pick)}` : pickLabel(pick)}</span>
            </p>
            <span className="absolute inset-x-0 -bottom-px h-6 rounded-t-[50%] bg-card" />
          </div>
        )
      }
    >
      <div className="space-y-4 px-4 pb-4">
        <div className="flex items-center justify-between gap-3">
          <span className="text-[15px] font-semibold text-ink">Balance</span>
          <div className="flex flex-wrap justify-end gap-1.5">
            {BASE_AMOUNTS.map((b) => (
              <button key={b} onClick={() => setBase(b)} aria-pressed={base === b} className={chip(base === b, true)}>
                {b}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between gap-3">
          <span className="text-[15px] font-semibold text-ink">Quantity</span>
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => setQty((q) => Math.max(1, q - 1))}
              aria-label="Decrease quantity"
              className={`grid h-9 w-9 place-items-center rounded-lg bg-gradient-to-b ${theme.button} ${theme.text}`}
            >
              <Minus className="h-4 w-4" strokeWidth={3} />
            </button>
            <input
              aria-label="Quantity"
              inputMode="numeric"
              value={qtyText}
              onChange={(e) => setQtyText(e.target.value.replace(/\D/g, '').replace(/^0+/, ''))}
              onFocus={(e) => e.target.select()}
              onBlur={() => !qty && setQtyText('1')}
              className="h-9 min-w-16 max-w-28 px-2 rounded-lg border border-line bg-page text-center text-base font-bold text-ink outline-none focus:border-brand-400 font-mono"
            />
            <button
              onClick={() => setQty((q) => q + 1)}
              aria-label="Increase quantity"
              className={`grid h-9 w-9 place-items-center rounded-lg bg-gradient-to-b ${theme.button} ${theme.text}`}
            >
              <Plus className="h-4 w-4" strokeWidth={3} />
            </button>
            <button
              type="button"
              onClick={() => {
                const unit = base * mult;
                const maxQ = Math.max(1, Math.floor(balance / unit));
                setQtyText(String(maxQ));
              }}
              title="Set maximum quantity based on your balance"
              className="h-9 px-2.5 rounded-lg border border-brand-400/40 bg-brand-500/20 text-xs font-bold text-brand-300 hover:bg-brand-500/30 transition-colors"
            >
              MAX
            </button>
          </div>
        </div>

        <div className="flex flex-wrap justify-end gap-1.5">
          {MULTIPLIERS.map((m) => (
            <button key={m} onClick={() => setMult(m)} aria-pressed={mult === m} className={chip(mult === m)}>
              X{m}
            </button>
          ))}
        </div>

        <label className="flex cursor-pointer items-center gap-2 text-sm text-ink-soft">
          <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="peer sr-only" />
          <span className="grid h-5 w-5 place-items-center rounded-full border-2 border-green-500 text-white peer-checked:bg-green-500">
            <Check className="h-3 w-3" strokeWidth={4} />
          </span>
          I agree
          <button type="button" onClick={onRules} className="font-semibold text-red-500 hover:underline">
            《Pre-sale rules》
          </button>
        </label>
        {tooMuch && <p className="text-sm font-semibold text-red-400">Not enough balance for {money(total)}</p>}
      </div>

      <div className="grid grid-cols-[1fr_2fr]">
        <button onClick={onClose} className="h-14 bg-page text-base font-bold text-ink-soft">
          Cancel
        </button>
        <button
          onClick={() => pick && onConfirm(pick, total)}
          disabled={!agree || tooMuch || total <= 0}
          className={`shine h-14 bg-gradient-to-b ${theme.button} text-base font-extrabold ${theme.text} disabled:opacity-50`}
        >
          Total amount {money(total)}
        </button>
      </div>
    </Sheet>
  );
};
