import React, { useCallback, useState } from 'react';
import { CheckCircle2, Code2, Crown, Landmark, Percent, RotateCcw } from 'lucide-react';
import { adminAuthApi, type ProfitCutDayRow } from '../adminClient';
import { Badge, Button, Card, ErrorNote, PageHeader, RefreshButton, Stat, Tabs, tk, useAction, useAdmin } from '../ui';

/**
 * Super Admin-only Daily 30% Cut & 5% Development Share page.
 * From daily Net Profit (House Profit - Agent Commission):
 * - 30% total daily cut pool
 *   - 25% Super Admin net share
 *   - 5% Development cut (taken out of the 30% pool)
 * - 70% retained in platform
 */
export const ProfitSplitPage: React.FC = () => {
  const [days, setDays] = useState<'7' | '14' | '30'>('14');
  const [note, setNote] = useState('');
  const [busyDay, setBusyDay] = useState<string | null>(null);
  const [actionErr, setActionErr] = useState<string | null>(null);
  const runAction = useAction();

  const fetcher = useCallback((key: string) => adminAuthApi.profitCut(Number(days), key), [days]);
  const report = useAdmin(fetcher, 10_000);
  const d = report.data;

  const toggleSettle = async (row: ProfitCutDayRow, undo = false) => {
    setBusyDay(row.day);
    setActionErr(null);
    const err = await runAction((k) =>
      adminAuthApi.settleProfitCut({ day: row.day, note: note.trim(), undo, days: Number(days) }, k)
    );
    if (err) setActionErr(err);
    else if (!undo) setNote('');
    setBusyDay(null);
  };

  const today = d?.today;
  const summary = d?.summary;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Super Admin Daily 30% Cut"
        sub="Live daily Net Profit allocation: 30% Super Admin pool (25% Super Admin + 5% Development) · 70% Platform retained"
        actions={<RefreshButton loading={report.loading} onClick={report.reload} />}
      />

      {report.error && <ErrorNote>{report.error}</ErrorNote>}
      {actionErr && <ErrorNote>{actionErr}</ErrorNote>}

      {/* Today's Live Cut Formula + Hero Breakdown */}
      <Card
        title="Today's Live Daily Split (UTC Day)"
        actions={<Badge tone="amber">Super Admin Only</Badge>}
      >
        <p className="mb-3 text-xs text-slate-400">
          {today
            ? `${today.day} · House Profit ${tk(today.houseProfit)} − Agent Commission ${tk(today.agentCommission)} = Net Profit ${tk(today.netProfit)}`
            : 'Loading today’s net profit…'}
        </p>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Stat
            label="Today Net Profit (100%)"
            value={tk(today?.netProfit ?? 0)}
            sub={`Volume ${tk(today?.volume ?? 0, 0)} · ${today?.bets ?? 0} bets`}
            tone={(today?.netProfit ?? 0) >= 0 ? 'green' : 'red'}
            icon={<Landmark className="h-4 w-4 text-emerald-300" />}
          />
          <Stat
            label="Total 30% Daily Cut"
            value={tk(today?.cutPool30 ?? 0)}
            sub="30% of Net Profit (25% + 5%)"
            tone="amber"
            icon={<Percent className="h-4 w-4 text-amber-300" />}
          />
          <Stat
            label="Super Admin Net (25%)"
            value={tk(today?.superAdmin25 ?? 0)}
            sub="30% pool minus 5% dev cut"
            tone="violet"
            icon={<Crown className="h-4 w-4 text-purple-300" />}
          />
          <Stat
            label="Development Cut (5%)"
            value={tk(today?.dev5 ?? 0)}
            sub="5% of daily Net Profit (from 30%)"
            tone="blue"
            icon={<Code2 className="h-4 w-4 text-sky-300" />}
          />
        </div>

        {/* Visual Split Ratio Bar */}
        <div className="mt-4 space-y-2 rounded-xl border border-slate-800 bg-slate-950/70 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
            <span>Split Ratio on Allocatable Daily Net Profit</span>
            <span className="font-mono text-slate-300">
              Platform Retained (70%): <b className="text-emerald-300">{tk(today?.retained70 ?? 0)}</b>
            </span>
          </div>
          <div className="flex h-3 w-full overflow-hidden rounded-full bg-slate-900">
            <div className="bg-purple-500" style={{ width: '25%' }} title="25% Super Admin" />
            <div className="bg-sky-400" style={{ width: '5%' }} title="5% Development" />
            <div className="bg-emerald-600/60" style={{ width: '70%' }} title="70% Platform Retained" />
          </div>
          <div className="flex flex-wrap gap-4 text-[11px] text-slate-400">
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-purple-500" /> Super Admin 25%
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-sky-400" /> Development 5% (from 30%)
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-emerald-600/60" /> Platform Retained 70%
            </span>
          </div>
        </div>
      </Card>

      {/* Window Totals + Settlement Controls */}
      <div className="grid gap-3 sm:grid-cols-3">
        <Stat
          label={`Pending Super Admin 25% (${days}d)`}
          value={tk(summary?.pendingSuperAdmin25 ?? 0)}
          sub={`Total 30% pending: ${tk(summary?.pendingCut30 ?? 0)}`}
          tone="amber"
        />
        <Stat
          label={`Pending Development 5% (${days}d)`}
          value={tk(summary?.pendingDev5 ?? 0)}
          sub={`Total ${days}d dev share: ${tk(summary?.totalDev5 ?? 0)}`}
          tone="blue"
        />
        <Stat
          label={`Total Settled (${days}d)`}
          value={tk(summary?.settledCut30 ?? 0)}
          sub={`Super: ${tk(summary?.settledSuperAdmin25 ?? 0)} · Dev: ${tk(summary?.settledDev5 ?? 0)}`}
          tone="green"
        />
      </div>

      {/* Daily History & Mark Settled Ledger */}
      <Card
        title="Daily 30% Cut & 5% Dev Ledger"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Tabs
              value={days}
              onChange={setDays}
              items={[
                { id: '7', label: '7 Days' },
                { id: '14', label: '14 Days' },
                { id: '30', label: '30 Days' },
              ]}
            />
          </div>
        }
        pad={false}
      >
        <div className="border-b border-slate-800 px-4 py-3 flex flex-wrap items-center gap-3">
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={140}
            placeholder="Optional settlement note (applied when clicking Mark Settled)"
            className="h-9 min-w-[240px] flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 text-xs text-slate-100 placeholder:text-slate-500 outline-none focus:border-amber-500"
          />
          <span className="text-[11px] text-slate-500">
            Showing {d?.rows.length ?? 0} days · Window Net: {tk(summary?.totalNetProfit ?? 0)}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 bg-slate-950/60 text-[10px] uppercase tracking-wider text-slate-400">
                <th className="px-4 py-2.5">Date (UTC)</th>
                <th className="px-3 py-2.5">House Profit</th>
                <th className="px-3 py-2.5">Agent Comm</th>
                <th className="px-3 py-2.5">Net Profit</th>
                <th className="px-3 py-2.5 text-amber-300">30% Cut Pool</th>
                <th className="px-3 py-2.5 text-purple-300">Super Admin (25%)</th>
                <th className="px-3 py-2.5 text-sky-300">Dev Cut (5%)</th>
                <th className="px-3 py-2.5">Retained (70%)</th>
                <th className="px-4 py-2.5 text-right">Settlement</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70 font-mono">
              {(d?.rows ?? []).map((r) => {
                const isToday = r.day === summary?.todayKey;
                const isSettled = !!r.settlement;
                return (
                  <tr key={r.day} className="hover:bg-white/[0.02]">
                    <td className="px-4 py-3 font-semibold text-slate-200">
                      <div className="flex items-center gap-2">
                        <span>{r.day}</span>
                        {isToday && <Badge tone="green">Live</Badge>}
                      </div>
                      <div className="text-[10px] font-normal text-slate-500">
                        Vol {tk(r.volume, 0)} · {r.bets} bets
                      </div>
                    </td>
                    <td className="px-3 py-3 text-slate-300">{tk(r.houseProfit)}</td>
                    <td className="px-3 py-3 text-slate-400">−{tk(r.agentCommission)}</td>
                    <td className={`px-3 py-3 font-bold ${r.netProfit >= 0 ? 'text-emerald-300' : 'text-rose-400'}`}>
                      {tk(r.netProfit)}
                    </td>
                    <td className="px-3 py-3 font-bold text-amber-300">{tk(r.cutPool30)}</td>
                    <td className="px-3 py-3 font-bold text-purple-300">{tk(r.superAdmin25)}</td>
                    <td className="px-3 py-3 font-bold text-sky-300">{tk(r.dev5)}</td>
                    <td className="px-3 py-3 text-slate-400">{tk(r.retained70)}</td>
                    <td className="px-4 py-3 text-right">
                      {isSettled ? (
                        <div className="inline-flex flex-col items-end gap-1">
                          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                            <CheckCircle2 className="h-3 w-3" /> Settled
                          </span>
                          <button
                            type="button"
                            disabled={busyDay === r.day}
                            onClick={() => toggleSettle(r, true)}
                            className="inline-flex items-center gap-1 text-[10px] text-slate-400 hover:text-white cursor-pointer"
                          >
                            <RotateCcw className="h-2.5 w-2.5" /> Undo
                          </button>
                        </div>
                      ) : (
                        <Button
                          size="sm"
                          variant={r.cutPool30 > 0 ? 'primary' : 'ghost'}
                          busy={busyDay === r.day}
                          onClick={() => toggleSettle(r, false)}
                        >
                          Mark Settled
                        </Button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
};
