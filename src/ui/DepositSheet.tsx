import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Clock3, Copy, Info, Loader2, XCircle } from 'lucide-react';
import { Sheet } from './Sheet';
import { money, CURRENCY } from './format';
import {
  depositApi,
  DepositError,
  TX_LABEL,
  type DepositAccountPublic,
  type DepositCredentials,
  type DepositLimits,
  type DepositMethod,
  type DepositRequest,
  type MyDeposits,
} from '../deposit/client';

const PRESETS = [500, 1000, 2000, 5000, 10000, 25000];

/** Spec'd badge colours: blue for Send Money, red for Cash Out. */
const BADGE: Record<DepositAccountPublic['transactionType'], string> = {
  send_money: 'bg-blue-100 text-blue-700 border-blue-300',
  cash_out: 'bg-red-100 text-red-700 border-red-300',
  none: 'bg-emerald-100 text-emerald-700 border-emerald-300',
};

const STATUS: Record<DepositRequest['status'], { label: (r: DepositRequest) => string; cls: string; icon: React.ReactNode }> = {
  pending: { label: () => 'Waiting for review', cls: 'text-gold-300', icon: <Clock3 className="h-4 w-4" /> },
  approved: { label: (r) => `Credited ${money(r.credited, 0)}`, cls: 'text-green-400', icon: <CheckCircle2 className="h-4 w-4" /> },
  rejected: { label: (r) => (r.note ? `Rejected: ${r.note}` : 'Rejected'), cls: 'text-red-400', icon: <XCircle className="h-4 w-4" /> },
};

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

const instructionFor = (a: DepositAccountPublic) =>
  a.method === 'USDT'
    ? 'Please send USDT from your wallet to this address.'
    : `Please use ${TX_LABEL[a.transactionType]} from your ${a.method} app to this number.`;

