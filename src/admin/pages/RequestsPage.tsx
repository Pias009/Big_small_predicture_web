import React, { useEffect, useState } from 'react';
import { AlertTriangle, BellRing, Check, Copy, Gift, Pencil, Sparkles, Target, X } from 'lucide-react';
import { depositApi, TX_LABEL, type AutoOfferRule, type DepositRequest, type PlayerSnapshot, type WithdrawRequest, type WithdrawTask } from '../../deposit/client';
import { onRequestChange, type RequestEvent } from '../../deposit/bus';
import { soundEffects } from '../../utils/audio';
import { Badge, Button, Card, Dialog, Empty, ErrorNote, Field, inputCls, Loading, PageHeader, RefreshButton, Tabs, tk, useAction, useAdmin, WarnNote, when } from '../ui';

const copy = (v: string) => navigator.clipboard?.writeText(v).catch(() => {});

/** The player's money history, so a request can be judged at a glance. */
const Snapshot: React.FC<{ p?: PlayerSnapshot; onUser: () => void; withdrawAmount?: number }> = ({ p, onUser, withdrawAmount }) => {
  if (!p) return null;
  // Taking out more than they put in, with little play behind it
  const suspicious = withdrawAmount !== undefined && p.withdrawn + withdrawAmount > p.deposited && p.staked < p.deposited;
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
      <div className="grid grid-cols-3 gap-2 text-center text-xs sm:grid-cols-5">
        {[
          ['Balance', tk(p.balance, 2), 'text-amber-300'],
          ['Deposited', tk(p.deposited), 'text-emerald-300'],
          ['Withdrawn', tk(p.withdrawn), 'text-rose-300'],
          ['Bet', tk(p.staked), 'text-slate-200'],
          ['Won', tk(p.won), 'text-slate-200'],
        ].map(([l, v, c]) => (
          <div key={l} className="min-w-0">
            <p className="text-[10px] text-slate-500">{l}</p>
            <p className={`truncate font-semibold tabular-nums ${c}`}>{v}</p>
          </div>
        ))}
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <span className="flex flex-wrap gap-1">
          {p.status === 'blocked' && <Badge tone="red">Blocked</Badge>}
          {suspicious && (
            <Badge tone="amber">
              <AlertTriangle className="h-3 w-3" /> More out than in, little play
            </Badge>
          )}
        </span>
        <button onClick={onUser} className="text-xs font-semibold text-amber-300">
          Open profile
        </button>
      </div>
    </div>
  );
};

/** What a task asks for, e.g. "Wager ৳5,000 + 50 bets · ৳200 bonus". */
const taskGoal = (t: { wager: number; rounds: number; bonus: number }) =>
  [t.wager ? `Wager ${tk(t.wager)}` : '', t.rounds ? `${t.rounds.toLocaleString()} bets` : ''].filter(Boolean).join(' + ') +
  (t.bonus ? ` · ${tk(t.bonus)} bonus` : '');

/** The player's withdrawal task and how far they are, so the admin knows whether they did it. */
const TaskStatus: React.FC<{ t: WithdrawTask }> = ({ t }) => (
  <div className={`rounded-xl border px-3 py-2 text-xs ${t.done ? 'border-emerald-500/30 bg-emerald-950/20' : 'border-sky-500/30 bg-sky-950/20'}`}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className="flex items-center gap-1.5 font-semibold text-slate-200">
        <Target className="h-3.5 w-3.5 text-sky-300" /> Offer: {taskGoal(t)}
      </span>
      <span className={`font-semibold ${t.done ? 'text-emerald-400' : 'text-amber-400'}`}>{t.done ? '✓ Done' : 'In progress'}</span>
    </div>
    <p className="mt-1 tabular-nums text-slate-400">
      {t.wager > 0 && `Wagered ${tk(t.progress.staked)} / ${tk(t.wager)}`}
      {t.wager > 0 && t.rounds > 0 && ' · '}
      {t.rounds > 0 && `Bets ${t.progress.bets.toLocaleString()} / ${t.rounds.toLocaleString()}`}
      {t.note && ` · ${t.note}`}
    </p>
  </div>
);

