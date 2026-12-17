/** Building blocks shared by the admin pages: cards, stats, badges, buttons, drawer, data hook. */
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { AlertTriangle, Inbox, Loader2, RefreshCw, X } from 'lucide-react';
import { ADMIN_KEY_STORAGE, storedAdminKey } from '../live/client';
import type { AdminIdentity } from './adminClient';

/* ------------------------------------------------------------------ key + data */

interface AdminCtx {
  adminKey: string;
  setAdminKey: (k: string) => void;
  adminIdentity: AdminIdentity | null;
  setAdminIdentity: (a: AdminIdentity | null) => void;
  /** A request was refused: show the key screen with the server's reason. */
  denied: (message: string) => void;
  /** Bump to make every page reload (after an action changes shared data). */
  version: number;
  bump: () => void;
}

export const AdminContext = createContext<AdminCtx>({
  adminKey: '',
  setAdminKey: () => {},
  adminIdentity: null,
  setAdminIdentity: () => {},
  denied: () => {},
  version: 0,
  bump: () => {},
});

export const useAdminContext = () => useContext(AdminContext);

export const AdminProvider: React.FC<{ children: React.ReactNode; onDenied: (m: string) => void }> = ({ children, onDenied }) => {
  const [adminKey, setKeyState] = useState(storedAdminKey);
  const [adminIdentity, setAdminIdentity] = useState<AdminIdentity | null>(null);
  const [version, setVersion] = useState(0);
  const setAdminKey = useCallback((k: string) => {
    try {
      if (k) localStorage.setItem(ADMIN_KEY_STORAGE, k);
      else localStorage.removeItem(ADMIN_KEY_STORAGE);
    } catch {
      /* storage blocked: the key lasts for this visit */
    }
    setKeyState(k);
    if (!k) setAdminIdentity(null);
    setVersion((v) => v + 1);
  }, []);
  const bump = useCallback(() => setVersion((v) => v + 1), []);
  return (
    <AdminContext.Provider value={{ adminKey, setAdminKey, adminIdentity, setAdminIdentity, denied: onDenied, version, bump }}>
      {children}
    </AdminContext.Provider>
  );
};

/** Load `fetcher(key)` now, every `everyMs`, and whenever data changes elsewhere. */
export function useAdmin<T>(fetcher: (key: string) => Promise<T>, everyMs = 20_000) {
  const { adminKey, denied, version } = useAdminContext();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const fetchRef = useRef(fetcher);
  fetchRef.current = fetcher;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await fetchRef.current(adminKey));
      setError(null);
    } catch (err) {
      const status = (err as { status?: number }).status;
      if (status === 401) denied(err instanceof Error ? err.message : 'Admin key required');
      else setError(err instanceof Error ? err.message : 'Could not load');
    } finally {
      setLoading(false);
    }
  }, [adminKey, denied]);

  useEffect(() => {
    load();
    if (!everyMs) return;
    const t = setInterval(() => document.visibilityState === 'visible' && load(), everyMs);
    return () => clearInterval(t);
  }, [load, everyMs, version]);

  return { data, error, loading, reload: load, setData };
}

/** Run an admin action; returns an error message or null. Refreshes every page on success. */
export const useAction = () => {
  const { adminKey, denied, bump } = useAdminContext();
  return useCallback(
    async (run: (key: string) => Promise<unknown>): Promise<string | null> => {
      try {
        await run(adminKey);
        bump();
        return null;
      } catch (err) {
        const status = (err as { status?: number }).status;
        if (status === 401) denied(err instanceof Error ? err.message : 'Admin key required');
        return err instanceof Error ? err.message : 'Something went wrong';
      }
    },
    [adminKey, denied, bump]
  );
};

/* ------------------------------------------------------------------ format */

export const tk = (n: number, frac = 0) =>
  `${n < 0 ? '-' : ''}৳${Math.abs(n).toLocaleString(undefined, { minimumFractionDigits: frac, maximumFractionDigits: frac })}`;

