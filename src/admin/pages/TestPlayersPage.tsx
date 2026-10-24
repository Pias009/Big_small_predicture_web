import React, { useCallback, useEffect, useRef, useState } from 'react';
import { FlaskConical, Play, Plus, RotateCcw, ShieldCheck, Skull, Square, Trash2, TrendingDown, TrendingUp, Trophy, Wallet, Zap } from 'lucide-react';
import type { IntervalSeconds } from '../../types/game';
import { colorsOf, periodOf } from '../../engine/wingo';
import { fetchDraws } from '../../engine/drawSource';
import { liveApi } from '../../live/client';
import { referralApi } from '../../referral/client';
import { Badge, Button, Card, Empty, Field, PageHeader, Stat, Tabs, WarnNote, inputCls, tk, useAdminContext, type Tone } from '../ui';
import {
  MAX_PLAYERS,
  bestRandomDigit,
  createPlayers,
  newSet,
  outcomeOf,
  placeBets,
  randomDigit,
  settleBets,
  summarize,
  type DrawOption,
  type Limits,
  type Outcome,
  type PickMode,
  type PlayerSet,
  type RoundRow,
  type Strategy,
  type TestBet,
  type TestPlayer,
} from '../testPlayers';

type Mode = 'live' | 'instant';

/** Everything one run needs; kept in a ref so the timer loop doesn't re-render per player. */
interface Run {
  mode: Mode;
  drawOption: DrawOption;
  interval: IntervalSeconds;
  sets: PlayerSet[];
  players: TestPlayer[];
  rounds: RoundRow[];
  /** House total after every period, for the chart. */
  series: number[];
  houseTotal: number;
  limits: Limits;
  turnover: number;
  /** Server clock − device clock. */
  offset: number;
  lastBetStart: number;
  /** Bets waiting for their period's result. */
  pending: { startMs: number; bets: TestBet[]; refused: number } | null;
  status: 'running' | 'finished' | 'stopped';
  error: string | null;
  startedAt: number;
}

const STORE = 'apex_test_sets';
const LOCK_MS = 5000;
const INSTANT_MAX_ROUNDS = 100_000;
const ROUND_ROWS = 300;

const PRESETS: { label: string; sets: Partial<PlayerSet>[] }[] = [
  {
    label: 'Small vs big players',
    sets: [
      { name: 'Small', count: 20, deposit: 100, stake: 2 },
      { name: 'Big', count: 5, deposit: 1000, stake: 10 },
    ],
  },
  { label: 'Martingale', sets: [{ name: 'Martingale', count: 20, deposit: 1000, stake: 10, strategy: 'martingale', pick: 'BIG' }] },
  { label: 'Whale on numbers', sets: [{ name: 'Whale', count: 1, deposit: 200_000, stake: 20_000, pick: 'NUMBER', rounds: 120 }] },
  {
    label: 'Busy table',
    sets: [
      { name: 'Casual', count: 40, deposit: 300, stake: 10, betRate: 70, rounds: 120 },
      { name: 'Regular', count: 15, deposit: 2000, stake: 5, strategy: 'percent', betRate: 80, rounds: 120 },
      { name: 'Colour', count: 10, deposit: 1000, stake: 50, pick: 'GREEN', betRate: 60, rounds: 120 },
      { name: 'Numbers', count: 10, deposit: 500, stake: 20, pick: 'NUMBER', betRate: 50, rounds: 120 },
    ],
  },
];

const PICKS: { id: PickMode; label: string }[] = [
  { id: 'BIG_OR_SMALL', label: 'Big/Small mix' },
  { id: 'BIG', label: 'Always Big' },
  { id: 'SMALL', label: 'Always Small' },
  { id: 'GREEN', label: 'Green' },
  { id: 'RED', label: 'Red' },
  { id: 'VIOLET', label: 'Violet' },
  { id: 'NUMBER', label: 'Random number' },
];
const STRATEGIES: { id: Strategy; label: string; stake: string }[] = [
  { id: 'flat', label: 'Flat stake', stake: 'Stake ৳' },
  { id: 'percent', label: '% of balance', stake: 'Stake % of balance' },
  { id: 'martingale', label: 'Martingale (double after loss)', stake: 'Base stake ৳' },
];

const loadSets = (): PlayerSet[] => {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE) || 'null');
    if (Array.isArray(saved) && saved.length) return saved.map((s) => newSet(s));
  } catch {
    /* storage blocked or bad JSON: start from the preset */
  }
  return PRESETS[0].sets.map((s) => newSet(s));
};

