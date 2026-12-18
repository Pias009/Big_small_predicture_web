/** Client for /api/admin: unified control login, session check, and RBAC roles & staff management. */

export type AdminSection =
  | 'overview'
  | 'alerts'
  | 'game'
  | 'risk'
  | 'users'
  | 'footprints'
  | 'gateway'
  | 'requests'
  | 'payments'
  | 'agents'
  | 'affiliates'
  | 'offers'
  | 'support'
  | 'testing'
  | 'profit_split'
  | 'roles';

export interface SectionMeta {
  id: AdminSection;
  label: string;
  group: string;
  description: string;
}

export const ADMIN_SECTIONS_META: SectionMeta[] = [
  { id: 'overview', label: 'Dashboard', group: 'Overview', description: 'Executive KPIs, daily/monthly profit & live summary' },
  { id: 'alerts', label: 'Alerts & ML', group: 'Overview', description: 'Deposit/withdrawal notifications, big wins, house risk alerts and the learning risk scores' },
  { id: 'game', label: 'Game control', group: 'Game', description: 'Round timers, table pause/limits & manual overrides' },
  { id: 'risk', label: 'Risk management', group: 'Game', description: 'House risk engine, top winners & shared IP detection' },
  { id: 'users', label: 'User accounts', group: 'Players', description: 'Player directory, balances, adjustments & blocking' },
  { id: 'footprints', label: 'User footprints', group: 'Players', description: 'Live activity logs & wallet transaction audit feed' },
  { id: 'gateway', label: 'MFS SMS Gateway', group: 'Money', description: 'Carrier SMS devices, SIM pool & auto-reconciliation' },
  { id: 'requests', label: 'Deposit & withdrawal', group: 'Money', description: 'Approve/reject player deposits & process withdrawals' },
  { id: 'payments', label: 'Payment methods', group: 'Money', description: 'Configure bKash, Nagad & USDT receiving numbers' },
  { id: 'agents', label: 'Agent control', group: 'Growth', description: 'Create/edit agents, domains, rates & commission payouts' },
  { id: 'affiliates', label: 'Affiliates', group: 'Growth', description: 'Referral codes, bonus settings & turnover rules' },
  { id: 'offers', label: 'Offers & bonuses', group: 'Growth', description: 'Create deposit, first-deposit, turnover & other offers, and see who claimed them' },
  { id: 'support', label: 'Support tickets', group: 'Players', description: 'Answer tickets from the support assistant and see questions it could not answer' },
  { id: 'testing', label: 'Test players', group: 'Developer', description: 'Simulated player generator & E2E verification tools' },
  {
    id: 'profit_split',
    label: 'Daily 30% Cut',
    group: 'Administration',
    description: 'Super Admin daily 30% profit cut (25% Super Admin + 5% Development)',
  },
  { id: 'roles', label: 'Roles & Staff', group: 'Administration', description: 'Create roles with section permissions & manage admin logins' },
];

export interface AdminIdentity {
  id: string;
  loginId: string;
  username: string;
  email: string;
  roleId: string;
  roleName: string;
  permissions: AdminSection[];
  isMaster: boolean;
  /** The Main Admin (site owner). */
  isOwner: boolean;
}

