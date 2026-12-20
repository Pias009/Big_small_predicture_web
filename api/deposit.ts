/**
 * /api/deposit — the numbers players pay into (bKash, Nagad, USDT) and their deposit requests.
 *
 * The admin lists each receiving number and says how players must pay it: bKash/Nagad numbers
 * take either Send Money (personal number) or Cash Out (agent/merchant number); USDT takes a
 * wallet address. A player pays outside the app, then submits the amount and the transaction ID.
 * Nothing is credited until the admin has found that transaction in their own app and approved
 * it; approved amounts then wait here until the player's app claims them into its wallet.
 *
 *   GET  ?action=accounts                       active numbers, for the deposit sheet
 *   POST ?action=request  { userId, secret, username, accountId, amount, trxId, sender }
 *   POST ?action=mine     { userId, secret }    this player's requests and unclaimed credit
 *   POST ?action=claim    { userId, secret }    take the approved, unclaimed credit, once
 *   GET  ?action=admin                          header x-admin-key: numbers, requests, totals
 *   POST ?action=save-account    header x-admin-key  { id?, method, accountNumber, transactionType, instruction, isActive }
 *   POST ?action=delete-account  header x-admin-key  { id }
 *   POST ?action=review          header x-admin-key  { id, approve, credit?, note? }
 *
 * Withdrawals: the amount leaves the player's server wallet when they ask, and comes back if the
 * admin rejects it; "paid" means the admin has sent the money and noted their transaction ID.
 *   POST ?action=withdraw         { userId, secret, username, method, account, amount }
 *   POST ?action=review-withdraw  header x-admin-key  { id, approve, payoutTrx?, note? }
 *   POST ?action=withdraw-task    header x-admin-key  { id, wager?, wagerPercent?, rounds?, bonus?, bonusPercent?, title?, note? }
 *   POST ?action=cancel-task      header x-admin-key  { userId }
 *   POST ?action=save-auto-offer  header x-admin-key  { enabled, ratio, turnoverX, rounds, bonusPercent, title, note }
 *
 * Automatic offer (AutoOfferRule): when a player's withdrawals reach `ratio` × their deposits, the
 * withdrawal is held behind an offer straight away (no admin needed): wager `turnoverX` × the amount
 * for a `bonusPercent` % bonus. Once it is done, their next withdrawal goes to the admin as normal.
 *
 * Instead of paying or rejecting, the admin can make the player an offer: wager ৳X more (or X% of
 * the withdrawal) and/or place N more bets, for a ৳ bonus (or a % of the withdrawal). The withdrawal
 * goes back to the wallet, the app shows the player the offer in a pop-up, further withdrawals wait
 * until it is done, the bonus is paid on completion, and the player then asks again. The admin can
 * cancel an offer that is still running, which frees the player's withdrawals without a bonus.
 *
 * A player proves who they are with the same per-account secret the referral service uses; the
 * first request for an account registers it. Storage: see _store.ts.
 */
import { randomUUID } from 'node:crypto';
import { adminProtected, getStore, metaFrom, storageProblem, type ClientMeta, type KV, type StorageKind } from './_store.js';
import { authorizeAdmin } from './_adminAuth.js';
import { authUser, balancesOf, credit as walletCredit, debit as walletDebit } from './_wallet.js';
import { bonusWagersOf, bumpStat, getProfile, statsOf, track } from './_users.js';
import { applyFirstDepositBonus, readReferralConfig } from './referral.js';
import { reconcileUserClaim } from '../src/gateway/reconciliation.js';
import { alertDeposit, alertWithdrawal, learnFromReview } from './_alerts.js';

/** Smallest and largest deposit, in taka. */
const MIN_DEPOSIT = Number(process.env.DEPOSIT_MIN) || 100;
const MAX_DEPOSIT = Number(process.env.DEPOSIT_MAX) || 25_000;
/** Requests one player can have waiting for review at once. */
const MAX_PENDING = 3;
const MIN_WITHDRAW = Number(process.env.WITHDRAW_MIN) || 200;
const MAX_WITHDRAW = Number(process.env.WITHDRAW_MAX) || 25_000;
/** Withdrawals one player can have waiting at once. */
const MAX_PENDING_WITHDRAWALS = 2;
const ADMIN_LIST_SIZE = 200;

export const METHODS = ['bKash', 'Nagad', 'USDT'] as const;
export type DepositMethod = (typeof METHODS)[number];
export type TransactionType = 'send_money' | 'cash_out' | 'none';

