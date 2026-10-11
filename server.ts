import express from 'express';
import http from 'http';
import { Server as SocketIOServer } from 'socket.io';
import path from 'path';
import { fileURLToPath } from 'url';
import crypto from 'crypto';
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
} from './src/types/game.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const server = http.createServer(app);
const io = new SocketIOServer(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST'],
  },
});

app.use(express.json());

const INTERVALS: IntervalSeconds[] = [30, 60, 180, 300];

// In-Memory Database & Persistence State
const users: Map<string, User> = new Map([
  [
    'user-1',
    {
      id: 'user-1',
      username: 'apex_trader',
      balance: 5000.0,
      role: 'player',
      createdAt: new Date().toISOString(),
    },
  ],
  [
    'user-2',
    {
      id: 'user-2',
      username: 'whale_highroller',
      balance: 25000.0,
      role: 'player',
      createdAt: new Date().toISOString(),
    },
  ],
  [
    'user-3',
    {
      id: 'user-3',
      username: 'crypto_quant',
      balance: 3200.0,
      role: 'player',
      createdAt: new Date().toISOString(),
    },
  ],
  [
    'admin-1',
    {
      id: 'admin-1',
      username: 'admin_desk',
      balance: 100000.0,
      role: 'admin',
      createdAt: new Date().toISOString(),
    },
  ],
]);

const settings: GameSettings = {
  houseCutPercent: 5.0,
  adminMode: 'MAX_PROFIT',
  manualOverrideChoice: {
    30: null,
    60: null,
    180: null,
    300: null,
  },
  isPaused: {
    30: false,
    60: false,
    180: false,
    300: false,
  },
  marketBotsEnabled: true,
};

const stats: PlatformStats = {
  totalVolume: 84520.0,
  netAdminProfit: 7120.5,
  activePlayers: 42,
  currentOpenLiability: 0.0,
};

// Rounds by interval
const activeRounds: Map<IntervalSeconds, Round> = new Map();
const recentHistory: Map<IntervalSeconds, Round[]> = new Map();
const betsLedger: Bet[] = [];
const allRoundsAudit: Round[] = [];

// Helper to generate seed history so the history ribbon is full and realistic on start
function seedHistory() {
  const choices: Choice[] = ['BIG', 'SMALL'];
  for (const interval of INTERVALS) {
    const list: Round[] = [];
    const now = Date.now();
    for (let i = 20; i >= 1; i--) {
      const choice = choices[Math.floor(Math.random() * choices.length)];
      const digit = choice === 'BIG' ? 5 + Math.floor(Math.random() * 5) : Math.floor(Math.random() * 5);
      const bigPool = Math.round((400 + Math.random() * 1600) * 100) / 100;
      const smallPool = Math.round((400 + Math.random() * 1600) * 100) / 100;
      const total = bigPool + smallPool;
      const net = total * (1 - settings.houseCutPercent / 100);
      const mult = choice === 'BIG' ? net / (bigPool || 1) : net / (smallPool || 1);
      const winningMult = Math.min(Math.max(Number(mult.toFixed(2)), 1.2), 3.5);
      const houseCut = total * (settings.houseCutPercent / 100);

      const r: Round = {
        id: crypto.randomUUID(),
        interval_seconds: interval,
        status: 'settled',
        total_big_pool: bigPool,
        total_small_pool: smallPool,
        winning_choice: choice,
        winning_digit: digit,
        winning_multiplier: winningMult,
        house_profit: Number(houseCut.toFixed(2)),
        settled_by: Math.random() > 0.8 ? 'admin_override' : 'algorithm',
        starts_at: new Date(now - (i + 1) * interval * 1000).toISOString(),
        ends_at: new Date(now - i * interval * 1000).toISOString(),
        remaining_seconds: 0,
        multiplier_big: Number((net / (bigPool || 1)).toFixed(2)),
        multiplier_small: Number((net / (smallPool || 1)).toFixed(2)),
      };
      list.push(r);
      allRoundsAudit.push(r);
    }
    recentHistory.set(interval, list);
  }
}