const NumInput: React.FC<{ value: number; onChange: (n: number) => void; min?: number; max?: number; step?: number; disabled?: boolean }> = ({
  value,
  onChange,
  min = 0,
  max,
  step = 1,
  disabled,
}) => (
  <input
    type="number"
    inputMode="decimal"
    className={inputCls}
    value={Number.isFinite(value) ? value : ''}
    min={min}
    max={max}
    step={step}
    disabled={disabled}
    onChange={(e) => {
      const n = Number(e.target.value);
      onChange(Math.min(max ?? Infinity, Math.max(min, Number.isFinite(n) ? n : min)));
    }}
  />
);

const DigitBall: React.FC<{ digit: number }> = ({ digit }) => {
  const c = colorsOf(digit);
  const bg = c.includes('violet') ? (c.includes('red') ? 'from-rose-500 to-violet-500' : 'from-emerald-500 to-violet-500') : c[0] === 'red' ? 'from-rose-500 to-rose-600' : 'from-emerald-500 to-emerald-600';
  return <span className={`inline-grid h-7 w-7 place-items-center rounded-full bg-gradient-to-br text-xs font-bold text-white ${bg}`}>{digit}</span>;
};

/** House result after each period; downsampled to keep the path small. */
const Chart: React.FC<{ series: number[] }> = ({ series }) => {
  if (series.length < 2) return <Empty>The chart fills in as periods settle.</Empty>;
  const step = Math.max(1, Math.ceil(series.length / 400));
  const pts = series.filter((_, i) => i % step === 0 || i === series.length - 1);
  const lo = Math.min(0, ...pts);
  const hi = Math.max(0, ...pts);
  const W = 600;
  const H = 160;
  const y = (v: number) => (hi === lo ? H / 2 : H - ((v - lo) / (hi - lo)) * H);
  const path = pts.map((v, i) => `${i ? 'L' : 'M'}${((i / (pts.length - 1)) * W).toFixed(1)},${y(v).toFixed(1)}`).join('');
  const last = series[series.length - 1];
  return (
    <div className="space-y-1">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-40 w-full" role="img" aria-label="House result over time">
        <line x1="0" x2={W} y1={y(0)} y2={y(0)} className="stroke-slate-600" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />
        <path d={path} fill="none" strokeWidth="2" vectorEffect="non-scaling-stroke" className={last < 0 ? 'stroke-rose-400' : 'stroke-emerald-400'} />
      </svg>
      <div className="flex justify-between text-[11px] tabular-nums text-slate-500">
        <span>high {tk(hi)}</span>
        <span>{series.length.toLocaleString()} periods</span>
        <span>low {tk(lo)}</span>
      </div>
    </div>
  );
};

const share = (n: number, of: number) => (of ? `${Math.round((n / of) * 100)}%` : '0%');

/** "19 min" for 38 periods of 30s */
const timeLabel = (n: number, interval: number) => {
  const min = (n * interval) / 60;
  return min < 60 ? `${Math.round(min)} min` : `${(min / 60).toFixed(1)} h`;
};

/** "38 periods (19 min)" */
const periodsLabel = (n: number, interval: number) => `${n} periods (${timeLabel(n, interval)})`;

const stakeLabel = (s: PlayerSet) => (s.strategy === 'percent' ? `${s.stake}% of balance` : s.strategy === 'martingale' ? `${tk(s.stake)} doubling` : tk(s.stake));

const OUTCOME: Record<Outcome, { label: string; tone: Tone; bar: string }> = {
  wiped: { label: 'Wiped out', tone: 'red', bar: 'bg-rose-500' },
  losing: { label: 'Losing', tone: 'amber', bar: 'bg-amber-500' },
  even: { label: 'Even', tone: 'slate', bar: 'bg-slate-500' },
  winning: { label: 'Winning', tone: 'green', bar: 'bg-emerald-500' },
};

