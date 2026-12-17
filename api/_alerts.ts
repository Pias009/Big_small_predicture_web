/**
 * Admin alerts: deposits and withdrawals as they arrive, big wins, players winning far beyond
 * chance, rounds where the house could lose a lot, unusual betting volume and house losses.
 *
 * Each alert is stored in a capped feed that the admin panel reads (and the Node server pings
 * over socket.io so open panels refresh at once), and can be pushed to Telegram and/or a webhook:
 *
 *   TELEGRAM_BOT_TOKEN   bot token from @BotFather
 *   TELEGRAM_CHAT_ID     chat, group or channel id; several separated by commas
 *   ALERT_WEBHOOK_URL    any URL that accepts a JSON POST of the alert
 *
 * Scoring comes from api/_ml.ts. Alerts only inform: nothing here touches results or wallets.
 */
import { randomUUID } from 'node:crypto';
import type { KV } from './_store.js';
import type { AdminIdentity, AdminSectionId } from './_adminAuth.js';
import { accountsOnIp, getProfile, statsOf } from './_users.js';
import type { StoredBet } from '../src/live/board.js';
import { payoutFor } from '../src/live/board.js';
import {
  addRound,
  distZ,
  f,
  getDist,
  getLuck,
  learnDecision,
  learnDist,
  logAmount,
  luckZ,
  oddsText,
  saveLuck,
  scoreAndRemember,
  type ModelName,
  type Score,
} from './_ml.js';

export type AlertKind =
  | 'deposit'
  | 'withdrawal'
  | 'big_win'
  | 'lucky_player'
  | 'exposure'
  | 'volume_spike'
  | 'house_loss_round'
  | 'house_loss_day'
  | 'system';
export type AlertCategory = 'money' | 'player' | 'house' | 'system';
export type Severity = 'info' | 'warning' | 'critical';

export interface Alert {
  id: string;
  at: number;
  kind: AlertKind;
  category: AlertCategory;
  severity: Severity;
  title: string;
  detail: string;
  userId?: string;
  username?: string;
  amount?: number;
  /** Deposit/withdrawal id or round id this is about. */
  ref?: string;
  /** Model output, when a model scored it. */
  score?: number;
  reasons?: { label: string; impact: number }[];
  /** Filled in when read: who dealt with it. */
  ack?: { by: string; at: number; note: string } | null;
}

export interface AlertSettings {
  /** A player winning at least this much in one round. */
  bigWin: number;
  /** Luck z-score that counts as suspicious, and how many bets before it's judged. */
  luckZ: number;
  luckMinBets: number;
  /** Worst-case house loss in the current round. */
  exposure: number;
  /** House loss on one round, and over today. */
  roundLoss: number;
  dayLoss: number;
  /** Round volume this many standard deviations above normal. */
  volumeZ: number;
  notifyDeposits: boolean;
  notifyWithdrawals: boolean;
  /** Deposits below this are recorded without a notification. */
  minDeposit: number;
  /** Lowest severity sent to Telegram / webhook. */
  pushMinSeverity: Severity;
}

export const DEFAULT_ALERT_SETTINGS: AlertSettings = {
  bigWin: 5_000,
  luckZ: 3.5,
  luckMinBets: 30,
  exposure: 20_000,
  roundLoss: 10_000,
  dayLoss: 50_000,
  volumeZ: 4,
  notifyDeposits: true,
  notifyWithdrawals: true,
  minDeposit: 0,
  pushMinSeverity: 'warning',
};

const A = {
  feed: 'alrt:feed',
  settings: 'alrt:settings',
  once: (key: string) => `alrt:once:${key}`,
  ack: (id: string) => `alrt:ack:${id}`,
  byRef: (ref: string) => `alrt:ref:${ref}`,
  seen: (adminId: string) => `alrt:seen:${adminId}`,
};
const FEED_SIZE = 500;
const ACK_TTL_SECONDS = 60 * 86_400;

const parse = <T>(raw: string | null | undefined): T | null => {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
};

const tk = (n: number) => `৳${Math.round(n).toLocaleString('en-US')}`;
const RANK: Record<Severity, number> = { info: 0, warning: 1, critical: 2 };

