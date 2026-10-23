import React, { useCallback, useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  ArrowLeftRight,
  ChevronLeft,
  CreditCard,
  FlaskConical,
  Footprints,
  Gamepad2,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  ShieldAlert,
  Share2,
  Smartphone,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import { adminUsersApi } from '../account/client';
import { AffiliatePanel } from '../components/AffiliatePanel';
import { DepositAdminPanel } from '../components/DepositAdminPanel';
import { AdminProvider, Button, inputCls, PageHeader, useAdmin, useAdminContext } from './ui';
import { OverviewPage } from './pages/OverviewPage';
import { UsersPage, UserDrawer } from './pages/UsersPage';
import { FootprintsPage } from './pages/FootprintsPage';
import { AgentsPage } from './pages/AgentsPage';
import { RiskPage } from './pages/RiskPage';
import { RequestsPage } from './pages/RequestsPage';
import { GatewayPage } from './gateway/GatewayPage';
import { TestPlayersPage } from './pages/TestPlayersPage';
import { devToolsEnabled } from './testPlayers';
import { onRequestChange } from '../deposit/bus';

export type AdminSection = 'overview' | 'game' | 'risk' | 'users' | 'footprints' | 'agents' | 'affiliates' | 'requests' | 'payments' | 'gateway' | 'testing';

const NAV: { group: string; items: { id: AdminSection; label: string; icon: React.ReactNode }[] }[] = [
  { group: 'Overview', items: [{ id: 'overview', label: 'Dashboard', icon: <LayoutDashboard className="h-5 w-5" /> }] },
  {
    group: 'Game',
    items: [
      { id: 'game', label: 'Game control', icon: <Gamepad2 className="h-5 w-5" /> },
      { id: 'risk', label: 'Risk management', icon: <ShieldAlert className="h-5 w-5" /> },
    ],
  },
  {
    group: 'Players',
    items: [
      { id: 'users', label: 'User accounts', icon: <Users className="h-5 w-5" /> },
      { id: 'footprints', label: 'User footprints', icon: <Footprints className="h-5 w-5" /> },
    ],
  },
  {
    group: 'Money',
    items: [
      { id: 'gateway', label: 'MFS SMS Gateway', icon: <Smartphone className="h-5 w-5" /> },
      { id: 'requests', label: 'Deposit & withdrawal', icon: <ArrowLeftRight className="h-5 w-5" /> },
      { id: 'payments', label: 'Payment methods', icon: <CreditCard className="h-5 w-5" /> },
    ],
  },
  {
    group: 'Growth',
    items: [
      { id: 'agents', label: 'Agent control', icon: <UserCog className="h-5 w-5" /> },
      { id: 'affiliates', label: 'Affiliates', icon: <Share2 className="h-5 w-5" /> },
    ],
  },
  // Dev tools stay out of the menu on the live site unless opened once with ?dev=1
  ...(devToolsEnabled() ? [{ group: 'Developer', items: [{ id: 'testing' as const, label: 'Test players', icon: <FlaskConical className="h-5 w-5" /> }] }] : []),
];
const SECTIONS = NAV.flatMap((g) => g.items.map((i) => i.id));
const LABEL = Object.fromEntries(NAV.flatMap((g) => g.items.map((i) => [i.id, i.label]))) as Record<AdminSection, string>;

const sectionFromHash = (): AdminSection => {
  if (window.location.pathname.includes('/admin/gateway') || window.location.hash.includes('gateway')) {
    return 'gateway';
  }
  const part = window.location.hash.replace(/^#\/?admin\/?/, '').split(/[/?]/)[0] as AdminSection;
  return SECTIONS.includes(part) ? part : 'overview';
};

/** Shown whenever the server refuses the admin key. */
const KeyGate: React.FC<{ message: string; onUnlock: (key: string) => void; onBack: () => void }> = ({ message, onUnlock, onBack }) => {
  const [draft, setDraft] = useState('');
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-950 p-4">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onUnlock(draft.trim());
        }}
        className="w-full max-w-sm space-y-4 rounded-2xl border border-slate-800 bg-slate-900 p-6"
      >
        <span className="grid h-12 w-12 place-items-center rounded-xl bg-amber-500/15 text-amber-300">
          <KeyRound className="h-6 w-6" />
        </span>
        <div>
          <h1 className="text-lg font-bold text-white">Admin sign-in</h1>
          <p className="mt-1 text-sm text-slate-400">{message}</p>
        </div>
        <label className="block space-y-1">
          <span className="text-xs text-slate-400">Admin key</span>
          <input type="password" autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} className={inputCls} />
        </label>
        <Button type="submit" variant="primary" className="w-full" disabled={!draft.trim()}>
          Unlock
        </Button>
        <button type="button" onClick={onBack} className="w-full text-center text-sm text-slate-500 hover:text-slate-300">
          Back to the site
        </button>
      </form>
    </div>
  );
};

