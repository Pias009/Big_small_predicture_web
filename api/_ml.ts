/**
 * The learning behind admin alerts. Three small models, all cheap enough to run inside a request:
 *
 * 1. Luck model: every bet's payout has an exact expected value and variance (each digit 0-9 is
 *    one draw in ten), so a player's total winnings can be compared with what chance allows. The
 *    z-score says how many standard deviations above chance they are: z 3.5 happens about once in
 *    4,300 players by luck alone, so a high z points at an exploit, collusion or a bot worth a look.
 *
 * 2. Anomaly detectors: exponentially weighted mean/variance (they follow drift, unlike a plain
 *    average) of log-amounts, for round volume and deposit/withdrawal sizes. A new value far above
 *    the learned normal is flagged.
 *
 * 3. Risk scorers: online logistic regression over a few named features for deposits and
 *    withdrawals. They start from hand-set weights and learn from every approve/reject an admin
 *    makes (a rejection is a positive example), so the score drifts toward what this team rejects.
 *
 * State lives in the KV store as small JSON documents. Writes are read-modify-write, so two
 * simultaneous updates can drop one sample; that's fine for statistics like these.
 *
 * Nothing here changes game results or payouts. It only scores and explains, for the admin.
 */
import type { KV } from './_store.js';
import { payoutFor, type LiveBet } from '../src/live/board.js';

const ML = {
  player: (userId: string) => `ml:u:${userId}`,
  dist: (name: string) => `ml:dist:${name}`,
  model: (name: ModelName) => `ml:model:${name}`,
  features: (name: ModelName, id: string) => `ml:f:${name}:${id}`,
};

const FEATURE_TTL_SECONDS = 30 * 86_400;

const parse = <T>(raw: string | null | undefined): T | null => {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
};

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Number.isFinite(x) ? x : lo));
const round = (x: number, d = 2) => Math.round(x * 10 ** d) / 10 ** d;

/* ------------------------------------------------------------------ 1. luck model */

/** Expected payout and its variance for one bet, over the ten equally likely digits. */
export const betMoments = (bet: Pick<LiveBet, 'choice' | 'amount'>) => {
  let sum = 0;
  let sq = 0;
  for (let d = 0; d < 10; d++) {
    const p = payoutFor([bet], d);
    sum += p;
    sq += p * p;
  }
  const mean = sum / 10;
  return { mean, variance: Math.max(0, sq / 10 - mean * mean) };
};

export interface LuckState {
  bets: number;
  staked: number;
  paid: number;
  /** Sum of each bet's expected payout. */
  expected: number;
  /** Sum of each bet's payout variance (bets are independent, so variances add). */
  variance: number;
  /** z at the last alert, so the same streak isn't announced over and over. */
  alertedZ: number;
  updatedAt: number;
}

const emptyLuck = (): LuckState => ({ bets: 0, staked: 0, paid: 0, expected: 0, variance: 0, alertedZ: 0, updatedAt: 0 });

/** Standard deviations above chance; 0 until the variance means something. */
export const luckZ = (s: LuckState) => (s.variance > 0 ? (s.paid - s.expected) / Math.sqrt(s.variance) : 0);

/** One-sided normal tail P(Z ≥ z) (Abramowitz-Stegun 26.2.17, error < 7.5e-8). */
export const upperTail = (z: number): number => {
  if (z < 0) return 1 - upperTail(-z);
  const t = 1 / (1 + 0.2316419 * z);
  const poly = t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return (Math.exp((-z * z) / 2) / Math.sqrt(2 * Math.PI)) * poly;
};

/** "1 in 4,300" style odds of doing at least this well by luck alone. */
export const oddsText = (z: number) => {
  const p = upperTail(z);
  if (!(p > 0)) return '1 in more than a billion';
  const n = 1 / p;
  return n > 1e9 ? '1 in more than a billion' : `1 in ${Math.round(n).toLocaleString('en-US')}`;
};

export const getLuck = async (kv: KV, userIds: string[]) => {
  const raw = userIds.length ? await kv.mget(userIds.map(ML.player)) : [];
  return new Map(userIds.map((id, i) => [id, { ...emptyLuck(), ...(parse<LuckState>(raw[i]) ?? {}) }]));
};

