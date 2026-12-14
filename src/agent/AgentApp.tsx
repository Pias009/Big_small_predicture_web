import React, { useCallback, useEffect, useState } from 'react';
import { ArrowUpRight, BadgePercent, Copy, Globe, HandCoins, LogOut, Loader2, Lock, Mail, Users, Wallet } from 'lucide-react';
import { ago, Badge, Button, Card, Empty, ErrorNote, Field, inputCls, Stat, tk } from '../admin/ui';
import { agentApi, AgentApiError, agentInviteLink, agentToken, type AgentDashboard, type WithdrawMethod } from './client';

const METHODS: WithdrawMethod[] = ['bKash', 'Nagad', 'USDT'];
const STATUS_TONE = { pending: 'amber', paid: 'green', rejected: 'red' } as const;

/** Cash out the wallet; the admin pays it from the Requests page and enters the payment's TrxID. */
const WithdrawCard: React.FC<{ data: AgentDashboard; token: string; onDone: (d: AgentDashboard) => void }> = ({ data, token, onDone }) => {
  const [method, setMethod] = useState<WithdrawMethod>('bKash');
  const [account, setAccount] = useState('');
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const { min, max } = data.withdrawLimits;
  const mobile = method !== 'USDT';

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const n = Number(amount);
    if (!Number.isInteger(n) || n < min || n > max) return setError(`Enter a whole amount between ${tk(min)} and ${tk(max)}`);
    if (n > data.balance) return setError(`Your wallet has ${tk(data.balance, 2)}`);
    if (!window.confirm(`Withdraw ${tk(n)} to ${method} ${account.trim()}?`)) return;
    setBusy(true);
    setError(null);
    setSent(null);
    try {
      onDone(await agentApi.withdraw(token, { method, account: account.trim(), amount: n }));
      setAmount('');
      setSent(`Requested ${tk(n)}. It is paid once the admin sends it.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not request the withdrawal');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title="Withdraw">
      <form onSubmit={submit} className="grid gap-3 sm:grid-cols-[auto_1fr_10rem_auto] sm:items-end">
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
        <Button type="submit" variant="primary" busy={busy} disabled={data.balance < min}>
          <ArrowUpRight className="h-4 w-4" /> Withdraw
        </Button>
      </form>
      <p className="mt-2 text-xs text-slate-500">
        Wallet: {tk(data.balance, 2)}. Commission reaches your wallet when the admin pays it.
      </p>
      {error && (
        <p role="alert" className="mt-2 text-sm text-rose-300">
          {error}
        </p>
      )}
      {sent && <p className="mt-2 text-sm text-emerald-300">{sent}</p>}
      {data.withdrawals.length > 0 && (
        <ul className="mt-3 divide-y divide-slate-800 text-sm">
          {data.withdrawals.map((w) => (
            <li key={w.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span className="min-w-0 text-slate-300">
                {tk(w.amount)} · {w.method} {w.account}
                {w.payoutTrx && <span className="block text-[11px] text-slate-500">TrxID {w.payoutTrx}</span>}
                {w.status === 'rejected' && <span className="block text-[11px] text-slate-500">Returned to wallet{w.note ? `: ${w.note}` : ''}</span>}
              </span>
              <span className="flex shrink-0 items-center gap-2 text-xs text-slate-500">
                {ago(w.createdAt)} <Badge tone={STATUS_TONE[w.status]}>{w.status}</Badge>
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
};

const Login: React.FC<{ onIn: (token: string, data: AgentDashboard) => void }> = ({ onIn }) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { token, ...data } = await agentApi.login(email.trim(), password);
      onIn(token, data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not sign in');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="grid min-h-dvh place-items-center bg-slate-950 px-4 text-slate-100">
      <form onSubmit={submit} className="w-full max-w-sm space-y-4 rounded-2xl border border-slate-800 bg-slate-900/80 p-6">
        <div>
          <h1 className="text-xl font-bold text-white">Agent sign in</h1>
          <p className="mt-1 text-sm text-slate-400">Use the email and password your admin gave you.</p>
        </div>
        <Field label="Email">
          <span className="relative block">
            <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <input required type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} className={`${inputCls} pl-9`} />
          </span>
        </Field>
        <Field label="Password">
          <span className="relative block">
            <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <input
              required
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className={`${inputCls} pl-9`}
            />
          </span>
        </Field>
        {error && (
          <p role="alert" className="text-sm text-rose-300">
            {error}
          </p>
        )}
        <Button type="submit" variant="primary" busy={busy} className="w-full">
          Sign in
        </Button>
      </form>
    </main>
  );
};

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
    <div className="flex items-center gap-2 rounded-lg bg-slate-950/60 p-2">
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

const Dashboard: React.FC<{ data: AgentDashboard; token: string; onData: (d: AgentDashboard) => void; onLogout: () => void; refreshing: boolean }> = ({
  data,
  token,
  onData,
  onLogout,
  refreshing,
}) => {
  const { agent, totals } = data;
  return (
    <main className="min-h-dvh bg-slate-950 px-4 py-6 text-slate-100">
      <div className="mx-auto max-w-6xl space-y-4">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="flex items-center gap-2 text-xl font-bold text-white">
              {agent.username} {refreshing && <Loader2 className="h-4 w-4 animate-spin text-slate-500" />}
            </h1>
            <p className="truncate text-sm text-slate-400">{agent.email}</p>
          </div>
          <div className="flex items-center gap-2">
            <Badge tone="blue">{agent.rate}% of players' net loss</Badge>
            <Button size="sm" onClick={onLogout}>
              <LogOut className="h-3.5 w-3.5" /> Sign out
            </Button>
          </div>
        </header>

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="Players" value={totals.players.toLocaleString()} icon={<Users className="h-4 w-4" />} tone="violet" />
          <Stat label="Players' net loss" value={tk(totals.loss)} icon={<BadgePercent className="h-4 w-4" />} tone="slate" sub={`${tk(totals.volume)} staked`} />
          <Stat label="Commission due" value={tk(totals.due, 2)} icon={<HandCoins className="h-4 w-4" />} tone="amber" sub={`${tk(totals.paid, 2)} paid so far`} />
          <Stat label="Wallet" value={tk(data.balance, 2)} icon={<Wallet className="h-4 w-4" />} tone="green" />
        </div>
        {totals.due < 0 && (
          <p className="rounded-xl border border-slate-800 bg-slate-900/70 p-3 text-sm text-slate-400">
            Your players are currently ahead, so commission is below zero. It goes back up as their losses cover it, before anything new is due.
          </p>
        )}

        <WithdrawCard data={data} token={token} onDone={onData} />

        <Card title="Bring in players">
          <div className="space-y-2">
            {data.code ? (
              <>
                {agent.domain && <CopyRow label="Your domain: everyone who signs up here is your player" value={`https://${agent.domain}`} icon={<Globe className="h-4 w-4" />} />}
                <CopyRow label="Invite link" value={agentInviteLink(data.code, agent.domain)} icon={<Copy className="h-4 w-4" />} />
                <CopyRow label="Invite code" value={data.code} icon={<BadgePercent className="h-4 w-4" />} />
              </>
            ) : (
              <Empty>Your invite code isn't ready yet. Ask your admin.</Empty>
            )}
            <p className="text-xs text-slate-500">
              Players your players invite are yours too. You earn {agent.rate}% of what they all lose, less what they win.
            </p>
          </div>
        </Card>

        <Card title={`Players (${totals.players})`} pad={false}>
          {data.players.length === 0 ? (
            <div className="p-4">
              <Empty>No players yet. Share your link to get started.</Empty>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-sm">
                <thead className="text-left text-xs text-slate-500">
                  <tr>
                    <th className="px-3 py-2 font-medium">Player</th>
                    <th className="px-3 py-2 font-medium">Joined</th>
                    <th className="px-3 py-2 text-right font-medium">Bets</th>
                    <th className="px-3 py-2 text-right font-medium">Staked</th>
                    <th className="px-3 py-2 text-right font-medium">Won</th>
                    <th className="px-3 py-2 text-right font-medium">Net loss</th>
                    <th className="px-3 py-2 text-right font-medium">Deposited</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {data.players.map((p, i) => (
                    <tr key={`${p.username}-${i}`}>
                      <td className="px-3 py-2">
                        <span className="font-medium text-slate-100">{p.username}</span>
                        {p.via && <span className="block text-[11px] text-slate-500">via {p.via}</span>}
                        {p.status === 'blocked' && <Badge tone="red">Blocked</Badge>}
                      </td>
                      <td className="px-3 py-2 text-slate-400">{ago(p.joinedAt)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{p.bets.toLocaleString()}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{tk(p.staked)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{tk(p.won)}</td>
                      <td className={`px-3 py-2 text-right font-semibold tabular-nums ${p.loss >= 0 ? 'text-emerald-300' : 'text-rose-300'}`}>{tk(p.loss)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{tk(p.deposited)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        {data.ledger.length > 0 && (
          <Card title="Payouts">
            <ul className="divide-y divide-slate-800 text-sm">
              {data.ledger.map((e) => (
                <li key={e.id} className="flex justify-between gap-3 py-2">
                  <span className="text-slate-300">{e.note || 'Commission'}</span>
                  <span className="shrink-0 tabular-nums text-slate-400">
                    {tk(e.amount, 2)} · {ago(e.at)}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>
    </main>
  );
};

/** The agent panel at #/agent: sign in with the admin-issued email and password. */
export const AgentApp: React.FC = () => {
  const [token, setToken] = useState(agentToken.get());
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

  if (!token)
    return (
      <>
        {error && (
          <div className="fixed inset-x-0 top-4 z-10 mx-auto w-fit">
            <ErrorNote>{error}</ErrorNote>
          </div>
        )}
        <Login
          onIn={(t, d) => {
            agentToken.set(t);
            setToken(t);
            setData(d);
            setError(null);
          }}
        />
      </>
    );
  if (!data)
    return (
      <main className="grid min-h-dvh place-items-center bg-slate-950 text-slate-400">
        {error ? <ErrorNote>{error}</ErrorNote> : <Loader2 className="h-6 w-6 animate-spin" />}
      </main>
    );
  return <Dashboard data={data} token={token} onData={setData} onLogout={signOut} refreshing={refreshing} />;
};
