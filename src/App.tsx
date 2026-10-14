import React, { useEffect, useState, useRef } from 'react';
import { io, Socket } from 'socket.io-client';
import confetti from 'canvas-confetti';
import { motion, AnimatePresence } from 'motion/react';
import { CheckCircle2, AlertCircle, Info } from 'lucide-react';
import type {
  Choice,
  IntervalSeconds,
  Round,
  Bet,
  User,
  GameSettings,
  PlatformStats,
  AdminLiveFeedPayload,
  OddsUpdatePayload,
  RoundResultPayload,
  StateSyncPayload,
  LiveFeedBet,
} from './types/game';
import { Header } from './components/Header';
import { RoundHero } from './components/RoundHero';
import { BettingPanel } from './components/BettingPanel';
import { HistoryRibbon } from './components/HistoryRibbon';
import { UserBetsLedger } from './components/UserBetsLedger';
import { RoadmapTrends } from './components/RoadmapTrends';
import { LivePeerBets } from './components/LivePeerBets';
import { AdminDashboard } from './components/AdminDashboard';
import { DepositModal } from './components/DepositModal';
import { RoundDetailModal } from './components/RoundDetailModal';
import { ResultPopup, ResultPopupData } from './components/ResultPopup';
import { MobileTabBar, MobileTab } from './components/MobileTabBar';
import { Lobby } from './components/lobby/Lobby';
import { soundEffects } from './utils/audio';

const INTERVALS: IntervalSeconds[] = [30, 60, 180, 300];

