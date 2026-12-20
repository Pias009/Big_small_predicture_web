/**
 * The offer the admin made on a player's withdrawal (api/deposit.ts, withdraw-task): a pop-up that
 * tells the player about it, a pill above the bottom bar that keeps it in view until it is done,
 * and a celebration once it is complete and the bonus is in the wallet.
 */
import React, { useEffect, useState } from 'react';
import confetti from 'canvas-confetti';
import { AnimatePresence, motion } from 'motion/react';
import { CheckCircle2, Gift, Target } from 'lucide-react';
import type { WithdrawTask } from '../deposit/client';
import { money } from './format';

/** Shown once per app session while the offer runs, so it greets the player each visit. */
const seenKey = (id: string) => `apex_wd_offer_seen:${id}`;
/** The completion pop-up is shown once, ever. */
const doneKey = (id: string) => `apex_wd_offer_done:${id}`;
const store = {
  get: (s: Storage, k: string) => {
    try {
      return s.getItem(k);
    } catch {
      return null;
    }
  },
  set: (s: Storage, k: string) => {
    try {
      s.setItem(k, '1');
    } catch {
      /* private mode: the pop-up may show again, which is harmless */
    }
  },
};

const pct = (a: number, b: number) => (b > 0 ? Math.min(100, Math.round((a / b) * 100)) : 100);

/** Overall progress: the slower of the two conditions. */
export const offerProgress = (t: WithdrawTask) =>
  Math.min(t.wager > 0 ? pct(t.progress.staked, t.wager) : 100, t.rounds > 0 ? pct(t.progress.bets, t.rounds) : 100);

const Bar: React.FC<{ label: string; value: string; percent: number }> = ({ label, value, percent }) => (
  <div>
    <div className="mb-1 flex justify-between text-xs">
      <span className="font-semibold text-ink-soft">{label}</span>
      <span className="tabular font-bold text-ink">{value}</span>
    </div>
    <div className="h-2.5 overflow-hidden rounded-full bg-white/10">
      <div
        className={`h-full rounded-full transition-[width] duration-500 ${percent >= 100 ? 'bg-emerald-400' : 'bg-gradient-to-r from-[#ff7a00] to-[#ffc21a]'}`}
        style={{ width: `${percent}%` }}
      />
    </div>
  </div>
);

