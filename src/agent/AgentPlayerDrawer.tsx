import React, { useCallback, useEffect, useState } from 'react';
import { Ban, Gamepad2, KeyRound, ShieldCheck } from 'lucide-react';
import {
  ago,
  Badge,
  Button,
  Card,
  Dialog,
  Drawer,
  Empty,
  ErrorNote,
  Field,
  inputCls,
  KV,
  Loading,
  Tabs,
  tk,
  when,
} from '../admin/ui';
import { FootprintList, LedgerList } from '../admin/pages/FootprintsPage';
import { agentApi, type AgentDashboard, type AgentGameBet, type AgentPlayerDetail } from './client';

const INTERVAL_LABEL: Record<number, string> = { 30: '30s', 60: '1m', 180: '3m', 300: '5m' };

export const BetResultBadge: React.FC<{ bet: AgentGameBet }> = ({ bet }) => {
  if (bet.status === 'pending') return <Badge tone="amber">Pending</Badge>;
  if (bet.status === 'won') return <Badge tone="green">Won +{tk(bet.payout, 2)}</Badge>;
  return <Badge tone="red">Lost</Badge>;
};

export const digitColor = (d: number) => (d === 0 ? 'Red·Violet' : d === 5 ? 'Green·Violet' : d % 2 === 1 ? 'Green' : 'Red');

