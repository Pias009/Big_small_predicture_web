/**
 * Server-side wallets: the only balance that counts. Every change is a ledger entry, amounts are
 * stored as integer cents, and debits can't overdraw (subtract, and put it back if that went
 * below zero). The app on the player's device only mirrors this balance.
 *
 * Also the shared account check for every money action: a player proves who they are with their
 * account's secret, registered the first time any service sees it.
 */
import { createHash, randomUUID } from 'node:crypto';
import type { KV } from './_store.js';

const W = {
  secret: (id: string) => `wal:s:${id}`,
  balance: (id: string) => `wal:${id}`,
  ledger: (id: string) => `wal:tx:${id}`,
  /** Every non-game entry (deposits, withdrawals, bonuses, adjustments), newest first, for the admin. */
  feed: 'wal:tx:all',
};

export type LedgerType =
  | 'deposit'
  | 'withdraw'
  | 'withdraw_refund'
  | 'bet'
  | 'win'
  | 'referral'
  | 'adjust'
  | 'commission'
  | 'welcome'
  | 'referral_deposit_bonus'
  | 'referral_deposit_commission'
  | 'offer_bonus'
  | 'withdraw_task_bonus';

export interface LedgerEntry {
  id: string;
  userId: string;
  type: LedgerType;
  /** Taka, positive for money in, negative for money out. */
  amount: number;
  /** Balance right after this entry, in taka. */
  balance: number;
  at: number;
  /** Round, request or bonus this came from. */
  ref?: string;
  note?: string;
}

export const validId = (v: unknown): v is string => typeof v === 'string' && /^[\w-]{4,64}$/.test(v);
export const validSecret = (v: unknown): v is string => typeof v === 'string' && v.length >= 16 && v.length <= 128;
export const hashSecret = (secret: string) => createHash('sha256').update(secret).digest('hex');

const cents = (taka: number) => Math.round(taka * 100);
const taka = (c: number) => Math.round(c) / 100;

const parse = <T>(raw: string | null | undefined): T | null => {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
};

/**
 * True when `secret` is this account's. The first call registers it, but only if it agrees with
 * any secret the deposit or referral services saw earlier, so a stolen UID can't claim an account.
 */
export const authUser = async (kv: KV, userId: unknown, secret: unknown): Promise<boolean> => {
  if (!validId(userId) || !validSecret(secret)) return false;
  const h = hashSecret(secret);
  const known = await kv.get(W.secret(userId));
  if (known) return known === h;
  const [dep, member] = await kv.mget([`dep:s:${userId}`, `ref:m:${userId}`]);
  if (dep && dep !== h) return false;
  const m = parse<{ secretHash?: string }>(member);
  if (m?.secretHash && m.secretHash !== h) return false;
  return (await kv.setnx(W.secret(userId), h)) || (await kv.get(W.secret(userId))) === h;
};

export const balanceOf = async (kv: KV, userId: string) => taka(Number(await kv.get(W.balance(userId))) || 0);

export const balancesOf = async (kv: KV, userIds: string[]) => (await kv.mget(userIds.map(W.balance))).map((v) => taka(Number(v) || 0));

const record = async (kv: KV, entry: LedgerEntry) => {
  const row = JSON.stringify(entry);
  await kv.lpush(W.ledger(entry.userId), row);
  await kv.ltrim(W.ledger(entry.userId), 0, 299);
  if (entry.type !== 'bet' && entry.type !== 'win') {
    await kv.lpush(W.feed, row);
    await kv.ltrim(W.feed, 0, 499);
  }
};

const entry = (userId: string, type: LedgerType, amount: number, balanceCents: number, ref?: string, note?: string): LedgerEntry => ({
  id: randomUUID(),
  userId,
  type,
  amount: Math.round(amount * 100) / 100,
  balance: taka(balanceCents),
  at: Date.now(),
  ...(ref ? { ref } : {}),
  ...(note ? { note } : {}),
});

/** Add money; returns the new balance. */
export const credit = async (kv: KV, userId: string, amount: number, type: LedgerType, ref?: string, note?: string) => {
  const after = await kv.incrbyGet(W.balance(userId), cents(amount));
  await record(kv, entry(userId, type, amount, after, ref, note));
  return taka(after);
};

/** Take money if it's there; returns the new balance, or null when the balance is too low. */
export const debit = async (kv: KV, userId: string, amount: number, type: LedgerType, ref?: string, note?: string) => {
  const after = await kv.incrbyGet(W.balance(userId), -cents(amount));
  if (after < 0) {
    await kv.incrby(W.balance(userId), cents(amount));
    return null;
  }
  await record(kv, entry(userId, type, -amount, after, ref, note));
  return taka(after);
};

export const ledgerOf = async (kv: KV, userId: string, count = 50) =>
  (await kv.lrange(W.ledger(userId), 0, count - 1)).map((r) => parse<LedgerEntry>(r)).filter((x): x is LedgerEntry => !!x);

export const ledgerFeed = async (kv: KV, count = 200) =>
  (await kv.lrange(W.feed, 0, count - 1)).map((r) => parse<LedgerEntry>(r)).filter((x): x is LedgerEntry => !!x);
