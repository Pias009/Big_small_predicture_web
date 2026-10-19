import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Check, KeyRound, Pencil, Plus, RefreshCw, Trash2, Wallet, X } from 'lucide-react';
import {
  depositApi,
  DepositError,
  TX_LABEL,
  type AccountInput,
  type DepositAccount,
  type DepositAdminData,
  type DepositMethod,
  type DepositRequest,
} from '../deposit/client';
import { money } from '../ui/format';
import { ADMIN_KEY_STORAGE, storedAdminKey } from '../live/client';
import { onRequestChange } from '../deposit/bus';

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

const METHODS: DepositMethod[] = ['bKash', 'Nagad', 'USDT'];
const EMPTY: AccountInput = { method: 'bKash', accountNumber: '', transactionType: 'send_money', instruction: '', isActive: true };

const TYPE_BADGE: Record<DepositAccount['transactionType'], string> = {
  send_money: 'border-blue-500/50 bg-blue-500/15 text-blue-300',
  cash_out: 'border-red-500/50 bg-red-500/15 text-red-300',
  none: 'border-slate-600 bg-slate-800 text-slate-300',
};

const STATUS_BADGE: Record<DepositRequest['status'], string> = {
  pending: 'border-amber-500/50 bg-amber-500/15 text-amber-300',
  approved: 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300',
  rejected: 'border-red-500/50 bg-red-500/15 text-red-300',
};

const inputCls = 'h-10 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 text-sm text-slate-100 outline-none focus:border-amber-500';