/** Add one settled round's bets for one player. */
export const addRound = (s: LuckState, bets: Pick<LiveBet, 'choice' | 'amount'>[], digit: number): LuckState => {
  const next = { ...s };
  for (const b of bets) {
    const m = betMoments(b);
    next.bets += 1;
    next.staked += b.amount;
    next.paid += payoutFor([b], digit);
    next.expected += m.mean;
    next.variance += m.variance;
  }
  next.updatedAt = Date.now();
  return next;
};

export const saveLuck = (kv: KV, userId: string, s: LuckState) =>
  kv.set(ML.player(userId), JSON.stringify({ ...s, staked: round(s.staked), paid: round(s.paid), expected: round(s.expected, 4), variance: round(s.variance, 4) }));

/* ------------------------------------------------------------------ 2. anomaly detectors */

export interface Dist {
  n: number;
  mean: number;
  variance: number;
}

/** Older samples fade at this rate once there are enough of them (about the last 200 count). */
const FORGET = 0.005;

export const getDist = async (kv: KV, name: string): Promise<Dist> => ({ n: 0, mean: 0, variance: 0, ...(parse<Dist>(await kv.get(ML.dist(name))) ?? {}) });

/** z of `x` against what's been learned; 0 until `minSamples` have been seen. */
export const distZ = (d: Dist, x: number, minSamples = 20) => (d.n >= minSamples && d.variance > 1e-9 ? (x - d.mean) / Math.sqrt(d.variance) : 0);

/** Learn one sample: a running mean/variance that becomes exponentially weighted after warm-up. */
export const learnDist = async (kv: KV, name: string, x: number, current?: Dist) => {
  const d = current ?? (await getDist(kv, name));
  const n = d.n + 1;
  const alpha = Math.max(1 / n, FORGET);
  const diff = x - d.mean;
  const mean = d.mean + alpha * diff;
  const variance = (1 - alpha) * (d.variance + alpha * diff * diff);
  await kv.set(ML.dist(name), JSON.stringify({ n, mean: round(mean, 6), variance: round(variance, 6) }));
};

/** Amounts are heavy-tailed, so the detectors work on log(1 + amount). */
export const logAmount = (taka: number) => Math.log1p(Math.max(0, taka));

/* ------------------------------------------------------------------ 3. risk scorers */

export type ModelName = 'withdraw' | 'deposit';

export interface FeatureDef {
  id: string;
  label: string;
  /** Starting weight, before anything is learned. */
  prior: number;
}

/** Every feature is scaled to 0..1, so the weights are comparable. */
export const FEATURES: Record<ModelName, FeatureDef[]> = {
  withdraw: [
    { id: 'cashout', label: 'Cashing out more than deposited', prior: 1.4 },
    { id: 'lowTurnover', label: 'Little betting since depositing', prior: 1.6 },
    { id: 'newAccount', label: 'New account', prior: 1.0 },
    { id: 'sharedIp', label: 'Other accounts on the same IP', prior: 1.5 },
    { id: 'luck', label: 'Winning far beyond chance', prior: 1.8 },
    { id: 'bigAmount', label: 'Unusually large for this site', prior: 0.8 },
    { id: 'velocity', label: 'Several withdrawals in 24h', prior: 1.0 },
  ],
  deposit: [
    { id: 'newAccount', label: 'New account', prior: 0.6 },
    { id: 'sharedIp', label: 'Other accounts on the same IP', prior: 1.2 },
    { id: 'bigAmount', label: 'Unusually large for this site', prior: 0.9 },
    { id: 'rejectedBefore', label: 'Earlier deposits were rejected', prior: 2.0 },
    { id: 'firstDeposit', label: 'First deposit', prior: 0.4 },
    { id: 'pending', label: 'Other deposits still waiting', prior: 0.8 },
  ],
};

const PRIOR_BIAS: Record<ModelName, number> = { withdraw: -3.2, deposit: -3.0 };
const LEARNING_RATE = 0.15;
const L2 = 0.001;