const DepositCard: React.FC<{ r: DepositRequest; p?: PlayerSnapshot; onUser: (id: string) => void }> = ({ r, p, onUser }) => {
  const act = useAction();
  const [credit, setCredit] = useState(String(r.amount));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('Transaction not found');

  const decide = async (approve: boolean) => {
    setBusy(true);
    const err = await act((k) => depositApi.review({ id: r.id, approve, credit: approve ? Number(credit) : undefined, note: approve ? undefined : reason }, k));
    setBusy(false);
    if (err) setError(err);
    else setRejecting(false);
  };

  return (
    <li className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <button onClick={() => onUser(r.userId)} className="font-semibold text-white hover:text-amber-300">
            {r.username}
          </button>
          <p className="text-xs text-slate-500">{when(r.createdAt)}</p>
        </div>
        <p className="text-xl font-bold tabular-nums text-emerald-300">{tk(r.amount)}</p>
      </div>
      <dl className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-3">
        <div className="min-w-0">
          <dt className="text-[11px] text-slate-500">Paid to</dt>
          <dd className="truncate text-slate-200">
            {r.method} · {r.method === 'USDT' ? 'wallet' : TX_LABEL[r.transactionType]}
            <span className="block truncate font-mono text-xs text-slate-400">{r.accountNumber}</span>
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-[11px] text-slate-500">From</dt>
          <dd className="truncate font-mono text-slate-200">{r.sender || '—'}</dd>
        </div>
        <div className="min-w-0">
          <dt className="text-[11px] text-slate-500">TrxID</dt>
          <dd className="flex items-center gap-1.5">
            <span className="truncate font-mono font-bold text-amber-300">{r.trxId}</span>
            <button onClick={() => copy(r.trxId)} aria-label="Copy TrxID" className="shrink-0 text-slate-400 hover:text-white">
              <Copy className="h-3.5 w-3.5" />
            </button>
          </dd>
        </div>
      </dl>
      <Snapshot p={p} onUser={() => onUser(r.userId)} />

      {r.status === 'pending' ? (
        <>
          <p className="text-xs text-slate-500">Approve only after you've found this TrxID in your {r.method} account. Lower the credit if they sent less.</p>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex h-10 w-32 items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 px-3">
              <span className="text-slate-500">৳</span>
              <span className="sr-only">Credit amount</span>
              <input inputMode="numeric" value={credit} onChange={(e) => setCredit(e.target.value.replace(/\D/g, '').slice(0, 7))} className="w-full bg-transparent text-sm text-white outline-none" />
            </label>
            <Button variant="green" busy={busy} disabled={!(Number(credit) > 0)} onClick={() => decide(true)} className="flex-1 sm:flex-none">
              <Check className="h-4 w-4" /> Approve {tk(Number(credit) || 0)}
            </Button>
            <Button variant="dangerGhost" disabled={busy} onClick={() => setRejecting(true)} className="flex-1 sm:flex-none">
              <X className="h-4 w-4" /> Reject
            </Button>
          </div>
        </>
      ) : (
        <Badge tone={r.status === 'approved' ? 'green' : 'red'}>
          {r.status === 'approved' ? `Credited ${tk(r.credited)}` : `Rejected${r.note ? ` · ${r.note}` : ''}`} · {r.reviewedAt && when(r.reviewedAt)}
        </Badge>
      )}
      {error && <p className="text-sm text-rose-300">{error}</p>}

      <Dialog open={rejecting} onClose={() => setRejecting(false)} title="Reject deposit">
        <div className="space-y-3">
          <Field label="Reason shown to the player">
            <input value={reason} onChange={(e) => setReason(e.target.value.slice(0, 140))} className={inputCls} />
          </Field>
          <div className="flex justify-end gap-2">
            <Button onClick={() => setRejecting(false)}>Cancel</Button>
            <Button variant="red" busy={busy} onClick={() => decide(false)}>
              Reject
            </Button>
          </div>
        </div>
      </Dialog>
    </li>
  );
};

