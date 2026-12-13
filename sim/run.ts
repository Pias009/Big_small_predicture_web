/**
 * Game simulation: plays boards of simulated players through the real WinGo rules and reports who
 * went broke, who made money, how much was staked and what the house kept.
 *
 *   npm run sim                      uses sim/scenarios.json
 *   npm run sim -- sim/other.json    any file with the same shape
 *
 * Results go to sim/results/<time>/: results.json (everything) plus a users and a rounds CSV per
 * scenario run, which open as sheets in Excel or Google Sheets.
 *
 * Results come from drawDigit (the HMAC draw /api/draw and the game server use) combined with
 * resolveRiskOptimizedDigit (what live settlement uses unless --raw is passed) and payouts from
 * payoutMultiplier (what settlement uses), so this measures the game's actual live algorithm.
 * Table limits (max stake, payout cap) aren't applied.
 */
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { drawDigit } from '../api/draw.ts';
import { colorsOf, payoutMultiplier, periodOf } from '../src/engine/wingo.ts';
import {
  DEFAULT_HOUSE_RISK_SETTINGS,
  initialRolling12hStats,
  resolveRiskOptimizedDigit,
  update12hRollingBankroll,
  updatePlayerSessions,
  type MinimalBet,
  type PlayerSessionStats,
} from '../src/engine/houseRiskEngine.ts';
import type { BetPick, IntervalSeconds } from '../src/types/game.ts';

/* ------------------------------------------------------------------ config */

type PickKind = 'BIG' | 'SMALL' | 'GREEN' | 'RED' | 'VIOLET' | 'NUMBER';
type Strategy = 'flat' | 'percent' | 'martingale';
interface Range {
  min: number;
  max: number;
}

interface Scenario {
  name: string;
  players: number;
  rounds: number;
  /** Starting balance, taka. */
  balance: Range;
  /** Stake per bet for flat players (and the base stake for martingale), taka. */
  bet: Range;
  /** Chance a player bets in any given round (0-1). */
  betChance: number;
  /** Relative weights of what players bet on; NUMBER picks a random digit. */
  picks: Record<PickKind, number>;
  /** Relative weights of betting styles. */
  strategies: Record<Strategy, number>;
}

interface Config {
  /** Draw secret; null makes a fresh one per run, like a fresh deployment. */
  drawSecret: string | null;
  /** Seed for player behaviour; null makes a fresh one per run. */
  seed: number | null;
  /** Start time (ms) of the first round; null starts at the current period. The draw depends on it. */
  startMs?: number | null;
  interval: IntervalSeconds;
  /** Runs per scenario. */
  repeat: number;
  /** Smallest bet; a player below this is out of money. */
  minBet: number;
  /** Use live houseRiskEngine (default true; pass --raw to test pure HMAC drawDigit). */
  useRiskEngine?: boolean;
  /** Override target house margin percentage when useRiskEngine is true. */
  targetHouseMarginPercent?: number;
  scenarios: Scenario[];
}

/* ------------------------------------------------------------------ helpers */

/** Small seeded PRNG (mulberry32), so a run can be replayed from its seed. */
const prng = (seed: number) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

const round2 = (n: number) => Math.round(n * 100) / 100;
const pct = (n: number, of: number) => (of ? round2((n / of) * 100) : 0);

const weighted = <K extends string>(rand: () => number, weights: Record<K, number>): K => {
  const entries = Object.entries(weights) as [K, number][];
  let r = rand() * entries.reduce((s, [, w]) => s + w, 0);
  for (const [k, w] of entries) if ((r -= w) < 0) return k;
  return entries[entries.length - 1][0];
};

const between = (rand: () => number, r: Range, step = 10) => Math.round((r.min + rand() * (r.max - r.min)) / step) * step || r.min;