const Sidebar: React.FC<{
  section: AdminSection;
  onNavigate: (s: AdminSection) => void;
  badges: Partial<Record<AdminSection, number>>;
  onBack: () => void;
  onLock: () => void;
}> = ({ section, onNavigate, badges, onBack, onLock }) => (
  <div className="flex h-full flex-col">
    <div className="flex h-16 shrink-0 items-center gap-3 border-b border-slate-800 px-5">
      <span className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-amber-400 to-orange-600 font-black text-slate-950">A</span>
      <div>
        <p className="text-sm font-bold text-white">Apex Admin</p>
        <p className="text-[11px] text-slate-500">Control center</p>
      </div>
    </div>
    <nav className="min-h-0 flex-1 space-y-5 overflow-y-auto px-3 py-4" aria-label="Admin">
      {NAV.map((g) => (
        <div key={g.group}>
          <p className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-slate-500">{g.group}</p>
          <ul className="space-y-0.5">
            {g.items.map((it) => {
              const on = section === it.id;
              const badge = badges[it.id];
              return (
                <li key={it.id}>
                  <button
                    onClick={() => onNavigate(it.id)}
                    aria-current={on ? 'page' : undefined}
                    className={`flex h-11 w-full items-center gap-3 rounded-xl px-3 text-sm font-medium transition-colors ${
                      on ? 'bg-amber-500/15 text-amber-300' : 'text-slate-300 hover:bg-slate-800/70 hover:text-white'
                    }`}
                  >
                    {it.icon}
                    <span className="flex-1 truncate text-left">{it.label}</span>
                    {!!badge && <span className="grid h-5 min-w-5 place-items-center rounded-full bg-rose-500 px-1.5 text-[11px] font-bold text-white">{badge}</span>}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
    <div className="shrink-0 space-y-1 border-t border-slate-800 p-3">
      <button onClick={onBack} className="flex h-10 w-full items-center gap-3 rounded-xl px-3 text-sm text-slate-400 hover:bg-slate-800/70 hover:text-white">
        <ChevronLeft className="h-5 w-5" /> Back to the site
      </button>
      <button onClick={onLock} className="flex h-10 w-full items-center gap-3 rounded-xl px-3 text-sm text-slate-400 hover:bg-slate-800/70 hover:text-white">
        <LogOut className="h-5 w-5" /> Lock admin
      </button>
    </div>
  </div>
);

const Shell: React.FC<{ game: React.ReactNode; onBack: () => void; gateMessage: string | null; clearGate: () => void }> = ({ game, onBack, gateMessage, clearGate }) => {
  const { setAdminKey } = useAdminContext();
  const [section, setSection] = useState<AdminSection>(sectionFromHash);
  const [menuOpen, setMenuOpen] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  const overview = useAdmin(adminUsersApi.overview, 10_000);

  useEffect(() => {
    return onRequestChange(() => {
      overview.reload();
    });
  }, [overview.reload]);

  useEffect(() => {
    const onHash = () => setSection(sectionFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMenuOpen(false);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [menuOpen]);

  const navigate = useCallback((s: AdminSection) => {
    window.location.hash = `#/admin/${s}`;
    setSection(s);
    setMenuOpen(false);
    window.scrollTo({ top: 0 });
  }, []);

  if (gateMessage) {
    return (
      <KeyGate
        message={gateMessage}
        onBack={onBack}
        onUnlock={(k) => {
          clearGate();
          setAdminKey(k);
        }}
      />
    );
  }

  const m = overview.data?.money;
  const badges: Partial<Record<AdminSection, number>> = { requests: (m?.depositsPending ?? 0) + (m?.withdrawalsPending ?? 0) };
  const sidebar = (
    <Sidebar
      section={section}
      onNavigate={navigate}
      badges={badges}
      onBack={onBack}
      onLock={() => {
        setAdminKey('');
        onBack();
      }}
    />
  );

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 border-r border-slate-800 bg-slate-900/95 lg:block">{sidebar}</aside>

      {/* Phone / tablet slide-in sidebar */}
      <AnimatePresence>
        {menuOpen && (
          <div className="fixed inset-0 z-50 lg:hidden">
            <motion.div className="absolute inset-0 bg-black/60" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setMenuOpen(false)} />
            <motion.aside
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ type: 'spring', stiffness: 380, damping: 38 }}
              className="absolute inset-y-0 left-0 w-[82%] max-w-72 border-r border-slate-800 bg-slate-900"
            >
              <button onClick={() => setMenuOpen(false)} aria-label="Close menu" className="absolute right-3 top-3.5 grid h-9 w-9 place-items-center rounded-lg text-slate-400 hover:bg-slate-800">
                <X className="h-5 w-5" />
              </button>
              {sidebar}
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      <div className="lg:pl-64">
        {/* Phone / tablet top bar */}
        <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-slate-800 bg-slate-950/95 px-3 backdrop-blur lg:hidden">
          <button onClick={() => setMenuOpen(true)} aria-label="Open menu" className="relative grid h-10 w-10 place-items-center rounded-lg text-slate-200 hover:bg-slate-800">
            <Menu className="h-6 w-6" />
            {!!badges.requests && <span className="absolute right-1.5 top-1.5 h-2.5 w-2.5 rounded-full bg-rose-500" />}
          </button>
          <p className="min-w-0 flex-1 truncate font-semibold text-white">{LABEL[section]}</p>
        </header>

        <main className="mx-auto w-full max-w-7xl px-3 py-4 sm:px-6 sm:py-6">
          {section === 'overview' && <OverviewPage go={navigate} />}
          {section === 'game' && (
            <>
              <PageHeader title="Game control" sub="Live tables, pools, liability and table limits" />
              {game}
            </>
          )}
          {section === 'risk' && <RiskPage onUser={setUserId} go={navigate} />}
          {section === 'users' && <UsersPage onUser={setUserId} />}
          {section === 'footprints' && <FootprintsPage onUser={setUserId} />}
          {section === 'agents' && <AgentsPage onUser={setUserId} go={navigate} />}
          {section === 'affiliates' && (
            <>
              <PageHeader title="Affiliates" sub="Invite codes, referred sign-ups and referral bonuses" />
              <AffiliatePanel />
            </>
          )}
          {section === 'requests' && <RequestsPage onUser={setUserId} />}
          {section === 'testing' && <TestPlayersPage />}
          {section === 'gateway' && (
            <>
              <PageHeader
                title="MFS SMS Verification Gateway"
                sub="Multi-device Android carrier SMS listener, auto-reconciliation and pool balancer"
              />
              <GatewayPage />
            </>
          )}
          {section === 'payments' && (
            <>
              <PageHeader title="Payment methods" sub="The bKash, Nagad and USDT numbers players deposit to" />
              <DepositAdminPanel numbersOnly />
            </>
          )}
        </main>
      </div>

      <UserDrawer userId={userId} onClose={() => setUserId(null)} onUser={setUserId} />
    </div>
  );
};

/** The admin console: sidebar navigation over every control page. */
export const AdminApp: React.FC<{ game: React.ReactNode; onBack: () => void }> = ({ game, onBack }) => {
  const [gate, setGate] = useState<string | null>(null);
  const denied = useCallback((message: string) => setGate(message === 'Admin key required' ? 'Enter the admin key to open the control center.' : message), []);
  return (
    <AdminProvider onDenied={denied}>
      <Shell game={game} onBack={onBack} gateMessage={gate} clearGate={() => setGate(null)} />
    </AdminProvider>
  );
};