export const CATEGORY_OF: Record<AlertKind, AlertCategory> = {
  deposit: 'money',
  withdrawal: 'money',
  big_win: 'player',
  lucky_player: 'player',
  exposure: 'house',
  volume_spike: 'house',
  house_loss_round: 'house',
  house_loss_day: 'house',
  system: 'system',
};

/** Besides `alerts`, a staff member sees a category only with one of these sections. */
const CATEGORY_SECTIONS: Record<AlertCategory, AdminSectionId[]> = {
  money: ['requests', 'payments', 'overview'],
  player: ['risk', 'users', 'overview'],
  house: ['risk', 'game', 'overview'],
  system: [],
};

export const isSuperAdmin = (who: AdminIdentity) => who.isMaster || who.isOwner || who.roleId === 'super-admin';

export const canSee = (who: AdminIdentity, category: AlertCategory) =>
  isSuperAdmin(who) || CATEGORY_SECTIONS[category].length === 0 || CATEGORY_SECTIONS[category].some((s) => who.permissions.includes(s));

/* ------------------------------------------------------------------ settings */

let cached: { at: number; value: AlertSettings } | null = null;

export const getAlertSettings = async (kv: KV): Promise<AlertSettings> => {
  if (cached && Date.now() - cached.at < 10_000) return cached.value;
  const value = { ...DEFAULT_ALERT_SETTINGS, ...(parse<Partial<AlertSettings>>(await kv.get(A.settings)) ?? {}) };
  cached = { at: Date.now(), value };
  return value;
};

/** Apply a partial update; returns an error message for a bad value. */
export const saveAlertSettings = async (kv: KV, input: Record<string, unknown>): Promise<AlertSettings | string> => {
  const next = { ...(await getAlertSettings(kv)) };
  const num = (key: keyof AlertSettings, min: number, max: number) => {
    if (!(key in input)) return null;
    const n = Number(input[key]);
    if (!Number.isFinite(n) || n < min || n > max) return `${key} must be between ${min} and ${max}`;
    (next as Record<string, unknown>)[key] = n;
    return null;
  };
  const problems = [
    num('bigWin', 1, 1e9),
    num('luckZ', 2, 10),
    num('luckMinBets', 5, 10_000),
    num('exposure', 1, 1e10),
    num('roundLoss', 1, 1e10),
    num('dayLoss', 1, 1e11),
    num('volumeZ', 2, 10),
    num('minDeposit', 0, 1e9),
  ].filter(Boolean);
  if (problems.length) return problems[0] as string;
  for (const key of ['notifyDeposits', 'notifyWithdrawals'] as const) if (typeof input[key] === 'boolean') next[key] = input[key] as boolean;
  if (input.pushMinSeverity === 'info' || input.pushMinSeverity === 'warning' || input.pushMinSeverity === 'critical') next.pushMinSeverity = input.pushMinSeverity;
  await kv.set(A.settings, JSON.stringify(next));
  cached = { at: Date.now(), value: next };
  return next;
};

/* ------------------------------------------------------------------ push channels */

const telegramChats = () =>
  (process.env.TELEGRAM_CHAT_ID || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

export const channels = () => ({
  telegram: !!process.env.TELEGRAM_BOT_TOKEN && telegramChats().length > 0,
  webhook: !!process.env.ALERT_WEBHOOK_URL,
});

const ICON: Record<Severity, string> = { info: '🔔', warning: '⚠️', critical: '🚨' };

const push = async (alert: Alert) => {
  const jobs: Promise<unknown>[] = [];
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (token) {
    const lines = [`${ICON[alert.severity]} ${alert.title}`, alert.detail];
    if (alert.username) lines.push(`Player: ${alert.username}`);
    if (alert.score !== undefined) lines.push(`Risk score: ${Math.round(alert.score * 100)}%${alert.reasons?.length ? ` (${alert.reasons.map((r) => r.label).join(', ')})` : ''}`);
    for (const chat_id of telegramChats()) {
      jobs.push(
        fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ chat_id, text: lines.join('\n'), disable_web_page_preview: true }),
          signal: AbortSignal.timeout(3000),
        })
      );
    }
  }
  if (process.env.ALERT_WEBHOOK_URL) {
    jobs.push(
      fetch(process.env.ALERT_WEBHOOK_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(alert),
        signal: AbortSignal.timeout(3000),
      })
    );
  }
  const results = await Promise.allSettled(jobs);
  for (const r of results) if (r.status === 'rejected') console.warn('[alerts] push failed:', (r.reason as Error)?.message);
};

