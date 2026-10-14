import React, { useState } from 'react';
import { Wallet } from 'lucide-react';
import { soundEffects } from '../utils/audio';
import { Sheet } from './Sheet';
import { chipStyleFor, chipLabel } from './Casino';

interface DepositModalProps {
  isOpen: boolean;
  onClose: () => void;
  onDeposit: (amount: number) => void;
  currentBalance: number;
}

const PRESETS = [100, 500, 1000, 2500, 5000, 10000];
const money = (n: number, frac = 2) =>
  n.toLocaleString(undefined, { minimumFractionDigits: frac, maximumFractionDigits: frac });

export const DepositModal: React.FC<DepositModalProps> = ({ isOpen, onClose, onDeposit, currentBalance }) => {
  const [selectedAmount, setSelectedAmount] = useState<number>(1000);
  const [customAmount, setCustomAmount] = useState<string>('1000');

  const handleSelectPreset = (amt: number) => {
    soundEffects.chip();
    setSelectedAmount(amt);
    setCustomAmount(String(amt));
  };

  const handleCustomChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value.replace(/[^0-9]/g, '');
    setCustomAmount(val);
    setSelectedAmount(Number(val) || 0);
  };

  const handleConfirm = () => {
    if (selectedAmount <= 0) return;
    soundEffects.win();
    onDeposit(selectedAmount);
    onClose();
  };

  return (
    <Sheet
      open={isOpen}
      onClose={onClose}
      title="Cashier"
      subtitle="Buy chips · test credits, added instantly"
      icon={
        <span className="btn-gold grid h-11 w-11 shrink-0 place-items-center rounded-full">
          <Wallet className="h-5 w-5" />
        </span>
      }
    >
      <div className="mb-5 flex items-center justify-between rounded-2xl border border-gold-500/25 bg-black/30 px-4 py-3">
        <span className="text-sm font-medium text-fg-muted">Chips on hand</span>
        <span className="gold-text font-display text-lg font-bold tabular">${money(currentBalance)}</span>
      </div>

      <p className="mb-2 font-display text-xs font-semibold uppercase tracking-[0.14em] text-gold-300">Choose an amount</p>
      <div className="mb-4 grid grid-cols-3 gap-2">
        {PRESETS.map((amt) => {
          const active = selectedAmount === amt;
          return (
            <button
              key={amt}
              onClick={() => handleSelectPreset(amt)}
              aria-pressed={active}
              className={`flex min-h-12 items-center justify-center gap-2 rounded-xl border text-base font-bold tabular transition-colors ${
                active
                  ? 'border-gold-300 bg-gold-500/15 text-gold-200'
                  : 'border-gold-500/25 bg-black/25 text-fg hover:border-gold-400/60'
              }`}
            >
              <span aria-hidden style={chipStyleFor(amt >= 5000 ? 5000 : amt >= 1000 ? 1000 : amt >= 500 ? 500 : 100)} className="casino-chip h-4 w-4 shadow-none" />
              ${chipLabel(amt)}
            </button>
          );
        })}
      </div>

      <label className="mb-2 block font-display text-xs font-semibold uppercase tracking-[0.14em] text-gold-300" htmlFor="deposit-amount">
        Or enter your own
      </label>
      <div className="mb-5 flex h-12 items-center rounded-xl border border-gold-500/35 bg-black/30 px-4 focus-within:border-gold-400">
        <span className="mr-1 font-display text-lg font-semibold text-gold-500">$</span>
        <input
          id="deposit-amount"
          type="text"
          inputMode="numeric"
          value={customAmount}
          onChange={handleCustomChange}
          className="w-full bg-transparent text-lg font-bold tabular text-fg focus:outline-none"
        />
      </div>

      <button
        onClick={handleConfirm}
        disabled={selectedAmount <= 0}
        className="btn-gold h-14 w-full rounded-2xl font-display text-base font-bold uppercase tracking-[0.08em] transition-transform active:scale-[0.98] disabled:opacity-50"
      >
        Buy ${money(selectedAmount, 0)} in chips
      </button>
    </Sheet>
  );
};
