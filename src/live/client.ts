/** Client for /api/live (see api/live.ts). */
import type { BetPick, IntervalSeconds } from '../types/game';
import type { LiveBoard } from './board';

export interface LiveAuditRow {
  roundId: string;
  interval: IntervalSeconds;
  startMs: number;
  digit: number;
  pool: number;
  big: number;
  small: number;
  bets: number;
  players: number;
  paidOut: number;
  profit: number;
}

export interface LiveAdminData {
  storage: 'redis' | 'file' | 'memory';
  protected: boolean;
  board: LiveBoard;
  stats: { totalVolume: number; totalBets: number; netProfit: number };
  liability: { pool: number; liabilityBig: number; liabilitySmall: number; projectedIfBig: number; projectedIfSmall: number };
  audit: LiveAuditRow[];
}

const call = async <T>(action: string, init: { query?: Record<string, string>; body?: unknown; adminKey?: string } = {}): Promise<T> => {
  const res = await fetch(`/api/live?${new URLSearchParams({ action, ...init.query })}`, {
    method: init.body ? 'POST' : 'GET',
    headers: {
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init.adminKey ? { 'x-admin-key': init.adminKey } : {}),
    },
    body: init.body ? JSON.stringify(init.body) : undefined,
    cache: 'no-store',
  });
  if (!(res.headers.get('content-type') || '').includes('application/json')) throw new Error('Live service unavailable');
  const data = await res.json();
  if (!res.ok) throw Object.assign(new Error(data?.error || 'Live request failed'), { status: res.status });
  return data as T;
};

export const liveApi = {
  board: (interval: IntervalSeconds, uid?: string) => call<LiveBoard>('board', { query: { interval: String(interval), ...(uid ? { uid } : {}) } }),
  bet: (bet: { id: string; userId: string; username: string; interval: IntervalSeconds; roundId: string; choice: BetPick; amount: number }) =>
    call<{ accepted?: boolean; duplicate?: boolean }>('bet', { body: bet }),
  admin: (interval: IntervalSeconds, adminKey: string) => call<LiveAdminData>('admin', { query: { interval: String(interval) }, adminKey }),
};

/** Admin key entered on the admin page (shared with the affiliates panel). */
export const ADMIN_KEY_STORAGE = 'apex_admin_key';
export const storedAdminKey = () => {
  try {
    return localStorage.getItem(ADMIN_KEY_STORAGE) || '';
  } catch {
    return '';
  }
};