/* ------------------------------------------------------------------ raising */

type AlertListener = (alert: Alert) => void;
const listeners = new Set<AlertListener>();
/** For the Node server: ping open admin panels when an alert is raised. */
export const onAlert = (fn: AlertListener) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};

export interface RaiseInput extends Omit<Alert, 'id' | 'at' | 'category' | 'ack'> {
  /** Raise only once per key while the key lives. */
  once?: { key: string; ttl: number };
  /** Record without pushing to Telegram / webhook or showing a toast. */
  quiet?: boolean;
}

export const raiseAlert = async (kv: KV, input: RaiseInput): Promise<Alert | null> => {
  const { once, quiet, ...rest } = input;
  if (once && !(await kv.setnx(A.once(once.key), '1', once.ttl))) return null;
  const alert: Alert = { id: randomUUID(), at: Date.now(), category: CATEGORY_OF[rest.kind], ...rest };
  if (quiet) alert.severity = 'info';
  await kv.lpush(A.feed, JSON.stringify(alert));
  await kv.ltrim(A.feed, 0, FEED_SIZE - 1);
  if (alert.ref) await kv.set(A.byRef(alert.ref), alert.id, ACK_TTL_SECONDS);
  for (const fn of listeners) {
    try {
      fn(alert);
    } catch {}
  }
  const settings = await getAlertSettings(kv);
  if (!quiet && RANK[alert.severity] >= RANK[settings.pushMinSeverity]) await push(alert);
  return alert;
};

/** Raise without ever failing the request that caused it. */
const safely = async <T>(label: string, run: () => Promise<T>): Promise<T | null> => {
  try {
    return await run();
  } catch (err) {
    console.error(`[alerts] ${label}:`, err);
    return null;
  }
};

const severityOf = (s: Score): Severity => (s.score >= 0.75 ? 'critical' : s.score >= 0.45 ? 'warning' : 'info');

/* ------------------------------------------------------------------ hooks: money */

export const alertDeposit = (
  kv: KV,
  req: { id: string; userId: string; username: string; amount: number; method: string; trxId: string; autoApproved: boolean },
  history: { rejectedBefore: number; approvedBefore: number; pending: number }
) =>
  safely('deposit', async () => {
    const [settings, profile, dist] = await Promise.all([getAlertSettings(kv), getProfile(kv, req.userId), getDist(kv, 'deposit')]);
    const onIp = profile?.lastIp ? (await accountsOnIp(kv, profile.lastIp)).length : 1;
    const amountZ = distZ(dist, logAmount(req.amount));
    await learnDist(kv, 'deposit', logAmount(req.amount), dist);
    const decided = history.rejectedBefore + history.approvedBefore;
    const score = await scoreAndRemember(kv, 'deposit', req.id, {
      newAccount: f.newAccount(profile?.createdAt),
      sharedIp: f.sharedIp(onIp),
      bigAmount: f.bigAmount(amountZ),
      rejectedBefore: decided ? history.rejectedBefore / decided : 0,
      firstDeposit: history.approvedBefore === 0 ? 1 : 0,
      pending: f.ratio(history.pending, 3),
    });
    if (!settings.notifyDeposits) return null;
    const alert = await raiseAlert(kv, {
      kind: 'deposit',
      severity: req.autoApproved ? 'info' : severityOf(score),
      title: req.autoApproved ? `Deposit auto-approved: ${tk(req.amount)}` : `New deposit to review: ${tk(req.amount)}`,
      detail: `${req.method} · TrxID ${req.trxId}`,
      userId: req.userId,
      username: req.username,
      amount: req.amount,
      ref: `dep:${req.id}`,
      score: score.score,
      reasons: score.reasons,
      quiet: req.amount < settings.minDeposit,
    });
    // Nothing for anyone to do: the gateway matched it
    if (alert && req.autoApproved) await ackAlert(kv, alert.id, 'MFS Gateway', 'Auto-approved');
    return alert;
  });

