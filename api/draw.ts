/**
 * GET /api/draw?interval=30&count=20
 *
 * The shared WinGo result for every period, so all devices see the same board without a
 * long-running game server. A period's number is HMAC(DRAW_SECRET, "<interval>:<startMs>") mod 10:
 * deterministic (every request agrees), unguessable without the secret, and only revealed once
 * the period has ended. Also returns the server time so clients can line their timers up.
 *
 * Deployed as a Vercel Function; server.ts serves the same route when running the Node server.
 * Set DRAW_SECRET in the Vercel project's environment variables.
 */
import { createHmac } from 'node:crypto';
import { getStore } from './_store.js';

const INTERVALS = [30, 60, 180, 300];
const MAX_COUNT = 50;
/** How many of the newest ended rounds a read settles (the app asks for 3 when a round ends). */
const SETTLE_ON_READ = 3;

export const drawSecret = () => process.env.DRAW_SECRET || 'apex-dev-secret-set-DRAW_SECRET';

export const drawDigit = (secret: string, interval: number, startMs: number) =>
  createHmac('sha256', secret).update(`${interval}:${startMs}`).digest().readUInt32BE(0) % 10;

/** The `count` most recent periods that have fully ended, newest first. */
export const drawResults = async (secret: string, interval: number, count: number, now = Date.now()) => {
  const len = interval * 1000;
  const lastEndedStart = Math.floor(now / len) * len - len;
  const { kv } = getStore();
  const items = Array.from({ length: count }, (_, i) => {
    const startMs = lastEndedStart - i * len;
    return { startMs, roundId: `${interval}-${startMs}`, defaultDigit: drawDigit(secret, interval, startMs) };
  });

  // The game screen settles its bets with these numbers, so settle the latest rounds on the server
  // first: the result shown is then the one the wallet was paid on. Imported here, not at the top,
  // because live.ts imports this file.
  try {
    const { settleRound } = await import('./live.js');
    for (const item of items.slice(0, SETTLE_ON_READ)) await settleRound(kv, item.roundId);
  } catch {}

  const results = await Promise.all(
    items.map(async (item) => {
      let digit = item.defaultDigit;
      try {
        const forced = await kv.get(`live:digit:${item.roundId}`);
        if (forced !== null && forced !== undefined && forced !== '') {
          const d = Number(forced);
          if (!isNaN(d)) digit = d;
        }
      } catch {}
      return { startMs: item.startMs, digit };
    })
  );

  return { now, interval, results };
};

export const parseDrawQuery = (interval: unknown, count: unknown) => {
  const i = Number(interval);
  if (!INTERVALS.includes(i)) return null;
  const c = Math.min(Math.max(Math.floor(Number(count)) || 1, 1), MAX_COUNT);
  return { interval: i, count: c };
};

export async function GET(request: Request) {
  const url = new URL(request.url);
  const q = parseDrawQuery(url.searchParams.get('interval'), url.searchParams.get('count'));
  if (!q) return Response.json({ error: 'interval must be 30, 60, 180 or 300' }, { status: 400 });
  const data = await drawResults(drawSecret(), q.interval, q.count);
  return Response.json(data, {
    headers: { 'Cache-Control': 'no-store' },
  });
}