export const WithdrawOfferPopup: React.FC<{
  task: WithdrawTask | null | undefined;
  /** Go and play, to work on the offer. */
  onPlay: () => void;
  /** Open the withdraw sheet, which shows the offer's progress. */
  onDetails: () => void;
  /** Whether the pill above the bottom bar has room (pages with the bottom bar). */
  showPill: boolean;
}> = ({ task, onPlay, onDetails, showPill }) => {
  const [open, setOpen] = useState<'offer' | 'done' | null>(null);

  useEffect(() => {
    if (!task) return setOpen(null);
    if (task.done) {
      // Celebrate completions from the last week, once
      const recent = !task.completedAt || Date.now() - new Date(task.completedAt).getTime() < 7 * 86_400_000;
      if (recent && !store.get(localStorage, doneKey(task.id))) {
        store.set(localStorage, doneKey(task.id));
        setOpen('done');
        if (task.bonus > 0) confetti({ particleCount: 120, spread: 75, origin: { y: 0.6 }, zIndex: 80 });
      }
      return;
    }
    if (!store.get(sessionStorage, seenKey(task.id))) {
      store.set(sessionStorage, seenKey(task.id));
      setOpen('offer');
    }
  }, [task?.id, task?.done]); // eslint-disable-line react-hooks/exhaustive-deps

  const active = !!task && !task.done;
  const progress = task ? offerProgress(task) : 0;
  const close = (then?: () => void) => {
    setOpen(null);
    then?.();
  };

  return (
    <>
      {active && showPill && !open && (
        <button
          onClick={() => setOpen('offer')}
          className="fixed bottom-[calc(5.5rem+env(safe-area-inset-bottom))] left-1/2 z-30 flex w-[calc(100%-2rem)] max-w-[448px] -translate-x-1/2 items-center gap-3 rounded-2xl bg-gradient-to-r from-[#ff7a00] to-[#ffc21a] px-3.5 py-2.5 text-left text-[#2a1300] shadow-lg"
        >
          <Target className="h-5 w-5 shrink-0" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-extrabold">{task!.title}</span>
            <span className="block h-1.5 overflow-hidden rounded-full bg-black/15">
              <span className="block h-full rounded-full bg-[#2a1300]" style={{ width: `${progress}%` }} />
            </span>
          </span>
          <span className="tabular shrink-0 text-sm font-black">{progress}%</span>
        </button>
      )}

      <AnimatePresence>
        {open && task && (
          <motion.div
            key="wd-offer"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[70] flex items-center justify-center bg-black/70 px-6"
            role="dialog"
            aria-modal="true"
            aria-labelledby="wd-offer-title"
          >
            <motion.div
              initial={{ scale: 0.9, y: 20 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.95, opacity: 0 }}
              transition={{ type: 'spring', stiffness: 320, damping: 26 }}
              className="w-full max-w-[340px] overflow-hidden rounded-3xl bg-card shadow-2xl ring-1 ring-white/10"
            >
              {open === 'offer' ? (
                <>
                  <div className="bg-gradient-to-br from-[#ff7a00] to-[#ffc21a] px-5 pb-5 pt-6 text-center text-[#2a1300]">
                    <div className="mx-auto mb-2 grid h-14 w-14 place-items-center rounded-full bg-white/30">
                      <Gift className="h-7 w-7" />
                    </div>
                    <h2 id="wd-offer-title" className="font-display text-xl font-black">
                      {task.title}
                    </h2>
                    {task.bonus > 0 && <p className="mt-1 text-sm font-bold">Complete it and get +{money(task.bonus, 0)} bonus</p>}
                  </div>
                  <div className="space-y-4 p-5">
                    {task.note && <p className="text-sm leading-relaxed text-ink-soft">{task.note}</p>}
                    <div className="space-y-3 rounded-2xl bg-white/5 p-3.5">
                      {task.wager > 0 && (
                        <Bar
                          label="Turnover"
                          value={`${money(task.progress.staked, 0)} / ${money(task.wager, 0)}`}
                          percent={pct(task.progress.staked, task.wager)}
                        />
                      )}
                      {task.rounds > 0 && (
                        <Bar
                          label="Bets"
                          value={`${task.progress.bets.toLocaleString()} / ${task.rounds.toLocaleString()}`}
                          percent={pct(task.progress.bets, task.rounds)}
                        />
                      )}
                    </div>
                    <p className="text-[11px] leading-snug text-ink-mute">
                      {task.withdrawAmount > 0 ? `Your ${money(task.withdrawAmount, 0)} withdrawal is back in your wallet. ` : ''}
                      Withdrawals unlock once this offer is complete{task.bonus > 0 ? ', and the bonus is added automatically' : ''}.
                    </p>
                    <button onClick={() => close(onPlay)} className="btn-brand h-12 w-full rounded-full text-base font-extrabold">
                      Play now
                    </button>
                    <button onClick={() => close(onDetails)} className="h-10 w-full rounded-full text-sm font-bold text-ink-soft ring-1 ring-white/15">
                      See progress
                    </button>
                  </div>
                </>
              ) : (
                <div className="space-y-4 p-6 text-center">
                  <div className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-emerald-500/15 text-emerald-400">
                    <CheckCircle2 className="h-9 w-9" />
                  </div>
                  <h2 id="wd-offer-title" className="font-display text-xl font-black text-ink">
                    Offer complete!
                  </h2>
                  <p className="text-sm leading-relaxed text-ink-soft">
                    {task.bonus > 0 ? (
                      <>
                        <b className="text-emerald-300">+{money(task.bonus, 0)}</b> bonus has been added to your wallet.{' '}
                      </>
                    ) : null}
                    You can request your withdrawal again now.
                  </p>
                  <button onClick={() => close(onDetails)} className="btn-brand h-12 w-full rounded-full text-base font-extrabold">
                    Withdraw now
                  </button>
                  <button onClick={() => close()} className="h-10 w-full rounded-full text-sm font-bold text-ink-soft ring-1 ring-white/15">
                    Later
                  </button>
                </div>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
};
