/**
 * House Risk Engine & Profit Optimization Algorithm for WinGo (Big/Small)
 *
 * Implements strict house profitability rules:
 * 1. Single Player / Whale Protection:
 *    - If 1 player plays with a heavy bet (>= heavyBetThreshold), they must lose so the house takes 100% of the bet.
 *    - If 1 player places small bets, they can win within the allowed house profit margin.
 * 2. Multi-Player Margin Target:
 *    - Across all boards, admin win margin is kept strictly within 50% - 60% (configurable).
 *    - Favors small casual players winning while making large/whale bets lose.
 * 3. Zero Negative Profit Rule:
 *    - House profit must NEVER be negative in any round with bets.
 * 4. 12-Hour Cycle Cushion & Auto-Tightening:
 *    - 20% of previous 12h house profit is rolled over as a cushion allowance for player payouts.
 *    - If cushion drops to <= 10%, engine activates TIGHTEN mode (margin >= 58%).
 *    - If cushion drops to <= 5%, engine activates EMERGENCY_LOCKDOWN (margin >= 60%-100%, zero risk).
 */
import type { BetPick } from '../types/game.ts';
import { payoutMultiplier } from './wingo.ts';

export interface HouseRiskSettings {
  /** Target house win margin percentage (default 55%) */
  targetHouseMarginPercent: number;
  /** Minimum house win margin percentage (default 50%) */
  minHouseMarginPercent: number;
  /** Maximum house win margin percentage (default 60%) */
  maxHouseMarginPercent: number;
  /** Threshold above which a single bet is considered 'Heavy' / Whale (BDT) (default 500) */
  heavyBetThreshold: number;
  /** Portion of previous 12h profit rolled over as player winning cushion (default 20%) */
  twelveHourCushionPercent: number;
  /** Cushion warning/tightening trigger percentage (default 10%) */
  cushionTightenThreshold: number;
  /** Cushion emergency lockdown trigger percentage (default 5%) */
  cushionEmergencyThreshold: number;
  /** Prioritize small casual players winning over large betters (default true) */
  favorSmallPlayers: boolean;
}

export const DEFAULT_HOUSE_RISK_SETTINGS: HouseRiskSettings = {
  targetHouseMarginPercent: 55.0,
  minHouseMarginPercent: 50.0,
  maxHouseMarginPercent: 60.0,
  heavyBetThreshold: 500,
  twelveHourCushionPercent: 20.0,
  cushionTightenThreshold: 10.0,
  cushionEmergencyThreshold: 5.0,
  favorSmallPlayers: true,
};

export interface Rolling12hStats {
  windowStartMs: number;
  windowVolume: number;
  windowHouseProfit: number;
  cushionTotal: number;
  cushionRemaining: number;
  cushionPercentLeft: number;
  status: 'HEALTHY' | 'TIGHTENING' | 'EMERGENCY_LOCKDOWN';
  houseWinRate: number;
  lastCycleProfit: number;
}

export const initialRolling12hStats = (now = Date.now()): Rolling12hStats => ({
  windowStartMs: now,
  windowVolume: 0,
  windowHouseProfit: 0,
  cushionTotal: 2000,
  cushionRemaining: 2000,
  cushionPercentLeft: 100,
  status: 'HEALTHY',
  houseWinRate: 58.0,
  lastCycleProfit: 10000,
});

export const TWELVE_HOURS_MS = 12 * 60 * 60 * 1000;

/**
 * Updates rolling 12-hour bankroll & cushion state smoothly.
 */
