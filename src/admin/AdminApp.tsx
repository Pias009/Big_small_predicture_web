import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  BellRing,
  ArrowLeftRight,
  ChevronLeft,
  CreditCard,
  FlaskConical,
  Footprints,
  Gamepad2,
  Gift,
  LayoutDashboard,
  LifeBuoy,
  Loader2,
  LogOut,
  Menu,
  PieChart,
  Shield,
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
import { UnifiedControlLogin } from '../components/UnifiedControlLogin';
import { AdminProvider, Badge, Button, ErrorNote, PageHeader, useAdmin, useAdminContext } from './ui';
import { adminAuthApi, type AdminIdentity, type AdminSection } from './adminClient';
import { ADMIN_PATH, adminHash } from './route';
import { OverviewPage } from './pages/OverviewPage';
import { UsersPage, UserDrawer } from './pages/UsersPage';
import { FootprintsPage } from './pages/FootprintsPage';
import { AgentsPage } from './pages/AgentsPage';
import { RiskPage } from './pages/RiskPage';
import { RequestsPage } from './pages/RequestsPage';
import { GatewayPage } from './gateway/GatewayPage';
import { TestPlayersPage } from './pages/TestPlayersPage';
import { RolesPage } from './pages/RolesPage';
import { OffersPage } from './pages/OffersPage';
import { SupportPage } from './pages/SupportPage';
import { AlertsPage } from './pages/AlertsPage';
import { ProfitSplitPage } from './pages/ProfitSplitPage';
import { AlertCenter } from './AlertCenter';
import { onRequestChange } from '../deposit/bus';

export type { AdminSection };

const NAV: { group: string; items: { id: AdminSection; label: string; icon: React.ReactNode }[] }[] = [
  {
    group: 'Overview',
    items: [
      { id: 'overview', label: 'Dashboard', icon: <LayoutDashboard className="h-5 w-5" /> },
      { id: 'alerts', label: 'Alerts & ML', icon: <BellRing className="h-5 w-5" /> },
    ],
  },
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
      { id: 'support', label: 'Support tickets', icon: <LifeBuoy className="h-5 w-5" /> },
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
      { id: 'offers', label: 'Offers & bonuses', icon: <Gift className="h-5 w-5" /> },
    ],
  },
  {
    group: 'Developer',
    items: [{ id: 'testing' as const, label: 'Test players', icon: <FlaskConical className="h-5 w-5" /> }],
  },
  {
    group: 'Administration',
    items: [
      { id: 'profit_split' as const, label: 'Daily 30% Cut', icon: <PieChart className="h-5 w-5" /> },
      { id: 'roles' as const, label: 'Roles & Staff', icon: <Shield className="h-5 w-5" /> },
    ],
  },
];
const SECTIONS = NAV.flatMap((g) => g.items.map((i) => i.id));
const LABEL = Object.fromEntries(NAV.flatMap((g) => g.items.map((i) => [i.id, i.label]))) as Record<AdminSection, string>;

