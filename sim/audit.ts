/**
 * Algorithm audit: runs the real draw (drawDigit), payouts (payoutFor / payoutMultiplier) and
 * referral defaults through five checks and prints what it finds.
 *
 *   npm run audit
 *
 *   1. Draw fairness      digit counts, Big vs Small, colours over 1M periods
 *   2. Edge per pick      exact return of every bet, and of tiny stakes after cent rounding
 *   3. Losing streaks     how long a player can lose in a row in an hour / a day of play
 *   4. House risk         how often, and by how much, the house is below zero
 *   5. Repeat-win loops   ways a player can take money out over and over
 */
import { randomBytes, randomInt } from 'node:crypto';
import { drawDigit } from '../api/draw.ts';
import { DEFAULT_REFERRAL_CONFIG } from '../api/referral.ts';
import { payoutFor } from '../src/live/board.ts';
import { payoutMultiplier } from '../src/engine/wingo.ts';
import type { BetPick } from '../src/types/game.ts';

const INTERVAL = 30;
const LEN = INTERVAL * 1000;
const ROUNDS_PER_HOUR = 3600 / INTERVAL;
const ROUNDS_PER_DAY = 24 * ROUNDS_PER_HOUR;

const round2 = (n: number) => Math.round(n * 100) / 100;
const pct = (n: number, of: number) => (of ? Math.round((n / of) * 10000) / 100 : 0);
const quantile = (xs: number[], q: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))];
};
const freshSecret = () => randomBytes(16).toString('hex');
const startNow = () => Math.floor(Date.now() / LEN) * LEN;
/** Consecutive real draws for one secret. */
const draws = (secret: string, n: number, first = startNow()) => Array.from({ length: n }, (_, i) => drawDigit(secret, INTERVAL, first + i * LEN));
const heading = (s: string) => console.log(`\n${'='.repeat(78)}\n${s}\n${'='.repeat(78)}`);

const PICKS: BetPick[] = ['BIG', 'SMALL', 'GREEN', 'RED', 'VIOLET', 'N0', 'N5', 'N7'];
const evOf = (pick: BetPick, stake = 1) => Array.from({ length: 10 }, (_, d) => payoutFor([{ choice: pick, amount: stake }], d)).reduce((s, p) => s + p, 0) / 10 / stake;

/* ------------------------------------------------------------------ 1. draw fairness */

heading('1. DRAW FAIRNESS — 1,000,000 periods of the real HMAC draw');
{
  const N = 1_000_000;
  const counts = new Array(10).fill(0);
  draws(freshSecret(), N).forEach((d) => counts[d]++);
  const chi = counts.reduce((s, c) => s + (c - N / 10) ** 2 / (N / 10), 0);
  const big = counts.slice(5).reduce((a, b) => a + b, 0);
  const green = [1, 3, 5, 7, 9].reduce((s, d) => s + counts[d], 0);
  console.table(counts.map((c, d) => ({ digit: d, count: c, 'share %': pct(c, N) })));
  console.log(`BIG ${pct(big, N)}%  SMALL ${pct(N - big, N)}%  GREEN ${pct(green, N)}%  RED ${pct(N - green, N)}%  VIOLET ${pct(counts[0] + counts[5], N)}%`);
  console.log(`chi-square (9 df) = ${chi.toFixed(2)}  -> ${chi < 21.67 ? 'uniform (p > 0.01)' : 'NOT uniform'}`);
  console.log('Modulo bias of uint32 % 10: digits 0-5 are favoured by 1 in 429,496,729 — negligible.');
}

/* ------------------------------------------------------------------ 2. edge per pick */

heading('2. EDGE PER PICK — what ৳100 returns on average, and the house cut');
console.table(
  PICKS.map((p) => ({ pick: p, 'returns per ৳100': round2(evOf(p, 100) * 100), 'house edge %': round2((1 - evOf(p, 100)) * 100) }))
);
{
  // Payouts are rounded to the paisa per bet, which lifts tiny stakes
  const rows: Record<string, unknown>[] = [];
  for (const cents of [1, 2, 3, 5, 8, 10, 50, 100]) {
    const row: Record<string, unknown> = { stake: `৳${(cents / 100).toFixed(2)}` };
    for (const p of ['BIG', 'GREEN', 'VIOLET', 'N7'] as BetPick[]) row[`${p} edge %`] = round2((1 - evOf(p, cents / 100)) * 100);
    rows.push(row);
  }
  console.log('Cent rounding (edge after Math.round to 2 decimals):');
  console.table(rows);
}

/* ------------------------------------------------------------------ 3. streaks */