/** A "% of the withdrawal" / "fixed ৳" switch for one number in the offer builder. */
const ModeSwitch: React.FC<{ value: 'percent' | 'fixed'; onChange: (v: 'percent' | 'fixed') => void; label: string }> = ({ value, onChange, label }) => (
  <div role="radiogroup" aria-label={label} className="inline-flex rounded-lg border border-slate-700 p-0.5 text-xs">
    {(
      [
        ['percent', '% of withdrawal'],
        ['fixed', 'Fixed ৳'],
      ] as const
    ).map(([v, l]) => (
      <button
        key={v}
        type="button"
        role="radio"
        aria-checked={value === v}
        onClick={() => onChange(v)}
        className={`rounded-md px-2.5 py-1 font-semibold transition-colors ${value === v ? 'bg-amber-500 text-slate-950' : 'text-slate-400 hover:text-white'}`}
      >
        {l}
      </button>
    ))}
  </div>
);

/** Quick starting points for the offer builder. */
const OFFER_PRESETS = [
  { label: 'Turnover 100% → 5% bonus', wagerMode: 'percent', wager: '100', bonusMode: 'percent', bonus: '5' },
  { label: 'Turnover 200% → 10% bonus', wagerMode: 'percent', wager: '200', bonusMode: 'percent', bonus: '10' },
  { label: 'Turnover 300% → 20% bonus', wagerMode: 'percent', wager: '300', bonusMode: 'percent', bonus: '20' },
] as const;

/**
 * Instead of paying, make the player an offer: wager more (a % of the withdrawal or a fixed amount)
 * and/or place more bets, and get a bonus (a % of the withdrawal or a fixed amount). The withdrawal
 * goes back to their wallet and the app shows them the offer in a pop-up until they finish it.
 */
