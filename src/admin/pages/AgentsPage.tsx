import React, { useMemo, useState } from 'react';
import { BadgePercent, Copy, Globe, HandCoins, Plus, Search, TrendingUp, UserCog, Users, Wallet } from 'lucide-react';
import { adminUsersApi, type Agent } from '../../account/client';
import { adminAgentApi, agentInviteLink } from '../../agent/client';
import { Badge, Button, Card, Dialog, Empty, ErrorNote, Field, inputCls, Loading, PageHeader, RefreshButton, Stat, tk, useAction, useAdmin } from '../ui';
import { AdjustDialog } from './UsersPage';

const DEFAULT_RATE = 75;

/** Create an agent (agent = null) or edit one. */
const AgentDialog: React.FC<{ open: boolean; agent: Agent | null; onClose: () => void }> = ({ open, agent, onClose }) => {
  const act = useAction();
  const [form, setForm] = useState({ username: '', email: '', password: '', domain: '', rate: String(DEFAULT_RATE) });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const creating = !agent;
  const needsLogin = !!agent && !agent.email;

  React.useEffect(() => {
    if (!open) return;
    setForm(
      agent
        ? { username: agent.username, email: agent.email, password: '', domain: agent.domain, rate: String(agent.agentRate) }
        : { username: '', email: '', password: '', domain: '', rate: String(DEFAULT_RATE) }
    );
    setError(null);
  }, [open, agent]);

  if (!open) return null;
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const run = async (fn: (key: string) => Promise<unknown>) => {
    setBusy(true);
    const err = await act(fn);
    setBusy(false);
    if (err) setError(err);
    else onClose();
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const rate = Number(form.rate);
    if (!(form.rate !== '' && rate >= 0 && rate <= 100)) return setError('Commission must be between 0 and 100');
    if (creating) {
      return run((k) =>
        adminAgentApi.create({ username: form.username.trim(), email: form.email.trim(), password: form.password, domain: form.domain.trim(), rate }, k)
      );
    }
    return run((k) =>
      adminAgentApi.edit(
        {
          id: agent.userId,
          username: form.username.trim(),
          email: form.email.trim(),
          domain: form.domain.trim(),
          rate,
          ...(form.password ? { password: form.password } : {}),
        },
        k
      )
    );
  };

  return (
    <Dialog open={open} onClose={onClose} title={creating ? 'Create agent' : `Agent · ${agent.username}`}>
      <form onSubmit={submit} className="space-y-3">
        <Field label="Agent username">
          <input required maxLength={24} value={form.username} onChange={set('username')} className={inputCls} autoComplete="off" />
        </Field>
        <Field label="Login email (Gmail or any email)">
          <input required type="email" value={form.email} onChange={set('email')} className={inputCls} autoComplete="off" placeholder="agent@gmail.com" />
        </Field>
        <Field label={creating || needsLogin ? 'Password' : 'New password'} hint={creating || needsLogin ? 'At least 8 characters' : 'Leave blank to keep the current password'}>
          <input
            type="text"
            required={creating || needsLogin}
            minLength={8}
            value={form.password}
            onChange={set('password')}
            className={inputCls}
            autoComplete="new-password"
          />
        </Field>
        <Field label="Agent domain (optional)" hint="Players who sign up on this domain join this agent. Point the domain at this site first.">
          <input value={form.domain} onChange={set('domain')} className={inputCls} placeholder="agent1.example.com" autoComplete="off" />
        </Field>
        <Field label="Commission: % of their players' net loss" hint="Players' stakes minus their winnings. Winning players lower it.">
          <input
            inputMode="decimal"
            value={form.rate}
            onChange={(e) => setForm((f) => ({ ...f, rate: e.target.value.replace(/[^\d.]/g, '').slice(0, 5) }))}
            className={inputCls}
          />
        </Field>
        {error && <p className="text-sm text-rose-300">{error}</p>}
        <div className="flex flex-wrap justify-between gap-2 pt-1">
          {agent ? (
            <Button
              type="button"
              variant="dangerGhost"
              disabled={busy}
              onClick={() => window.confirm(`Turn ${agent.username} back into a player? Their players stop earning them commission.`) && run((k) => adminUsersApi.update({ id: agent.userId, role: 'player' }, k))}
            >
              Remove agent
            </Button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <Button type="button" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" busy={busy}>
              {creating ? 'Create agent' : 'Save'}
            </Button>
          </div>
        </div>
      </form>
    </Dialog>
  );
};

/** Agents: accounts that earn a share of the net losses of the players they bring in. */
export const AgentsPage: React.FC<{ onUser: (id: string) => void; go: (s: 'users') => void }> = ({ onUser, go }) => {
  const { data, error, loading, reload } = useAdmin(adminUsersApi.agents, 30_000);
  const act = useAction();
  const [dialog, setDialog] = useState<{ agent: Agent | null } | null>(null);
  const [adjustAgent, setAdjustAgent] = useState<Agent | null>(null);
  const [paying, setPaying] = useState<string | null>(null);
  const [payError, setPayError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [q, setQ] = useState('');

  const agents = useMemo(() => {
    const needle = q.toLowerCase();
    return (data?.agents ?? [])
      .filter((a) => !q || [a.username, a.email, a.domain].some((v) => v.toLowerCase().includes(needle)))
      .sort((a, b) => b.loss - a.loss);
  }, [data, q]);
  const totals = (data?.agents ?? []).reduce(
    (t, a) => {
      const comm = a.commissionEarned ?? a.due + a.paid;
      const adminShare = a.adminProfit ?? a.loss - comm;
      return {
        players: t.players + a.players,
        loss: t.loss + a.loss,
        due: t.due + a.due,
        paid: t.paid + a.paid,
        adminProfit: t.adminProfit + adminShare,
      };
    },
    { players: 0, loss: 0, due: 0, paid: 0, adminProfit: 0 }
  );

  const pay = async (a: Agent) => {
    if (!window.confirm(`Pay ${tk(a.due, 2)} commission into ${a.username}'s wallet?`)) return;
    setPaying(a.userId);
    setPayError(await act((k) => adminUsersApi.payAgent(a.userId, k)));
    setPaying(null);
  };

  const copyLink = async (a: Agent) => {
    if (!a.code) return;
    try {
      await navigator.clipboard.writeText(agentInviteLink(a.code, a.domain));
      setCopied(a.userId);
      setTimeout(() => setCopied(null), 1500);
    } catch {
      window.prompt('Copy the invite link', agentInviteLink(a.code, a.domain));
    }
  };

  return (
    <>
      <PageHeader
        title="Agent control"
        sub="Agents earn a share of the net loss of every player who joins through their domain or invite code"
        actions={
          <>
            <Button variant="primary" onClick={() => setDialog({ agent: null })}>
              <Plus className="h-4 w-4" /> Create agent
            </Button>
            <Button onClick={() => go('users')}>
              <UserCog className="h-4 w-4" /> Promote a player
            </Button>
            <RefreshButton loading={loading} onClick={reload} />
          </>
        }
      />
      {error && <ErrorNote>{error}</ErrorNote>}
      {payError && <ErrorNote>{payError}</ErrorNote>}
      {!data ? (
        !error && <Loading />
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Agents" value={data.agents.length} icon={<UserCog className="h-4 w-4" />} tone="blue" sub={`${totals.players} total players`} />
            <Stat label="Players' Net Loss" value={tk(totals.loss)} icon={<BadgePercent className="h-4 w-4" />} tone="slate" />
            <Stat label="Agent Commission Due" value={tk(totals.due, 2)} icon={<HandCoins className="h-4 w-4" />} tone="amber" sub={`${tk(totals.paid, 2)} paid so far`} />
            <Stat
              label="Admin Net Profit (Agents)"
              value={tk(totals.adminProfit, 2)}
              icon={<TrendingUp className="h-4 w-4" />}
              tone={totals.adminProfit >= 0 ? 'green' : 'red'}
              sub="User net loss minus agent commission"
            />
          </div>

          <label className="relative block max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <span className="sr-only">Search agents</span>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, email or domain" className={`${inputCls} pl-9`} />
          </label>

          {agents.length === 0 ? (
            <Card>
              <Empty>
                No agents yet. Choose <b>Create agent</b> to give one a login, a domain and a commission.
              </Empty>
            </Card>
          ) : (
            <ul className="grid gap-3 lg:grid-cols-2">
              {agents.map((a) => (
                <li key={a.userId} className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <button onClick={() => onUser(a.userId)} className="font-semibold text-white hover:text-amber-300">
                        {a.username}
                      </button>
                      <p className="truncate text-xs text-slate-500">{a.email || 'No login yet: edit to set an email and password'}</p>
                      {a.domain && (
                        <p className="mt-0.5 flex items-center gap-1 truncate text-xs text-sky-300">
                          <Globe className="h-3 w-3 shrink-0" /> {a.domain}
                        </p>
                      )}
                    </div>
                    <span className="flex flex-wrap gap-1">
                      <Badge tone="blue">{a.agentRate}% of net loss</Badge>
                      {a.code && <Badge>{a.code}</Badge>}
                      {a.status === 'blocked' && <Badge tone="red">Blocked</Badge>}
                    </span>
                  </div>
                  <dl className="mt-3 grid grid-cols-3 gap-2 text-center sm:grid-cols-6">
                    {[
                      ['Players', a.players.toLocaleString()],
                      ['Wallet', tk(a.balance ?? 0, 2)],
                      ['Net loss', tk(a.loss)],
                      ['Due', tk(a.due, 2)],
                      ['Paid', tk(a.paid, 2)],
                      ['Admin Net', tk(a.adminProfit ?? a.loss - (a.due + a.paid), 2)],
                    ].map(([l, v]) => (
                      <div key={l} className="min-w-0 rounded-lg bg-slate-950/60 p-2">
                        <dt className="text-[10px] text-slate-500">{l}</dt>
                        <dd className="truncate text-sm font-semibold tabular-nums text-slate-100">{v}</dd>
                      </div>
                    ))}
                  </dl>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button variant="green" size="sm" busy={paying === a.userId} disabled={a.due <= 0} onClick={() => pay(a)}>
                      <HandCoins className="h-3.5 w-3.5" /> Pay {tk(Math.max(0, a.due), 2)}
                    </Button>
                    <Button variant="primary" size="sm" onClick={() => setAdjustAgent(a)}>
                      <Wallet className="h-3.5 w-3.5" /> +/- Balance
                    </Button>
                    <Button size="sm" onClick={() => setDialog({ agent: a })}>
                      Edit agent
                    </Button>
                    <Button size="sm" disabled={!a.code} onClick={() => copyLink(a)}>
                      <Copy className="h-3.5 w-3.5" /> {copied === a.userId ? 'Copied' : 'Invite link'}
                    </Button>
                    <Button size="sm" onClick={() => onUser(a.userId)}>
                      Players & profile
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <AgentDialog open={!!dialog} agent={dialog?.agent ?? null} onClose={() => setDialog(null)} />
      {adjustAgent && (
        <AdjustDialog
          open={!!adjustAgent}
          onClose={() => setAdjustAgent(null)}
          user={{ userId: adjustAgent.userId, username: adjustAgent.username, balance: adjustAgent.balance ?? 0 }}
        />
      )}
    </>
  );
};
