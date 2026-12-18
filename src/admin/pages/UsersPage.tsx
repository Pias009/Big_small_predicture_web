import React, { useEffect, useMemo, useState } from 'react';
import { Ban, ChevronRight, Search, ShieldCheck, UserCog } from 'lucide-react';
import { adminUsersApi, type AdminUser, type UserDetail } from '../../account/client';
import {
  ago,
  Badge,
  Button,
  Card,
  Dialog,
  Drawer,
  Empty,
  ErrorNote,
  Field,
  inputCls,
  KV,
  Loading,
  PageHeader,
  RefreshButton,
  Tabs,
  tk,
  useAction,
  useAdmin,
  useAdminContext,
  when,
} from '../ui';
import { FootprintList, LedgerList } from './FootprintsPage';

const SORTS = {
  recent: { label: 'Last seen', fn: (a: AdminUser, b: AdminUser) => Date.parse(b.lastSeenAt) - Date.parse(a.lastSeenAt) },
  newest: { label: 'Newest', fn: (a: AdminUser, b: AdminUser) => Date.parse(b.createdAt) - Date.parse(a.createdAt) },
  balance: { label: 'Balance', fn: (a: AdminUser, b: AdminUser) => b.balance - a.balance },
  staked: { label: 'Most bet', fn: (a: AdminUser, b: AdminUser) => b.stats.staked - a.stats.staked },
  net: { label: 'Player profit', fn: (a: AdminUser, b: AdminUser) => b.net - a.net },
} as const;

export const StatusBadge: React.FC<{ u: Pick<AdminUser, 'status' | 'role'> }> = ({ u }) => (
  <span className="flex flex-wrap gap-1">
    {u.status === 'blocked' ? <Badge tone="red">Blocked</Badge> : <Badge tone="green">Active</Badge>}
    {u.role === 'agent' && <Badge tone="blue">Agent</Badge>}
  </span>
);

