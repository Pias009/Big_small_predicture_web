import React, { useMemo, useState } from 'react';
import { BadgePercent, HandCoins, Search, UserCog, Users } from 'lucide-react';
import { adminUsersApi, type Agent } from '../../account/client';
import { Badge, Button, Card, Dialog, Empty, ErrorNote, Field, inputCls, Loading, PageHeader, RefreshButton, Stat, tk, useAction, useAdmin } from '../ui';

const RateDialog: React.FC<{ agent: Agent | null; onClose: () => void }> = ({ agent, onClose }) => {
  const act = useAction();
  const [rate, setRate] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  React.useEffect(() => {
    setRate(agent ? String(agent.agentRate) : '');
    setError(null);
  }, [agent]);
  if (!agent) return null;
  const run = async (patch: Parameters<typeof adminUsersApi.update>[0]) => {
    setBusy(true);
    const err = await act((k) => adminUsersApi.update(patch, k));
    setBusy(false);
    if (err) setError(err);
    else onClose();
  };
  return (
    <Dialog open={!!agent} onClose={onClose} title={`Agent · ${agent.username}`}>
      <div className="space-y-3">
        <Field label="Commission (% of their players' stakes, 0–10)">
          <input inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value.replace(/[^\d.]/g, '').slice(0, 5))} className={inputCls} />
        </Field>
        {error && <p className="text-sm text-rose-300">{error}</p>}
        <div className="flex flex-wrap justify-between gap-2">
          <Button variant="dangerGhost" disabled={busy} onClick={() => run({ id: agent.userId, role: 'player', agentRate: 0 })}>
            Remove agent
          </Button>
          <div className="flex gap-2">
            <Button onClick={onClose}>Cancel</Button>
            <Button variant="primary" busy={busy} onClick={() => run({ id: agent.userId, agentRate: Number(rate) })}>
              Save
            </Button>
          </div>
        </div>
      </div>
    </Dialog>
  );
};

/** Agents: players who earn commission on the stakes of players they brought in. */
export const AgentsPage: React.FC<{ onUser: (id: string) => void; go: (s: 'users') => void }> = ({ onUser, go }) => {
  const { data, error, loading, reload } = useAdmin(adminUsersApi.agents, 30_000);
  const act = useAction();
  const [editing, setEditing] = useState<Agent | null>(null);
  const [paying, setPaying] = useState<string | null>(null);
  const [payError, setPayError] = useState<string | null>(null);
  const [q, setQ] = useState('');

  const agents = useMemo(
    () => (data?.agents ?? []).filter((a) => !q || a.username.toLowerCase().includes(q.toLowerCase())).sort((a, b) => b.volume - a.volume),
    [data, q]
  );
  const totals = (data?.agents ?? []).reduce((t, a) => ({ players: t.players + a.players, volume: t.volume + a.volume, due: t.due + a.due, paid: t.paid + a.paid }), {
    players: 0,
    volume: 0,
    due: 0,
    paid: 0,
  });

  const pay = async (a: Agent) => {
    if (!window.confirm(`Pay ${tk(a.due, 2)} commission into ${a.username}'s wallet?`)) return;
    setPaying(a.userId);
    setPayError(await act((k) => adminUsersApi.payAgent(a.userId, k)));
    setPaying(null);
  };

  return (
    <>
      <PageHeader
        title="Agent control"
        sub="Commission on the stakes of the players each agent brought in"
        actions={
          <>
            <Button onClick={() => go('users')}>
              <UserCog className="h-4 w-4" /> Add agent from Users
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
            <Stat label="Agents" value={data.agents.length} icon={<UserCog className="h-4 w-4" />} tone="blue" />
            <Stat label="Their players" value={totals.players} icon={<Users className="h-4 w-4" />} tone="violet" />
            <Stat label="Players' stakes" value={tk(totals.volume)} icon={<BadgePercent className="h-4 w-4" />} tone="slate" />
            <Stat label="Commission due" value={tk(totals.due, 2)} icon={<HandCoins className="h-4 w-4" />} tone="amber" sub={`${tk(totals.paid, 2)} paid so far`} />
          </div>

          <label className="relative block max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <span className="sr-only">Search agents</span>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search agents" className={`${inputCls} pl-9`} />
          </label>

          {agents.length === 0 ? (
            <Card>
              <Empty>
                No agents yet. Open a player in <b>Users</b> and choose <b>Make agent</b>.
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
                      <p className="truncate text-xs text-slate-500">{a.contact}</p>
                    </div>
                    <span className="flex gap-1">
                      <Badge tone="blue">{a.agentRate}% commission</Badge>
                      {a.status === 'blocked' && <Badge tone="red">Blocked</Badge>}
                    </span>
                  </div>
                  <dl className="mt-3 grid grid-cols-4 gap-2 text-center">
                    {[
                      ['Players', a.players.toLocaleString()],
                      ['Stakes', tk(a.volume)],
                      ['Due', tk(a.due, 2)],
                      ['Paid', tk(a.paid, 2)],
                    ].map(([l, v]) => (
                      <div key={l} className="min-w-0 rounded-lg bg-slate-950/60 p-2">
                        <dt className="text-[10px] text-slate-500">{l}</dt>
                        <dd className="truncate text-sm font-semibold tabular-nums text-slate-100">{v}</dd>
                      </div>
                    ))}
                  </dl>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button variant="green" size="sm" busy={paying === a.userId} disabled={a.due <= 0} onClick={() => pay(a)}>
                      <HandCoins className="h-3.5 w-3.5" /> Pay {tk(a.due, 2)}
                    </Button>
                    <Button size="sm" onClick={() => setEditing(a)}>
                      Edit commission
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
      <RateDialog agent={editing} onClose={() => setEditing(null)} />
    </>
  );
};
