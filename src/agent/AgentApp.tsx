import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import QRCode from 'qrcode';
import {
  ArrowDownToLine,
  ArrowLeftRight,
  ArrowUpFromLine,
  ArrowUpRight,
  BadgePercent,
  CheckCircle2,
  Copy,
  Gamepad2,
  Globe,
  HandCoins,
  History,
  KeyRound,
  LayoutDashboard,
  Loader2,
  LogOut,
  Menu,
  QrCode,
  Search,
  Share2,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import {
  ago,
  Badge,
  Button,
  Card,
  Dialog,
  Empty,
  ErrorNote,
  Field,
  inputCls,
  Loading,
  PageHeader,
  RefreshButton,
  Stat,
  Tabs,
  tk,
  when,
} from '../admin/ui';
import { FootprintList, LedgerList } from '../admin/pages/FootprintsPage';
import { UnifiedControlLogin } from '../components/UnifiedControlLogin';
import {
  agentApi,
  AgentApiError,
  agentInviteLink,
  agentToken,
  type AgentDashboard,
  type AgentGameHistoryData,
  type AgentNetworkHistoryData,
  type AgentPlayer,
  type AgentTransactionsData,
  type WithdrawMethod,
} from './client';
import { AgentPlayerDrawer, BetResultBadge, digitColor } from './AgentPlayerDrawer';

type AgentSection = 'overview' | 'players' | 'cashier' | 'games' | 'history' | 'wallet' | 'invites';

const METHODS: WithdrawMethod[] = ['bKash', 'Nagad', 'USDT'];
const STATUS_TONE = { pending: 'amber', paid: 'green', rejected: 'red', task: 'blue' } as const;
const COUNTRY_CODES = ['+880', '+91', '+92', '+977', '+94', '+971', '+966', '+44', '+1'];
const INTERVAL_LABEL: Record<number, string> = { 30: '30s', 60: '1m', 180: '3m', 300: '5m' };

const AGENT_NAV: { id: AgentSection; label: string; icon: React.ReactNode }[] = [
  { id: 'overview', label: 'Dashboard', icon: <LayoutDashboard className="h-5 w-5" /> },
  { id: 'players', label: 'Players & Register', icon: <Users className="h-5 w-5" /> },
  { id: 'cashier', label: 'Deposits & Withdrawals', icon: <ArrowLeftRight className="h-5 w-5" /> },
  { id: 'games', label: 'Player Game History', icon: <Gamepad2 className="h-5 w-5" /> },
  { id: 'history', label: 'All History & Logs', icon: <History className="h-5 w-5" /> },
  { id: 'wallet', label: 'My Wallet & Payout', icon: <Wallet className="h-5 w-5" /> },
  { id: 'invites', label: 'Invite Links & Security', icon: <Share2 className="h-5 w-5" /> },
];

const CopyRow: React.FC<{ label: string; value: string; icon: React.ReactNode }> = ({ label, value, icon }) => {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      window.prompt(label, value);
    }
  };
  return (
    <div className="flex items-center gap-2 rounded-lg bg-slate-950/60 p-2.5">
      <span className="text-slate-500">{icon}</span>
      <div className="min-w-0 flex-1">
        <p className="text-[10px] text-slate-500">{label}</p>
        <p className="truncate text-sm text-slate-100">{value}</p>
      </div>
      <Button size="sm" onClick={copy}>
        <Copy className="h-3.5 w-3.5" /> {copied ? 'Copied' : 'Copy'}
      </Button>
    </div>
  );
};

/* ------------------------------------------------------------------ Register Player Dialog */

