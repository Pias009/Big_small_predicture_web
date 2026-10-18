import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import confetti from 'canvas-confetti';
import { MotionConfig } from 'motion/react';
import { Download, Headset, KeyRound, Megaphone, ArrowUpFromLine } from 'lucide-react';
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
import { AffiliatePanel } from './components/AffiliatePanel';
import { connectGame, LocalSocket, type GameSocket } from './engine/localSocket';
import { liveApi, storedAdminKey, type LiveAdminData } from './live/client';
import { maskName, summarize, type LiveBoard } from './live/board';
import { FIXED_ODDS, payoutMultiplier, periodOf, pickLabel } from './engine/wingo';
import { getAccount, getAccountReferral, getSession, logout, maskedContact, updateAccountReferral, type Session } from './auth/auth';
import { pendingRef, referralApi, ReferralError, type ReferralProfile } from './referral/client';
import { soundEffects } from './utils/audio';
import { BottomNav, type NavTab } from './ui/BottomNav';
import { DepositSheet, InfoSheet, SoonSheet, Toast } from './ui/Dialogs';
import { ResultDialog, type ResultData } from './ui/ResultDialog';
import type { GameTile } from './ui/catalog';
import { money } from './ui/format';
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

type Route = 'home' | 'login' | 'register' | 'wingo' | 'account' | 'activity' | 'promotion' | 'invite' | 'admin';
const PROTECTED: Route[] = ['wingo', 'account', 'invite'];