// Function to calculate Pari-Mutuel dynamic multipliers
function calculateOdds(interval: IntervalSeconds) {
  const round = activeRounds.get(interval);
  if (!round) return { multBig: 1.95, multSmall: 1.95 };

  const houseCut = settings.houseCutPercent / 100;
  const big = round.total_big_pool;
  const small = round.total_small_pool;
  const total = big + small;

  if (total === 0) {
    const baseMult = Number((2 * (1 - houseCut)).toFixed(2));
    return { multBig: baseMult, multSmall: baseMult };
  }

  const netPool = total * (1 - houseCut);

  // Pari-Mutuel formula: net_pool / winning_side_total
  // If one side has 0, give standard fallback
  let multBig = big > 0 ? netPool / big : 2 * (1 - houseCut);
  let multSmall = small > 0 ? netPool / small : 2 * (1 - houseCut);

  // Bound within reasonable limits [1.05x to 10.0x]
  multBig = Math.min(Math.max(Number(multBig.toFixed(2)), 1.05), 10.0);
  multSmall = Math.min(Math.max(Number(multSmall.toFixed(2)), 1.05), 10.0);

  round.multiplier_big = multBig;
  round.multiplier_small = multSmall;

  return { multBig, multSmall };
}

// Create new active round for an interval
function createNewRound(interval: IntervalSeconds): Round {
  const now = new Date();
  const endsAt = new Date(now.getTime() + interval * 1000);
  const houseCut = settings.houseCutPercent / 100;
  const baseMult = Number((2 * (1 - houseCut)).toFixed(2));

  // Base liquidity for realistic market experience
  const initialBig = Math.floor(100 + Math.random() * 200);
  const initialSmall = Math.floor(100 + Math.random() * 200);

  const round: Round = {
    id: crypto.randomUUID(),
    interval_seconds: interval,
    status: 'open',
    total_big_pool: initialBig,
    total_small_pool: initialSmall,
    winning_choice: null,
    winning_digit: null,
    winning_multiplier: 1.0,
    house_profit: 0.0,
    settled_by: 'algorithm',
    forced_choice: settings.manualOverrideChoice[interval] || null,
    starts_at: now.toISOString(),
    ends_at: endsAt.toISOString(),
    remaining_seconds: interval,
    multiplier_big: baseMult,
    multiplier_small: baseMult,
  };

  activeRounds.set(interval, round);
  calculateOdds(interval);
  return round;
}

// Helper to calculate admin live feed payload
function getAdminLiveFeedPayload(interval: IntervalSeconds): AdminLiveFeedPayload {
  const round = activeRounds.get(interval);
  const currentPool = round ? round.total_big_pool + round.total_small_pool : 0;
  const roundBets = round ? betsLedger.filter((b) => b.round_id === round.id) : [];
  const totalBigStake = roundBets.filter((b) => b.choice === 'BIG').reduce((s, b) => s + b.amount, 0);
  const totalSmallStake = roundBets.filter((b) => b.choice === 'SMALL').reduce((s, b) => s + b.amount, 0);

  const odds = calculateOdds(interval);
  const liabilityBig = totalBigStake * odds.multBig;
  const liabilitySmall = totalSmallStake * odds.multSmall;

  const projectedAdminProfitIfBig = Number((currentPool - liabilityBig).toFixed(2));
  const projectedAdminProfitIfSmall = Number((currentPool - liabilitySmall).toFixed(2));
  const autoSelectedWinner: Choice = liabilityBig <= liabilitySmall ? 'BIG' : 'SMALL';

  return {
    intervalSeconds: interval,
    currentRoundPool: Number(currentPool.toFixed(2)),
    liabilityBig: Number(liabilityBig.toFixed(2)),
    liabilitySmall: Number(liabilitySmall.toFixed(2)),
    projectedAdminProfitIfBig,
    projectedAdminProfitIfSmall,
    autoSelectedWinner,
  };
}

function broadcastAdminFeed(interval: IntervalSeconds) {
  const payload = getAdminLiveFeedPayload(interval);
  io.emit('ADMIN_LIVE_FEED', payload);
}

