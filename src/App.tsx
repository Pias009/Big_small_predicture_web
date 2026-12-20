import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import confetti from 'canvas-confetti';
import { MotionConfig } from 'motion/react';
import { Download, KeyRound, Megaphone, ArrowUpFromLine } from 'lucide-react';
import type {
  AdminLiveFeedPayload,
  Bet,
  BetPick,
  Choice,
  GameSettings,
  IntervalSeconds,
  LiveFeedBet,
  OddsUpdatePayload,
  PlatformStats,
  Round,
  RoundResultPayload,
  StateSyncPayload,
  User,
} from './types/game';
import { AdminDashboard } from './components/AdminDashboard';
import { AdminApp } from './admin/AdminApp';
import { isAdminUrl } from './admin/route';
import { AgentApp } from './agent/AgentApp';
import { UnifiedControlLogin } from './components/UnifiedControlLogin';
import { agentApi } from './agent/client';
import { connectGame, LocalSocket, type GameSocket } from './engine/localSocket';
import { liveApi, storedAdminKey, type LiveAdminData, type PreviousRoundResult } from './live/client';
import { maskName, summarize, type LiveBoard } from './live/board';
import { colorsOf, FIXED_ODDS, payoutMultiplier, periodOf, pickLabel, getBetCategory, MAX_BET_CATEGORIES_PER_ROUND } from './engine/wingo';
import { getAccount, getAccountReferral, getSession, logout, maskedContact, updateAccountReferral, type Session } from './auth/auth';
import { pendingRef, referralApi, ReferralError, type ReferralProfile } from './referral/client';
import { depositApi, type MyDeposits } from './deposit/client';
import { broadcastLiveChange, onLiveChange, onRequestChange } from './deposit/bus';
import { accountApi, ApiError, type UserStatus } from './account/client';
import { WithdrawSheet } from './ui/WithdrawSheet';
import { WithdrawOfferPopup } from './ui/WithdrawOfferPopup';
import { soundEffects } from './utils/audio';
import { BottomNav, type NavTab } from './ui/BottomNav';
import { InfoSheet, SoonSheet, Toast } from './ui/Dialogs';
import { SupportChat } from './ui/SupportChat';
import { DepositSheet } from './ui/DepositSheet';
import { ResultDialog, type ResultData } from './ui/ResultDialog';
import type { GameTile } from './ui/catalog';
import { INTERVAL_NAMES, money } from './ui/format';
import { HomePage } from './pages/HomePage';
import { AuthPage } from './pages/AuthPage';
import { WinGoPage } from './pages/wingo/WinGoPage';
import { AccountPage } from './pages/AccountPage';
import { PromoPage } from './pages/PromoPage';
import { InvitePage } from './pages/InvitePage';

const INTERVALS: IntervalSeconds[] = [30, 60, 180, 300];

const NOTICE =
  'Welcome to Apex! WinGo draws every 30 seconds, 1, 3 and 5 minutes · Betting closes 5 seconds before each draw · 18+ · Play responsibly';

/* ------------------------------------------------------------------ routing */

type Route = 'home' | 'login' | 'register' | 'wingo' | 'account' | 'activity' | 'promotion' | 'invite' | 'admin' | 'agent' | 'portal';
const PROTECTED: Route[] = ['wingo', 'account', 'invite'];

/** Fallback poll interval when the game runs without an active Socket.IO push channel. */
const LIVE_POLL_MS = 1000;

const CONFETTI_COLORS = ['#ff4d4f', '#ffc53d', '#52c41a', '#40a9ff', '#9254de', '#ff85c0', '#ff7a45'];

/** Confetti raining down over the win card for a couple of seconds. */
const rainConfetti = () => {
  const end = Date.now() + 2500;
  const frame = () => {
    confetti({
      particleCount: 3,
      angle: 270,
      spread: 60,
      startVelocity: 8,
      gravity: 0.6,
      ticks: 320,
      scalar: 0.9,
      shapes: ['square', 'circle'],
      origin: { x: Math.random(), y: -0.05 },
      colors: CONFETTI_COLORS,
      disableForReducedMotion: true,
    });
    if (Date.now() < end) requestAnimationFrame(frame);
  };
  frame();
};

