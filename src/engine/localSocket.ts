/**
 * In-browser stand-in for the socket.io connection, used when no game server is reachable
 * (for example a static Vercel deployment). It speaks the same events as server.ts, backed by
 * ClockEngine: a board shared by every device (clock-aligned rounds, results from /api/draw),
 * with this device's players, bets and balances saved locally.
 */
import { io } from 'socket.io-client';
import type { Bet, User } from '../types/game';
import { defaultUsers } from './gameEngine';
import { ClockEngine } from './clockEngine';

type Handler = (payload?: any) => void;

/** The subset of a socket.io client the app uses. */
export interface GameSocket {
  on(event: string, handler: Handler): unknown;
  emit(event: string, payload?: unknown): unknown;
  disconnect(): unknown;
}

const USERS_KEY = 'apex_local_users';
const BETS_KEY = 'apex_local_bets';
const USER_KEY = 'apex_local_user';
/** Older builds stored only balances; read once so existing players keep their money. */
const LEGACY_BALANCES_KEY = 'apex_local_balances';
const legacyBalance = (id: string): number | undefined => storage.get<Record<string, number>>(LEGACY_BALANCES_KEY, {})[id];

const storage = {
  get<T>(key: string, fallback: T): T {
    try {
      const raw = localStorage.getItem(key);
      return raw ? (JSON.parse(raw) as T) : fallback;
    } catch {
      return fallback;
    }
  },
  set(key: string, value: unknown) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* storage blocked: the game still runs, balances just won't survive a reload */
    }
  },
};

// One engine per page, shared by every LocalSocket the app opens, so rounds and balances
// survive the app's reconnects (it re-subscribes when the interval or user changes).
let sharedEngine: ClockEngine | null = null;

const getEngine = () => {
  if (sharedEngine) return sharedEngine;
  // Saved players (with balances) first, then the built-in demo accounts
  const saved = storage.get<User[]>(USERS_KEY, []);
  const byId = new Map(defaultUsers().map((u) => [u.id, { ...u, balance: legacyBalance(u.id) ?? u.balance }]));
  saved.forEach((u) => byId.set(u.id, u));
  const bets = storage.get<Bet[]>(BETS_KEY, []);
  sharedEngine = new ClockEngine(Array.from(byId.values()), bets, (all) => storage.set(BETS_KEY, all.slice(0, 200)));
  sharedEngine.subscribe((event) => {
    if (event === 'USER_UPDATED') storage.set(USERS_KEY, sharedEngine!.getUsers());
  });
  return sharedEngine;
};

export class LocalSocket implements GameSocket {
  private handlers = new Map<string, Set<Handler>>();
  private unsubscribe: () => void;
  private userId: string = storage.get(USER_KEY, 'user-1');
  private engine = getEngine();

  constructor() {
    if (!this.engine.hasUser(this.userId)) this.userId = 'user-1';
    this.unsubscribe = this.engine.subscribe((event, payload) =>
      // The engine reloaded its board (e.g. after the tab slept): send a fresh snapshot
      event === 'RESYNC' ? this.dispatch('STATE_SYNC', this.engine.getFullState(this.userId)) : this.dispatch(event, payload)
    );
    // "Connect" once the shared board has loaded
    this.engine.ready.then(() => {
      if (this.closed) return;
      this.dispatch('connect');
      this.dispatch('STATE_SYNC', this.engine.getFullState(this.userId));
    });
  }

  private closed = false;

  private dispatch(event: string, payload?: unknown) {
    this.handlers.get(event)?.forEach((h) => h(payload));
  }

  on(event: string, handler: Handler) {
    if (!this.handlers.has(event)) this.handlers.set(event, new Set());
    this.handlers.get(event)!.add(handler);
    return this;
  }

  emit(event: string, payload: any = {}) {
    const engine = this.engine;
    switch (event) {
      case 'PLACE_BET': {
        const result = engine.placeBet({ ...payload, userId: payload.userId || this.userId });
        if (result.ok) this.dispatch('BET_CONFIRMED', { bet: result.bet, updatedBalance: result.updatedBalance });
        else this.dispatch('BET_ERROR', { message: result.message });
        break;
      }
      case 'ADMIN_FORCE_OUTCOME':
        engine.forceOutcome(payload);
        break;
      case 'ADMIN_UPDATE_SETTINGS':
        engine.updateSettings(payload);
        break;
      case 'ADMIN_TOGGLE_PAUSE':
        engine.togglePause(payload);
        break;
      case 'ADMIN_FORCE_SETTLE_NOW':
        engine.forceSettleNow(payload);
        break;
      case 'ENSURE_USER': {
        if (!payload.userId || !payload.username) break;
        engine.ensureUser(payload.userId, payload.username, legacyBalance(payload.userId) ?? 1000);
        this.userId = payload.userId;
        storage.set(USER_KEY, this.userId);
        this.dispatch('STATE_SYNC', engine.getFullState(this.userId));
        break;
      }
      case 'SWITCH_USER':
        if (engine.hasUser(payload.userId)) {
          this.userId = payload.userId;
          storage.set(USER_KEY, this.userId);
          this.dispatch('STATE_SYNC', engine.getFullState(this.userId));
        }
        break;
      case 'TOP_UP_BALANCE':
        if (engine.topUp(payload.userId || this.userId, payload.amount)) {
          this.dispatch('STATE_SYNC', engine.getFullState(this.userId));
        }
        break;
    }
    return this;
  }

  disconnect() {
    this.closed = true;
    this.unsubscribe();
    this.handlers.clear();
    return this;
  }
}

/**
 * Use the real game server when one answers `/api/state` with JSON; otherwise run the game in
 * the browser. Static hosts (Vercel, Netlify, GitHub Pages) take the local path.
 */
let serverAvailable: Promise<boolean> | null = null;

export const connectGame = async (): Promise<GameSocket> => {
  serverAvailable ??= (async () => {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 4000);
      const res = await fetch('/api/state', { cache: 'no-store', signal: controller.signal });
      clearTimeout(timeout);
      return res.ok && (res.headers.get('content-type') || '').includes('application/json');
    } catch {
      return false;
    }
  })();
  return (await serverAvailable) ? (io() as unknown as GameSocket) : new LocalSocket();
};