export const when = (t: string | number) =>
  new Date(t).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export const ago = (t: string | number) => {
  const s = Math.max(0, Math.round((Date.now() - new Date(t).getTime()) / 1000));
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86_400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86_400)}d ago`;
};

/* ------------------------------------------------------------------ layout */

export const PageHeader: React.FC<{ title: string; sub?: React.ReactNode; actions?: React.ReactNode }> = ({ title, sub, actions }) => (
  <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
    <div className="min-w-0">
      <h1 className="text-xl font-bold text-white sm:text-2xl">{title}</h1>
      {sub && <p className="mt-0.5 text-sm text-slate-400">{sub}</p>}
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
  </div>
);

export const Card: React.FC<{ title?: React.ReactNode; actions?: React.ReactNode; className?: string; children: React.ReactNode; pad?: boolean }> = ({
  title,
  actions,
  className = '',
  children,
  pad = true,
}) => (
  <section className={`rounded-2xl border border-slate-800 bg-slate-900/70 shadow-sm ${className}`}>
    {(title || actions) && (
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-4 py-3">
        {title && <h2 className="text-sm font-semibold text-slate-200">{title}</h2>}
        {actions}
      </div>
    )}
    <div className={pad ? 'p-4' : ''}>{children}</div>
  </section>
);

const TONES = {
  slate: 'text-slate-300 bg-slate-800/80',
  amber: 'text-amber-300 bg-amber-500/15',
  green: 'text-emerald-300 bg-emerald-500/15',
  red: 'text-rose-300 bg-rose-500/15',
  blue: 'text-sky-300 bg-sky-500/15',
  violet: 'text-violet-300 bg-violet-500/15',
} as const;
export type Tone = keyof typeof TONES;

export const Stat: React.FC<{ label: string; value: React.ReactNode; sub?: React.ReactNode; icon?: React.ReactNode; tone?: Tone; onClick?: () => void }> = ({
  label,
  value,
  sub,
  icon,
  tone = 'slate',
  onClick,
}) => {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag
      onClick={onClick}
      className={`min-w-0 rounded-2xl border border-slate-800 bg-slate-900/70 p-3.5 text-left sm:p-4 ${onClick ? 'transition-colors hover:border-slate-600' : ''}`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-xs font-medium text-slate-400">{label}</span>
        {icon && <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-lg ${TONES[tone]}`}>{icon}</span>}
      </div>
      <p className="mt-1.5 truncate text-lg font-bold tabular-nums text-white sm:text-xl">{value}</p>
      {sub && <p className="mt-0.5 truncate text-xs text-slate-500">{sub}</p>}
    </Tag>
  );
};

export const Badge: React.FC<{ tone?: Tone; children: React.ReactNode }> = ({ tone = 'slate', children }) => (
  <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${TONES[tone]}`}>{children}</span>
);

const BUTTONS = {
  primary: 'bg-amber-500 text-slate-950 hover:bg-amber-400',
  green: 'bg-emerald-600 text-white hover:bg-emerald-500',
  red: 'bg-rose-600 text-white hover:bg-rose-500',
  ghost: 'border border-slate-700 text-slate-200 hover:bg-slate-800',
  dangerGhost: 'border border-rose-500/40 text-rose-300 hover:bg-rose-500/10',
} as const;

export const Button: React.FC<
  React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof BUTTONS; busy?: boolean; size?: 'sm' | 'md' }
> = ({ variant = 'ghost', busy, size = 'md', className = '', children, disabled, ...rest }) => (
  <button
    {...rest}
    disabled={disabled || busy}
    className={`inline-flex items-center justify-center gap-1.5 rounded-lg font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
      size === 'sm' ? 'h-8 px-2.5 text-xs' : 'h-10 px-3.5 text-sm'
    } ${BUTTONS[variant]} ${className}`}
  >
    {busy && <Loader2 className="h-4 w-4 animate-spin" />}
    {children}
  </button>
);

export const inputCls =
  'h-10 w-full min-w-0 rounded-lg border border-slate-700 bg-slate-950 px-3 text-sm text-slate-100 outline-none placeholder:text-slate-600 focus:border-amber-500';

export const RefreshButton: React.FC<{ loading: boolean; onClick: () => void }> = ({ loading, onClick }) => (
  <Button onClick={onClick} aria-label="Refresh" size="md" className="w-10 px-0">
    <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
  </Button>
);

export const ErrorNote: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <p className="mb-4 flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-950/30 p-3 text-sm text-rose-200">
    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> <span>{children}</span>
  </p>
);

export const WarnNote: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <p className="mb-4 flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-950/30 p-3 text-sm text-amber-200">
    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> <span>{children}</span>
  </p>
);

export const Empty: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="flex flex-col items-center gap-2 px-4 py-10 text-center text-sm text-slate-500">
    <Inbox className="h-8 w-8 text-slate-600" />
    {children}
  </div>
);

export const Loading: React.FC = () => (
  <div className="flex items-center justify-center gap-2 py-16 text-sm text-slate-500">
    <Loader2 className="h-5 w-5 animate-spin" /> Loading…
  </div>
);

/** Segmented tabs that wrap on small screens. */
export function Tabs<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: { id: T; label: React.ReactNode }[] }) {
  return (
    <div
      role="tablist"
      className="flex max-w-full gap-1 overflow-x-auto rounded-xl border border-slate-800 bg-slate-900/70 p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      {items.map((it) => (
        <button
          key={it.id}
          role="tab"
          aria-selected={value === it.id}
          onClick={() => onChange(it.id)}
          className={`h-8 shrink-0 whitespace-nowrap rounded-lg px-3 text-xs font-semibold transition-colors ${
            value === it.id ? 'bg-amber-500 text-slate-950' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          {it.label}
        </button>
      ))}
    </div>
  );
}

