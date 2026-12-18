/** Client for /api/deposit (see api/deposit.ts). */

export type DepositMethod = 'bKash' | 'Nagad' | 'USDT';
export type TransactionType = 'send_money' | 'cash_out' | 'none';

export interface DepositAccountPublic {
  id: string;
  method: DepositMethod;
  accountNumber: string;
  transactionType: TransactionType;
  instruction: string;
}

export interface DepositAccount extends DepositAccountPublic {
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface DepositRequest {
  id: string;
  userId: string;
  username: string;
  accountId: string;
  method: DepositMethod;
  transactionType: TransactionType;
  accountNumber: string;
  amount: number;
  trxId: string;
  sender: string;
  status: 'pending' | 'approved' | 'rejected';
  credited: number;
  note: string;
  createdAt: string;
  reviewedAt: string | null;
}

export interface DepositLimits {
  min: number;
  max: number;
  withdrawMin: number;
  withdrawMax: number;
}

export interface WithdrawRequest {
  id: string;
  userId: string;
  username: string;
  userRole?: 'player' | 'agent';
  method: DepositMethod;
  account: string;
  amount: number;
  status: 'pending' | 'paid' | 'rejected' | 'task';
  /** What the admin asked for instead of paying, when status is 'task'. */
  task?: { wager: number; rounds: number; bonus: number };
  payoutTrx: string;
  note: string;
  createdAt: string;
  reviewedAt: string | null;
}

/** A task the admin set before the player may withdraw again: wager and/or bets, for an optional bonus. */
export interface WithdrawTask {
  id: string;
  /** Taka to wager; 0 = no wagering condition. */
  wager: number;
  /** Bets to place; 0 = no bet-count condition. */
  rounds: number;
  /** Taka paid when done; 0 = none. */
  bonus: number;
  note: string;
  progress: { staked: number; bets: number };
  done: boolean;
  createdAt: string;
  completedAt: string | null;
}

export interface TurnoverStatus {
  deposited: number;
  staked: number;
  multiplier: number;
  /** Wagering owed on claimed offer bonuses, included in `required`. */
  bonusWager?: number;
  required: number;
  remaining: number;
  progress: number;
  unlocked: boolean;
}

/** A player's server-side money history, shown next to their request so the admin can judge it. */
export interface PlayerSnapshot {
  bets: number;
  staked: number;
  won: number;
  deposited: number;
  withdrawn: number;
  balance: number;
  status: 'active' | 'blocked';
  role?: 'player' | 'agent';
  lastIp: string;
  turnoverRequired?: number;
  turnoverAchieved?: number;
  turnoverMet?: boolean;
  turnoverMultiplier?: number;
  /** The task the admin set on this player's withdrawals, if any. */
  task?: WithdrawTask | null;
}

export interface MyDeposits {
  requests: DepositRequest[];
  withdrawals: WithdrawRequest[];
  /** Approved taka not yet moved into the wallet. */
  unclaimed: number;
  limits: DepositLimits;
  turnover?: TurnoverStatus;
  /** A withdrawal task the admin set; withdrawals wait until it is done. */
  task?: WithdrawTask | null;
}

export interface DepositAdminData {
  storage: 'redis' | 'file' | 'memory';
  storageProblem: string | null;
  protected: boolean;
  limits: DepositLimits;
  accounts: DepositAccount[];
  requests: DepositRequest[];
  withdrawals: WithdrawRequest[];
  players: Record<string, PlayerSnapshot>;
  totals: { pending: number; pendingAmount: number; approved: number; approvedAmount: number; rejected: number };
  withdrawTotals: { pending: number; pendingAmount: number; paid: number; paidAmount: number };
}

export interface AccountInput {
  id?: string;
  method: DepositMethod;
  accountNumber: string;
  transactionType: TransactionType;
  instruction: string;
  isActive: boolean;
}

export class DepositError extends Error {
  constructor(
    message: string,
    /** HTTP status; 0 when the service couldn't be reached. */
    readonly status: number
  ) {
    super(message);
  }
}

const call = async <T>(action: string, init: { body?: unknown; adminKey?: string } = {}): Promise<T> => {
  let res: Response;
  try {
    res = await fetch(`/api/deposit?${new URLSearchParams({ action })}`, {
      method: init.body ? 'POST' : 'GET',
      headers: {
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...(init.adminKey ? { 'x-admin-key': init.adminKey } : {}),
      },
      body: init.body ? JSON.stringify(init.body) : undefined,
      cache: 'no-store',
    });
  } catch {
    throw new DepositError("Can't reach the deposit service", 0);
  }
  // A static host without the function answers with index.html
  if (!(res.headers.get('content-type') || '').includes('application/json')) throw new DepositError('Deposit service unavailable', 0);
  const data = await res.json();
  if (!res.ok) throw new DepositError(data?.error || 'Deposit request failed', res.status);
  return data as T;
};

import { broadcastRequestChange } from './bus';

export interface DepositCredentials {
  userId: string;
  secret: string;
}

export const depositApi = {
  accounts: () => call<{ accounts: DepositAccountPublic[]; limits: DepositLimits }>('accounts'),
  request: async (input: DepositCredentials & { username: string; accountId: string; amount: number; trxId: string; sender: string }) => {
    const res = await call<MyDeposits & { request: DepositRequest }>('request', { body: input });
    broadcastRequestChange({
      action: res.request.status === 'approved' ? 'deposit_reviewed' : 'deposit_request',
      id: res.request.id,
      userId: input.userId,
      username: input.username,
      amount: input.amount,
      status: res.request.status,
      credited: res.request.credited,
    });
    return res;
  },
  mine: (c: DepositCredentials) => call<MyDeposits>('mine', { body: c }),
  claim: (c: DepositCredentials) => call<MyDeposits & { amount: number }>('claim', { body: c }),
  admin: (adminKey: string) => call<DepositAdminData>('admin', { adminKey }),
  saveAccount: async (input: AccountInput, adminKey: string) => {
    const res = await call<{ account: DepositAccount; accounts: DepositAccount[] }>('save-account', { body: input, adminKey });
    broadcastRequestChange({ action: 'account_saved' });
    return res;
  },
  deleteAccount: async (id: string, adminKey: string) => {
    const res = await call<{ accounts: DepositAccount[] }>('delete-account', { body: { id }, adminKey });
    broadcastRequestChange({ action: 'account_deleted' });
    return res;
  },
  review: async (input: { id: string; approve: boolean; credit?: number; note?: string }, adminKey: string) => {
    const res = await call<{ request: DepositRequest }>('review', { body: input, adminKey });
    broadcastRequestChange({ action: 'deposit_reviewed', id: res.request.id, userId: res.request.userId, username: res.request.username, status: res.request.status, credited: res.request.credited });
    return res;
  },
  withdraw: async (input: DepositCredentials & { username: string; method: DepositMethod; account: string; amount: number }) => {
    const res = await call<MyDeposits & { withdrawal: WithdrawRequest; balance: number }>('withdraw', { body: input });
    broadcastRequestChange({ action: 'withdraw_request', id: res.withdrawal.id, userId: input.userId, username: input.username, amount: input.amount, status: 'pending' });
    return res;
  },
  reviewWithdraw: async (input: { id: string; approve: boolean; payoutTrx?: string; note?: string }, adminKey: string) => {
    const res = await call<{ withdrawal: WithdrawRequest }>('review-withdraw', { body: input, adminKey });
    broadcastRequestChange({ action: 'withdraw_reviewed', id: res.withdrawal.id, userId: res.withdrawal.userId, username: res.withdrawal.username, status: res.withdrawal.status });
    return res;
  },
  /** Hold a withdrawal behind a task instead of paying it: the amount goes back to the player's wallet. */
  taskWithdraw: async (input: { id: string; wager: number; rounds: number; bonus: number; note?: string }, adminKey: string) => {
    const res = await call<{ withdrawal: WithdrawRequest }>('withdraw-task', { body: input, adminKey });
    broadcastRequestChange({ action: 'withdraw_reviewed', id: res.withdrawal.id, userId: res.withdrawal.userId, username: res.withdrawal.username, status: res.withdrawal.status });
    return res;
  },
};

export const TX_LABEL: Record<TransactionType, string> = { send_money: 'Send Money', cash_out: 'Cash Out', none: 'Transfer' };
