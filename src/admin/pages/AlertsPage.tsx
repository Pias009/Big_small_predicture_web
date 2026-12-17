import React, { useEffect, useMemo, useState } from 'react';
import { Bell, BellOff, BellRing, Brain, Check, CircleDollarSign, Flame, RotateCcw, Send, ShieldAlert, Trophy, Volume2, VolumeX } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  Empty,
  ErrorNote,
  Field,
  Loading,
  PageHeader,
  RefreshButton,
  Stat,
  Tabs,
  WarnNote,
  ago,
  inputCls,
  tk,
  useAction,
  useAdmin,
  useAdminContext,
  when,
  type Tone,
} from '../ui';
import { alertsApi, setSoundOn, soundOn, type AdminAlert, type AlertCategory, type AlertSettings, type Severity } from '../alertsClient';

const SEVERITY_TONE: Record<Severity, Tone> = { info: 'blue', warning: 'amber', critical: 'red' };
const SEVERITY_DOT: Record<Severity, string> = { info: 'bg-sky-400', warning: 'bg-amber-400', critical: 'bg-rose-500' };
const KIND_LABEL: Record<AdminAlert['kind'], string> = {
  deposit: 'Deposit',
  withdrawal: 'Withdrawal',
  big_win: 'Big win',
  lucky_player: 'Beyond chance',
  exposure: 'House exposure',
  volume_spike: 'Volume spike',
  house_loss_round: 'Round loss',
  house_loss_day: 'Daily loss',
  system: 'System',
};

type Filter = 'all' | AlertCategory;

const ScoreBar: React.FC<{ score: number; reasons?: AdminAlert['reasons'] }> = ({ score, reasons }) => {
  const pct = Math.round(score * 100);
  const color = score >= 0.75 ? 'bg-rose-500' : score >= 0.45 ? 'bg-amber-400' : 'bg-emerald-500';
  return (
    <div className="mt-2 space-y-1.5">
      <div className="flex items-center gap-2 text-[11px] text-slate-400">
        <Brain className="h-3.5 w-3.5 shrink-0 text-violet-300" />
        <span className="shrink-0">ML risk</span>
        <span className="h-1.5 w-24 overflow-hidden rounded-full bg-slate-800" role="meter" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
          <span className={`block h-full ${color}`} style={{ width: `${Math.max(3, pct)}%` }} />
        </span>
        <span className="font-semibold tabular-nums text-slate-200">{pct}%</span>
      </div>
      {!!reasons?.length && (
        <div className="flex flex-wrap gap-1">
          {reasons.map((r) => (
            <span key={r.label} className="rounded-md bg-slate-800/80 px-1.5 py-0.5 text-[11px] text-slate-300">
              {r.label}
            </span>
          ))}
        </div>
      )}
    </div>
  );
};