const sectionFromHash = (): AdminSection => {
  if (window.location.pathname.includes(`/${ADMIN_PATH}/gateway`) || window.location.hash.includes('gateway')) {
    return 'gateway';
  }
  const part = window.location.hash.replace(/^#\/?/, '').split(/[?]/)[0].split('/')[1] as AdminSection;
  return SECTIONS.includes(part) ? part : 'overview';
};

/** Polls pending deposit/withdrawal count only when the role can view overview. */
const OverviewBadgeWatcher: React.FC<{ onCount: (n: number) => void }> = ({ onCount }) => {
  const overview = useAdmin(adminUsersApi.overview, 10_000);
  useEffect(() => onRequestChange(() => overview.reload()), [overview.reload]);
  useEffect(() => {
    const m = overview.data?.money;
    if (m) onCount((m.depositsPending ?? 0) + (m.withdrawalsPending ?? 0));
  }, [overview.data, onCount]);
  return null;
};

const Sidebar: React.FC<{
  nav: typeof NAV;
  admin: AdminIdentity;
  section: AdminSection;
  onNavigate: (s: AdminSection) => void;
  badges: Partial<Record<AdminSection, number>>;
  onBack: () => void;
  onLock: () => void;
}> = ({ nav, admin, section, onNavigate, badges, onBack, onLock }) => (
  <div className="flex h-full flex-col">
    <div className="flex h-16 shrink-0 items-center gap-3 border-b border-slate-800 px-5">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-amber-400 to-orange-600 font-black text-slate-950">
        {admin.username.slice(0, 1).toUpperCase()}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-bold text-white">{admin.username}</p>
        <p className="truncate text-[11px] text-amber-300/90">{admin.roleName}</p>
      </div>
    </div>
    <nav className="min-h-0 flex-1 space-y-5 overflow-y-auto px-3 py-4" aria-label="Admin">
      {nav.map((g) => (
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
                    {!!badge && (
                      <span className="grid h-5 min-w-5 place-items-center rounded-full bg-rose-500 px-1.5 text-[11px] font-bold text-white">
                        {badge}
                      </span>
                    )}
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
        <LogOut className="h-5 w-5" /> Sign out
      </button>
    </div>
  </div>
);

const Shell: React.FC<{ game: React.ReactNode; onBack: () => void; gateMessage: string | null; clearGate: () => void }> = ({
  game,
  onBack,
  gateMessage,
  clearGate,
}) => {
  const { adminKey, setAdminKey, adminIdentity, setAdminIdentity } = useAdminContext();
  const [section, setSection] = useState<AdminSection>(sectionFromHash);
  const [menuOpen, setMenuOpen] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  const [checking, setChecking] = useState(true);
  const [pendingBadge, setPendingBadge] = useState(0);
  const [alertBadge, setAlertBadge] = useState(0);

  // Verify admin session / Master Key whenever adminKey changes
  useEffect(() => {
    let stale = false;
    if (!adminKey) {
      setAdminIdentity(null);
      setChecking(false);
      return;
    }
    setChecking(true);
    adminAuthApi
      .me(adminKey)
      .then((res) => {
        if (stale) return;
        setAdminIdentity(res.admin);
        clearGate();
      })
      .catch(() => {
        if (stale) return;
        setAdminIdentity(null);
        setAdminKey('');
      })
      .finally(() => {
        if (!stale) setChecking(false);
      });
    return () => {
      stale = true;
    };
  }, [adminKey, setAdminIdentity, setAdminKey, clearGate]);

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

  const isSuperAdmin = !!(adminIdentity?.isMaster || adminIdentity?.isOwner || adminIdentity?.roleId === 'super-admin');

  const allowed = useMemo(() => {
    const perms = new Set<AdminSection>(adminIdentity?.permissions ?? []);
    if (!isSuperAdmin) perms.delete('profit_split');
    return perms;
  }, [adminIdentity, isSuperAdmin]);

  const filteredNav = useMemo(
    () =>
      NAV.map((g) => ({
        ...g,
        items: g.items.filter((it) => allowed.has(it.id)),
      })).filter((g) => g.items.length > 0),
    [allowed]
  );

  const navigate = useCallback(
    (s: AdminSection) => {
      if (!allowed.has(s)) return;
      window.location.hash = adminHash(s);
      setSection(s);
      setMenuOpen(false);
      window.scrollTo({ top: 0 });
    },
    [allowed]
  );

  // If user tries to access an unpermitted section, redirect to their first permitted section
  useEffect(() => {
    if (!adminIdentity || adminIdentity.permissions.length === 0) return;
    if (!allowed.has(section)) {
      const first = adminIdentity.permissions[0];
      window.location.hash = adminHash(first);
      setSection(first);
    }
  }, [adminIdentity, allowed, section]);

  if (checking && adminKey) {
    return (
      <main className="grid min-h-dvh place-items-center bg-slate-950 text-slate-400">
        <div className="flex items-center gap-2 text-sm">
          <Loader2 className="h-5 w-5 animate-spin text-amber-400" /> Checking permissions…
        </div>
      </main>
    );
  }

  if (gateMessage || !adminKey || !adminIdentity) {
    return (
      <UnifiedControlLogin
        bannerMessage={gateMessage}
        onBack={onBack}
        onAdminLogin={(token, admin) => {
          clearGate();
          setAdminIdentity(admin);
          setAdminKey(token);
        }}
      />
    );
  }

  if (adminIdentity.permissions.length === 0) {
    return (
      <main className="grid min-h-dvh place-items-center bg-slate-950 p-4 text-slate-100">
        <div className="w-full max-w-sm space-y-4 rounded-2xl border border-slate-800 bg-slate-900 p-6 text-center">
          <ErrorNote>Your role ({adminIdentity.roleName}) has no section permissions enabled.</ErrorNote>
          <Button
            onClick={() => {
              adminAuthApi.logout(adminKey).catch(() => {});
              setAdminKey('');
            }}
            className="w-full"
          >
            <LogOut className="h-4 w-4" /> Sign out
          </Button>
        </div>
      </main>
    );
  }

  const badges: Partial<Record<AdminSection, number>> = { requests: pendingBadge, alerts: alertBadge };
  const signOut = () => {
    if (adminKey.startsWith('adm_')) adminAuthApi.logout(adminKey).catch(() => {});
    setAdminKey('');
    setAdminIdentity(null);
  };

  const sidebar = (
    <Sidebar
      nav={filteredNav}
      admin={adminIdentity}
      section={section}
      onNavigate={navigate}
      badges={badges}
      onBack={onBack}
      onLock={signOut}
    />
  );

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      {allowed.has('overview') && <OverviewBadgeWatcher onCount={setPendingBadge} />}
      {allowed.has('alerts') && <AlertCenter onUnread={setAlertBadge} onOpen={() => navigate('alerts')} onUser={setUserId} />}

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
            {!!(badges.requests || badges.alerts) && <span className="absolute right-1.5 top-1.5 h-2.5 w-2.5 rounded-full bg-rose-500" />}
          </button>
          <p className="min-w-0 flex-1 truncate font-semibold text-white">{LABEL[section]}</p>
          <Badge tone="amber">{adminIdentity.roleName}</Badge>
        </header>

        <main className="mx-auto w-full max-w-7xl px-3 py-4 sm:px-6 sm:py-6">
          {section === 'overview' && allowed.has('overview') && <OverviewPage go={navigate} />}
          {section === 'alerts' && allowed.has('alerts') && <AlertsPage onUser={setUserId} />}
          {section === 'game' && allowed.has('game') && game}
          {section === 'risk' && allowed.has('risk') && <RiskPage onUser={setUserId} go={navigate} />}
          {section === 'users' && allowed.has('users') && <UsersPage onUser={setUserId} />}
          {section === 'footprints' && allowed.has('footprints') && <FootprintsPage onUser={setUserId} />}
          {section === 'agents' && allowed.has('agents') && <AgentsPage onUser={setUserId} go={navigate} />}
          {section === 'affiliates' && allowed.has('affiliates') && (
            <>
              <PageHeader title="Affiliates" sub="Invite codes, referred sign-ups and referral bonuses" />
              <AffiliatePanel />
            </>
          )}
          {section === 'offers' && allowed.has('offers') && <OffersPage onUser={setUserId} />}
          {section === 'support' && allowed.has('support') && <SupportPage onUser={setUserId} />}
          {section === 'requests' && allowed.has('requests') && <RequestsPage onUser={setUserId} />}
          {section === 'testing' && allowed.has('testing') && <TestPlayersPage />}
          {section === 'profit_split' && allowed.has('profit_split') && isSuperAdmin && <ProfitSplitPage />}
          {section === 'roles' && allowed.has('roles') && <RolesPage />}
          {section === 'gateway' && allowed.has('gateway') && (
            <>
              <PageHeader
                title="MFS SMS Verification Gateway"
                sub="Multi-device Android carrier SMS listener, auto-reconciliation and pool balancer"
              />
              <GatewayPage />
            </>
          )}
          {section === 'payments' && allowed.has('payments') && (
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

/** The admin console: role-based sidebar navigation over permitted control pages. */
export const AdminApp: React.FC<{ game: React.ReactNode; onBack: () => void }> = ({ game, onBack }) => {
  const [gate, setGate] = useState<string | null>(null);
  const denied = useCallback(
    (message: string) => setGate(message === 'Admin key required' ? 'Sign in with your Admin ID or Master Key to open the control center.' : message),
    []
  );
  const clearGate = useCallback(() => setGate(null), []);
  return (
    <AdminProvider onDenied={denied}>
      <Shell game={game} onBack={onBack} gateMessage={gate} clearGate={clearGate} />
    </AdminProvider>
  );
};