/** How often the live table is refreshed when the game runs without a socket server. */
const LIVE_POLL_MS = 2500;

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
  const next = params.get('next') as Route | null;
  // Invite links (#/register?ref=CODE, or ?ref=CODE before the hash): keep the code until sign-up
  const ref = params.get('ref') || new URLSearchParams(window.location.search).get('ref');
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
    admin: 'admin',
  };
  return { route: map[path] ?? 'home', next: next ?? undefined };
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
    adminMode: 'MAX_PROFIT',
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
        // Share the bet on the live table (in socket mode the server already broadcast it)
        const s = sessionRef.current;
        if (clockModeRef.current && s) {
          liveApi
            .bet({
              id: d.bet.id,
              userId: s.userId,
              username: s.username,
              interval: Number(d.bet.round_id.split('-')[0]) as IntervalSeconds,
              roundId: d.bet.round_id,
              choice: d.bet.choice,
              amount: d.bet.amount,
            })
            .then(() => pollNow.current())
            .catch(() => {});
        }
      });

      socket.on('BET_ERROR', (d: { message: string }) => {
        soundEffects.lockWarning();
        notify('error', d.message);
        bindAccount(socket, sessionRef.current);
      });

      socket.on('ROUND_RESULT', (res: RoundResultPayload) => {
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
    return () => {
      stopped = true;
      clearTimeout(timer);
      pollNow.current = () => {};
      document.removeEventListener('visibilitychange', onVisible);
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
        activePlayers: board.online,
        currentOpenLiability: Math.max(liability.liabilityBig, liability.liabilitySmall),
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
          settled_by: 'algorithm',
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
      const { amount, profile } = await referralApi.claim(creds);
      // Claimed is claimed: credit the wallet even if the player logged out meanwhile
      if (amount > 0) socket.emit('TOP_UP_BALANCE', { userId: s.userId, amount });
      if (sessionRef.current?.userId !== s.userId) return;
      setReferral({ profile, error: null, loading: false });
      if (amount > 0) {
        soundEffects.win();
        notify('success', `Referral bonus: ${money(amount)} added to your wallet`);
      }
    } catch (err) {
      if (sessionRef.current?.userId === s.userId) {
        setReferral((r) => ({ ...r, loading: false, error: err instanceof Error ? err.message : 'Referral service unavailable' }));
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
    if (!session) setReferral({ profile: null, error: null, loading: false });
  }, [session]);

  /* ---------------- actions */
  const requireLogin = (target: Route) => {
    if (sessionRef.current) go(target);
    else go('login', target);
  };
  const play = () => requireLogin('wingo');

  const placeBet = (pick: BetPick, amount: number) => {
    const socket = socketRef.current;
    const round = rounds[activeInterval];
    if (!socket || !session || !currentUser) return;
    if (amount > currentUser.balance) return notify('error', 'Not enough balance. Deposit to keep playing.');
    if ((timers[activeInterval] ?? 0) <= 5) return notify('error', 'Betting is closed for this period');
    soundEffects.chip();
    socket.emit('PLACE_BET', { userId: session.userId, intervalSeconds: activeInterval, roundId: round?.id, choice: pick, amount });
  };

  const deposit = (amount: number) => {
    if (!socketRef.current || !session) return;
    socketRef.current.emit('TOP_UP_BALANCE', { userId: session.userId, amount });
    soundEffects.win();
    notify('success', `${money(amount)} added to your wallet`);
  };

  const refresh = () => bindAccount(socketRef.current, sessionRef.current);

  const onAuthed = (s: Session, isNew: boolean) => {
    if (isNew) pendingRef.clear();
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
  const navTab: NavTab | null = route === 'home' || route === 'activity' || route === 'promotion' || route === 'account' ? (route as NavTab) : null;
  const recent30 = (history[30] || []).map((r) => r.winning_digit ?? 0);

  /* ---------------- admin console (wide layout) */
  if (route === 'admin') {
    return (
      <div className="min-h-screen bg-slate-950 p-4 text-slate-100">
        <div className="mx-auto mb-4 flex max-w-6xl items-center justify-between">
          <button onClick={() => go('home')} className="rounded-xl bg-slate-800 px-4 py-2 text-sm font-semibold">
            ← Back to Apex
          </button>
          <div className="flex gap-1">
            {INTERVALS.map((s) => (
              <button
                key={s}
                onClick={() => setActiveInterval(s)}
                className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${s === activeInterval ? 'bg-amber-500 text-slate-950' : 'bg-slate-800'}`}
              >
                {s}s
              </button>
            ))}
          </div>
        </div>
        <div className="mx-auto max-w-6xl">
          {clockMode && (
            <p className="mb-4 rounded-xl border border-sky-500/30 bg-sky-950/40 p-3 text-sm text-sky-200">
              Live figures come from every player's bets on the shared table. Results are drawn by the server for everyone, so Force win,
              Pause and Settle now only work when the Node game server is running.
              {liveAdmin?.storage === 'memory' && ' Live data is not being saved: connect Upstash Redis to this Vercel project.'}
            </p>
          )}
          <AdminDashboard
            activeInterval={activeInterval}
            currentRound={adminView.round}
            settings={settings}
            stats={adminView.stats}
            liveFeed={adminView.feed}
            roundsAudit={adminView.audit}
            onForceOutcome={(c: Choice | null) => socketRef.current?.emit('ADMIN_FORCE_OUTCOME', { intervalSeconds: activeInterval, forcedChoice: c })}
            onUpdateSettings={(s) => socketRef.current?.emit('ADMIN_UPDATE_SETTINGS', { ...s, activeInterval })}
            onTogglePause={() => socketRef.current?.emit('ADMIN_TOGGLE_PAUSE', { intervalSeconds: activeInterval })}
            onForceSettleNow={() => socketRef.current?.emit('ADMIN_FORCE_SETTLE_NOW', { intervalSeconds: activeInterval })}
          />
          <div className="mt-4 sm:mt-6">
            <AffiliatePanel />
          </div>
        </div>
      </div>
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
          initialInvite={pendingRef.get()}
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
          onDeposit={() => setDepositOpen(true)}
          onWithdraw={() => setWithdrawOpen(true)}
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
          onDeposit={() => setDepositOpen(true)}
          onWithdraw={() => setWithdrawOpen(true)}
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

      {(route === 'activity' || route === 'promotion') && <PromoPage kind={route} onPlay={play} onInvite={() => requireLogin('invite')} />}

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
      <DepositSheet open={depositOpen} onClose={() => setDepositOpen(false)} onDeposit={deposit} balance={currentUser?.balance ?? 0} />
      <InfoSheet open={withdrawOpen} onClose={() => setWithdrawOpen(false)} title="Withdraw" icon={<ArrowUpFromLine className="h-8 w-8" />}>
        Apex runs on test credits, so there is nothing to cash out. Your balance stays in your wallet for play.
      </InfoSheet>
      <InfoSheet open={supportOpen} onClose={() => setSupportOpen(false)} title="Customer service" icon={<Headset className="h-8 w-8" />}>
        Live chat with our support team is coming soon.
      </InfoSheet>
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