const csv = (rows: Record<string, unknown>[]) => {
  if (!rows.length) return '';
  const cols = Object.keys(rows[0]);
  const cell = (v: unknown) => {
    const s = String(v ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [cols.join(','), ...rows.map((r) => cols.map((c) => cell(r[c])).join(','))].join('\n') + '\n';
};

/** What each kind of bet returns per ৳1 staked over all ten digits, i.e. 1 − house edge. */
const expectedReturn = (pick: BetPick) => Array.from({ length: 10 }, (_, d) => payoutMultiplier(pick, d)).reduce((s, m) => s + m, 0) / 10;

/* ------------------------------------------------------------------ one run */

interface Player {
  id: string;
  name: string;
  strategy: Strategy;
  startBalance: number;
  balance: number;
  /** percent: share of balance per bet; martingale: base stake. */
  param: number;
  nextStake: number;
  staked: number;
  won: number;
  bets: number;
  wins: number;
  peak: number;
  brokeAtRound: number | null;
}

const runScenario = (sc: Scenario, cfg: Config, secret: string, seed: number, firstStart: number) => {
  const rand = prng(seed);
  const players: Player[] = Array.from({ length: sc.players }, (_, i) => {
    const strategy = weighted(rand, sc.strategies);
    const startBalance = between(rand, sc.balance, 100);
    const param = strategy === 'percent' ? 0.05 + rand() * 0.2 : between(rand, sc.bet);
    return {
      id: `P${String(i + 1).padStart(3, '0')}`,
      name: `${strategy}_${i + 1}`,
      strategy,
      startBalance,
      balance: startBalance,
      param,
      nextStake: param,
      staked: 0,
      won: 0,
      bets: 0,
      wins: 0,
      peak: startBalance,
      brokeAtRound: null,
    };
  });

  // Consecutive periods on the real clock grid
  const len = cfg.interval * 1000;
  const rows: Record<string, unknown>[] = [];
  let houseTotal = 0;
  let stakedTotal = 0;
  let paidTotal = 0;
  const byPick: Record<string, { staked: number; paid: number; bets: number }> = {};

  const useRisk = cfg.useRiskEngine !== false && !process.argv.includes('--raw');
  const riskSettings = {
    ...DEFAULT_HOUSE_RISK_SETTINGS,
    ...(cfg.targetHouseMarginPercent !== undefined ? { targetHouseMarginPercent: cfg.targetHouseMarginPercent } : {}),
  };
  let stats12h = initialRolling12hStats(firstStart);
  const sessions = new Map<string, PlayerSessionStats>();

  for (let r = 0; r < sc.rounds; r++) {
    const startMs = firstStart + r * len;
    const naturalDigit = drawDigit(secret, cfg.interval, startMs);
    let roundStaked = 0;
    let roundPaid = 0;
    let roundBets = 0;
    let winners = 0;
    let active = 0;

    // Collect bets before resolving the digit so houseRiskEngine evaluates the full round pool
    const roundPlacements: { player: Player; kind: PickKind; pick: BetPick; stake: number }[] = [];
    for (const p of players) {
      if (p.balance < cfg.minBet) continue;
      active++;
      if (rand() >= sc.betChance) continue;

      const wanted =
        p.strategy === 'flat' ? between(rand, sc.bet) : p.strategy === 'percent' ? Math.round(p.balance * p.param) : p.nextStake;
      // Can't stake more than the wallet holds: the last bet goes all-in
      const stake = Math.min(Math.max(cfg.minBet, Math.round(wanted)), Math.floor(p.balance));
      const kind = weighted(rand, sc.picks);
      const pick = (kind === 'NUMBER' ? `N${Math.floor(rand() * 10)}` : kind) as BetPick;
      roundPlacements.push({ player: p, kind, pick, stake });
    }

    const minimalBets: MinimalBet[] = roundPlacements.map((x) => ({
      userId: x.player.id,
      choice: x.pick,
      amount: x.stake,
    }));

    const digit = useRisk && minimalBets.length > 0
      ? resolveRiskOptimizedDigit(
          minimalBets,
          naturalDigit,
          riskSettings,
          stats12h,
          undefined,
          sessions,
          `${cfg.interval}-${startMs}`
        ).digit
      : naturalDigit;

    for (const { player: p, kind, pick, stake } of roundPlacements) {
      const payout = round2(stake * payoutMultiplier(pick, digit));

      p.balance = round2(p.balance - stake + payout);
      p.staked += stake;
      p.won += payout;
      p.bets++;
      p.peak = Math.max(p.peak, p.balance);
      if (payout > 0) p.wins++, winners++;
      if (p.strategy === 'martingale') p.nextStake = payout > stake ? p.param : p.nextStake * 2;
      if (p.balance < cfg.minBet && p.brokeAtRound === null) p.brokeAtRound = r + 1;

      roundStaked += stake;
      roundPaid += payout;
      roundBets++;
      const k = (byPick[kind] ??= { staked: 0, paid: 0, bets: 0 });
      k.staked += stake;
      k.paid += payout;
      k.bets++;
    }

    const house = round2(roundStaked - roundPaid);
    if (useRisk && minimalBets.length > 0) {
      stats12h = update12hRollingBankroll(stats12h, roundStaked, house, startMs + len, riskSettings);
      updatePlayerSessions(sessions, minimalBets, digit, startMs + len);
    }
    houseTotal = round2(houseTotal + house);
    stakedTotal += roundStaked;
    paidTotal += roundPaid;
    rows.push({
      round: r + 1,
      period: periodOf({ starts_at: new Date(startMs).toISOString(), interval_seconds: cfg.interval }),
      digit,
      size: digit >= 5 ? 'BIG' : 'SMALL',
      colour: colorsOf(digit).join('+'),
      players_with_money: active,
      bets: roundBets,
      winners,
      staked: round2(roundStaked),
      paid_out: round2(roundPaid),
      house_profit: house,
      house_profit_total: houseTotal,
    });
  }

  const users = players.map((p) => {
    const net = round2(p.balance - p.startBalance);
    const status = p.balance < cfg.minBet ? 'broke' : net > 0 ? 'profit' : net < 0 ? 'loss' : 'even';
    return {
      id: p.id,
      name: p.name,
      strategy: p.strategy,
      start_balance: p.startBalance,
      end_balance: round2(p.balance),
      net,
      net_pct: pct(net, p.startBalance),
      status,
      broke_at_round: p.brokeAtRound ?? '',
      bets: p.bets,
      wins: p.wins,
      win_rate_pct: pct(p.wins, p.bets),
      staked: round2(p.staked),
      won: round2(p.won),
      peak_balance: round2(p.peak),
    };
  });

  const count = (s: string) => users.filter((u) => u.status === s).length;
  const sorted = [...users].sort((a, b) => b.net - a.net);
  const summary = {
    players: sc.players,
    rounds: sc.rounds,
    total_start_balance: users.reduce((s, u) => s + u.start_balance, 0),
    total_end_balance: round2(users.reduce((s, u) => s + u.end_balance, 0)),
    total_bets: users.reduce((s, u) => s + u.bets, 0),
    total_staked: round2(stakedTotal),
    total_paid_out: round2(paidTotal),
    admin_profit: houseTotal,
    house_edge_actual_pct: pct(houseTotal, stakedTotal),
    players_broke: count('broke'),
    players_in_profit: count('profit'),
    players_in_loss: count('loss'),
    players_even: count('even'),
    biggest_winner: sorted[0] && { id: sorted[0].id, net: sorted[0].net },
    biggest_loser: sorted[sorted.length - 1] && { id: sorted[sorted.length - 1].id, net: sorted[sorted.length - 1].net },
    by_pick: Object.fromEntries(
      Object.entries(byPick).map(([k, v]) => [
        k,
        {
          bets: v.bets,
          staked: round2(v.staked),
          paid_out: round2(v.paid),
          house_edge_actual_pct: pct(v.staked - v.paid, v.staked),
          house_edge_expected_pct: round2((1 - expectedReturn((k === 'NUMBER' ? 'N0' : k) as BetPick)) * 100),
        },
      ])
    ),
    digit_counts: Array.from({ length: 10 }, (_, d) => rows.filter((x) => x.digit === d).length),
  };
  return { summary, users, rounds: rows };
};

/* ------------------------------------------------------------------ main */

const configPath = path.resolve(process.argv.filter((a) => !a.startsWith('--'))[2] || 'sim/scenarios.json');
const cfg = JSON.parse(readFileSync(configPath, 'utf8')) as Config;
const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const outDir = path.resolve('sim/results', stamp);
mkdirSync(outDir, { recursive: true });

const report: Record<string, unknown> = { config: configPath, startedAt: new Date().toISOString(), scenarios: {} };
const table: Record<string, unknown>[] = [];

for (const sc of cfg.scenarios) {
  const runs = [];
  for (let k = 1; k <= Math.max(1, cfg.repeat); k++) {
    const secret = cfg.drawSecret ?? randomBytes(16).toString('hex');
    const seed = cfg.seed ?? randomBytes(4).readUInt32BE(0);
    const len = cfg.interval * 1000;
    const startMs = cfg.startMs ?? Math.floor(Date.now() / len) * len;
    const res = runScenario(sc, cfg, secret, seed, startMs);
    const base = `${sc.name}-run${k}`;
    writeFileSync(path.join(outDir, `${base}-users.csv`), csv(res.users));
    writeFileSync(path.join(outDir, `${base}-rounds.csv`), csv(res.rounds));
    runs.push({ run: k, replay: { drawSecret: secret, seed, startMs }, ...res });
    const s = res.summary;
    table.push({
      scenario: sc.name,
      run: k,
      staked: s.total_staked,
      paid_out: s.total_paid_out,
      admin_profit: s.admin_profit,
      'edge %': s.house_edge_actual_pct,
      broke: s.players_broke,
      profit: s.players_in_profit,
      loss: s.players_in_loss,
    });
  }

  const sums = runs.map((r) => r.summary);
  const avg = (f: (s: (typeof sums)[number]) => number) => round2(sums.reduce((t, s) => t + f(s), 0) / sums.length);
  const across = {
    runs: runs.length,
    admin_profit_avg: avg((s) => s.admin_profit),
    admin_profit_min: Math.min(...sums.map((s) => s.admin_profit)),
    admin_profit_max: Math.max(...sums.map((s) => s.admin_profit)),
    runs_house_in_profit: sums.filter((s) => s.admin_profit > 0).length,
    staked_avg: avg((s) => s.total_staked),
    house_edge_actual_avg_pct: avg((s) => s.house_edge_actual_pct),
    players_broke_avg: avg((s) => s.players_broke),
    players_in_profit_avg: avg((s) => s.players_in_profit),
    players_in_loss_avg: avg((s) => s.players_in_loss),
  };
  (report.scenarios as Record<string, unknown>)[sc.name] = { settings: sc, acrossRuns: across, runs };
}

writeFileSync(path.join(outDir, 'results.json'), JSON.stringify(report, null, 2));
// One-sheet overview of every run, row by row
writeFileSync(path.join(outDir, 'summary.csv'), csv(table));

console.table(table);
for (const [name, s] of Object.entries(report.scenarios as Record<string, { acrossRuns: Record<string, number> }>)) {
  const a = s.acrossRuns;
  console.log(
    `${name}: house profit avg ৳${a.admin_profit_avg.toLocaleString()} (min ৳${a.admin_profit_min.toLocaleString()}, max ৳${a.admin_profit_max.toLocaleString()}), ` +
      `house ahead in ${a.runs_house_in_profit}/${a.runs} runs, edge ${a.house_edge_actual_avg_pct}%, ` +
      `avg players broke ${a.players_broke_avg}, in profit ${a.players_in_profit_avg}, in loss ${a.players_in_loss_avg}`
  );
}
console.log(`\nSheets and results.json: ${path.relative(process.cwd(), outDir)}/`);