export interface DepositAccount {
  id: string;
  method: DepositMethod;
  /** Mobile number (bKash/Nagad) or wallet address (USDT). */
  accountNumber: string;
  /** How the player must pay this number; always 'none' for USDT. */
  transactionType: TransactionType;
  /** Optional note shown to the player, e.g. "Use the app only" or the USDT network. */
  instruction: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface DepositRequest {
  id: string;
  userId: string;
  username: string;
  accountId: string;
  /** Copied from the account when the request was made, so later edits don't rewrite history. */
  method: DepositMethod;
  transactionType: TransactionType;
  accountNumber: string;
  /** Taka the player says they sent. */
  amount: number;
  trxId: string;
  /** Number or address the player paid from. */
  sender: string;
  status: 'pending' | 'approved' | 'rejected';
  /** Taka actually credited on approval (the admin can adjust it, e.g. for fees). */
  credited: number;
  note: string;
  createdAt: string;
  reviewedAt: string | null;
}

export interface WithdrawRequest {
  id: string;
  userId: string;
  username: string;
  userRole?: 'player' | 'agent';
  method: DepositMethod;
  /** Number or wallet address to pay. */
  account: string;
  amount: number;
  status: 'pending' | 'paid' | 'rejected' | 'task';
  /** What the admin offered instead of paying, when status is 'task'. */
  task?: { wager: number; rounds: number; bonus: number; title?: string };
  /** The offer came from the automatic rule (AutoOfferRule), not from an admin. */
  auto?: boolean;
  /** The admin's own transaction ID once paid. */
  payoutTrx: string;
  note: string;
  createdAt: string;
  reviewedAt: string | null;
}

/** A condition the admin set on a player's withdrawals (see taskWithdraw). */
export interface WithdrawTask {
  id: string;
  /** The withdrawal it was set on. */
  withdrawalId: string;
  /** Taka to wager from when the task was set; 0 = no wagering condition. */
  wager: number;
  /** Bets to place from when the task was set; 0 = no bet-count condition. */
  rounds: number;
  /** Taka credited when the task is done; 0 = none. */
  bonus: number;
  /** Headline of the offer pop-up the player sees. */
  title?: string;
  /** The admin's message to the player. */
  note: string;
  /** The withdrawal amount the offer was made on, in taka. */
  withdrawAmount?: number;
  /** The player's totals when the task was set: progress counts from here. */
  baseStaked: number;
  baseBets: number;
  status: 'active' | 'done';
  createdAt: string;
  completedAt: string | null;
}

export const DEFAULT_OFFER_TITLE = 'Special offer for you';

/**
 * The automatic withdrawal offer. When a player's withdrawals (paid + waiting + the one they are
 * asking for) reach `ratio` × what they have deposited, the withdrawal is not sent to the admin:
 * the money stays in their wallet and they get an offer instead. To complete it they wager
 * `turnoverX` × the withdrawal amount (and place `rounds` bets, if set); they then get a bonus of
 * `bonusPercent` % of the withdrawal and their next withdrawal goes to the admin as normal.
 * The admin edits this rule on the Requests page.
 */
export interface AutoOfferRule {
  enabled: boolean;
  /** Withdrawals ÷ deposits at which the offer kicks in, e.g. 2 = withdrawing twice what they deposited. */
  ratio: number;
  /** Turnover to complete the offer, as a multiple of the withdrawal amount (1 = wager the amount once). */
  turnoverX: number;
  /** Bets to place as well; 0 = no bet-count condition. */
  rounds: number;
  /** Bonus paid on completion, as a percent of the withdrawal amount; 0 = no bonus. */
  bonusPercent: number;
  /** Pop-up headline. */
  title: string;
  /** Message to the player; empty = a message written from the numbers. May use {amount} {wager} {bets} {bonus}. */
  note: string;
  updatedAt: string | null;
}

export const DEFAULT_AUTO_OFFER: AutoOfferRule = {
  enabled: true,
  ratio: 2,
  turnoverX: 1,
  rounds: 0,
  bonusPercent: 5,
  title: DEFAULT_OFFER_TITLE,
  note: '',
  updatedAt: null,
};

/** A task as the player and admin see it, with progress. */
export interface WithdrawTaskView {
  id: string;
  withdrawalId: string;
  wager: number;
  rounds: number;
  bonus: number;
  title: string;
  note: string;
  withdrawAmount: number;
  progress: { staked: number; bets: number };
  done: boolean;
  createdAt: string;
  completedAt: string | null;
}

const K = {
  accounts: 'dep:accounts',
  request: (id: string) => `dep:r:${id}`,
  requests: 'dep:reqs',
  mine: (userId: string) => `dep:u:${userId}`,
  trx: (method: string, trx: string) => `dep:trx:${method}:${trx}`,
  reviewed: (id: string) => `dep:rv:${id}`,
  secret: (userId: string) => `dep:s:${userId}`,
  pending: (userId: string) => `dep:p:${userId}`,
  withdrawal: (id: string) => `wd:r:${id}`,
  withdrawals: 'wd:reqs',
  myWithdrawals: (userId: string) => `wd:u:${userId}`,
  withdrawReviewed: (id: string) => `wd:rv:${id}`,
  task: (userId: string) => `wd:task:${userId}`,
  taskPaid: (taskId: string) => `wd:taskpaid:${taskId}`,
  autoOffer: 'wd:autooffer',
};

const parse = <T>(raw: string | null | undefined): T | null => {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
};

const text = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);

/** 01XXXXXXXXX from "+880 1X...", "8801X..." or "01X-..."; '' when it isn't a Bangladeshi mobile number. */
const bdMobile = (v: unknown) => {
  const digits = String(v ?? '').replace(/\D/g, '').replace(/^88(?=01)/, '');
  return /^01[3-9]\d{8}$/.test(digits) ? digits : '';
};
const walletAddress = (v: unknown) => {
  const a = String(v ?? '').trim();
  return /^[A-Za-z0-9]{20,100}$/.test(a) ? a : '';
};
const isMobile = (m: DepositMethod) => m !== 'USDT';

/* ------------------------------------------------------------------ results */

type Result = { status: number; body: unknown };
const ok = (body: unknown): Result => ({ status: 200, body });
const fail = (status: number, error: string): Result => ({ status, body: { error } });

const limits = () => ({ min: MIN_DEPOSIT, max: MAX_DEPOSIT, withdrawMin: MIN_WITHDRAW, withdrawMax: MAX_WITHDRAW });

/* ------------------------------------------------------------------ realtime events */

export type DepositEvent = {
  action: 'deposit_request' | 'withdraw_request' | 'deposit_reviewed' | 'withdraw_reviewed' | 'account_saved' | 'account_deleted';
  id?: string;
  userId?: string;
  username?: string;
  amount?: number;
  status?: string;
  credited?: number;
};

type DepositListener = (event: DepositEvent) => void;
const depositListeners: Set<DepositListener> = new Set();
export const onDepositEvent = (fn: DepositListener) => {
  depositListeners.add(fn);
  return () => {
    depositListeners.delete(fn);
  };
};
export const emitDepositEvent = (event: DepositEvent) => {
  for (const fn of depositListeners) {
    try {
      fn(event);
    } catch (e) {
      console.error('[deposit event error]', e);
    }
  }
};

/* ------------------------------------------------------------------ accounts */