export interface Model {
  bias: number;
  weights: Record<string, number>;
  /** Decisions learned from. */
  samples: number;
  positives: number;
  updatedAt: number;
}

export type Features = Record<string, number>;

const priorModel = (name: ModelName): Model => ({
  bias: PRIOR_BIAS[name],
  weights: Object.fromEntries(FEATURES[name].map((f) => [f.id, f.prior])),
  samples: 0,
  positives: 0,
  updatedAt: 0,
});

export const getModel = async (kv: KV, name: ModelName): Promise<Model> => {
  const saved = parse<Model>(await kv.get(ML.model(name)));
  const base = priorModel(name);
  return saved ? { ...base, ...saved, weights: { ...base.weights, ...saved.weights } } : base;
};

const sigmoid = (z: number) => 1 / (1 + Math.exp(-z));

const linear = (m: Model, name: ModelName, x: Features) => FEATURES[name].reduce((s, f) => s + (m.weights[f.id] ?? 0) * (x[f.id] ?? 0), m.bias);

export interface Score {
  /** 0..1, the model's estimate that an admin would reject this. */
  score: number;
  /** What pushed the score up most, strongest first. */
  reasons: { label: string; impact: number }[];
}

export const scoreWith = (m: Model, name: ModelName, x: Features): Score => ({
  score: round(sigmoid(linear(m, name, x)), 3),
  reasons: FEATURES[name]
    .map((f) => ({ label: f.label, impact: round((m.weights[f.id] ?? 0) * (x[f.id] ?? 0)) }))
    .filter((r) => r.impact >= 0.15)
    .sort((a, b) => b.impact - a.impact)
    .slice(0, 3),
});

/** Score a request and keep its features, so the admin's decision on it can be learned later. */
export const scoreAndRemember = async (kv: KV, name: ModelName, id: string, x: Features): Promise<Score> => {
  const clean = Object.fromEntries(FEATURES[name].map((f) => [f.id, round(clamp(x[f.id] ?? 0, 0, 1), 3)]));
  await kv.set(ML.features(name, id), JSON.stringify(clean), FEATURE_TTL_SECONDS);
  return scoreWith(await getModel(kv, name), name, clean);
};

/** One step of gradient descent on the admin's decision: `rejected` is the positive label. */
export const learnDecision = async (kv: KV, name: ModelName, id: string, rejected: boolean) => {
  const x = parse<Features>(await kv.getdel(ML.features(name, id)));
  if (!x) return;
  const m = await getModel(kv, name);
  const y = rejected ? 1 : 0;
  const err = y - sigmoid(linear(m, name, x));
  for (const f of FEATURES[name]) {
    const w = m.weights[f.id] ?? 0;
    m.weights[f.id] = round(clamp(w + LEARNING_RATE * (err * (x[f.id] ?? 0) - L2 * w), -6, 6), 4);
  }
  m.bias = round(clamp(m.bias + LEARNING_RATE * err, -8, 4), 4);
  m.samples += 1;
  m.positives += y;
  m.updatedAt = Date.now();
  await kv.set(ML.model(name), JSON.stringify(m));
};

export const resetModel = (kv: KV, name: ModelName) => kv.del(ML.model(name));

/* ------------------------------------------------------------------ feature helpers */

export const f = {
  /** 1 for under a day old, 0.5 under three days, else 0. */
  newAccount: (createdAt: string | undefined) => {
    const hours = createdAt ? (Date.now() - new Date(createdAt).getTime()) / 3_600_000 : Infinity;
    return hours < 24 ? 1 : hours < 72 ? 0.5 : 0;
  },
  /** Other accounts seen on this IP, 5 or more = 1. */
  sharedIp: (accountsOnIp: number) => clamp((accountsOnIp - 1) / 5, 0, 1),
  /** z above the learned normal, 4σ or more = 1. */
  bigAmount: (z: number) => clamp(z / 4, 0, 1),
  /** Luck z between 2 and 6 maps to 0..1. */
  luck: (z: number) => clamp((z - 2) / 4, 0, 1),
  ratio: (x: number, full: number) => clamp(x / full, 0, 1),
};
