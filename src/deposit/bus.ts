/**
 * Realtime cross-tab and cross-component event bus for deposits, withdrawals and reviews.
 * Uses BroadcastChannel when available, with a localStorage storage event fallback.
 */

export interface RequestEvent {
  action: 'deposit_request' | 'withdraw_request' | 'deposit_reviewed' | 'withdraw_reviewed' | 'account_saved' | 'account_deleted';
  id?: string;
  userId?: string;
  username?: string;
  amount?: number;
  status?: string;
  credited?: number;
  timestamp?: number;
}

const CHANNEL_NAME = 'apex_deposit_requests_bus';
const STORAGE_KEY = 'apex_deposit_event_tick';

import { io, Socket } from 'socket.io-client';

let channel: BroadcastChannel | null = null;
try {
  if (typeof BroadcastChannel !== 'undefined') {
    channel = new BroadcastChannel(CHANNEL_NAME);
  }
} catch {
  // ignored
}

// Multi-device realtime socket bridge
let notifySocket: Socket | null = null;
if (typeof window !== 'undefined') {
  try {
    notifySocket = io({
      autoConnect: true,
      reconnectionAttempts: 5,
      timeout: 5000,
      transports: ['websocket', 'polling'],
    });
    notifySocket.on('REQUESTS_UPDATED', (payload: RequestEvent) => {
      if (payload && payload.action) {
        broadcastRequestChange(payload);
      }
    });
  } catch {
    /* fallback to BroadcastChannel */
  }
}

/** Broadcast an instant update across all browser tabs. */
export const broadcastRequestChange = (event: RequestEvent) => {
  const payload: RequestEvent = { ...event, timestamp: Date.now() };
  try {
    channel?.postMessage(payload);
  } catch {
    /* channel error */
  }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {
    /* storage blocked */
  }
  // Dispatch a CustomEvent for the same window / tab
  try {
    window.dispatchEvent(new CustomEvent('apex_request_change', { detail: payload }));
  } catch {
    /* window error */
  }
};

/** Listen for instant updates from any tab or server socket. */
export const onRequestChange = (handler: (event: RequestEvent) => void): (() => void) => {
  const onChannelMsg = (e: MessageEvent<RequestEvent>) => {
    if (e.data) handler(e.data);
  };
  const onStorage = (e: StorageEvent) => {
    if (e.key === STORAGE_KEY && e.newValue) {
      try {
        const parsed = JSON.parse(e.newValue) as RequestEvent;
        handler(parsed);
      } catch {
        // ignore
      }
    }
  };
  const onLocal = (e: Event) => {
    const detail = (e as CustomEvent<RequestEvent>).detail;
    if (detail) handler(detail);
  };

  channel?.addEventListener('message', onChannelMsg);
  window.addEventListener('storage', onStorage);
  window.addEventListener('apex_request_change', onLocal);

  return () => {
    channel?.removeEventListener('message', onChannelMsg);
    window.removeEventListener('storage', onStorage);
    window.removeEventListener('apex_request_change', onLocal);
  };
};
