import React, { useState } from 'react';
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Ban,
  CheckCircle2,
  Coins,
  Gift,
  LogIn,
  MonitorSmartphone,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  UserPlus,
  XCircle,
} from 'lucide-react';
import { adminUsersApi, LEDGER_LABEL, type Footprint, type LedgerEntry } from '../../account/client';
import { ago, Card, Empty, ErrorNote, inputCls, Loading, PageHeader, RefreshButton, Tabs, tk, useAdmin, when } from '../ui';

const FP: Record<string, { label: string; icon: React.ReactNode; cls: string }> = {
  register: { label: 'Registered', icon: <UserPlus className="h-4 w-4" />, cls: 'text-violet-300 bg-violet-500/15' },
  login: { label: 'Logged in', icon: <LogIn className="h-4 w-4" />, cls: 'text-sky-300 bg-sky-500/15' },
  visit: { label: 'Visit', icon: <MonitorSmartphone className="h-4 w-4" />, cls: 'text-slate-300 bg-slate-700/50' },
  bet: { label: 'Bet', icon: <Coins className="h-4 w-4" />, cls: 'text-amber-300 bg-amber-500/15' },
  deposit_request: { label: 'Deposit request', icon: <ArrowDownToLine className="h-4 w-4" />, cls: 'text-emerald-300 bg-emerald-500/15' },
  deposit_approved: { label: 'Deposit approved', icon: <CheckCircle2 className="h-4 w-4" />, cls: 'text-emerald-300 bg-emerald-500/15' },
  deposit_rejected: { label: 'Deposit rejected', icon: <XCircle className="h-4 w-4" />, cls: 'text-rose-300 bg-rose-500/15' },
  withdraw_request: { label: 'Withdrawal request', icon: <ArrowUpFromLine className="h-4 w-4" />, cls: 'text-rose-300 bg-rose-500/15' },
  withdraw_paid: { label: 'Withdrawal paid', icon: <CheckCircle2 className="h-4 w-4" />, cls: 'text-emerald-300 bg-emerald-500/15' },
  withdraw_rejected: { label: 'Withdrawal returned', icon: <XCircle className="h-4 w-4" />, cls: 'text-amber-300 bg-amber-500/15' },
  withdraw_task: { label: 'Withdrawal task', icon: <Gift className="h-4 w-4" />, cls: 'text-sky-300 bg-sky-500/15' },
  referral: { label: 'Referral bonus', icon: <Gift className="h-4 w-4" />, cls: 'text-violet-300 bg-violet-500/15' },
  adjust: { label: 'Wallet adjusted', icon: <SlidersHorizontal className="h-4 w-4" />, cls: 'text-amber-300 bg-amber-500/15' },
  blocked: { label: 'Blocked', icon: <Ban className="h-4 w-4" />, cls: 'text-rose-300 bg-rose-500/15' },
  unblocked: { label: 'Unblocked', icon: <ShieldCheck className="h-4 w-4" />, cls: 'text-emerald-300 bg-emerald-500/15' },
  role: { label: 'Role changed', icon: <ShieldCheck className="h-4 w-4" />, cls: 'text-sky-300 bg-sky-500/15' },
};