export const alertWithdrawal = (
  kv: KV,
  w: { id: string; userId: string; username: string; amount: number; method: string; account: string; userRole?: string },
  history: { last24h: number }
) =>
  safely('withdrawal', async () => {
    const [settings, profile, [stats], luck, dist] = await Promise.all([
      getAlertSettings(kv),
      getProfile(kv, w.userId),
      statsOf(kv, [w.userId]),
      getLuck(kv, [w.userId]),
      getDist(kv, 'withdraw'),
    ]);
    const onIp = profile?.lastIp ? (await accountsOnIp(kv, profile.lastIp)).length : 1;
    const deposited = Math.max(stats?.deposited ?? 0, 1);
    const amountZ = distZ(dist, logAmount(w.amount));
    await learnDist(kv, 'withdraw', logAmount(w.amount), dist);
    const z = luckZ(luck.get(w.userId)!);
    const score = await scoreAndRemember(kv, 'withdraw', w.id, {
      cashout: f.ratio(((stats?.withdrawn ?? 0) + w.amount) / deposited - 1, 3),
      lowTurnover: 1 - f.ratio((stats?.staked ?? 0) / deposited, 1),
      newAccount: f.newAccount(profile?.createdAt),
      sharedIp: f.sharedIp(onIp),
      luck: f.luck(z),
      bigAmount: f.bigAmount(amountZ),
      velocity: f.ratio(history.last24h, 4),
    });
    if (!settings.notifyWithdrawals) return null;
    return raiseAlert(kv, {
      kind: 'withdrawal',
      severity: severityOf(score),
      title: `${w.userRole === 'agent' ? 'Agent payout' : 'Withdrawal'} requested: ${tk(w.amount)}`,
      detail: `${w.method} to ${w.account} · deposited ${tk(stats?.deposited ?? 0)}, withdrawn ${tk(stats?.withdrawn ?? 0)}, bet ${tk(stats?.staked ?? 0)}`,
      userId: w.userId,
      username: w.username,
      amount: w.amount,
      ref: `wd:${w.id}`,
      score: score.score,
      reasons: score.reasons,
    });
  });

/** An admin approved or rejected a request: teach the model, and close its alert. */
export const learnFromReview = (kv: KV, model: ModelName, id: string, rejected: boolean, outcome: string) =>
  safely('review', async () => {
    await learnDecision(kv, model, id, rejected);
    const alertId = await kv.get(A.byRef(`${model === 'deposit' ? 'dep' : 'wd'}:${id}`));
    if (alertId) await kv.setnx(A.ack(alertId), JSON.stringify({ by: 'Review', at: Date.now(), note: outcome }), ACK_TTL_SECONDS);
  });

/* ------------------------------------------------------------------ hooks: game */

/** After a bet: warn when the round's worst case for the house passes the limit. */
export const checkExposure = (kv: KV, round: { roundId: string; interval: number; pool: number; worstPayout: number }) =>
  safely('exposure', async () => {
    const settings = await getAlertSettings(kv);
    const exposure = round.worstPayout - round.pool;
    if (exposure < settings.exposure) return null;
    const level = Math.floor(exposure / settings.exposure);
    return raiseAlert(kv, {
      kind: 'exposure',
      severity: level >= 2 ? 'critical' : 'warning',
      title: `House at risk: up to ${tk(exposure)} loss this round`,
      detail: `${round.interval}s round ${round.roundId} · pool ${tk(round.pool)}, worst payout ${tk(round.worstPayout)}. Consider pausing or capping the table.`,
      amount: exposure,
      ref: round.roundId,
      once: { key: `exposure:${round.roundId}:${level}`, ttl: 3600 },
    });
  });

