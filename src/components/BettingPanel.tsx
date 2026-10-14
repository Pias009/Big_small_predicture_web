import React, { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Check, Minus, Plus } from 'lucide-react';
import type { Choice, Round } from '../types/game';
import { soundEffects } from '../utils/audio';
import { chipLabel, chipStyleFor, MiniChip } from './Casino';

interface BettingPanelProps {
  round?: Round;
  userBalance: number;
  userBetsThisRound: { big: number; small: number };
  onPlaceBet: (choice: Choice, amount: number) => void;
  isLocked: boolean;
  remainingSeconds: number;
  houseCutPercent: number;
}

const CHIPS = [10, 50, 100, 500, 1000, 5000];
const money = (n: number, frac = 0) =>
  n.toLocaleString(undefined, { minimumFractionDigits: frac, maximumFractionDigits: frac });

interface ChoiceTileProps {
  choice: Choice;
  selected: boolean;
  multiplier: number;
  pool: number;
  myStake: number;
  disabled: boolean;
  onSelect: () => void;
}

/** A betting box printed on the felt; the selected box turns to velvet. */
const ChoiceTile: React.FC<ChoiceTileProps> = ({ choice, selected, multiplier, pool, myStake, disabled, onSelect }) => {
  const isBig = choice === 'BIG';

  const skin = selected
    ? isBig
      ? 'border-gold-300 bg-[radial-gradient(120%_90%_at_30%_10%,#e2323d,#a3121c_55%,#5c0710)] shadow-[0_0_0_1px_rgb(0_0_0/0.4),0_14px_34px_-12px_rgb(209_31_42/0.75),0_0_24px_-6px_rgb(233_194_91/0.55)]'
      : 'border-gold-300 bg-[radial-gradient(120%_90%_at_30%_10%,#3a3a3a,#141414_55%,#000)] shadow-[0_0_0_1px_rgb(0_0_0/0.4),0_14px_34px_-12px_rgb(0_0_0/0.9),0_0_24px_-6px_rgb(233_194_91/0.55)]'
    : 'border-gold-500/45 bg-black/20 hover:border-gold-400/80';

  return (
    <button
      onClick={onSelect}
      disabled={disabled}
      aria-pressed={selected}
      className={`group relative flex min-h-[136px] flex-col justify-between overflow-hidden rounded-2xl border-[1.5px] p-3.5 text-left transition-[transform,box-shadow,border-color] duration-200 active:scale-[0.97] disabled:cursor-not-allowed ${skin}`}
    >
      {/* Inner printed line, like a table marking */}
      <span
        aria-hidden
        className={`pointer-events-none absolute inset-[5px] rounded-[12px] border ${
          selected ? 'border-gold-300/40' : 'border-gold-500/20'
        }`}
      />

      <div className="relative flex items-start justify-between gap-2">
        <div className="min-w-0">
          <span
            className={`block font-display text-[22px] font-bold leading-none tracking-[0.03em] min-[380px]:text-[24px] min-[400px]:text-[26px] ${
              !selected && isBig ? 'text-big-400' : 'text-fg'
            }`}
          >
            {isBig ? 'BIG' : 'SMALL'}
          </span>
          <span className={`mt-1.5 block whitespace-nowrap text-xs font-medium ${selected ? 'text-fg/80' : 'text-fg-muted'}`}>
            Numbers {isBig ? '5 – 9' : '0 – 4'}
          </span>
        </div>
        <span
          className={`grid h-6 w-6 shrink-0 place-items-center rounded-full transition-colors ${
            selected ? 'btn-gold' : 'ring-1 ring-inset ring-gold-500/40'
          }`}
        >
          {selected && <Check className="h-3.5 w-3.5 stroke-[3.5]" />}
        </span>
      </div>

      <div className="relative mt-3 flex items-end justify-between gap-2">
        <div className="min-w-0 leading-tight">
          {myStake > 0 ? (
            <span className="flex items-center gap-1 whitespace-nowrap text-[11px] font-semibold text-gold-300">
              <MiniChip value={isBig ? 50 : 100} className="h-3.5 w-3.5" />${money(myStake)} placed
            </span>
          ) : (
            <span className={`block text-[11px] font-semibold uppercase tracking-wider ${selected ? 'text-fg/70' : 'text-fg-dim'}`}>
              Pool
            </span>
          )}
          <span className="block truncate text-base font-bold tabular text-fg">${money(pool)}</span>
        </div>
        <span className="shrink-0 text-right leading-tight">
          <span className={`block text-[10px] font-semibold uppercase tracking-wider ${selected ? 'text-fg/70' : 'text-fg-dim'}`}>
            Pays
          </span>
          <span className="font-display text-[17px] font-bold tabular text-gold-300">×{multiplier.toFixed(2)}</span>
        </span>
      </div>
    </button>
  );
};