// Settle an active round
function settleRound(interval: IntervalSeconds) {
  const round = activeRounds.get(interval);
  if (!round) return;

  round.status = 'settled';
  const roundBets = betsLedger.filter((b) => b.round_id === round.id);

  // Calculate liabilities
  const odds = calculateOdds(interval);
  const { multBig, multSmall } = odds;

  const totalBigStake = roundBets.filter((b) => b.choice === 'BIG').reduce((s, b) => s + b.amount, 0);
  const totalSmallStake = roundBets.filter((b) => b.choice === 'SMALL').reduce((s, b) => s + b.amount, 0);

  const totalPool = round.total_big_pool + round.total_small_pool;
  const houseEdgePercent = settings.houseCutPercent / 100;

  // Player liabilities
  const liabilityBig = totalBigStake * multBig;
  const liabilitySmall = totalSmallStake * multSmall;

  // Determine winner based on rules
  let winningChoice: Choice = 'BIG';
  let settledBy: 'algorithm' | 'admin_override' = 'algorithm';

  // 1. Check if Admin forced outcome (Emergency Intervention Control)
  const forced = settings.manualOverrideChoice[interval] || round.forced_choice;
  if (forced) {
    winningChoice = forced;
    settledBy = 'admin_override';
  } else if (settings.adminMode === 'MAX_PROFIT') {
    // MAX_PROFIT: Forces outcome that leaves lowest total payout liability to players
    if (liabilityBig < liabilitySmall) {
      winningChoice = 'BIG';
    } else if (liabilitySmall < liabilityBig) {
      winningChoice = 'SMALL';
    } else {
      // Tie breaker: side with less user stake
      winningChoice = totalBigStake <= totalSmallStake ? 'BIG' : 'SMALL';
    }
    settledBy = 'algorithm';
  } else if (settings.adminMode === 'MANUAL_OVERRIDE') {
    // If admin set manual override mode without choosing, default to random
    winningChoice = Math.random() < 0.5 ? 'BIG' : 'SMALL';
    settledBy = 'admin_override';
  } else {
    // PARI_MUTUEL_PURE: Transparent fair roll
    winningChoice = Math.random() < 0.5 ? 'BIG' : 'SMALL';
    settledBy = 'algorithm';
  }

  // Winning digit: 0-4 for SMALL, 5-9 for BIG
  let winningDigit = 0;
  if (winningChoice === 'BIG') {
    winningDigit = 5 + Math.floor(Math.random() * 5); // 5, 6, 7, 8, 9
  } else {
    winningDigit = Math.floor(Math.random() * 5); // 0, 1, 2, 3, 4
  }

  const winningMultiplier = winningChoice === 'BIG' ? multBig : multSmall;

  // Track each user's outcome for precise live notification
  const userOutcomes: Record<
    string,
    {
      outcome: 'won' | 'lost';
      winAmount: number;
      lossAmount: number;
      choice: Choice;
      stake: number;
      multiplier: number;
    }
  > = {};

  let totalUserPayout = 0;
  for (const bet of roundBets) {
    const isWin = bet.choice === winningChoice;
    if (isWin) {
      const payout = Number((bet.amount * winningMultiplier).toFixed(2));
      bet.payout = payout;
      bet.status = 'won';
      totalUserPayout += payout;

      // Credit user wallet instantly
      const user = users.get(bet.user_id);
      if (user) {
        user.balance = Number((user.balance + payout).toFixed(2));
      }

      if (userOutcomes[bet.user_id]) {
        userOutcomes[bet.user_id].winAmount = Number((userOutcomes[bet.user_id].winAmount + payout).toFixed(2));
        userOutcomes[bet.user_id].stake = Number((userOutcomes[bet.user_id].stake + bet.amount).toFixed(2));
      } else {
        userOutcomes[bet.user_id] = {
          outcome: 'won',
          winAmount: payout,
          lossAmount: 0,
          choice: bet.choice,
          stake: bet.amount,
          multiplier: winningMultiplier,
        };
      }
    } else {
      bet.payout = 0;
      bet.status = 'lost';

      if (userOutcomes[bet.user_id]) {
        userOutcomes[bet.user_id].lossAmount = Number((userOutcomes[bet.user_id].lossAmount + bet.amount).toFixed(2));
        userOutcomes[bet.user_id].stake = Number((userOutcomes[bet.user_id].stake + bet.amount).toFixed(2));
      } else {
        userOutcomes[bet.user_id] = {
          outcome: 'lost',
          winAmount: 0,
          lossAmount: bet.amount,
          choice: bet.choice,
          stake: bet.amount,
          multiplier: winningMultiplier,
        };
      }
    }
  }

  const userBetsTotal = totalBigStake + totalSmallStake;
  const houseProfit = Number((totalPool * houseEdgePercent + (userBetsTotal - totalUserPayout)).toFixed(2));

  round.winning_choice = winningChoice;
  round.winning_digit = winningDigit;
  round.winning_multiplier = winningMultiplier;
  round.house_profit = houseProfit;
  round.settled_by = settledBy;
  round.remaining_seconds = 0;

  // Update Platform Stats
  stats.totalVolume = Number((stats.totalVolume + totalPool).toFixed(2));
  stats.netAdminProfit = Number((stats.netAdminProfit + Math.max(houseProfit, 0)).toFixed(2));

  // Save to history
  const historyList = recentHistory.get(interval) || [];
  historyList.unshift({ ...round });
  if (historyList.length > 50) historyList.pop();
  recentHistory.set(interval, historyList);
  allRoundsAudit.unshift({ ...round });

  // Broadcast updated user balances instantly to all connected clients
  users.forEach((u) => {
    io.emit('USER_UPDATED', u);
  });

  const allUserBalances: Record<string, number> = {};
  users.forEach((u, id) => {
    allUserBalances[id] = u.balance;
  });

  // Broadcast Round Result with user outcomes
  io.emit('ROUND_RESULT', {
    roundId: round.id,
    intervalSeconds: interval,
    winningChoice,
    winningDigit,
    multiplier: winningMultiplier,
    userPayout: totalUserPayout,
    isWinner: totalUserPayout > 0,
    totalBig: round.total_big_pool,
    totalSmall: round.total_small_pool,
    houseProfit,
    settledBy,
    userBalances: allUserBalances,
    userOutcomes,
  });

  // Clear manual override for this interval once consumed
  settings.manualOverrideChoice[interval] = null;
  io.emit('SETTINGS_UPDATED', settings);

  // Immediately create and broadcast next round so users can bet continuously
  const nextRound = createNewRound(interval);
  broadcastOdds(interval);
  broadcastAdminFeed(interval);
  io.emit('NEW_ROUND', nextRound);
  io.emit('TIMER_TICK', {
    roundId: nextRound.id,
    intervalSeconds: interval,
    remainingSeconds: interval,
    status: 'open',
  });
}