/** After a round is settled: big wins, improbable winners, unusual volume and house losses. */
export const afterSettle = (
  kv: KV,
  round: { roundId: string; interval: number; bets: StoredBet[]; digit: number; pool: number; profit: number; dayProfit: number; day: string }
) =>
  safely('settle', async () => {
    const settings = await getAlertSettings(kv);
    const byUser = new Map<string, StoredBet[]>();
    for (const b of round.bets) byUser.set(b.userId, [...(byUser.get(b.userId) ?? []), b]);
    const luck = await getLuck(kv, [...byUser.keys()]);

    for (const [userId, bets] of byUser) {
      const name = bets[0].name;
      const staked = bets.reduce((s, b) => s + b.amount, 0);
      const won = payoutFor(bets, round.digit);
      if (won >= settings.bigWin) {
        await raiseAlert(kv, {
          kind: 'big_win',
          severity: won >= settings.bigWin * 5 ? 'critical' : 'warning',
          title: `Big win: ${name} won ${tk(won)}`,
          detail: `${round.interval}s round ${round.roundId} · digit ${round.digit} · staked ${tk(staked)} (${bets.map((b) => `${b.choice} ${tk(b.amount)}`).join(', ')})`,
          userId,
          username: name,
          amount: won,
          ref: round.roundId,
        });
      }

      const state = addRound(luck.get(userId)!, bets, round.digit);
      const z = luckZ(state);
      // Announce once on crossing the line, then again only for each further whole σ
      if (state.bets >= settings.luckMinBets && z >= settings.luckZ && Math.floor(z) > state.alertedZ) {
        state.alertedZ = Math.floor(z);
        await raiseAlert(kv, {
          kind: 'lucky_player',
          severity: z >= settings.luckZ + 2 ? 'critical' : 'warning',
          title: `${name} is winning far beyond chance (z ${z.toFixed(1)})`,
          detail: `${state.bets} bets, staked ${tk(state.staked)}, paid ${tk(state.paid)} against ${tk(state.expected)} expected. Odds of this by luck: ${oddsText(z)}. Check for linked accounts, bots or a game exploit.`,
          userId,
          username: name,
          amount: state.paid - state.staked,
        });
      }
      await saveLuck(kv, userId, state);
    }

    const poolDist = await getDist(kv, `pool:${round.interval}`);
    const poolZ = distZ(poolDist, logAmount(round.pool), 30);
    await learnDist(kv, `pool:${round.interval}`, logAmount(round.pool), poolDist);
    if (poolZ >= settings.volumeZ) {
      await raiseAlert(kv, {
        kind: 'volume_spike',
        severity: 'warning',
        title: `Unusual betting volume: ${tk(round.pool)} on one ${round.interval}s round`,
        detail: `${poolZ.toFixed(1)}σ above this table's normal (about ${tk(Math.expm1(poolDist.mean))} per round) · ${byUser.size} players.`,
        amount: round.pool,
        ref: round.roundId,
      });
    }

    if (round.profit <= -settings.roundLoss) {
      await raiseAlert(kv, {
        kind: 'house_loss_round',
        severity: round.profit <= -settings.roundLoss * 3 ? 'critical' : 'warning',
        title: `House lost ${tk(-round.profit)} on one round`,
        detail: `${round.interval}s round ${round.roundId} · digit ${round.digit} · pool ${tk(round.pool)}`,
        amount: -round.profit,
        ref: round.roundId,
      });
    }

    if (round.dayProfit <= -settings.dayLoss) {
      const level = Math.floor(-round.dayProfit / settings.dayLoss);
      await raiseAlert(kv, {
        kind: 'house_loss_day',
        severity: 'critical',
        title: `House is down ${tk(-round.dayProfit)} today`,
        detail: `Past the ${tk(settings.dayLoss * level)} daily loss alert. Review top winners and table limits.`,
        amount: -round.dayProfit,
        once: { key: `houseday:${round.day}:${level}`, ttl: 2 * 86_400 },
      });
    }
  });

/* ------------------------------------------------------------------ reading */

export const readAlerts = async (kv: KV, who: AdminIdentity, limit: number) => {
  // Read a little more than asked, since some may be hidden from this role
  const rows = (await kv.lrange(A.feed, 0, Math.min(FEED_SIZE, limit * 2) - 1))
    .map((r) => parse<Alert>(r))
    .filter((a): a is Alert => !!a && canSee(who, a.category))
    .slice(0, limit);
  const acks = rows.length ? await kv.mget(rows.map((a) => A.ack(a.id))) : [];
  return rows.map((a, i) => ({ ...a, ack: parse<Alert['ack']>(acks[i]) }));
};

export const seenAt = async (kv: KV, adminId: string) => Number(await kv.get(A.seen(adminId))) || 0;
export const markSeen = (kv: KV, adminId: string, at: number) => kv.set(A.seen(adminId), String(Math.min(at, Date.now())));

export const ackAlert = async (kv: KV, id: string, by: string, note: string) => {
  const ack = { by, at: Date.now(), note: note.slice(0, 140) };
  await kv.set(A.ack(id), JSON.stringify(ack), ACK_TTL_SECONDS);
  return ack;
};