export const AgentPlayerDrawer: React.FC<{
  token: string;
  playerId: string | null;
  onClose: () => void;
  onDashboard: (d: AgentDashboard) => void;
}> = ({ token, playerId, onClose, onDashboard }) => {
  const [data, setData] = useState<AgentPlayerDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<'games' | 'ledger' | 'deposits' | 'withdrawals' | 'footprints'>('games');
  const [dialog, setDialog] = useState<'block' | 'password' | 'note' | null>(null);

  const [note, setNote] = useState('');
  const [reason, setReason] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionOk, setActionOk] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!playerId) return;
    setError(null);
    try {
      setData(await agentApi.playerDetail(token, playerId));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load player');
    }
  }, [token, playerId]);

  useEffect(() => {
    if (!playerId) {
      setData(null);
      setTab('games');
      setDialog(null);
      return;
    }
    load();
  }, [playerId, load]);

  const openDialog = (d: typeof dialog) => {
    setActionError(null);
    setActionOk(null);
    setNote(d === 'note' ? data?.player.note ?? '' : '');
    setReason('');
    setNewPassword('');
    setDialog(d);
  };

  const p = data?.player.userId === playerId ? data.player : null;

  const submitDialog = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!p) return;
    setBusy(true);
    setActionError(null);
    try {
      if (dialog === 'block') {
        const res = await agentApi.playerStatus(token, { playerId: p.userId, status: 'blocked', blockReason: reason.trim() });
        onDashboard(res.dashboard);
        setActionOk(`${p.username} blocked`);
      } else if (dialog === 'password') {
        await agentApi.resetPlayerPassword(token, { playerId: p.userId, password: newPassword });
        setActionOk(`Password updated for ${p.username}`);
      } else if (dialog === 'note') {
        await agentApi.playerNote(token, { playerId: p.userId, note: note.trim() });
        setActionOk('Note saved');
      }
      setDialog(null);
      await load();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setBusy(false);
    }
  };

  const unblock = async () => {
    if (!p) return;
    setBusy(true);
    setActionError(null);
    try {
      const res = await agentApi.playerStatus(token, { playerId: p.userId, status: 'active' });
      onDashboard(res.dashboard);
      setActionOk(`${p.username} unblocked`);
      await load();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not unblock');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Drawer
      open={!!playerId}
      onClose={onClose}
      title={
        p ? (
          <span className="flex flex-wrap items-center gap-2">
            <span>{p.username}</span>
            <Badge tone={p.status === 'blocked' ? 'red' : 'green'}>{p.status}</Badge>
          </span>
        ) : (
          'Player details'
        )
      }
    >
      {error && <ErrorNote>{error}</ErrorNote>}
      {actionOk && (
        <p className="mb-3 rounded-xl border border-emerald-500/30 bg-emerald-950/30 px-3 py-2 text-sm text-emerald-200">{actionOk}</p>
      )}
      {!p || !data ? (
        !error && <Loading />
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              ['Balance', tk(p.balance, 2), 'text-amber-300'],
              ['Deposited', tk(p.stats.deposited), 'text-emerald-300'],
              ['Withdrawn', tk(p.stats.withdrawn), 'text-rose-300'],
              ['Player P/L', `${p.net > 0 ? '+' : ''}${tk(p.net)}`, p.net > 0 ? 'text-rose-300' : 'text-emerald-300'],
            ].map(([label, val, cls]) => (
              <div key={label} className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
                <p className="text-[11px] text-slate-500">{label}</p>
                <p className={`truncate text-base font-bold tabular-nums ${cls}`}>{val}</p>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap gap-2">
            {p.status === 'blocked' ? (
              <Button variant="green" size="sm" busy={busy} onClick={unblock}>
                <ShieldCheck className="h-3.5 w-3.5" /> Unblock
              </Button>
            ) : (
              <Button variant="dangerGhost" size="sm" onClick={() => openDialog('block')}>
                <Ban className="h-3.5 w-3.5" /> Block
              </Button>
            )}
            <Button size="sm" onClick={() => openDialog('password')}>
              <KeyRound className="h-3.5 w-3.5" /> Reset password
            </Button>
            <Button size="sm" onClick={() => openDialog('note')}>
              Note
            </Button>
          </div>

          {p.status === 'blocked' && p.blockReason && <p className="text-sm text-rose-300">Blocked: {p.blockReason}</p>}
          {p.note && <p className="rounded-xl border border-slate-800 bg-slate-900/70 p-3 text-sm text-slate-300">{p.note}</p>}

          <Card title="Player info">
            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <KV label="Contact">{p.contact || '—'}</KV>
              <KV label="UID">
                <span className="font-mono text-xs">{p.userId}</span>
              </KV>
              <KV label="Joined">{when(p.createdAt)}</KV>
              <KV label="Last seen">{ago(p.lastSeenAt)}</KV>
              <KV label="Last IP">{p.lastIp || '—'}</KV>
              <KV label="Device">{p.lastDevice || '—'}</KV>
              <KV label="Total bets">{p.stats.bets.toLocaleString()}</KV>
              <KV label="Total staked">{tk(p.stats.staked)}</KV>
              <KV label="Total won">{tk(p.stats.won)}</KV>
            </dl>
          </Card>

          <Tabs
            value={tab}
            onChange={setTab}
            items={[
              { id: 'games', label: `Game history (${data.gameHistory.length})` },
              { id: 'ledger', label: `Wallet (${data.ledger.length})` },
              { id: 'deposits', label: `Deposits (${data.deposits.length})` },
              { id: 'withdrawals', label: `Withdrawals (${data.withdrawals.length})` },
              { id: 'footprints', label: `Activity (${data.footprints.length})` },
            ]}
          />

          <Card pad={false}>
            {tab === 'games' &&
              (data.gameHistory.length === 0 ? (
                <Empty>No game bets placed yet.</Empty>
              ) : (
                <ul className="divide-y divide-slate-800">
                  {data.gameHistory.map((b) => (
                    <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-sm">
                      <div className="flex items-center gap-2.5">
                        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-amber-500/15 text-amber-300">
                          <Gamepad2 className="h-4 w-4" />
                        </span>
                        <div>
                          <p className="font-semibold text-white">
                            {b.choice} · {tk(b.amount)}{' '}
                            <span className="text-xs font-normal text-slate-400">({INTERVAL_LABEL[b.interval] ?? `${b.interval}s`})</span>
                          </p>
                          <p className="font-mono text-[11px] text-slate-500">
                            Round {b.roundId} · {b.digit !== null ? `Result ${b.digit} (${b.digit >= 5 ? 'BIG' : 'SMALL'} · ${digitColor(b.digit)})` : 'Drawing'} ·{' '}
                            {when(b.at)}
                          </p>
                        </div>
                      </div>
                      <BetResultBadge bet={b} />
                    </li>
                  ))}
                </ul>
              ))}

            {tab === 'ledger' && <LedgerList items={data.ledger} />}
            {tab === 'footprints' && <FootprintList items={data.footprints} hideUser />}

            {tab === 'deposits' &&
              (data.deposits.length === 0 ? (
                <Empty>No deposits yet.</Empty>
              ) : (
                <ul className="divide-y divide-slate-800">
                  {data.deposits.map((d) => (
                    <li key={d.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                      <span className="min-w-0">
                        <span className="block font-semibold text-white">
                          {tk(d.amount)} · {d.method}
                        </span>
                        <span className="block truncate font-mono text-xs text-slate-500">
                          {d.trxId} · {when(d.createdAt)}
                        </span>
                      </span>
                      <Badge tone={d.status === 'approved' ? 'green' : d.status === 'pending' ? 'amber' : 'red'}>
                        {d.status === 'approved' ? `Credited ${tk(d.credited)}` : d.status}
                      </Badge>
                    </li>
                  ))}
                </ul>
              ))}

            {tab === 'withdrawals' &&
              (data.withdrawals.length === 0 ? (
                <Empty>No withdrawals yet.</Empty>
              ) : (
                <ul className="divide-y divide-slate-800">
                  {data.withdrawals.map((w) => (
                    <li key={w.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                      <span className="min-w-0">
                        <span className="block font-semibold text-white">
                          {tk(w.amount)} · {w.method}
                        </span>
                        <span className="block truncate font-mono text-xs text-slate-500">
                          {w.account} · {when(w.createdAt)}
                        </span>
                      </span>
                      <Badge tone={w.status === 'paid' ? 'green' : w.status === 'pending' ? 'amber' : w.status === 'task' ? 'blue' : 'red'}>
                        {w.status === 'paid' ? `Paid ${w.payoutTrx}` : w.status === 'task' ? 'Task set' : w.status}
                      </Badge>
                    </li>
                  ))}
                </ul>
              ))}
          </Card>

          <Dialog
            open={!!dialog}
            onClose={() => setDialog(null)}
            title={
              dialog === 'block'
                ? `Block ${p.username}`
                : dialog === 'password'
                  ? `Reset password · ${p.username}`
                  : `Note · ${p.username}`
            }
          >
            <form onSubmit={submitDialog} className="space-y-3">
              {dialog === 'block' && (
                <Field label="Reason (shown to player)">
                  <input value={reason} onChange={(e) => setReason(e.target.value.slice(0, 140))} placeholder="Account under review" className={inputCls} />
                </Field>
              )}
              {dialog === 'password' && (
                <Field label="New password (6–64 characters)">
                  <input
                    required
                    minLength={6}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Enter new password"
                    className={inputCls}
                  />
                </Field>
              )}
              {dialog === 'note' && (
                <Field label="Agent note">
                  <textarea value={note} onChange={(e) => setNote(e.target.value.slice(0, 500))} rows={4} className={`${inputCls} h-auto py-2`} />
                </Field>
              )}
              {actionError && <p className="text-sm text-rose-300">{actionError}</p>}
              <div className="flex justify-end gap-2 pt-1">
                <Button type="button" onClick={() => setDialog(null)}>
                  Cancel
                </Button>
                <Button type="submit" variant={dialog === 'block' ? 'red' : 'primary'} busy={busy}>
                  Confirm
                </Button>
              </div>
            </form>
          </Dialog>
        </div>
      )}
    </Drawer>
  );
};