const RegisterPlayerDialog: React.FC<{
  open: boolean;
  onClose: () => void;
  token: string;
  onCreated: (d: AgentDashboard) => void;
}> = ({ open, onClose, token, onCreated }) => {
  const [method, setMethod] = useState<'phone' | 'email'>('phone');
  const [countryCode, setCountryCode] = useState('+880');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<{ username: string; identifier: string; password: string; inviteCode: string } | null>(null);

  useEffect(() => {
    if (open) {
      setError(null);
      setCreated(null);
      setPhone('');
      setEmail('');
      setUsername('');
      setPassword('');
      setNote('');
    }
  }, [open]);

  if (!open) return null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await agentApi.registerPlayer(token, {
        method,
        countryCode,
        phone: phone.trim(),
        email: email.trim(),
        username: username.trim(),
        password,
        note: note.trim() || undefined,
      });
      onCreated(res.dashboard);
      setCreated({
        username: res.createdPlayer.username,
        identifier: res.createdPlayer.identifier,
        password,
        inviteCode: res.createdPlayer.inviteCode,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not register player');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} title={created ? 'Player Registered' : 'Register New Player'}>
      {created ? (
        <div className="space-y-3">
          <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-200">
            <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-400" />
            <span>
              <b>{created.username}</b> can now log in on the site from any device!
            </span>
          </div>
          <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-sm">
            <p className="flex justify-between">
              <span className="text-slate-400">Login ID:</span>
              <span className="font-mono font-semibold text-white">{created.identifier}</span>
            </p>
            <p className="flex justify-between">
              <span className="text-slate-400">Password:</span>
              <span className="font-mono font-semibold text-amber-300">{created.password}</span>
            </p>
            <p className="flex justify-between">
              <span className="text-slate-400">Invite code:</span>
              <span className="font-mono text-slate-200">{created.inviteCode}</span>
            </p>
          </div>
          <div className="flex justify-end gap-2">
            <Button
              onClick={() => {
                navigator.clipboard?.writeText(`Login: ${created.identifier}\nPassword: ${created.password}`).catch(() => {});
              }}
            >
              <Copy className="h-4 w-4" /> Copy credentials
            </Button>
            <Button variant="primary" onClick={onClose}>
              Done
            </Button>
          </div>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-3">
          <Tabs
            value={method}
            onChange={setMethod}
            items={[
              { id: 'phone', label: 'Phone number' },
              { id: 'email', label: 'Email' },
            ]}
          />
          {method === 'phone' ? (
            <Field label="Phone number">
              <div className="flex gap-2">
                <select value={countryCode} onChange={(e) => setCountryCode(e.target.value)} className={`${inputCls} w-28 shrink-0`}>
                  {COUNTRY_CODES.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
                <input
                  required
                  type="tel"
                  inputMode="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').slice(0, 15))}
                  placeholder="01XXXXXXXXX"
                  className={inputCls}
                />
              </div>
            </Field>
          ) : (
            <Field label="Email address">
              <input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="player@example.com" className={inputCls} />
            </Field>
          )}
          <Field label="Player username">
            <input required minLength={2} maxLength={24} value={username} onChange={(e) => setUsername(e.target.value)} placeholder="e.g. Rahim01" className={inputCls} />
          </Field>
          <Field label="Password (6–64 characters)">
            <input required minLength={6} maxLength={64} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Set player password" className={inputCls} />
          </Field>
          <Field label="Note (optional)">
            <input value={note} onChange={(e) => setNote(e.target.value.slice(0, 200))} placeholder="VIP / player note" className={inputCls} />
          </Field>
          {error && <p className="text-sm text-rose-300">{error}</p>}
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" busy={busy}>
              <UserPlus className="h-4 w-4" /> Register player
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
};

/* ------------------------------------------------------------------ Overview Section */

const OverviewSection: React.FC<{
  data: AgentDashboard;
  onGo: (s: AgentSection) => void;
  onRegister: () => void;
  onPlayer: (id: string) => void;
}> = ({ data, onGo, onRegister, onPlayer }) => {
  const { agent, totals } = data;
  return (
    <div className="space-y-5">
      <PageHeader
        title={`Agent Panel · ${agent.username}`}
        sub={`${agent.email} · ${agent.rate}% of players' net loss`}
        actions={
          <>
            <Button variant="primary" onClick={onRegister}>
              <UserPlus className="h-4 w-4" /> Register player
            </Button>
            <Button onClick={() => onGo('wallet')}>
              <ArrowUpRight className="h-4 w-4" /> Request Payout to Admin
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label="My Players"
          value={totals.players.toLocaleString()}
          sub={`${totals.activePlayers} active · ${totals.blockedPlayers} blocked`}
          icon={<Users className="h-4 w-4" />}
          tone="violet"
          onClick={() => onGo('players')}
        />
        <Stat
          label="Agent Wallet"
          value={tk(data.balance, 2)}
          sub={`Available payout: ${tk(data.balance + Math.max(0, totals.due), 2)}`}
          icon={<Wallet className="h-4 w-4" />}
          tone="green"
          onClick={() => onGo('wallet')}
        />
        <Stat
          label="Your Commission (Overall)"
          value={tk(totals.commissionEarned ?? totals.due + totals.paid, 2)}
          sub={`Due: ${tk(totals.due, 2)} · Paid: ${tk(totals.paid, 2)}`}
          icon={<HandCoins className="h-4 w-4" />}
          tone="amber"
          onClick={() => onGo('wallet')}
        />
        <Stat
          label="Players' Net Loss (Overall)"
          value={tk(totals.loss)}
          sub={`Admin share: ${tk(totals.adminProfit ?? totals.loss - (totals.due + totals.paid), 2)} · Vol: ${tk(totals.volume)}`}
          icon={<BadgePercent className="h-4 w-4" />}
          tone="blue"
          onClick={() => onGo('games')}
        />
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label="Deposits Today"
          value={tk(totals.depositedToday)}
          sub={`All-time: ${tk(totals.depositedTotal)}`}
          icon={<ArrowDownToLine className="h-4 w-4" />}
          tone="green"
          onClick={() => onGo('cashier')}
        />
        <Stat
          label="Withdrawals Today"
          value={tk(totals.withdrawnToday)}
          sub={`All-time: ${tk(totals.withdrawnTotal)}`}
          icon={<ArrowUpFromLine className="h-4 w-4" />}
          tone="red"
          onClick={() => onGo('cashier')}
        />
        <Stat
          label="Pending Deposits"
          value={totals.pendingDeposits}
          sub="Player deposit requests"
          icon={<ArrowDownToLine className="h-4 w-4" />}
          tone="amber"
          onClick={() => onGo('cashier')}
        />
        <Stat
          label="Pending Withdrawals"
          value={totals.pendingWithdrawals}
          sub="Player payout requests"
          icon={<ArrowUpFromLine className="h-4 w-4" />}
          tone="slate"
          onClick={() => onGo('cashier')}
        />
      </div>

      {totals.due < 0 && (
        <p className="rounded-xl border border-slate-800 bg-slate-900/70 p-3 text-sm text-slate-400">
          Your players are currently ahead, so commission is below zero. It goes back up as their losses cover it, before anything new is due.
        </p>
      )}

      <Card title="Share & Grow Your Network">
        <div className="space-y-2">
          {data.code ? (
            <>
              {agent.domain && (
                <CopyRow label="Your custom domain (all sign-ups belong to you)" value={`https://${agent.domain}`} icon={<Globe className="h-4 w-4" />} />
              )}
              <CopyRow label="Player Invite Link" value={agentInviteLink(data.code, agent.domain)} icon={<Copy className="h-4 w-4" />} />
              <CopyRow label="Invite Code" value={data.code} icon={<BadgePercent className="h-4 w-4" />} />
            </>
          ) : (
            <Empty>Your invite code isn&apos;t ready yet. Ask your admin.</Empty>
          )}
        </div>
      </Card>

      <Card
        title="Recent Player Activity"
        actions={
          <button type="button" onClick={() => onGo('history')} className="text-xs font-semibold text-amber-300 hover:underline">
            View all history →
          </button>
        }
        pad={false}
      >
        <FootprintList items={data.recentActivity} compact onUser={onPlayer} />
      </Card>
    </div>
  );
};

/* ------------------------------------------------------------------ Players Section */

const PlayersSection: React.FC<{
  data: AgentDashboard;
  onRegister: () => void;
  onPlayer: (id: string) => void;
}> = ({ data, onRegister, onPlayer }) => {
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<'all' | 'active' | 'blocked'>('all');

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return data.players
      .filter((p) => filter === 'all' || p.status === filter)
      .filter((p) => !needle || [p.username, p.contact, p.userId, p.lastIp, p.via ?? ''].some((v) => v.toLowerCase().includes(needle)));
  }, [data.players, q, filter]);

  return (
    <div className="space-y-4">
      <PageHeader
        title={`Players (${data.totals.players})`}
        sub="Register new players directly or inspect any player's full history, deposits, withdrawals & bets"
        actions={
          <Button variant="primary" onClick={onRegister}>
            <UserPlus className="h-4 w-4" /> Register player
          </Button>
        }
      />

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <label className="relative flex-1 sm:max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search username, contact, UID or IP" className={`${inputCls} pl-9`} />
        </label>
        <Tabs
          value={filter}
          onChange={setFilter}
          items={[
            { id: 'all', label: `All (${data.players.length})` },
            { id: 'active', label: `Active (${data.totals.activePlayers})` },
            { id: 'blocked', label: `Blocked (${data.totals.blockedPlayers})` },
          ]}
        />
      </div>

      {rows.length === 0 ? (
        <Card>
          <Empty>{q ? 'No matching players.' : 'No players yet. Click "Register player" or share your invite link.'}</Empty>
        </Card>
      ) : (
        <Card pad={false}>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-left text-sm">
              <thead className="border-b border-slate-800 text-xs text-slate-500">
                <tr>
                  <th className="px-4 py-3 font-medium">Player</th>
                  <th className="px-3 py-3 font-medium">Status</th>
                  <th className="px-3 py-3 text-right font-medium">Balance</th>
                  <th className="px-3 py-3 text-right font-medium">Deposited</th>
                  <th className="px-3 py-3 text-right font-medium">Withdrawn</th>
                  <th className="px-3 py-3 text-right font-medium">Bets / Staked</th>
                  <th className="px-3 py-3 text-right font-medium">Net loss</th>
                  <th className="px-4 py-3 font-medium">Last seen</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {rows.map((p: AgentPlayer) => (
                  <tr key={p.userId} onClick={() => onPlayer(p.userId)} className="cursor-pointer hover:bg-slate-800/40">
                    <td className="px-4 py-2.5">
                      <p className="font-semibold text-white">{p.username}</p>
                      <p className="text-xs text-slate-500">
                        {p.contact || p.userId}
                        {p.via && ` · via ${p.via}`}
                      </p>
                    </td>
                    <td className="px-3 py-2.5">
                      <Badge tone={p.status === 'blocked' ? 'red' : 'green'}>{p.status}</Badge>
                    </td>
                    <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-amber-300">{tk(p.balance, 2)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-emerald-300">{tk(p.deposited)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-rose-300">{tk(p.withdrawn)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-slate-300">
                      {p.bets.toLocaleString()} · {tk(p.staked)}
                    </td>
                    <td className={`px-3 py-2.5 text-right font-semibold tabular-nums ${p.loss >= 0 ? 'text-emerald-300' : 'text-rose-300'}`}>{tk(p.loss)}</td>
                    <td className="px-4 py-2.5 text-xs text-slate-400">
                      {ago(p.lastSeenAt)}
                      <span className="block font-mono text-[11px] text-slate-500">{p.lastIp}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
};

/* ------------------------------------------------------------------ Player Deposits & Withdrawals History */

const TransactionsSection: React.FC<{
  token: string;
  onPlayer: (id: string) => void;
}> = ({ token, onPlayer }) => {
  const [txData, setTxData] = useState<AgentTransactionsData | null>(null);
  const [txLoading, setTxLoading] = useState(false);
  const [txError, setTxError] = useState<string | null>(null);
  const [tab, setTab] = useState<'deposits' | 'withdrawals'>('deposits');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'done'>('all');
  const [q, setQ] = useState('');

  const loadTx = useCallback(async () => {
    setTxLoading(true);
    try {
      setTxData(await agentApi.transactions(token));
      setTxError(null);
    } catch (err) {
      setTxError(err instanceof Error ? err.message : 'Could not load transactions');
    } finally {
      setTxLoading(false);
    }
  }, [token]);

  useEffect(() => {
    loadTx();
  }, [loadTx]);

  const deposits = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (txData?.deposits ?? [])
      .filter((d) => statusFilter === 'all' || (statusFilter === 'pending' ? d.status === 'pending' : d.status !== 'pending'))
      .filter((d) => !needle || [d.username, d.trxId, d.sender, d.method].some((v) => v?.toLowerCase().includes(needle)));
  }, [txData, statusFilter, q]);

  const withdrawals = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (txData?.withdrawals ?? [])
      .filter((w) => statusFilter === 'all' || (statusFilter === 'pending' ? w.status === 'pending' : w.status !== 'pending'))
      .filter((w) => !needle || [w.username, w.account, w.payoutTrx, w.method].some((v) => v?.toLowerCase().includes(needle)));
  }, [txData, statusFilter, q]);

  return (
    <div className="space-y-4">
      <PageHeader
        title="Player Deposits & Withdrawals"
        sub="Full deposit & withdrawal history for players in your network (only admins can adjust or approve balances)"
        actions={<RefreshButton loading={txLoading} onClick={loadTx} />}
      />

      {txError && <ErrorNote>{txError}</ErrorNote>}

      {txData && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="Pending Deposits" value={txData.totals.depositPending} icon={<ArrowDownToLine className="h-4 w-4" />} tone="amber" />
          <Stat label="Approved Deposits" value={tk(txData.totals.depositApprovedAmount)} icon={<CheckCircle2 className="h-4 w-4" />} tone="green" />
          <Stat label="Pending Withdrawals" value={txData.totals.withdrawPending} icon={<ArrowUpFromLine className="h-4 w-4" />} tone="red" />
          <Stat label="Paid Withdrawals" value={tk(txData.totals.withdrawPaidAmount)} icon={<HandCoins className="h-4 w-4" />} tone="blue" />
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2">
          <Tabs
            value={tab}
            onChange={setTab}
            items={[
              { id: 'deposits', label: `Deposits (${txData?.deposits.length ?? 0})` },
              { id: 'withdrawals', label: `Withdrawals (${txData?.withdrawals.length ?? 0})` },
            ]}
          />
          <Tabs
            value={statusFilter}
            onChange={setStatusFilter}
            items={[
              { id: 'all', label: 'All' },
              { id: 'pending', label: 'Pending' },
              { id: 'done', label: 'Completed' },
            ]}
          />
        </div>
        <label className="relative w-full sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search player, TrxID or account" className={`${inputCls} pl-9`} />
        </label>
      </div>

      {!txData ? (
        !txError && <Loading />
      ) : tab === 'deposits' ? (
        <Card pad={false}>
          {deposits.length === 0 ? (
            <Empty>No player deposits match.</Empty>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[740px] text-left text-sm">
                <thead className="border-b border-slate-800 text-xs text-slate-500">
                  <tr>
                    <th className="px-4 py-3 font-medium">Player</th>
                    <th className="px-3 py-3 font-medium">Method / Sender</th>
                    <th className="px-3 py-3 font-medium">TrxID</th>
                    <th className="px-3 py-3 text-right font-medium">Amount</th>
                    <th className="px-3 py-3 font-medium">Status</th>
                    <th className="px-4 py-3 font-medium">Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {deposits.map((d) => (
                    <tr key={d.id} className="hover:bg-slate-800/30">
                      <td className="px-4 py-2.5">
                        <button onClick={() => onPlayer(d.userId)} className="font-semibold text-white hover:text-amber-300">
                          {d.username}
                        </button>
                      </td>
                      <td className="px-3 py-2.5 text-xs text-slate-300">
                        {d.method} · <span className="font-mono text-slate-400">{d.sender || '—'}</span>
                      </td>
                      <td className="px-3 py-2.5 font-mono text-xs text-amber-300">{d.trxId}</td>
                      <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-emerald-300">{tk(d.amount)}</td>
                      <td className="px-3 py-2.5">
                        <Badge tone={d.status === 'approved' ? 'green' : d.status === 'pending' ? 'amber' : 'red'}>
                          {d.status === 'approved' ? `Credited ${tk(d.credited)}` : d.status}
                        </Badge>
                      </td>
                      <td className="px-4 py-2.5 text-xs text-slate-400">{when(d.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      ) : (
        <Card pad={false}>
          {withdrawals.length === 0 ? (
            <Empty>No player withdrawals match.</Empty>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[740px] text-left text-sm">
                <thead className="border-b border-slate-800 text-xs text-slate-500">
                  <tr>
                    <th className="px-4 py-3 font-medium">Player</th>
                    <th className="px-3 py-3 font-medium">Method / Account</th>
                    <th className="px-3 py-3 font-medium">Payout TrxID</th>
                    <th className="px-3 py-3 text-right font-medium">Amount</th>
                    <th className="px-3 py-3 font-medium">Status</th>
                    <th className="px-4 py-3 font-medium">Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {withdrawals.map((w) => (
                    <tr key={w.id} className="hover:bg-slate-800/30">
                      <td className="px-4 py-2.5">
                        <button onClick={() => onPlayer(w.userId)} className="font-semibold text-white hover:text-amber-300">
                          {w.username}
                        </button>
                      </td>
                      <td className="px-3 py-2.5 text-xs text-slate-300">
                        {w.method} · <span className="font-mono text-slate-400">{w.account}</span>
                      </td>
                      <td className="px-3 py-2.5 font-mono text-xs text-slate-300">{w.payoutTrx || '—'}</td>
                      <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-rose-300">{tk(w.amount)}</td>
                      <td className="px-3 py-2.5">
                        <Badge tone={STATUS_TONE[w.status]}>{w.status}</Badge>
                      </td>
                      <td className="px-4 py-2.5 text-xs text-slate-400">{when(w.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}
    </div>
  );
};

/* ------------------------------------------------------------------ Game Play History */

const GameHistorySection: React.FC<{
  data: AgentDashboard;
  token: string;
  onPlayer: (id: string) => void;
}> = ({ data, token, onPlayer }) => {
  const [gameData, setGameData] = useState<AgentGameHistoryData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [playerId, setPlayerId] = useState('');
  const [interval, setIntervalFilter] = useState<string>('');
  const [outcome, setOutcome] = useState<'all' | 'won' | 'lost' | 'pending'>('all');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setGameData(
        await agentApi.gameHistory(token, {
          ...(playerId ? { playerId } : {}),
          ...(interval ? { interval: Number(interval) } : {}),
        })
      );
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load game history');
    } finally {
      setLoading(false);
    }
  }, [token, playerId, interval]);

  useEffect(() => {
    load();
  }, [load]);

  const rows = useMemo(() => (gameData?.bets ?? []).filter((b) => outcome === 'all' || b.status === outcome), [gameData, outcome]);

  return (
    <div className="space-y-4">
      <PageHeader
        title="User Game Play History"
        sub="Every WinGo bet placed by your players with drawn digits, payouts & net P/L"
        actions={<RefreshButton loading={loading} onClick={load} />}
      />

      {error && <ErrorNote>{error}</ErrorNote>}

      {gameData && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="Bets Shown" value={gameData.summary.count.toLocaleString()} icon={<Gamepad2 className="h-4 w-4" />} tone="violet" />
          <Stat label="Total Staked" value={tk(gameData.summary.totalStaked, 2)} icon={<HandCoins className="h-4 w-4" />} tone="blue" />
          <Stat label="Total Payout" value={tk(gameData.summary.totalPayout, 2)} icon={<ArrowUpRight className="h-4 w-4" />} tone="amber" />
          <Stat
            label="House Net (Staked - Paid)"
            value={tk(gameData.summary.houseNet, 2)}
            icon={<BadgePercent className="h-4 w-4" />}
            tone={gameData.summary.houseNet >= 0 ? 'green' : 'red'}
          />
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <select value={playerId} onChange={(e) => setPlayerId(e.target.value)} className={`${inputCls} w-auto min-w-[180px]`}>
          <option value="">All my players</option>
          {data.players.map((p) => (
            <option key={p.userId} value={p.userId}>
              {p.username}
            </option>
          ))}
        </select>
        <select value={interval} onChange={(e) => setIntervalFilter(e.target.value)} className={`${inputCls} w-auto`}>
          <option value="">All intervals</option>
          <option value="30">30 seconds</option>
          <option value="60">1 minute</option>
          <option value="180">3 minutes</option>
          <option value="300">5 minutes</option>
        </select>
        <Tabs
          value={outcome}
          onChange={setOutcome}
          items={[
            { id: 'all', label: 'All' },
            { id: 'won', label: 'Won' },
            { id: 'lost', label: 'Lost' },
            { id: 'pending', label: 'Pending' },
          ]}
        />
      </div>

      {!gameData ? (
        !error && <Loading />
      ) : rows.length === 0 ? (
        <Card>
          <Empty>No game bets found for these filters.</Empty>
        </Card>
      ) : (
        <Card pad={false}>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-left text-sm">
              <thead className="border-b border-slate-800 text-xs text-slate-500">
                <tr>
                  <th className="px-4 py-3 font-medium">Player</th>
                  <th className="px-3 py-3 font-medium">Round / Table</th>
                  <th className="px-3 py-3 font-medium">Pick</th>
                  <th className="px-3 py-3 text-right font-medium">Stake</th>
                  <th className="px-3 py-3 font-medium">Result</th>
                  <th className="px-3 py-3 text-right font-medium">Payout</th>
                  <th className="px-3 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {rows.map((b) => (
                  <tr key={b.id} className="hover:bg-slate-800/30">
                    <td className="px-4 py-2.5">
                      <button onClick={() => onPlayer(b.userId)} className="font-semibold text-white hover:text-amber-300">
                        {b.username}
                      </button>
                    </td>
                    <td className="px-3 py-2.5 text-xs text-slate-300">
                      <span className="font-semibold">{INTERVAL_LABEL[b.interval] ?? `${b.interval}s`}</span>
                      <span className="block font-mono text-[11px] text-slate-500">{b.roundId}</span>
                    </td>
                    <td className="px-3 py-2.5 font-semibold text-amber-300">{b.choice}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-white">{tk(b.amount)}</td>
                    <td className="px-3 py-2.5 text-xs text-slate-300">
                      {b.digit !== null ? (
                        <span>
                          <b>{b.digit}</b> · {b.digit >= 5 ? 'BIG' : 'SMALL'} ({digitColor(b.digit)})
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-emerald-300">{b.payout > 0 ? tk(b.payout, 2) : '—'}</td>
                    <td className="px-3 py-2.5">
                      <BetResultBadge bet={b} />
                    </td>
                    <td className="px-4 py-2.5 text-xs text-slate-400">{when(b.at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
};

/* ------------------------------------------------------------------ All History & Footprints */

const HistorySection: React.FC<{ token: string; onPlayer: (id: string) => void }> = ({ token, onPlayer }) => {
  const [hist, setHist] = useState<AgentNetworkHistoryData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<'footprints' | 'ledger'>('footprints');
  const [q, setQ] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setHist(await agentApi.history(token));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load history');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  const footprints = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (hist?.footprints ?? []).filter(
      (f) => !needle || [f.username, f.type, f.detail, f.ip].some((v) => v?.toLowerCase().includes(needle))
    );
  }, [hist, q]);

  const ledger = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (hist?.ledger ?? []).filter((l) => !needle || [l.type, l.note ?? '', l.ref ?? ''].some((v) => v.toLowerCase().includes(needle)));
  }, [hist, q]);

  return (
    <div className="space-y-4">
      <PageHeader
        title="All History & Audit Logs"
        sub="Complete activity trail across your players and your agent wallet ledger"
        actions={<RefreshButton loading={loading} onClick={load} />}
      />
      {error && <ErrorNote>{error}</ErrorNote>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Tabs
          value={tab}
          onChange={setTab}
          items={[
            { id: 'footprints', label: `Player Activity (${footprints.length})` },
            { id: 'ledger', label: `Agent Wallet Ledger (${ledger.length})` },
          ]}
        />
        <label className="relative w-full sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter history..." className={`${inputCls} pl-9`} />
        </label>
      </div>
      {!hist ? (
        !error && <Loading />
      ) : (
        <Card pad={false}>
          {tab === 'footprints' ? <FootprintList items={footprints} onUser={onPlayer} /> : <LedgerList items={ledger} />}
        </Card>
      )}
    </div>
  );
};

/* ------------------------------------------------------------------ Agent Wallet & Payout */

const WalletSection: React.FC<{ data: AgentDashboard; token: string; onDone: (d: AgentDashboard) => void }> = ({ data, token, onDone }) => {
  const [method, setMethod] = useState<WithdrawMethod>('bKash');
  const [account, setAccount] = useState('');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const { min, max } = data.withdrawLimits;
  const mobile = method !== 'USDT';
  const availablePayout = Math.round((data.balance + Math.max(0, data.totals.due)) * 100) / 100;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const n = Number(amount);
    if (!Number.isInteger(n) || n < min || n > max) return setError(`Enter a whole amount between ${tk(min)} and ${tk(max)}`);
    if (n > availablePayout) return setError(`Available payout balance (wallet + commission due) is ${tk(availablePayout, 2)}`);
    if (!window.confirm(`Send payout request of ${tk(n)} to Admin (${method} ${account.trim()})?`)) return;
    setBusy(true);
    setError(null);
    setSent(null);
    try {
      onDone(await agentApi.withdraw(token, { method, account: account.trim(), amount: n, note: note.trim() || undefined }));
      setAmount('');
      setNote('');
      setSent(`Payout request for ${tk(n)} sent to Admin. You will be paid once Admin verifies and enters the TrxID.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send payout request');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader title="My Wallet & Admin Payouts" sub="Send commission payout requests directly to Admin (bKash, Nagad or USDT)" />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Available to Payout" value={tk(availablePayout, 2)} sub="Wallet + Commission due" icon={<Wallet className="h-4 w-4" />} tone="green" />
        <Stat label="Wallet Balance" value={tk(data.balance, 2)} icon={<Wallet className="h-4 w-4" />} tone="blue" />
        <Stat label="Commission Due" value={tk(data.totals.due, 2)} sub={`${data.agent.rate}% of user net losses`} icon={<HandCoins className="h-4 w-4" />} tone="amber" />
        <Stat label="Commission Earned (All-Time)" value={tk(data.totals.commissionEarned ?? data.totals.due + data.totals.paid, 2)} sub={`${tk(data.totals.paid, 2)} paid`} icon={<CheckCircle2 className="h-4 w-4" />} tone="violet" />
      </div>

      <Card title="Send Payout Request to Admin">
        <form onSubmit={submit} className="grid gap-3 sm:grid-cols-[auto_1fr_10rem_1fr_auto] sm:items-end">
          <Field label="Method">
            <select value={method} onChange={(e) => setMethod(e.target.value as WithdrawMethod)} className={inputCls}>
              {METHODS.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
          </Field>
          <Field label={mobile ? `${method} number` : 'USDT wallet address'}>
            <input
              required
              value={account}
              onChange={(e) => setAccount(e.target.value)}
              inputMode={mobile ? 'numeric' : 'text'}
              placeholder={mobile ? '01XXXXXXXXX' : 'Wallet address'}
              className={inputCls}
            />
          </Field>
          <Field label={`Amount (${tk(min)}–${tk(max)})`}>
            <input required inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, '').slice(0, 7))} className={inputCls} />
          </Field>
          <Field label="Note (optional)">
            <input value={note} onChange={(e) => setNote(e.target.value.slice(0, 120))} placeholder="Payout note" className={inputCls} />
          </Field>
          <Button type="submit" variant="primary" busy={busy} disabled={availablePayout < min}>
            <ArrowUpRight className="h-4 w-4" /> Send to Admin
          </Button>
        </form>
        <p className="mt-2 text-xs text-slate-500">
          Your commission tracks overall user net losses ({data.agent.rate}%). Sending a payout request places it directly in Admin&apos;s payout queue.
        </p>
        {error && (
          <p role="alert" className="mt-2 text-sm text-rose-300">
            {error}
          </p>
        )}
        {sent && <p className="mt-2 text-sm text-emerald-300">{sent}</p>}
      </Card>

      <Card title={`Payout Requests Sent to Admin (${data.withdrawals.length})`} pad={false}>
        {data.withdrawals.length === 0 ? (
          <Empty>No payout requests sent yet.</Empty>
        ) : (
          <ul className="divide-y divide-slate-800 text-sm">
            {data.withdrawals.map((w) => (
              <li key={w.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                <span className="min-w-0 text-slate-300">
                  <b>{tk(w.amount)}</b> · {w.method} {w.account}
                  {w.payoutTrx && <span className="block font-mono text-[11px] text-slate-500">TrxID {w.payoutTrx}</span>}
                  {w.status === 'rejected' && <span className="block text-[11px] text-slate-500">Returned to wallet{w.note ? `: ${w.note}` : ''}</span>}
                </span>
                <span className="flex shrink-0 items-center gap-2 text-xs text-slate-500">
                  {ago(w.createdAt)} <Badge tone={STATUS_TONE[w.status]}>{w.status === 'pending' ? 'Pending Admin' : w.status}</Badge>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title="Wallet Ledger" pad={false}>
        <LedgerList items={data.ledger} />
      </Card>
    </div>
  );
};

/* ------------------------------------------------------------------ Invites & Security */

const InvitesSection: React.FC<{
  data: AgentDashboard;
  token: string;
  onTokenChange: (token: string, d: AgentDashboard) => void;
}> = ({ data, token, onTokenChange }) => {
  const [qrUrl, setQrUrl] = useState<string>('');
  const [currentPw, setCurrentPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [pwErr, setPwErr] = useState<string | null>(null);
  const [pwOk, setPwOk] = useState<string | null>(null);

  const link = data.code ? agentInviteLink(data.code, data.agent.domain) : '';

  useEffect(() => {
    if (!link) return;
    QRCode.toDataURL(link, { width: 200, margin: 1 })
      .then(setQrUrl)
      .catch(() => setQrUrl(''));
  }, [link]);

  const changePw = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setPwErr(null);
    setPwOk(null);
    try {
      const res = await agentApi.changePassword(token, currentPw, newPw);
      onTokenChange(res.token, res.dashboard);
      setCurrentPw('');
      setNewPw('');
      setPwOk('Password updated successfully');
    } catch (err) {
      setPwErr(err instanceof Error ? err.message : 'Could not change password');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader title="Invite Links & Security" sub="Share your invite QR code / domain and manage your agent password" />
      <div className="grid gap-4 lg:grid-cols-[1fr_auto]">
        <Card title="Invite Links & Domain">
          <div className="space-y-2">
            {data.code ? (
              <>
                {data.agent.domain && (
                  <CopyRow label="Your domain: everyone who signs up here is your player" value={`https://${data.agent.domain}`} icon={<Globe className="h-4 w-4" />} />
                )}
                <CopyRow label="Invite link" value={link} icon={<Copy className="h-4 w-4" />} />
                <CopyRow label="Invite code" value={data.code} icon={<BadgePercent className="h-4 w-4" />} />
              </>
            ) : (
              <Empty>Your invite code isn&apos;t ready yet.</Empty>
            )}
            <p className="text-xs text-slate-500">
              Players your players invite belong to you too. You earn {data.agent.rate}% of their net loss.
            </p>
          </div>
        </Card>
        {qrUrl && (
          <Card title="Invite QR Code">
            <div className="flex flex-col items-center gap-2">
              <img src={qrUrl} alt="Agent invite QR code" className="h-40 w-40 rounded-xl bg-white p-2" />
              <span className="flex items-center gap-1 text-xs text-slate-400">
                <QrCode className="h-3.5 w-3.5" /> Scan to register
              </span>
            </div>
          </Card>
        )}
      </div>

      <Card title="Change Agent Password">
        <form onSubmit={changePw} className="grid max-w-xl gap-3 sm:grid-cols-2">
          <Field label="Current password">
            <input required type="password" value={currentPw} onChange={(e) => setCurrentPw(e.target.value)} className={inputCls} />
          </Field>
          <Field label="New password (min 8 chars)">
            <input required minLength={8} type="password" value={newPw} onChange={(e) => setNewPw(e.target.value)} className={inputCls} />
          </Field>
          <div className="sm:col-span-2 flex items-center gap-3">
            <Button type="submit" variant="primary" busy={busy}>
              <KeyRound className="h-4 w-4" /> Update password
            </Button>
            {pwErr && <span className="text-sm text-rose-300">{pwErr}</span>}
            {pwOk && <span className="text-sm text-emerald-300">{pwOk}</span>}
          </div>
        </form>
      </Card>
    </div>
  );
};

/* ------------------------------------------------------------------ Shell */

const AgentShell: React.FC<{
  data: AgentDashboard;
  token: string;
  onData: (d: AgentDashboard) => void;
  onTokenChange: (t: string, d: AgentDashboard) => void;
  onLogout: () => void;
  refreshing: boolean;
  onRefresh: () => void;
}> = ({ data, token, onData, onTokenChange, onLogout, refreshing, onRefresh }) => {
  const [section, setSection] = useState<AgentSection>('overview');
  const [menuOpen, setMenuOpen] = useState(false);
  const [registerOpen, setRegisterOpen] = useState(false);
  const [playerId, setPlayerId] = useState<string | null>(null);

  const navigate = (s: AgentSection) => {
    setSection(s);
    setMenuOpen(false);
    window.scrollTo({ top: 0 });
  };

  const pendingBadge = data.totals.pendingDeposits + data.totals.pendingWithdrawals;

  const sidebar = (
    <div className="flex h-full flex-col">
      <div className="flex h-16 shrink-0 items-center gap-3 border-b border-slate-800 px-5">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-emerald-400 to-teal-600 font-black text-slate-950">
          {data.agent.username.slice(0, 1).toUpperCase()}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-bold text-white">{data.agent.username}</p>
          <p className="truncate text-[11px] text-emerald-300">Agent · {tk(data.balance, 2)}</p>
        </div>
      </div>
      <nav className="min-h-0 flex-1 space-y-1 overflow-y-auto px-3 py-4" aria-label="Agent">
        {AGENT_NAV.map((it) => {
          const on = section === it.id;
          const badge = it.id === 'cashier' ? pendingBadge : 0;
          return (
            <button
              key={it.id}
              onClick={() => navigate(it.id)}
              className={`flex h-11 w-full items-center gap-3 rounded-xl px-3 text-sm font-medium transition-colors ${
                on ? 'bg-emerald-500/15 text-emerald-300' : 'text-slate-300 hover:bg-slate-800/70 hover:text-white'
              }`}
            >
              {it.icon}
              <span className="flex-1 truncate text-left">{it.label}</span>
              {!!badge && (
                <span className="grid h-5 min-w-5 place-items-center rounded-full bg-rose-500 px-1.5 text-[11px] font-bold text-white">
                  {badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>
      <div className="shrink-0 space-y-2 border-t border-slate-800 p-3">
        <div className="flex items-center justify-between rounded-xl bg-slate-950/70 px-3 py-2 text-xs">
          <span className="text-slate-400">Rate</span>
          <Badge tone="blue">{data.agent.rate}% net loss</Badge>
        </div>
        <button onClick={onRefresh} className="flex h-10 w-full items-center gap-3 rounded-xl px-3 text-sm text-slate-300 hover:bg-slate-800/70 hover:text-white">
          <Loader2 className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} /> Refresh data
        </button>
        <button onClick={onLogout} className="flex h-10 w-full items-center gap-3 rounded-xl px-3 text-sm text-slate-400 hover:bg-slate-800/70 hover:text-white">
          <LogOut className="h-4 w-4" /> Sign out
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 border-r border-slate-800 bg-slate-900/95 lg:block">{sidebar}</aside>

      <AnimatePresence>
        {menuOpen && (
          <div className="fixed inset-0 z-50 lg:hidden">
            <motion.div className="absolute inset-0 bg-black/60" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setMenuOpen(false)} />
            <motion.aside
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ type: 'spring', stiffness: 380, damping: 38 }}
              className="absolute inset-y-0 left-0 w-[82%] max-w-72 border-r border-slate-800 bg-slate-900"
            >
              <button onClick={() => setMenuOpen(false)} aria-label="Close menu" className="absolute right-3 top-3.5 grid h-9 w-9 place-items-center rounded-lg text-slate-400 hover:bg-slate-800">
                <X className="h-5 w-5" />
              </button>
              {sidebar}
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      <div className="lg:pl-64">
        <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-slate-800 bg-slate-950/95 px-3 backdrop-blur lg:hidden">
          <button onClick={() => setMenuOpen(true)} aria-label="Open menu" className="relative grid h-10 w-10 place-items-center rounded-lg text-slate-200 hover:bg-slate-800">
            <Menu className="h-6 w-6" />
            {!!pendingBadge && <span className="absolute right-1.5 top-1.5 h-2.5 w-2.5 rounded-full bg-rose-500" />}
          </button>
          <p className="min-w-0 flex-1 truncate font-semibold text-white">{AGENT_NAV.find((n) => n.id === section)?.label}</p>
          <Badge tone="green">{tk(data.balance, 2)}</Badge>
        </header>

        <main className="mx-auto w-full max-w-7xl px-3 py-4 sm:px-6 sm:py-6">
          {section === 'overview' && <OverviewSection data={data} onGo={navigate} onRegister={() => setRegisterOpen(true)} onPlayer={setPlayerId} />}
          {section === 'players' && <PlayersSection data={data} onRegister={() => setRegisterOpen(true)} onPlayer={setPlayerId} />}
          {section === 'cashier' && <TransactionsSection token={token} onPlayer={setPlayerId} />}
          {section === 'games' && <GameHistorySection data={data} token={token} onPlayer={setPlayerId} />}
          {section === 'history' && <HistorySection token={token} onPlayer={setPlayerId} />}
          {section === 'wallet' && <WalletSection data={data} token={token} onDone={onData} />}
          {section === 'invites' && <InvitesSection data={data} token={token} onTokenChange={onTokenChange} />}
        </main>
      </div>

      <RegisterPlayerDialog
        open={registerOpen}
        onClose={() => setRegisterOpen(false)}
        token={token}
        onCreated={onData}
      />

      <AgentPlayerDrawer
        token={token}
        playerId={playerId}
        onClose={() => setPlayerId(null)}
        onDashboard={onData}
      />
    </div>
  );
};

/** The Agent Control Panel at #/agent: uses the unified login screen when unauthenticated. */
export const AgentApp: React.FC = () => {
  const [token, setToken] = useState(agentToken.get);
  const [data, setData] = useState<AgentDashboard | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const signOut = useCallback(() => {
    if (token) agentApi.logout(token).catch(() => {});
    agentToken.clear();
    setToken('');
    setData(null);
  }, [token]);

  const load = useCallback(async () => {
    if (!token) return;
    setRefreshing(true);
    try {
      setData(await agentApi.me(token));
      setError(null);
    } catch (err) {
      if (err instanceof AgentApiError && (err.status === 401 || err.status === 403)) {
        agentToken.clear();
        setToken('');
        setData(null);
      }
      setError(err instanceof Error ? err.message : 'Could not load your dashboard');
    } finally {
      setRefreshing(false);
    }
  }, [token]);

  useEffect(() => {
    if (!token) return;
    load();
    const t = setInterval(() => document.visibilityState === 'visible' && load(), 30_000);
    return () => clearInterval(t);
  }, [token, load]);

  if (!token) {
    return (
      <UnifiedControlLogin
        bannerMessage={error}
        onBack={() => {
          window.location.hash = '#/';
        }}
        onAgentLogin={(t) => {
          agentToken.set(t);
          setToken(t);
          setError(null);
        }}
      />
    );
  }
  if (!data) {
    return (
      <main className="grid min-h-dvh place-items-center bg-slate-950 text-slate-400">
        {error ? <ErrorNote>{error}</ErrorNote> : <Loader2 className="h-6 w-6 animate-spin text-emerald-400" />}
      </main>
    );
  }
  return (
    <AgentShell
      data={data}
      token={token}
      onData={setData}
      onTokenChange={(t, d) => {
        agentToken.set(t);
        setToken(t);
        setData(d);
      }}
      onLogout={signOut}
      refreshing={refreshing}
      onRefresh={load}
    />
  );
};