/** One line per event: icon, who, what, where from, when. */
export const FootprintList: React.FC<{ items: Footprint[]; compact?: boolean; onUser?: (userId: string) => void; hideUser?: boolean }> = ({
  items,
  compact,
  onUser,
  hideUser,
}) =>
  items.length === 0 ? (
    <Empty>No activity yet.</Empty>
  ) : (
    <ul className="divide-y divide-slate-800">
      {items.map((f, i) => {
        const t = FP[f.type] ?? FP.visit;
        return (
          <li key={`${f.at}-${i}`} className="flex gap-3 px-4 py-3">
            <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${t.cls}`}>{t.icon}</span>
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-x-2 text-sm">
                {!hideUser &&
                  (onUser ? (
                    <button onClick={() => onUser(f.userId)} className="font-semibold text-white hover:text-amber-300">
                      {f.username}
                    </button>
                  ) : (
                    <span className="font-semibold text-white">{f.username}</span>
                  ))}
                <span className="text-slate-400">{t.label}</span>
              </p>
              <p className="break-words text-xs text-slate-300">{f.detail}</p>
              {!compact && (f.ip || f.device) && (
                <p className="mt-0.5 font-mono text-[11px] text-slate-500">
                  {[f.ip, f.country, f.device].filter(Boolean).join(' · ')}
                </p>
              )}
            </div>
            <time className="shrink-0 text-right text-[11px] text-slate-500" title={when(f.at)}>
              {ago(f.at)}
            </time>
          </li>
        );
      })}
    </ul>
  );

/** Money in and out of wallets, newest first. */
export const LedgerList: React.FC<{ items: LedgerEntry[]; names?: Record<string, string>; onUser?: (id: string) => void }> = ({ items, names, onUser }) =>
  items.length === 0 ? (
    <Empty>No wallet activity yet.</Empty>
  ) : (
    <ul className="divide-y divide-slate-800">
      {items.map((e) => (
        <li key={e.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
          <div className="min-w-0 flex-1">
            <p className="flex flex-wrap items-center gap-x-2">
              {names &&
                (onUser ? (
                  <button onClick={() => onUser(e.userId)} className="font-semibold text-white hover:text-amber-300">
                    {names[e.userId] ?? e.userId}
                  </button>
                ) : (
                  <span className="font-semibold text-white">{names[e.userId] ?? e.userId}</span>
                ))}
              <span className="text-slate-300">{LEDGER_LABEL[e.type] ?? e.type}</span>
            </p>
            <p className="truncate text-xs text-slate-500">
              {when(e.at)}
              {e.note ? ` · ${e.note}` : ''}
            </p>
          </div>
          <div className="shrink-0 text-right">
            <p className={`font-semibold tabular-nums ${e.amount < 0 ? 'text-rose-300' : 'text-emerald-300'}`}>
              {e.amount > 0 ? '+' : ''}
              {tk(e.amount, 2)}
            </p>
            <p className="text-[11px] tabular-nums text-slate-500">bal {tk(e.balance, 2)}</p>
          </div>
        </li>
      ))}
    </ul>
  );

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'account', label: 'Sign-ups & logins' },
  { id: 'money', label: 'Deposits & withdrawals' },
  { id: 'admin', label: 'Admin actions' },
] as const;
type Filter = (typeof FILTERS)[number]['id'];
const GROUP: Record<Exclude<Filter, 'all'>, string[]> = {
  account: ['register', 'login', 'visit'],
  money: ['deposit_request', 'deposit_approved', 'deposit_rejected', 'withdraw_request', 'withdraw_paid', 'withdraw_rejected', 'withdraw_task', 'referral'],
  admin: ['adjust', 'blocked', 'unblocked', 'role'],
};

/** Everything players did, where from, and the wallet ledger. */
export const FootprintsPage: React.FC<{ onUser: (id: string) => void }> = ({ onUser }) => {
  const { data, error, loading, reload } = useAdmin(adminUsersApi.footprints, 15_000);
  const [tab, setTab] = useState<'activity' | 'ledger'>('activity');
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const needle = q.trim().toLowerCase();

  const activity = (data?.footprints ?? []).filter(
    (f) =>
      (filter === 'all' || GROUP[filter].includes(f.type)) &&
      (!needle || [f.username, f.detail, f.ip, f.device, f.country].some((v) => v?.toLowerCase().includes(needle)))
  );
  const names = { ...Object.fromEntries((data?.footprints ?? []).map((f) => [f.userId, f.username])), ...data?.names };
  const ledger = (data?.ledger ?? []).filter((e) => !needle || [names[e.userId], e.note, e.type].some((v) => v?.toLowerCase().includes(needle)));

  return (
    <>
      <PageHeader title="User footprints" sub="Sign-ups, logins, devices, IPs and money movements" actions={<RefreshButton loading={loading} onClick={reload} />} />
      {error && <ErrorNote>{error}</ErrorNote>}
      <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center">
        <Tabs
          value={tab}
          onChange={setTab}
          items={[
            { id: 'activity', label: 'Activity' },
            { id: 'ledger', label: 'Wallet ledger' },
          ]}
        />
        <label className="relative flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <span className="sr-only">Search</span>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Player, IP, device…" className={`${inputCls} pl-9`} />
        </label>
      </div>
      {tab === 'activity' && (
        <div className="mb-3">
          <Tabs value={filter} onChange={setFilter} items={FILTERS.map((f) => ({ id: f.id, label: f.label }))} />
        </div>
      )}
      {!data ? (
        !error && <Loading />
      ) : (
        <Card pad={false}>
          {tab === 'activity' ? <FootprintList items={activity} onUser={onUser} /> : <LedgerList items={ledger} names={names} onUser={onUser} />}
        </Card>
      )}
    </>
  );
};