/** Panel sliding in from the right (full width on phones). */
export const Drawer: React.FC<{ open: boolean; onClose: () => void; title: React.ReactNode; children: React.ReactNode }> = ({ open, onClose, title, children }) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);
  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[60]">
          <motion.div className="absolute inset-0 bg-black/60" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
          <motion.aside
            role="dialog"
            aria-modal="true"
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'spring', stiffness: 380, damping: 38 }}
            className="absolute inset-y-0 right-0 flex w-full max-w-2xl flex-col border-l border-slate-800 bg-slate-950"
          >
            <div className="flex items-center justify-between gap-3 border-b border-slate-800 px-4 py-3">
              <div className="min-w-0 text-base font-semibold text-white">{title}</div>
              <button onClick={onClose} aria-label="Close" className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-slate-400 hover:bg-slate-800">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-4">{children}</div>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
};

/** Small centred dialog for an action that needs input or confirmation. */
export const Dialog: React.FC<{ open: boolean; onClose: () => void; title: string; children: React.ReactNode }> = ({ open, onClose, title, children }) => (
  <AnimatePresence>
    {open && (
      <div className="fixed inset-0 z-[70] flex items-end justify-center p-0 sm:items-center sm:p-4">
        <motion.div className="absolute inset-0 bg-black/60" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
        <motion.div
          role="dialog"
          aria-modal="true"
          initial={{ y: 40, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: 40, opacity: 0 }}
          className="relative w-full max-w-md rounded-t-2xl border border-slate-800 bg-slate-900 p-4 sm:rounded-2xl"
        >
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-base font-semibold text-white">{title}</h3>
            <button onClick={onClose} aria-label="Close" className="grid h-8 w-8 place-items-center rounded-lg text-slate-400 hover:bg-slate-800">
              <X className="h-4 w-4" />
            </button>
          </div>
          {children}
        </motion.div>
      </div>
    )}
  </AnimatePresence>
);

/** Label + control stacked; used in forms and dialogs. */
export const Field: React.FC<{ label: string; hint?: string; children: React.ReactNode }> = ({ label, hint, children }) => (
  <label className="block space-y-1">
    <span className="text-xs font-medium text-slate-400">{label}</span>
    {children}
    {hint && <span className="block text-[11px] text-slate-500">{hint}</span>}
  </label>
);

/** A label/value pair in a two-column grid. */
export const KV: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div className="min-w-0">
    <dt className="text-[11px] text-slate-500">{label}</dt>
    <dd className="truncate text-sm text-slate-200">{children}</dd>
  </div>
);
