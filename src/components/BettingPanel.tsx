import React, { useState } from 'react';
import { Coins, Zap, Check, Sparkles, TrendingUp } from 'lucide-react';
import type { Choice, Round } from '../types/game';
import { soundEffects } from '../utils/audio';

interface BettingPanelProps {
  round?: Round;
  userBalance: number;
  userBetsThisRound: { big: number; small: number };
  onPlaceBet: (choice: Choice, amount: number) => void;
  isLocked: boolean;
}

export const BettingPanel: React.FC<BettingPanelProps> = ({
  round,
  userBalance,
  userBetsThisRound,
  onPlaceBet,
  isLocked,
}) => {
  const [selectedChoice, setSelectedChoice] = useState<Choice>('BIG');
  const [stakeAmount, setStakeAmount] = useState<number>(50);
  const [customInput, setCustomInput] = useState<string>('50');

  const chips: { value: number | 'All In'; label: string; color: string; border: string; text: string }[] = [
    { value: 10, label: '10', color: 'from-amber-700/30 to-amber-900/60', border: 'border-amber-600/60', text: 'text-amber-300' },
    { value: 50, label: '50', color: 'from-blue-700/30 to-blue-900/60', border: 'border-blue-500/60', text: 'text-blue-300' },
    { value: 100, label: '100', color: 'from-rose-700/30 to-rose-900/60', border: 'border-rose-500/60', text: 'text-rose-300' },
    { value: 500, label: '500', color: 'from-purple-700/30 to-purple-900/60', border: 'border-purple-500/60', text: 'text-purple-300' },
    { value: 1000, label: '1k', color: 'from-amber-500/30 to-yellow-600/50', border: 'border-yellow-400/70', text: 'text-yellow-200' },
    { value: 'All In', label: 'MAX', color: 'from-emerald-600/30 to-teal-900/60', border: 'border-emerald-400/80', text: 'text-emerald-300' },
  ];

  const multBig = round?.multiplier_big ?? 1.95;
  const multSmall = round?.multiplier_small ?? 1.95;
  const totalBig = round?.total_big_pool ?? 0;
  const totalSmall = round?.total_small_pool ?? 0;
  const totalPool = totalBig + totalSmall;

  const handleChipClick = (chipVal: number | 'All In') => {
    soundEffects.chip();
    if (chipVal === 'All In') {
      const allInVal = Math.floor(userBalance);
      setStakeAmount(allInVal);
      setCustomInput(String(allInVal));
    } else {
      setStakeAmount(chipVal);
      setCustomInput(String(chipVal));
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value.replace(/[^0-9]/g, '');
    setCustomInput(val);
    const num = Number(val);
    if (!isNaN(num)) {
      setStakeAmount(num);
    }
  };

  const handleQuickAdjust = (type: 'half' | 'double' | 'max') => {
    soundEffects.click();
    let next = stakeAmount;
    if (type === 'half') next = Math.max(1, Math.floor(stakeAmount / 2));
    if (type === 'double') next = Math.min(Math.floor(userBalance), stakeAmount * 2);
    if (type === 'max') next = Math.floor(userBalance);
    setStakeAmount(next);
    setCustomInput(String(next));
  };

  const handleConfirmBet = () => {
    if (isLocked || stakeAmount <= 0 || stakeAmount > userBalance) {
      soundEffects.lockWarning();
      return;
    }
    soundEffects.click();
    onPlaceBet(selectedChoice, stakeAmount);
  };

  const currentMultiplier = selectedChoice === 'BIG' ? multBig : multSmall;
  const potentialPayout = (stakeAmount * currentMultiplier).toFixed(2);
  const potentialProfit = (stakeAmount * currentMultiplier - stakeAmount).toFixed(2);

  // Pool distribution percentages
  const bigPercent = totalPool > 0 ? Math.round((totalBig / totalPool) * 100) : 50;
  const smallPercent = 100 - bigPercent;

  return (
    <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-4 sm:p-5 flex flex-col gap-4 sm:gap-5 shadow-xl">
      {/* Choice Selection: BIG (5-9) vs SMALL (0-4) */}
      <div className="grid grid-cols-2 gap-2.5 sm:gap-3.5">
        {/* BIG BUTTON */}
        <button
          onClick={() => {
            soundEffects.click();
            setSelectedChoice('BIG');
          }}
          disabled={isLocked}
          className={`relative flex flex-col items-center justify-between p-3.5 sm:p-4 rounded-2xl text-left border transition-all duration-200 cursor-pointer min-h-[92px] sm:min-h-[105px] disabled:opacity-60 disabled:cursor-not-allowed ${
            selectedChoice === 'BIG'
              ? 'bg-gradient-to-b from-emerald-600 to-emerald-700 hover:from-emerald-500 hover:to-emerald-600 border-emerald-400 text-white shadow-xl shadow-emerald-950/80 ring-2 ring-emerald-400/60'
              : 'bg-slate-900/90 border-slate-800 hover:border-emerald-600/60 text-slate-300 hover:bg-slate-800/80'
          }`}
        >
          <div className="w-full flex items-center justify-between">
            <div>
              <span className="font-extrabold text-base sm:text-lg tracking-tight block leading-tight">BIG</span>
              <span className="text-[10px] sm:text-[11px] font-mono tracking-wider opacity-85 text-emerald-200 block">
                5 · 6 · 7 · 8 · 9
              </span>
            </div>
            <span
              className={`font-mono text-xs sm:text-sm px-2 py-0.5 rounded-lg font-black shadow-inner ${
                selectedChoice === 'BIG'
                  ? 'bg-emerald-950/90 text-emerald-200 border border-emerald-400/50'
                  : 'bg-emerald-950/40 text-emerald-400 border border-emerald-800/40'
              }`}
            >
              {multBig.toFixed(2)}x
            </span>
          </div>

          <div className="w-full mt-2.5 flex items-end justify-between text-[11px] sm:text-xs">
            <div>
              <span className="text-[10px] opacity-75 block">Stake Pool</span>
              <span className="font-mono font-bold">${totalBig.toLocaleString()}</span>
            </div>
            {userBetsThisRound.big > 0 && (
              <span className="font-mono text-[10px] sm:text-[11px] font-bold px-2 py-0.5 rounded bg-black/40 text-emerald-300 border border-emerald-500/30">
                You: ${userBetsThisRound.big}
              </span>
            )}
          </div>
        </button>

        {/* SMALL BUTTON */}
        <button
          onClick={() => {
            soundEffects.click();
            setSelectedChoice('SMALL');
          }}
          disabled={isLocked}
          className={`relative flex flex-col items-center justify-between p-3.5 sm:p-4 rounded-2xl text-left border transition-all duration-200 cursor-pointer min-h-[92px] sm:min-h-[105px] disabled:opacity-60 disabled:cursor-not-allowed ${
            selectedChoice === 'SMALL'
              ? 'bg-gradient-to-b from-indigo-600 to-indigo-700 hover:from-indigo-500 hover:to-indigo-600 border-indigo-400 text-white shadow-xl shadow-indigo-950/80 ring-2 ring-indigo-400/60'
              : 'bg-slate-900/90 border-slate-800 hover:border-indigo-600/60 text-slate-300 hover:bg-slate-800/80'
          }`}
        >
          <div className="w-full flex items-center justify-between">
            <div>
              <span className="font-extrabold text-base sm:text-lg tracking-tight block leading-tight">SMALL</span>
              <span className="text-[10px] sm:text-[11px] font-mono tracking-wider opacity-85 text-indigo-200 block">
                0 · 1 · 2 · 3 · 4
              </span>
            </div>
            <span
              className={`font-mono text-xs sm:text-sm px-2 py-0.5 rounded-lg font-black shadow-inner ${
                selectedChoice === 'SMALL'
                  ? 'bg-indigo-950/90 text-indigo-200 border border-indigo-400/50'
                  : 'bg-indigo-950/40 text-indigo-400 border border-indigo-800/40'
              }`}
            >
              {multSmall.toFixed(2)}x
            </span>
          </div>

          <div className="w-full mt-2.5 flex items-end justify-between text-[11px] sm:text-xs">
            <div>
              <span className="text-[10px] opacity-75 block">Stake Pool</span>
              <span className="font-mono font-bold">${totalSmall.toLocaleString()}</span>
            </div>
            {userBetsThisRound.small > 0 && (
              <span className="font-mono text-[10px] sm:text-[11px] font-bold px-2 py-0.5 rounded bg-black/40 text-indigo-300 border border-indigo-500/30">
                You: ${userBetsThisRound.small}
              </span>
            )}
          </div>
        </button>
      </div>

      {/* Live Pool Proportion Gauge */}
      <div className="space-y-1.5">
        <div className="flex justify-between text-[10px] sm:text-[11px] font-mono text-slate-400">
          <span className="text-emerald-400 font-semibold">BIG {bigPercent}%</span>
          <span className="text-slate-500">Live Pool: ${totalPool.toLocaleString()}</span>
          <span className="text-indigo-400 font-semibold">SMALL {smallPercent}%</span>
        </div>
        <div className="h-2 w-full bg-slate-950 rounded-full overflow-hidden flex ring-1 ring-slate-800">
          <div
            className="h-full bg-emerald-500 transition-all duration-500"
            style={{ width: `${bigPercent}%` }}
          />
          <div
            className="h-full bg-indigo-500 transition-all duration-500"
            style={{ width: `${smallPercent}%` }}
          />
        </div>
      </div>

      {/* Tactical Casino Token Chips */}
      <div>
        <div className="flex items-center justify-between mb-2">
          <span className="text-[11px] sm:text-xs font-semibold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
            <Coins className="w-3.5 h-3.5 text-amber-400" />
            Casino Token Chips
          </span>
          <span className="text-[10px] sm:text-xs text-slate-500 font-mono">
            Balance: ${Math.floor(userBalance).toLocaleString()}
          </span>
        </div>
        <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
          {chips.map((chip) => {
            const isChipSelected =
              chip.value === 'All In'
                ? stakeAmount === Math.floor(userBalance) && userBalance > 0
                : stakeAmount === chip.value;

            return (
              <button
                key={String(chip.value)}
                onClick={() => handleChipClick(chip.value)}
                disabled={isLocked}
                className={`relative group flex flex-col items-center justify-center p-2 rounded-2xl border transition-all cursor-pointer min-h-[48px] bg-gradient-to-b ${chip.color} ${chip.border} ${
                  isChipSelected
                    ? 'ring-2 ring-amber-400 scale-[1.03] shadow-lg shadow-amber-950/60'
                    : 'hover:scale-[1.02] opacity-90 hover:opacity-100'
                }`}
              >
                {/* Chip Inner Circle Embellishment */}
                <div className="w-full flex items-center justify-center">
                  <span className={`font-mono font-black text-xs sm:text-sm tracking-tight ${chip.text}`}>
                    {chip.value === 'All In' ? 'MAX' : `$${chip.label}`}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Stake Amount Input & Quick Multipliers */}
      <div className="bg-slate-950/70 border border-slate-800/80 rounded-xl p-2.5 sm:p-3 flex flex-col sm:flex-row items-center gap-2.5 sm:gap-3">
        <div className="w-full sm:w-1/2 flex items-center gap-2">
          <span className="text-xs text-slate-500 uppercase font-bold shrink-0">Wager</span>
          <div className="relative w-full">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 font-mono text-slate-500 text-sm">$</span>
            <input
              type="text"
              value={customInput}
              onChange={handleInputChange}
              disabled={isLocked}
              placeholder="0.00"
              className="w-full bg-slate-900 border border-slate-700 text-slate-100 font-mono font-bold text-sm pl-7 pr-3 py-2.5 rounded-lg focus:outline-none focus:ring-1 focus:ring-emerald-500 disabled:opacity-50 min-h-[44px]"
            />
          </div>
        </div>

        {/* Quick multipliers 1/2, 2x, Max */}
        <div className="w-full sm:w-1/2 flex items-center gap-2 justify-end">
          <button
            onClick={() => handleQuickAdjust('half')}
            disabled={isLocked}
            className="flex-1 sm:flex-none px-3 py-2 text-xs font-mono font-semibold bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800 rounded-lg transition-colors cursor-pointer min-h-[40px]"
          >
            ½
          </button>
          <button
            onClick={() => handleQuickAdjust('double')}
            disabled={isLocked}
            className="flex-1 sm:flex-none px-3 py-2 text-xs font-mono font-semibold bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800 rounded-lg transition-colors cursor-pointer min-h-[40px]"
          >
            2×
          </button>
          <button
            onClick={() => handleQuickAdjust('max')}
            disabled={isLocked}
            className="flex-1 sm:flex-none px-3 py-2 text-xs font-mono font-semibold bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800 rounded-lg transition-colors cursor-pointer min-h-[40px]"
          >
            MAX
          </button>
        </div>
      </div>

      {/* Potential Payout & Confirm Button */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 sm:gap-4 pt-1 border-t border-slate-800/80">
        <div className="flex items-center justify-between sm:justify-start gap-4 px-1">
          <div>
            <span className="text-[10px] sm:text-[11px] text-slate-500 block uppercase font-medium">Est. Payout</span>
            <span className="font-mono font-bold text-xs sm:text-sm text-emerald-400">
              ${potentialPayout} <span className="text-[10px] text-slate-500 font-normal">({currentMultiplier.toFixed(2)}x)</span>
            </span>
          </div>
          <div className="text-right sm:text-left">
            <span className="text-[10px] sm:text-[11px] text-slate-500 block uppercase font-medium">Net Profit</span>
            <span className="font-mono font-bold text-xs sm:text-sm text-slate-300">+${potentialProfit}</span>
          </div>
        </div>

        <button
          onClick={handleConfirmBet}
          disabled={isLocked || stakeAmount <= 0 || stakeAmount > userBalance}
          className={`w-full sm:w-auto min-w-[200px] flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl font-bold text-sm transition-all duration-200 cursor-pointer shadow-lg min-h-[48px] disabled:opacity-50 disabled:cursor-not-allowed ${
            selectedChoice === 'BIG'
              ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950 shadow-emerald-500/30'
              : 'bg-indigo-600 hover:bg-indigo-500 text-white shadow-indigo-600/30'
          }`}
        >
          <Zap className="w-4 h-4 fill-current" />
          {isLocked
            ? 'Bets Locked (Closes at 5s)'
            : stakeAmount > userBalance
            ? 'Insufficient Balance'
            : `Place Bet on ${selectedChoice}`}
        </button>
      </div>
    </div>
  );
};