export const DEFAULT_ACCOUNTS: DepositAccount[] = [
  {
    id: 'default-bkash',
    method: 'bKash',
    accountNumber: '01712345678',
    transactionType: 'send_money',
    instruction: 'Send Money to this personal bKash number. Copy and enter your TrxID.',
    isActive: true,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'default-nagad',
    method: 'Nagad',
    accountNumber: '01812345678',
    transactionType: 'cash_out',
    instruction: 'Cash Out to this Nagad agent number. Copy and enter your TrxID.',
    isActive: true,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'default-usdt',
    method: 'USDT',
    accountNumber: 'TQn9Y2khEsLJW1ChVWFMSMeSTow5KAnsP5',
    transactionType: 'none',
    instruction: 'USDT (TRC20 network). Copy and enter your transaction hash.',
    isActive: true,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
];

const readAccounts = async (kv: KV): Promise<DepositAccount[]> => {
  const raw = await kv.get(K.accounts);
  if (!raw) {
    await kv.set(K.accounts, JSON.stringify(DEFAULT_ACCOUNTS));
    return DEFAULT_ACCOUNTS;
  }
  const parsed = parse<DepositAccount[]>(raw);
  if (!parsed || parsed.length === 0) {
    await kv.set(K.accounts, JSON.stringify(DEFAULT_ACCOUNTS));
    return DEFAULT_ACCOUNTS;
  }
  return parsed;
};

/** What players see: active numbers only, without bookkeeping fields. */
const publicAccounts = (all: DepositAccount[]) =>
  all
    .filter((a) => a.isActive)
    .map(({ id, method, accountNumber, transactionType, instruction }) => ({ id, method, accountNumber, transactionType, instruction }));

const saveAccount = async (kv: KV, input: Record<string, unknown>): Promise<Result> => {
  const method = METHODS.find((m) => m === input.method);
  if (!method) return fail(400, 'Method must be bKash, Nagad or USDT');
  const accountNumber = isMobile(method) ? bdMobile(input.accountNumber) : walletAddress(input.accountNumber);
  if (!accountNumber) {
    return fail(400, isMobile(method) ? 'Enter an 11-digit mobile number starting with 01' : 'Enter a valid wallet address (letters and digits only)');
  }
  let transactionType: TransactionType = 'none';
  if (isMobile(method)) {
    const t = input.transactionType ?? 'send_money';
    if (t !== 'send_money' && t !== 'cash_out') return fail(400, 'Transaction type must be Send Money or Cash Out');
    transactionType = t;
  }

  const all = await readAccounts(kv);
  const id = input.id ? String(input.id) : '';
  const existing = id ? all.find((a) => a.id === id) : undefined;
  if (id && !existing) return fail(404, 'Number not found');
  if (all.some((a) => a.id !== id && a.method === method && a.accountNumber === accountNumber)) {
    return fail(409, `That ${method} number is already listed`);
  }

  const now = new Date().toISOString();
  const account: DepositAccount = {
    id: existing?.id ?? randomUUID(),
    method,
    accountNumber,
    transactionType,
    instruction: text(input.instruction, 140),
    isActive: input.isActive === undefined ? (existing?.isActive ?? true) : !!input.isActive,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };
  const next = existing ? all.map((a) => (a.id === id ? account : a)) : [...all, account];
  await kv.set(K.accounts, JSON.stringify(next));
  emitDepositEvent({ action: 'account_saved' });
  return ok({ account, accounts: next });
};

const deleteAccount = async (kv: KV, input: Record<string, unknown>): Promise<Result> => {
  const all = await readAccounts(kv);
  const next = all.filter((a) => a.id !== String(input.id ?? ''));
  if (next.length === all.length) return fail(404, 'Number not found');
  await kv.set(K.accounts, JSON.stringify(next));
  emitDepositEvent({ action: 'account_deleted' });
  return ok({ accounts: next });
};

/* ------------------------------------------------------------------ players */

/** The shared account check (see _wallet.ts); it also honours secrets this service registered before. */
const authed = (kv: KV, input: Record<string, unknown>) => authUser(kv, input.userId, input.secret);

const readRequests = async (kv: KV, ids: string[]) =>
  (await kv.mget(ids.map(K.request))).map((raw) => parse<DepositRequest>(raw)).filter((x): x is DepositRequest => !!x);

export const myRequests = async (kv: KV, userId: string, limit = 20) =>
  (await readRequests(kv, await kv.lrange(K.mine(userId), -limit))).reverse();

const readWithdrawals = async (kv: KV, ids: string[]) =>
  (await kv.mget(ids.map(K.withdrawal))).map((raw) => parse<WithdrawRequest>(raw)).filter((x): x is WithdrawRequest => !!x);

export const myWithdrawals = async (kv: KV, userId: string, limit = 20) =>
  (await readWithdrawals(kv, await kv.lrange(K.myWithdrawals(userId), -limit))).reverse();

/* ------------------------------------------------------------------ withdrawal tasks */

const readTask = async (kv: KV, userId: string) => parse<WithdrawTask>(await kv.get(K.task(userId)));

const viewTask = (t: WithdrawTask, stats: { staked: number; bets: number } | undefined): WithdrawTaskView => {
  const staked = t.status === 'done' ? t.wager : Math.max(0, Math.floor((stats?.staked ?? 0) - t.baseStaked));
  const bets = t.status === 'done' ? t.rounds : Math.max(0, (stats?.bets ?? 0) - t.baseBets);
  return {
    id: t.id,
    withdrawalId: t.withdrawalId,
    wager: t.wager,
    rounds: t.rounds,
    bonus: t.bonus,
    title: t.title || DEFAULT_OFFER_TITLE,
    note: t.note,
    withdrawAmount: t.withdrawAmount ?? 0,
    progress: { staked: Math.min(staked, t.wager), bets: Math.min(bets, t.rounds) },
    done: t.status === 'done' || (staked >= t.wager && bets >= t.rounds),
    createdAt: t.createdAt,
    completedAt: t.completedAt,
  };
};

/** The admin's view of players' tasks, without paying anything. */
const taskViews = async (kv: KV, userIds: string[]) => {
  const [tasks, stats] = await Promise.all([kv.mget(userIds.map(K.task)), statsOf(kv, userIds)]);
  return tasks.map((raw, i) => {
    const t = parse<WithdrawTask>(raw);
    return t ? viewTask(t, stats[i]) : null;
  });
};

/**
 * The player's task with up-to-date progress. A task that has just been completed is marked done
 * and its bonus paid, once. Returns null when the player has no task.
 */
const settleTask = async (kv: KV, userId: string): Promise<WithdrawTaskView | null> => {
  const t = await readTask(kv, userId);
  if (!t) return null;
  const [stats] = await statsOf(kv, [userId]);
  const view = viewTask(t, stats);
  if (t.status === 'done' || !view.done) return view;
  // Completed now: only the first caller pays the bonus
  if (!(await kv.setnx(K.taskPaid(t.id), '1'))) return view;
  // Cancelled by the admin in the meantime: nothing to pay
  const current = await readTask(kv, userId);
  if (!current || current.id !== t.id) return current ? viewTask(current, stats) : null;
  const done: WithdrawTask = { ...t, status: 'done', completedAt: new Date().toISOString() };
  await kv.set(K.task(userId), JSON.stringify(done));
  const profile = await getProfile(kv, userId);
  const username = profile?.username || 'Player';
  if (t.bonus > 0) {
    // The app announces it with its own pop-up (WithdrawOfferPopup) and refreshes the balance
    await walletCredit(kv, userId, t.bonus, 'withdraw_task_bonus', t.id, `Withdrawal offer bonus ৳${t.bonus}`);
  }
  await track(kv, userId, username, 'withdraw_task', `Offer complete${t.bonus ? ` · bonus ৳${t.bonus} paid` : ''}: you can withdraw again`);
  return viewTask(done, stats);
};

const taskRemaining = (t: WithdrawTaskView) => {
  const parts: string[] = [];
  if (t.progress.staked < t.wager) parts.push(`wager ৳${(t.wager - t.progress.staked).toLocaleString()} more`);
  if (t.progress.bets < t.rounds) parts.push(`place ${(t.rounds - t.progress.bets).toLocaleString()} more bets`);
  return parts.join(' and ');
};

/* ------------------------------------------------------------------ automatic withdrawal offer */

const numIn = (v: unknown, lo: number, hi: number, fallback: number) => {
  const n = Number(v);
  return v !== undefined && v !== null && v !== '' && Number.isFinite(n) && n >= lo && n <= hi ? Math.round(n * 100) / 100 : fallback;
};

export const readAutoOffer = async (kv: KV): Promise<AutoOfferRule> => {
  const saved = parse<Partial<AutoOfferRule>>(await kv.get(K.autoOffer)) ?? {};
  const d = DEFAULT_AUTO_OFFER;
  return {
    enabled: typeof saved.enabled === 'boolean' ? saved.enabled : d.enabled,
    ratio: numIn(saved.ratio, 0.1, 1000, d.ratio),
    turnoverX: numIn(saved.turnoverX, 0, 100, d.turnoverX),
    rounds: Math.floor(numIn(saved.rounds, 0, 100_000, d.rounds)),
    bonusPercent: numIn(saved.bonusPercent, 0, 1000, d.bonusPercent),
    title: text(saved.title, 60) || d.title,
    note: text(saved.note, 300),
    updatedAt: typeof saved.updatedAt === 'string' ? saved.updatedAt : null,
  };
};

const saveAutoOffer = async (kv: KV, input: Record<string, unknown>): Promise<Result> => {
  const bad = (v: unknown, lo: number, hi: number) => {
    const n = Number(v);
    return v === undefined || v === null || v === '' || !Number.isFinite(n) || n < lo || n > hi;
  };
  if (bad(input.ratio, 0.1, 1000)) return fail(400, 'The trigger must be between 0.1x and 1000x of deposits');
  if (bad(input.turnoverX, 0, 100)) return fail(400, 'Turnover must be between 0x and 100x of the withdrawal');
  if (bad(input.rounds ?? 0, 0, 100_000) || !Number.isInteger(Number(input.rounds ?? 0))) return fail(400, 'Bets must be a whole number up to 100,000');
  if (bad(input.bonusPercent ?? 0, 0, 1000)) return fail(400, 'Bonus must be between 0% and 1000%');
  if (!(Number(input.turnoverX) > 0) && !(Number(input.rounds) > 0)) return fail(400, 'Set a turnover, a number of bets, or both');
  const rule: AutoOfferRule = {
    enabled: input.enabled !== false,
    ratio: Math.round(Number(input.ratio) * 100) / 100,
    turnoverX: Math.round(Number(input.turnoverX) * 100) / 100,
    rounds: Number(input.rounds ?? 0),
    bonusPercent: Math.round(Number(input.bonusPercent ?? 0) * 100) / 100,
    title: text(input.title, 60) || DEFAULT_OFFER_TITLE,
    note: text(input.note, 300),
    updatedAt: new Date().toISOString(),
  };
  await kv.set(K.autoOffer, JSON.stringify(rule));
  return ok({ autoOffer: rule });
};

/** The player's message for an automatic offer: the admin's text with {amount} {wager} {bets} {bonus} filled in, or one written from the numbers. */
const autoOfferNote = (rule: AutoOfferRule, amount: number, wager: number, rounds: number, bonus: number) => {
  const tk = (n: number) => `৳${n.toLocaleString()}`;
  if (rule.note) {
    return rule.note
      .replace(/\{amount\}/g, tk(amount))
      .replace(/\{wager\}/g, tk(wager))
      .replace(/\{bets\}/g, rounds.toLocaleString())
      .replace(/\{bonus\}/g, tk(bonus))
      .slice(0, 300);
  }
  const goal = [wager ? `wager ${tk(wager)}` : '', rounds ? `place ${rounds.toLocaleString()} bets` : ''].filter(Boolean).join(' and ');
  return `Your ${tk(amount)} is still in your wallet. ${goal[0].toUpperCase()}${goal.slice(1)}${bonus ? ` to earn an extra ${tk(bonus)} bonus` : ''}, then withdraw.`;
};

/**
 * Whether this withdrawal should become an offer: the rule is on, and the player's withdrawals
 * (paid + waiting + this one) reach `ratio` × their deposits. Returns the offer's numbers, or null.
 */
const autoOfferFor = async (kv: KV, userId: string, amount: number, earlier: WithdrawRequest[]) => {
  const rule = await readAutoOffer(kv);
  if (!rule.enabled) return null;
  const [stats] = await statsOf(kv, [userId]);
  const deposited = stats?.deposited ?? 0;
  const waiting = earlier.filter((w) => w.status === 'pending').reduce((s, w) => s + w.amount, 0);
  const withdrawing = (stats?.withdrawn ?? 0) + waiting + amount;
  if (withdrawing < rule.ratio * deposited) return null;
  const wager = Math.round(amount * rule.turnoverX);
  const rounds = rule.rounds;
  if (!wager && !rounds) return null;
  const bonus = Math.floor((amount * rule.bonusPercent) / 100);
  return { rule, deposited, withdrawing, wager, rounds, bonus, note: autoOfferNote(rule, amount, wager, rounds, bonus), stats };
};

/** Put a player's withdrawals behind an offer; progress counts from now. Replaces any offer they had. */
const startTask = async (
  kv: KV,
  w: WithdrawRequest,
  o: { wager: number; rounds: number; bonus: number; title: string; note: string },
  stats?: { staked: number; bets: number }
) => {
  const base = stats ?? (await statsOf(kv, [w.userId]))[0];
  const task: WithdrawTask = {
    id: randomUUID(),
    withdrawalId: w.id,
    ...o,
    withdrawAmount: w.amount,
    baseStaked: base?.staked ?? 0,
    baseBets: base?.bets ?? 0,
    status: 'active',
    createdAt: new Date().toISOString(),
    completedAt: null,
  };
  await kv.set(K.task(w.userId), JSON.stringify(task));
  return task;
};

const mine = async (kv: KV, userId: string) => {
  const [[stats], [bonusWager]] = await Promise.all([statsOf(kv, [userId]), bonusWagersOf(kv, [userId])]);
  const refConfig = await readReferralConfig(kv);
  const deposited = stats?.deposited ?? 0;
  const staked = stats?.staked ?? 0;
  const multiplier = refConfig.turnoverMultiplier;
  // Deposit turnover plus the wagering owed on claimed offer bonuses
  const required = Math.round(deposited * multiplier + bonusWager);
  const remaining = Math.max(0, required - Math.floor(staked));
  const progress = required > 0 ? Math.min(100, Math.round((staked / required) * 100)) : 100;
  const unlocked = staked >= required;

  return {
    requests: await myRequests(kv, userId),
    withdrawals: await myWithdrawals(kv, userId),
    task: await settleTask(kv, userId),
    unclaimed: Number(await kv.get(K.pending(userId))) || 0,
    limits: limits(),
    turnover: {
      deposited,
      staked,
      multiplier,
      bonusWager,
      required,
      remaining,
      progress,
      unlocked,
    },
  };
};

const request = async (kv: KV, input: Record<string, unknown>, meta: ClientMeta): Promise<Result> => {
  const userId = input.userId as string;
  const username = text(input.username, 24);
  if (!username) return fail(400, 'Missing username');

  const account = (await readAccounts(kv)).find((a) => a.id === input.accountId && a.isActive);
  if (!account) return fail(409, 'That number is no longer taking deposits. Please pick another.');

  const amount = Number(input.amount);
  if (!Number.isInteger(amount) || amount < MIN_DEPOSIT || amount > MAX_DEPOSIT) {
    return fail(400, `Deposits must be a whole amount between ৳${MIN_DEPOSIT.toLocaleString()} and ৳${MAX_DEPOSIT.toLocaleString()}`);
  }
  const trxId = text(input.trxId, 100).replace(/\s/g, '');
  if (!/^[A-Za-z0-9]{6,100}$/.test(trxId)) return fail(400, 'Enter the transaction ID from your payment receipt');
  const sender = isMobile(account.method) ? bdMobile(input.sender) : walletAddress(input.sender) || text(input.sender, 100);
  if (isMobile(account.method) && !sender) return fail(400, `Enter the ${account.method} number you paid from`);

  const earlier = await myRequests(kv, userId);
  const waiting = earlier.filter((r) => r.status === 'pending').length;
  if (waiting >= MAX_PENDING) return fail(429, 'You already have deposits waiting for review. Please wait for them to be checked.');

  // One request per transaction, across every player
  if (!(await kv.setnx(K.trx(account.method, trxId.toUpperCase()), userId))) {
    return fail(409, 'This transaction ID has already been submitted');
  }

  const req: DepositRequest = {
    id: randomUUID(),
    userId,
    username,
    accountId: account.id,
    method: account.method,
    transactionType: account.transactionType,
    accountNumber: account.accountNumber,
    amount,
    trxId,
    sender,
    status: 'pending',
    credited: 0,
    note: '',
    createdAt: new Date().toISOString(),
    reviewedAt: null,
  };
  await kv.set(K.request(req.id), JSON.stringify(req));
  await kv.rpush(K.requests, req.id);
  await kv.rpush(K.mine(userId), req.id);
  await track(kv, userId, username, 'deposit_request', `${account.method} ৳${amount} · TrxID ${trxId}`, meta);

  // Register with MFS Gateway for automatic carrier SMS reconciliation
  if (account.method === 'bKash' || account.method === 'Nagad' || (account.method as string).toLowerCase().includes('rocket')) {
    const provider = account.method === 'bKash' ? 'BKASH' : account.method === 'Nagad' ? 'NAGAD' : 'ROCKET';
    try {
      const claimResult = await reconcileUserClaim(userId, {
        provider,
        targetNumber: account.accountNumber,
        amount,
        trxId,
        senderNumber: sender,
        userId,
      });

      if (claimResult.status === 'CLAIMED') {
        req.status = 'approved';
        req.credited = amount;
        req.reviewedAt = new Date().toISOString();
        req.note = 'Auto-matched via MFS Gateway SMS';
        await kv.set(K.request(req.id), JSON.stringify(req));
        await kv.set(K.reviewed(req.id), 'approved');
      }
    } catch (e) {
      console.warn('MFS Gateway sync error:', e);
    }
  }

  emitDepositEvent({ action: req.status === 'approved' ? 'deposit_reviewed' : 'deposit_request', id: req.id, userId, username, amount: req.amount, status: req.status, credited: req.credited });
  await alertDeposit(
    kv,
    { id: req.id, userId, username, amount, method: account.method, trxId, autoApproved: req.status === 'approved' },
    {
      rejectedBefore: earlier.filter((r) => r.status === 'rejected').length,
      approvedBefore: earlier.filter((r) => r.status === 'approved').length,
      pending: waiting,
    }
  );
  return ok({ request: req, ...(await mine(kv, userId)) });
};

/* ------------------------------------------------------------------ admin */

const review = async (kv: KV, input: Record<string, unknown>): Promise<Result> => {
  const id = String(input.id ?? '');
  const req = parse<DepositRequest>(await kv.get(K.request(id)));
  if (!req) return fail(404, 'Request not found');
  if (req.status !== 'pending') return fail(409, `This request was already ${req.status}`);

  const approve = input.approve === true;
  const credit = input.credit === undefined || input.credit === null || input.credit === '' ? req.amount : Number(input.credit);
  if (approve && !(Number.isInteger(credit) && credit > 0 && credit <= MAX_DEPOSIT * 2)) return fail(400, 'Credit must be a whole amount above 0');

  // Two admins clicking at once: only the first decision counts
  if (!(await kv.setnx(K.reviewed(id), approve ? 'approved' : 'rejected'))) return fail(409, 'This request was just reviewed');

  const done: DepositRequest = {
    ...req,
    status: approve ? 'approved' : 'rejected',
    credited: approve ? credit : 0,
    note: text(input.note, 140),
    reviewedAt: new Date().toISOString(),
  };
  await kv.set(K.request(id), JSON.stringify(done));
  if (approve) {
    await walletCredit(kv, req.userId, credit, 'deposit', req.id, `${req.method} TrxID ${req.trxId}`);
    await bumpStat(kv, req.userId, 'deposited', credit * 100);
    // Only tells the app to announce it; the money is already in the wallet
    await kv.incrby(K.pending(req.userId), credit);
    await track(kv, req.userId, req.username, 'deposit_approved', `${req.method} ৳${credit} credited · TrxID ${req.trxId}`);

    // Referral bonus on the player's first deposit (welcome bonus, and the inviter's bonus)
    try {
      await applyFirstDepositBonus(kv, { userId: req.userId, username: req.username, amount: credit, ref: req.id });
    } catch (bonusErr) {
      console.error('[deposit referral bonus error]', bonusErr);
    }
    // Deposit offer bonus (1st, 2nd, 3rd … and reload offers on every deposit), on top of the referral bonus
    // (imported here: offers.ts imports this file)
    try {
      const { autoClaimDepositLadderOffers } = await import('./offers.js');
      await autoClaimDepositLadderOffers(kv, req.userId, req.username, req.id);
    } catch (offerErr) {
      console.error('[deposit first-deposit offer error]', offerErr);
    }
  } else {
    // A rejected transaction ID can be submitted again (e.g. after a typo in the amount)
    await kv.del(K.trx(req.method, req.trxId.toUpperCase()));
    await track(kv, req.userId, req.username, 'deposit_rejected', `${req.method} ৳${req.amount}${done.note ? ` · ${done.note}` : ''}`);
  }
  emitDepositEvent({ action: 'deposit_reviewed', id: done.id, userId: req.userId, username: req.username, status: done.status, credited: done.credited });
  await learnFromReview(kv, 'deposit', id, !approve, approve ? `Approved ৳${credit}` : `Rejected${done.note ? `: ${done.note}` : ''}`);
  return ok({ request: done });
};

/** Also used by agents (api/agent.ts), whose `userId` comes from their session. */
export const WITHDRAW_LIMITS = { min: MIN_WITHDRAW, max: MAX_WITHDRAW };

export const requestWithdrawal = async (kv: KV, input: Record<string, unknown>, meta: ClientMeta): Promise<Result> => {
  const userId = input.userId as string;
  const username = text(input.username, 24);
  if (!username) return fail(400, 'Missing username');
  const method = METHODS.find((m) => m === input.method);
  if (!method) return fail(400, 'Choose bKash, Nagad or USDT');
  const account = isMobile(method) ? bdMobile(input.account) : walletAddress(input.account);
  if (!account) return fail(400, isMobile(method) ? `Enter your 11-digit ${method} number` : 'Enter a valid USDT wallet address');
  const amount = Number(input.amount);
  if (!Number.isInteger(amount) || amount < MIN_WITHDRAW || amount > MAX_WITHDRAW) {
    return fail(400, `Withdrawals must be a whole amount between ৳${MIN_WITHDRAW.toLocaleString()} and ৳${MAX_WITHDRAW.toLocaleString()}`);
  }

  const profile = await getProfile(kv, userId);
  const userRole: 'player' | 'agent' = input.userRole === 'agent' || profile?.role === 'agent' ? 'agent' : 'player';

  // A task the admin set on an earlier withdrawal must be done first
  const task = userRole !== 'agent' ? await settleTask(kv, userId) : null;
  if (task && !task.done) {
    return fail(400, `Complete your withdrawal offer first: ${taskRemaining(task)}.`);
  }

  // Check deposit turnover requirement for players before creating withdrawal request
  if (userRole !== 'agent') {
    const [[userStats], [bonusWager]] = await Promise.all([statsOf(kv, [userId]), bonusWagersOf(kv, [userId])]);
    const refConfig = await readReferralConfig(kv);
    const multiplier = refConfig.turnoverMultiplier;
    const requiredTurnover = Math.round((userStats?.deposited ?? 0) * multiplier + bonusWager);
    const staked = userStats?.staked ?? 0;
    if (staked < requiredTurnover) {
      const remaining = requiredTurnover - Math.floor(staked);
      return fail(
        400,
        `Turnover requirement not met. You have wagered ৳${Math.floor(staked).toLocaleString()} of ৳${requiredTurnover.toLocaleString()} required (৳${remaining.toLocaleString()} remaining).`
      );
    }
  }

  const earlierWithdrawals = await myWithdrawals(kv, userId);
  const waiting = earlierWithdrawals.filter((w) => w.status === 'pending').length;
  const maxPending = userRole === 'agent' ? 5 : MAX_PENDING_WITHDRAWALS;
  if (waiting >= maxPending) return fail(429, 'You already have withdrawals waiting. Please wait for them to be paid.');

  // Taking out `ratio` × what they put in: hold the withdrawal behind an offer instead of sending it
  // to the admin. Skipped right after an offer is completed, so that withdrawal goes through.
  const offer = userRole !== 'agent' && !task?.done ? await autoOfferFor(kv, userId, amount, earlierWithdrawals) : null;
  if (offer) {
    const [balance] = await balancesOf(kv, [userId]);
    if (balance < amount) return fail(409, 'Not enough balance for this withdrawal');
    const now = new Date().toISOString();
    const held: WithdrawRequest = {
      id: randomUUID(),
      userId,
      username,
      userRole,
      method,
      account,
      amount,
      status: 'task',
      task: { wager: offer.wager, rounds: offer.rounds, bonus: offer.bonus, title: offer.rule.title },
      auto: true,
      payoutTrx: '',
      note: offer.note,
      createdAt: now,
      reviewedAt: now,
    };
    await kv.setnx(K.withdrawReviewed(held.id), 'task');
    await startTask(kv, held, { wager: offer.wager, rounds: offer.rounds, bonus: offer.bonus, title: offer.rule.title, note: offer.note }, offer.stats);
    await kv.set(K.withdrawal(held.id), JSON.stringify(held));
    await kv.rpush(K.withdrawals, held.id);
    await kv.rpush(K.myWithdrawals(userId), held.id);
    const ratio = offer.deposited > 0 ? `${(offer.withdrawing / offer.deposited).toFixed(1)}×` : 'no';
    const goal = [offer.wager ? `wager ৳${offer.wager.toLocaleString()}` : '', offer.rounds ? `${offer.rounds.toLocaleString()} bets` : ''].filter(Boolean).join(' + ');
    await track(
      kv,
      userId,
      username,
      'withdraw_task',
      `Auto offer on ${method} ৳${amount}: withdrawals ৳${offer.withdrawing.toLocaleString()} = ${ratio} deposits (৳${offer.deposited.toLocaleString()}) · task: ${goal}${offer.bonus ? ` for ৳${offer.bonus} bonus` : ''}`,
      meta
    );
    emitDepositEvent({ action: 'withdraw_reviewed', id: held.id, userId, username, amount, status: 'task' });
    return ok({ withdrawal: held, balance, ...(await mine(kv, userId)) });
  }

  const id = randomUUID();
  // The money leaves the wallet now, so it can't be bet or withdrawn twice while waiting
  const balance = await walletDebit(kv, userId, amount, 'withdraw', id, `${method} ${account}`);
  if (balance === null) return fail(409, 'Not enough balance for this withdrawal');

  const w: WithdrawRequest = {
    id,
    userId,
    username,
    userRole,
    method,
    account,
    amount,
    status: 'pending',
    payoutTrx: '',
    note: text(input.note, 140),
    createdAt: new Date().toISOString(),
    reviewedAt: null,
  };
  await kv.set(K.withdrawal(id), JSON.stringify(w));
  await kv.rpush(K.withdrawals, id);
  await kv.rpush(K.myWithdrawals(userId), id);
  // The completed task has done its job; this request goes to the admin like any other
  if (task?.done) await kv.del(K.task(userId));
  await track(
    kv,
    userId,
    username,
    'withdraw_request',
    `${userRole === 'agent' ? 'Agent payout · ' : ''}${method} ৳${amount} to ${account}`,
    meta
  );
  emitDepositEvent({ action: 'withdraw_request', id: w.id, userId, username, amount: w.amount, status: 'pending' });
  const dayAgo = Date.now() - 86_400_000;
  await alertWithdrawal(kv, w, { last24h: earlierWithdrawals.filter((x) => new Date(x.createdAt).getTime() > dayAgo).length });
  return ok({ withdrawal: w, balance, ...(await mine(kv, userId)) });
};

const reviewWithdraw = async (kv: KV, input: Record<string, unknown>): Promise<Result> => {
  const id = String(input.id ?? '');
  const w = parse<WithdrawRequest>(await kv.get(K.withdrawal(id)));
  if (!w) return fail(404, 'Withdrawal not found');
  if (w.status !== 'pending') return fail(409, `This withdrawal was already ${w.status}`);
  const approve = input.approve === true;
  const payoutTrx = text(input.payoutTrx, 100);
  if (approve && !payoutTrx) return fail(400, 'Enter the transaction ID of the payment you sent');
  if (!(await kv.setnx(K.withdrawReviewed(id), approve ? 'paid' : 'rejected'))) return fail(409, 'This withdrawal was just reviewed');

  const done: WithdrawRequest = { ...w, status: approve ? 'paid' : 'rejected', payoutTrx: approve ? payoutTrx : '', note: text(input.note, 140), reviewedAt: new Date().toISOString() };
  await kv.set(K.withdrawal(id), JSON.stringify(done));
  if (approve) {
    await bumpStat(kv, w.userId, 'withdrawn', w.amount * 100);
    await track(kv, w.userId, w.username, 'withdraw_paid', `${w.method} ৳${w.amount} paid · TrxID ${payoutTrx}`);
  } else {
    await walletCredit(kv, w.userId, w.amount, 'withdraw_refund', id, done.note || 'Withdrawal rejected');
    await track(kv, w.userId, w.username, 'withdraw_rejected', `${w.method} ৳${w.amount} returned to wallet${done.note ? ` · ${done.note}` : ''}`);
  }
  emitDepositEvent({ action: 'withdraw_reviewed', id: done.id, userId: w.userId, username: w.username, status: done.status });
  await learnFromReview(kv, 'withdraw', id, !approve, approve ? `Paid · TrxID ${payoutTrx}` : `Rejected${done.note ? `: ${done.note}` : ''}`);
  return ok({ withdrawal: done });
};

const intIn = (v: unknown, max: number) => {
  const n = v === undefined || v === null || v === '' ? 0 : Number(v);
  return Number.isInteger(n) && n >= 0 && n <= max ? n : -1;
};

/**
 * Hold a player's withdrawal behind a task: the amount goes back to their wallet, and they can
 * withdraw again once they have wagered `wager` taka and/or placed `rounds` bets from now on.
 * `bonus` taka is paid when they finish. Replaces any task the player already had.
 */
const taskWithdraw = async (kv: KV, input: Record<string, unknown>): Promise<Result> => {
  const id = String(input.id ?? '');
  const w = parse<WithdrawRequest>(await kv.get(K.withdrawal(id)));
  if (!w) return fail(404, 'Withdrawal not found');
  if (w.status !== 'pending') return fail(409, `This withdrawal was already ${w.status}`);
  const profile = await getProfile(kv, w.userId);
  if (w.userRole === 'agent' || profile?.role === 'agent') return fail(400, 'Tasks are for players, not agent payouts');

  // A percent is of the withdrawal amount; it wins over a fixed amount when both are sent
  const pct = (v: unknown, max: number) => {
    if (v === undefined || v === null || v === '') return 0;
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 && n <= max ? n : -1;
  };
  const wagerPercent = pct(input.wagerPercent, 10_000);
  const bonusPercent = pct(input.bonusPercent, 1_000);
  if (wagerPercent < 0) return fail(400, 'Turnover % must be between 0 and 10000');
  if (bonusPercent < 0) return fail(400, 'Bonus % must be between 0 and 1000');
  const wager = wagerPercent > 0 ? Math.round((w.amount * wagerPercent) / 100) : intIn(input.wager, 10_000_000);
  const rounds = intIn(input.rounds, 100_000);
  const bonus = bonusPercent > 0 ? Math.floor((w.amount * bonusPercent) / 100) : intIn(input.bonus, 1_000_000);
  if (wager < 0) return fail(400, 'The wager must be a whole amount of taka');
  if (rounds < 0) return fail(400, 'The number of bets must be a whole number');
  if (bonus < 0) return fail(400, 'The bonus must be a whole amount of taka');
  if (!wager && !rounds) return fail(400, 'Set an amount to wager, a number of bets, or both');
  const note = text(input.note, 300);
  const title = text(input.title, 60) || DEFAULT_OFFER_TITLE;

  if (!(await kv.setnx(K.withdrawReviewed(id), 'task'))) return fail(409, 'This withdrawal was just reviewed');

  const now = new Date().toISOString();
  await startTask(kv, w, { wager, rounds, bonus, title, note });

  const done: WithdrawRequest = { ...w, status: 'task', task: { wager, rounds, bonus, title }, note, reviewedAt: now };
  await kv.set(K.withdrawal(id), JSON.stringify(done));
  await walletCredit(kv, w.userId, w.amount, 'withdraw_refund', id, 'Withdrawal on hold: complete the offer, then withdraw again');
  const goal = [wager ? `wager ৳${wager.toLocaleString()}` : '', rounds ? `${rounds.toLocaleString()} bets` : ''].filter(Boolean).join(' + ');
  await track(kv, w.userId, w.username, 'withdraw_task', `${w.method} ৳${w.amount} returned to wallet · task: ${goal}${bonus ? ` for ৳${bonus} bonus` : ''}${note ? ` · ${note}` : ''}`);
  emitDepositEvent({ action: 'withdraw_reviewed', id: done.id, userId: w.userId, username: w.username, status: done.status });
  return ok({ withdrawal: done });
};

/** Withdraw an offer the player has not finished yet: their withdrawals are free again, no bonus is paid. */
const cancelTask = async (kv: KV, input: Record<string, unknown>): Promise<Result> => {
  const userId = String(input.userId ?? '');
  const t = await readTask(kv, userId);
  if (!t) return fail(404, 'This player has no offer');
  if (t.status === 'done') return fail(409, 'The player has already completed this offer');
  // Stops a completion racing with the cancel from paying the bonus
  if (!(await kv.setnx(K.taskPaid(t.id), 'cancelled'))) return fail(409, 'The player has just completed this offer');
  await kv.del(K.task(userId));
  const profile = await getProfile(kv, userId);
  await track(kv, userId, profile?.username || 'Player', 'withdraw_task', 'Offer cancelled by admin: you can withdraw again');
  emitDepositEvent({ action: 'withdraw_reviewed', id: t.withdrawalId, userId, username: profile?.username || 'Player', status: 'task' });
  return ok({ cancelled: true });
};

/** What the admin needs to judge a request: the player's server-side money history. */
const snapshots = async (kv: KV, userIds: string[]) => {
  const ids = [...new Set(userIds)];
  const refConfig = await readReferralConfig(kv);
  const [stats, balances, profiles, bonusWagers, tasks] = await Promise.all([
    statsOf(kv, ids),
    balancesOf(kv, ids),
    Promise.all(ids.map((id) => getProfile(kv, id))),
    bonusWagersOf(kv, ids),
    taskViews(kv, ids),
  ]);
  return Object.fromEntries(
    ids.map((id, i) => {
      const dep = stats[i]?.deposited ?? 0;
      const stk = stats[i]?.staked ?? 0;
      const req = Math.round(dep * refConfig.turnoverMultiplier + (bonusWagers[i] ?? 0));
      return [
        id,
        {
          ...stats[i],
          balance: balances[i],
          status: profiles[i]?.status ?? 'active',
          role: profiles[i]?.role ?? 'player',
          lastIp: profiles[i]?.lastIp ?? '',
          turnoverRequired: req,
          turnoverAchieved: stk,
          turnoverMet: stk >= req,
          turnoverMultiplier: refConfig.turnoverMultiplier,
          task: tasks[i],
        },
      ];
    })
  );
};

const admin = async (kv: KV, kind: StorageKind): Promise<Result> => {
  const [accounts, ids, wIds] = await Promise.all([readAccounts(kv), kv.lrange(K.requests, -ADMIN_LIST_SIZE), kv.lrange(K.withdrawals, -ADMIN_LIST_SIZE)]);
  const requests = (await readRequests(kv, ids)).reverse();
  const withdrawals = (await readWithdrawals(kv, wIds)).reverse();
  const players = await snapshots(kv, [...requests.filter((r) => r.status === 'pending').map((r) => r.userId), ...withdrawals.map((w) => w.userId)]);
  const sum = (rows: DepositRequest[], f: (r: DepositRequest) => number) => rows.reduce((s, r) => s + f(r), 0);
  const pending = requests.filter((r) => r.status === 'pending');
  const approved = requests.filter((r) => r.status === 'approved');
  return ok({
    storage: kind,
    storageProblem: storageProblem(),
    protected: adminProtected(),
    limits: limits(),
    accounts,
    requests,
    withdrawals,
    players,
    autoOffer: await readAutoOffer(kv),
    withdrawTotals: {
      pending: withdrawals.filter((w) => w.status === 'pending').length,
      pendingAmount: withdrawals.filter((w) => w.status === 'pending').reduce((s, w) => s + w.amount, 0),
      paid: withdrawals.filter((w) => w.status === 'paid').length,
      paidAmount: withdrawals.filter((w) => w.status === 'paid').reduce((s, w) => s + w.amount, 0),
    },
    totals: {
      pending: pending.length,
      pendingAmount: sum(pending, (r) => r.amount),
      approved: approved.length,
      approvedAmount: sum(approved, (r) => r.credited),
      rejected: requests.length - pending.length - approved.length,
    },
  });
};

/** Shared by the Vercel Function below and server.ts. */
export async function handleDeposit(
  method: string,
  action: string,
  input: Record<string, unknown>,
  adminKey?: string | null,
  meta: ClientMeta = { ip: '', country: '', device: '' }
): Promise<Result> {
  const { kv, kind } = getStore();
  try {
    if (['admin', 'save-account', 'delete-account', 'review', 'review-withdraw', 'withdraw-task', 'cancel-task', 'save-auto-offer'].includes(action)) {
      const required: ('requests' | 'payments' | 'overview')[] =
        action === 'save-account' || action === 'delete-account'
          ? ['payments']
          : ['review', 'review-withdraw', 'withdraw-task', 'cancel-task', 'save-auto-offer'].includes(action)
            ? ['requests']
            : ['requests', 'payments', 'overview'];
      const auth = await authorizeAdmin(kv, adminKey, required);
      if (!auth.ok) return fail(auth.status, auth.error);
      if (method === 'GET' && action === 'admin') return admin(kv, kind);
      if (action === 'save-account') return saveAccount(kv, input);
      if (action === 'delete-account') return deleteAccount(kv, input);
      if (action === 'review-withdraw') return reviewWithdraw(kv, input);
      if (action === 'withdraw-task') return taskWithdraw(kv, input);
      if (action === 'cancel-task') return cancelTask(kv, input);
      if (action === 'save-auto-offer') return saveAutoOffer(kv, input);
      return review(kv, input);
    }

    if (method === 'GET' && action === 'accounts') return ok({ accounts: publicAccounts(await readAccounts(kv)), limits: limits() });
    if (method === 'POST' && ['request', 'withdraw', 'mine', 'claim'].includes(action)) {
      if (!(await authed(kv, input))) return fail(403, 'Account mismatch');
      const userId = input.userId as string;
      if (action === 'request' || action === 'withdraw') {
        if ((await getProfile(kv, userId))?.status === 'blocked') return fail(403, 'Your account is suspended. Please contact customer service.');
        return action === 'request' ? request(kv, input, meta) : requestWithdrawal(kv, input, meta);
      }
      if (action === 'mine') return ok(await mine(kv, userId));
      const amount = Number(await kv.getdel(K.pending(userId))) || 0;
      return ok({ amount, ...(await mine(kv, userId)) });
    }
    return fail(400, 'Unknown action');
  } catch (err) {
    console.error('[deposit]', err);
    return fail(500, 'Deposit service unavailable');
  }
}

const respond = async (request: Request, input: Record<string, unknown>) => {
  const url = new URL(request.url);
  const r = await handleDeposit(request.method, url.searchParams.get('action') || '', input, request.headers.get('x-admin-key'), metaFrom((n) => request.headers.get(n)));
  return Response.json(r.body, { status: r.status, headers: { 'Cache-Control': 'no-store' } });
};

export function GET(request: Request) {
  return respond(request, Object.fromEntries(new URL(request.url).searchParams));
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  return respond(request, body && typeof body === 'object' ? body : {});
}