/** Admin view of deposits: the numbers players pay into, and the requests waiting to be matched. */
/** `numbersOnly` shows just the payment numbers (the admin panel reviews requests on its own page). */
export const DepositAdminPanel: React.FC<{ numbersOnly?: boolean }> = ({ numbersOnly }) => {
  const [key, setKey] = useState(storedAdminKey);
  const [keyDraft, setKeyDraft] = useState('');
  const [needsKey, setNeedsKey] = useState(false);
  const [data, setData] = useState<DepositAdminData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [form, setForm] = useState<AccountInput>(EMPTY);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [filter, setFilter] = useState<'pending' | 'all'>('pending');
  const [credits, setCredits] = useState<Record<string, string>>({});
  const [reviewing, setReviewing] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await depositApi.admin(key));
      setError(null);
      setNeedsKey(false);
    } catch (err) {
      if (err instanceof DepositError && err.status === 401) setNeedsKey(true);
      else setError(err instanceof Error ? err.message : 'Could not load deposits');
    } finally {
      setLoading(false);
    }
  }, [key]);

  useEffect(() => {
    load();
    const unsub = onRequestChange(() => load());
    const t = setInterval(load, 5_000);
    return () => {
      unsub();
      clearInterval(t);
    };
  }, [load]);

  const saveKey = (e: React.FormEvent) => {
    e.preventDefault();
    try {
      localStorage.setItem(ADMIN_KEY_STORAGE, keyDraft);
    } catch {
      /* storage blocked: key lasts for this visit */
    }
    setKey(keyDraft);
  };

  const mobile = form.method !== 'USDT';

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFormError(null);
    try {
      const { accounts } = await depositApi.saveAccount({ ...form, transactionType: mobile ? form.transactionType : 'none' }, key);
      setData((d) => (d ? { ...d, accounts } : d));
      setForm(EMPTY);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not save');
    } finally {
      setSaving(false);
    }
  };

  const toggle = async (a: DepositAccount) => {
    try {
      const { accounts } = await depositApi.saveAccount({ ...a, isActive: !a.isActive }, key);
      setData((d) => (d ? { ...d, accounts } : d));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save');
    }
  };

  const remove = async (a: DepositAccount) => {
    if (!window.confirm(`Remove ${a.method} ${a.accountNumber}? Past requests keep the number they were paid to.`)) return;
    try {
      const { accounts } = await depositApi.deleteAccount(a.id, key);
      setData((d) => (d ? { ...d, accounts } : d));
      if (form.id === a.id) setForm(EMPTY);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not remove');
    }
  };

  const decide = async (r: DepositRequest, approve: boolean) => {
    let note: string | undefined;
    if (!approve) {
      const reason = window.prompt('Reason shown to the player (optional)', 'Transaction not found');
      if (reason === null) return;
      note = reason;
    }
    const credit = approve ? Number(credits[r.id] ?? r.amount) : undefined;
    if (approve && !window.confirm(`Credit ${money(credit!, 0)} to ${r.username}? Only approve once you've found TrxID ${r.trxId} in your ${r.method} account.`)) return;
    setReviewing(r.id);
    try {
      await depositApi.review({ id: r.id, approve, credit, note }, key);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the review');
    } finally {
      setReviewing(null);
    }
  };

  const requests = (data?.requests ?? []).filter((r) => filter === 'all' || r.status === 'pending');

  return (
    <div className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/60 p-4 shadow-lg sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="grid h-10 w-10 place-items-center rounded-xl border border-emerald-500/40 bg-emerald-500/15 text-emerald-300">
            <Wallet className="h-5 w-5" />
          </span>
          <div>
            <h3 className="text-sm font-bold uppercase tracking-wider text-slate-200">{numbersOnly ? 'Payment numbers' : 'Deposits'}</h3>
            <p className="text-xs text-slate-500">
              {data ? `${data.totals.pending} waiting · ${money(data.totals.pendingAmount, 0)} to check` : 'Payment numbers and deposit requests'}
            </p>
          </div>
        </div>
        <button
          onClick={load}
          aria-label="Refresh deposits"
          className="grid h-9 w-9 place-items-center rounded-lg border border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-700"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {needsKey && (
        <form onSubmit={saveKey} className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-950/30 p-3">
          <KeyRound className="h-4 w-4 text-amber-400" />
          <span className="text-sm text-amber-200">{key ? 'That admin key was rejected.' : 'Enter the admin key to manage deposits.'}</span>
          <input
            type="password"
            value={keyDraft}
            onChange={(e) => setKeyDraft(e.target.value)}
            placeholder="ADMIN_KEY"
            className="h-9 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 text-sm text-slate-200 outline-none"
          />
          <button className="h-9 rounded-lg bg-amber-500 px-4 text-sm font-bold text-slate-950">Unlock</button>
        </form>
      )}
      {error && !needsKey && (
        <p className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-950/30 p-3 text-sm text-red-300">
          <AlertTriangle className="h-4 w-4 shrink-0" /> {error}
        </p>
      )}
      {data?.storageProblem && (
        <p className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-950/30 p-3 text-sm text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> Deposits are closed to players until storage works: {data.storageProblem}
        </p>
      )}
      {data && !data.protected && (
        <p className="flex items-start gap-2 rounded-xl border border-red-500/40 bg-red-950/30 p-3 text-sm text-red-300">
          <KeyRound className="mt-0.5 h-4 w-4 shrink-0" />
          No ADMIN_KEY is set, so anyone who opens this page can change payment numbers and approve deposits. Set ADMIN_KEY before taking real deposits.
        </p>
      )}

      {data && (
        <div className="grid gap-4 lg:grid-cols-5">
          {/* Add / edit number */}
          <form onSubmit={save} className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/60 p-4 lg:col-span-2">
            <h4 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-300">
              {form.id ? <Pencil className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
              {form.id ? 'Edit number' : 'Add number'}
            </h4>
            <label className="block space-y-1">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Method</span>
              <select value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value as DepositMethod })} className={inputCls}>
                {METHODS.map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{mobile ? 'Mobile number' : 'Wallet address'}</span>
              <input
                value={form.accountNumber}
                onChange={(e) => setForm({ ...form, accountNumber: e.target.value })}
                placeholder="Enter mobile number or wallet address"
                className={`${inputCls} font-mono`}
              />
            </label>
            {mobile && (
              <fieldset className="space-y-1.5">
                <legend className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Players must use</legend>
                {(
                  [
                    { value: 'send_money', label: 'Send Money (Personal)' },
                    { value: 'cash_out', label: 'Cash Out (Agent / Merchant)' },
                  ] as const
                ).map((o) => (
                  <label
                    key={o.value}
                    className={`flex h-10 cursor-pointer items-center gap-2 rounded-lg border px-3 text-sm ${
                      form.transactionType === o.value ? TYPE_BADGE[o.value] : 'border-slate-700 text-slate-300'
                    }`}
                  >
                    <input
                      type="radio"
                      name="transactionType"
                      value={o.value}
                      checked={form.transactionType === o.value}
                      onChange={() => setForm({ ...form, transactionType: o.value })}
                      className="accent-amber-500"
                    />
                    {o.label}
                  </label>
                ))}
              </fieldset>
            )}
            <label className="block space-y-1">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Note for players (optional)</span>
              <input
                value={form.instruction}
                onChange={(e) => setForm({ ...form, instruction: e.target.value.slice(0, 140) })}
                placeholder={mobile ? "e.g. 'Use App only'" : "e.g. 'TRC20 network only'"}
                className={inputCls}
              />
            </label>
            <label className="flex items-center gap-2 text-sm text-slate-300">
              <input type="checkbox" checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} className="accent-amber-500" />
              Show to players
            </label>
            {formError && <p className="text-xs text-red-300">{formError}</p>}
            <div className="flex gap-2">
              <button disabled={saving || !form.accountNumber.trim()} className="h-10 flex-1 rounded-lg bg-amber-500 text-sm font-bold text-slate-950 disabled:opacity-50">
                {form.id ? 'Save changes' : 'Add number'}
              </button>
              {form.id && (
                <button type="button" onClick={() => setForm(EMPTY)} className="h-10 rounded-lg border border-slate-700 px-4 text-sm text-slate-300">
                  Cancel
                </button>
              )}
            </div>
          </form>

          {/* Numbers */}
          <div className="space-y-2 lg:col-span-3">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">Payment numbers</h4>
            {data.accounts.length === 0 && (
              <p className="rounded-xl border border-slate-800 p-4 text-center text-sm text-slate-500">No numbers yet. Players can't deposit until you add one.</p>
            )}
            <ul className="space-y-2">
              {data.accounts.map((a) => (
                <li key={a.id} className={`flex flex-wrap items-center gap-3 rounded-xl border border-slate-800 bg-slate-950/60 p-3 ${a.isActive ? '' : 'opacity-60'}`}>
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-100">
                      {a.method}
                      <span className={`rounded border px-1.5 py-0.5 text-[10px] font-bold uppercase ${TYPE_BADGE[a.transactionType]}`}>
                        {a.method === 'USDT' ? 'Wallet' : TX_LABEL[a.transactionType]}
                      </span>
                      {!a.isActive && <span className="text-[10px] font-bold uppercase text-slate-500">Hidden</span>}
                    </p>
                    <p className="break-all font-mono text-sm text-slate-300">{a.accountNumber}</p>
                    {a.instruction && <p className="text-xs text-slate-500">{a.instruction}</p>}
                  </div>
                  <div className="flex gap-1.5">
                    <button onClick={() => toggle(a)} className="h-8 rounded-lg border border-slate-700 px-2.5 text-xs text-slate-300 hover:bg-slate-800">
                      {a.isActive ? 'Hide' : 'Show'}
                    </button>
                    <button
                      onClick={() => setForm({ id: a.id, method: a.method, accountNumber: a.accountNumber, transactionType: a.transactionType === 'none' ? 'send_money' : a.transactionType, instruction: a.instruction, isActive: a.isActive })}
                      aria-label={`Edit ${a.method} ${a.accountNumber}`}
                      className="grid h-8 w-8 place-items-center rounded-lg border border-slate-700 text-slate-300 hover:bg-slate-800"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      onClick={() => remove(a)}
                      aria-label={`Remove ${a.method} ${a.accountNumber}`}
                      className="grid h-8 w-8 place-items-center rounded-lg border border-slate-700 text-red-300 hover:bg-red-950/40"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {data && !numbersOnly && (
        <div>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">Deposit requests</h4>
            <div className="flex gap-1">
              {(['pending', 'all'] as const).map((f) => (
                <button
                  key={f}
                  onClick={() => setFilter(f)}
                  aria-pressed={filter === f}
                  className={`h-8 rounded-lg px-3 text-xs font-semibold ${filter === f ? 'bg-amber-500 text-slate-950' : 'bg-slate-800 text-slate-300'}`}
                >
                  {f === 'pending' ? `Waiting (${data.totals.pending})` : 'All'}
                </button>
              ))}
            </div>
          </div>
          <p className="mb-2 text-xs text-slate-500">
            Approve only after you've found the transaction ID in your bKash / Nagad app or on-chain. Lower the credit if the player sent less.
          </p>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-left font-mono text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-[11px] uppercase tracking-wider text-slate-500">
                  <th className="pb-2.5">Time</th>
                  <th className="pb-2.5">Player</th>
                  <th className="pb-2.5">Paid to</th>
                  <th className="pb-2.5">From</th>
                  <th className="pb-2.5">TrxID</th>
                  <th className="pb-2.5">Amount</th>
                  <th className="pb-2.5 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/50">
                {requests.map((r) => (
                  <tr key={r.id} className="align-top hover:bg-slate-800/30">
                    <td className="py-2.5 text-slate-400">{when(r.createdAt)}</td>
                    <td className="py-2.5 font-semibold text-slate-200">{r.username}</td>
                    <td className="py-2.5 text-slate-300">
                      {r.method} <span className="text-slate-500">· {r.method === 'USDT' ? 'wallet' : TX_LABEL[r.transactionType]}</span>
                      <span className="block break-all text-slate-500">{r.accountNumber}</span>
                    </td>
                    <td className="py-2.5 break-all text-slate-300">{r.sender || '-'}</td>
                    <td className="py-2.5 break-all font-bold text-amber-300">{r.trxId}</td>
                    <td className="py-2.5 font-bold text-slate-100">{money(r.amount, 0)}</td>
                    <td className="py-2.5 text-right">
                      {r.status === 'pending' ? (
                        <div className="flex items-center justify-end gap-1.5">
                          <label className="flex h-8 w-24 items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 px-2">
                            <span className="text-slate-500">৳</span>
                            <span className="sr-only">Credit amount</span>
                            <input
                              inputMode="numeric"
                              value={credits[r.id] ?? String(r.amount)}
                              onChange={(e) => setCredits((c) => ({ ...c, [r.id]: e.target.value.replace(/\D/g, '').slice(0, 7) }))}
                              className="w-full bg-transparent text-slate-100 outline-none"
                            />
                          </label>
                          <button
                            disabled={reviewing === r.id}
                            onClick={() => decide(r, true)}
                            className="flex h-8 items-center gap-1 rounded-lg bg-emerald-600 px-2.5 font-bold text-white disabled:opacity-50"
                          >
                            <Check className="h-3.5 w-3.5" /> Approve
                          </button>
                          <button
                            disabled={reviewing === r.id}
                            onClick={() => decide(r, false)}
                            className="flex h-8 items-center gap-1 rounded-lg border border-red-500/50 px-2.5 font-bold text-red-300 disabled:opacity-50"
                          >
                            <X className="h-3.5 w-3.5" /> Reject
                          </button>
                        </div>
                      ) : (
                        <span className={`inline-block rounded border px-2 py-0.5 text-[10px] font-bold uppercase ${STATUS_BADGE[r.status]}`}>
                          {r.status === 'approved' ? `Credited ${money(r.credited, 0)}` : r.note ? `Rejected · ${r.note}` : 'Rejected'}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
                {requests.length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-4 text-center text-slate-500">
                      {filter === 'pending' ? 'Nothing waiting for review.' : 'No deposit requests yet.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