function broadcastOdds(interval: IntervalSeconds) {
  const round = activeRounds.get(interval);
  if (!round) return;

  const odds = calculateOdds(interval);
  const payload: OddsUpdatePayload = {
    roundId: round.id,
    intervalSeconds: interval,
    totalBig: round.total_big_pool,
    totalSmall: round.total_small_pool,
    multiplierBig: odds.multBig,
    multiplierSmall: odds.multSmall,
  };
  io.emit('ODDS_UPDATE', payload);
}

// 1-Second Timer Engine
setInterval(() => {
  for (const interval of INTERVALS) {
    if (settings.isPaused[interval]) continue;

    const round = activeRounds.get(interval);
    if (!round || round.status === 'settled') continue;

    round.remaining_seconds -= 1;

    // Freeze window: close betting before 5s remaining
    if (round.remaining_seconds <= 5 && round.status === 'open') {
      round.status = 'locked';
    }

    // Tick broadcast
    io.emit('TIMER_TICK', {
      roundId: round.id,
      intervalSeconds: interval,
      remainingSeconds: Math.max(0, round.remaining_seconds),
      status: round.status,
    });

    // Continuously keep admin risk monitor live-updating
    broadcastAdminFeed(interval);

    // Settlement trigger
    if (round.remaining_seconds <= 0) {
      settleRound(interval);
    } else {
      // Background market bots: simulate organic peer activity if enabled
      if (settings.marketBotsEnabled && round.status === 'open' && Math.random() < 0.38) {
        const botChoice: Choice = Math.random() < 0.5 ? 'BIG' : 'SMALL';
        const botAmount = Math.floor(10 + Math.random() * 220);
        if (botChoice === 'BIG') {
          round.total_big_pool = Number((round.total_big_pool + botAmount).toFixed(2));
        } else {
          round.total_small_pool = Number((round.total_small_pool + botAmount).toFixed(2));
        }
        calculateOdds(interval);
        broadcastOdds(interval);
        broadcastAdminFeed(interval);

        const peerNames = [
          'alpha_trader', 'satoshi_99', 'bullish_whale', 'quant_v',
          'degen_king', 'luna_phoenix', 'sol_sniper', 'neo_matrix',
          'vip_diamond', 'tiger_claw', 'fortune_hunter', 'apex_bull'
        ];
        const randomName = peerNames[Math.floor(Math.random() * peerNames.length)];
        io.emit('LIVE_PEER_BET', {
          id: crypto.randomUUID(),
          username: randomName,
          choice: botChoice,
          amount: botAmount,
          time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
          intervalSeconds: interval,
        });
      }
    }
  }
}, 1000);

// Initialize rounds and history on start
seedHistory();
for (const interval of INTERVALS) {
  createNewRound(interval);
}