heading('3. LOSING STREAKS — when results start to "feel rigged" on a fair draw');
{
  const longestLoss = (digits: number[], wins: (d: number) => boolean) => {
    let best = 0;
    let run = 0;
    for (const d of digits) {
      run = wins(d) ? 0 : run + 1;
      best = Math.max(best, run);
    }
    return best;
  };
  const sessions = (len: number, n: number) => Array.from({ length: n }, () => longestLoss(draws(freshSecret(), len), (d) => d >= 5));
  const hour = sessions(ROUNDS_PER_HOUR, 4000);
  const day = sessions(ROUNDS_PER_DAY, 600);
  const atLeast = (xs: number[], k: number) => pct(xs.filter((x) => x >= k).length, xs.length);
  console.log('Player betting BIG every 30s period:');
  console.table(
    [5, 6, 7, 8, 10, 12].map((k) => ({ 'losses in a row': `${k}+`, 'chance in 1 hour %': atLeast(hour, k), 'chance in 1 day %': atLeast(day, k) }))
  );
  console.log(`Typical longest losing run: 1 hour ≈ ${quantile(hour, 0.5)}, 1 day ≈ ${quantile(day, 0.5)} (worst 5% of days: ${quantile(day, 0.95)}+)`);

  // Same streaks for a number bet (wins 1 in 10)
  const numHour = Array.from({ length: 4000 }, () => longestLoss(draws(freshSecret(), ROUNDS_PER_HOUR), (d) => d === 7));
  console.log(`Player betting number 7 every period: longest dry run in 1 hour ≈ ${quantile(numHour, 0.5)} (worst 5%: ${quantile(numHour, 0.95)}+)`);

  // Time until a player is down 50%: flat 10% of the starting balance on Big every period
  const toHalf: number[] = [];
  let neverHalf = 0;
  for (let k = 0; k < 4000; k++) {
    let bal = 1000;
    const ds = draws(freshSecret(), ROUNDS_PER_DAY / 4);
    const i = ds.findIndex((d) => (bal = bal - 100 + payoutFor([{ choice: 'BIG', amount: 100 }], d)) <= 500);
    if (i < 0) neverHalf++;
    else toHalf.push(i + 1);
  }
  console.log(
    `Flat ৳100 on BIG from ৳1,000: half the balance gone in ${quantile(toHalf, 0.5)} rounds (~${Math.round((quantile(toHalf, 0.5) * INTERVAL) / 60)} min) for the median player; ` +
      `${pct(neverHalf, 4000)}% still above half after 6 hours.`
  );

  // Martingale: ৳10 base, double after a loss, ৳1,000 bankroll
  const bust: number[] = [];
  for (let k = 0; k < 4000; k++) {
    let bal = 1000;
    let stake = 10;
    const ds = draws(freshSecret(), ROUNDS_PER_DAY);
    for (let i = 0; i < ds.length; i++) {
      if (stake > bal) {
        bust.push(i);
        break;
      }
      const won = payoutFor([{ choice: 'BIG', amount: stake }], ds[i]);
      bal = bal - stake + won;
      stake = won > 0 ? 10 : stake * 2;
    }
  }
  console.log(`Martingale ৳10 base, ৳1,000 bankroll: ${pct(bust.length, 4000)}% can't cover the next double within a day; median after ${quantile(bust, 0.5)} rounds (~${Math.round((quantile(bust, 0.5) * INTERVAL) / 3600)} h).`);
}

/* ------------------------------------------------------------------ 4. house risk */

heading('4. HOUSE RISK — can the admin balance go below zero?');
{
  const MIX: [BetPick | 'NUM', number][] = [['BIG', 30], ['SMALL', 30], ['GREEN', 12], ['RED', 12], ['VIOLET', 6], ['NUM', 10]];
  const pickOf = () => {
    let r = randomInt(100);
    for (const [p, w] of MIX) if ((r -= w) < 0) return p === 'NUM' ? (`N${randomInt(10)}` as BetPick) : p;
    return 'BIG' as BetPick;
  };
  /** House P&L path for a table of `players` betting random picks; a whale adds one big number bet a round. */
  const path = (rounds: number, players: number, stake: [number, number], whale = 0) => {
    const ds = draws(freshSecret(), rounds);
    let house = 0;
    let low = 0;
    let negRounds = 0;
    let worst = 0;
    for (const d of ds) {
      const bets = Array.from({ length: players }, () => ({ choice: pickOf(), amount: randomInt(stake[0], stake[1]) }));
      if (whale) bets.push({ choice: `N${randomInt(10)}` as BetPick, amount: whale });
      const r = bets.reduce((s, b) => s + b.amount, 0) - payoutFor(bets, d);
      house += r;
      worst = Math.min(worst, r);
      low = Math.min(low, house);
      if (house < 0) negRounds++;
    }
    return { house, low, negShare: negRounds / rounds, worst };
  };
  const rows: Record<string, unknown>[] = [];
  const cases: [string, number, number, [number, number], number][] = [
    ['quiet: 5 players ৳10-200, 1 hour', ROUNDS_PER_HOUR, 5, [10, 200], 0],
    ['quiet: 5 players ৳10-200, 1 day', ROUNDS_PER_DAY, 5, [10, 200], 0],
    ['busy: 50 players ৳10-2000, 1 hour', ROUNDS_PER_HOUR, 50, [10, 2000], 0],
    ['busy: 50 players ৳10-2000, 1 day', ROUNDS_PER_DAY, 50, [10, 2000], 0],
    ['whale ৳20k on a number every round, 1 hour', ROUNDS_PER_HOUR, 5, [10, 200], 20_000],
    ['whale ৳20k on a number every round, 1 day', ROUNDS_PER_DAY, 5, [10, 200], 20_000],
  ];
  for (const [name, rounds, players, stake, whale] of cases) {
    const runs = Array.from({ length: rounds > 1000 ? 120 : 600 }, () => path(rounds, players, stake, whale));
    rows.push({
      scenario: name,
      'house ends < 0 %': pct(runs.filter((r) => r.house < 0).length, runs.length),
      'median end ৳': Math.round(quantile(runs.map((r) => r.house), 0.5)),
      'worst end ৳': Math.round(Math.min(...runs.map((r) => r.house))),
      'deepest dip ৳': Math.round(Math.min(...runs.map((r) => r.low))),
      'worst single round ৳': Math.round(Math.min(...runs.map((r) => r.worst))),
      'time below 0 %': pct(runs.reduce((s, r) => s + r.negShare, 0), runs.length),
    });
  }
  console.table(rows);
  console.log('The house edge only wins on volume: with few players or one whale, the house is below zero for long stretches.');
  console.log('Without a payoutCap a single ৳1,000,000,000 number bet (the max the API takes) can cost ৳8,000,000,000 in one period.');
}

