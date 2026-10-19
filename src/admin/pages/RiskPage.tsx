import React from 'react';
import { Ban, Network, TrendingDown, TrendingUp, Wallet } from 'lucide-react';
import { adminUsersApi, type RiskRow } from '../../account/client';
import { liveApi } from '../../live/client';
import { Badge, Card, Empty, ErrorNote, Loading, PageHeader, RefreshButton, Stat, tk, useAdmin } from '../ui';

const RowList: React.FC<{ rows: RiskRow[]; onUser: (id: string) => void; metric: (r: RiskRow) => React.ReactNode; empty: string }> = ({ rows, onUser, metric, empty }) =>
  rows.length === 0 ? (
    <Empty>{empty}</Empty>
  ) : (
    <ul className="divide-y divide-slate-800">
      {rows.map((r) => (
        <li key={r.userId}>
          <button onClick={() => onUser(r.userId)} className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-slate-800/40">
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-2">
                <span className="truncate text-sm font-semibold text-white">{r.username}</span>
                {r.status === 'blocked' && <Badge tone="red">Blocked</Badge>}
              </span>
              <span className="block truncate text-xs text-slate-500">
                in {tk(r.deposited)} · out {tk(r.withdrawn)} · bet {tk(r.staked)}
                {r.blockReason ? ` · ${r.blockReason}` : ''}
              </span>
            </span>
            <span className="shrink-0 text-right text-sm font-semibold tabular-nums">{metric(r)}</span>
          </button>
        </li>
      ))}
    </ul>
  );

/** Where the money risk is: the game's exposure, who's winning, and accounts that look linked. */
export const RiskPage: React.FC<{ onUser: (id: string) => void; go: (s: 'game') => void }> = ({ onUser, go }) => {
  const { data, error, loading, reload } = useAdmin(adminUsersApi.risk, 30_000);
  const live = useAdmin((k) => liveApi.admin(30, k), 15_000);
  const stats = live.data?.stats;
  const liability = live.data?.liability;

  return (
    <>
      <PageHeader title="Risk management" sub="Exposure, big winners and linked accounts" actions={<RefreshButton loading={loading} onClick={reload} />} />
      {error && <ErrorNote>{error}</ErrorNote>}
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat
            label="House result (all time)"
            value={stats ? <span className={stats.netProfit < 0 ? 'text-rose-300' : 'text-emerald-300'}>{tk(stats.netProfit, 2)}</span> : '—'}
            icon={stats && stats.netProfit < 0 ? <TrendingDown className="h-4 w-4" /> : <TrendingUp className="h-4 w-4" />}
            tone={stats && stats.netProfit < 0 ? 'red' : 'green'}
            sub={stats ? `${tk(stats.totalVolume)} bet in total` : undefined}
          />
          <Stat
            label="Worst case this 30s round"
            value={liability ? tk(Math.max(liability.liabilityBig, liability.liabilitySmall)) : '—'}
            icon={<Wallet className="h-4 w-4" />}
            tone="amber"
            sub={liability ? `Pool ${tk(liability.pool)}` : undefined}
            onClick={() => go('game')}
          />
          <Stat label="Accounts sharing an IP" value={data ? data.sharedIps.reduce((s, g) => s + g.users.length, 0) : '—'} icon={<Network className="h-4 w-4" />} tone="violet" />
          <Stat label="Blocked accounts" value={data?.blocked.length ?? '—'} icon={<Ban className="h-4 w-4" />} tone="red" />
        </div>
        <p className="text-xs text-slate-500">
          Limit exposure from <button onClick={() => go('game')} className="font-semibold text-amber-300">Game control</button>: pause a table, cap single stakes, or cap what one round can pay out.
        </p>

        {!data ? (
          !error && <Loading />
        ) : (
          <div className="grid gap-4 xl:grid-cols-2">
            <Card title="Top winners (player profit)" pad={false}>
              <RowList rows={data.topWinners} onUser={onUser} empty="No player is ahead of the house." metric={(r) => <span className="text-rose-300">+{tk(r.net)}</span>} />
            </Card>
            <Card title="Withdrawing more than they deposited, with little play" pad={false}>
              <RowList
                rows={data.withdrawHeavy}
                onUser={onUser}
                empty="Nothing unusual."
                metric={(r) => <span className="text-amber-300">{tk(r.withdrawn - r.deposited)} over</span>}
              />
            </Card>
            <Card title="Accounts on the same IP" pad={false}>
              {data.sharedIps.length === 0 ? (
                <Empty>No shared IPs.</Empty>
              ) : (
                <ul className="divide-y divide-slate-800">
                  {data.sharedIps.map((g) => (
                    <li key={g.ip} className="px-4 py-3">
                      <p className="mb-1.5 font-mono text-xs text-slate-400">
                        {g.ip} · {g.users.length} accounts
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {g.users.map((u) => (
                          <button
                            key={u.userId}
                            onClick={() => onUser(u.userId)}
                            className={`rounded-lg border px-2 py-1 text-xs ${u.status === 'blocked' ? 'border-rose-500/40 text-rose-300' : 'border-slate-700 text-slate-200 hover:bg-slate-800'}`}
                          >
                            {u.username}
                            {u.referredBy && <span className="text-slate-500"> · referred</span>}
                          </button>
                        ))}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            <Card title="Largest balances" pad={false}>
              <RowList rows={data.bigBalances} onUser={onUser} empty="No balances yet." metric={(r) => <span className="text-amber-300">{tk(r.balance, 2)}</span>} />
            </Card>
            <Card title="Blocked accounts" pad={false} className="xl:col-span-2">
              <RowList rows={data.blocked} onUser={onUser} empty="No blocked accounts." metric={(r) => <span className="text-slate-300">{tk(r.balance, 2)}</span>} />
            </Card>
          </div>
        )}
      </div>
    </>
  );
};
