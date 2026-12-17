/** Client for /api/alerts: the admin notification feed, its settings and the risk models. */

export type AlertKind =
  | 'deposit'
  | 'withdrawal'
  | 'big_win'
  | 'lucky_player'
  | 'exposure'
  | 'volume_spike'
  | 'house_loss_round'
  | 'house_loss_day'
  | 'system';
export type AlertCategory = 'money' | 'player' | 'house' | 'system';
export type Severity = 'info' | 'warning' | 'critical';

export interface AdminAlert {
  id: string;
  at: number;
  kind: AlertKind;
  category: AlertCategory;
  severity: Severity;
  title: string;
  detail: string;
  userId?: string;
  username?: string;
  amount?: number;
  ref?: string;
  score?: number;
  reasons?: { label: string; impact: number }[];
  ack?: { by: string; at: number; note: string } | null;
}

export interface AlertSettings {
  bigWin: number;
  luckZ: number;
  luckMinBets: number;
  exposure: number;
  roundLoss: number;
  dayLoss: number;
  volumeZ: number;
  notifyDeposits: boolean;
  notifyWithdrawals: boolean;
  minDeposit: number;
  pushMinSeverity: Severity;
}

export interface AlertFeed {
  alerts: AdminAlert[];
  seenAt: number;
  unread: number;
  settings: AlertSettings;
  canEdit: boolean;
  channels: { telegram: boolean; webhook: boolean };
}

export interface ModelInfo {
  models: {
    name: 'withdraw' | 'deposit';
    bias: number;
    samples: number;
    positives: number;
    updatedAt: number;
    features: { id: string; label: string; prior: number; weight: number }[];
  }[];
  normals: { name: string; samples: number; typical: number; high: number }[];
}

class AlertsError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

const call = async <T>(action: string, init: { query?: Record<string, string>; body?: unknown; adminKey: string }): Promise<T> => {
  let res: Response;
  try {
    res = await fetch(`/api/alerts?${new URLSearchParams({ action, ...init.query })}`, {
      method: init.body ? 'POST' : 'GET',
      headers: {
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        'x-admin-key': init.adminKey,
      },
      body: init.body ? JSON.stringify(init.body) : undefined,
      cache: 'no-store',
    });
  } catch {
    throw new AlertsError("Can't reach the server", 0);
  }
  if (!(res.headers.get('content-type') || '').includes('application/json')) throw new AlertsError('Alert service unavailable', 0);
  const data = await res.json();
  if (!res.ok) throw new AlertsError(data?.error || 'Request failed', res.status);
  return data as T;
};

export const alertsApi = {
  feed: (key: string, limit = 100) => call<AlertFeed>('feed', { query: { limit: String(limit) }, adminKey: key }),
  seen: (at: number, key: string) => call<{ ok: true }>('seen', { body: { at }, adminKey: key }),
  ack: (id: string, note: string, key: string) => call<{ ack: AdminAlert['ack'] }>('ack', { body: { id, note }, adminKey: key }),
  models: (key: string) => call<ModelInfo>('models', { adminKey: key }),
  saveSettings: (s: Partial<AlertSettings>, key: string) => call<{ settings: AlertSettings }>('settings', { body: s, adminKey: key }),
  test: (key: string) => call<{ alert: AdminAlert }>('test', { body: {}, adminKey: key }),
  resetModel: (model: 'withdraw' | 'deposit', key: string) => call<{ reset: string }>('reset-model', { body: { model }, adminKey: key }),
};

/* ------------------------------------------------------------------ in-browser notification prefs */

const SOUND_KEY = 'apex_alert_sound';

export const soundOn = () => {
  try {
    return localStorage.getItem(SOUND_KEY) !== 'off';
  } catch {
    return true;
  }
};

export const setSoundOn = (on: boolean) => {
  try {
    localStorage.setItem(SOUND_KEY, on ? 'on' : 'off');
  } catch {}
};

/** A short two-tone chime; higher and repeated for critical alerts. */
export const chime = (severity: Severity) => {
  if (!soundOn()) return;
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx();
    const tones = severity === 'critical' ? [880, 660, 880, 660] : severity === 'warning' ? [740, 988] : [660];
    tones.forEach((hz, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = hz;
      osc.type = 'sine';
      const t = ctx.currentTime + i * 0.16;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.18, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.15);
    });
    setTimeout(() => ctx.close().catch(() => {}), 1200);
  } catch {
    /* audio blocked until the page is clicked */
  }
};

/** A system notification, when the browser allows it and the tab isn't in front. */
export const desktopNotify = (a: AdminAlert) => {
  try {
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted' || document.visibilityState === 'visible') return;
    const n = new Notification(a.title, { body: [a.detail, a.username && `Player: ${a.username}`].filter(Boolean).join('\n'), tag: a.id });
    n.onclick = () => {
      window.focus();
      n.close();
    };
  } catch {}
};