const OfferDialog: React.FC<{ w: WithdrawRequest; open: boolean; onClose: () => void }> = ({ w, open, onClose }) => {
  const act = useAction();
  const [title, setTitle] = useState('Special offer for you');
  const [wagerMode, setWagerMode] = useState<'percent' | 'fixed'>('percent');
  const [wager, setWager] = useState('100');
  const [rounds, setRounds] = useState('');
  const [bonusMode, setBonusMode] = useState<'percent' | 'fixed'>('percent');
  const [bonus, setBonus] = useState('5');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const decimal = (v: string) => v.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1').slice(0, 8);
  const digits = (v: string) => v.replace(/\D/g, '').slice(0, 8);

  // The same sums the server does, so the admin sees exactly what the player will get
  const wagerTk = wagerMode === 'percent' ? Math.round((w.amount * (Number(wager) || 0)) / 100) : Number(wager) || 0;
  const bonusTk = bonusMode === 'percent' ? Math.floor((w.amount * (Number(bonus) || 0)) / 100) : Number(bonus) || 0;
  const bets = Number(rounds) || 0;
  const valid = wagerTk > 0 || bets > 0;
  const goal = [wagerTk ? `wager ${tk(wagerTk)} more` : '', bets ? `place ${bets.toLocaleString()} more bets` : ''].filter(Boolean).join(' and ');
  const autoMessage = `Your ${tk(w.amount)} withdrawal is back in your wallet. ${goal ? `${goal[0].toUpperCase()}${goal.slice(1)}` : 'Complete the challenge'}${
    bonusTk ? ` and get an extra ${tk(bonusTk)} bonus` : ''
  }, then withdraw again.`;

  const send = async () => {
    setBusy(true);
    setError(null);
    const err = await act((k) =>
      depositApi.taskWithdraw(
        {
          id: w.id,
          ...(wagerMode === 'percent' ? { wagerPercent: Number(wager) || 0 } : { wager: Number(wager) || 0 }),
          rounds: bets,
          ...(bonusMode === 'percent' ? { bonusPercent: Number(bonus) || 0 } : { bonus: Number(bonus) || 0 }),
          title: title.trim(),
          note: (message.trim() || autoMessage).slice(0, 300),
        },
        k
      )
    );
    setBusy(false);
    if (err) setError(err);
    else onClose();
  };

  return (
    <Dialog open={open} onClose={onClose} title={`Make an offer on ${tk(w.amount)}`}>
      <div className="space-y-4">
        <p className="text-sm text-slate-400">
          {tk(w.amount)} goes back to {w.username}'s wallet. They see this offer in a pop-up and can't withdraw again until they complete it. The bonus is paid automatically when they do.
        </p>

        <div className="flex flex-wrap gap-1.5">
          {OFFER_PRESETS.map((pr) => (
            <button
              key={pr.label}
              type="button"
              onClick={() => {
                setWagerMode(pr.wagerMode);
                setWager(pr.wager);
                setBonusMode(pr.bonusMode);
                setBonus(pr.bonus);
              }}
              className="rounded-full border border-slate-700 px-2.5 py-1 text-xs text-slate-300 hover:border-amber-500 hover:text-amber-200"
            >
              {pr.label}
            </button>
          ))}
        </div>

        <Field label="Offer title (pop-up headline)">
          <input value={title} onChange={(e) => setTitle(e.target.value.slice(0, 60))} className={inputCls} />
        </Field>

        <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/50 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-semibold text-slate-200">Condition: turnover</p>
            <ModeSwitch label="Turnover in" value={wagerMode} onChange={setWagerMode} />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label={wagerMode === 'percent' ? 'Wager more (% of withdrawal)' : 'Wager more (৳)'} hint={wagerTk ? `= ${tk(wagerTk)} to wager` : '0 = no turnover condition'}>
              <input inputMode="decimal" value={wager} onChange={(e) => setWager(wagerMode === 'percent' ? decimal(e.target.value) : digits(e.target.value))} className={inputCls} />
            </Field>
            <Field label="And place more bets" hint="Optional. 0 = no bet count">
              <input inputMode="numeric" value={rounds} onChange={(e) => setRounds(digits(e.target.value))} placeholder="e.g. 50" className={inputCls} />
            </Field>
          </div>
        </div>

        <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/50 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-semibold text-slate-200">Reward: bonus</p>
            <ModeSwitch label="Bonus in" value={bonusMode} onChange={setBonusMode} />
          </div>
          <Field label={bonusMode === 'percent' ? 'Bonus (% of withdrawal)' : 'Bonus (৳)'} hint={bonusTk ? `= ${tk(bonusTk)} paid when done` : '0 = no bonus'}>
            <input inputMode="decimal" value={bonus} onChange={(e) => setBonus(bonusMode === 'percent' ? decimal(e.target.value) : digits(e.target.value))} className={inputCls} />
          </Field>
        </div>

        <Field label="Message to the player" hint="Leave empty to use the text below">
          <textarea value={message} onChange={(e) => setMessage(e.target.value.slice(0, 300))} placeholder={autoMessage} className={`${inputCls} h-20 py-2`} />
        </Field>

        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-100">
          <p className="flex items-center gap-1.5 font-semibold">
            <Sparkles className="h-4 w-4" /> Player sees: {title.trim() || 'Special offer for you'}
          </p>
          <p className="mt-1 text-amber-100/80">{message.trim() || autoMessage}</p>
        </div>

        {error && <p className="text-sm text-rose-300">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" busy={busy} disabled={!valid} onClick={send}>
            <Gift className="h-4 w-4" /> Send offer
          </Button>
        </div>
      </div>
    </Dialog>
  );
};

const WithdrawCard: React.FC<{ w: WithdrawRequest; p?: PlayerSnapshot; onUser: (id: string) => void }> = ({ w, p, onUser }) => {
  const act = useAction();
  const [dialog, setDialog] = useState<'pay' | 'reject' | 'offer' | null>(null);
  const [trx, setTrx] = useState('');
  const [note, setNote] = useState('');
  const isAgent = w.userRole === 'agent' || p?.role === 'agent';
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The offer made on this withdrawal, while the player still has it
  const myOffer = p?.task && p.task.withdrawalId === w.id ? p.task : null;

  const decide = async (approve: boolean) => {
    setBusy(true);
    const err = await act((k) => depositApi.reviewWithdraw({ id: w.id, approve, payoutTrx: approve ? trx : undefined, note }, k));
    setBusy(false);
    if (err) setError(err);
    else setDialog(null);
  };

  const cancelOffer = async () => {
    if (!window.confirm(`Cancel this offer? ${w.username} can withdraw again right away and gets no bonus.`)) return;
    setBusy(true);
    const err = await act((k) => depositApi.cancelTask(w.userId, k));
    setBusy(false);
    if (err) setError(err);
  };

  return (
    <li className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <button onClick={() => onUser(w.userId)} className="font-semibold text-white hover:text-amber-300">
              {w.username}
            </button>
            {isAgent && <Badge tone="blue">Agent Payout</Badge>}
            {w.auto && (
              <Badge tone="amber">
                <Sparkles className="h-3 w-3" /> Auto offer
              </Badge>
            )}
          </div>
          <p className="text-xs text-slate-500">{when(w.createdAt)}</p>
        </div>
        <p className="text-xl font-bold tabular-nums text-rose-300">{tk(w.amount)}</p>
      </div>
      <div className="flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-950/60 px-3 py-2">
        <span className="text-xs text-slate-500">Pay to {w.method}</span>
        <span className="min-w-0 flex-1 truncate font-mono text-sm font-bold text-white">{w.account}</span>
        <button onClick={() => copy(w.account)} aria-label="Copy number" className="shrink-0 text-slate-400 hover:text-white">
          <Copy className="h-4 w-4" />
        </button>
      </div>
      <Snapshot p={p} onUser={() => onUser(w.userId)} withdrawAmount={w.amount} />
      {p && p.turnoverRequired !== undefined && p.turnoverRequired > 0 && (
        <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/70 px-3 py-2 text-xs">
          <span className="text-slate-400">Deposit Turnover:</span>
          <span className={`font-semibold flex items-center gap-1 ${p.turnoverMet ? 'text-emerald-400' : 'text-amber-400'}`}>
            {p.turnoverMet ? '✓ Met' : '⚠️ Incomplete'}: {tk(p.turnoverAchieved ?? 0)} / {tk(p.turnoverRequired)} ({p.turnoverMultiplier ?? 1}x)
          </span>
        </div>
      )}
      {w.status === 'pending' && p?.task && <TaskStatus t={p.task} />}
      {w.status === 'pending' ? (
        <div className="flex flex-wrap gap-2">
          <Button variant="green" onClick={() => setDialog('pay')} className="flex-1 sm:flex-none">
            <Check className="h-4 w-4" /> Approve
          </Button>
          <Button variant="dangerGhost" onClick={() => setDialog('reject')} className="flex-1 sm:flex-none">
            <X className="h-4 w-4" /> Reject
          </Button>
          {!isAgent && (
            <Button variant="primary" onClick={() => setDialog('offer')} className="flex-1 sm:flex-none">
              <Gift className="h-4 w-4" /> Offer
            </Button>
          )}
        </div>
      ) : w.status === 'task' ? (
        myOffer ? (
          <div className="space-y-2">
            <TaskStatus t={myOffer} />
            {!myOffer.done && (
              <Button variant="dangerGhost" size="sm" busy={busy} onClick={cancelOffer}>
                <X className="h-4 w-4" /> Cancel offer
              </Button>
            )}
          </div>
        ) : (
          <Badge tone="blue">
            Offer · {w.task ? taskGoal(w.task) : ''} · {w.reviewedAt && when(w.reviewedAt)}
          </Badge>
        )
      ) : (
        <Badge tone={w.status === 'paid' ? 'green' : 'red'}>
          {w.status === 'paid' ? `Paid · ${w.payoutTrx}` : `Refunded${w.note ? ` · ${w.note}` : ''}`} · {w.reviewedAt && when(w.reviewedAt)}
        </Badge>
      )}
      {error && <p className="text-sm text-rose-300">{error}</p>}

      <Dialog open={dialog === 'pay'} onClose={() => setDialog(null)} title={`Approve ${tk(w.amount)} withdrawal`}>
        <div className="space-y-3">
          <p className="text-sm text-slate-400">
            Send {tk(w.amount)} to {w.method} <span className="font-mono text-white">{w.account}</span> first, then enter the transaction ID of your payment.
          </p>
          <Field label="Your payment's transaction ID">
            <input value={trx} onChange={(e) => setTrx(e.target.value.replace(/\s/g, '').slice(0, 100))} className={`${inputCls} font-mono`} />
          </Field>
          {error && <p className="text-sm text-rose-300">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button onClick={() => setDialog(null)}>Cancel</Button>
            <Button variant="green" busy={busy} disabled={!trx} onClick={() => decide(true)}>
              Approve & mark paid
            </Button>
          </div>
        </div>
      </Dialog>
      {!isAgent && <OfferDialog w={w} open={dialog === 'offer'} onClose={() => setDialog(null)} />}
      <Dialog open={dialog === 'reject'} onClose={() => setDialog(null)} title="Reject withdrawal">
        <div className="space-y-3">
          <p className="text-sm text-slate-400">{tk(w.amount)} goes back to the player's wallet.</p>
          <Field label="Reason shown to the player">
            <input value={note} onChange={(e) => setNote(e.target.value.slice(0, 140))} placeholder="e.g. Number doesn't match your account" className={inputCls} />
          </Field>
          {error && <p className="text-sm text-rose-300">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button onClick={() => setDialog(null)}>Cancel</Button>
            <Button variant="red" busy={busy} onClick={() => decide(false)}>
              Reject & refund
            </Button>
          </div>
        </div>
      </Dialog>
    </li>
  );
};

/**
 * The automatic withdrawal offer rule: when a player's withdrawals reach N× their deposits, the
 * withdrawal is held and they get an offer (wager X× the amount for a bonus) instead. View + edit.
 */
const AutoOfferCard: React.FC<{ rule: AutoOfferRule }> = ({ rule }) => {
  const act = useAction();
  const [editing, setEditing] = useState(false);
  const [enabled, setEnabled] = useState(rule.enabled);
  const [ratio, setRatio] = useState(String(rule.ratio));
  const [turnoverX, setTurnoverX] = useState(String(rule.turnoverX));
  const [rounds, setRounds] = useState(rule.rounds ? String(rule.rounds) : '');
  const [bonusPercent, setBonusPercent] = useState(String(rule.bonusPercent));
  const [title, setTitle] = useState(rule.title);
  const [note, setNote] = useState(rule.note);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const decimal = (v: string) => v.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1').slice(0, 7);
  const digits = (v: string) => v.replace(/\D/g, '').slice(0, 6);

  const startEdit = () => {
    setEnabled(rule.enabled);
    setRatio(String(rule.ratio));
    setTurnoverX(String(rule.turnoverX));
    setRounds(rule.rounds ? String(rule.rounds) : '');
    setBonusPercent(String(rule.bonusPercent));
    setTitle(rule.title);
    setNote(rule.note);
    setError(null);
    setEditing(true);
  };

  // What the rule does, in words, from either the saved rule or the form
  const shown = editing
    ? { enabled, ratio: Number(ratio) || 0, turnoverX: Number(turnoverX) || 0, rounds: Number(rounds) || 0, bonusPercent: Number(bonusPercent) || 0 }
    : rule;
  const exDeposit = 1000;
  const exAmount = Math.max(1, Math.ceil(exDeposit * shown.ratio));
  const exWager = Math.round(exAmount * shown.turnoverX);
  const exBonus = Math.floor((exAmount * shown.bonusPercent) / 100);
  const goal = [shown.turnoverX ? `wager ${shown.turnoverX}× the withdrawal` : '', shown.rounds ? `place ${shown.rounds.toLocaleString()} bets` : ''].filter(Boolean).join(' and ');
  const valid = Number(ratio) > 0 && (Number(turnoverX) > 0 || Number(rounds) > 0);

  const save = async () => {
    setBusy(true);
    setError(null);
    const err = await act((k) =>
      depositApi.saveAutoOffer(
        {
          enabled,
          ratio: Number(ratio),
          turnoverX: Number(turnoverX) || 0,
          rounds: Number(rounds) || 0,
          bonusPercent: Number(bonusPercent) || 0,
          title: title.trim(),
          note: note.trim(),
        },
        k
      )
    );
    setBusy(false);
    if (err) setError(err);
    else setEditing(false);
  };

  return (
    <div className={`mb-4 rounded-2xl border p-4 ${shown.enabled ? 'border-amber-500/40 bg-amber-500/5' : 'border-slate-800 bg-slate-900/70'}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="flex items-center gap-2 font-semibold text-white">
            <Sparkles className="h-4 w-4 text-amber-400" /> Automatic withdrawal offer
            <Badge tone={shown.enabled ? 'green' : 'slate'}>{shown.enabled ? 'On' : 'Off'}</Badge>
          </p>
          <p className="mt-1 text-sm text-slate-300">
            When a player's withdrawals reach <b className="text-amber-300">{shown.ratio}×</b> their deposits, the withdrawal is held and they get an offer: {goal || '—'}
            {shown.bonusPercent ? (
              <>
                {' '}
                for a <b className="text-amber-300">{shown.bonusPercent}%</b> bonus
              </>
            ) : null}
            . After they complete it, their next withdrawal comes here as normal.
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Example: deposited {tk(exDeposit)}, asks to withdraw {tk(exAmount)} → must {exWager ? `wager ${tk(exWager)}` : ''}
            {exWager && shown.rounds ? ' + ' : ''}
            {shown.rounds ? `${shown.rounds.toLocaleString()} bets` : ''}
            {exBonus ? `, gets ${tk(exBonus)} bonus` : ''}.
          </p>
        </div>
        {!editing && (
          <Button size="sm" onClick={startEdit}>
            <Pencil className="h-3.5 w-3.5" /> Edit
          </Button>
        )}
      </div>

      {editing && (
        <div className="mt-4 space-y-3 border-t border-slate-800 pt-4">
          <label className="flex items-center gap-2 text-sm text-slate-200">
            <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} className="h-4 w-4 accent-amber-500" />
            Rule is on
          </label>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Trigger: withdrawals ÷ deposits ≥" hint="2 = withdrawing 2× what they deposited">
              <input inputMode="decimal" value={ratio} onChange={(e) => setRatio(decimal(e.target.value))} className={inputCls} />
            </Field>
            <Field label="Turnover to complete (× amount)" hint={`1 = wager the withdrawal amount once${Number(turnoverX) ? '' : ' · 0 = none'}`}>
              <input inputMode="decimal" value={turnoverX} onChange={(e) => setTurnoverX(decimal(e.target.value))} className={inputCls} />
            </Field>
            <Field label="And place bets" hint="Optional. Empty = no bet count">
              <input inputMode="numeric" value={rounds} onChange={(e) => setRounds(digits(e.target.value))} placeholder="e.g. 50" className={inputCls} />
            </Field>
            <Field label="Bonus (% of withdrawal)" hint="0 = no bonus">
              <input inputMode="decimal" value={bonusPercent} onChange={(e) => setBonusPercent(decimal(e.target.value))} className={inputCls} />
            </Field>
          </div>
          <Field label="Offer title (pop-up headline)">
            <input value={title} onChange={(e) => setTitle(e.target.value.slice(0, 60))} className={inputCls} />
          </Field>
          <Field label="Message to the player" hint="Empty = written from the numbers. You can use {amount} {wager} {bets} {bonus}.">
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value.slice(0, 300))}
              placeholder="Your {amount} is still in your wallet. Wager {wager} to earn an extra {bonus} bonus, then withdraw."
              className={`${inputCls} h-20 py-2`}
            />
          </Field>
          {error && <p className="text-sm text-rose-300">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button onClick={() => setEditing(false)}>Cancel</Button>
            <Button variant="primary" busy={busy} disabled={!valid} onClick={save}>
              <Check className="h-4 w-4" /> Save
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};

/** Deposit and withdrawal queues. */
export const RequestsPage: React.FC<{ onUser: (id: string) => void }> = ({ onUser }) => {
  const { data, error, loading, reload } = useAdmin(depositApi.admin, 4_000);
  const [kind, setKind] = useState<'deposits' | 'withdrawals'>('deposits');
  const [show, setShow] = useState<'pending' | 'done'>('pending');
  const [who, setWho] = useState<'all' | 'players' | 'agents'>('all');
  const [alertNote, setAlertNote] = useState<string | null>(null);

  // Instant notification and reload when a player deposits or withdraws
  useEffect(() => {
    return onRequestChange((ev: RequestEvent) => {
      reload();
      if (ev.action === 'deposit_request') {
        try {
          soundEffects.chip();
        } catch {
          // ignore
        }
        setAlertNote(`⚡ Instant alert: New deposit of ৳${ev.amount?.toLocaleString() ?? ''} from ${ev.username ?? 'player'} arrived!`);
        setTimeout(() => setAlertNote(null), 8000);
      } else if (ev.action === 'withdraw_request') {
        try {
          soundEffects.chip();
        } catch {
          // ignore
        }
        setAlertNote(`⚡ Instant alert: New withdrawal request of ৳${ev.amount?.toLocaleString() ?? ''} from ${ev.username ?? 'player'} arrived!`);
        setTimeout(() => setAlertNote(null), 8000);
      }
    });
  }, [reload]);

  const deposits = (data?.requests ?? []).filter((r) => (show === 'pending') === (r.status === 'pending'));
  const withdrawals = (data?.withdrawals ?? [])
    .filter((w) => (show === 'pending') === (w.status === 'pending'))
    .filter((w) => {
      const isAgent = w.userRole === 'agent' || data?.players[w.userId]?.role === 'agent';
      return who === 'all' || (who === 'agents' ? isAgent : !isAgent);
    });

  return (
    <>
      <PageHeader
        title="Deposit & withdrawal requests"
        sub={data ? `${data.totals.pending} deposits and ${data.withdrawTotals.pending} withdrawals waiting (Real-time Instant Sync)` : 'Review player payments'}
        actions={<RefreshButton loading={loading} onClick={reload} />}
      />
      {alertNote && (
        <div className="mb-4 flex items-center justify-between gap-3 rounded-2xl border border-amber-500/40 bg-gradient-to-r from-amber-500/20 to-orange-500/20 p-3.5 text-sm font-semibold text-amber-200 shadow-lg animate-pulse">
          <div className="flex items-center gap-2.5">
            <BellRing className="h-5 w-5 text-amber-400 shrink-0" />
            <span>{alertNote}</span>
          </div>
          <button onClick={() => setAlertNote(null)} className="rounded-lg p-1 text-slate-400 hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
      {error && <ErrorNote>{error}</ErrorNote>}
      {data?.storageProblem && <WarnNote>Deposits and withdrawals are closed until storage works: {data.storageProblem}</WarnNote>}
      <div className="mb-4 flex flex-wrap gap-2">
        <Tabs
          value={kind}
          onChange={setKind}
          items={[
            { id: 'deposits', label: `Deposits${data?.totals.pending ? ` (${data.totals.pending})` : ''}` },
            { id: 'withdrawals', label: `Withdrawals${data?.withdrawTotals.pending ? ` (${data.withdrawTotals.pending})` : ''}` },
          ]}
        />
        <Tabs
          value={show}
          onChange={setShow}
          items={[
            { id: 'pending', label: 'Waiting' },
            { id: 'done', label: 'History' },
          ]}
        />
        {kind === 'withdrawals' && (
          <Tabs
            value={who}
            onChange={setWho}
            items={[
              { id: 'all', label: 'All' },
              { id: 'players', label: 'Players' },
              { id: 'agents', label: 'Agent Payouts' },
            ]}
          />
        )}
      </div>
      {data && (
        <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-3">
            <p className="text-xs text-slate-400">Deposits waiting</p>
            <p className="text-lg font-bold tabular-nums text-emerald-300">{tk(data.totals.pendingAmount)}</p>
          </div>
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-3">
            <p className="text-xs text-slate-400">Deposits approved</p>
            <p className="text-lg font-bold tabular-nums text-white">{tk(data.totals.approvedAmount)}</p>
          </div>
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-3">
            <p className="text-xs text-slate-400">Withdrawals waiting</p>
            <p className="text-lg font-bold tabular-nums text-rose-300">{tk(data.withdrawTotals.pendingAmount)}</p>
          </div>
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-3">
            <p className="text-xs text-slate-400">Withdrawals paid</p>
            <p className="text-lg font-bold tabular-nums text-white">{tk(data.withdrawTotals.paidAmount)}</p>
          </div>
        </div>
      )}
      {data?.autoOffer && kind === 'withdrawals' && <AutoOfferCard rule={data.autoOffer} />}
      {!data ? (
        !error && <Loading />
      ) : kind === 'deposits' ? (
        deposits.length === 0 ? (
          <Card>
            <Empty>{show === 'pending' ? 'No deposits waiting.' : 'No reviewed deposits yet.'}</Empty>
          </Card>
        ) : (
          <ul className="grid gap-3 xl:grid-cols-2">
            {deposits.map((r) => (
              <DepositCard key={r.id} r={r} p={data.players[r.userId]} onUser={onUser} />
            ))}
          </ul>
        )
      ) : withdrawals.length === 0 ? (
        <Card>
          <Empty>{show === 'pending' ? 'No withdrawals waiting.' : 'No reviewed withdrawals yet.'}</Empty>
        </Card>
      ) : (
        <ul className="grid gap-3 xl:grid-cols-2">
          {withdrawals.map((w) => (
            <WithdrawCard key={w.id} w={w} p={data.players[w.userId]} onUser={onUser} />
          ))}
        </ul>
      )}
    </>
  );
};
