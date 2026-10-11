import React, { useState } from 'react';
import { X, Wallet, Check, DollarSign } from 'lucide-react';
import { soundEffects } from '../utils/audio';

interface DepositModalProps {
  isOpen: boolean;
  onClose: () => void;
  onDeposit: (amount: number) => void;
  currentBalance: number;
}

export const DepositModal: React.FC<DepositModalProps> = ({
  isOpen,
  onClose,
  onDeposit,
  currentBalance,
}) => {
  const [selectedAmount, setSelectedAmount] = useState<number>(1000);
  const [customAmount, setCustomAmount] = useState<string>('1000');

  if (!isOpen) return null;

  const presets = [200, 500, 1000, 5000, 10000];

  const handleSelectPreset = (amt: number) => {
    soundEffects.chip();
    setSelectedAmount(amt);
    setCustomAmount(String(amt));
  };

  const handleCustomChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value.replace(/[^0-9]/g, '');
    setCustomAmount(val);
    const num = Number(val);
    if (!isNaN(num)) setSelectedAmount(num);
  };

  const handleConfirm = () => {
    if (selectedAmount <= 0) return;
    soundEffects.win();
    onDeposit(selectedAmount);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/75 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="bg-slate-900 border border-slate-800 w-full max-w-md rounded-2xl p-4 sm:p-6 shadow-2xl relative space-y-4 sm:space-y-5">
        <button
          onClick={onClose}
          className="absolute top-3 right-3 sm:top-4 sm:right-4 p-2 rounded-lg text-slate-400 hover:text-slate-200 hover:bg-slate-800 transition-colors cursor-pointer min-h-[36px] min-w-[36px] flex items-center justify-center"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="flex items-center gap-3">
          <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
            <Wallet className="w-4 h-4 sm:w-5 sm:h-5" />
          </div>
          <div>
            <h3 className="text-sm sm:text-base font-bold text-slate-100">Top Up Player Ledger</h3>
            <p className="text-[11px] sm:text-xs text-slate-400">Instant testnet deposit to place prediction wagers</p>
          </div>
        </div>

        <div className="p-3 bg-slate-950/60 rounded-xl border border-slate-800 flex justify-between items-center text-xs">
          <span className="text-slate-400">Current Ledger Balance:</span>
          <span className="font-mono font-bold text-emerald-400 text-sm">
            ${currentBalance.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </span>
        </div>

        {/* Presets */}
        <div>
          <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider block mb-2">
            Preset Top-Up Packages
          </label>
          <div className="grid grid-cols-5 gap-1.5 sm:gap-2">
            {presets.map((amt) => (
              <button
                key={amt}
                onClick={() => handleSelectPreset(amt)}
                className={`py-2 px-1 text-[11px] sm:text-xs font-mono font-bold rounded-xl border transition-all cursor-pointer min-h-[40px] flex items-center justify-center ${
                  selectedAmount === amt
                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400 shadow-md ring-1 ring-emerald-400/40'
                    : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700 hover:bg-slate-800'
                }`}
              >
                ${amt >= 1000 ? `${amt / 1000}k` : amt}
              </button>
            ))}
          </div>
        </div>

        {/* Custom Input */}
        <div>
          <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider block mb-2">
            Custom Amount ($)
          </label>
          <div className="relative">
            <DollarSign className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
            <input
              type="text"
              value={customAmount}
              onChange={handleCustomChange}
              className="w-full bg-slate-950 border border-slate-700 text-slate-100 font-mono font-bold text-sm pl-9 pr-3 py-2.5 rounded-xl focus:outline-none focus:ring-1 focus:ring-emerald-500 min-h-[44px]"
            />
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center gap-2.5 sm:gap-3 pt-1 sm:pt-2">
          <button
            onClick={onClose}
            className="flex-1 py-3 px-4 rounded-xl text-xs font-bold bg-slate-800 hover:bg-slate-700 text-slate-300 transition-colors cursor-pointer min-h-[44px]"
          >
            Cancel
          </button>
          <button
            onClick={handleConfirm}
            className="flex-1 py-3 px-4 rounded-xl text-xs font-bold bg-emerald-500 hover:bg-emerald-400 text-slate-950 shadow-lg shadow-emerald-500/20 transition-colors flex items-center justify-center gap-1.5 cursor-pointer min-h-[44px]"
          >
            <Check className="w-4 h-4" />
            Add (${selectedAmount.toLocaleString()})
          </button>
        </div>
      </div>
    </div>
  );
};