const parseHash = (): { route: Route; next?: Route } => {
  const raw = window.location.hash.replace(/^#\/?/, '');
  const [path, query] = raw.split('?');
  const params = new URLSearchParams(query || '');
  const searchParams = new URLSearchParams(window.location.search);
  const next = params.get('next') as Route | null;
  // Invite links (#/register?ref=CODE, ?ref=CODE, ?code=CODE, etc.): keep the code until sign-up
  const ref = params.get('ref') || params.get('code') || searchParams.get('ref') || searchParams.get('code');
  if (ref) pendingRef.set(ref.toUpperCase());
  const map: Record<string, Route> = {
    '': 'home',
    login: 'login',
    register: 'register',
    wingo: 'wingo',
    'big-small': 'wingo',
    account: 'account',
    activity: 'activity',
    promotion: 'promotion',
    invite: 'invite',
    agent: 'agent',
    portal: 'portal',
    panel: 'portal',
    staff: 'portal',
    control: 'portal',
  };
  // The admin panel is only reachable at its private path (see src/admin/route.ts), never at /admin.
  const targetRoute = isAdminUrl()
    ? 'admin'
    : map[path] ??
      (path.startsWith('agent') || window.location.pathname.startsWith('/agent')
        ? 'agent'
        : path.startsWith('portal') || window.location.pathname.startsWith('/portal')
          ? 'portal'
          : 'home');
  // If an invite ref is present in URL and visitor landed on home, direct to register
  const finalRoute = ref && targetRoute === 'home' ? 'register' : targetRoute;
  return { route: finalRoute, next: next ?? undefined };
};

const go = (route: Route, next?: Route) => {
  const path = route === 'home' ? '' : route;
  window.location.hash = `#/${path}${next ? `?next=${next}` : ''}`;
};

/* ------------------------------------------------------------------ app */

type Note = { type: 'success' | 'error' | 'info'; message: string };

export default function App() {
  const [{ route, next }, setLocation] = useState(parseHash);
  const [session, setSession] = useState<Session | null>(getSession);

  const socketRef = useRef<GameSocket | null>(null);
  const [connected, setConnected] = useState(false);
  const [activeInterval, setActiveInterval] = useState<IntervalSeconds>(30);

  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [settings, setSettings] = useState<GameSettings>({
    houseCutPercent: 5.0,
    adminMode: 'PARI_MUTUEL_PURE',
    manualOverrideChoice: { 30: null, 60: null, 180: null, 300: null },
    isPaused: { 30: false, 60: false, 180: false, 300: false },
    marketBotsEnabled: true,
  });
  const [stats, setStats] = useState<PlatformStats>({ totalVolume: 0, netAdminProfit: 0, activePlayers: 0, currentOpenLiability: 0 });
  const [rounds, setRounds] = useState<Record<IntervalSeconds, Round>>({} as Record<IntervalSeconds, Round>);
  const [history, setHistory] = useState<Record<IntervalSeconds, Round[]>>({ 30: [], 60: [], 180: [], 300: [] });
  const [timers, setTimers] = useState<Record<IntervalSeconds, number>>({ 30: 30, 60: 60, 180: 180, 300: 300 });
  const [userBets, setUserBets] = useState<Bet[]>([]);
  const [audit, setAudit] = useState<Round[]>([]);
  const [liveFeed, setLiveFeed] = useState<Record<IntervalSeconds, AdminLiveFeedPayload>>({} as Record<IntervalSeconds, AdminLiveFeedPayload>);
  /** Bets broadcast by the Node game server (socket mode), stamped with when they arrived. */
  const [liveBets, setLiveBets] = useState<(LiveFeedBet & { at: number })[]>([]);
  /** True when the game runs in the browser on clock-aligned rounds (Vercel): live data comes from /api/live. */
  const [clockMode, setClockMode] = useState(false);
  const clockModeRef = useRef(false);
  const [polledBoard, setPolledBoard] = useState<LiveBoard | null>(null);
  const [liveAdmin, setLiveAdmin] = useState<LiveAdminData | null>(null);
  const pollNow = useRef<() => void>(() => {});
  /** Logged on the next ping: how this session started. */
  const pendingEvent = useRef<'login' | 'register' | undefined>(undefined);

  // Sheets and overlays
  const [note, setNote] = useState<Note | null>(null);
  const [result, setResult] = useState<ResultData | null>(null);
  const [depositOpen, setDepositOpen] = useState(false);
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [supportOpen, setSupportOpen] = useState(false);
  const [noticeOpen, setNoticeOpen] = useState(false);
  const [installHelpOpen, setInstallHelpOpen] = useState(false);
  const [forgotOpen, setForgotOpen] = useState(false);
  const [soonItem, setSoonItem] = useState<GameTile | { name: string } | null>(null);
  const [referral, setReferral] = useState<{ profile: ReferralProfile | null; error: string | null; loading: boolean }>({
    profile: null,
    error: null,
    loading: false,
  });
  const [deposits, setDeposits] = useState<MyDeposits | null>(null);

  // Socket handlers are bound once; they read live values through refs
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const routeRef = useRef(route);
  routeRef.current = route;
  const intervalRef = useRef(activeInterval);
  intervalRef.current = activeInterval;
  const roundsRef = useRef(rounds);
  roundsRef.current = rounds;

  const notify = useCallback((type: Note['type'], message: string) => {
    setNote({ type, message });
    setTimeout(() => setNote((n) => (n?.message === message ? null : n)), 3200);
  }, []);

  /* ---------------- routing + auth guard */
  useEffect(() => {
    const onHash = () => {
      setLocation(parseHash());
      window.scrollTo({ top: 0 });
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    if (PROTECTED.includes(route) && !session) go('login', route);
  }, [route, session]);

  /* ---------------- agent domains: whoever signs up on an agent's domain joins that agent */
  const [domainRef, setDomainRef] = useState('');
  useEffect(() => {
    const host = window.location.hostname;
    if (pendingRef.get() || !host || host === 'localhost' || /^[\d.]+$/.test(host)) return;
    let stale = false;
    agentApi
      .domain(host)
      .then((r) => {
        if (stale || pendingRef.get()) return;
        pendingRef.set(r.code);
        setDomainRef(r.code);
      })
      .catch(() => {});
    return () => {
      stale = true;
    };
  }, []);

  /* ---------------- game connection */
  const bindAccount = useCallback((socket: GameSocket | null, s: Session | null) => {
    if (socket && s) socket.emit('ENSURE_USER', { userId: s.userId, username: s.username });
  }, []);

  useEffect(() => {
    let cancelled = false;
    let active: GameSocket | null = null;

    connectGame().then((socket) => {
      if (cancelled) {
        socket.disconnect();
        return;
      }
      active = socket;
      socketRef.current = socket;
      clockModeRef.current = socket instanceof LocalSocket;
      setClockMode(clockModeRef.current);

      socket.on('connect', () => {
        setConnected(true);
        bindAccount(socket, sessionRef.current);
      });
      socket.on('disconnect', () => setConnected(false));

      socket.on('STATE_SYNC', (data: StateSyncPayload) => {
        const mine = sessionRef.current && data.currentUser.id === sessionRef.current.userId;
        setCurrentUser(mine ? data.currentUser : null);
        setUserBets(mine ? data.userBets || [] : []);
        setSettings(data.settings);
        setStats(data.stats);
        setRounds(data.rounds);
        setHistory(data.recentHistory);
        setAudit(data.allRecentRoundsAudit || []);
        if (data.liveFeed) setLiveFeed(data.liveFeed);
        const t = {} as Record<IntervalSeconds, number>;
        INTERVALS.forEach((sec) => data.rounds[sec] && (t[sec] = data.rounds[sec].remaining_seconds));
        setTimers((prev) => ({ ...prev, ...t }));
      });

      socket.on('TIMER_TICK', (p: { roundId: string; intervalSeconds: IntervalSeconds; remainingSeconds: number; status: Round['status'] }) => {
        setTimers((prev) => ({ ...prev, [p.intervalSeconds]: p.remainingSeconds }));
        setRounds((prev) => {
          const r = prev[p.intervalSeconds];
          return r ? { ...prev, [p.intervalSeconds]: { ...r, id: p.roundId, remaining_seconds: p.remainingSeconds, status: p.status } } : prev;
        });
        if (p.remainingSeconds === 5 && p.intervalSeconds === intervalRef.current && routeRef.current === 'wingo') {
          soundEffects.lockWarning();
        }
      });

      socket.on('NEW_ROUND', (r: Round) => {
        setLiveBets((prev) => prev.filter((b) => b.intervalSeconds !== r.interval_seconds));
        setRounds((prev) => ({ ...prev, [r.interval_seconds]: r }));
        setTimers((prev) => ({ ...prev, [r.interval_seconds]: r.remaining_seconds }));
        if (clockModeRef.current && routeRef.current === 'admin' && r.interval_seconds === intervalRef.current) {
          pollNow.current();
        }
      });

      socket.on('ODDS_UPDATE', (p: OddsUpdatePayload) => {
        setRounds((prev) => {
          const r = prev[p.intervalSeconds];
          return r
            ? {
                ...prev,
                [p.intervalSeconds]: { ...r, total_big_pool: p.totalBig, total_small_pool: p.totalSmall, multiplier_big: p.multiplierBig, multiplier_small: p.multiplierSmall },
              }
            : prev;
        });
      });

      socket.on('ADMIN_LIVE_FEED', (p: AdminLiveFeedPayload) => setLiveFeed((prev) => ({ ...prev, [p.intervalSeconds]: p })));
      socket.on('SETTINGS_UPDATED', (s: GameSettings) => setSettings(s));
      socket.on('USER_UPDATED', (u: User) => {
        if (u.id === sessionRef.current?.userId) setCurrentUser(u);
      });
      socket.on('LIVE_PEER_BET', (b: LiveFeedBet) => setLiveBets((prev) => [{ ...b, at: Date.now() }, ...prev.slice(0, 99)]));

      socket.on('BET_CONFIRMED', (d: { bet: Bet; updatedBalance: number }) => {
        setUserBets((prev) => [d.bet, ...prev]);
        setCurrentUser((u) => (u ? { ...u, balance: d.updatedBalance } : u));
        notify('success', `Bet placed: ${money(d.bet.amount)} on ${pickLabel(d.bet.choice)}`);
      });

      socket.on('BET_ERROR', (d: { message: string }) => {
        soundEffects.lockWarning();
        notify('error', d.message);
        bindAccount(socket, sessionRef.current);
      });

      socket.on('ROUND_RESULT', (res: RoundResultPayload) => {
        // Winnings are already settled on the server before draw returns -> sync immediately
        if (res.userOutcomes && sessionRef.current && res.userOutcomes[sessionRef.current.userId]) {
          syncWalletRef.current();
          if (clockModeRef.current) pollNow.current();
        }
        const settled = roundsRef.current[res.intervalSeconds];
        const record: Round = {
          ...(settled && settled.id === res.roundId ? settled : ({} as Round)),
          id: res.roundId,
          interval_seconds: res.intervalSeconds,
          status: 'settled',
          total_big_pool: res.totalBig,
          total_small_pool: res.totalSmall,
          winning_choice: res.winningChoice,
          winning_digit: res.winningDigit,
          winning_multiplier: res.multiplier,
          house_profit: res.houseProfit,
          settled_by: res.settledBy,
          remaining_seconds: 0,
          starts_at: settled?.id === res.roundId ? settled.starts_at : new Date(Date.now() - res.intervalSeconds * 1000).toISOString(),
          ends_at: new Date().toISOString(),
          multiplier_big: res.multiplier,
          multiplier_small: res.multiplier,
        };
        setHistory((prev) => ({ ...prev, [res.intervalSeconds]: [record, ...(prev[res.intervalSeconds] || []).slice(0, 49)] }));

        const me = sessionRef.current?.userId;
        if (me && res.userBalances?.[me] !== undefined) {
          setCurrentUser((u) => (u ? { ...u, balance: res.userBalances![me] } : u));
        }
        const mine = me ? res.userOutcomes?.[me] : undefined;
        if (mine) {
          const won = mine.outcome === 'won';
          if (won) {
            soundEffects.win();
            rainConfetti();
          } else {
            soundEffects.loss();
          }
          setResult({
            key: `${res.roundId}-${Date.now()}`,
            outcome: won ? 'won' : 'lost',
            digit: res.winningDigit,
            period: periodOf(record),
            interval: res.intervalSeconds,
            amount: won ? mine.winAmount : mine.lossAmount,
            pick: mine.choice,
          });
        }

        // Same rule the engine settles with: size bets on the winning side pay the round multiplier
        setUserBets((prev) =>
          prev.map((b) => {
            if (b.round_id !== res.roundId || b.status !== 'pending') return b;
            const payout = Number((b.amount * payoutMultiplier(b.choice, res.winningDigit)).toFixed(2));
            return { ...b, status: payout > 0 ? 'won' : 'lost', payout };
          })
        );
      });
    });

    return () => {
      cancelled = true;
      active?.disconnect();
    };
  }, [bindAccount, notify]);

  // Bind (or unbind) the game account whenever the session changes
  useEffect(() => {
    if (session) bindAccount(socketRef.current, session);
    else {
      setCurrentUser(null);
      setUserBets([]);
    }
  }, [session, bindAccount]);

  /* ---------------- live table */
  // Clock mode: poll /api/live while the game or admin page is open and visible
  const watching = route === 'wingo' || route === 'admin';
  useEffect(() => {
    if (!clockMode || !watching) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // One request at a time: a refresh asked for mid-request runs right after it instead
    let inflight = false;
    let again = false;
    const run = async () => {
      if (inflight) {
        again = true;
        return;
      }
      inflight = true;
      clearTimeout(timer);
      if (document.visibilityState === 'visible') {
        try {
          if (route === 'admin') {
            const data = await liveApi.admin(activeInterval, storedAdminKey());
            if (!stopped) {
              setLiveAdmin(data);
              setPolledBoard(data.board);
            }
          } else {
            const board = await liveApi.board(activeInterval, sessionRef.current?.userId);
            if (!stopped) setPolledBoard(board);
          }
        } catch {
          /* keep the last board; try again next tick */
        }
      }
      inflight = false;
      if (stopped) return;
      if (again) {
        again = false;
        run();
      } else timer = setTimeout(run, LIVE_POLL_MS);
    };
    pollNow.current = run;
    setPolledBoard((b) => (b?.interval === activeInterval ? b : null));
    run();
    const onVisible = () => document.visibilityState === 'visible' && run();
    document.addEventListener('visibilitychange', onVisible);
    const stopLiveBus = onLiveChange(() => {
      if (document.visibilityState === 'visible') run();
    });
    return () => {
      stopped = true;
      clearTimeout(timer);
      pollNow.current = () => {};
      document.removeEventListener('visibilitychange', onVisible);
      stopLiveBus();
    };
  }, [clockMode, watching, route, activeInterval]);

  // Socket mode: build the same board from the server's live bet broadcasts
  const socketBoard = useMemo<LiveBoard | null>(() => {
    if (clockMode) return null;
    const mine = liveBets.filter((b) => b.intervalSeconds === activeInterval);
    return {
      interval: activeInterval,
      roundId: rounds[activeInterval]?.id ?? '',
      online: stats.activePlayers,
      bets: mine.map((b) => ({ id: b.id, name: maskName(b.username), choice: b.choice, amount: b.amount, at: b.at })),
      totals: summarize(mine.map((b) => ({ userId: b.username, choice: b.choice, amount: b.amount }))),
      last: null,
    };
  }, [clockMode, liveBets, activeInterval, rounds, stats.activePlayers]);

  const liveBoard = clockMode ? (polledBoard?.interval === activeInterval ? polledBoard : null) : socketBoard;

  // Clock mode has no game server, so the admin figures come from the shared live table
  const adminView = useMemo(() => {
    const round = rounds[activeInterval];
    if (!clockMode || !liveAdmin || liveAdmin.board.interval !== activeInterval) {
      return { round, stats, feed: liveFeed[activeInterval], audit };
    }
    const { board, liability } = liveAdmin;
    const lowerRisk: Choice = liability.liabilityBig <= liability.liabilitySmall ? 'BIG' : 'SMALL';
    return {
      round: round && { ...round, total_big_pool: board.totals.big, total_small_pool: board.totals.small },
      stats: {
        totalVolume: liveAdmin.stats.totalVolume,
        netAdminProfit: liveAdmin.stats.netProfit,
        dailyHouseProfit: (liveAdmin.stats as any)?.dailyProfit ?? liveAdmin.stats.netProfit,
        monthlyHouseProfit: (liveAdmin.stats as any)?.monthlyProfit ?? liveAdmin.stats.netProfit,
        liveBoardRunningProfit: (liveAdmin.stats as any)?.liveBoardRunningProfit ?? Math.max(0, liveAdmin.suggestion?.expectedProfit ?? 0),
        activePlayers: board.online,
        currentOpenLiability: Math.max(liability.liabilityBig, liability.liabilitySmall),
        rolling12h: liveAdmin.rolling12h,
      },
      feed: {
        intervalSeconds: activeInterval,
        currentRoundPool: liability.pool,
        liabilityBig: liability.liabilityBig,
        liabilitySmall: liability.liabilitySmall,
        projectedAdminProfitIfBig: liability.projectedIfBig,
        projectedAdminProfitIfSmall: liability.projectedIfSmall,
        autoSelectedWinner: lowerRisk,
      },
      audit: liveAdmin.audit.map(
        (r): Round => ({
          id: r.roundId,
          interval_seconds: r.interval,
          status: 'settled',
          // The ledger shows big + small as the round's pool, so colour and number stakes go on the small side
          total_big_pool: r.big,
          total_small_pool: Math.round((r.pool - r.big) * 100) / 100,
          winning_choice: r.digit >= 5 ? 'BIG' : 'SMALL',
          winning_digit: r.digit,
          winning_multiplier: FIXED_ODDS.SIZE,
          house_profit: r.profit,
          settled_by: r.settledBy ?? 'algorithm',
          starts_at: new Date(r.startMs).toISOString(),
          ends_at: new Date(r.startMs + r.interval * 1000).toISOString(),
          remaining_seconds: 0,
          multiplier_big: FIXED_ODDS.SIZE,
          multiplier_small: FIXED_ODDS.SIZE,
        })
      ),
    };
  }, [clockMode, liveAdmin, rounds, activeInterval, stats, liveFeed, audit]);

  /* ---------------- referrals */
  // Register this account with the referral service (once), then move any bonus waiting there
  // into the wallet: the new player's welcome bonus, or an inviter's bonus for friends who joined.
  const referralBusy = useRef(false);
  const syncReferral = useCallback(async () => {
    const s = sessionRef.current;
    const socket = socketRef.current;
    const account = s && getAccount(s.userId);
    const link = s && getAccountReferral(s.userId);
    if (!s || !socket || !account || !link || referralBusy.current) return;
    referralBusy.current = true;
    setReferral((r) => ({ ...r, loading: true }));
    const creds = { userId: s.userId, secret: link.secret };
    try {
      if (!link.joined) {
        try {
          const p = await referralApi.join({ ...creds, username: account.username, contact: maskedContact(account), inviteCode: link.invitedWith });
          updateAccountReferral(s.userId, { joined: true, code: p.code });
        } catch (err) {
          // The code was checked at sign-up; if it's gone since, join without it rather than never
          if (err instanceof ReferralError && err.status === 404 && link.invitedWith) {
            updateAccountReferral(s.userId, { invitedWith: undefined });
            const p = await referralApi.join({ ...creds, username: account.username, contact: maskedContact(account) });
            updateAccountReferral(s.userId, { joined: true, code: p.code });
          } else throw err;
        }
      }
      // The bonus is already in the server wallet; `amount` only says there's news to announce
      const { amount, profile } = await referralApi.claim(creds);
      if (amount > 0) syncWalletRef.current();
      if (sessionRef.current?.userId !== s.userId) return;
      setReferral({ profile, error: null, loading: false });
      if (amount > 0) {
        soundEffects.win();
        notify('success', `Referral bonus: ${money(amount)} added to your wallet`);
      }
    } catch (err) {
      if (sessionRef.current?.userId === s.userId) {
        const message =
          err instanceof ReferralError && err.status === 503
            ? 'Invite codes are being set up. Please check back soon.'
            : err instanceof Error
              ? err.message
              : 'Referral service unavailable';
        setReferral((r) => ({ ...r, loading: false, error: message }));
      }
    } finally {
      referralBusy.current = false;
    }
  }, [notify]);

  // Once the wallet is loaded, and then every minute so inviters see new friends' bonuses arrive
  const walletReady = !!currentUser && currentUser.id === session?.userId;
  useEffect(() => {
    if (!walletReady) return;
    syncReferral();
    const t = setInterval(syncReferral, 60_000);
    const onVisible = () => document.visibilityState === 'visible' && syncReferral();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [walletReady, syncReferral]);

  useEffect(() => {
    if (!session) {
      setReferral({ profile: null, error: null, loading: false });
      setDeposits(null);
    }
  }, [session]);

  /* ---------------- deposits */
  // Approved deposits wait on the server until this device claims them into the wallet
  const depositBusy = useRef(false);
  const syncDeposits = useCallback(async () => {
    const s = sessionRef.current;
    const socket = socketRef.current;
    const link = s && getAccountReferral(s.userId);
    if (!s || !socket || !link || depositBusy.current) return;
    depositBusy.current = true;
    try {
      // Approval already credited the server wallet; `amount` only says there's news to announce
      const { amount, ...mine } = await depositApi.claim({ userId: s.userId, secret: link.secret });
      if (amount > 0) syncWalletRef.current();
      if (sessionRef.current?.userId !== s.userId) return;
      setDeposits(mine);
      if (amount > 0) {
        soundEffects.win();
        notify('success', `Deposit approved: ${money(amount)} added to your wallet`);
      }
    } catch {
      /* deposits not open yet or offline: try again on the next tick */
    } finally {
      depositBusy.current = false;
    }
  }, [notify]);

  // Check sooner while a deposit is waiting for review, or a withdrawal offer is running
  const depositWaiting = !!deposits?.requests.some((r) => r.status === 'pending') || (!!deposits?.task && !deposits.task.done);
  // A withdrawal offer just completed: its bonus is already in the server wallet
  const offerDone = !!deposits?.task?.done;
  useEffect(() => {
    if (offerDone) syncWalletRef.current();
  }, [offerDone]);
  useEffect(() => {
    if (!walletReady) return;
    syncDeposits();
    const t = setInterval(syncDeposits, depositWaiting ? 15_000 : 60_000);
    const onVisible = () => document.visibilityState === 'visible' && syncDeposits();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [walletReady, depositWaiting, syncDeposits]);

  // Instantly sync deposits and balance whenever an admin reviews a request or another tab updates
  useEffect(() => {
    return onRequestChange((ev) => {
      const s = sessionRef.current;
      if (!s) return;
      if (ev.userId && ev.userId !== s.userId) return;
      syncDeposits();
      syncWalletRef.current();
    });
  }, [syncDeposits]);

  /* ---------------- server wallet */
  // The balance lives on the server (api/_wallet.ts); the game engine on this device mirrors it
  const [accountStatus, setAccountStatus] = useState<{ status: UserStatus; reason: string }>({ status: 'active', reason: '' });
  const applyBalance = useCallback((userId: string, balance: number) => {
    socketRef.current?.emit('SET_BALANCE', { userId, balance });
  }, []);
  const walletBusy = useRef(false);
  const syncWallet = useCallback(async () => {
    const s = sessionRef.current;
    const link = s && getAccountReferral(s.userId);
    if (!s || !link || walletBusy.current) return;
    walletBusy.current = true;
    try {
      const w = await accountApi.wallet({ userId: s.userId, secret: link.secret });
      if (sessionRef.current?.userId !== s.userId) return;
      applyBalance(s.userId, w.balance);
      setAccountStatus((prev) => {
        if (w.status === 'blocked' && prev.status !== 'blocked') notify('error', 'Your account is suspended. Please contact customer service.');
        return { status: w.status, reason: w.blockReason };
      });
    } catch {
      /* offline or not open yet: try again on the next tick */
    } finally {
      walletBusy.current = false;
    }
  }, [applyBalance, notify]);
  const syncWalletRef = useRef(syncWallet);
  syncWalletRef.current = syncWallet;

  /** Tell the server who's here (for the admin's activity log) and pick up the balance. */
  const pingAccount = useCallback(
    async (s: Session, event?: 'login' | 'register' | 'open') => {
      const account = getAccount(s.userId);
      const link = getAccountReferral(s.userId);
      if (!account || !link) return;
      try {
        const r = await accountApi.ping({ userId: s.userId, secret: link.secret, username: s.username, contact: maskedContact(account), event });
        if (sessionRef.current?.userId === s.userId) {
          applyBalance(s.userId, r.balance);
          setAccountStatus({ status: r.status, reason: r.blockReason });
        }
      } catch {
        /* the activity log can miss a visit */
      }
    },
    [applyBalance]
  );

  useEffect(() => {
    if (!walletReady || !session) return;
    pingAccount(session, pendingEvent.current ?? 'open');
    pendingEvent.current = undefined;
    syncWallet();
    const t = setInterval(syncWallet, 30_000);
    const onVisible = () => document.visibilityState === 'visible' && syncWallet();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [walletReady, session, pingAccount, syncWallet]);

  // Opening the game or the account page shows the latest balance (e.g. a deposit just approved)
  useEffect(() => {
    if (walletReady && (route === 'wingo' || route === 'account')) syncWallet();
  }, [route, walletReady, syncWallet]);

  const requireLogin = (target: Route) => {
    if (sessionRef.current) go(target);
    else go('login', target);
  };
  const play = () => requireLogin('wingo');

  const openDeposit = () => {
    if (!sessionRef.current) {
      notify('info', 'Please sign in to make a deposit');
      go('login', route === 'wingo' ? 'wingo' : 'account');
    } else {
      setDepositOpen(true);
    }
  };

  const openWithdraw = () => {
    if (!sessionRef.current) {
      notify('info', 'Please sign in to request a withdrawal');
      go('login', route === 'wingo' ? 'wingo' : 'account');
    } else {
      setWithdrawOpen(true);
    }
  };

  const placeBet = (pick: BetPick, amount: number) => {
    const socket = socketRef.current;
    const round = rounds[activeInterval];
    if (!socket || !session || !currentUser) return;
    if (amount > currentUser.balance) return notify('error', 'Not enough balance. Deposit to keep playing.');
    if ((timers[activeInterval] ?? 0) <= 5) return notify('error', 'Betting is closed for this period');

    // Anti-Hedging: Max 2 categories per round
    const activeRoundBets = userBets.filter((b) => b.round_id === round?.id || b.status === 'pending');
    const usedCategories = new Set(activeRoundBets.map((b) => getBetCategory(b.choice)));
    const targetCategory = getBetCategory(pick);
    if (!usedCategories.has(targetCategory) && usedCategories.size >= MAX_BET_CATEGORIES_PER_ROUND) {
      soundEffects.lockWarning();
      return notify('error', 'Max 2 bet categories allowed per round (e.g. Size + Color). Cross-hedging across all 3 is restricted.');
    }

    soundEffects.chip();
    const emit = (betId?: string) =>
      socket.emit('PLACE_BET', { userId: session.userId, intervalSeconds: activeInterval, roundId: round?.id, choice: pick, amount, betId });
    if (!clockModeRef.current || !round) return emit();

    // Shown at once (stake taken from the on-screen balance), then sent to the server, which owns the
    // wallet and enforces pauses and limits. If the server refuses it, the bet is taken back.
    const link = getAccountReferral(session.userId);
    if (!link) return notify('error', 'Please log in again');
    const betId = globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
    const interval = activeInterval;
    emit(betId);
    liveApi
      .bet({ id: betId, userId: session.userId, secret: link.secret, username: session.username, interval, roundId: round.id, choice: pick, amount })
      .then((r) => {
        applyBalance(session.userId, r.balance);
        broadcastLiveChange({ action: 'bet', interval });
        pollNow.current();
      })
      .catch((err: Error & { status?: number }) => {
        socket.emit('DROP_BET', { betId });
        setUserBets((prev) => prev.filter((b) => b.id !== betId));
        soundEffects.lockWarning();
        notify('error', err.status && err.status < 500 ? err.message : "Can't reach the game server. Your bet wasn't placed.");
        syncWallet();
      });
  };

  const refresh = () => {
    bindAccount(socketRef.current, sessionRef.current);
    syncWallet();
  };

  const onAuthed = (s: Session, isNew: boolean) => {
    if (isNew) pendingRef.clear();
    pendingEvent.current = isNew ? 'register' : 'login';
    setSession(s);
    bindAccount(socketRef.current, s);
    notify('success', isNew ? `Welcome to Apex, ${s.username}!` : `Welcome back, ${s.username}`);
    go(next && next !== 'login' && next !== 'register' ? next : 'home');
  };

  const doLogout = () => {
    logout();
    setSession(null);
    notify('info', 'You have been logged out');
    go('home');
  };

  const account = session ? getAccount(session.userId) : null;
  const depositPlayer = (s: Session) => {
    const link = getAccountReferral(s.userId);
    return link ? { userId: s.userId, secret: link.secret, username: s.username } : null;
  };
  const navTab: NavTab | null = route === 'home' || route === 'activity' || route === 'promotion' || route === 'account' ? (route as NavTab) : null;
  const recent30 = (history[30] || []).map((r) => r.winning_digit ?? 0);

  /* ---------------- unified staff & agent login portal */
  if (route === 'portal') return <UnifiedControlLogin onBack={() => go('home')} />;

  /* ---------------- agent panel */
  if (route === 'agent') return <AgentApp />;

  /* ---------------- admin console */
  if (route === 'admin') {
    const handleForceOutcome = async (payload: {
      intervalSeconds: IntervalSeconds;
      choice?: Choice | 'GREEN' | 'RED' | 'VIOLET' | null;
      digit?: number | null;
      color?: 'GREEN' | 'RED' | 'VIOLET' | null;
      clear?: boolean;
    }) => {
      if (clockMode) {
        const optimisticOverride = payload.clear
          ? null
          : {
              choice: payload.choice ?? null,
              digit: typeof payload.digit === 'number' ? payload.digit : null,
              color: payload.color ?? null,
            };
        setLiveAdmin((prev) =>
          prev && prev.board.interval === payload.intervalSeconds
            ? { ...prev, override: optimisticOverride }
            : prev
        );
        try {
          await liveApi.override(
            {
              interval: payload.intervalSeconds,
              choice: payload.choice,
              digit: payload.digit,
              color: payload.color,
              clear: payload.clear,
            },
            storedAdminKey()
          );
          broadcastLiveChange({ action: 'override', interval: payload.intervalSeconds });
          pollNow.current();
        } catch (err) {
          console.error('Failed to set override in clock mode:', err);
          pollNow.current();
        }
      } else {
        socketRef.current?.emit('ADMIN_FORCE_OUTCOME', payload);
        setSettings((s) => ({
          ...s,
          manualOverrideChoice: {
            ...s.manualOverrideChoice,
            [payload.intervalSeconds]: payload.clear ? null : (payload.choice ?? payload.color ?? null),
          },
          manualOverrideDigit: {
            ...(s.manualOverrideDigit || { 30: null, 60: null, 180: null, 300: null }),
            [payload.intervalSeconds]: payload.clear ? null : (typeof payload.digit === 'number' ? payload.digit : null),
          },
        }));
      }
    };

    const activeOverride = clockMode
      ? (liveAdmin?.override ?? null)
      : (settings.manualOverrideDigit?.[activeInterval] !== null && settings.manualOverrideDigit?.[activeInterval] !== undefined
        ? { choice: null, digit: settings.manualOverrideDigit[activeInterval] }
        : settings.manualOverrideChoice?.[activeInterval]
        ? { choice: settings.manualOverrideChoice[activeInterval], digit: null }
        : null);

    return (
      <MotionConfig reducedMotion="user">
        <AdminApp
          onBack={() => go('home')}
          game={
            <div className="space-y-4">
              {clockMode && liveAdmin?.storageProblem && (
                <p className="flex items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-950/40 p-3 text-sm text-amber-200">
                  <span aria-hidden>⚠️</span> {liveAdmin.storageProblem}
                </p>
              )}
              <AdminDashboard
                activeInterval={activeInterval}
                onSelectInterval={setActiveInterval}
                currentRound={adminView.round}
                settings={clockMode && liveAdmin?.houseRisk ? { ...settings, houseRisk: liveAdmin.houseRisk } : settings}
                stats={adminView.stats}
                liveFeed={adminView.feed}
                liveBoard={liveBoard}
                previousRound={(() => {
                  if (clockMode && liveAdmin?.previousRound && liveAdmin.previousRound.interval === activeInterval) {
                    return liveAdmin.previousRound;
                  }
                  const prev = history[activeInterval]?.[0] ?? adminView.audit[0];
                  if (!prev || prev.winning_digit === null || prev.winning_digit === undefined) return null;
                  const digit = prev.winning_digit;
                  return {
                    roundId: prev.id,
                    interval: prev.interval_seconds,
                    startMs: Date.parse(prev.starts_at) || Date.now(),
                    digit,
                    side: digit >= 5 ? 'BIG' : 'SMALL',
                    colors: colorsOf(digit),
                    settledBy: prev.settled_by === 'admin_override' ? 'admin_override' : 'algorithm',
                    pool: (prev.total_big_pool || 0) + (prev.total_small_pool || 0),
                    paidOut: 0,
                    winners: 0,
                  } satisfies PreviousRoundResult;
                })()}
                roundsAudit={adminView.audit}
                activeOverride={activeOverride}
                onUpdateSettings={async (s) => {
                  if (clockMode) {
                    if (s.houseRisk) {
                      setLiveAdmin((a) => (a ? { ...a, houseRisk: { ...a.houseRisk, ...s.houseRisk } as any } : a));
                      setSettings((prev) => ({ ...prev, houseRisk: { ...prev.houseRisk, ...s.houseRisk } as any }));
                    }
                    try {
                      await liveApi.settings({ ...s, interval: activeInterval }, storedAdminKey());
                      broadcastLiveChange({ action: 'settings', interval: activeInterval });
                      pollNow.current();
                    } catch (err) {
                      console.error('Failed to update settings in clock mode:', err);
                      pollNow.current();
                    }
                  } else {
                    socketRef.current?.emit('ADMIN_UPDATE_SETTINGS', { ...s, activeInterval });
                  }
                }}
                onTogglePause={async () => {
                  if (clockMode) {
                    const nextPaused = !liveAdmin?.settings?.paused?.[activeInterval];
                    setLiveAdmin((a) =>
                      a
                        ? {
                            ...a,
                            settings: { ...a.settings, paused: { ...a.settings.paused, [activeInterval]: nextPaused } },
                            board: { ...a.board, table: a.board.table ? { ...a.board.table, paused: nextPaused } : { paused: nextPaused, maxStake: null } },
                          }
                        : a
                    );
                    try {
                      const next = await liveApi.settings({ interval: activeInterval, paused: nextPaused }, storedAdminKey());
                      setLiveAdmin((a) => (a ? { ...a, settings: next } : a));
                      broadcastLiveChange({ action: 'settings', interval: activeInterval });
                      pollNow.current();
                    } catch (err) {
                      console.error('Failed to toggle pause in clock mode:', err);
                      pollNow.current();
                    }
                  } else {
                    socketRef.current?.emit('ADMIN_TOGGLE_PAUSE', { intervalSeconds: activeInterval });
                  }
                }}
                onForceOutcome={handleForceOutcome}
                sharedTable={
                  clockMode
                    ? {
                        settings: liveAdmin?.settings ?? null,
                        storageProblem: liveAdmin?.storageProblem ?? null,
                        onUpdate: async (patch) => {
                          setLiveAdmin((a) => {
                            if (!a) return a;
                            const nextPaused =
                              typeof patch.paused === 'boolean' && patch.interval
                                ? { ...a.settings.paused, [patch.interval]: patch.paused }
                                : a.settings.paused;
                            return {
                              ...a,
                              settings: {
                                ...a.settings,
                                paused: nextPaused,
                                maxStake: 'maxStake' in patch ? (patch.maxStake ?? null) : a.settings.maxStake,
                                payoutCap: 'payoutCap' in patch ? (patch.payoutCap ?? null) : a.settings.payoutCap,
                              },
                            };
                          });
                          try {
                            const next = await liveApi.settings(patch, storedAdminKey());
                            setLiveAdmin((a) => (a ? { ...a, settings: next } : a));
                            broadcastLiveChange({ action: 'settings', interval: patch.interval ?? activeInterval });
                            pollNow.current();
                            return null;
                          } catch (err) {
                            pollNow.current();
                            return err instanceof Error ? err.message : 'Could not save';
                          }
                        },
                      }
                    : undefined
                }
              />
            </div>
          }
        />
      </MotionConfig>
    );
  }

  /* ---------------- phone-width app */
  return (
    <MotionConfig reducedMotion="user">
    <div className="relative mx-auto min-h-screen max-w-[480px] bg-page/80 shadow-[0_0_80px_-20px_rgb(127_51_240/0.6)]">
      {!connected && (
        <div className="fixed inset-x-0 top-0 z-[70] mx-auto max-w-[480px] bg-black py-1 text-center text-xs font-semibold text-white">
          Connecting to the tables…
        </div>
      )}

      {route === 'home' && (
        <div className="pb-24">
          <HomePage
            nextDrawSeconds={timers[30] ?? 30}
            recentDigits={recent30}
            notice={NOTICE}
            onPlay={play}
            onSoon={setSoonItem}
            onNoticeDetail={() => setNoticeOpen(true)}
            onSupport={() => setSupportOpen(true)}
            onInstallHelp={() => setInstallHelpOpen(true)}
          />
        </div>
      )}

      {(route === 'login' || route === 'register') && (
        <AuthPage
          mode={route}
          onSwitchMode={(m) => go(m, next)}
          onBack={() => (window.history.length > 1 ? window.history.back() : go('home'))}
          onAuthed={onAuthed}
          onForgot={() => setForgotOpen(true)}
          initialInvite={pendingRef.get() || domainRef}
        />
      )}

      {route === 'wingo' && session && (
        <WinGoPage
          balance={currentUser?.balance ?? 0}
          intervals={INTERVALS}
          activeInterval={activeInterval}
          intervalTimers={timers}
          round={rounds[activeInterval]}
          history={history[activeInterval] || []}
          myBets={userBets}
          live={liveBoard}
          notice={NOTICE}
          onSelectInterval={(s) => {
            soundEffects.click();
            setActiveInterval(s);
          }}
          onPlaceBet={placeBet}
          onBack={() => go('home')}
          onDeposit={openDeposit}
          onWithdraw={openWithdraw}
          onRefresh={refresh}
          onSupport={() => setSupportOpen(true)}
          onNoticeDetail={() => setNoticeOpen(true)}
        />
      )}

      {route === 'account' && session && account && (
        <AccountPage
          account={account}
          balance={currentUser?.balance ?? 0}
          bets={userBets}
          onDeposit={openDeposit}
          onWithdraw={openWithdraw}
          onRefresh={refresh}
          onPlay={play}
          onBetHistory={play}
          onSupport={() => setSupportOpen(true)}
          onLogout={doLogout}
          onCopied={() => notify('success', 'UID copied')}
          onInvite={() => go('invite')}
          inviteHint={referral.profile ? `${referral.profile.invitees.length} joined` : undefined}
        />
      )}

      {(route === 'activity' || route === 'promotion') && (
        <PromoPage
          kind={route}
          onPlay={play}
          onInvite={() => requireLogin('invite')}
          offers={{
            player: session ? depositPlayer(session) : null,
            onLogin: () => go('login', 'promotion'),
            onDeposit: openDeposit,
            onClaimed: (amount, title, balance) => {
              if (session) applyBalance(session.userId, balance);
              soundEffects.win();
              notify('success', `${title}: ${money(amount)} added to your wallet`);
            },
            onError: (message) => notify('error', message),
          }}
        />
      )}

      {route === 'invite' && session && (
        <InvitePage
          {...referral}
          onRefresh={syncReferral}
          onBack={() => (window.history.length > 1 ? window.history.back() : go('account'))}
          onCopied={(what) => notify('success', `${what} copied`)}
        />
      )}

      {navTab && (
        <BottomNav
          active={navTab}
          onPlay={play}
          onNavigate={(t) => (t === 'account' ? requireLogin('account') : go(t))}
        />
      )}

      {/* Sheets */}
      <DepositSheet
        open={depositOpen}
        onClose={() => setDepositOpen(false)}
        balance={currentUser?.balance ?? 0}
        player={session && depositPlayer(session)}
        mine={deposits}
        onMine={setDeposits}
        onNotify={notify}
      />
      <WithdrawSheet
        open={withdrawOpen}
        onClose={() => setWithdrawOpen(false)}
        balance={currentUser?.balance ?? 0}
        player={session && depositPlayer(session)}
        mine={deposits}
        onMine={setDeposits}
        onRequested={(balance) => session && applyBalance(session.userId, balance)}
        onNotify={notify}
      />
      {session && (
        <WithdrawOfferPopup
          task={deposits?.task}
          showPill={!!navTab}
          onPlay={play}
          onDetails={openWithdraw}
        />
      )}
      {accountStatus.status === 'blocked' && session && (
        <div role="alert" className="fixed inset-x-0 top-0 z-[75] mx-auto max-w-[480px] bg-red-600 px-4 py-2 text-center text-sm font-semibold text-white">
          Your account is suspended{accountStatus.reason ? `: ${accountStatus.reason}` : ''}. Please contact customer service.
        </div>
      )}
      <SupportChat
        open={supportOpen}
        onClose={() => setSupportOpen(false)}
        player={session && depositPlayer(session)}
        onAction={(a) => {
          setSupportOpen(false);
          if (a === 'deposit') openDeposit();
          else if (a === 'withdraw') openWithdraw();
          else if (a === 'play') play();
          else if (a === 'invite') requireLogin('invite');
          else if (a === 'offers') go('promotion');
          else if (a === 'login') go('login', route === 'login' || route === 'register' ? undefined : route);
          else if (a === 'register') go('register');
          else if (a === 'install') setInstallHelpOpen(true);
        }}
      />
      <InfoSheet open={noticeOpen} onClose={() => setNoticeOpen(false)} title="Announcement" icon={<Megaphone className="h-8 w-8" />}>
        <p className="text-left">{NOTICE.split(' · ').map((line) => (
          <span key={line} className="mb-1 block">• {line}</span>
        ))}</p>
      </InfoSheet>
      <InfoSheet open={installHelpOpen} onClose={() => setInstallHelpOpen(false)} title="Add Apex to your home screen" icon={<Download className="h-8 w-8" />}>
        Open your browser menu and choose <b>Add to Home screen</b> (or <b>Install app</b>). Apex then opens full screen like an app.
      </InfoSheet>
      <InfoSheet open={forgotOpen} onClose={() => setForgotOpen(false)} title="Forgot password" icon={<KeyRound className="h-8 w-8" />}>
        Accounts are stored on this device, so a password can't be reset by email yet. If you can't remember it, register a new account.
      </InfoSheet>
      <SoonSheet
        item={soonItem}
        onClose={() => setSoonItem(null)}
        onPlay={() => {
          setSoonItem(null);
          play();
        }}
        onNotified={(name) => notify('success', `We'll remind you when ${name} opens`)}
      />

      <ResultDialog data={result} onClose={() => setResult(null)} />
      <Toast note={note} />
    </div>
    </MotionConfig>
  );
}