export function update12hRollingBankroll(
  current: Rolling12hStats,
  roundVolume: number,
  roundProfit: number,
  now = Date.now(),
  settings = DEFAULT_HOUSE_RISK_SETTINGS
): Rolling12hStats {
  let stats = { ...current };

  // Check if 12-hour window has elapsed
  if (now - stats.windowStartMs >= TWELVE_HOURS_MS) {
    const cycleProfit = Math.max(0, stats.windowHouseProfit);
    const rolloverPercent = Math.max(5, Math.min(50, settings.twelveHourCushionPercent)) / 100;
    const newCushion = Math.round(cycleProfit * rolloverPercent);

    stats = {
      windowStartMs: now,
      windowVolume: 0,
      windowHouseProfit: 0,
      cushionTotal: Math.max(500, newCushion),
      cushionRemaining: Math.max(500, newCushion),
      cushionPercentLeft: 100,
      status: 'HEALTHY',
      houseWinRate: stats.windowVolume > 0 ? (stats.windowHouseProfit / stats.windowVolume) * 100 : 58.0,
      lastCycleProfit: cycleProfit,
    };
  }

  // Accumulate volume & profit
  stats.windowVolume += roundVolume;
  stats.windowHouseProfit += roundProfit;

  // If this round was a user payout (profit < volume), deduct payout from cushion
  const userPayout = Math.max(0, roundVolume - roundProfit);
  if (userPayout > 0 && stats.cushionTotal > 0) {
    // Cushion absorbs user payouts beyond house retained margin
    const standardHouseTake = roundVolume * (settings.targetHouseMarginPercent / 100);
    const excessPayoutGiven = Math.max(0, userPayout - (roundVolume - standardHouseTake));
    stats.cushionRemaining = Math.max(0, stats.cushionRemaining - excessPayoutGiven);
  }

  // Calculate cushion health percentage
  stats.cushionPercentLeft = stats.cushionTotal > 0
    ? Math.max(0, Math.min(100, Math.round((stats.cushionRemaining / stats.cushionTotal) * 100)))
    : 0;

  // Determine system mode
  if (stats.cushionPercentLeft <= settings.cushionEmergencyThreshold) {
    stats.status = 'EMERGENCY_LOCKDOWN';
  } else if (stats.cushionPercentLeft <= settings.cushionTightenThreshold) {
    stats.status = 'TIGHTENING';
  } else {
    stats.status = 'HEALTHY';
  }

  if (stats.windowVolume > 0) {
    stats.houseWinRate = Math.round((stats.windowHouseProfit / stats.windowVolume) * 1000) / 10;
  }

  return stats;
}

export interface MinimalBet {
  userId: string;
  choice: BetPick;
  amount: number;
}

export interface RiskResolutionResult {
  digit: number;
  settledBy: 'algorithm' | 'admin_override';
  reason: string;
  payout: number;
  houseProfit: number;
  houseMarginPercent: number;
}

/**
 * Core Algorithm: Evaluates all 10 outcomes (0-9) and chooses the optimal digit
 * matching all house margin, single-player whale defense, and 12h cushion rules.
 */