const AlertRow: React.FC<{ a: AdminAlert; unread: boolean; onUser: (id: string) => void; onAck: (id: string) => void; busy: boolean }> = ({ a, unread, onUser, onAck, busy }) => (
  <li className={`flex gap-3 px-4 py-3 ${unread ? 'bg-amber-500/[0.04]' : ''}`}>
    <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${SEVERITY_DOT[a.severity]} ${a.ack ? 'opacity-30' : ''}`} aria-hidden />
    <div className="min-w-0 flex-1">
      <div className="flex flex-wrap items-center gap-1.5">
        <Badge tone={SEVERITY_TONE[a.severity]}>{KIND_LABEL[a.kind]}</Badge>
        {unread && <Badge tone="amber">New</Badge>}
        <span className="text-[11px] text-slate-500" title={when(a.at)}>
          {ago(a.at)}
        </span>
      </div>
      <p className={`mt-1 text-sm font-semibold ${a.ack ? 'text-slate-400' : 'text-white'}`}>{a.title}</p>
      <p className="mt-0.5 break-words text-xs text-slate-400">{a.detail}</p>
      {a.score !== undefined && <ScoreBar score={a.score} reasons={a.reasons} />}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {a.userId && (
          <Button size="sm" onClick={() => onUser(a.userId!)}>
            {a.username || 'Player'}
          </Button>
        )}
        {a.ack ? (
          <span className="inline-flex items-center gap-1 text-[11px] text-emerald-300/80">
            <Check className="h-3.5 w-3.5" /> {a.ack.note || 'Handled'} · {a.ack.by} · {ago(a.ack.at)}
          </span>
        ) : (
          <Button size="sm" variant="ghost" busy={busy} onClick={() => onAck(a.id)}>
            <Check className="h-3.5 w-3.5" /> Mark handled
          </Button>
        )}
      </div>
    </div>
  </li>
);

const NumberField: React.FC<{ label: string; hint?: string; value: number; step?: number; onChange: (n: number) => void }> = ({ label, hint, value, step = 1, onChange }) => (
  <Field label={label} hint={hint}>
    <input type="number" inputMode="decimal" step={step} min={0} className={inputCls} value={Number.isFinite(value) ? value : ''} onChange={(e) => onChange(Number(e.target.value))} />
  </Field>
);

const SettingsCard: React.FC<{ settings: AlertSettings; channels: { telegram: boolean; webhook: boolean } }> = ({ settings, channels }) => {
  const run = useAction();
  const [s, setS] = useState(settings);
  const [busy, setBusy] = useState<'save' | 'test' | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => setS(settings), [settings]);
  const set = <K extends keyof AlertSettings>(k: K, v: AlertSettings[K]) => setS((prev) => ({ ...prev, [k]: v }));

  const save = async () => {
    setBusy('save');
    const err = await run((key) => alertsApi.saveSettings(s, key));
    setBusy(null);
    setMsg(err ? { ok: false, text: err } : { ok: true, text: 'Saved' });
  };
  const test = async () => {
    setBusy('test');
    const err = await run((key) => alertsApi.test(key));
    setBusy(null);
    setMsg(err ? { ok: false, text: err } : { ok: true, text: 'Test alert sent' });
  };

  return (
    <Card title="Alert rules">
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <NumberField label="Big win (৳)" hint="One round, one player" value={s.bigWin} onChange={(v) => set('bigWin', v)} />
          <NumberField label="Round exposure (৳)" hint="Worst-case house loss" value={s.exposure} onChange={(v) => set('exposure', v)} />
          <NumberField label="Round loss (৳)" value={s.roundLoss} onChange={(v) => set('roundLoss', v)} />
          <NumberField label="Daily loss (৳)" value={s.dayLoss} onChange={(v) => set('dayLoss', v)} />
          <NumberField label="Beyond-chance z" hint="3.5 ≈ 1 in 4,300" step={0.1} value={s.luckZ} onChange={(v) => set('luckZ', v)} />
          <NumberField label="…after bets" value={s.luckMinBets} onChange={(v) => set('luckMinBets', v)} />
          <NumberField label="Volume spike z" step={0.1} value={s.volumeZ} onChange={(v) => set('volumeZ', v)} />
          <NumberField label="Quiet deposits under (৳)" value={s.minDeposit} onChange={(v) => set('minDeposit', v)} />
        </div>
        <div className="space-y-2">
          {(
            [
              ['notifyDeposits', 'Notify on every deposit'],
              ['notifyWithdrawals', 'Notify on every withdrawal'],
            ] as const
          ).map(([k, label]) => (
            <label key={k} className="flex cursor-pointer items-center gap-2 text-sm text-slate-200">
              <input type="checkbox" className="h-4 w-4 accent-amber-500" checked={s[k]} onChange={(e) => set(k, e.target.checked)} />
              {label}
            </label>
          ))}
        </div>
        <Field label="Push to Telegram / webhook from">
          <select className={inputCls} value={s.pushMinSeverity} onChange={(e) => set('pushMinSeverity', e.target.value as Severity)}>
            <option value="info">Everything</option>
            <option value="warning">Warnings and critical</option>
            <option value="critical">Critical only</option>
          </select>
        </Field>
        <div className="flex flex-wrap gap-1.5 text-xs">
          <Badge tone={channels.telegram ? 'green' : 'slate'}>Telegram {channels.telegram ? 'connected' : 'off'}</Badge>
          <Badge tone={channels.webhook ? 'green' : 'slate'}>Webhook {channels.webhook ? 'connected' : 'off'}</Badge>
        </div>
        {!channels.telegram && (
          <p className="text-xs text-slate-500">
            For phone alerts, set <code className="text-slate-300">TELEGRAM_BOT_TOKEN</code> and <code className="text-slate-300">TELEGRAM_CHAT_ID</code> on the server and redeploy.
          </p>
        )}
        {msg && <p className={`text-xs ${msg.ok ? 'text-emerald-300' : 'text-rose-300'}`}>{msg.text}</p>}
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" busy={busy === 'save'} onClick={save}>
            Save rules
          </Button>
          <Button busy={busy === 'test'} onClick={test}>
            <Send className="h-4 w-4" /> Send test alert
          </Button>
        </div>
      </div>
    </Card>
  );
};

const MODEL_TITLE = { withdraw: 'Withdrawal risk model', deposit: 'Deposit risk model' } as const;
const NORMAL_LABEL: Record<string, string> = {
  deposit: 'Deposit',
  withdraw: 'Withdrawal',
  'pool:30': '30s round pool',
  'pool:60': '1m round pool',
  'pool:180': '3m round pool',
  'pool:300': '5m round pool',
};

const ModelsCard: React.FC<{ canEdit: boolean }> = ({ canEdit }) => {
  const { data, error } = useAdmin(alertsApi.models, 60_000);
  const run = useAction();
  const [busy, setBusy] = useState<string | null>(null);
  const reset = async (name: 'withdraw' | 'deposit') => {
    if (!window.confirm(`Forget everything the ${MODEL_TITLE[name].toLowerCase()} has learned and go back to its starting weights?`)) return;
    setBusy(name);
    await run((key) => alertsApi.resetModel(name, key));
    setBusy(null);
  };
  return (
    <Card title={<span className="inline-flex items-center gap-2"><Brain className="h-4 w-4 text-violet-300" /> What the models learned</span>}>
      {error && <ErrorNote>{error}</ErrorNote>}
      {!data ? (
        !error && <Loading />
      ) : (
        <div className="space-y-5">
          <p className="text-xs text-slate-500">
            Each approve or reject (and each SMS-gateway match) is a lesson: weights that grow mean your team rejects requests with that sign more often.
          </p>
          {data.models.map((m) => {
            const max = Math.max(1, ...m.features.map((ft) => Math.abs(ft.weight)));
            return (
              <div key={m.name} className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-white">{MODEL_TITLE[m.name]}</p>
                  {canEdit && m.samples > 0 && (
                    <Button size="sm" variant="dangerGhost" busy={busy === m.name} onClick={() => reset(m.name)}>
                      <RotateCcw className="h-3.5 w-3.5" /> Reset
                    </Button>
                  )}
                </div>
                <p className="text-xs text-slate-500">
                  {m.samples ? `Learned from ${m.samples.toLocaleString()} decisions (${m.positives.toLocaleString()} rejected), last ${ago(m.updatedAt)}` : 'Still on starting weights: no decisions yet'}
                </p>
                <ul className="space-y-1.5">
                  {m.features.map((ft) => (
                    <li key={ft.id} className="grid grid-cols-[1fr_5rem_2.5rem] items-center gap-2 text-xs">
                      <span className="truncate text-slate-300" title={ft.label}>
                        {ft.label}
                      </span>
                      <span className="h-1.5 overflow-hidden rounded-full bg-slate-800">
                        <span className={`block h-full ${ft.weight >= 0 ? 'bg-violet-400' : 'bg-emerald-400'}`} style={{ width: `${(Math.abs(ft.weight) / max) * 100}%` }} />
                      </span>
                      <span className={`text-right tabular-nums ${ft.weight > ft.prior + 0.05 ? 'text-rose-300' : ft.weight < ft.prior - 0.05 ? 'text-emerald-300' : 'text-slate-400'}`}>
                        {ft.weight.toFixed(1)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
          <div className="space-y-1.5">
            <p className="text-sm font-semibold text-white">Learned normal sizes</p>
            <ul className="space-y-1 text-xs">
              {data.normals.map((n) => (
                <li key={n.name} className="flex items-center justify-between gap-2">
                  <span className="text-slate-400">{NORMAL_LABEL[n.name] ?? n.name}</span>
                  <span className="tabular-nums text-slate-300">
                    {n.samples < 20 ? `learning (${n.samples})` : `~${tk(n.typical)} · unusual above ${tk(n.high)}`}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </Card>
  );
};

/** Every alert raised for this admin's sections, with the rules and the models behind them. */
export const AlertsPage: React.FC<{ onUser: (id: string) => void }> = ({ onUser }) => {
  const { adminKey } = useAdminContext();
  const { data, error, loading, reload } = useAdmin((k) => alertsApi.feed(k, 200), 15_000);
  const run = useAction();
  const [filter, setFilter] = useState<Filter>('all');
  const [openOnly, setOpenOnly] = useState(false);
  const [acking, setAcking] = useState<string | null>(null);
  const [sound, setSound] = useState(soundOn);
  const [permission, setPermission] = useState(() => (typeof Notification === 'undefined' ? 'unsupported' : Notification.permission));
  // Unread as of opening the page, so the "New" marks don't vanish the moment they're seen
  const [seenBefore, setSeenBefore] = useState<number | null>(null);

  useEffect(() => {
    if (!data) return;
    if (seenBefore === null) setSeenBefore(data.seenAt);
    const newest = data.alerts[0]?.at ?? 0;
    if (newest > data.seenAt) {
      alertsApi
        .seen(newest, adminKey)
        .then(() => window.dispatchEvent(new CustomEvent('apex_alerts_change')))
        .catch(() => {});
    }
  }, [data, adminKey, seenBefore]);

  const dayAgo = Date.now() - 86_400_000;
  const counts = useMemo(() => {
    const recent = (data?.alerts ?? []).filter((a) => a.at > dayAgo);
    return {
      critical: recent.filter((a) => a.severity === 'critical').length,
      money: recent.filter((a) => a.category === 'money').length,
      house: recent.filter((a) => a.category === 'house').length,
      players: recent.filter((a) => a.category === 'player').length,
      open: (data?.alerts ?? []).filter((a) => !a.ack && a.severity !== 'info').length,
    };
  }, [data, dayAgo]);

  const shown = (data?.alerts ?? []).filter((a) => (filter === 'all' || a.category === filter) && (!openOnly || !a.ack));

  const ack = async (id: string) => {
    setAcking(id);
    await run((key) => alertsApi.ack(id, '', key));
    setAcking(null);
  };

  const askPermission = async () => {
    if (typeof Notification === 'undefined') return;
    setPermission(await Notification.requestPermission());
  };

  return (
    <>
      <PageHeader
        title="Alerts & ML"
        sub="Deposits, withdrawals, big wins and house risk as they happen, scored by models that learn from your decisions"
        actions={
          <>
            <Button
              size="sm"
              onClick={() => {
                setSoundOn(!sound);
                setSound(!sound);
              }}
              aria-pressed={sound}
            >
              {sound ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />} Sound {sound ? 'on' : 'off'}
            </Button>
            {permission !== 'unsupported' && permission !== 'granted' && (
              <Button size="sm" variant="primary" onClick={askPermission} disabled={permission === 'denied'}>
                <BellRing className="h-4 w-4" /> {permission === 'denied' ? 'Notifications blocked' : 'Desktop notifications'}
              </Button>
            )}
            <RefreshButton loading={loading} onClick={reload} />
          </>
        }
      />
      {error && <ErrorNote>{error}</ErrorNote>}
      {permission === 'denied' && <WarnNote>This browser blocks notifications from the site. Allow them in the address bar's site settings to get alerts while the tab is in the background.</WarnNote>}

      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="Needs attention" value={data ? counts.open : '—'} icon={<Bell className="h-4 w-4" />} tone={counts.open ? 'amber' : 'slate'} sub="Warnings not yet handled" />
          <Stat label="Critical (24h)" value={data ? counts.critical : '—'} icon={<Flame className="h-4 w-4" />} tone={counts.critical ? 'red' : 'slate'} />
          <Stat label="Money alerts (24h)" value={data ? counts.money : '—'} icon={<CircleDollarSign className="h-4 w-4" />} tone="green" />
          <Stat label="House risk (24h)" value={data ? counts.house : '—'} icon={<ShieldAlert className="h-4 w-4" />} tone={counts.house ? 'red' : 'slate'} sub={data ? `${counts.players} player alerts` : undefined} />
        </div>

        <div className="grid gap-4 xl:grid-cols-3">
          <div className="min-w-0 space-y-3 xl:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Tabs<Filter>
                value={filter}
                onChange={setFilter}
                items={[
                  { id: 'all', label: 'All' },
                  { id: 'money', label: 'Money' },
                  { id: 'player', label: <span className="inline-flex items-center gap-1"><Trophy className="h-3.5 w-3.5" /> Winners</span> },
                  { id: 'house', label: 'House risk' },
                ]}
              />
              <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-300">
                <input type="checkbox" className="h-4 w-4 accent-amber-500" checked={openOnly} onChange={(e) => setOpenOnly(e.target.checked)} />
                Not handled only
              </label>
            </div>
            <Card pad={false}>
              {!data ? (
                !error && <Loading />
              ) : shown.length === 0 ? (
                <Empty>
                  <span className="inline-flex items-center gap-2">
                    <BellOff className="h-4 w-4" /> No alerts here yet.
                  </span>
                </Empty>
              ) : (
                <ul className="divide-y divide-slate-800">
                  {shown.map((a) => (
                    <AlertRow key={a.id} a={a} unread={seenBefore !== null && a.at > seenBefore} onUser={onUser} onAck={ack} busy={acking === a.id} />
                  ))}
                </ul>
              )}
            </Card>
          </div>

          <div className="min-w-0 space-y-4">
            {data?.canEdit && <SettingsCard settings={data.settings} channels={data.channels} />}
            <ModelsCard canEdit={!!data?.canEdit} />
          </div>
        </div>
      </div>
    </>
  );
};
