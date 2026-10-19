import React from 'react';
import { ArrowDownToLine, ArrowUpFromLine, Ban, Coins, Gift, TrendingUp, UserCheck, UserPlus, Users, Wallet, Wifi } from 'lucide-react';
import { adminUsersApi } from '../../account/client';
import { Card, ErrorNote, Loading, PageHeader, RefreshButton, Stat, tk, useAdmin, WarnNote } from '../ui';
import { FootprintList } from './FootprintsPage';
import type { AdminSection } from '../AdminApp';

/** Today at a glance: players, money waiting, game result, and what just happened. */
export const OverviewPage: React.FC<{ go: (s: AdminSection) => void }> = ({ go }) => {
  const { data, error, loading, reload } = useAdmin(adminUsersApi.overview, 15_000);

  return (
    <>
      <PageHeader title="Dashboard" sub="Live summary of players, money and the game" actions={<RefreshButton loading={loading} onClick={reload} />} />
      {error && <ErrorNote>{error}</ErrorNote>}
      {data?.storageProblem && <WarnNote>{data.storageProblem}</WarnNote>}
      {!data ? (
        !error && <Loading />
      ) : (
        <div className="space-y-4">
          {(data.money.depositsPending > 0 || data.money.withdrawalsPending > 0) && (
            <div className="grid gap-3 sm:grid-cols-2">
              <button
                onClick={() => go('requests')}
                className="flex items-center gap-3 rounded-2xl border border-emerald-500/40 bg-emerald-500/10 p-4 text-left hover:bg-emerald-500/15"
              >
                <ArrowDownToLine className="h-6 w-6 shrink-0 text-emerald-300" />
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-emerald-200">
                    {data.money.depositsPending} deposit{data.money.depositsPending === 1 ? '' : 's'} to check
                  </span>
                  <span className="block text-xs text-emerald-300/80">{tk(data.money.depositsPendingAmount)} waiting for approval</span>
                </span>
              </button>
              <button
                onClick={() => go('requests')}
                className="flex items-center gap-3 rounded-2xl border border-rose-500/40 bg-rose-500/10 p-4 text-left hover:bg-rose-500/15"
              >
                <ArrowUpFromLine className="h-6 w-6 shrink-0 text-rose-300" />
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-rose-200">
                    {data.money.withdrawalsPending} withdrawal{data.money.withdrawalsPending === 1 ? '' : 's'} to pay
                  </span>
                  <span className="block text-xs text-rose-300/80">{tk(data.money.withdrawalsPendingAmount)} requested</span>
                </span>
              </button>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Online now" value={data.users.online} icon={<Wifi className="h-4 w-4" />} tone="green" sub="Last 30 seconds" />
            <Stat label="Players" value={data.users.total.toLocaleString()} icon={<Users className="h-4 w-4" />} tone="blue" sub={`${data.users.agents} agents`} onClick={() => go('users')} />
            <Stat label="New today" value={data.users.newToday} icon={<UserPlus className="h-4 w-4" />} tone="violet" />
            <Stat label="Active today" value={data.users.activeToday} icon={<UserCheck className="h-4 w-4" />} tone="slate" sub={`${data.users.blocked} blocked`} />
          </div>

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Deposits today" value={tk(data.money.depositsToday)} icon={<ArrowDownToLine className="h-4 w-4" />} tone="green" onClick={() => go('requests')} />
            <Stat label="Withdrawals today" value={tk(data.money.withdrawalsToday)} icon={<ArrowUpFromLine className="h-4 w-4" />} tone="red" onClick={() => go('requests')} />
            <Stat label="Bonuses today" value={tk(data.money.bonusesToday)} icon={<Gift className="h-4 w-4" />} tone="violet" sub="Referral + commission" onClick={() => go('affiliates')} />
            <Stat label="Player wallets" value={tk(data.money.walletTotal)} icon={<Wallet className="h-4 w-4" />} tone="amber" sub="Owed to players" />
          </div>

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
            <Stat label="Total bet" value={tk(data.game.volume)} icon={<Coins className="h-4 w-4" />} tone="blue" sub={`${data.game.bets.toLocaleString()} bets`} onClick={() => go('game')} />
            <Stat
              label="House result"
              value={<span className={data.game.houseProfit < 0 ? 'text-rose-300' : 'text-emerald-300'}>{tk(data.game.houseProfit, 2)}</span>}
              icon={<TrendingUp className="h-4 w-4" />}
              tone={data.game.houseProfit < 0 ? 'red' : 'green'}
              sub="Stakes minus winnings"
              onClick={() => go('risk')}
            />
            <Stat label="Blocked accounts" value={data.users.blocked} icon={<Ban className="h-4 w-4" />} tone="red" onClick={() => go('risk')} />
          </div>

          <Card title="Recent activity" actions={<button onClick={() => go('footprints')} className="text-xs font-semibold text-amber-300">View all</button>} pad={false}>
            <FootprintList items={data.activity} compact />
          </Card>
        </div>
      )}
    </>
  );
};