export interface AdminRoleDto {
  id: string;
  name: string;
  description: string;
  permissions: AdminSection[];
  isSystem?: boolean;
  staffCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface AdminStaffDto {
  id: string;
  loginId: string;
  username: string;
  email: string;
  roleId: string;
  roleName: string;
  status: 'active' | 'blocked';
  isOwner: boolean;
  createdAt: string;
  lastLoginAt: string | null;
}

export type UnifiedLoginResponse =
  | {
      accountType: 'admin';
      /** First section this role may open; navigate with adminHash(section). */
      section: AdminSection;
      token: string;
      admin: AdminIdentity;
    }
  | {
      accountType: 'agent';
      redirectTo: string;
      token: string;
      agent: { userId: string; username: string; email: string };
    };

export interface ProfitCutSettlement {
  day: string;
  netProfit: number;
  cutPool30: number;
  superAdmin25: number;
  dev5: number;
  settledAt: string;
  settledBy: string;
  note: string;
}

export interface ProfitCutDayRow {
  day: string;
  volume: number;
  bets: number;
  houseProfit: number;
  agentCommission: number;
  netProfit: number;
  cutPool30: number;
  superAdmin25: number;
  dev5: number;
  retained70: number;
  settlement: ProfitCutSettlement | null;
}

export interface ProfitCutReport {
  today: ProfitCutDayRow;
  rows: ProfitCutDayRow[];
  summary: {
    days: number;
    todayKey: string;
    totalNetProfit: number;
    totalCut30: number;
    totalSuperAdmin25: number;
    totalDev5: number;
    totalRetained70: number;
    settledCut30: number;
    settledSuperAdmin25: number;
    settledDev5: number;
    pendingCut30: number;
    pendingSuperAdmin25: number;
    pendingDev5: number;
  };
}

export class AdminAuthError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

const call = async <T>(
  action: string,
  init: { query?: Record<string, string>; body?: unknown; adminKey?: string } = {}
): Promise<T> => {
  let res: Response;
  try {
    res = await fetch(`/api/admin?${new URLSearchParams({ action, ...init.query })}`, {
      method: init.body ? 'POST' : 'GET',
      headers: {
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...(init.adminKey ? { 'x-admin-key': init.adminKey } : {}),
      },
      body: init.body ? JSON.stringify(init.body) : undefined,
      cache: 'no-store',
    });
  } catch {
    throw new AdminAuthError("Can't reach the server", 0);
  }
  if (!(res.headers.get('content-type') || '').includes('application/json')) {
    throw new AdminAuthError('Admin auth service unavailable', 0);
  }
  const data = await res.json();
  if (!res.ok) throw new AdminAuthError(data?.error || 'Request failed', res.status);
  return data as T;
};

export const adminAuthApi = {
  login: (loginId: string, password: string) => call<UnifiedLoginResponse>('login', { body: { loginId, password } }),
  unlockKey: (adminKey: string) =>
    call<{ accountType: 'admin'; section: AdminSection; token: string; admin: AdminIdentity }>('unlock-key', { body: { adminKey } }),
  logout: (token: string) => call<{ ok: true }>('logout', { body: { token } }),
  me: (adminKey: string) => call<{ admin: AdminIdentity; sections: AdminSection[] }>('me', { adminKey }),
  roles: (adminKey: string) =>
    call<{ sections: AdminSection[]; roles: AdminRoleDto[]; staff: AdminStaffDto[] }>('roles', { adminKey }),
  saveRole: (input: { id?: string; name: string; description?: string; permissions: AdminSection[] }, adminKey: string) =>
    call<{ role: AdminRoleDto }>('save-role', { body: input, adminKey }),
  deleteRole: (id: string, adminKey: string) => call<{ deleted: string }>('delete-role', { body: { id }, adminKey }),
  saveStaff: (
    input: { id?: string; loginId: string; username: string; email?: string; password?: string; roleId: string; status?: 'active' | 'blocked' },
    adminKey: string
  ) => call<{ staff: AdminStaffDto; token?: string }>('save-staff', { body: input, adminKey }),
  /** Change your own login ID / email / name / password. Returns a new `token` when the password changed. */
  updateMe: (
    input: { currentPassword: string; loginId?: string; email?: string; username?: string; newPassword?: string },
    adminKey: string
  ) => call<{ staff: AdminStaffDto; token?: string }>('update-me', { body: input, adminKey }),
  deleteStaff: (id: string, adminKey: string) => call<{ deleted: string }>('delete-staff', { body: { id }, adminKey }),
  profitCut: (days: number, adminKey: string) => call<ProfitCutReport>('profit-cut', { query: { days: String(days) }, adminKey }),
  settleProfitCut: (input: { day: string; note?: string; undo?: boolean; days?: number }, adminKey: string) =>
    call<ProfitCutReport>('profit-cut-settle', { body: input, adminKey }),
};
