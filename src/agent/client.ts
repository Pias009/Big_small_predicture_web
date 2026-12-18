/** Client for /api/agent (see api/agent.ts): full Agent Control Panel, player registration, cashier, history & admin setup. */
import type { Footprint, LedgerEntry, UserStats, UserStatus } from '../account/client';
import type { DepositRequest, WithdrawRequest } from '../deposit/client';

export class AgentApiError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

export interface AgentPlayer {
  userId: string;
  username: string;
  contact: string;
  joinedAt: string;
  lastSeenAt: string;
  lastIp: string;
  lastDevice: string;
  status: UserStatus;
  blockReason: string;
  note: string;
  /** Who invited them, when it wasn't the agent directly. */
  via: string | null;
  balance: number;
  bets: number;
  staked: number;
  won: number;
  /** Staked minus won; negative when the player is ahead. */
  loss: number;
  deposited: number;
  withdrawn: number;
}

export type WithdrawMethod = 'bKash' | 'Nagad' | 'USDT';

export interface AgentWithdrawal {
  id: string;
  method: WithdrawMethod;
  account: string;
  amount: number;
  status: 'pending' | 'paid' | 'rejected' | 'task';
  payoutTrx: string;
  note: string;
  createdAt: string;
}

export interface AgentDashboard {
  agent: { userId: string; username: string; email: string; domain: string; rate: number; status: UserStatus; createdAt: string };
  code: string | null;
  balance: number;
  ledger: LedgerEntry[];
  withdrawals: AgentWithdrawal[];
  withdrawLimits: { min: number; max: number };
  totals: {
    players: number;
    activePlayers: number;
    blockedPlayers: number;
    volume: number;
    stakedTotal?: number;
    wonTotal?: number;
    loss: number;
    due: number;
    paid: number;
    commissionEarned?: number;
    adminProfit?: number;
    pendingPayoutCount?: number;
    pendingPayoutAmount?: number;
    depositedTotal: number;
    withdrawnTotal: number;
    depositedToday: number;
    withdrawnToday: number;
    pendingDeposits: number;
    pendingWithdrawals: number;
  };
  players: AgentPlayer[];
  recentActivity: Footprint[];
}

export interface AgentGameBet {
  id: string;
  userId: string;
  username: string;
  interval: number;
  roundId: string;
  choice: string;
  amount: number;
  digit: number | null;
  payout: number;
  net: number;
  status: 'won' | 'lost' | 'pending';
  at: number;
}

export interface AgentPlayerDetail {
  player: {
    userId: string;
    username: string;
    contact: string;
    createdAt: string;
    lastSeenAt: string;
    lastIp: string;
    lastCountry: string;
    lastDevice: string;
    status: UserStatus;
    blockReason: string;
    note: string;
    balance: number;
    stats: UserStats;
    net: number;
    turnover: {
      required: number;
      achieved: number;
      remaining: number;
      unlocked: boolean;
    };
  };
  ledger: LedgerEntry[];
  footprints: Footprint[];
  deposits: DepositRequest[];
  withdrawals: WithdrawRequest[];
  gameHistory: AgentGameBet[];
}

export interface AgentTransactionsData {
  deposits: DepositRequest[];
  withdrawals: WithdrawRequest[];
  totals: {
    depositPending: number;
    depositApprovedAmount: number;
    withdrawPending: number;
    withdrawPaidAmount: number;
  };
}

export interface AgentGameHistoryData {
  bets: AgentGameBet[];
  summary: {
    count: number;
    totalStaked: number;
    totalPayout: number;
    houseNet: number;
  };
}

export interface AgentNetworkHistoryData {
  ledger: LedgerEntry[];
  footprints: Footprint[];
}

export interface RegisterPlayerInput {
  method: 'phone' | 'email';
  countryCode?: string;
  phone?: string;
  email?: string;
  username: string;
  password: string;
  note?: string;
}

export interface AgentInput {
  email?: string;
  password?: string;
  username?: string;
  domain?: string;
  rate?: number;
}

