/** Client for /api/users (see api/users.ts): server wallet, activity trail and admin player controls. */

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
  amount: number;
  balance: number;
  at: number;
  ref?: string;
  note?: string;
}

export type UserStatus = 'active' | 'blocked';
export type UserRole = 'player' | 'agent';

export interface Footprint {
  at: number;
  userId: string;
  username: string;
  type: string;
  detail: string;
  ip: string;
  country: string;
  device: string;
}

export interface UserStats {
  bets: number;
  staked: number;
  won: number;
  deposited: number;
  withdrawn: number;
}

export interface AdminUser {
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
  role: UserRole;
  agentRate: number;
  referredBy: string | null;
  note: string;
  stats: UserStats;
  balance: number;
  /** Winnings minus stakes: positive means the player is ahead of the house. */
  net: number;
}

export interface StorageInfo {
  storage: 'redis' | 'file' | 'memory';
  storageProblem: string | null;
  protected: boolean;
}

export interface Overview extends StorageInfo {
  users: { total: number; newToday: number; activeToday: number; online: number; blocked: number; agents: number };
  game: {
    volume: number;
    volumeToday: number;
    volumeMonth: number;
    houseProfit: number;
    houseProfitToday: number;
    houseProfitMonth: number;
    adminNetProfit?: number;
    adminNetProfitToday?: number;
    adminNetProfitMonth?: number;
    agentCommissionTotal?: number;
    agentCommissionToday?: number;
    agentCommissionMonth?: number;
    agentCommissionDue?: number;
    agentCommissionPaid?: number;
    agentPlayersNetLoss?: number;
    liveBoardRunningProfit: number;
    bets: number;
    betsToday: number;
  };
  money: {
    walletTotal: number;
    depositsPending: number;
    depositsPendingAmount: number;
    depositsToday: number;
    depositsMonth: number;
    depositsAllTime: number;
    depositsAcceptedCountToday: number;
    depositsAcceptedCountTotal: number;
    withdrawalsPending: number;
    withdrawalsPendingAmount: number;
    agentPayoutsPending?: number;
    agentPayoutsPendingAmount?: number;
    withdrawalsToday: number;
    withdrawalsMonth: number;
    withdrawalsAllTime: number;
    withdrawalsAcceptedCountToday: number;
    withdrawalsAcceptedCountTotal: number;
    bonusesToday: number;
    bonusesMonth: number;
    bonusesTotal: number;
    referralsToday: number;
    commissionsToday: number;
  };
  activity: Footprint[];
}

export interface UserDetail {
  user: AdminUser;
  ledger: LedgerEntry[];
  footprints: Footprint[];
  sameIp: { userId: string; username: string; status: UserStatus }[];
  deposits: { id: string; method: string; amount: number; credited: number; trxId: string; status: string; createdAt: string; note: string }[];
  withdrawals: { id: string; method: string; account: string; amount: number; payoutTrx: string; status: string; createdAt: string; note: string }[];
  invited: { userId: string; username: string; createdAt: string; status: UserStatus }[];
  agentDue: number;
}

export interface Agent extends Omit<AdminUser, 'stats' | 'balance' | 'net'> {
  /** Login email; '' for a player promoted from Users who hasn't been given a login yet. */
  email: string;
  domain: string;
  code: string | null;
  balance?: number;
  players: number;
  /** Stakes of their players' settled bets. */
  volume: number;
  /** Their players' net loss (stakes minus winnings); negative when the players are ahead. */
  loss: number;
  due: number;
  paid: number;
  commissionEarned?: number;
  adminProfit?: number;
}

export interface RiskRow {
  userId: string;
  username: string;
  status: UserStatus;
  balance: number;
  net: number;
  staked: number;
  deposited: number;
  withdrawn: number;
  lastSeenAt: string;
  blockReason?: string;
}

export interface RiskData extends StorageInfo {
  topWinners: RiskRow[];
  withdrawHeavy: RiskRow[];
  bigBalances: RiskRow[];
  blocked: RiskRow[];
  sharedIps: { ip: string; users: { userId: string; username: string; status: UserStatus; referredBy: string | null }[] }[];
}

export class ApiError extends Error {
  constructor(
    message: string,
    /** HTTP status; 0 when the service couldn't be reached. */
    readonly status: number
  ) {
    super(message);
  }
}

const call = async <T>(action: string, init: { query?: Record<string, string>; body?: unknown; adminKey?: string } = {}): Promise<T> => {
  let res: Response;
  try {
    res = await fetch(`/api/users?${new URLSearchParams({ action, ...init.query })}`, {
      method: init.body ? 'POST' : 'GET',
      headers: {
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...(init.adminKey ? { 'x-admin-key': init.adminKey } : {}),
      },
      body: init.body ? JSON.stringify(init.body) : undefined,
      cache: 'no-store',
    });
  } catch {
    throw new ApiError("Can't reach the server", 0);
  }
  if (!(res.headers.get('content-type') || '').includes('application/json')) throw new ApiError('Account service unavailable', 0);
  const data = await res.json();
  if (!res.ok) throw new ApiError(data?.error || 'Request failed', res.status);
  return data as T;
};

export interface Credentials {
  userId: string;
  secret: string;
}

export interface WalletState {
  balance: number;
  ledger: LedgerEntry[];
  status: UserStatus;
  blockReason: string;
}

export const accountApi = {
  ping: (c: Credentials & { username: string; contact: string; event?: 'login' | 'register' | 'open' }) =>
    call<{ status: UserStatus; blockReason: string; role: UserRole; balance: number }>('ping', { body: c }),
  wallet: (c: Credentials) => call<WalletState>('wallet', { body: c }),
};

export const adminUsersApi = {
  overview: (key: string) => call<Overview>('overview', { adminKey: key }),
  list: (key: string) => call<StorageInfo & { users: AdminUser[] }>('list', { adminKey: key }),
  user: (id: string, key: string) => call<UserDetail>('user', { query: { id }, adminKey: key }),
  footprints: (key: string) => call<StorageInfo & { footprints: Footprint[]; ledger: LedgerEntry[]; names: Record<string, string> }>('footprints', { adminKey: key }),
  agents: (key: string) => call<StorageInfo & { agents: Agent[] }>('agents', { adminKey: key }),
  risk: (key: string) => call<RiskData>('risk', { adminKey: key }),
  update: (patch: { id: string; status?: UserStatus; blockReason?: string; role?: UserRole; agentRate?: number; note?: string }, key: string) =>
    call<{ user: AdminUser }>('update', { body: patch, adminKey: key }),
  adjust: (input: { id: string; amount: number; note: string }, key: string) => call<{ balance: number }>('adjust', { body: input, adminKey: key }),
  payAgent: (id: string, key: string) => call<{ paid: number; balance: number }>('pay-agent', { body: { id }, adminKey: key }),
};

export const LEDGER_LABEL: Record<LedgerType, string> = {
  deposit: 'Deposit',
  withdraw: 'Withdrawal',
  withdraw_refund: 'Withdrawal returned',
  bet: 'Bet',
  win: 'Win',
  referral: 'Referral bonus',
  adjust: 'Admin adjustment',
  commission: 'Agent commission',
  welcome: 'Welcome credit',
  referral_deposit_bonus: 'First deposit bonus',
  referral_deposit_commission: 'Referral deposit bonus',
  offer_bonus: 'Offer bonus',
  withdraw_task_bonus: 'Withdrawal task bonus',
};
