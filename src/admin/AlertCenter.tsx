import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Bell, X } from 'lucide-react';
import { useAdmin } from './ui';
import { alertsApi, chime, desktopNotify, type AdminAlert, type Severity } from './alertsClient';
import { onAlertsChange, onRequestChange } from '../deposit/bus';

const RANK: Record<Severity, number> = { info: 0, warning: 1, critical: 2 };
const EDGE: Record<Severity, string> = { info: 'border-l-sky-400', warning: 'border-l-amber-400', critical: 'border-l-rose-500' };
const MAX_TOASTS = 4;

/**
 * Runs on every admin page for staff with the `alerts` section: keeps the unread count for the
 * sidebar, and announces new alerts with a toast, a chime and (in a background tab) a desktop
 * notification.
 */
export const AlertCenter: React.FC<{ onUnread: (n: number) => void; onOpen: () => void; onUser: (id: string) => void }> = ({ onUnread, onOpen, onUser }) => {
  const feed = useAdmin((k) => alertsApi.feed(k, 30), 15_000);
  const known = useRef<Set<string> | null>(null);
  const [toasts, setToasts] = useState<AdminAlert[]>([]);
  const reload = feed.reload;

  useEffect(() => onAlertsChange(() => reload()), [reload]);
  useEffect(() => onRequestChange(() => reload()), [reload]);

  useEffect(() => {
    const data = feed.data;
    if (!data) return;
    onUnread(data.unread);
    // The first load only learns what's already there; later loads announce what's new
    if (!known.current) {
      known.current = new Set(data.alerts.map((a) => a.id));
      return;
    }
    const fresh = data.alerts.filter((a) => !known.current!.has(a.id) && a.at > data.seenAt && !a.ack);
    for (const a of data.alerts) known.current.add(a.id);
    if (!fresh.length) return;
    chime(fresh.reduce<Severity>((s, a) => (RANK[a.severity] > RANK[s] ? a.severity : s), 'info'));
    fresh.slice(0, MAX_TOASTS).forEach(desktopNotify);
    setToasts((prev) => [...fresh.slice(0, MAX_TOASTS), ...prev].slice(0, MAX_TOASTS));
  }, [feed.data, onUnread]);

  const dismiss = useCallback((id: string) => setToasts((prev) => prev.filter((t) => t.id !== id)), []);

  // Info fades after 8s, warnings after 15s; critical stays until closed
  useEffect(() => {
    const timers = toasts
      .filter((t) => t.severity !== 'critical')
      .map((t) => setTimeout(() => dismiss(t.id), t.severity === 'warning' ? 15_000 : 8_000));
    return () => timers.forEach(clearTimeout);
  }, [toasts, dismiss]);

  return (
    <div className="pointer-events-none fixed right-3 top-16 z-[60] flex w-[min(24rem,calc(100vw-1.5rem))] flex-col gap-2 lg:top-4" aria-live="polite">
      <AnimatePresence initial={false}>
        {toasts.map((t) => (
          <motion.div
            key={t.id}
            layout
            initial={{ opacity: 0, x: 40 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 40 }}
            transition={{ duration: 0.2 }}
            className={`pointer-events-auto rounded-xl border border-l-4 border-slate-700 ${EDGE[t.severity]} bg-slate-900/95 p-3 shadow-2xl shadow-black/50 backdrop-blur`}
            role={t.severity === 'critical' ? 'alert' : 'status'}
          >
            <div className="flex items-start gap-2.5">
              <Bell className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
              <button
                className="min-w-0 flex-1 text-left"
                onClick={() => {
                  dismiss(t.id);
                  if (t.userId && t.category !== 'house') onUser(t.userId);
                  else onOpen();
                }}
              >
                <p className="text-sm font-semibold text-white">{t.title}</p>
                <p className="mt-0.5 line-clamp-2 text-xs text-slate-400">{t.detail}</p>
                {t.score !== undefined && <p className="mt-1 text-[11px] text-violet-300">ML risk {Math.round(t.score * 100)}%</p>}
              </button>
              <button onClick={() => dismiss(t.id)} aria-label="Dismiss" className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-slate-500 hover:bg-slate-800 hover:text-white">
                <X className="h-4 w-4" />
              </button>
            </div>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
};
