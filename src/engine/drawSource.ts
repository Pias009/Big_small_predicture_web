/** Client access to the shared results at /api/draw, with server-clock sync. */

export interface DrawResult {
  startMs: number;
  digit: number;
}

export interface DrawResponse {
  /** serverTime − deviceTime, so timers can run on the server's clock */
  offset: number;
  results: DrawResult[];
}

export const fetchDraws = async (interval: number, count: number): Promise<DrawResponse | null> => {
  try {
    const sent = Date.now();
    const res = await fetch(`/api/draw?interval=${interval}&count=${count}`, { cache: 'no-store' });
    const received = Date.now();
    if (!res.ok || !(res.headers.get('content-type') || '').includes('application/json')) return null;
    const data = (await res.json()) as { now: number; results: DrawResult[] };
    if (!Array.isArray(data.results)) return null;
    // Assume the server stamped `now` halfway through the round trip
    return { offset: data.now - (sent + received) / 2, results: data.results };
  } catch {
    return null;
  }
};

/**
 * Fallback when /api/draw is missing (e.g. a plain static preview): same answer on every device,
 * but the formula is public, so it's only suitable for local testing.
 */
export const localDigit = (interval: number, startMs: number) => {
  let h = 0x811c9dc5;
  const s = `apex-public:${interval}:${startMs}`;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d) >>> 0;
  h ^= h >>> 12;
  return (h >>> 0) % 10;
};