const call = async <T>(action: string, init: { query?: Record<string, string>; body?: unknown; adminKey?: string } = {}): Promise<T> => {
  let res: Response;
  try {
    res = await fetch(`/api/agent?${new URLSearchParams({ action, ...init.query })}`, {
      method: init.body ? 'POST' : 'GET',
      headers: {
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...(init.adminKey ? { 'x-admin-key': init.adminKey } : {}),
      },
      body: init.body ? JSON.stringify(init.body) : undefined,
      cache: 'no-store',
    });
  } catch {
    throw new AgentApiError("Can't reach the server", 0);
  }
  if (!(res.headers.get('content-type') || '').includes('application/json')) throw new AgentApiError('Agent service unavailable', 0);
  const data = await res.json();
  if (!res.ok) throw new AgentApiError(data?.error || 'Request failed', res.status);
  return data as T;
};

export const agentApi = {
  domain: (host: string) => call<{ code: string; agent: string }>('domain', { query: { host } }),
  login: (email: string, password: string) => call<AgentDashboard & { token: string }>('login', { body: { email, password } }),
  me: (token: string) => call<AgentDashboard>('me', { body: { token } }),
  withdraw: (token: string, w: { method: WithdrawMethod; account: string; amount: number; note?: string }) =>
    call<AgentDashboard>('withdraw', { body: { token, ...w } }),
  changePassword: (token: string, currentPassword: string, newPassword: string) =>
    call<{ token: string; dashboard: AgentDashboard }>('change-password', { body: { token, currentPassword, newPassword } }),
  registerPlayer: (token: string, input: RegisterPlayerInput) =>
    call<{
      createdPlayer: { userId: string; username: string; method: string; identifier: string; inviteCode: string };
      dashboard: AgentDashboard;
    }>('register-player', { body: { token, ...input } }),
  playerDetail: (token: string, playerId: string) => call<AgentPlayerDetail>('player-detail', { body: { token, playerId } }),
  playerStatus: (token: string, input: { playerId: string; status: UserStatus; blockReason?: string }) =>
    call<{ dashboard: AgentDashboard }>('player-status', { body: { token, ...input } }),
  playerNote: (token: string, input: { playerId: string; note: string }) => call<{ ok?: boolean }>('player-note', { body: { token, ...input } }),
  resetPlayerPassword: (token: string, input: { playerId: string; password: string }) =>
    call<{ ok: true }>('reset-player-password', { body: { token, ...input } }),
  transactions: (token: string) => call<AgentTransactionsData>('transactions', { body: { token } }),
  gameHistory: (token: string, filter?: { playerId?: string; interval?: number }) =>
    call<AgentGameHistoryData>('game-history', { body: { token, ...filter } }),
  history: (token: string) => call<AgentNetworkHistoryData>('history', { body: { token } }),
  logout: (token: string) => call<{ ok: true }>('logout', { body: { token } }),
};

export const adminAgentApi = {
  create: (input: AgentInput & { email: string; password: string; username: string }, key: string) =>
    call<{ agent: { userId: string; code: string } }>('create', { body: input, adminKey: key }),
  edit: (input: AgentInput & { id: string }, key: string) => call<{ agent: { userId: string } }>('edit', { body: input, adminKey: key }),
};

const TOKEN_KEY = 'apex_agent_token';

export const agentToken = {
  get: () => {
    try {
      return localStorage.getItem(TOKEN_KEY) || '';
    } catch {
      return '';
    }
  },
  set: (t: string) => {
    try {
      localStorage.setItem(TOKEN_KEY, t);
    } catch {
      /* storage blocked */
    }
  },
  clear: () => {
    try {
      localStorage.removeItem(TOKEN_KEY);
    } catch {
      /* storage blocked */
    }
  },
};

/** Link that signs players up under the agent; on the agent's own domain the code is optional. */
export const agentInviteLink = (code: string, domain?: string) =>
  `${domain ? `https://${domain}/` : `${window.location.origin}${window.location.pathname}`}#/register?ref=${encodeURIComponent(code)}`;
