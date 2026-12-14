import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Check, CheckCircle2, Gift, KeyRound, Loader2, RefreshCw, Save, Search, Settings2, Sliders, UserPlus, Users } from 'lucide-react';
import { referralApi, ReferralError, type ReferralAdminData } from '../referral/client';
import { money } from '../ui/format';

import { ADMIN_KEY_STORAGE as KEY_STORAGE, storedAdminKey as readKey } from '../live/client';

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** Admin view of the referral program: who invites, who signed up with a code, and the bonuses paid. */
export const AffiliatePanel: React.FC = () => {
  const [key, setKey] = useState(readKey);
  const [keyDraft, setKeyDraft] = useState('');
  const [data, setData] = useState<ReferralAdminData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [needsKey, setNeedsKey] = useState(false);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState('');

  // Referral & Turnover Configuration State
  const [minDeposit, setMinDeposit] = useState('0');
  const [refereeBonus, setRefereeBonus] = useState('50');
  const [referrerBonus, setReferrerBonus] = useState('40');
  const [turnoverMult, setTurnoverMult] = useState('1.0');
  const [bonusEnabled, setBonusEnabled] = useState(true);
  const [savingConfig, setSavingConfig] = useState(false);
  const [configSuccess, setConfigSuccess] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await referralApi.admin(key);
      setData(res);
      if (res.config) {
        setMinDeposit(String(res.config.minDepositForBonus));
        setRefereeBonus(String(res.config.refereeBonus));
        setReferrerBonus(String(res.config.referrerBonus));
        setTurnoverMult(String(res.config.turnoverMultiplier));
        setBonusEnabled(res.config.bonusEnabled);
      }
      setError(null);
      setNeedsKey(false);
    } catch (err) {
      if (err instanceof ReferralError && err.status === 401) setNeedsKey(true);
      else setError(err instanceof Error ? err.message : 'Could not load referrals');
    } finally {
      setLoading(false);
    }
  }, [key]);

  useEffect(() => {
    load();
    const t = setInterval(load, 30_000);
    return () => clearInterval(t);
  }, [load]);

  const saveKey = (e: React.FormEvent) => {
    e.preventDefault();
    try {
      localStorage.setItem(KEY_STORAGE, keyDraft);
    } catch {
      /* storage blocked: key lasts for this visit */
    }
    setKey(keyDraft);
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    setConfigSuccess(null);
    setError(null);
    try {
      const res = await referralApi.saveConfig(
        {
          minDepositForBonus: Math.max(0, Number(minDeposit) || 0),
          refereeBonus: Math.max(0, Number(refereeBonus) || 0),
          referrerBonus: Math.max(0, Number(referrerBonus) || 0),
          turnoverMultiplier: Math.max(0, Number(turnoverMult) || 1.0),
          bonusEnabled,
        },
        key
      );
      setData((prev) =>
        prev
          ? {
              ...prev,
              config: res.config,
              bonuses: { inviter: res.config.referrerBonus, welcome: res.config.refereeBonus },
            }
          : null
      );
      setConfigSuccess('Referral & turnover settings saved successfully!');
      setTimeout(() => setConfigSuccess(null), 4000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save referral configuration');
    } finally {
      setSavingConfig(false);
    }
  };

  const q = query.trim().toLowerCase();
  const match = (...fields: (string | undefined)[]) => !q || fields.some((f) => f?.toLowerCase().includes(q));
  const affiliates = data?.affiliates.filter((a) => match(a.username, a.code, a.contact)) ?? [];
  const referred = data?.referred.filter((r) => match(r.username, r.contact, r.inviter?.username, r.inviter?.code)) ?? [];

  return (
    <div className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/60 p-4 shadow-lg sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="grid h-10 w-10 place-items-center rounded-xl border border-fuchsia-500/40 bg-fuchsia-500/15 text-fuchsia-300">
            <Users className="h-5 w-5" />
          </span>
          <div>
            <h3 className="text-sm font-bold uppercase tracking-wider text-slate-200">Affiliates &amp; referrals</h3>
            <p className="text-xs text-slate-400">
              {data?.config
                ? `First deposit${data.config.minDepositForBonus > 0 ? ` of ৳${data.config.minDepositForBonus}+` : ''} gets ৳${data.config.refereeBonus} bonus · Inviter gets ৳${data.config.referrerBonus} (agents earn commission instead) · Turnover: ${data.config.turnoverMultiplier}x`
                : 'Invite codes, dual-sided deposit bonuses & turnover controls'}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <label className="flex h-9 items-center gap-2 rounded-lg border border-slate-700 bg-slate-950 px-2.5">
            <Search className="h-4 w-4 text-slate-500" />
            <span className="sr-only">Search referrals</span>
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="User, code or contact"
              className="w-40 bg-transparent text-sm text-slate-200 outline-none placeholder:text-slate-600"
            />
          </label>
          <button
            onClick={load}
            aria-label="Refresh referrals"
            className="grid h-9 w-9 place-items-center rounded-lg border border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-700"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {needsKey && (
        <form onSubmit={saveKey} className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-950/30 p-3">
          <KeyRound className="h-4 w-4 text-amber-400" />
          <span className="text-sm text-amber-200">{key ? 'That admin key was rejected.' : 'Enter the admin key to view referrals.'}</span>
          <input
            type="password"
            value={keyDraft}
            onChange={(e) => setKeyDraft(e.target.value)}
            placeholder="ADMIN_KEY"
            className="h-9 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 text-sm text-slate-200 outline-none"
          />
          <button className="h-9 rounded-lg bg-amber-500 px-4 text-sm font-bold text-slate-950">Unlock</button>
        </form>
      )}

      {error && !needsKey && (
        <p className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-950/30 p-3 text-sm text-red-300">
          <AlertTriangle className="h-4 w-4 shrink-0" /> {error}
        </p>
      )}

      {configSuccess && (
        <p className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-950/30 p-3 text-sm text-emerald-300">
          <CheckCircle2 className="h-4 w-4 shrink-0" /> {configSuccess}
        </p>
      )}

      {/* Admin Referral & Turnover Controls Card */}
      <div className="rounded-2xl border border-slate-800 bg-slate-950/80 p-4 shadow-inner">
        <div className="mb-3 flex items-center justify-between border-b border-slate-800 pb-2.5">
          <div className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-amber-300">
            <Sliders className="h-4 w-4 text-amber-400" /> Referral &amp; Turnover Settings
          </div>
          <span className="rounded-full bg-slate-800 px-2.5 py-0.5 text-[11px] font-semibold text-slate-400">
            Live Global Rules
          </span>
        </div>

        <form onSubmit={handleSaveConfig} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-slate-400">Min First Deposit for Bonus (৳)</span>
              <input
                type="number"
                min="0"
                step="1"
                value={minDeposit}
                onChange={(e) => setMinDeposit(e.target.value)}
                placeholder="0"
                className="h-9 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 text-sm font-bold text-slate-100 outline-none focus:border-amber-400"
              />
              <span className="block text-[10px] text-slate-500">Only the first deposit counts · 0 = any amount</span>
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-semibold text-slate-400">Referee Bonus (New User ৳)</span>
              <input
                type="number"
                min="0"
                step="1"
                value={refereeBonus}
                onChange={(e) => setRefereeBonus(e.target.value)}
                placeholder="50"
                className="h-9 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 text-sm font-bold text-emerald-400 outline-none focus:border-amber-400"
              />
              <span className="block text-[10px] text-slate-500">Bonus credited to depositor</span>
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-semibold text-slate-400">Referrer Bonus (Inviter ৳)</span>
              <input
                type="number"
                min="0"
                step="1"
                value={referrerBonus}
                onChange={(e) => setReferrerBonus(e.target.value)}
                placeholder="40"
                className="h-9 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 text-sm font-bold text-fuchsia-400 outline-none focus:border-amber-400"
              />
              <span className="block text-[10px] text-slate-500">Commission credited to inviter</span>
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-semibold text-slate-400">Deposit Turnover Multiplier</span>
              <input
                type="number"
                min="0"
                step="0.1"
                value={turnoverMult}
                onChange={(e) => setTurnoverMult(e.target.value)}
                placeholder="1.0"
                className="h-9 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 text-sm font-bold text-amber-300 outline-none focus:border-amber-400"
              />
              <span className="block text-[10px] text-slate-500">e.g. 1.0x = wager 100% of deposit</span>
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-300">
              <input
                type="checkbox"
                checked={bonusEnabled}
                onChange={(e) => setBonusEnabled(e.target.checked)}
                className="h-4 w-4 rounded border-slate-700 bg-slate-900 text-amber-500 focus:ring-0"
              />
              <span>Enable dual-sided referral deposit bonus</span>
            </label>

            <button
              type="submit"
              disabled={savingConfig}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-gradient-to-r from-amber-500 to-amber-600 px-4 text-xs font-bold text-slate-950 hover:from-amber-400 hover:to-amber-500 disabled:opacity-50"
            >
              {savingConfig ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              {savingConfig ? 'Saving…' : 'Save Settings'}
            </button>
          </div>
        </form>
      </div>

      {data?.storage === 'memory' && (
        <p className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-950/30 p-3 text-sm text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            Invite codes can't work yet: {data.storageProblem ?? 'no database is connected.'} New sign-ups keep their invite code and are linked
            automatically once it's connected.
          </span>
        </p>
      )}

      {data && (
        <>
          <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
            {[
              { label: 'Members with a code', value: String(data.totals.members), icon: <Users className="h-4 w-4" /> },
              { label: 'Active affiliates', value: String(data.totals.affiliates), icon: <UserPlus className="h-4 w-4" /> },
              { label: 'Referred sign-ups', value: String(data.totals.referred), icon: <UserPlus className="h-4 w-4" /> },
              {
                label: 'Bonus credited',
                value: money(data.totals.bonusCredited),
                icon: <Gift className="h-4 w-4" />,
                sub: `${money(data.totals.unclaimed)} not yet claimed`,
              },
            ].map((s) => (
              <div key={s.label} className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
                <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {s.icon} {s.label}
                </p>
                <p className="mt-1 font-mono text-xl font-bold text-slate-100">{s.value}</p>
                {s.sub && <p className="text-[11px] text-slate-500">{s.sub}</p>}
              </div>
            ))}
          </div>

          <div>
            <h4 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-400">Affiliates</h4>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left font-mono text-xs">
                <thead>
                  <tr className="border-b border-slate-800 text-[11px] uppercase tracking-wider text-slate-500">
                    <th className="pb-2.5">User</th>
                    <th className="pb-2.5">Contact</th>
                    <th className="pb-2.5">Code</th>
                    <th className="pb-2.5">Invites</th>
                    <th className="pb-2.5">Bonus earned</th>
                    <th className="pb-2.5">Unclaimed</th>
                    <th className="pb-2.5 text-right">Last invite</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/50">
                  {affiliates.map((a) => (
                    <tr key={a.userId} className="hover:bg-slate-800/30">
                      <td className="py-2.5 font-semibold text-slate-200">{a.username}</td>
                      <td className="py-2.5 text-slate-400">{a.contact || '-'}</td>
                      <td className="py-2.5 text-fuchsia-300">{a.code}</td>
                      <td className="py-2.5 text-slate-200">{a.invites}</td>
                      <td className="py-2.5 font-bold text-emerald-400">{money(a.earned)}</td>
                      <td className="py-2.5 text-slate-400">{a.unclaimed ? money(a.unclaimed) : '-'}</td>
                      <td className="py-2.5 text-right text-slate-400">{when(a.lastInviteAt)}</td>
                    </tr>
                  ))}
                  {affiliates.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-4 text-center text-slate-500">
                        {q ? 'No affiliates match.' : 'No one has invited a friend yet.'}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div>
            <h4 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-400">Referred sign-ups</h4>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left font-mono text-xs">
                <thead>
                  <tr className="border-b border-slate-800 text-[11px] uppercase tracking-wider text-slate-500">
                    <th className="pb-2.5">New user</th>
                    <th className="pb-2.5">Contact</th>
                    <th className="pb-2.5">Signed up</th>
                    <th className="pb-2.5">Referred by</th>
                    <th className="pb-2.5">Welcome bonus</th>
                    <th className="pb-2.5 text-right">Inviter bonus</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/50">
                  {referred.map((r) => (
                    <tr key={r.userId} className="hover:bg-slate-800/30">
                      <td className="py-2.5 font-semibold text-slate-200">{r.username}</td>
                      <td className="py-2.5 text-slate-400">{r.contact || '-'}</td>
                      <td className="py-2.5 text-slate-400">{when(r.joinedAt)}</td>
                      <td className="py-2.5 text-slate-200">
                        {r.inviter ? (
                          <>
                            {r.inviter.username} <span className="text-fuchsia-300">· {r.inviter.code}</span>
                          </>
                        ) : (
                          '-'
                        )}
                      </td>
                      <td className="py-2.5 text-emerald-400">{money(r.welcomeBonus)}</td>
                      <td className="py-2.5 text-right text-emerald-400">{money(r.inviterBonus)}</td>
                    </tr>
                  ))}
                  {referred.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-4 text-center text-slate-500">
                        {q ? 'No sign-ups match.' : 'No one has signed up with an invite code yet.'}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
