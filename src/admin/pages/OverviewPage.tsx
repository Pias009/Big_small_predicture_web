import React from 'react';
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Ban,
  Coins,
  Gift,
  TrendingUp,
  UserCheck,
  UserPlus,
  Users,
  Wallet,
  Wifi,
  Sparkles,
  Calendar,
  Layers,
  Flame,
  ShieldCheck,
  Share2,
} from 'lucide-react';
import { adminUsersApi } from '../../account/client';
import { Card, ErrorNote, Loading, PageHeader, RefreshButton, Stat, tk, useAdmin, WarnNote } from '../ui';
import { FootprintList } from './FootprintsPage';
import type { AdminSection } from '../AdminApp';

/** Comprehensive Executive Dashboard: Separated Daily/Monthly/Running Profits, Accepted Deposits/Withdrawals, and Affiliate Commissions */
export const OverviewPage: React.FC<{ go: (s: AdminSection) => void }> = ({ go }) => {
  const { data, error, loading, reload } = useAdmin(adminUsersApi.overview, 15_000);

  return (
    <>
      <PageHeader
        title="Executive Dashboard"
        sub="Real-time daily & monthly profits, deposits, withdrawals, and affiliate commissions"
        actions={<RefreshButton loading={loading} onClick={reload} />}
      />
      {error && <ErrorNote>{error}</ErrorNote>}
      {data?.storageProblem && <WarnNote>{data.storageProblem}</WarnNote>}
      {!data ? (
        !error && <Loading />
      ) : (
        <div className="space-y-6">
          {/* ========================================================================= */}
          {/* 1. PENDING ALERTS (IF ANY ACTION REQUIRED)                                */}
          {/* ========================================================================= */}
          {(data.money.depositsPending > 0 || data.money.withdrawalsPending > 0) && (
            <div className="grid gap-3 sm:grid-cols-2">
              {data.money.depositsPending > 0 && (
                <button
                  type="button"
                  onClick={() => go('requests')}
                  className="flex items-center gap-3.5 rounded-2xl border border-emerald-500/40 bg-emerald-500/10 p-4 text-left transition-all hover:bg-emerald-500/15 cursor-pointer"
                >
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/20 text-emerald-300">
                    <ArrowDownToLine className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <span className="block text-sm font-black text-emerald-200">
                      {data.money.depositsPending} Deposit{data.money.depositsPending === 1 ? '' : 's'} Waiting Review
                    </span>
                    <span className="block text-xs font-mono text-emerald-300/80">
                      {tk(data.money.depositsPendingAmount)} requested by players
                    </span>
                  </div>
                </button>
              )}

              {data.money.withdrawalsPending > 0 && (
                <button
                  type="button"
                  onClick={() => go('requests')}
                  className="flex items-center gap-3.5 rounded-2xl border border-rose-500/40 bg-rose-500/10 p-4 text-left transition-all hover:bg-rose-500/15 cursor-pointer"
                >
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-500/20 text-rose-300">
                    <ArrowUpFromLine className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <span className="block text-sm font-black text-rose-200">
                      {data.money.withdrawalsPending} Withdrawal{data.money.withdrawalsPending === 1 ? '' : 's'} Waiting Payout
                      {(data.money.agentPayoutsPending ?? 0) > 0 && ` (${data.money.agentPayoutsPending} Agent)`}
                    </span>
                    <span className="block text-xs font-mono text-rose-300/80">
                      {tk(data.money.withdrawalsPendingAmount)} requested
                      {(data.money.agentPayoutsPendingAmount ?? 0) > 0 && ` · Agent payouts: ${tk(data.money.agentPayoutsPendingAmount ?? 0)}`}
                    </span>
                  </div>
                </button>
              )}
            </div>
          )}

          {/* ========================================================================= */}
          {/* 2. HOUSE PROFIT & YIELD COMMAND DECK (CLEARLY SEPARATED)                  */}
          {/* ========================================================================= */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <TrendingUp className="h-4 w-4 text-emerald-400" />
                <h2 className="text-xs font-mono font-bold uppercase tracking-wider text-slate-300">
                  House Profit &amp; Yield (Separated Live, Daily &amp; Monthly)
                </h2>
              </div>
              <button
                type="button"
                onClick={() => go('game')}
                className="text-xs font-mono font-bold text-amber-300 hover:underline cursor-pointer"
              >
                Go to Game Control →
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {/* LIVE BOARD RUNNING PROFIT */}
              <Stat
                label="Live Board Running Profit"
                value={
                  <span className="text-emerald-400 flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
                    +{tk(data.game.liveBoardRunningProfit || 0)}
                  </span>
                }
                icon={<Flame className="h-4 w-4" />}
                tone="green"
                sub="Active in-play round expected yield"
                onClick={() => go('game')}
              />

              {/* DAILY HOUSE PROFIT */}
              <Stat
                label="Daily House Profit (Today)"
                value={
                  <span className={data.game.houseProfitToday < 0 ? 'text-rose-300' : 'text-emerald-300'}>
                    {data.game.houseProfitToday >= 0 ? '+' : ''}{tk(data.game.houseProfitToday, 2)}
                  </span>
                }
                icon={<Calendar className="h-4 w-4" />}
                tone={data.game.houseProfitToday < 0 ? 'red' : 'green'}
                sub={`Today: ${tk(data.game.volumeToday || 0)} bet (${data.game.betsToday || 0} rounds)`}
                onClick={() => go('game')}
              />

              {/* MONTHLY HOUSE PROFIT */}
              <Stat
                label="Monthly House Profit (This Month)"
                value={
                  <span className={data.game.houseProfitMonth < 0 ? 'text-rose-300' : 'text-emerald-300'}>
                    {data.game.houseProfitMonth >= 0 ? '+' : ''}{tk(data.game.houseProfitMonth, 2)}
                  </span>
                }
                icon={<Layers className="h-4 w-4" />}
                tone={data.game.houseProfitMonth < 0 ? 'red' : 'green'}
                sub={`Month: ${tk(data.game.volumeMonth || 0)} total volume`}
                onClick={() => go('risk')}
              />

              {/* ALL-TIME PLATFORM PROFIT (USER LOSSES) */}
              <Stat
                label="All-Time User Losses (Gross)"
                value={
                  <span className={data.game.houseProfit < 0 ? 'text-rose-300' : 'text-amber-300 font-black'}>
                    {data.game.houseProfit >= 0 ? '+' : ''}{tk(data.game.houseProfit, 2)}
                  </span>
                }
                icon={<ShieldCheck className="h-4 w-4" />}
                tone="amber"
                sub={`All-time: ${tk(data.game.volume)} volume (${data.game.bets.toLocaleString()} bets)`}
                onClick={() => go('risk')}
              />
            </div>

            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Stat
                label="Admin Overall Net Profit"
                value={
                  <span className={(data.game.adminNetProfit ?? data.game.houseProfit) < 0 ? 'text-rose-300' : 'text-emerald-300 font-black'}>
                    {(data.game.adminNetProfit ?? data.game.houseProfit) >= 0 ? '+' : ''}
                    {tk(data.game.adminNetProfit ?? data.game.houseProfit, 2)}
                  </span>
                }
                icon={<TrendingUp className="h-4 w-4" />}
                tone={(data.game.adminNetProfit ?? data.game.houseProfit) < 0 ? 'red' : 'green'}
                sub={`User losses (${tk(data.game.houseProfit, 2)}) − Agent comm (${tk(data.game.agentCommissionTotal ?? 0, 2)})`}
              />
              <Stat
                label="Admin Net Today"
                value={
                  <span className={(data.game.adminNetProfitToday ?? data.game.houseProfitToday) < 0 ? 'text-rose-300' : 'text-emerald-300'}>
                    {(data.game.adminNetProfitToday ?? data.game.houseProfitToday) >= 0 ? '+' : ''}
                    {tk(data.game.adminNetProfitToday ?? data.game.houseProfitToday, 2)}
                  </span>
                }
                icon={<Calendar className="h-4 w-4" />}
                tone="green"
                sub={`Today agent comm: ${tk(data.game.agentCommissionToday ?? 0, 2)}`}
              />
              <Stat
                label="Agent Commission (Overall)"
                value={
                  <span className={(data.game.agentCommissionTotal ?? 0) < 0 ? 'text-rose-300' : 'text-violet-300'}>
                    {tk(data.game.agentCommissionTotal ?? 0, 2)}
                  </span>
                }
                icon={<Share2 className="h-4 w-4" />}
                tone="violet"
                sub={`Due: ${tk(data.game.agentCommissionDue ?? 0, 2)} · Paid: ${tk(data.game.agentCommissionPaid ?? 0, 2)}`}
                onClick={() => go('agents')}
              />
              <Stat
                label="Agents' Players Net Loss"
                value={
                  <span className={(data.game.agentPlayersNetLoss ?? 0) < 0 ? 'text-rose-300' : 'text-sky-300'}>
                    {tk(data.game.agentPlayersNetLoss ?? 0, 2)}
                  </span>
                }
                icon={<Users className="h-4 w-4" />}
                tone="blue"
                sub="Overall losses across agent-referred players"
                onClick={() => go('agents')}
              />
            </div>
          </div>

          {/* ========================================================================= */}
          {/* 3. BANKING & TREASURY: ACCEPTED DEPOSITS & WITHDRAWALS                     */}
          {/* ========================================================================= */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Wallet className="h-4 w-4 text-sky-400" />
                <h2 className="text-xs font-mono font-bold uppercase tracking-wider text-slate-300">
                  Treasury: Deposits &amp; Withdrawals (Accepted &amp; Processed)
                </h2>
              </div>
              <button
                type="button"
                onClick={() => go('requests')}
                className="text-xs font-mono font-bold text-sky-300 hover:underline cursor-pointer"
              >
                View Money Requests →
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {/* DEPOSITS TODAY */}
              <Stat
                label="Deposits Accepted Today"
                value={<span className="text-emerald-300">{tk(data.money.depositsToday)}</span>}
                icon={<ArrowDownToLine className="h-4 w-4" />}
                tone="green"
                sub={`${data.money.depositsAcceptedCountToday || 0} deposits approved today`}
                onClick={() => go('requests')}
              />

              {/* ALL-TIME DEPOSITS */}
              <Stat
                label="Total Deposits Accepted (All-Time)"
                value={<span className="text-emerald-400 font-black">{tk(data.money.depositsAllTime || data.money.depositsToday)}</span>}
                icon={<Coins className="h-4 w-4" />}
                tone="blue"
                sub={`${data.money.depositsAcceptedCountTotal || 0} total deposits processed`}
                onClick={() => go('requests')}
              />

              {/* WITHDRAWALS TODAY */}
              <Stat
                label="Withdrawals Paid Today"
                value={<span className="text-rose-300">{tk(data.money.withdrawalsToday)}</span>}
                icon={<ArrowUpFromLine className="h-4 w-4" />}
                tone="red"
                sub={`${data.money.withdrawalsAcceptedCountToday || 0} withdrawals paid today`}
                onClick={() => go('requests')}
              />

              {/* ALL-TIME WITHDRAWALS */}
              <Stat
                label="Total Withdrawals Paid (All-Time)"
                value={<span className="text-rose-400 font-black">{tk(data.money.withdrawalsAllTime || data.money.withdrawalsToday)}</span>}
                icon={<ArrowUpFromLine className="h-4 w-4" />}
                tone="slate"
                sub={`${data.money.withdrawalsAcceptedCountTotal || 0} total payouts completed`}
                onClick={() => go('requests')}
              />
            </div>
          </div>

          {/* ========================================================================= */}
          {/* 4. AFFILIATE & AGENT COMMISSIONS                                         */}
          {/* ========================================================================= */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Share2 className="h-4 w-4 text-purple-400" />
                <h2 className="text-xs font-mono font-bold uppercase tracking-wider text-slate-300">
                  Affiliates &amp; Referral Commissions
                </h2>
              </div>
              <button
                type="button"
                onClick={() => go('affiliates')}
                className="text-xs font-mono font-bold text-purple-300 hover:underline cursor-pointer"
              >
                View Affiliates Panel →
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {/* COMMISSIONS TODAY */}
              <Stat
                label="Commissions Paid Today"
                value={<span className="text-purple-300">{tk(data.money.bonusesToday)}</span>}
                icon={<Gift className="h-4 w-4" />}
                tone="violet"
                sub={`Referrals: ${tk(data.money.referralsToday || 0)} · Agents: ${tk(data.money.commissionsToday || 0)}`}
                onClick={() => go('affiliates')}
              />

              {/* THIS MONTH'S COMMISSIONS */}
              <Stat
                label="This Month's Commissions"
                value={<span className="text-purple-300">{tk(data.money.bonusesMonth || data.money.bonusesToday)}</span>}
                icon={<Calendar className="h-4 w-4" />}
                tone="violet"
                sub="Total referral & agent commission this month"
                onClick={() => go('affiliates')}
              />

              {/* ALL-TIME COMMISSIONS */}
              <Stat
                label="All-Time Commissions Total"
                value={<span className="text-purple-300 font-black">{tk(data.money.bonusesTotal || data.money.bonusesToday)}</span>}
                icon={<Share2 className="h-4 w-4" />}
                tone="violet"
                sub="Lifetime affiliate payout"
                onClick={() => go('affiliates')}
              />

              {/* PLAYER WALLETS BALANCE */}
              <Stat
                label="Player Wallets Liability"
                value={<span className="text-amber-300 font-black">{tk(data.money.walletTotal)}</span>}
                icon={<Wallet className="h-4 w-4" />}
                tone="amber"
                sub="Total balances owed to active players"
              />
            </div>
          </div>

          {/* ========================================================================= */}
          {/* 5. PLAYER COMMUNITY & TRAFFIC ACTIVITY                                    */}
          {/* ========================================================================= */}
          <div className="space-y-2.5">
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 text-sky-400" />
              <h2 className="text-xs font-mono font-bold uppercase tracking-wider text-slate-300">
                Player Community &amp; Traffic
              </h2>
            </div>

            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Stat
                label="Online Now"
                value={
                  <span className="text-emerald-300 flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-emerald-400 animate-ping" />
                    {data.users.online}
                  </span>
                }
                icon={<Wifi className="h-4 w-4" />}
                tone="green"
                sub="Active in last 30 seconds"
              />
              <Stat
                label="Total Registered Players"
                value={data.users.total.toLocaleString()}
                icon={<Users className="h-4 w-4" />}
                tone="blue"
                sub={`${data.users.agents} agents registered`}
                onClick={() => go('users')}
              />
              <Stat
                label="New Signups Today"
                value={data.users.newToday}
                icon={<UserPlus className="h-4 w-4" />}
                tone="violet"
                sub="New player accounts"
              />
              <Stat
                label="Active Players Today"
                value={data.users.activeToday}
                icon={<UserCheck className="h-4 w-4" />}
                tone="slate"
                sub={`${data.users.blocked} blocked accounts`}
                onClick={() => go('risk')}
              />
            </div>
          </div>

          {/* ========================================================================= */}
          {/* 6. RECENT ACTIVITY AUDIT FEED                                             */}
          {/* ========================================================================= */}
          <Card
            title="Real-Time Platform Activity"
            actions={
              <button
                type="button"
                onClick={() => go('footprints')}
                className="text-xs font-mono font-bold text-amber-300 hover:underline cursor-pointer"
              >
                View all footprints →
              </button>
            }
            pad={false}
          >
            <FootprintList items={data.activity} compact />
          </Card>
        </div>
      )}
    </>
  );
};
