/** Client for /api/referral (see api/referral.ts). */

export interface ReferralBonuses {
  /** Paid to the inviter per friend who joins / qualifies. */
  inviter: number;
  /** Paid to the friend who joins with a code. */
  welcome: number;
}

export interface ReferralConfig {
  minDepositForBonus: number;
  refereeBonus: number;
  referrerBonus: number;
  turnoverMultiplier: number;
  bonusEnabled: boolean;
}

export interface ReferralProfile {
  code: string;
  username: string;
  referredBy: string | null;
  invitees: { username: string; joinedAt: string; bonus: number }[];
  rewards: { amount: number; kind: 'invite' | 'welcome'; from: string; at: string }[];
  totalEarned: number;
  pending: number;
  bonuses: ReferralBonuses;
  config?: ReferralConfig;
}

export interface AffiliateRow {
  userId: string;
  username: string;
  contact: string;
  code: string;
  joinedAt: string;
  invites: number;
  earned: number;
  unclaimed: number;
  lastInviteAt: string;
}

export interface ReferredRow {
  userId: string;
  username: string;
  contact: string;
  joinedAt: string;
  inviter: { username: string; code: string } | null;
  welcomeBonus: number;
  inviterBonus: number;
}

export interface ReferralAdminData {
  storage: 'redis' | 'file' | 'memory';
  storageProblem?: string | null;
  protected: boolean;
  bonuses: ReferralBonuses;
  config?: ReferralConfig;
  totals: { members: number; affiliates: number; referred: number; bonusCredited: number; unclaimed: number };
  affiliates: AffiliateRow[];
  referred: ReferredRow[];
}

export class ReferralError extends Error {
  constructor(
    message: string,
    /** HTTP status; 0 when the service couldn't be reached. */
    readonly status: number
  ) {
    super(message);
  }
}

const call = async <T>(action: string, init: { query?: Record<string, string>; body?: unknown; adminKey?: string } = {}): Promise<T> => {
  const params = new URLSearchParams({ action, ...init.query });
  let res: Response;
  try {
    res = await fetch(`/api/referral?${params}`, {
      method: init.body ? 'POST' : 'GET',
      headers: {
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...(init.adminKey ? { 'x-admin-key': init.adminKey } : {}),
      },
      body: init.body ? JSON.stringify(init.body) : undefined,
      cache: 'no-store',
    });
  } catch {
    throw new ReferralError("Can't reach the referral service", 0);
  }
  // A static host without the function answers with index.html
  if (!(res.headers.get('content-type') || '').includes('application/json')) throw new ReferralError('Referral service unavailable', 0);
  const data = await res.json();
  if (!res.ok) throw new ReferralError(data?.error || 'Referral request failed', res.status);
  return data as T;
};

interface Credentials {
  userId: string;
  secret: string;
}

export const referralApi = {
  check: (code: string) => call<{ code: string; inviter: string; bonuses: ReferralBonuses; config?: ReferralConfig }>('check', { query: { code } }),
  join: (input: Credentials & { username: string; contact: string; inviteCode?: string }) => call<ReferralProfile>('join', { body: input }),
  me: (c: Credentials) => call<ReferralProfile>('me', { body: c }),
  claim: (c: Credentials) => call<{ amount: number; profile: ReferralProfile }>('claim', { body: c }),
  admin: (adminKey: string) => call<ReferralAdminData>('admin', { adminKey }),
  config: () => call<{ config: ReferralConfig }>('config'),
  saveConfig: (config: Partial<ReferralConfig>, adminKey: string) => call<{ config: ReferralConfig }>('config', { body: config, adminKey }),
};

/** Shareable sign-up link carrying an invite code. */
export const inviteLink = (code: string) => `${window.location.origin}${window.location.pathname}#/register?ref=${encodeURIComponent(code)}`;

const PENDING_REF_KEY = 'apex_pending_ref';

/** Remember a code from an invite link until the visitor registers. */
export const pendingRef = {
  get: () => {
    try {
      return localStorage.getItem(PENDING_REF_KEY) || '';
    } catch {
      return '';
    }
  },
  set: (code: string) => {
    try {
      localStorage.setItem(PENDING_REF_KEY, code);
    } catch {
      /* storage blocked */
    }
  },
  clear: () => {
    try {
      localStorage.removeItem(PENDING_REF_KEY);
    } catch {
      /* storage blocked */
    }
  },
};
