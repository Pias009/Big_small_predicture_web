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
  method: DepositMethod;
  account: string;
  amount: number;
  status: 'pending' | 'paid' | 'rejected';
  payoutTrx: string;
  note: string;
  createdAt: string;
  reviewedAt: string | null;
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
  lastIp: string;
}

export interface MyDeposits {
  requests: DepositRequest[];
  withdrawals: WithdrawRequest[];
  /** Approved taka not yet moved into the wallet. */
  unclaimed: number;
  limits: DepositLimits;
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

export interface DepositCredentials {
  userId: string;
  secret: string;
}

export const depositApi = {
  accounts: () => call<{ accounts: DepositAccountPublic[]; limits: DepositLimits }>('accounts'),
  request: (input: DepositCredentials & { username: string; accountId: string; amount: number; trxId: string; sender: string }) =>
    call<MyDeposits & { request: DepositRequest }>('request', { body: input }),
  mine: (c: DepositCredentials) => call<MyDeposits>('mine', { body: c }),
  claim: (c: DepositCredentials) => call<MyDeposits & { amount: number }>('claim', { body: c }),
  admin: (adminKey: string) => call<DepositAdminData>('admin', { adminKey }),
  saveAccount: (input: AccountInput, adminKey: string) => call<{ account: DepositAccount; accounts: DepositAccount[] }>('save-account', { body: input, adminKey }),
  deleteAccount: (id: string, adminKey: string) => call<{ accounts: DepositAccount[] }>('delete-account', { body: { id }, adminKey }),
  review: (input: { id: string; approve: boolean; credit?: number; note?: string }, adminKey: string) =>
    call<{ request: DepositRequest }>('review', { body: input, adminKey }),
  withdraw: (input: DepositCredentials & { username: string; method: DepositMethod; account: string; amount: number }) =>
    call<MyDeposits & { withdrawal: WithdrawRequest; balance: number }>('withdraw', { body: input }),
  reviewWithdraw: (input: { id: string; approve: boolean; payoutTrx?: string; note?: string }, adminKey: string) =>
    call<{ withdrawal: WithdrawRequest }>('review-withdraw', { body: input, adminKey }),
};

export const TX_LABEL: Record<TransactionType, string> = { send_money: 'Send Money', cash_out: 'Cash Out', none: 'Transfer' };