export const BettingPanel: React.FC<BettingPanelProps> = ({
  round,
  userBalance,
  userBetsThisRound,
  onPlaceBet,
  isLocked,
  remainingSeconds,
  houseCutPercent,
}) => {
  const [selectedChoice, setSelectedChoice] = useState<Choice>('BIG');
  const [stakeAmount, setStakeAmount] = useState<number>(50);
  const [customInput, setCustomInput] = useState<string>('50');

  const multBig = round?.multiplier_big ?? 1.95;
  const multSmall = round?.multiplier_small ?? 1.95;
  const totalBig = round?.total_big_pool ?? 0;
  const totalSmall = round?.total_small_pool ?? 0;
  const totalPool = totalBig + totalSmall;
  const bigPercent = totalPool > 0 ? Math.round((totalBig / totalPool) * 100) : 50;
  const smallPercent = 100 - bigPercent;

  const setStake = (n: number) => {
    setStakeAmount(n);
    setCustomInput(String(n));
  };

  const handleChipClick = (v: number) => {
    soundEffects.chip();
    setStake(v);
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value.replace(/[^0-9]/g, '');
    setCustomInput(val);
    setStakeAmount(Number(val) || 0);
  };

  const handleQuickAdjust = (type: 'half' | 'double' | 'max' | 'dec' | 'inc') => {
    soundEffects.click();
    const max = Math.floor(userBalance);
    let next = stakeAmount;
    if (type === 'half') next = Math.max(1, Math.floor(stakeAmount / 2));
    if (type === 'double') next = Math.min(max, stakeAmount * 2);
    if (type === 'max') next = max;
    if (type === 'dec') next = Math.max(1, stakeAmount - 10);
    if (type === 'inc') next = Math.min(max, stakeAmount + 10);
    setStake(next);
  };

  const selectChoice = (c: Choice) => {
    soundEffects.click();
    setSelectedChoice(c);
  };

  const insufficient = stakeAmount > userBalance;
  const canBet = !isLocked && stakeAmount > 0 && !insufficient;

  const handleConfirmBet = () => {
    if (!canBet) {
      soundEffects.lockWarning();
      return;
    }
    soundEffects.chip();
    onPlaceBet(selectedChoice, stakeAmount);
  };

  const currentMultiplier = selectedChoice === 'BIG' ? multBig : multSmall;
  const potentialPayout = stakeAmount * currentMultiplier;

  const ctaLabel = isLocked
    ? 'No more bets'
    : stakeAmount <= 0
    ? 'Choose a chip'
    : insufficient
    ? 'Not enough chips'
    : `Place bet · $${money(stakeAmount)} on ${selectedChoice === 'BIG' ? 'Big' : 'Small'}`;

  return (
    <section aria-label="Betting table" className="surface relative rounded-3xl p-4 sm:p-5">
      {/* Betting boxes + pool split, covered in the last 5s */}
      <div className="relative">
        <div className="grid grid-cols-2 gap-3">
          <ChoiceTile
            choice="SMALL"
            selected={selectedChoice === 'SMALL'}
            multiplier={multSmall}
            pool={totalSmall}
            myStake={userBetsThisRound.small}
            disabled={isLocked}
            onSelect={() => selectChoice('SMALL')}
          />
          <ChoiceTile
            choice="BIG"
            selected={selectedChoice === 'BIG'}
            multiplier={multBig}
            pool={totalBig}
            myStake={userBetsThisRound.big}
            disabled={isLocked}
            onSelect={() => selectChoice('BIG')}
          />
        </div>

        {/* Pool split: Small (black) left, Big (red) right, matching the boxes */}
        <div className="mt-4">
          <div className="mb-1.5 flex items-center justify-between text-xs font-bold tabular">
            <span className="text-fg">{smallPercent}%</span>
            <span className="font-medium text-fg-muted">
              Table pool <span className="font-bold text-gold-300">${money(totalPool)}</span>
            </span>
            <span className="text-big-300">{bigPercent}%</span>
          </div>
          <div className="flex h-2.5 overflow-hidden rounded-full bg-black/40 p-[2px] ring-1 ring-gold-500/35">
            <div
              className="h-full rounded-l-full bg-gradient-to-r from-onyx-900 to-onyx-500 transition-[width] duration-500"
              style={{ width: `${smallPercent}%` }}
            />
            <div className="h-full w-[2px] shrink-0 bg-gold-400" />
            <div className="h-full flex-1 rounded-r-full bg-gradient-to-r from-big-600 to-big-500" />
          </div>
          <p className="mt-2 text-balance text-center text-xs text-fg-dim">
            Live odds · {houseCutPercent}% house edge · No bets in the last 5s
          </p>
        </div>

        <AnimatePresence>
          {isLocked && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="absolute -inset-1 z-10 flex flex-col items-center justify-center rounded-2xl bg-black/75 backdrop-blur-[3px]"
              role="status"
            >
              <span className="font-display text-sm font-semibold uppercase tracking-[0.2em] text-loss-300">
                No more bets
              </span>
              <AnimatePresence mode="popLayout" initial={false}>
                <motion.span
                  key={remainingSeconds}
                  initial={{ scale: 1.4, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={{ scale: 0.7, opacity: 0 }}
                  transition={{ duration: 0.25 }}
                  className="gold-text my-1 font-display text-6xl font-normal tabular leading-none"
                >
                  {Math.max(0, remainingSeconds)}
                </motion.span>
              </AnimatePresence>
              <span className="text-sm text-fg-muted">The dealer is drawing…</span>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Chips */}
      <div className="mt-5 border-t border-gold-500/20 pt-4">
        <div className="mb-2 flex items-center justify-between">
          <span className="font-display text-sm font-semibold uppercase tracking-[0.14em] text-gold-300">Your chips</span>
          <span className="text-xs text-fg-muted">
            Balance <span className="font-bold tabular text-fg">${money(userBalance, 2)}</span>
          </span>
        </div>

        <div className="grid grid-cols-6 gap-2 pb-1 pt-2 sm:flex sm:gap-3">
          {CHIPS.map((v) => {
            const active = stakeAmount === v;
            return (
              <motion.button
                key={v}
                onClick={() => handleChipClick(v)}
                disabled={isLocked}
                aria-pressed={active}
                aria-label={`$${v} chip`}
                animate={{ y: active ? -6 : 0 }}
                transition={{ type: 'spring', stiffness: 500, damping: 26 }}
                style={chipStyleFor(v)}
                className={`casino-chip relative grid aspect-square min-h-11 place-items-center text-[13px] font-extrabold tabular disabled:opacity-40 sm:h-14 sm:w-14 sm:text-sm ${
                  active ? 'outline outline-2 outline-offset-2 outline-gold-300' : ''
                }`}
              >
                <span aria-hidden className="pointer-events-none absolute inset-[24%] rounded-full border border-dashed border-white/55" />
                <span className="relative">{chipLabel(v)}</span>
              </motion.button>
            );
          })}
        </div>

        <div className="mt-3 flex items-stretch gap-2">
          <div className="flex h-12 min-w-0 flex-1 items-center rounded-xl border border-gold-500/35 bg-black/30 focus-within:border-gold-400">
            <button
              onClick={() => handleQuickAdjust('dec')}
              disabled={isLocked}
              aria-label="Decrease by 10"
              className="grid h-full w-11 shrink-0 place-items-center text-fg-muted hover:text-gold-300 disabled:opacity-40"
            >
              <Minus className="h-4 w-4" />
            </button>
            <label className="flex min-w-0 flex-1 items-center justify-center">
              <span className="sr-only">Bet amount</span>
              <span className="font-display text-lg font-semibold text-gold-500">$</span>
              <input
                type="text"
                inputMode="numeric"
                value={customInput}
                onChange={handleInputChange}
                disabled={isLocked}
                placeholder="0"
                className="w-full min-w-0 bg-transparent text-center text-lg font-bold tabular text-fg placeholder:text-fg-dim focus:outline-none disabled:opacity-50"
                style={{ maxWidth: `${Math.max(2, customInput.length + 1)}ch` }}
              />
            </label>
            <button
              onClick={() => handleQuickAdjust('inc')}
              disabled={isLocked}
              aria-label="Increase by 10"
              className="grid h-full w-11 shrink-0 place-items-center text-fg-muted hover:text-gold-300 disabled:opacity-40"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>
          {(['half', 'double', 'max'] as const).map((t) => (
            <button
              key={t}
              onClick={() => handleQuickAdjust(t)}
              disabled={isLocked}
              className="h-12 w-12 shrink-0 rounded-xl border border-gold-500/35 bg-black/30 text-sm font-bold text-fg-muted transition-colors hover:border-gold-400 hover:text-gold-300 disabled:opacity-40"
            >
              {t === 'half' ? '½' : t === 'double' ? '2×' : 'Max'}
            </button>
          ))}
        </div>
      </div>

      {/* Bet rail: docked above the tab bar on mobile, inline on desktop */}
      <div className="rail fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-30 border-t border-gold-500/40 px-4 py-3 lg:static lg:z-auto lg:mt-5 lg:rounded-2xl lg:border lg:border-gold-500/30 lg:px-4">
        <div className="mx-auto flex max-w-6xl items-center gap-3">
          <div className="min-w-0 shrink-0 leading-tight">
            <span className="block text-[10px] font-semibold uppercase tracking-[0.16em] text-fg-dim">If you win</span>
            <span className="gold-text font-display text-xl font-bold tabular">${money(potentialPayout, 2)}</span>
            <span className="block text-[11px] text-fg-dim tabular">pays ×{currentMultiplier.toFixed(2)}</span>
          </div>
          <button
            onClick={handleConfirmBet}
            disabled={!canBet}
            className={`relative h-14 min-w-0 flex-1 overflow-hidden rounded-2xl px-4 font-display text-[15px] font-bold uppercase tracking-[0.08em] transition-[transform,opacity] duration-150 active:scale-[0.98] disabled:cursor-not-allowed ${
              canBet ? 'btn-gold' : 'border border-gold-500/30 bg-black/40 text-fg-dim'
            }`}
          >
            <span className="relative block truncate">{ctaLabel}</span>
          </button>
        </div>
      </div>
    </section>
  );
};
