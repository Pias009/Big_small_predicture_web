/**
 * In-browser stand-in for the socket.io connection, used when no game server is reachable
 * (for example a static Vercel deployment). It speaks the same events as server.ts, backed by
 * the same GameEngine, so the app cannot tell the difference.
 */
import { io } from 'socket.io-client';
import type { User } from '../types/game';
import { GameEngine, defaultUsers } from './gameEngine';

type Handler = (payload?: any) => void;

/** The subset of a socket.io client the app uses. */
export interface GameSocket {
  on(event: string, handler: Handler): unknown;
  emit(event: string, payload?: unknown): unknown;
  disconnect(): unknown;
}

const BALANCES_KEY = 'apex_local_balances';
const USER_KEY = 'apex_local_user';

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
let sharedEngine: GameEngine | null = null;

const getEngine = () => {
  if (sharedEngine) return sharedEngine;
  const saved = storage.get<Record<string, number>>(BALANCES_KEY, {});
  const users: User[] = defaultUsers().map((u) => (typeof saved[u.id] === 'number' ? { ...u, balance: saved[u.id] } : u));
  sharedEngine = new GameEngine(users);
  sharedEngine.subscribe((event) => {
    if (event === 'USER_UPDATED') {
      const balances: Record<string, number> = {};
      sharedEngine!.getUsers().forEach((u) => (balances[u.id] = u.balance));
      storage.set(BALANCES_KEY, balances);
    }
  });
  sharedEngine.start();
  return sharedEngine;
};

export class LocalSocket implements GameSocket {
  private handlers = new Map<string, Set<Handler>>();
  private unsubscribe: () => void;
  private userId: string = storage.get(USER_KEY, 'user-1');
  private engine = getEngine();

  constructor() {
    if (!this.engine.hasUser(this.userId)) this.userId = 'user-1';
    this.unsubscribe = this.engine.subscribe((event, payload) => this.dispatch(event, payload));
    // Connect asynchronously, like a real socket
    setTimeout(() => {
      this.dispatch('connect');
      this.dispatch('STATE_SYNC', this.engine.getFullState(this.userId));
    }, 0);
  }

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
        const saved = storage.get<Record<string, number>>(BALANCES_KEY, {});
        engine.ensureUser(payload.userId, payload.username, saved[payload.userId] ?? 1000);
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