// Full State Snapshot generator
function getFullState(userId: string) {
  const currentUser = users.get(userId) || users.get('user-1')!;
  const roundsObj: Record<string, Round> = {};
  const historyObj: Record<string, Round[]> = {};
  const liveFeedObj: Record<string, AdminLiveFeedPayload> = {};

  for (const interval of INTERVALS) {
    const r = activeRounds.get(interval);
    if (r) roundsObj[interval] = r;
    historyObj[interval] = (recentHistory.get(interval) || []).slice(0, 20);
    liveFeedObj[interval] = getAdminLiveFeedPayload(interval);
  }

  const userBets = betsLedger.filter((b) => b.user_id === currentUser.id).slice(0, 30);

  return {
    currentUser,
    usersList: Array.from(users.values()),
    settings,
    stats: {
      ...stats,
      activePlayers: Math.floor(35 + Math.random() * 20),
    },
    rounds: roundsObj,
    recentHistory: historyObj,
    userBets,
    allRecentRoundsAudit: allRoundsAudit.slice(0, 40),
    liveFeed: liveFeedObj,
  };
}

// REST Endpoints
app.get('/api/state', (req, res) => {
  const userId = (req.query.userId as string) || 'user-1';
  res.json(getFullState(userId));
});

app.post('/api/deposit', (req, res) => {
  const { userId, amount } = req.body;
  const user = users.get(userId || 'user-1');
  if (!user) {
    return res.status(404).json({ error: 'User not found' });
  }
  const topUp = Math.max(1, Number(amount) || 1000);
  user.balance = Number((user.balance + topUp).toFixed(2));
  io.emit('USER_UPDATED', user);
  res.json({ success: true, user });
});