// Hash routes: `#/` is the casino lobby, `#/big-small` is the game table.
type Route = 'lobby' | 'game';
const parseRoute = (): Route => (window.location.hash.replace(/^#\/?/, '') === 'big-small' ? 'game' : 'lobby');

export default function App() {
  const socketRef = useRef<Socket | null>(null);
  const [isConnected, setIsConnected] = useState(false);
  const [activeInterval, setActiveInterval] = useState<IntervalSeconds>(30);
  const [viewMode, setViewMode] = useState<'player' | 'admin'>('player');
  const [mobileTab, setMobileTab] = useState<MobileTab>('arena');
  const [route, setRoute] = useState<Route>(parseRoute);
  // Socket handlers read the route without re-subscribing
  const routeRef = useRef(route);
  routeRef.current = route;

  useEffect(() => {
    const onHashChange = () => {
      setRoute(parseRoute());
      window.scrollTo({ top: 0 });
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const navigate = (to: Route) => {
    window.location.hash = to === 'game' ? '#/big-small' : '#/';
  };
  const [roundResultPopupData, setRoundResultPopupData] = useState<ResultPopupData | null>(null);
  const [balanceDelta, setBalanceDelta] = useState<{ amount: number; type: 'plus' | 'minus'; id: number } | null>(null);
  const [livePeerBets, setLivePeerBets] = useState<LiveFeedBet[]>([]);

  const triggerBalanceDelta = (amount: number, type: 'plus' | 'minus') => {
    if (amount <= 0) return;
    const newId = Date.now();
    setBalanceDelta({ amount, type, id: newId });
    setTimeout(() => {
      setBalanceDelta((prev) => (prev && prev.id === newId ? null : prev));
    }, 2500);
  };

  // Core Data
  const [currentUser, setCurrentUser] = useState<User>({
    id: 'user-1',
    username: 'apex_trader',
    balance: 5000.0,
    role: 'player',
    createdAt: new Date().toISOString(),
  });
  const [usersList, setUsersList] = useState<User[]>([]);
  const [settings, setSettings] = useState<GameSettings>({
    houseCutPercent: 5.0,
    adminMode: 'MAX_PROFIT',
    manualOverrideChoice: { 30: null, 60: null, 180: null, 300: null },
    isPaused: { 30: false, 60: false, 180: false, 300: false },
    marketBotsEnabled: true,
  });
  const [stats, setStats] = useState<PlatformStats>({
    totalVolume: 84520.0,
    netAdminProfit: 7120.5,
    activePlayers: 42,
    currentOpenLiability: 0.0,
  });

  const [rounds, setRounds] = useState<Record<IntervalSeconds, Round>>({} as any);
  const [recentHistory, setRecentHistory] = useState<Record<IntervalSeconds, Round[]>>({
    30: [],
    60: [],
    180: [],
    300: [],
  });
  const [intervalTimers, setIntervalTimers] = useState<Record<IntervalSeconds, number>>({
    30: 30,
    60: 60,
    180: 180,
    300: 300,
  });
  const [userBets, setUserBets] = useState<Bet[]>([]);
  const [allRoundsAudit, setAllRoundsAudit] = useState<Round[]>([]);
  const [liveFeed, setLiveFeed] = useState<Record<IntervalSeconds, AdminLiveFeedPayload>>({} as any);
  const [lastSettledResults, setLastSettledResults] = useState<
    Record<IntervalSeconds, { winningChoice: Choice; winningDigit: number; multiplier: number } | null>
  >({
    30: null,
    60: null,
    180: null,
    300: null,
  });

  // UI Modals & Notifications
  const [isDepositOpen, setIsDepositOpen] = useState(false);
  const [inspectingRound, setInspectingRound] = useState<Round | null>(null);
  const [notification, setNotification] = useState<{
    type: 'success' | 'error' | 'info';
    message: string;
  } | null>(null);

  const notify = (type: 'success' | 'error' | 'info', message: string) => {
    setNotification({ type, message });
    setTimeout(() => {
      setNotification((prev) => (prev?.message === message ? null : prev));
    }, 4000);
  };

  // Socket setup
  useEffect(() => {
    // Initial fetch to populate fast
    fetch('/api/state')
      .then((res) => res.json())
      .then((data: StateSyncPayload) => {
        if (data) {
          setCurrentUser(data.currentUser);
          setUsersList(data.usersList || []);
          setSettings(data.settings);
          setStats(data.stats);
          setRounds(data.rounds);
          setRecentHistory(data.recentHistory);
          setUserBets(data.userBets || []);
          setAllRoundsAudit(data.allRecentRoundsAudit || []);
          if (data.liveFeed) {
            setLiveFeed(data.liveFeed);
          }

          const initialTimers: any = {};
          INTERVALS.forEach((sec) => {
            if (data.rounds[sec]) {
              initialTimers[sec] = data.rounds[sec].remaining_seconds;
            }
          });
          setIntervalTimers((prev) => ({ ...prev, ...initialTimers }));
        }
      })
      .catch((err) => console.error('Initial state fetch error:', err));

    const socket = io();
    socketRef.current = socket;

    socket.on('connect', () => {
      setIsConnected(true);
    });

    socket.on('disconnect', () => {
      setIsConnected(false);
    });

    // STATE_SYNC
    socket.on('STATE_SYNC', (data: StateSyncPayload) => {
      setCurrentUser(data.currentUser);
      setUsersList(data.usersList || []);
      setSettings(data.settings);
      setStats(data.stats);
      setRounds(data.rounds);
      setRecentHistory(data.recentHistory);
      setUserBets(data.userBets || []);
      setAllRoundsAudit(data.allRecentRoundsAudit || []);
      if (data.liveFeed) {
        setLiveFeed(data.liveFeed);
      }
    });

    // TIMER_TICK
    socket.on('TIMER_TICK', (payload: { roundId: string; intervalSeconds: IntervalSeconds; remainingSeconds: number; status: string }) => {
      setIntervalTimers((prev) => ({
        ...prev,
        [payload.intervalSeconds]: payload.remainingSeconds,
      }));

      setRounds((prev) => {
        const existing = prev[payload.intervalSeconds];
        if (!existing) return prev;
        return {
          ...prev,
          [payload.intervalSeconds]: {
            ...existing,
            id: payload.roundId,
            remaining_seconds: payload.remainingSeconds,
            status: payload.status as any,
          },
        };
      });

      // SFX for freeze window warning (closes before 5s)
      if (payload.remainingSeconds === 5 && payload.intervalSeconds === activeInterval && routeRef.current === 'game') {
        soundEffects.lockWarning();
      }
    });

    // NEW_ROUND (Immediate rollover)
    socket.on('NEW_ROUND', (newRound: Round) => {
      setRounds((prev) => ({
        ...prev,
        [newRound.interval_seconds]: newRound,
      }));
      setIntervalTimers((prev) => ({
        ...prev,
        [newRound.interval_seconds]: newRound.remaining_seconds,
      }));
    });

    // ODDS_UPDATE
    socket.on('ODDS_UPDATE', (payload: OddsUpdatePayload) => {
      setRounds((prev) => {
        const existing = prev[payload.intervalSeconds];
        if (!existing) return prev;
        return {
          ...prev,
          [payload.intervalSeconds]: {
            ...existing,
            total_big_pool: payload.totalBig,
            total_small_pool: payload.totalSmall,
            multiplier_big: payload.multiplierBig,
            multiplier_small: payload.multiplierSmall,
          },
        };
      });
    });

    // ADMIN_LIVE_FEED
    socket.on('ADMIN_LIVE_FEED', (payload: AdminLiveFeedPayload) => {
      setLiveFeed((prev) => ({
        ...prev,
        [payload.intervalSeconds]: payload,
      }));
    });

    // SETTINGS_UPDATED
    socket.on('SETTINGS_UPDATED', (newSettings: GameSettings) => {
      setSettings(newSettings);
    });

    // USER_UPDATED
    socket.on('USER_UPDATED', (updatedUser: User) => {
      setCurrentUser((prev) => (prev.id === updatedUser.id ? updatedUser : prev));
      setUsersList((prev) => prev.map((u) => (u.id === updatedUser.id ? updatedUser : u)));
    });

    // LIVE_PEER_BET
    socket.on('LIVE_PEER_BET', (peerBet: LiveFeedBet) => {
      setLivePeerBets((prev) => [peerBet, ...prev.slice(0, 25)]);
    });

    // BET_CONFIRMED
    socket.on('BET_CONFIRMED', (data: { bet: Bet; updatedBalance: number }) => {
      setUserBets((prev) => [data.bet, ...prev]);
      setCurrentUser((prev) => ({ ...prev, balance: data.updatedBalance }));
      notify('success', `Bet accepted: $${data.bet.amount} on ${data.bet.choice === 'BIG' ? 'Big' : 'Small'}`);
    });

    // BET_ERROR
    socket.on('BET_ERROR', (data: { message: string }) => {
      soundEffects.lockWarning();
      notify('error', data.message);
      // Re-sync authoritative balance from server if bet was rejected
      fetch(`/api/state?userId=${currentUser.id}`)
        .then((res) => res.json())
        .then((state) => {
          if (state?.currentUser) {
            setCurrentUser(state.currentUser);
          }
        })
        .catch(() => {});
    });

    // ROUND_RESULT
    socket.on('ROUND_RESULT', (result: RoundResultPayload) => {
      setLastSettledResults((prev) => ({
        ...prev,
        [result.intervalSeconds]: {
          winningChoice: result.winningChoice,
          winningDigit: result.winningDigit,
          multiplier: result.multiplier,
        },
      }));

      // Update recent history
      setRecentHistory((prev) => {
        const currentList = prev[result.intervalSeconds] || [];
        const newRoundRecord: Round = {
          id: result.roundId,
          interval_seconds: result.intervalSeconds,
          status: 'settled',
          total_big_pool: result.totalBig,
          total_small_pool: result.totalSmall,
          winning_choice: result.winningChoice,
          winning_digit: result.winningDigit,
          winning_multiplier: result.multiplier,
          house_profit: result.houseProfit,
          settled_by: result.settledBy,
          starts_at: new Date().toISOString(),
          ends_at: new Date().toISOString(),
          remaining_seconds: 0,
          multiplier_big: result.multiplier,
          multiplier_small: result.multiplier,
        };
        return {
          ...prev,
          [result.intervalSeconds]: [newRoundRecord, ...currentList.slice(0, 49)],
        };
      });

      // 1. Authoritative wallet balance update from server
      if (result.userBalances && result.userBalances[currentUser.id] !== undefined) {
        const authBalance = result.userBalances[currentUser.id];
        setCurrentUser((prev) => ({ ...prev, balance: authBalance }));
      }

      // 2. Check current user outcome for this round
      const myOutcome = result.userOutcomes?.[currentUser.id];

      if (myOutcome) {
        if (myOutcome.outcome === 'won') {
          soundEffects.win();
          confetti({
            particleCount: 80,
            spread: 70,
            origin: { y: 0.6 },
            colors: ['#f6dc8a', '#e9c25b', '#d4a537', '#d11f2a', '#f7f1de'],
            disableForReducedMotion: true,
          });
          triggerBalanceDelta(myOutcome.winAmount, 'plus');
          setRoundResultPopupData({
            roundId: result.roundId,
            intervalSeconds: result.intervalSeconds,
            winningChoice: result.winningChoice,
            winningDigit: result.winningDigit,
            multiplier: result.multiplier,
            userOutcome: 'won',
            winAmount: myOutcome.winAmount,
            lossAmount: 0,
            playerChoice: myOutcome.choice,
            totalStake: myOutcome.stake,
            timestamp: Date.now(),
          });
        } else {
          soundEffects.loss();
          setRoundResultPopupData({
            roundId: result.roundId,
            intervalSeconds: result.intervalSeconds,
            winningChoice: result.winningChoice,
            winningDigit: result.winningDigit,
            multiplier: result.multiplier,
            userOutcome: 'lost',
            winAmount: 0,
            lossAmount: myOutcome.lossAmount,
            playerChoice: myOutcome.choice,
            totalStake: myOutcome.stake,
            timestamp: Date.now(),
          });
        }
      } else if (routeRef.current === 'game' && result.intervalSeconds === activeInterval) {
        // Spectator at this table: brief, non-blocking result banner
        setRoundResultPopupData({
          roundId: result.roundId,
          intervalSeconds: result.intervalSeconds,
          winningChoice: result.winningChoice,
          winningDigit: result.winningDigit,
          multiplier: result.multiplier,
          userOutcome: 'spectator',
          winAmount: 0,
          lossAmount: 0,
          timestamp: Date.now(),
        });
      }

      // 3. Update pending bets ledger
      setUserBets((prev) =>
        prev.map((bet) => {
          if (bet.round_id === result.roundId && bet.status === 'pending') {
            const isWinner = bet.choice === result.winningChoice;
            const payout = isWinner ? Number((bet.amount * result.multiplier).toFixed(2)) : 0;
            return {
              ...bet,
              status: isWinner ? 'won' : 'lost',
              payout,
            };
          }
          return bet;
        })
      );
    });

    return () => {
      socket.disconnect();
    };
  }, [activeInterval, currentUser.id]);

  // Actions
  const handlePlaceBet = (choice: Choice, amount: number) => {
    if (!socketRef.current) return;
    const currentRound = rounds[activeInterval];

    if (currentUser.balance < amount) {
      soundEffects.lockWarning();
      notify('error', 'Insufficient funds in wallet');
      return;
    }

    const currentRemaining = intervalTimers[activeInterval] ?? (currentRound?.remaining_seconds ?? activeInterval);
    if (currentRound && (currentRound.status === 'locked' || currentRemaining <= 5)) {
      soundEffects.lockWarning();
      notify('error', 'Betting is locked (closes 5s before round end)');
      return;
    }

    // Instant live wallet deduction (optimistic)
    setCurrentUser((prev) => ({
      ...prev,
      balance: Number((prev.balance - amount).toFixed(2)),
    }));
    triggerBalanceDelta(amount, 'minus');

    socketRef.current.emit('PLACE_BET', {
      userId: currentUser.id,
      intervalSeconds: activeInterval,
      roundId: currentRound?.id,
      choice,
      amount,
    });
  };

  const handleForceOutcome = (choice: Choice | null) => {
    if (!socketRef.current) return;
    socketRef.current.emit('ADMIN_FORCE_OUTCOME', {
      intervalSeconds: activeInterval,
      forcedChoice: choice,
    });
    notify(
      'info',
      choice ? `Admin override locked: Outcome forced to ${choice}` : 'Manual override cleared'
    );
  };

  const handleUpdateSettings = (newSettings: Partial<GameSettings>) => {
    if (!socketRef.current) return;
    socketRef.current.emit('ADMIN_UPDATE_SETTINGS', {
      ...newSettings,
      activeInterval,
    });
  };

  const handleTogglePause = () => {
    if (!socketRef.current) return;
    socketRef.current.emit('ADMIN_TOGGLE_PAUSE', {
      intervalSeconds: activeInterval,
    });
  };

  const handleForceSettleNow = () => {
    if (!socketRef.current) return;
    socketRef.current.emit('ADMIN_FORCE_SETTLE_NOW', {
      intervalSeconds: activeInterval,
    });
    notify('info', `Triggered instant settlement for ${activeInterval}s round`);
  };

  const handleSelectUser = (userId: string) => {
    if (!socketRef.current) return;
    socketRef.current.emit('SWITCH_USER', { userId });
  };

  const handleDeposit = (amount: number) => {
    if (!socketRef.current) return;
    socketRef.current.emit('TOP_UP_BALANCE', {
      userId: currentUser.id,
      amount,
    });
    notify('success', `Added $${amount.toLocaleString()} to ledger balance`);
  };

  const activeRound = rounds[activeInterval];
  const activeRemaining = intervalTimers[activeInterval] ?? activeInterval;
  const isLocked = activeRemaining <= 5;

  // Active bets for the current round
  const userBetsThisRound = {
    big: activeRound
      ? userBets
          .filter((b) => b.round_id === activeRound.id && b.choice === 'BIG' && b.status === 'pending')
          .reduce((sum, b) => sum + b.amount, 0)
      : 0,
    small: activeRound
      ? userBets
          .filter((b) => b.round_id === activeRound.id && b.choice === 'SMALL' && b.status === 'pending')
          .reduce((sum, b) => sum + b.amount, 0)
      : 0,
  };

  const pendingBetCount = activeRound
    ? userBets.filter((b) => b.round_id === activeRound.id && b.status === 'pending').length
    : 0;

  const handleTabChange = (tab: MobileTab) => {
    soundEffects.click();
    setMobileTab(tab);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // On phones only the active tab's sections render; from `lg` everything is visible.
  const show = (tab: MobileTab) => (mobileTab === tab ? 'block' : 'hidden lg:block');
  const isPlayer = viewMode === 'player';
  const isLobby = isPlayer && route === 'lobby';
  const isGame = isPlayer && route === 'game';

  const goToGame = (interval?: IntervalSeconds) => {
    soundEffects.click();
    if (interval) setActiveInterval(interval);
    setMobileTab('arena');
    navigate('game');
  };

  const goToLobby = () => {
    setViewMode('player');
    navigate('lobby');
  };

  return (
    <div className="flex min-h-screen flex-col text-fg">
      <Header
        currentUser={currentUser}
        usersList={usersList}
        activeInterval={activeInterval}
        intervals={INTERVALS}
        onSelectInterval={(sec) => {
          soundEffects.click();
          setActiveInterval(sec);
        }}
        onSelectUser={handleSelectUser}
        onOpenDeposit={() => setIsDepositOpen(true)}
        viewMode={viewMode}
        onToggleViewMode={setViewMode}
        isConnected={isConnected}
        intervalTimers={intervalTimers}
        balanceDelta={balanceDelta}
        variant={isLobby ? 'lobby' : 'game'}
        onHome={goToLobby}
      />

      {/* Toast: above the bet bar on phones, bottom-right on desktop */}
      <AnimatePresence>
        {notification && (
          <motion.div
            key={notification.message}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 12 }}
            transition={{ duration: 0.2 }}
            role="status"
            className={`fixed inset-x-4 z-50 flex justify-center lg:inset-x-auto lg:bottom-6 lg:right-6 ${
              isGame && mobileTab === 'arena'
                ? 'bottom-[calc(10.5rem+env(safe-area-inset-bottom))]'
                : 'bottom-[calc(5rem+env(safe-area-inset-bottom))]'
            }`}
          >
            <div
              className={`board flex max-w-sm items-center gap-2.5 rounded-2xl px-4 py-3 text-sm font-semibold ${
                notification.type === 'success'
                  ? 'text-gold-200'
                  : notification.type === 'error'
                  ? 'text-loss-300'
                  : 'text-fg'
              }`}
            >
              {notification.type === 'success' ? (
                <CheckCircle2 className="h-5 w-5 shrink-0 text-gold-400" />
              ) : notification.type === 'error' ? (
                <AlertCircle className="h-5 w-5 shrink-0 text-loss-400" />
              ) : (
                <Info className="h-5 w-5 shrink-0 text-fg-muted" />
              )}
              <span>{notification.message}</span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <main
        className={`mx-auto w-full max-w-6xl flex-1 px-4 pt-4 lg:px-6 lg:pb-10 lg:pt-6 ${
          !isPlayer
            ? 'pb-8'
            : isLobby
            ? 'pb-[calc(5.5rem+env(safe-area-inset-bottom))]'
            : mobileTab === 'arena'
            ? 'pb-[calc(10.5rem+env(safe-area-inset-bottom))]'
            : 'pb-[calc(5.5rem+env(safe-area-inset-bottom))]'
        }`}
      >
        {!isPlayer ? (
          <AdminDashboard
            activeInterval={activeInterval}
            currentRound={activeRound}
            settings={settings}
            stats={stats}
            liveFeed={liveFeed[activeInterval]}
            roundsAudit={allRoundsAudit}
            onForceOutcome={handleForceOutcome}
            onUpdateSettings={handleUpdateSettings}
            onTogglePause={handleTogglePause}
            onForceSettleNow={handleForceSettleNow}
          />
        ) : isLobby ? (
          <Lobby
            currentUser={currentUser}
            stats={stats}
            intervals={INTERVALS}
            intervalTimers={intervalTimers}
            recentRounds={recentHistory[30] || []}
            liveBets={livePeerBets}
            onPlay={goToGame}
            onOpenCashier={() => setIsDepositOpen(true)}
            notify={notify}
          />
        ) : (
          <div className="lg:grid lg:grid-cols-12 lg:items-start lg:gap-6">
            <div className="space-y-4 lg:col-span-7 lg:space-y-6">
              <div className={`${show('arena')} space-y-4 lg:space-y-6`}>
                <RoundHero
                  round={activeRound}
                  intervalSeconds={activeInterval}
                  remainingSeconds={activeRemaining}
                  recentRounds={recentHistory[activeInterval] || []}
                  lastSettledResult={lastSettledResults[activeInterval]}
                />
                <BettingPanel
                  round={activeRound}
                  userBalance={currentUser.balance}
                  userBetsThisRound={userBetsThisRound}
                  onPlaceBet={handlePlaceBet}
                  isLocked={isLocked}
                  remainingSeconds={activeRemaining}
                  houseCutPercent={settings.houseCutPercent}
                />
                <LivePeerBets bets={livePeerBets} activeInterval={activeInterval} limit={8} />
              </div>
              <div className={show('ledger')}>
                <UserBetsLedger bets={userBets} currentRound={activeRound} />
              </div>
            </div>

            <div className="space-y-4 lg:col-span-5 lg:space-y-6">
              <div className={`${show('trends')} space-y-4 lg:space-y-6`}>
                <HistoryRibbon
                  rounds={recentHistory[activeInterval] || []}
                  onSelectRound={(r) => setInspectingRound(r)}
                />
                <RoadmapTrends rounds={recentHistory[activeInterval] || []} intervalSeconds={activeInterval} />
              </div>
            </div>
          </div>
        )}
      </main>

      <footer className="rail hidden border-t border-gold-500/30 py-5 text-xs text-fg-dim lg:block">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-6">
          <span className="font-display tracking-[0.12em]">APEX PREDICT · 2026</span>
          <span className="flex items-center gap-4">
            <span>No bets in the last 5s</span>
            <span>House edge {settings.houseCutPercent}%</span>
            <span>18+ · Play responsibly</span>
          </span>
        </div>
      </footer>

      {isGame && <MobileTabBar active={mobileTab} onChange={handleTabChange} pendingBets={pendingBetCount} />}

      <DepositModal
        isOpen={isDepositOpen}
        onClose={() => setIsDepositOpen(false)}
        onDeposit={handleDeposit}
        currentBalance={currentUser.balance}
      />

      <RoundDetailModal round={inspectingRound} onClose={() => setInspectingRound(null)} />

      <ResultPopup data={roundResultPopupData} onClose={() => setRoundResultPopupData(null)} durationMs={2000} />
    </div>
  );
}