export function resolveRiskOptimizedDigit(
  bets: MinimalBet[],
  naturalDigit: number,
  settings: HouseRiskSettings = DEFAULT_HOUSE_RISK_SETTINGS,
  stats12h: Rolling12hStats = initialRolling12hStats(),
  manualOverride?: { digit?: number | null; choice?: 'BIG' | 'SMALL' | null }
): RiskResolutionResult {
  // Step 0: Respect explicit manual admin override if armed
  if (manualOverride?.digit !== null && manualOverride?.digit !== undefined) {
    const digit = manualOverride.digit;
    const payout = bets.reduce((s, b) => s + b.amount * payoutMultiplier(b.choice, digit), 0);
    const pool = bets.reduce((s, b) => s + b.amount, 0);
    const houseProfit = pool - payout;
    return {
      digit,
      settledBy: 'admin_override',
      reason: `Admin explicitly forced exact digit ${digit}`,
      payout,
      houseProfit,
      houseMarginPercent: pool > 0 ? (houseProfit / pool) * 100 : 0,
    };
  }

  if (manualOverride?.choice) {
    let candidates = [0, 1, 2, 3, 4];
    if (manualOverride.choice === 'BIG') candidates = [5, 6, 7, 8, 9];
    else if (manualOverride.choice === 'SMALL') candidates = [0, 1, 2, 3, 4];
    else if ((manualOverride.choice as any) === 'GREEN') candidates = [1, 3, 5, 7, 9];
    else if ((manualOverride.choice as any) === 'RED') candidates = [0, 2, 4, 6, 8];
    else if ((manualOverride.choice as any) === 'VIOLET') candidates = [0, 5];
    const pool = bets.reduce((s, b) => s + b.amount, 0);
    let best = candidates[0];
    let maxProfit = -Infinity;
    for (const d of candidates) {
      const p = bets.reduce((s, b) => s + b.amount * payoutMultiplier(b.choice, d), 0);
      const prof = pool - p;
      if (prof > maxProfit) {
        maxProfit = prof;
        best = d;
      }
    }
    const payout = bets.reduce((s, b) => s + b.amount * payoutMultiplier(b.choice, best), 0);
    const houseProfit = pool - payout;
    return {
      digit: best,
      settledBy: 'admin_override',
      reason: `Admin forced choice ${manualOverride.choice}`,
      payout,
      houseProfit,
      houseMarginPercent: pool > 0 ? (houseProfit / pool) * 100 : 0,
    };
  }

  // Step 1: No bets placed on this round -> use natural HMAC draw
  const pool = bets.reduce((s, b) => s + b.amount, 0);
  if (bets.length === 0 || pool === 0) {
    return {
      digit: naturalDigit,
      settledBy: 'algorithm',
      reason: 'Empty pool; standard natural draw',
      payout: 0,
      houseProfit: 0,
      houseMarginPercent: 0,
    };
  }

  // Step 2: Analyze player distribution (single vs multi-player, heavy vs small)
  const userStakes = new Map<string, number>();
  for (const b of bets) {
    userStakes.set(b.userId, (userStakes.get(b.userId) || 0) + b.amount);
  }
  const distinctPlayers = userStakes.size;

  // Identify heavy/whale players (stake >= heavyBetThreshold OR stake >= 35% of total pool)
  const isHeavyUser = (userId: string) => {
    const stake = userStakes.get(userId) || 0;
    return stake >= settings.heavyBetThreshold || (pool >= 500 && stake >= pool * 0.35);
  };

  // Step 3: Compute outcomes for all 10 candidate digits (0 through 9)
  interface DigitCandidate {
    digit: number;
    payout: number;
    profit: number;
    marginPercent: number;
    smallPlayerWinAmount: number;
    heavyPlayerWinAmount: number;
    smallPlayersWonCount: number;
    heavyPlayersWonCount: number;
  }

  const candidates: DigitCandidate[] = [];
  for (let d = 0; d < 10; d++) {
    let payout = 0;
    let smallWin = 0;
    let heavyWin = 0;
    const smallWinners = new Set<string>();
    const heavyWinners = new Set<string>();

    for (const b of bets) {
      const mult = payoutMultiplier(b.choice, d);
      const won = b.amount * mult;
      payout += won;
      if (won > 0) {
        if (isHeavyUser(b.userId)) {
          heavyWin += won;
          heavyWinners.add(b.userId);
        } else {
          smallWin += won;
          smallWinners.add(b.userId);
        }
      }
    }

    const profit = pool - payout;
    const marginPercent = (profit / pool) * 100;
    candidates.push({
      digit: d,
      payout,
      profit,
      marginPercent,
      smallPlayerWinAmount: smallWin,
      heavyPlayerWinAmount: heavyWin,
      smallPlayersWonCount: smallWinners.size,
      heavyPlayersWonCount: heavyWinners.size,
    });
  }

  // STEP 4: SINGLE-PLAYER MODE
  // "যখন একজন মাত্র প্লেয়ার খেলবে তখন যদি প্লেয়ার অনেক হেভি অ্যামাউন্টে বেট প্লেস করে তখন তাকে হারায় দিতে হবে।
  //  যখন ওই ইউজার ছোট ছোট বেট প্লেস করবে তখন ওই ইউজাররে জিতানো যাবে।"
  if (distinctPlayers === 1) {
    const singleUserId = bets[0].userId;
    const totalStake = userStakes.get(singleUserId) || 0;

    // Heavy single bet -> MUST LOSE (Admin keeps 100%)
    if (totalStake >= settings.heavyBetThreshold || totalStake >= 300) {
      // Find digits where player payout is strictly 0 (or minimal possible)
      const zeroPayoutDigits = candidates.filter((c) => c.payout === 0);
      if (zeroPayoutDigits.length > 0) {
        const chosen = zeroPayoutDigits[Math.floor(Math.random() * zeroPayoutDigits.length)];
        return {
          digit: chosen.digit,
          settledBy: 'algorithm',
          reason: `Single whale player (৳${totalStake.toLocaleString()}) liquidated to protect house capital`,
          payout: 0,
          houseProfit: pool,
          houseMarginPercent: 100.0,
        };
      }
    }

    // Small single bet:
    // If 12h cushion is healthy (> 10%), occasionally grant a win if natural draw won,
    // provided house overall profit stays >= minHouseMarginPercent
    if (stats12h.status === 'HEALTHY' && stats12h.cushionPercentLeft > settings.cushionTightenThreshold) {
      const nat = candidates[naturalDigit];
      if (nat && nat.profit >= 0) {
        return {
          digit: naturalDigit,
          settledBy: 'algorithm',
          reason: `Single player small bet allowed natural outcome (House profit: +৳${nat.profit.toFixed(0)})`,
          payout: nat.payout,
          houseProfit: nat.profit,
          houseMarginPercent: nat.marginPercent,
        };
      }
    }

    // Default for single player: pick winning digit with minimum payout to house
    const sortedByProfit = [...candidates].sort((a, b) => b.profit - a.profit);
    const chosen = sortedByProfit[0];
    return {
      digit: chosen.digit,
      settledBy: 'algorithm',
      reason: `Single player defense: house retained ৳${chosen.profit.toFixed(0)} (${chosen.marginPercent.toFixed(1)}%)`,
      payout: chosen.payout,
      houseProfit: chosen.profit,
      houseMarginPercent: chosen.marginPercent,
    };
  }

  // STEP 5: MULTIPLAYER BOARD
  // Rule 1: Admin must NEVER be in the minus! Filter out any digit with profit < 0
  const nonNegativeCandidates = candidates.filter((c) => c.profit >= 0);
  const eligiblePool = nonNegativeCandidates.length > 0 ? nonNegativeCandidates : candidates;

  // Determine current active target margin based on 12-Hour Cushion Status
  let targetMin = settings.minHouseMarginPercent; // 50%
  let targetMax = settings.maxHouseMarginPercent; // 60%
  let targetIdeal = settings.targetHouseMarginPercent; // 55%

  if (stats12h.status === 'EMERGENCY_LOCKDOWN') {
    // Cushion <= 5%: Emergency mode, house takes >= 60% to 100%
    targetMin = Math.max(60.0, settings.maxHouseMarginPercent);
    targetMax = 100.0;
    targetIdeal = 75.0;
  } else if (stats12h.status === 'TIGHTENING') {
    // Cushion <= 10%: Tighten mode, house takes >= 58%
    targetMin = 58.0;
    targetMax = 70.0;
    targetIdeal = 60.0;
  }

  // Filter digits that fall within the target house margin [targetMin, targetMax]
  const inRangeCandidates = eligiblePool.filter(
    (c) => c.marginPercent >= targetMin && c.marginPercent <= targetMax
  );

  // Score candidate digits:
  // 1. Margin proximity to targetIdeal
  // 2. Heavy players lose (heavyPlayerWinAmount penalized heavily)
  // 3. Small players win (smallPlayerWinAmount / smallPlayersWonCount rewarded)
  const scoreCandidate = (c: DigitCandidate) => {
    // Margin penalty: distance from target ideal margin
    const marginDist = Math.abs(c.marginPercent - targetIdeal);
    let score = 100 - marginDist * 2;

    if (settings.favorSmallPlayers) {
      // Reward small players winning
      score += c.smallPlayersWonCount * 15;
      score += Math.min(50, c.smallPlayerWinAmount / 20);

      // Penalize heavy players winning
      score -= c.heavyPlayersWonCount * 40;
      score -= (c.heavyPlayerWinAmount / pool) * 100;
    }

    // Heavy players must never win in lockdown
    if (stats12h.status !== 'HEALTHY' && c.heavyPlayerWinAmount > 0) {
      score -= 200;
    }

    return score;
  };

  let chosen: DigitCandidate;
  let reason: string;

  if (inRangeCandidates.length > 0) {
    // Pick the best scored candidate within 50% - 60% target margin
    inRangeCandidates.sort((a, b) => scoreCandidate(b) - scoreCandidate(a));
    chosen = inRangeCandidates[0];
    reason = `Optimal target margin ${chosen.marginPercent.toFixed(1)}% achieved (House kept ৳${chosen.profit.toFixed(0)}, small players favored)`;
  } else {
    // If no candidate is strictly within 50-60%, pick the one closest to >= 50% without going negative
    const validAbove50 = eligiblePool.filter((c) => c.marginPercent >= targetMin);
    if (validAbove50.length > 0) {
      validAbove50.sort((a, b) => scoreCandidate(b) - scoreCandidate(a));
      chosen = validAbove50[0];
      reason = `House retention prioritized: ${chosen.marginPercent.toFixed(1)}% margin (kept ৳${chosen.profit.toFixed(0)})`;
    } else {
      // Absolute fallback: pick candidate with maximum profit (absolute minimum payout)
      const sortedByProfit = [...eligiblePool].sort((a, b) => b.profit - a.profit);
      chosen = sortedByProfit[0];
      reason = `Capital defense: selected minimum liability outcome (+৳${chosen.profit.toFixed(0)} profit)`;
    }
  }

  return {
    digit: chosen.digit,
    settledBy: 'algorithm',
    reason,
    payout: chosen.payout,
    houseProfit: chosen.profit,
    houseMarginPercent: Math.round(chosen.marginPercent * 10) / 10,
  };
}