// WebSocket Connection Management
io.on('connection', (socket) => {
  let boundUserId = 'user-1';

  // Send initial state on connection
  socket.emit('STATE_SYNC', getFullState(boundUserId));

  // PLACE_BET handler
  socket.on(
    'PLACE_BET',
    (payload: {
      token?: string;
      userId?: string;
      roundId?: string;
      intervalSeconds?: IntervalSeconds;
      choice: Choice;
      amount: number;
    }) => {
      try {
        const targetUserId = payload.userId || boundUserId;
        const user = users.get(targetUserId);
        if (!user) {
          socket.emit('BET_ERROR', { message: 'User account not found' });
          return;
        }

        const amount = Number(payload.amount);
        if (isNaN(amount) || amount <= 0) {
          socket.emit('BET_ERROR', { message: 'Invalid bet amount' });
          return;
        }

        if (user.balance < amount) {
          socket.emit('BET_ERROR', { message: 'Insufficient funds. Please top up your balance.' });
          return;
        }

        // Target interval default to 30s if unspecified
        const targetInterval: IntervalSeconds = payload.intervalSeconds || 30;
        let activeRound = activeRounds.get(targetInterval);

        // Ensure round is active and initialized - NEVER fail with "round not found"
        if (!activeRound || activeRound.status === 'settled') {
          activeRound = createNewRound(targetInterval);
        }

        if (activeRound.status === 'paused') {
          socket.emit('BET_ERROR', { message: 'Round is currently paused by admin.' });
          return;
        }

        // Close betting strictly before 5 seconds
        if (activeRound.status === 'locked' || activeRound.remaining_seconds <= 5) {
          socket.emit('BET_ERROR', { message: 'Betting is locked (closes 5s before round end). Wait for next round.' });
          return;
        }

      // Deduct balance atomically
      user.balance = Number((user.balance - amount).toFixed(2));

      // Add stake to round pool
      if (payload.choice === 'BIG') {
        activeRound.total_big_pool = Number((activeRound.total_big_pool + amount).toFixed(2));
      } else {
        activeRound.total_small_pool = Number((activeRound.total_small_pool + amount).toFixed(2));
      }

      // Create bet record
      const bet: Bet = {
        id: crypto.randomUUID(),
        round_id: activeRound.id,
        user_id: user.id,
        username: user.username,
        choice: payload.choice,
        amount,
        payout: 0,
        created_at: new Date().toISOString(),
        status: 'pending',
      };
      betsLedger.unshift(bet);

      // Recalculate odds and broadcast
      calculateOdds(activeRound.interval_seconds);
      broadcastOdds(activeRound.interval_seconds);
      broadcastAdminFeed(activeRound.interval_seconds);

      // Send bet confirmation
      socket.emit('BET_CONFIRMED', {
        bet,
        updatedBalance: user.balance,
      });

      // Broadcast user update
      io.emit('USER_UPDATED', user);

      // Broadcast live bet to feed
      io.emit('LIVE_PEER_BET', {
        id: bet.id,
        username: user.username,
        choice: payload.choice,
        amount,
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
        intervalSeconds: activeRound.interval_seconds,
      });
    } catch (err: any) {
      socket.emit('BET_ERROR', { message: err?.message || 'Error placing bet' });
    }
  });

  // ADMIN_FORCE_OUTCOME handler
  socket.on('ADMIN_FORCE_OUTCOME', (payload: { roundId?: string; intervalSeconds?: IntervalSeconds; forcedChoice: Choice | null }) => {
    const interval = payload.intervalSeconds || 30;
    settings.manualOverrideChoice[interval] = payload.forcedChoice;

    const round = activeRounds.get(interval);
    if (round) {
      round.forced_choice = payload.forcedChoice;
      if (payload.forcedChoice) {
        round.settled_by = 'admin_override';
      }
    }

    broadcastAdminFeed(interval);
    io.emit('SETTINGS_UPDATED', settings);
  });

  // ADMIN_UPDATE_SETTINGS handler
  socket.on(
    'ADMIN_UPDATE_SETTINGS',
    (payload: {
      houseCutPercent?: number;
      adminMode?: 'MAX_PROFIT' | 'MANUAL_OVERRIDE' | 'PARI_MUTUEL_PURE';
      activeInterval?: IntervalSeconds;
      marketBotsEnabled?: boolean;
    }) => {
      if (payload.houseCutPercent !== undefined) {
        settings.houseCutPercent = Math.min(Math.max(Number(payload.houseCutPercent), 1.0), 20.0);
      }
      if (payload.adminMode !== undefined) {
        settings.adminMode = payload.adminMode;
      }
      if (payload.marketBotsEnabled !== undefined) {
        settings.marketBotsEnabled = payload.marketBotsEnabled;
      }

      for (const interval of INTERVALS) {
        calculateOdds(interval);
        broadcastOdds(interval);
        broadcastAdminFeed(interval);
      }

      io.emit('SETTINGS_UPDATED', settings);
    }
  );

  // ADMIN PAUSE / REFUND handler
  socket.on('ADMIN_TOGGLE_PAUSE', (payload: { intervalSeconds: IntervalSeconds }) => {
    const interval = payload.intervalSeconds;
    settings.isPaused[interval] = !settings.isPaused[interval];

    const round = activeRounds.get(interval);
    if (round) {
      if (settings.isPaused[interval]) {
        round.status = 'paused';
        // Refund bets placed in this round
        const activeBets = betsLedger.filter((b) => b.round_id === round.id && b.status === 'pending');
        const refundedUsers = new Set<string>();
        for (const b of activeBets) {
          b.status = 'refunded';
          const u = users.get(b.user_id);
          if (u) {
            u.balance = Number((u.balance + b.amount).toFixed(2));
            refundedUsers.add(u.id);
          }
        }
        refundedUsers.forEach((uid) => {
          const u = users.get(uid);
          if (u) io.emit('USER_UPDATED', u);
        });
      } else {
        round.status = 'open';
      }

      io.emit('TIMER_TICK', {
        roundId: round.id,
        intervalSeconds: interval,
        remainingSeconds: round.remaining_seconds,
        status: round.status,
      });
    }

    io.emit('SETTINGS_UPDATED', settings);
  });

  // ADMIN_FORCE_SETTLE_NOW handler (Immediately settles current round for testing)
  socket.on('ADMIN_FORCE_SETTLE_NOW', (payload: { intervalSeconds?: IntervalSeconds }) => {
    const interval = payload.intervalSeconds || 30;
    settleRound(interval);
  });

  // User switch handler for testing
  socket.on('SWITCH_USER', (payload: { userId: string }) => {
    if (users.has(payload.userId)) {
      boundUserId = payload.userId;
      socket.emit('STATE_SYNC', getFullState(boundUserId));
    }
  });

  socket.on('TOP_UP_BALANCE', (payload: { userId?: string; amount: number }) => {
    const targetId = payload.userId || boundUserId;
    const user = users.get(targetId);
    if (user) {
      user.balance = Number((user.balance + (Number(payload.amount) || 1000)).toFixed(2));
      io.emit('USER_UPDATED', user);
      socket.emit('STATE_SYNC', getFullState(boundUserId));
    }
  });
});

// Vite Middleware & Static Setup
async function startServer() {
  const PORT = 3000;

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.resolve(__dirname, 'dist')));
    app.get('*', (req, res) => {
      res.sendFile(path.resolve(__dirname, 'dist', 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