/* ------------------------------------------------------------------ 5. loops */

heading('5. REPEAT-WIN LOOPS');
{
  // 5a. Default draw secret: results can be worked out in advance by anyone with the source
  const DEFAULT = 'apex-dev-secret-set-DRAW_SECRET';
  const first = startNow() + LEN;
  let bal = 1000;
  for (let i = 0; i < 20; i++) {
    const d = drawDigit(DEFAULT, INTERVAL, first + i * LEN);
    bal = bal - 100 + payoutFor([{ choice: `N${d}` as BetPick, amount: 100 }], d);
  }
  console.log(`5a. DRAW_SECRET unset -> the fallback secret is in the repo. Next 5 periods: ${draws(DEFAULT, 5, first).join(' ')}`);
  console.log(`    Betting ৳100 on the predicted number for 20 periods turns ৳1,000 into ৳${bal.toLocaleString()} (100% win rate, 9x each).`);

  // 5b. Hedging: Big + Small in the same period is a fixed, risk-free 3% cost
  const hedge = draws(freshSecret(), 1000).map((d) => payoutFor([{ choice: 'BIG', amount: 250 }, { choice: 'SMALL', amount: 250 }], d) - 500);
  console.log(`5b. ৳250 Big + ৳250 Small every period: every round returns ${[...new Set(hedge)].join(', ')} — wagering is a fixed 3%, no risk.`);

  // 5c. Self-referral: a second account using your own code, deposit the minimum, hedge the turnover, withdraw
  const c = DEFAULT_REFERRAL_CONFIG;
  const turnover = c.minDepositForBonus * c.turnoverMultiplier;
  const cost = turnover * 0.03;
  const perAccount = c.refereeBonus + c.referrerBonus - cost;
  console.log(
    `5c. Self-referral: deposit ৳${c.minDepositForBonus} on a new account with your own code -> +৳${c.refereeBonus} + ৳${c.referrerBonus}. ` +
      `Turnover ${c.turnoverMultiplier}x of the deposit (bonus not counted) costs ৳${cost} hedged. Net +৳${perAccount} per fake account, repeatable.`
  );
  console.log(`    10 accounts -> +৳${perAccount * 10}; 100 accounts -> +৳${(perAccount * 100).toLocaleString()}. Only defence today: IP list shown to the admin.`);

  // 5d. Agent commission vs hedged wash betting
  const vol = 100_000;
  console.table(
    [1, 2, 3, 4, 5, 7.5, 10].map((rate) => ({
      'agent rate %': rate,
      'commission on ৳100k ৳': Math.floor((vol * 100 * rate) / 100) / 100,
      'hedge cost ৳': vol * 0.03,
      'agent net ৳': Math.round(Math.floor((vol * 100 * rate) / 100) / 100 - vol * 0.03),
    }))
  );
  console.log('5d. An agent whose own sock accounts hedge Big+Small earns rate − 3% of volume risk-free. Any rate above 3% is a money printer (admin allows up to 10%).');

  // 5e. Tiny stakes
  console.log(`5e. ৳0.01 bets: edge ${round2((1 - evOf('BIG', 0.01)) * 100)}% on BIG — cent rounding makes them free, so wagering requirements can be met at zero expected cost (no min stake, no bets-per-period limit).`);
}
