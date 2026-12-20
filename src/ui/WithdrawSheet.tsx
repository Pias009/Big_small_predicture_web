import React, { useState } from 'react';
import { AlertCircle, CheckCircle2, Clock3, Loader2, Target, XCircle } from 'lucide-react';
import { Sheet } from './Sheet';
import { money, CURRENCY } from './format';
import { depositApi, type DepositCredentials, type DepositMethod, type MyDeposits, type WithdrawRequest } from '../deposit/client';

const METHODS: DepositMethod[] = ['bKash', 'Nagad', 'USDT'];

const STATUS: Record<WithdrawRequest['status'], { label: (w: WithdrawRequest) => string; cls: string; icon: React.ReactNode }> = {
  pending: { label: () => 'Being processed', cls: 'text-gold-300', icon: <Clock3 className="h-4 w-4" /> },
  paid: { label: (w) => (w.payoutTrx ? `Paid · ${w.payoutTrx}` : 'Paid'), cls: 'text-green-400', icon: <CheckCircle2 className="h-4 w-4" /> },
  rejected: { label: (w) => (w.note ? `Returned: ${w.note}` : 'Returned to wallet'), cls: 'text-red-400', icon: <XCircle className="h-4 w-4" /> },
  task: { label: () => 'Returned · complete the offer first', cls: 'text-sky-400', icon: <Target className="h-4 w-4" /> },
};

const pct = (n: number, of: number) => (of > 0 ? Math.min(100, Math.round((n / of) * 100)) : 100);