/** Share of accounts wiped out, losing, even and winning, with the money behind each. */
const Outcomes: React.FC<{ summary: ReturnType<typeof summarize>; interval: number }> = ({ summary: t, interval }) => {
  const rows: { o: Outcome; n: number; money: string }[] = [
    { o: 'wiped', n: t.broke, money: t.broke ? `-${tk(t.wipedDeposits)} deposits gone` : '' },
    { o: 'losing', n: t.inLoss, money: t.inLoss ? `-${tk(t.losersDown, 2)}` : '' },
    { o: 'even', n: t.even, money: '' },
    { o: 'winning', n: t.inProfit, money: t.inProfit ? `+${tk(t.winnersUp, 2)}` : '' },
  ];
  return (
    <div className="space-y-3">
      <div className="flex h-4 gap-0.5 overflow-hidden rounded-full bg-slate-800">
        {rows.map((x) => x.n > 0 && <div key={x.o} className={OUTCOME[x.o].bar} style={{ width: `${(x.n / t.players) * 100}%` }} title={`${OUTCOME[x.o].label}: ${x.n}`} />)}
      </div>
      <ul className="divide-y divide-slate-800">
        {rows.map((x) => (
          <li key={x.o} className="flex items-center gap-3 py-2 text-sm">
            <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${OUTCOME[x.o].bar}`} />
            <span className="flex-1 text-slate-300">{OUTCOME[x.o].label}</span>
            <span className="truncate text-xs tabular-nums text-slate-500">{x.money}</span>
            <span className="w-24 shrink-0 text-right font-semibold tabular-nums text-white">
              {x.n} <span className="text-xs font-normal text-slate-500">· {share(x.n, t.players)}</span>
            </span>
          </li>
        ))}
      </ul>
      {t.broke > 0 && (
        <p className="text-xs text-slate-500">
          Fastest wipe-out after {periodsLabel(t.wipeFastest!, interval)}; half of the wiped accounts were gone within {periodsLabel(t.wipeMedian!, interval)}.
        </p>
      )}
    </div>
  );
};

/** Dev only: inject groups of test players into the game and watch the house result live. */
export const TestPlayersPage: React.FC = () => {
  const { adminKey } = useAdminContext();
  const [sets, setSets] = useState<PlayerSet[]>(loadSets);
  const [mode, setMode] = useState<Mode>('live');
  const [drawOption, setDrawOption] = useState<DrawOption>('best_random');
  const [interval, setIntervalSec] = useState<IntervalSeconds>(30);
  const [useLimits, setUseLimits] = useState(true);
  const [filter, setFilter] = useState<Outcome | 'all'>('all');
  const [, setVersion] = useState(0);
  const [now, setNow] = useState(Date.now());
  const run = useRef<Run | null>(null);
  const busy = useRef(false);
  const bump = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    try {
      localStorage.setItem(STORE, JSON.stringify(sets));
    } catch {
      /* not saved: fine for this visit */
    }
  }, [sets]);

  const totalPlayers = sets.reduce((s, x) => s + x.count, 0);
  const r = run.current;
  const running = r?.status === 'running';

  const settle = useCallback((startMs: number, bets: TestBet[], refused: number, digit: number, isProtected = false) => {
    const cur = run.current!;
    const res = settleBets(cur.players, cur.sets, bets, digit);
    cur.houseTotal = Math.round((cur.houseTotal + res.house) * 100) / 100;
    cur.series.push(cur.houseTotal);
    cur.rounds.unshift({ startMs, digit, bets: bets.length, players: res.players, staked: res.staked, paid: res.paid, house: res.house, houseTotal: cur.houseTotal, refused, isProtected });
    if (cur.rounds.length > ROUND_ROWS) cur.rounds.length = ROUND_ROWS;
    if (!cur.players.some((p) => p.status === 'playing')) cur.status = 'finished';
  }, []);

  // Live mode: bet at the start of each real period, settle on the period's real result
  useEffect(() => {
    if (!running || r?.mode !== 'live') return;
    const step = async () => {
      const cur = run.current;
      if (!cur || cur.status !== 'running' || busy.current) return;
      const len = cur.interval * 1000;
      const t = Date.now() + cur.offset;
      setNow(t);

      if (cur.pending && cur.pending.startMs + len <= t) {
        busy.current = true;
        const back = Math.min(50, Math.floor((t - cur.pending.startMs) / len) + 1);
        const data = await fetchDraws(cur.interval, back);
        busy.current = false;
        const hit = data?.results.find((x) => x.startMs === cur.pending!.startMs);
        if (hit) {
          cur.offset = data!.offset;
          settle(cur.pending.startMs, cur.pending.bets, cur.pending.refused, hit.digit);
          cur.pending = null;
          cur.error = null;
        } else if (t - cur.pending.startMs - len > 60_000) {
          // No result after a minute: give the stakes back and carry on
          const byId = new Map(cur.players.map((p) => [p.id, p]));
          cur.pending.bets.forEach((b) => {
            const p = byId.get(b.playerId);
            if (p) (p.balance += b.amount), (p.staked -= b.amount), p.bets--;
          });
          cur.pending = null;
          cur.error = 'A period’s result never arrived from /api/draw, so its bets were refunded.';
        } else if (!data) {
          cur.error = 'Can’t reach /api/draw. Retrying… (Instant mode works without it.)';
        }
        bump();
      }

      const start = Math.floor(t / len) * len;
      if (!cur.pending && start > cur.lastBetStart && start + len - t > LOCK_MS && cur.status === 'running') {
        cur.lastBetStart = start;
        const { bets, refused } = placeBets(cur.players, cur.sets, cur.limits);
        cur.pending = { startMs: start, bets, refused };
        bump();
      }
    };
    const timer = setInterval(step, 500);
    step();
    return () => clearInterval(timer);
  }, [running, r?.mode, settle, bump]);

  const start = async () => {
    const snapshot = sets.map((s) => ({ ...s }));
    const [limits, turnover, sync] = await Promise.all([
      useLimits
        ? liveApi
            .admin(interval, adminKey)
            .then((d) => ({ maxStake: d.settings.maxStake, payoutCap: d.settings.payoutCap }))
            .catch(() => ({ maxStake: null, payoutCap: null }))
        : { maxStake: null, payoutCap: null },
      referralApi
        .config()
        .then((c) => c.config.turnoverMultiplier)
        .catch(() => 1),
      mode === 'live' ? fetchDraws(interval, 1) : null,
    ]);
    run.current = {
      mode,
      drawOption,
      interval,
      sets: snapshot,
      players: createPlayers(snapshot),
      rounds: [],
      series: [],
      houseTotal: 0,
      limits,
      turnover,
      offset: sync?.offset ?? 0,
      lastBetStart: 0,
      pending: null,
      status: 'running',
      error: mode === 'live' && !sync ? 'Can’t reach /api/draw. Retrying… (Instant mode works without it.)' : null,
      startedAt: Date.now(),
    };
    bump();
    if (mode === 'instant') runInstant();
  };

  // Instant mode: play every period back to back on random results, in chunks so the page stays responsive
  const runInstant = () => {
    const cur = run.current!;
    let played = 0;
    const startMs = Math.floor(Date.now() / (cur.interval * 1000)) * cur.interval * 1000;
    const chunk = () => {
      if (run.current !== cur || cur.status !== 'running') return;
      const until = performance.now() + 30;
      while (cur.status === 'running' && performance.now() < until) {
        if (played >= INSTANT_MAX_ROUNDS) {
          cur.status = 'finished';
          break;
        }
        const { bets, refused } = placeBets(cur.players, cur.sets, cur.limits);
        let digit: number;
        let isProtected = false;
        if (cur.drawOption === 'best_random') {
          const res = bestRandomDigit(bets, cur.houseTotal);
          digit = res.digit;
          isProtected = res.isProtected;
        } else {
          digit = randomDigit();
        }
        settle(startMs + played * cur.interval * 1000, bets, refused, digit, isProtected);
        played++;
      }
      bump();
      if (cur.status === 'running') setTimeout(chunk, 0);
    };
    chunk();
  };

  const stop = () => {
    const cur = run.current;
    if (!cur) return;
    // Bets still waiting on a result go back to their players
    if (cur.pending) {
      const byId = new Map(cur.players.map((p) => [p.id, p]));
      cur.pending.bets.forEach((b) => {
        const p = byId.get(b.playerId);
        if (p) (p.balance += b.amount), (p.staked -= b.amount), p.bets--;
      });
      cur.pending = null;
    }
    cur.status = 'stopped';
    bump();
  };

  const update = (id: string, patch: Partial<PlayerSet>) => setSets((xs) => xs.map((s) => (s.id === id ? { ...s, ...patch } : s)));

  const all = r ? summarize(r.players) : null;
  // Wiped: fastest first · losing: deepest first · everything else: best first
  const shown = r
    ? r.players
        .filter((p) => filter === 'all' || outcomeOf(p) === filter)
        .sort((a, b) =>
          filter === 'wiped' ? (a.brokeAt ?? 0) - (b.brokeAt ?? 0) : filter === 'losing' ? a.balance - a.deposit - (b.balance - b.deposit) : b.balance - b.deposit - (a.balance - a.deposit)
        )
    : [];
  const len = interval * 1000;
  const periodStart = Math.floor(now / len) * len;
  const pendingStaked = r?.pending ? r.pending.bets.reduce((s, b) => s + b.amount, 0) : 0;

  return (
    <>
      <PageHeader
        title="Test players"
        sub="Developer tool · fake players on the real game rules"
        actions={<Badge tone="violet"><FlaskConical className="h-3 w-3" /> DEV ONLY</Badge>}
      />
      <WarnNote>
        Test players are local to this browser. They are never shown on the public live table, never get a wallet, and never count towards the house stats.
        In Live mode they are paid on each period&rsquo;s real result from /api/draw (the same number real players get).
      </WarnNote>

      <div className="space-y-4">
        <Card
          title={`Player sets · ${totalPlayers.toLocaleString()} players`}
          actions={
            <div className="flex flex-wrap gap-2">
              {PRESETS.map((p) => (
                <Button key={p.label} size="sm" disabled={running} onClick={() => setSets(p.sets.map((s) => newSet(s)))}>
                  {p.label}
                </Button>
              ))}
              <Button size="sm" variant="primary" disabled={running} onClick={() => setSets((xs) => [...xs, newSet({ name: `Set ${xs.length + 1}` })])}>
                <Plus className="h-4 w-4" /> Add set
              </Button>
            </div>
          }
        >
          {sets.length === 0 ? (
            <Empty>Add a set of players to start.</Empty>
          ) : (
            <div className="space-y-3">
              {sets.map((s) => (
                <fieldset key={s.id} disabled={running} className="grid grid-cols-2 gap-3 rounded-xl border border-slate-800 p-3 sm:grid-cols-4 xl:grid-cols-9">
                  <Field label="Name">
                    <input className={inputCls} value={s.name} maxLength={20} onChange={(e) => update(s.id, { name: e.target.value })} />
                  </Field>
                  <Field label="Players">
                    <NumInput value={s.count} min={1} max={MAX_PLAYERS} onChange={(n) => update(s.id, { count: Math.round(n) })} />
                  </Field>
                  <Field label="Deposit ৳">
                    <NumInput value={s.deposit} min={1} max={100_000_000} onChange={(n) => update(s.id, { deposit: n })} />
                  </Field>
                  <Field label="Strategy">
                    <select className={inputCls} value={s.strategy} onChange={(e) => update(s.id, { strategy: e.target.value as Strategy })}>
                      {STRATEGIES.map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.label}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label={STRATEGIES.find((x) => x.id === s.strategy)!.stake}>
                    <NumInput value={s.stake} min={0.01} max={s.strategy === 'percent' ? 100 : 100_000_000} step={0.01} onChange={(n) => update(s.id, { stake: n })} />
                  </Field>
                  <Field label="Bets on">
                    <select className={inputCls} value={s.pick} onChange={(e) => update(s.id, { pick: e.target.value as PickMode })}>
                      {PICKS.map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.label}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Bet rate %">
                    <NumInput value={s.betRate} min={0} max={100} onChange={(n) => update(s.id, { betRate: n })} />
                  </Field>
                  <Field label="Rounds">
                    <NumInput value={s.rounds} min={1} max={INSTANT_MAX_ROUNDS} onChange={(n) => update(s.id, { rounds: Math.round(n) })} />
                  </Field>
                  <div className="flex items-end">
                    <Button variant="dangerGhost" className="w-full" onClick={() => setSets((xs) => xs.filter((x) => x.id !== s.id))} aria-label={`Remove ${s.name}`}>
                      <Trash2 className="h-4 w-4" /> Remove
                    </Button>
                  </div>
                </fieldset>
              ))}
            </div>
          )}
          {totalPlayers > MAX_PLAYERS && <p className="mt-3 text-xs text-amber-300">Only the first {MAX_PLAYERS.toLocaleString()} players are created.</p>}
        </Card>

        <Card title="Run">
          <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-1">
              <span className="text-xs font-medium text-slate-400">Mode</span>
              <Tabs<Mode>
                value={mode}
                onChange={(m) => !running && setMode(m)}
                items={[
                  { id: 'live', label: 'Live (real periods)' },
                  { id: 'instant', label: 'Instant (random draws)' },
                ]}
              />
            </div>
            <div className="space-y-1">
              <span className="text-xs font-medium text-slate-400">Draw Algorithm</span>
              <Tabs<DrawOption>
                value={drawOption}
                onChange={(opt) => !running && setDrawOption(opt)}
                items={[
                  { id: 'best_random', label: '🔥 Best Random (Anti-Minus)' },
                  { id: 'pure_random', label: '🎲 Pure Random (0-9)' },
                ]}
              />
            </div>
            <Field label="Table">
              <select className={inputCls} value={interval} disabled={running} onChange={(e) => setIntervalSec(Number(e.target.value) as IntervalSeconds)}>
                {[30, 60, 180, 300].map((i) => (
                  <option key={i} value={i}>
                    {i < 60 ? `${i}s` : `${i / 60} min`}
                  </option>
                ))}
              </select>
            </Field>
            <label className="flex h-10 items-center gap-2 text-sm text-slate-300">
              <input type="checkbox" checked={useLimits} disabled={running} onChange={(e) => setUseLimits(e.target.checked)} className="h-4 w-4 accent-amber-500" />
              Apply the table&rsquo;s max stake &amp; payout cap
            </label>
            <div className="ml-auto flex gap-2">
              {running ? (
                <Button variant="red" onClick={stop}>
                  <Square className="h-4 w-4" /> Stop
                </Button>
              ) : (
                <Button variant="primary" disabled={!sets.length} onClick={start}>
                  {mode === 'live' ? <Play className="h-4 w-4" /> : <Zap className="h-4 w-4" />} {r ? 'Run again' : 'Fire players'}
                </Button>
              )}
              {r && !running && (
                <Button onClick={() => ((run.current = null), bump())}>
                  <RotateCcw className="h-4 w-4" /> Clear
                </Button>
              )}
            </div>
          </div>
          {drawOption === 'best_random' ? (
            <div className="mt-3 flex items-start gap-2.5 rounded-xl border border-emerald-500/30 bg-emerald-950/20 p-2.5 text-xs text-emerald-200">
              <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-400 mt-0.5" />
              <div>
                <strong className="font-semibold text-white">Best Random Option (House Protection Active):</strong> Admin never gets into minus (&ldquo;admin dont get -&rdquo;). If about to go minus, users take the loss and the less-bet side wins (&ldquo;make the less side make win&rdquo;) to guarantee house profitability.
              </div>
            </div>
          ) : (
            <p className="mt-3 text-xs text-slate-500">
              Pure Random mode plays every round on raw uniform 0-9 digits without house balance protection.
            </p>
          )}
        </Card>

        {r && all && (
          <>
            {r.error && <WarnNote>{r.error}</WarnNote>}
            <div className="flex flex-wrap items-center gap-2 text-sm text-slate-400">
              <Badge tone={r.status === 'running' ? 'green' : r.status === 'finished' ? 'blue' : 'slate'}>{r.status}</Badge>
              <Badge tone={r.drawOption === 'best_random' ? 'green' : 'slate'}>
                {r.drawOption === 'best_random' ? '🔥 Best Random (Anti-Minus)' : '🎲 Pure Random'}
              </Badge>
              <span>
                {r.mode === 'live' ? 'Live' : 'Instant'} · {r.interval}s table · {r.series.length.toLocaleString()} periods settled · {all.playing} still playing
              </span>
              {r.mode === 'live' && running && (
                <span className="tabular-nums">
                  · period {periodOf({ starts_at: new Date(periodStart).toISOString(), interval_seconds: interval })}, result in {Math.max(0, Math.ceil((periodStart + len - now) / 1000))}s
                  {r.pending && ` · ${r.pending.bets.length} bets, ${tk(pendingStaked)} waiting`}
                </span>
              )}
              <span>
                · limits: max stake {r.limits.maxStake ? tk(r.limits.maxStake) : 'none'}, payout cap {r.limits.payoutCap ? tk(r.limits.payoutCap) : 'none'}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
              <Stat
                label="House result (test only)"
                value={<span className={r.houseTotal < 0 ? 'text-rose-300' : 'text-emerald-300'}>{tk(r.houseTotal, 2)}</span>}
                icon={r.houseTotal < 0 ? <TrendingDown className="h-4 w-4" /> : <TrendingUp className="h-4 w-4" />}
                tone={r.houseTotal < 0 ? 'red' : 'green'}
                sub={all.staked ? `${((r.houseTotal / all.staked) * 100).toFixed(2)}% of ${tk(all.staked)} bet` : 'No bets settled yet'}
              />
              <Stat
                label="Wiped out"
                value={`${all.broke} · ${share(all.broke, all.players)}`}
                icon={<Skull className="h-4 w-4" />}
                tone="red"
                sub={all.broke ? `${tk(all.wipedDeposits)} deposits gone · median ${timeLabel(all.wipeMedian!, r.interval)}` : 'No account has run out yet'}
              />
              <Stat
                label="Winning accounts"
                value={`${all.inProfit} · ${share(all.inProfit, all.players)}`}
                icon={<Trophy className="h-4 w-4" />}
                tone="green"
                sub={all.inProfit ? `+${tk(all.winnersUp, 2)} above their deposits` : 'Nobody is ahead'}
              />
              <Stat
                label="Losing, money left"
                value={`${all.inLoss} · ${share(all.inLoss, all.players)}`}
                icon={<Wallet className="h-4 w-4" />}
                tone="amber"
                sub={all.inLoss ? `-${tk(all.losersDown, 2)} below their deposits` : '—'}
              />
              <Stat
                label="Can withdraw (turnover met)"
                value={r.players.filter((p) => p.balance >= 1 && p.staked >= p.deposit * r.turnover).length}
                icon={<FlaskConical className="h-4 w-4" />}
                tone="violet"
                sub={`needs ${r.turnover}× deposit wagered`}
              />
            </div>

            <div className="grid gap-4 xl:grid-cols-2">
              <Card title="House result over time" className="min-w-0">
                <Chart series={r.series} />
              </Card>
              <Card title={`Account outcomes · ${all.players.toLocaleString()} accounts`} className="min-w-0">
                <Outcomes summary={all} interval={r.interval} />
              </Card>
            </div>

            <Card title="Outcome board · by deposit and stake" pad={false}>
              <div className="overflow-x-auto">
                <table className="w-full whitespace-nowrap text-sm">
                  <thead className="text-left text-xs text-slate-500">
                    <tr className="border-b border-slate-800">
                      <th className="px-4 py-2 font-medium">Set</th>
                      <th className="px-2 py-2 text-right font-medium">Deposit</th>
                      <th className="px-2 py-2 text-right font-medium">Stake</th>
                      <th className="px-2 py-2 font-medium">Bets on</th>
                      <th className="px-2 py-2 text-right font-medium">Wiped out</th>
                      <th className="px-2 py-2 text-right font-medium">Winning</th>
                      <th className="px-2 py-2 text-right font-medium">Losing</th>
                      <th className="px-2 py-2 text-right font-medium" title="Median time until an account in this set ran out">Wiped after</th>
                      <th className="px-2 py-2 text-right font-medium">Total bet</th>
                      <th className="px-4 py-2 text-right font-medium">House</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800 tabular-nums">
                    {r.sets.map((s) => {
                      const t = summarize(r.players.filter((p) => p.setId === s.id));
                      return (
                        <tr key={s.id}>
                          <td className="px-4 py-2 text-slate-200">
                            {s.name} <span className="text-xs text-slate-500">×{t.players}</span>
                          </td>
                          <td className="px-2 py-2 text-right">{tk(s.deposit)}</td>
                          <td className="px-2 py-2 text-right">{stakeLabel(s)}</td>
                          <td className="px-2 py-2 text-slate-400">{PICKS.find((x) => x.id === s.pick)?.label}</td>
                          <td className="px-2 py-2 text-right text-rose-300">
                            {t.broke} <span className="text-xs text-slate-500">{share(t.broke, t.players)}</span>
                          </td>
                          <td className="px-2 py-2 text-right text-emerald-300">
                            {t.inProfit} <span className="text-xs text-slate-500">{share(t.inProfit, t.players)}</span>
                          </td>
                          <td className="px-2 py-2 text-right text-amber-300">
                            {t.inLoss} <span className="text-xs text-slate-500">{share(t.inLoss, t.players)}</span>
                          </td>
                          <td className="px-2 py-2 text-right text-slate-400">{t.wipeMedian === null ? '—' : periodsLabel(t.wipeMedian, r.interval)}</td>
                          <td className="px-2 py-2 text-right">{tk(t.staked)}</td>
                          <td className={`px-4 py-2 text-right font-semibold ${t.house < 0 ? 'text-rose-300' : 'text-emerald-300'}`}>{tk(t.house, 2)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Card>

            <div className="grid gap-4">
              <Card title={`Periods (latest ${Math.min(r.rounds.length, ROUND_ROWS)})`} pad={false} className="min-w-0">
                {r.rounds.length === 0 ? (
                  <Empty>{r.mode === 'live' ? 'Waiting for the first period to end…' : 'No periods yet.'}</Empty>
                ) : (
                  <div className="max-h-[28rem] overflow-auto">
                    <table className="w-full whitespace-nowrap text-sm">
                      <thead className="sticky top-0 bg-slate-900 text-left text-xs text-slate-500">
                        <tr className="border-b border-slate-800">
                          <th className="px-4 py-2 font-medium">Period</th>
                          <th className="px-2 py-2 font-medium">Result</th>
                          <th className="px-2 py-2 text-right font-medium">Bets</th>
                          <th className="px-2 py-2 text-right font-medium">Staked</th>
                          <th className="px-2 py-2 text-right font-medium">Paid</th>
                          <th className="px-2 py-2 text-right font-medium">House</th>
                          <th className="px-4 py-2 text-right font-medium">Total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800 tabular-nums">
                        {r.rounds.map((row) => (
                          <tr key={row.startMs}>
                            <td className="px-4 py-1.5 font-mono text-xs text-slate-400">{periodOf({ starts_at: new Date(row.startMs).toISOString(), interval_seconds: r.interval }).slice(-6)}</td>
                            <td className="px-2 py-1.5">
                              <span className="flex items-center gap-1.5">
                                <DigitBall digit={row.digit} />
                                <span className="text-xs text-slate-400">{row.digit >= 5 ? 'Big' : 'Small'}</span>
                                {row.isProtected && (
                                  <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-300 border border-amber-500/30" title="Anti-minus protection intervened: Less-bet side made to win">
                                    🛡️ Less side win
                                  </span>
                                )}
                              </span>
                            </td>
                            <td className="px-2 py-1.5 text-right">
                              {row.bets}
                              {row.refused > 0 && <span className="text-xs text-amber-300"> +{row.refused} refused</span>}
                            </td>
                            <td className="px-2 py-1.5 text-right">{tk(row.staked)}</td>
                            <td className="px-2 py-1.5 text-right">{tk(row.paid)}</td>
                            <td className={`px-2 py-1.5 text-right ${row.house < 0 ? 'text-rose-300' : 'text-emerald-300'}`}>{tk(row.house, 2)}</td>
                            <td className={`px-4 py-1.5 text-right font-semibold ${row.houseTotal < 0 ? 'text-rose-300' : 'text-emerald-300'}`}>{tk(row.houseTotal)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Card>

              <Card
                title="Accounts"
                pad={false}
                className="min-w-0"
                actions={
                  <Tabs<Outcome | 'all'>
                    value={filter}
                    onChange={setFilter}
                    items={[
                      { id: 'all', label: `All ${all.players}` },
                      { id: 'wiped', label: `Wiped ${all.broke}` },
                      { id: 'winning', label: `Winning ${all.inProfit}` },
                      { id: 'losing', label: `Losing ${all.inLoss}` },
                    ]}
                  />
                }
              >
                <div className="max-h-[28rem] overflow-auto">
                  {shown.length === 0 ? (
                    <Empty>No accounts here yet.</Empty>
                  ) : (
                    <table className="w-full whitespace-nowrap text-sm">
                      <thead className="sticky top-0 bg-slate-900 text-left text-xs text-slate-500">
                        <tr className="border-b border-slate-800">
                          <th className="px-4 py-2 font-medium">Player</th>
                          <th className="px-2 py-2 text-right font-medium">Deposit</th>
                          <th className="px-2 py-2 text-right font-medium">Total bet</th>
                          <th className="px-2 py-2 text-right font-medium">Balance</th>
                          <th className="px-2 py-2 text-right font-medium">Net</th>
                          <th className="px-2 py-2 text-right font-medium" title="Longest losing streak">Streak</th>
                          <th className="px-4 py-2 text-right font-medium">Outcome</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800 tabular-nums">
                        {shown.slice(0, 200).map((p) => {
                          const net = p.balance - p.deposit;
                          const o = outcomeOf(p);
                          return (
                            <tr key={p.id}>
                              <td className="max-w-[9rem] truncate px-4 py-1.5 text-slate-200">{p.name}</td>
                              <td className="px-2 py-1.5 text-right">{tk(p.deposit)}</td>
                              <td className="px-2 py-1.5 text-right">
                                {tk(p.staked)} <span className="text-xs text-slate-500">· {p.bets}</span>
                              </td>
                              <td className="px-2 py-1.5 text-right">{tk(p.balance, 2)}</td>
                              <td className={`px-2 py-1.5 text-right ${net < 0 ? 'text-rose-300' : net > 0 ? 'text-emerald-300' : 'text-slate-400'}`}>
                                {net > 0 ? '+' : ''}
                                {tk(net, 2)}
                              </td>
                              <td className="px-2 py-1.5 text-right text-slate-400">{p.maxLossStreak}</td>
                              <td className="px-4 py-1.5 text-right">
                                <Badge tone={OUTCOME[o].tone}>
                                  {o === 'wiped' ? `wiped · ${timeLabel(p.brokeAt ?? 0, r.interval)}` : OUTCOME[o].label}
                                  {p.status === 'playing' && o !== 'wiped' ? ' · playing' : ''}
                                </Badge>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  )}
                  {shown.length > 200 && <p className="px-4 py-2 text-xs text-slate-500">Showing 200 of {shown.length.toLocaleString()}.</p>}
                </div>
              </Card>
            </div>
          </>
        )}
      </div>
    </>
  );
};
