import React, { useEffect, useState, useRef, useTransition } from 'react';
import { io, Socket } from 'socket.io-client';
import confetti from 'canvas-confetti';
import {
  TrendingUp,
  ShieldAlert,
  Info,
  CheckCircle2,
  AlertCircle,
  HelpCircle,
  Activity,
  Layers,
} from 'lucide-react';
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
} from './types/game';
import { Header } from './components/Header';
import { CircularCountdown } from './components/CircularCountdown';
import { BettingPanel } from './components/BettingPanel';
import { HistoryRibbon } from './components/HistoryRibbon';
import { UserBetsLedger } from './components/UserBetsLedger';
import { RoadmapTrends } from './components/RoadmapTrends';
import { LivePeerBets } from './components/LivePeerBets';
import { AdminDashboard } from './components/AdminDashboard';
import { DepositModal } from './components/DepositModal';
import { RoundDetailModal } from './components/RoundDetailModal';
import { ResultPopup, ResultPopupData } from './components/ResultPopup';
import { soundEffects } from './utils/audio';
import type { LiveFeedBet } from './types/game';

const INTERVALS: IntervalSeconds[] = [30, 60, 180, 300];

export default function App() {
  const socketRef = useRef<Socket | null>(null);
  const [isConnected, setIsConnected] = useState(false);
  const [activeInterval, setActiveInterval] = useState<IntervalSeconds>(30);
  const [viewMode, setViewMode] = useState<'player' | 'admin'>('player');
  const [mobileTab, setMobileTab] = useState<'arena' | 'trends' | 'live_bets' | 'ledger'>('arena');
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
      if (payload.remainingSeconds === 5 && payload.intervalSeconds === activeInterval) {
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
      notify('success', `Bet of $${data.bet.amount} confirmed on ${data.bet.choice}!`);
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
      } else {
        // Spectator: show round result popup for 2s every round without background blur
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
    notify('info', `⚡ Triggered instant settlement for ${activeInterval}s round`);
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

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col font-sans selection:bg-emerald-500/30 selection:text-emerald-200">
      {/* Top Header */}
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
      />

      {/* Notification Toast */}
      {notification && (
        <div className="fixed bottom-6 right-6 z-50 animate-in slide-in-from-bottom-5 duration-300">
          <div
            className={`flex items-center gap-3 px-4 py-3 rounded-2xl shadow-2xl border text-sm font-medium ${
              notification.type === 'success'
                ? 'bg-emerald-950/90 text-emerald-200 border-emerald-500/60 shadow-emerald-950/50'
                : notification.type === 'error'
                ? 'bg-rose-950/90 text-rose-200 border-rose-500/60 shadow-rose-950/50'
                : 'bg-slate-900/95 text-slate-200 border-slate-700 shadow-slate-950/50'
            }`}
          >
            {notification.type === 'success' ? (
              <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
            ) : notification.type === 'error' ? (
              <AlertCircle className="w-5 h-5 text-rose-400 shrink-0" />
            ) : (
              <Info className="w-5 h-5 text-indigo-400 shrink-0" />
            )}
            <span>{notification.message}</span>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 lg:px-8 py-3.5 sm:py-6 space-y-4 sm:space-y-6">
        {viewMode === 'admin' ? (
          /* Institutional Admin Control Center */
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
        ) : (
          /* Player Dashboard */
          <div className="space-y-4 sm:space-y-6">
            {/* Top Row: Circular Timer + Betting Panel */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6 items-start">
              {/* Left Column: Circular Timer Display (5 Cols) */}
              <div className="lg:col-span-5">
                <CircularCountdown
                  round={activeRound}
                  intervalSeconds={activeInterval}
                  remainingSeconds={activeRemaining}
                  lastSettledResult={lastSettledResults[activeInterval]}
                />
              </div>

              {/* Right Column: Interactive Betting Panel (7 Cols) */}
              <div className="lg:col-span-7">
                <BettingPanel
                  round={activeRound}
                  userBalance={currentUser.balance}
                  userBetsThisRound={userBetsThisRound}
                  onPlaceBet={handlePlaceBet}
                  isLocked={isLocked}
                />
              </div>
            </div>

            {/* Middle Row: Recent 20 Rounds History Ribbon */}
            <HistoryRibbon
              rounds={recentHistory[activeInterval] || []}
              onSelectRound={(r) => setInspectingRound(r)}
            />

            {/* Bottom Row: User Bets Ledger & Past History */}
            <UserBetsLedger bets={userBets} currentRound={activeRound} />
          </div>
        )}
      </main>

      {/* Footer Info */}
      <footer className="border-t border-slate-900 bg-slate-950/80 py-4 text-center text-xs text-slate-500">
        <div className="max-w-7xl mx-auto px-4 flex flex-col sm:flex-row items-center justify-between gap-2">
          <span>ApexPredict High-Frequency Prediction Protocol &bull; 2026</span>
          <div className="flex flex-wrap items-center justify-center gap-2 sm:gap-4 text-[11px] font-mono">
            <span>Betting Freeze: Closes before 5s</span>
            <span>&bull;</span>
            <span>House Edge: {settings.houseCutPercent}%</span>
            <span>&bull;</span>
            <span>Sub-second Server Engine</span>
          </div>
        </div>
      </footer>

      {/* Deposit Modal */}
      <DepositModal
        isOpen={isDepositOpen}
        onClose={() => setIsDepositOpen(false)}
        onDeposit={handleDeposit}
        currentBalance={currentUser.balance}
      />

      {/* Round Detail Inspector Modal */}
      <RoundDetailModal
        round={inspectingRound}
        onClose={() => setInspectingRound(null)}
      />

      {/* Every-time 2-Second Result Popup (Win / Loss / Outcome) */}
      <ResultPopup
        data={roundResultPopupData}
        onClose={() => setRoundResultPopupData(null)}
        durationMs={2000}
      />
    </div>
  );
}