/** Every player, searchable; tap one for the full profile and controls. */
export const UsersPage: React.FC<{ onUser: (id: string) => void }> = ({ onUser }) => {
  const { data, error, loading, reload } = useAdmin(adminUsersApi.list, 30_000);
  const [q, setQ] = useState('');
  const [show, setShow] = useState<'all' | 'active' | 'blocked' | 'agents'>('all');
  const [sort, setSort] = useState<keyof typeof SORTS>('recent');
  const [adjustUser, setAdjustUser] = useState<AdminUser | null>(null);

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (data?.users ?? [])
      .filter((u) => show === 'all' || (show === 'agents' ? u.role === 'agent' : u.status === show))
      .filter((u) => !needle || [u.username, u.contact, u.userId, u.lastIp].some((v) => v?.toLowerCase().includes(needle)))
      .sort(SORTS[sort].fn);
  }, [data, q, show, sort]);

  return (
    <>
      <PageHeader title="User accounts" sub={data ? `${data.users.length} players` : 'Players, balances and controls'} actions={<RefreshButton loading={loading} onClick={reload} />} />
      {error && <ErrorNote>{error}</ErrorNote>}
      <div className="mb-3 flex flex-col gap-2 lg:flex-row lg:items-center">
        <label className="relative flex-1 lg:max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <span className="sr-only">Search players</span>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, phone, UID or IP" className={`${inputCls} pl-9`} />
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <Tabs
            value={show}
            onChange={setShow}
            items={[
              { id: 'all', label: 'All' },
              { id: 'active', label: 'Active' },
              { id: 'blocked', label: 'Blocked' },
              { id: 'agents', label: 'Agents' },
            ]}
          />
          <label className="flex items-center gap-2 text-xs text-slate-400">
            Sort
            <select value={sort} onChange={(e) => setSort(e.target.value as keyof typeof SORTS)} className={`${inputCls} h-9 w-auto`}>
              {Object.entries(SORTS).map(([id, s]) => (
                <option key={id} value={id}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {!data ? (
        !error && <Loading />
      ) : rows.length === 0 ? (
        <Card>
          <Empty>{q ? 'No players match.' : 'No players yet.'}</Empty>
        </Card>
      ) : (
        <>
          {/* Phones: cards */}
          <ul className="space-y-2 md:hidden">
            {rows.map((u) => (
              <li key={u.userId}>
                <button onClick={() => onUser(u.userId)} className="flex w-full items-center gap-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-3 text-left">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-slate-800 font-bold text-amber-300">{u.username.slice(0, 1).toUpperCase()}</span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span className="truncate font-semibold text-white">{u.username}</span>
                      <StatusBadge u={u} />
                    </span>
                    <span className="block truncate text-xs text-slate-400">
                      {u.contact || u.userId} · seen {ago(u.lastSeenAt)}
                    </span>
                    <span className="mt-1 flex gap-3 text-xs tabular-nums">
                      <span className="text-amber-300">{tk(u.balance, 2)}</span>
                      <span className="text-slate-400">bet {tk(u.stats.staked)}</span>
                      <span className={u.net > 0 ? 'text-rose-300' : 'text-emerald-300'}>
                        {u.net > 0 ? '+' : ''}
                        {tk(u.net)}
                      </span>
                    </span>
                  </span>
                  <ChevronRight className="h-5 w-5 shrink-0 text-slate-600" />
                </button>
              </li>
            ))}
          </ul>

          {/* Tablets and up: table */}
          <Card pad={false} className="hidden md:block">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-left text-sm">
                <thead className="border-b border-slate-800 text-xs text-slate-500">
                  <tr>
                    <th className="px-4 py-3 font-medium">Player</th>
                    <th className="px-3 py-3 font-medium">Status</th>
                    <th className="px-3 py-3 text-right font-medium">Balance</th>
                    <th className="px-3 py-3 text-right font-medium">Deposited</th>
                    <th className="px-3 py-3 text-right font-medium">Withdrawn</th>
                    <th className="px-3 py-3 text-right font-medium">Total bet</th>
                    <th className="px-3 py-3 text-right font-medium" title="Winnings minus stakes">
                      Player P/L
                    </th>
                    <th className="px-4 py-3 font-medium">Last seen</th>
                    <th className="px-3 py-3 text-right font-medium">Wallet</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {rows.map((u) => (
                    <tr key={u.userId} onClick={() => onUser(u.userId)} className="cursor-pointer hover:bg-slate-800/40">
                      <td className="px-4 py-2.5">
                        <p className="font-semibold text-white">{u.username}</p>
                        <p className="text-xs text-slate-500">{u.contact || u.userId}</p>
                      </td>
                      <td className="px-3 py-2.5">
                        <StatusBadge u={u} />
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-amber-300">{tk(u.balance, 2)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-slate-300">{tk(u.stats.deposited)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-slate-300">{tk(u.stats.withdrawn)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-slate-300">{tk(u.stats.staked)}</td>
                      <td className={`px-3 py-2.5 text-right tabular-nums ${u.net > 0 ? 'text-rose-300' : 'text-emerald-300'}`}>
                        {u.net > 0 ? '+' : ''}
                        {tk(u.net)}
                      </td>
                      <td className="px-4 py-2.5 text-xs text-slate-400">
                        {ago(u.lastSeenAt)}
                        <span className="block font-mono text-[11px] text-slate-500">{u.lastIp}</span>
                      </td>
                      <td className="px-3 py-2.5 text-right" onClick={(e) => e.stopPropagation()}>
                        <Button size="sm" onClick={() => setAdjustUser(u)}>
                          +/- Balance
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}
      {adjustUser && <AdjustDialog open={!!adjustUser} onClose={() => setAdjustUser(null)} user={adjustUser} />}
    </>
  );
};

/* ------------------------------------------------------------------ profile drawer */

type DetailTab = 'ledger' | 'footprints' | 'deposits' | 'withdrawals' | 'links';

/** Everything about one player, with the admin's controls. */
export const UserDrawer: React.FC<{ userId: string | null; onClose: () => void; onUser: (id: string) => void }> = ({ userId, onClose, onUser }) => {
  const { adminKey, denied, version } = useAdminContext();
  const act = useAction();
  const [data, setData] = useState<UserDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<DetailTab>('ledger');
  const [dialog, setDialog] = useState<'block' | 'adjust' | 'agent' | 'note' | null>(null);

  useEffect(() => {
    if (!userId) return;
    let stale = false;
    setError(null);
    adminUsersApi
      .user(userId, adminKey)
      .then((d) => !stale && setData(d))
      .catch((err) => {
        if (stale) return;
        if (err.status === 401) denied(err.message);
        else setError(err.message);
      });
    return () => {
      stale = true;
    };
  }, [userId, adminKey, denied, version]);

  useEffect(() => {
    if (!userId) {
      setData(null);
      setTab('ledger');
    }
  }, [userId]);

  const u = data?.user.userId === userId ? data.user : null;

  return (
    <Drawer
      open={!!userId}
      onClose={onClose}
      title={
        u ? (
          <span className="flex flex-wrap items-center gap-2">
            {u.username} <StatusBadge u={u} />
          </span>
        ) : (
          'Player'
        )
      }
    >
      {error && <ErrorNote>{error}</ErrorNote>}
      {!u || !data ? (
        !error && <Loading />
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              ['Balance', tk(u.balance, 2), 'text-amber-300'],
              ['Deposited', tk(u.stats.deposited), 'text-emerald-300'],
              ['Withdrawn', tk(u.stats.withdrawn), 'text-rose-300'],
              ['Player P/L', `${u.net > 0 ? '+' : ''}${tk(u.net)}`, u.net > 0 ? 'text-rose-300' : 'text-emerald-300'],
            ].map(([label, value, cls]) => (
              <div key={label} className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
                <p className="text-[11px] text-slate-500">{label}</p>
                <p className={`truncate text-base font-bold tabular-nums ${cls}`}>{value}</p>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap gap-2">
            {u.status === 'blocked' ? (
              <Button variant="green" onClick={() => act((k) => adminUsersApi.update({ id: u.userId, status: 'active' }, k))}>
                <ShieldCheck className="h-4 w-4" /> Unblock
              </Button>
            ) : (
              <Button variant="dangerGhost" onClick={() => setDialog('block')}>
                <Ban className="h-4 w-4" /> Block
              </Button>
            )}
            <Button variant="primary" onClick={() => setDialog('adjust')}>
              Adjust balance
            </Button>
            <Button onClick={() => setDialog('agent')}>
              <UserCog className="h-4 w-4" /> {u.role === 'agent' ? `Agent · ${u.agentRate}%` : 'Make agent'}
            </Button>
            <Button onClick={() => setDialog('note')}>Note</Button>
          </div>
          {u.status === 'blocked' && u.blockReason && <p className="text-sm text-rose-300">Blocked: {u.blockReason}</p>}
          {u.note && <p className="rounded-xl border border-slate-800 bg-slate-900/70 p-3 text-sm text-slate-300">📝 {u.note}</p>}

          <Card title="Account">
            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <KV label="Contact">{u.contact || '—'}</KV>
              <KV label="UID">
                <span className="font-mono text-xs">{u.userId}</span>
              </KV>
              <KV label="Joined">{when(u.createdAt)}</KV>
              <KV label="Last seen">{when(u.lastSeenAt)}</KV>
              <KV label="Last IP">
                <span className="font-mono text-xs">
                  {u.lastIp}
                  {u.lastCountry ? ` · ${u.lastCountry}` : ''}
                </span>
              </KV>
              <KV label="Device">{u.lastDevice || '—'}</KV>
              <KV label="Bets">{u.stats.bets.toLocaleString()}</KV>
              <KV label="Total bet">{tk(u.stats.staked)}</KV>
              <KV label="Total won">{tk(u.stats.won)}</KV>
              {u.role === 'agent' && <KV label="Commission due">{tk(data.agentDue, 2)}</KV>}
            </dl>
          </Card>

          <Tabs
            value={tab}
            onChange={setTab}
            items={[
              { id: 'ledger', label: 'Wallet' },
              { id: 'footprints', label: 'Footprints' },
              { id: 'deposits', label: `Deposits (${data.deposits.length})` },
              { id: 'withdrawals', label: `Withdrawals (${data.withdrawals.length})` },
              { id: 'links', label: `Links (${data.sameIp.length + data.invited.length})` },
            ]}
          />
          <Card pad={false}>
            {tab === 'ledger' && <LedgerList items={data.ledger} />}
            {tab === 'footprints' && <FootprintList items={data.footprints} hideUser />}
            {tab === 'deposits' &&
              (data.deposits.length === 0 ? (
                <Empty>No deposits.</Empty>
              ) : (
                <ul className="divide-y divide-slate-800">
                  {data.deposits.map((d) => (
                    <li key={d.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                      <span className="min-w-0">
                        <span className="block font-semibold text-white">
                          {tk(d.amount)} · {d.method}
                        </span>
                        <span className="block truncate font-mono text-xs text-slate-500">
                          {d.trxId} · {when(d.createdAt)}
                        </span>
                      </span>
                      <Badge tone={d.status === 'approved' ? 'green' : d.status === 'pending' ? 'amber' : 'red'}>
                        {d.status === 'approved' ? `Credited ${tk(d.credited)}` : d.status}
                      </Badge>
                    </li>
                  ))}
                </ul>
              ))}
            {tab === 'withdrawals' &&
              (data.withdrawals.length === 0 ? (
                <Empty>No withdrawals.</Empty>
              ) : (
                <ul className="divide-y divide-slate-800">
                  {data.withdrawals.map((w) => (
                    <li key={w.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                      <span className="min-w-0">
                        <span className="block font-semibold text-white">
                          {tk(w.amount)} · {w.method}
                        </span>
                        <span className="block truncate font-mono text-xs text-slate-500">
                          {w.account} · {when(w.createdAt)}
                        </span>
                      </span>
                      <Badge tone={w.status === 'paid' ? 'green' : w.status === 'pending' ? 'amber' : w.status === 'task' ? 'blue' : 'red'}>{w.status === 'paid' ? `Paid ${w.payoutTrx}` : w.status === 'task' ? 'Task set' : w.status}</Badge>
                    </li>
                  ))}
                </ul>
              ))}
            {tab === 'links' && (
              <div className="divide-y divide-slate-800">
                <div className="p-4">
                  <p className="mb-2 text-xs font-medium text-slate-400">Other accounts on IP {u.lastIp}</p>
                  {data.sameIp.length === 0 ? (
                    <p className="text-sm text-slate-500">None</p>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {data.sameIp.map((o) => (
                        <button key={o.userId} onClick={() => onUser(o.userId)} className="rounded-lg border border-amber-500/40 px-2.5 py-1 text-sm text-amber-200 hover:bg-amber-500/10">
                          {o.username} {o.status === 'blocked' && '· blocked'}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <div className="p-4">
                  <p className="mb-2 text-xs font-medium text-slate-400">Players who joined with their invite code</p>
                  {data.invited.length === 0 ? (
                    <p className="text-sm text-slate-500">None</p>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {data.invited.map((o) => (
                        <button key={o.userId} onClick={() => onUser(o.userId)} className="rounded-lg border border-slate-700 px-2.5 py-1 text-sm text-slate-200 hover:bg-slate-800">
                          {o.username}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </Card>

          <BlockDialog open={dialog === 'block'} onClose={() => setDialog(null)} user={u} />
          <AdjustDialog open={dialog === 'adjust'} onClose={() => setDialog(null)} user={u} />
          <AgentDialog open={dialog === 'agent'} onClose={() => setDialog(null)} user={u} />
          <NoteDialog open={dialog === 'note'} onClose={() => setDialog(null)} user={u} />
        </div>
      )}
    </Drawer>
  );
};

/** Shared shell for the small action dialogs: submit runs the action and closes on success. */
const ActionDialog: React.FC<{
  open: boolean;
  onClose: () => void;
  title: string;
  submitLabel: string;
  variant?: 'primary' | 'red' | 'green';
  run: (key: string) => Promise<unknown>;
  disabled?: boolean;
  children: React.ReactNode;
}> = ({ open, onClose, title, submitLabel, variant = 'primary', run, disabled, children }) => {
  const act = useAction();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setError(null), [open]);
  return (
    <Dialog open={open} onClose={onClose} title={title}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          const err = await act(run);
          setBusy(false);
          if (err) setError(err);
          else onClose();
        }}
        className="space-y-3"
      >
        {children}
        {error && <p className="text-sm text-rose-300">{error}</p>}
        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant={variant} busy={busy} disabled={disabled}>
            {submitLabel}
          </Button>
        </div>
      </form>
    </Dialog>
  );
};

const BlockDialog: React.FC<{ open: boolean; onClose: () => void; user: AdminUser }> = ({ open, onClose, user }) => {
  const [reason, setReason] = useState('');
  return (
    <ActionDialog
      open={open}
      onClose={onClose}
      title={`Block ${user.username}`}
      submitLabel="Block account"
      variant="red"
      run={(k) => adminUsersApi.update({ id: user.userId, status: 'blocked', blockReason: reason }, k)}
    >
      <p className="text-sm text-slate-400">They can't bet, deposit or withdraw until you unblock them. Their balance stays in the wallet.</p>
      <Field label="Reason (shown to the player)">
        <input value={reason} onChange={(e) => setReason(e.target.value.slice(0, 140))} placeholder="e.g. Account under review" className={inputCls} />
      </Field>
    </ActionDialog>
  );
};

export const AdjustDialog: React.FC<{
  open: boolean;
  onClose: () => void;
  user: { userId: string; username: string; balance: number };
}> = ({ open, onClose, user }) => {
  const [dir, setDir] = useState<'add' | 'remove'>('add');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  useEffect(() => {
    if (open) {
      setAmount('');
      setNote('');
    }
  }, [open, user.userId]);
  const n = Number(amount);
  return (
    <ActionDialog
      open={open}
      onClose={onClose}
      title={`Adjust ${user.username}'s balance`}
      submitLabel={dir === 'add' ? `Add ${tk(n || 0)}` : `Remove ${tk(n || 0)}`}
      variant={dir === 'add' ? 'green' : 'red'}
      disabled={!(n > 0) || !note.trim()}
      run={(k) => adminUsersApi.adjust({ id: user.userId, amount: dir === 'add' ? n : -n, note }, k)}
    >
      <p className="text-sm text-slate-400">
        Current balance <span className="font-semibold text-amber-300">{tk(user.balance, 2)}</span>. Every adjustment is kept in their wallet history.
      </p>
      <Tabs
        value={dir}
        onChange={setDir}
        items={[
          { id: 'add', label: 'Add money' },
          { id: 'remove', label: 'Remove money' },
        ]}
      />
      <Field label="Amount (৳)">
        <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, '').slice(0, 9))} className={inputCls} />
      </Field>
      <Field label="Reason (required)">
        <input value={note} onChange={(e) => setNote(e.target.value.slice(0, 140))} placeholder="e.g. Deposit made outside the app" className={inputCls} />
      </Field>
    </ActionDialog>
  );
};

const AgentDialog: React.FC<{ open: boolean; onClose: () => void; user: AdminUser }> = ({ open, onClose, user }) => {
  const [rate, setRate] = useState(String(user.agentRate || 75));
  useEffect(() => setRate(String(user.agentRate || 75)), [open, user.agentRate]);
  const isAgent = user.role === 'agent';
  return (
    <ActionDialog
      open={open}
      onClose={onClose}
      title={isAgent ? `Agent settings · ${user.username}` : `Make ${user.username} an agent`}
      submitLabel={isAgent ? 'Save' : 'Make agent'}
      run={(k) => adminUsersApi.update({ id: user.userId, role: 'agent', agentRate: Number(rate) }, k)}
      disabled={!(rate !== '' && Number(rate) >= 0 && Number(rate) <= 100)}
    >
      <p className="text-sm text-slate-400">
        Agents earn a share of the net loss (stakes minus winnings) of players who joined with their invite code or domain, and of the players those
        players invite. Commission builds up until you pay it from the Agents page, where you can also give the agent a login and a domain.
      </p>
      <Field label="Commission (% of their players' net loss, 0–100)">
        <input inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value.replace(/[^\d.]/g, '').slice(0, 5))} className={inputCls} />
      </Field>
    </ActionDialog>
  );
};

const NoteDialog: React.FC<{ open: boolean; onClose: () => void; user: AdminUser }> = ({ open, onClose, user }) => {
  const [note, setNote] = useState(user.note);
  useEffect(() => setNote(user.note), [open, user.note]);
  return (
    <ActionDialog open={open} onClose={onClose} title="Admin note" submitLabel="Save note" run={(k) => adminUsersApi.update({ id: user.userId, note }, k)}>
      <Field label="Only admins see this">
        <textarea value={note} onChange={(e) => setNote(e.target.value.slice(0, 500))} rows={4} className={`${inputCls} h-auto py-2`} />
      </Field>
    </ActionDialog>
  );
};

