import type { BetPick, Choice, IntervalSeconds, HouseRiskSettings, Rolling12hStats } from '../types/game';
import type { BallColor } from '../engine/wingo';
import type { LiveBoard, TableSettings } from './board';

export interface PreviousRoundResult {
  roundId: string;
  interval: IntervalSeconds;
  startMs: number;
  digit: number;
  side: 'BIG' | 'SMALL';
  colors: BallColor[];
  settledBy: 'algorithm' | 'admin_override';
  pool: number;
  paidOut: number;
  winners: number;
}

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
  settledBy?: 'algorithm' | 'admin_override';
}

export interface LiveAdminData {
  storage: 'redis' | 'file' | 'memory';
  /** Set when players on different devices aren't actually shared. */
  storageProblem: string | null;
  protected: boolean;
  settings: TableSettings;
  houseRisk?: HouseRiskSettings;
  rolling12h?: Rolling12hStats;
  board: LiveBoard;
  previousRound?: PreviousRoundResult;
  override?: { choice: Choice | 'GREEN' | 'RED' | 'VIOLET' | null; digit: number | null; color?: 'GREEN' | 'RED' | 'VIOLET' | null } | null;
  suggestion?: {
    choice: Choice;
    digit: number;
    expectedProfit: number;
    minPayout: number;
    digitPayouts: number[];
  } | null;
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
  if (!(res.headers.get('content-type') || '').includes('application/json')) throw Object.assign(new Error('Live service unavailable'), { status: 0 });
  const data = await res.json();
  if (!res.ok) throw Object.assign(new Error(data?.error || 'Live request failed'), { status: res.status });
  return data as T;
};

export const liveApi = {
  board: (interval: IntervalSeconds, uid?: string) => call<LiveBoard>('board', { query: { interval: String(interval), ...(uid ? { uid } : {}) } }),
  bet: (bet: { id: string; userId: string; secret: string; username: string; interval: IntervalSeconds; roundId: string; choice: BetPick; amount: number }) =>
    call<{ accepted?: boolean; duplicate?: boolean; balance: number }>('bet', { body: bet }),
  admin: (interval: IntervalSeconds, adminKey: string) => call<LiveAdminData>('admin', { query: { interval: String(interval) }, adminKey }),
  settings: (patch: { interval?: IntervalSeconds; paused?: boolean; maxStake?: number | null; payoutCap?: number | null; houseRisk?: Partial<HouseRiskSettings> }, adminKey: string) =>
    call<TableSettings>('settings', { body: patch, adminKey }),
  override: (patch: { interval: IntervalSeconds; choice?: Choice | 'GREEN' | 'RED' | 'VIOLET' | null; digit?: number | null; color?: 'GREEN' | 'RED' | 'VIOLET' | null; clear?: boolean }, adminKey: string) =>
    call<{ success?: boolean; cleared?: boolean; override?: any }>('override', { body: patch, adminKey }),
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