const Bar: React.FC<{ label: string; value: string; percent: number; done: boolean }> = ({ label, value, percent, done }) => (
  <div>
    <div className="mb-1 flex justify-between text-xs">
      <span className="text-white/70">{label}</span>
      <span className="font-bold tabular text-white">{value}</span>
    </div>
    <div className="h-2 w-full overflow-hidden rounded-full bg-black/40">
      <div
        className={`h-full rounded-full transition-all duration-500 ${done ? 'bg-gradient-to-r from-emerald-500 to-green-400' : 'bg-gradient-to-r from-sky-500 to-cyan-400'}`}
        style={{ width: `${Math.max(3, percent)}%` }}
      />
    </div>
  </div>
);

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** Ask for a payout to bKash, Nagad or USDT; the amount leaves the wallet now and comes back if rejected. */
export const WithdrawSheet: React.FC<{
  open: boolean;
  onClose: () => void;
  balance: number;
  player: (DepositCredentials & { username: string }) | null;
  mine: MyDeposits | null;
  onMine: (m: MyDeposits) => void;
  /** Called with the wallet balance the server reports after the request. */
  onRequested: (balance: number) => void;
  onNotify: (type: 'success' | 'error', message: string) => void;
}> = ({ open, onClose, balance, player, mine, onMine, onRequested, onNotify }) => {
  const [method, setMethod] = useState<DepositMethod>('bKash');
  const [account, setAccount] = useState('');
  const [amount, setAmount] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const min = mine?.limits.withdrawMin ?? 200;
  const max = mine?.limits.withdrawMax ?? 25_000;
  const mobile = method !== 'USDT';
  const amountOk = Number.isInteger(amount) && amount >= min && amount <= max && amount <= balance;
  const waiting = mine?.withdrawals.filter((w) => w.status === 'pending').length ?? 0;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!player || !amountOk) return;
    setBusy(true);
    setError(null);
    try {
      const { balance: after, withdrawal, ...next } = await depositApi.withdraw({ ...player, method, account, amount });
      onMine(next);
      onRequested(after);
      setAmount(0);
      if (withdrawal.status === 'task') {
        // Held behind an automatic offer: the money stays in the wallet and the offer pop-up takes over
        onNotify('success', `${withdrawal.task?.title || 'Special offer'} unlocked: complete it to withdraw ${money(withdrawal.amount, 0)}`);
        onClose();
      } else {
        onNotify('success', `Withdrawal of ${money(withdrawal.amount, 0)} requested`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not request the withdrawal');
    } finally {
      setBusy(false);
    }
  };

  const turnover = mine?.turnover;
  const turnoverUnlocked = turnover ? turnover.unlocked : true;
  const task = mine?.task ?? null;
  const taskOpen = !!task && !task.done;

  return (
    <Sheet open={open} onClose={onClose} title="Withdraw">
      <div className="max-h-[78vh] space-y-4 overflow-y-auto p-4">
        <div className="rounded-2xl bg-gradient-to-r from-red-500 to-red-600 p-4 text-white">
          <p className="text-sm font-medium text-white/85">Available to withdraw</p>
          <p className="font-display text-2xl font-black tabular">{money(balance)}</p>
        </div>

        {task && (
          <div
            className={`rounded-2xl border p-3.5 ${
              task.done ? 'border-emerald-500/30 bg-emerald-950/20 text-emerald-200' : 'border-sky-500/40 bg-sky-950/30 text-sky-100 shadow-md'
            }`}
          >
            <div className="mb-2 flex items-center gap-2">
              {task.done ? <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" /> : <Target className="h-4 w-4 shrink-0 text-sky-300" />}
              <span className="text-xs font-bold uppercase tracking-wider">{task.done ? 'Offer complete' : task.title || 'Complete this offer to withdraw'}</span>
              {task.bonus > 0 && (
                <span className="ml-auto rounded-full bg-amber-500/20 px-2 py-0.5 text-xs font-bold text-amber-300">
                  {task.done ? `+${money(task.bonus, 0)} paid` : `+${money(task.bonus, 0)} bonus`}
                </span>
              )}
            </div>
            {task.note && <p className="mb-2.5 text-xs text-white/80">{task.note}</p>}
            <div className="space-y-2">
              {task.wager > 0 && (
                <Bar
                  label="Wager"
                  value={`${money(task.progress.staked, 0)} / ${money(task.wager, 0)}`}
                  percent={pct(task.progress.staked, task.wager)}
                  done={task.progress.staked >= task.wager}
                />
              )}
              {task.rounds > 0 && (
                <Bar
                  label="Bets"
                  value={`${task.progress.bets.toLocaleString()} / ${task.rounds.toLocaleString()}`}
                  percent={pct(task.progress.bets, task.rounds)}
                  done={task.progress.bets >= task.rounds}
                />
              )}
            </div>
            <p className="mt-2 text-[11px] font-medium leading-tight text-white/70">
              {task.done
                ? 'Well done! You can request your withdrawal again now.'
                : 'Your withdrawal amount is back in your wallet. Play to complete the offer, then request your withdrawal again.'}
            </p>
          </div>
        )}

        {turnover && turnover.required > 0 && (
          <div
            className={`rounded-2xl border p-3.5 transition-all ${
              turnover.unlocked
                ? 'border-emerald-500/30 bg-emerald-950/20 text-emerald-200'
                : 'border-amber-500/40 bg-amber-950/30 text-amber-200 shadow-md'
            }`}
          >
            <div className="mb-2 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {turnover.unlocked ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                ) : (
                  <AlertCircle className="h-4 w-4 shrink-0 text-amber-400" />
                )}
                <span className="text-xs font-bold uppercase tracking-wider">
                  {turnover.unlocked ? 'Turnover Completed' : 'Deposit Turnover Required'}
                </span>
              </div>
              <span
                className={`rounded-full px-2 py-0.5 font-mono text-xs font-bold ${
                  turnover.unlocked ? 'bg-emerald-500/20 text-emerald-300' : 'bg-amber-500/20 text-amber-300'
                }`}
              >
                {turnover.progress}%
              </span>
            </div>

            <div className="mb-2.5 h-2 w-full overflow-hidden rounded-full bg-black/40">
              <div
                className={`h-full rounded-full transition-all duration-500 ${
                  turnover.unlocked
                    ? 'bg-gradient-to-r from-emerald-500 to-green-400'
                    : 'bg-gradient-to-r from-amber-500 to-orange-400'
                }`}
                style={{ width: `${Math.min(100, Math.max(3, turnover.progress))}%` }}
              />
            </div>

            <div className="grid grid-cols-3 gap-2 text-center text-xs">
              <div className="rounded-xl border border-white/5 bg-black/30 p-1.5">
                <p className="text-[10px] text-white/60">Deposited</p>
                <p className="font-bold tabular text-white">{money(turnover.deposited, 0)}</p>
              </div>
              <div className="rounded-xl border border-white/5 bg-black/30 p-1.5">
                <p className="text-[10px] text-white/60">Wagered</p>
                <p className="font-bold tabular text-white">{money(turnover.staked, 0)}</p>
              </div>
              <div className="rounded-xl border border-white/5 bg-black/30 p-1.5">
                <p className="text-[10px] text-white/60">{turnover.unlocked ? 'Required' : 'Remaining'}</p>
                <p className={`font-bold tabular ${turnover.unlocked ? 'text-emerald-300' : 'text-amber-300'}`}>
                  {turnover.unlocked ? money(turnover.required, 0) : money(turnover.remaining, 0)}
                </p>
              </div>
            </div>

            {!turnover.unlocked && (
              <p className="mt-2 text-[11px] font-medium leading-tight text-amber-300/90">
                Turnover multiplier: {turnover.multiplier}x
                {turnover.bonusWager ? ` · includes ${money(turnover.bonusWager, 0)} bonus wagering` : ''} · Wager {money(turnover.remaining, 0)} more in games to
                unlock withdrawals.
              </p>
            )}
          </div>
        )}

        <form onSubmit={submit} className="space-y-4">
          <div className="grid grid-cols-3 gap-2">
            {METHODS.map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={m === method}
                onClick={() => setMethod(m)}
                className={`h-11 rounded-xl border-2 text-sm font-bold transition-colors ${
                  m === method ? 'border-red-400 bg-red-500/15 text-red-300' : 'border-line text-ink hover:border-red-400'
                }`}
              >
                {m}
              </button>
            ))}
          </div>

          <label className="block space-y-1.5">
            <span className="text-sm font-semibold text-ink-soft">{mobile ? `Your ${method} number` : 'Your USDT wallet address'}</span>
            <input
              inputMode={mobile ? 'tel' : 'text'}
              value={account}
              onChange={(e) => setAccount(e.target.value.slice(0, 100))}
              placeholder={mobile ? '01XXXXXXXXX' : 'Wallet address'}
              className="h-12 w-full rounded-xl border-2 border-line bg-transparent px-4 font-mono text-base text-ink outline-none focus:border-red-400"
            />
          </label>

          <div className="space-y-1.5">
            <span className="text-sm font-semibold text-ink-soft">Amount</span>
            <label className="flex h-12 items-center gap-1 rounded-xl border-2 border-line px-4 focus-within:border-red-400">
              <span className="text-lg font-bold text-ink-mute">{CURRENCY}</span>
              <span className="sr-only">Amount</span>
              <input
                inputMode="numeric"
                value={amount || ''}
                onChange={(e) => setAmount(Number(e.target.value.replace(/\D/g, '').slice(0, 7)) || 0)}
                placeholder={`${min} – ${max}`}
                className="w-full bg-transparent text-lg font-bold tabular text-ink outline-none"
              />
              <button type="button" onClick={() => setAmount(Math.min(max, Math.floor(balance)))} className="shrink-0 text-xs font-bold text-red-300">
                MAX
              </button>
            </label>
            {amount > 0 && !amountOk && (
              <p className="text-xs text-red-400">
                {amount > balance ? 'More than your balance.' : `Withdrawals are ${money(min, 0)} to ${money(max, 0)}, in whole taka.`}
              </p>
            )}
          </div>

          {error && (
            <p className="flex items-start gap-2 text-sm text-red-400">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> {error}
            </p>
          )}
          {!player && (
            <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-2.5 text-center text-xs font-semibold text-amber-300">
              Please sign in to request a withdrawal.
            </p>
          )}
          <p className="text-xs text-ink-mute">
            The amount leaves your wallet now and is sent to you after a check, usually within a few hours. If we can't pay it, it comes back to your wallet.
          </p>
          <button
            disabled={!player || !amountOk || !account.trim() || busy || waiting >= 2 || !turnoverUnlocked || taskOpen}
            className="flex h-12 w-full items-center justify-center gap-2 rounded-full bg-gradient-to-b from-red-500 to-red-600 text-lg font-extrabold text-white disabled:opacity-50"
          >
            {busy && <Loader2 className="h-5 w-5 animate-spin" />}
            {taskOpen
              ? 'Finish the task to withdraw'
              : !turnoverUnlocked
              ? `Turnover Incomplete (${money(turnover?.remaining ?? 0, 0)} left)`
              : waiting >= 2
                ? 'Wait for your pending withdrawals'
                : `Withdraw ${money(amount, 0)}`}
          </button>
        </form>

        {mine && mine.withdrawals.length > 0 && (
          <div>
            <h4 className="mb-2 text-sm font-bold text-ink">Recent withdrawals</h4>
            <ul className="divide-y divide-line rounded-2xl border border-line">
              {mine.withdrawals.slice(0, 6).map((w) => {
                const s = STATUS[w.status];
                return (
                  <li key={w.id} className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm">
                    <div className="min-w-0">
                      <p className="font-bold tabular text-ink">
                        {money(w.amount, 0)} <span className="font-medium text-ink-mute">· {w.method}</span>
                      </p>
                      <p className="truncate font-mono text-xs text-ink-mute">
                        {w.account} · {when(w.createdAt)}
                      </p>
                    </div>
                    <span className={`flex min-w-0 shrink items-center gap-1 text-right text-xs font-semibold ${s.cls}`}>
                      {s.icon} <span className="truncate">{s.label(w)}</span>
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>
    </Sheet>
  );
};