export const DepositSheet: React.FC<{
  open: boolean;
  onClose: () => void;
  balance: number;
  /** Signed-in player; null while signed out. */
  player: (DepositCredentials & { username: string }) | null;
  /** This player's requests and unclaimed credit, kept by the app. */
  mine: MyDeposits | null;
  onMine: (m: MyDeposits) => void;
  onNotify: (type: 'success' | 'error', message: string) => void;
}> = ({ open, onClose, balance, player, mine, onMine, onNotify }) => {
  const [accounts, setAccounts] = useState<DepositAccountPublic[] | null>(null);
  const [limits, setLimits] = useState<DepositLimits>({ min: 100, max: 25000, withdrawMin: 200, withdrawMax: 25000 });
  const [loadError, setLoadError] = useState<string | null>(null);
  const [method, setMethod] = useState<DepositMethod | null>(null);
  const [accountId, setAccountId] = useState<string | null>(null);
  const [amount, setAmount] = useState(1000);
  const [sender, setSender] = useState('');
  const [trxId, setTrxId] = useState('');
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Fresh numbers every time the sheet opens: the admin may have switched them
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoadError(null);
    depositApi
      .accounts()
      .then((r) => {
        if (cancelled) return;
        setAccounts(r.accounts);
        setLimits(r.limits);
      })
      .catch((err) => !cancelled && setLoadError(err instanceof DepositError ? err.message : 'Deposit service unavailable'));
    if (player) depositApi.mine(player).then(onMine, () => {});
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, player?.userId]);

  const methods = useMemo(() => Array.from(new Set((accounts ?? []).map((a) => a.method))), [accounts]);
  const activeMethod = method && methods.includes(method) ? method : methods[0] ?? null;
  const forMethod = (accounts ?? []).filter((a) => a.method === activeMethod);
  const selected = forMethod.find((a) => a.id === accountId) ?? forMethod[0] ?? null;
  const mobile = selected?.method !== 'USDT';

  const copy = async () => {
    if (!selected) return;
    try {
      await navigator.clipboard.writeText(selected.accountNumber);
      onNotify('success', mobile ? 'Number copied' : 'Address copied');
    } catch {
      onNotify('error', 'Copy failed, please copy it by hand');
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!player || !selected) return;
    setBusy(true);
    setFormError(null);
    try {
      const res = await depositApi.request({ ...player, accountId: selected.id, amount, trxId: trxId.trim(), sender: sender.trim() });
      onMine(res);
      setTrxId('');
      if (res.request.status === 'approved') {
        onNotify('success', `Deposit of ${money(amount, 0)} verified and credited instantly!`);
      } else {
        onNotify('success', `Deposit of ${money(amount, 0)} submitted for review`);
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not submit the deposit');
    } finally {
      setBusy(false);
    }
  };

  const amountOk = Number.isInteger(amount) && amount >= limits.min && amount <= limits.max;
  const canSubmit = !!player && !!selected && amountOk && trxId.trim().length >= 6 && (!mobile || sender.replace(/\D/g, '').length >= 11);

  return (
    <Sheet open={open} onClose={onClose} title="Deposit">
      <div className="max-h-[80vh] space-y-4 overflow-y-auto p-4">
        <div className="shine rounded-2xl bg-gradient-to-r from-green-400 to-green-600 p-4 text-night">
          <p className="text-sm font-medium text-night/80">Wallet balance</p>
          <p className="font-display text-2xl font-black tabular">{money(balance)}</p>
        </div>

        {loadError && (
          <p className="flex items-start gap-2 rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-400">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> {loadError}
          </p>
        )}
        {!loadError && !accounts && (
          <p className="flex items-center justify-center gap-2 py-6 text-sm text-ink-mute">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading payment numbers…
          </p>
        )}
        {accounts && !selected && (
          <p className="rounded-xl border border-line p-4 text-center text-sm text-ink-soft">Deposits are not open right now. Please check back soon.</p>
        )}

        {selected && (
          <form onSubmit={submit} className="space-y-4">
            {/* 1. method */}
            <div role="tablist" aria-label="Payment method" className="grid gap-2" style={{ gridTemplateColumns: `repeat(${methods.length}, minmax(0, 1fr))` }}>
              {methods.map((m) => (
                <button
                  key={m}
                  type="button"
                  role="tab"
                  aria-selected={m === activeMethod}
                  onClick={() => {
                    setMethod(m);
                    setAccountId(null);
                    setSender('');
                  }}
                  className={`h-11 rounded-xl border-2 text-sm font-bold transition-colors ${
                    m === activeMethod ? 'border-green-400 bg-green-500/15 text-green-400' : 'border-line text-ink hover:border-green-400'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
            {forMethod.length > 1 && (
              <div className="flex flex-wrap gap-2">
                {forMethod.map((a, i) => (
                  <button
                    key={a.id}
                    type="button"
                    aria-pressed={a.id === selected.id}
                    onClick={() => setAccountId(a.id)}
                    className={`h-9 rounded-full border px-3 text-xs font-semibold ${
                      a.id === selected.id ? 'border-brand-400 bg-brand-100 text-brand-700' : 'border-line text-ink-soft'
                    }`}
                  >
                    {mobile ? 'Number' : 'Address'} {i + 1} · {TX_LABEL[a.transactionType]}
                  </button>
                ))}
              </div>
            )}

            {/* 2. where to pay */}
            <div className="space-y-3 rounded-2xl border border-line bg-page/60 p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-ink-soft">{mobile ? `${selected.method} number` : 'USDT address'}</span>
                <span className={`rounded-full border px-2.5 py-0.5 text-xs font-extrabold tracking-wider ${BADGE[selected.transactionType]}`}>
                  {selected.transactionType === 'cash_out' ? 'CASH OUT' : selected.transactionType === 'send_money' ? 'SEND MONEY' : 'USDT'}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <p className={`min-w-0 flex-1 break-all font-mono font-bold text-ink ${mobile ? 'text-2xl tracking-wider' : 'text-sm'}`}>{selected.accountNumber}</p>
                <button
                  type="button"
                  onClick={copy}
                  aria-label={mobile ? 'Copy number' : 'Copy address'}
                  className="flex h-10 shrink-0 items-center gap-1.5 rounded-full border border-line px-3 text-sm font-semibold text-ink hover:border-green-400"
                >
                  <Copy className="h-4 w-4" /> Copy
                </button>
              </div>
              <p
                className={`flex items-start gap-2 rounded-xl border p-3 text-sm ${
                  selected.transactionType === 'cash_out' ? 'border-red-400/50 bg-red-500/10 text-red-400' : 'border-blue-400/40 bg-blue-500/10 text-blue-300'
                }`}
              >
                <Info className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  {instructionFor(selected)}
                  {selected.instruction && <span className="mt-1 block font-semibold">{selected.instruction}</span>}
                </span>
              </p>
            </div>

            {/* 3. what was paid */}
            <div className="space-y-2">
              <p className="text-sm font-semibold text-ink-soft">Amount you sent</p>
              <div className="grid grid-cols-3 gap-2">
                {PRESETS.filter((p) => p >= limits.min && p <= limits.max).map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setAmount(p)}
                    aria-pressed={amount === p}
                    className={`h-11 rounded-xl border-2 text-sm font-bold tabular transition-colors ${
                      amount === p ? 'border-green-400 bg-green-500/15 text-green-400' : 'border-line text-ink hover:border-green-400'
                    }`}
                  >
                    {money(p, 0)}
                  </button>
                ))}
              </div>
              <label className="flex h-12 items-center gap-1 rounded-xl border-2 border-line px-4 focus-within:border-green-500">
                <span className="text-lg font-bold text-ink-mute">{CURRENCY}</span>
                <span className="sr-only">Amount</span>
                <input
                  inputMode="numeric"
                  value={amount || ''}
                  onChange={(e) => setAmount(Number(e.target.value.replace(/\D/g, '').slice(0, 7)) || 0)}
                  placeholder="Enter amount"
                  className="w-full bg-transparent text-lg font-bold tabular text-ink outline-none"
                />
              </label>
              {!amountOk && amount > 0 && (
                <p className="text-xs text-red-400">
                  Deposits are {money(limits.min, 0)} to {money(limits.max, 0)}.
                </p>
              )}
            </div>

            <label className="block space-y-1.5">
              <span className="text-sm font-semibold text-ink-soft">{mobile ? `Your ${selected.method} number` : 'Your wallet address (optional)'}</span>
              <input
                inputMode={mobile ? 'tel' : 'text'}
                value={sender}
                onChange={(e) => setSender(e.target.value.slice(0, 100))}
                placeholder={mobile ? '01XXXXXXXXX' : 'Address you sent from'}
                className="h-12 w-full rounded-xl border-2 border-line bg-transparent px-4 font-mono text-base text-ink outline-none focus:border-green-500"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-sm font-semibold text-ink-soft">{mobile ? 'Transaction ID (TrxID)' : 'Transaction hash'}</span>
              <input
                value={trxId}
                onChange={(e) => setTrxId(e.target.value.replace(/\s/g, '').slice(0, 100))}
                placeholder={mobile ? 'e.g. 9JK4L2M8NQ' : 'Paste the transaction hash'}
                autoCapitalize="characters"
                className="h-12 w-full rounded-xl border-2 border-line bg-transparent px-4 font-mono text-base text-ink outline-none focus:border-green-500"
              />
            </label>

            {formError && (
              <p className="flex items-start gap-2 text-sm text-red-400">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> {formError}
              </p>
            )}
            {!player && (
              <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-2.5 text-center text-xs font-semibold text-amber-300">
                Please sign in to submit your deposit.
              </p>
            )}
            <p className="text-xs text-ink-mute">
              Your wallet is credited once we've found this transaction, usually within a few minutes. Wrong or reused transaction IDs are rejected.
            </p>
            <button
              disabled={!canSubmit || busy}
              className="shine flex h-12 w-full items-center justify-center gap-2 rounded-full bg-gradient-to-b from-green-400 to-green-600 text-lg font-extrabold text-night shadow-[0_0_22px_-6px_rgb(77_255_166/0.9)] disabled:opacity-50"
            >
              {busy && <Loader2 className="h-5 w-5 animate-spin" />}
              Submit deposit of {money(amount, 0)}
            </button>
          </form>
        )}

        {mine && mine.requests.length > 0 && (
          <div>
            <h4 className="mb-2 text-sm font-bold text-ink">Recent deposits</h4>
            <ul className="divide-y divide-line rounded-2xl border border-line">
              {mine.requests.slice(0, 6).map((r) => {
                const s = STATUS[r.status];
                return (
                  <li key={r.id} className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm">
                    <div className="min-w-0">
                      <p className="font-bold tabular text-ink">
                        {money(r.amount, 0)} <span className="font-medium text-ink-mute">· {r.method}</span>
                      </p>
                      <p className="truncate font-mono text-xs text-ink-mute">
                        {r.trxId} · {when(r.createdAt)}
                      </p>
                    </div>
                    <span className={`flex shrink-0 items-center gap-1 text-xs font-semibold ${s.cls}`}>
                      {s.icon} {s.label(r)}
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
