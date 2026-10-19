import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Gift, KeyRound, RefreshCw, Search, UserPlus, Users } from 'lucide-react';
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

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await referralApi.admin(key));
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
            <p className="text-xs text-slate-500">
              {data
                ? `Inviter gets ${money(data.bonuses.inviter, 0)} · new player gets ${money(data.bonuses.welcome, 0)} per sign-up`
                : 'Invite codes, referred sign-ups and bonuses'}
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

      {data?.storage === 'memory' && (
        <p className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-950/30 p-3 text-sm text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            Invite codes can't work yet: {data.storageProblem ?? 'no database is connected.'} New sign-ups keep their invite code and are linked
            automatically once it's connected.
          </span>
        </p>
      )}
      {data && !data.protected && (
        <p className="flex items-start gap-2 rounded-xl border border-slate-700 bg-slate-950/60 p-3 text-xs text-slate-400">
          <KeyRound className="mt-0.5 h-4 w-4 shrink-0" />
          Anyone who opens this page can see this list. Set an ADMIN_KEY environment variable to require a key.
        </p>
      )}

      {data && (
        <>
          <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
            {[
              { label: 'Members with a code', value: String(data.totals.members), icon: <Users className="h-4 w-4" /> },
              { label: 'Active affiliates', value: String(data.totals.affiliates), icon: <UserPlus className="h-4 w-4" /> },
              { label: 'Referred sign-ups', value: String(data.totals.referred), icon: <UserPlus className="h-4 w-4" /> },
              { label: 'Bonus credited', value: money(data.totals.bonusCredited), icon: <Gift className="h-4 w-4" />, sub: `${money(data.totals.unclaimed)} not yet claimed` },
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
