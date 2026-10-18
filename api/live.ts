/**
 * /api/live — the live table every device shares: bets placed this period, pool totals, players
 * online and the last period's winners, plus the admin figures.
 *
 * Vercel Functions can't hold WebSockets open, so devices poll this every few seconds instead.
 * Periods are the same wall-clock periods as /api/draw and results come from drawDigit, so the
 * server works out payouts and house profit itself; browsers only send their bets.
 *
 *   POST ?action=bet    { id, userId, username, interval, roundId, choice, amount }
 *   GET  ?action=board&interval=30[&uid=USER]   live board (uid marks the player online)
 *   GET  ?action=admin&interval=30   header x-admin-key: board, stats, liability, settled rounds
 */
import { adminProtected, getStore, isAdmin, type KV } from './_store.js';
import { drawDigit, drawSecret } from './draw.js';
import { maskName, payoutFor, summarize, type LiveBet, type LiveBoard, type StoredBet } from '../src/live/board.js';

const INTERVALS = [30, 60, 180, 300] as const;
type Interval = (typeof INTERVALS)[number];
/** The app locks betting 5s before the draw; allow 2s for clock skew and the request itself. */
const ACCEPT_UNTIL_SECONDS = 3;
const ONLINE_WINDOW_MS = 30_000;
const BOARD_CACHE_SECONDS = 2;
const FEED_SIZE = 40;
const PICK = /^(BIG|SMALL|GREEN|RED|VIOLET|N[0-9])$/;

const K = {
  bets: (roundId: string) => `live:bets:${roundId}`,
  betId: (id: string) => `live:bid:${id}`,
  board: (roundId: string) => `live:board:${roundId}`,
  settled: (roundId: string) => `live:settled:${roundId}`,
  audit: (interval: number) => `live:audit:${interval}`,
  online: 'live:online',
  volume: 'live:volume', // cents
  count: 'live:count',
  profit: 'live:profit', // cents
};

const period = (interval: number, now = Date.now()) => {
  const len = interval * 1000;
  const start = Math.floor(now / len) * len;
  return { start, end: start + len, id: `${interval}-${start}`, prevStart: start - len, prevId: `${interval}-${start - len}` };
};

const parseInterval = (v: unknown): Interval | null => {
  const n = Number(v);
  return (INTERVALS as readonly number[]).includes(n) ? (n as Interval) : null;
};

const parseBets = (rows: string[]) =>
  rows
    .map((r) => {
      try {
        return JSON.parse(r) as StoredBet;
      } catch {
        return null;
      }
    })
    .filter((b): b is StoredBet => !!b);

const toPublic = ({ id, name, choice, amount, at }: StoredBet): LiveBet => ({ id, name: maskName(name), choice, amount, at });

