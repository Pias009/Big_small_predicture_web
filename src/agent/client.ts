/** Client for /api/agent (see api/agent.ts): agent sign-in and dashboard, admin agent setup, domain lookup. */
import type { LedgerEntry, UserStatus } from '../account/client';

export class AgentApiError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

export interface AgentPlayer {
  username: string;
  joinedAt: string;
  lastSeenAt: string;
  status: UserStatus;
  /** Who invited them, when it wasn't the agent directly. */
  via: string | null;
  bets: number;
  staked: number;
  won: number;
  /** Staked minus won; negative when the player is ahead. */
  loss: number;
  deposited: number;
}

export type WithdrawMethod = 'bKash' | 'Nagad' | 'USDT';

export interface AgentWithdrawal {
  id: string;
  method: WithdrawMethod;
  account: string;
  amount: number;
  status: 'pending' | 'paid' | 'rejected';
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
  totals: { players: number; volume: number; loss: number; due: number; paid: number };
  players: AgentPlayer[];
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
  withdraw: (token: string, w: { method: WithdrawMethod; account: string; amount: number }) => call<AgentDashboard>('withdraw', { body: { token, ...w } }),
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
