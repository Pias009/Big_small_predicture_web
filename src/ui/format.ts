/** Currency shown across the app. Change here to switch symbols (e.g. '৳'). */
export const CURRENCY = '$';

export const money = (n: number, frac = 2) =>
  `${CURRENCY}${n.toLocaleString(undefined, { minimumFractionDigits: frac, maximumFractionDigits: frac })}`;

export const clock = (sec: number) =>
  `${String(Math.floor(Math.max(0, sec) / 60)).padStart(2, '0')}:${String(Math.max(0, sec) % 60).padStart(2, '0')}`;

export const INTERVAL_NAMES = { 30: '30sec', 60: '1 Min', 180: '3 Min', 300: '5 Min' } as const;