export interface AuditRow {
  roundId: string;
  interval: number;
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

/** Book a finished period's result into the running totals, once. */
const settle = async (kv: KV, interval: Interval, startMs: number, bets: StoredBet[], digit: number) => {
  if (!bets.length) return;
  const roundId = `${interval}-${startMs}`;
  if (!(await kv.setnx(K.settled(roundId), '1', 86_400))) return;
  const totals = summarize(bets);
  const paidOut = payoutFor(bets, digit);
  const profit = Math.round((totals.amount - paidOut) * 100) / 100;
  const row: AuditRow = { roundId, interval, startMs, digit, pool: totals.amount, big: totals.big, small: totals.small, bets: totals.count, players: totals.players, paidOut, profit };
  await kv.incrby(K.profit, profit * 100);
  await kv.lpush(K.audit(interval), JSON.stringify(row));
  await kv.ltrim(K.audit(interval), 0, 19);
};

const buildBoard = async (kv: KV, interval: Interval): Promise<LiveBoard> => {
  const p = period(interval);
  const cached = await kv.get(K.board(p.id));
  if (cached) return JSON.parse(cached);

  await kv.zremrangebyscore(K.online, 0, Date.now() - ONLINE_WINDOW_MS);
  const [current, previous, online] = await Promise.all([kv.lrange(K.bets(p.id)), kv.lrange(K.bets(p.prevId)), kv.zcard(K.online)]);
  const bets = parseBets(current);
  const prevBets = parseBets(previous);
  const digit = drawDigit(drawSecret(), interval, p.prevStart);
  await settle(kv, interval, p.prevStart, prevBets, digit);

  const board: LiveBoard = {
    interval,
    roundId: p.id,
    online,
    bets: bets.slice(-FEED_SIZE).reverse().map(toPublic),
    totals: summarize(bets),
    last: prevBets.length
      ? {
          roundId: p.prevId,
          digit,
          totals: summarize(prevBets),
          winners: new Set(prevBets.filter((b) => payoutFor([b], digit) > 0).map((b) => b.userId)).size,
          paidOut: payoutFor(prevBets, digit),
        }
      : null,
  };
  await kv.set(K.board(p.id), JSON.stringify(board), BOARD_CACHE_SECONDS);
  return board;
};

type Result = { status: number; body: unknown };
const ok = (body: unknown): Result => ({ status: 200, body });
const fail = (status: number, error: string): Result => ({ status, body: { error } });

const placeBet = async (kv: KV, input: Record<string, unknown>): Promise<Result> => {
  const interval = parseInterval(input.interval);
  const id = String(input.id ?? '');
  const userId = String(input.userId ?? '');
  const name = String(input.username ?? '').trim().slice(0, 24);
  const choice = String(input.choice ?? '');
  const amount = Math.round(Number(input.amount) * 100) / 100;
  if (!interval || !/^[\w-]{6,64}$/.test(id) || !/^[\w-]{4,64}$/.test(userId) || !name) return fail(400, 'Missing bet details');
  if (!PICK.test(choice)) return fail(400, 'Unknown pick');
  if (!(amount > 0 && amount <= 1_000_000)) return fail(400, 'Invalid amount');

  const now = Date.now();
  const p = period(interval, now);
  if (input.roundId !== p.id) return fail(409, 'That period has ended');
  if (p.end - now <= ACCEPT_UNTIL_SECONDS * 1000) return fail(409, 'Betting is closed for this period');
  // Retries of the same bet are ignored
  if (!(await kv.setnx(K.betId(id), '1', 3600))) return ok({ duplicate: true });

  const bet: StoredBet = { id, userId, name, choice: choice as StoredBet['choice'], amount, at: now };
  await kv.rpush(K.bets(p.id), JSON.stringify(bet));
  await kv.expire(K.bets(p.id), interval * 2 + 3600);
  await Promise.all([kv.incrby(K.volume, amount * 100), kv.incrby(K.count, 1), kv.zadd(K.online, now, userId), kv.del(K.board(p.id))]);
  return ok({ accepted: true });
};

const admin = async (kv: KV, interval: Interval, kind: string): Promise<Result> => {
  const p = period(interval);
  const [board, volume, count, profit, current, ...audits] = await Promise.all([
    buildBoard(kv, interval),
    kv.get(K.volume),
    kv.get(K.count),
    kv.get(K.profit),
    kv.lrange(K.bets(p.id)),
    ...INTERVALS.map((i) => kv.lrange(K.audit(i))),
  ]);
  const bets = parseBets(current);
  // Worst case for the house on each side of the draw
  const payouts = Array.from({ length: 10 }, (_, d) => payoutFor(bets, d));
  const liabilityBig = Math.max(...payouts.slice(5));
  const liabilitySmall = Math.max(...payouts.slice(0, 5));
  const pool = board.totals.amount;
  const audit = audits
    .flat()
    .map((r) => JSON.parse(r) as AuditRow)
    .sort((a, b) => b.startMs + b.interval * 1000 - (a.startMs + a.interval * 1000))
    .slice(0, 40);
  return ok({
    storage: kind,
    protected: adminProtected(),
    board,
    stats: {
      totalVolume: (Number(volume) || 0) / 100,
      totalBets: Number(count) || 0,
      netProfit: (Number(profit) || 0) / 100,
    },
    liability: {
      pool,
      liabilityBig,
      liabilitySmall,
      projectedIfBig: Math.round((pool - liabilityBig) * 100) / 100,
      projectedIfSmall: Math.round((pool - liabilitySmall) * 100) / 100,
    },
    audit,
  });
};

/** Shared by the Vercel Function below and server.ts. */
export async function handleLive(method: string, action: string, input: Record<string, unknown>, adminKey?: string | null): Promise<Result> {
  const { kv, kind } = getStore();
  try {
    if (method === 'POST' && action === 'bet') return placeBet(kv, input);
    const interval = parseInterval(input.interval);
    if (method === 'GET' && action === 'board') {
      if (!interval) return fail(400, 'interval must be 30, 60, 180 or 300');
      const uid = String(input.uid ?? '');
      if (/^[\w-]{4,64}$/.test(uid)) await kv.zadd(K.online, Date.now(), uid);
      return ok(await buildBoard(kv, interval));
    }
    if (method === 'GET' && action === 'admin') {
      if (!isAdmin(adminKey)) return fail(401, 'Admin key required');
      if (!interval) return fail(400, 'interval must be 30, 60, 180 or 300');
      return admin(kv, interval, kind);
    }
    return fail(400, 'Unknown action');
  } catch (err) {
    console.error('[live]', err);
    return fail(500, 'Live service unavailable');
  }
}

const respond = async (request: Request, input: Record<string, unknown>) => {
  const url = new URL(request.url);
  const r = await handleLive(request.method, url.searchParams.get('action') || '', input, request.headers.get('x-admin-key'));
  return Response.json(r.body, { status: r.status, headers: { 'Cache-Control': 'no-store' } });
};

export function GET(request: Request) {
  return respond(request, Object.fromEntries(new URL(request.url).searchParams));
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  return respond(request, body && typeof body === 'object' ? body : {});
}
