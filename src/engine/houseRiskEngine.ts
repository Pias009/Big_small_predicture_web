/**
 * Casino-Grade House Risk & Probabilistic Session Pacing Engine for WinGo (Big/Small).
 *
 * Balances authentic casino variance (natural wins and losses that take time) with
 * guaranteed long-term house profitability and NO exploitable max-loss cap:
 * 1. No Max Loss Cap:
 *    - Outcomes remain strictly probabilistic — there is no deterministic loss-streak ceiling
 *      or guaranteed-win rule that players can count or exploit.
 * 2. Guaranteed User Loss Over Time ("Make the loss a must, but taking time"):
 *    - Early warm-up rounds provide realistic casino hit rates (~35–42% on even-money bets)
 *      so gameplay feels authentic and engaging rather than an instant brick wall.
 *    - As the session progresses, effective house margin converges to `targetHouseMarginPercent`,
 *      and players in net profit are tightened so the house always retains net profit over time.
 * 3. Whale, Martingale & Solvency Protection:
 *    - Limits single-round house deficit to safe 12h cushion + prior player net contribution.
 *    - Detects sudden Martingale doubling and unbacked stake spikes so exploits cannot drain capital.
 *    - Automatically tightens during cushion drawdowns (`TIGHTENING`, `EMERGENCY_LOCKDOWN`).
 */
import type { BetPick } from '../types/game.ts';
import { payoutMultiplier } from './wingo.ts';

export interface HouseRiskSettings {
  /** Target house win margin percentage (default 60%) */
  targetHouseMarginPercent: number;
  /** Minimum house win margin percentage (default 50%) */
  minHouseMarginPercent: number;
  /** Maximum house win margin percentage (default 70%) */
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
  /** Number of early warm-up rounds with friendlier casino hit rate (default 6) */
  warmupRounds?: number;
}

export const DEFAULT_HOUSE_RISK_SETTINGS: HouseRiskSettings = {
  targetHouseMarginPercent: 60.0,
  minHouseMarginPercent: 50.0,
  maxHouseMarginPercent: 70.0,
  heavyBetThreshold: 500,
  twelveHourCushionPercent: 20.0,
  cushionTightenThreshold: 10.0,
  cushionEmergencyThreshold: 5.0,
  favorSmallPlayers: true,
  warmupRounds: 6,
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
  houseWinRate: 60.0,
  lastCycleProfit: 10000,
});

export const TWELVE_HOURS_MS = 12 * 60 * 60 * 1000;

export interface PlayerSessionStats {
  userId: string;
  roundsPlayed: number;
  consecutiveLosses: number;
  consecutiveWins: number;
  consecutiveEscalations: number;
  totalStaked: number;
  totalWon: number;
  lastStake: number;
  avgStake: number;
  /** Sliding window of last 20 settled non-hedged rounds (1 = net win, 0 = loss) */
  recentOutcomes: number[];
  updatedAt: number;
}

export const emptyPlayerSession = (userId: string, now = Date.now()): PlayerSessionStats => ({
  userId,
  roundsPlayed: 0,
  consecutiveLosses: 0,
  consecutiveWins: 0,
  consecutiveEscalations: 0,
  totalStaked: 0,
  totalWon: 0,
  lastStake: 0,
  avgStake: 0,
  recentOutcomes: [],
  updatedAt: now,
});

const clamp = (val: number, min: number, max: number) => Math.max(min, Math.min(max, val));

/** Deterministic FNV-1a 32-bit hash for reproducible per-round RNG rolls and tie-breaking. */
function fnv1a32(input: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d) >>> 0;
  h ^= h >>> 12;
  return h >>> 0;
}

function seededFloat(seedStr: string): number {
  return fnv1a32(seedStr) / 4294967296;
}

/**
 * Updates rolling 12-hour bankroll & cushion state smoothly.
 * Cushion absorbs player payouts beyond target margin and gradually replenishes from surplus profits.
 */
export function update12hRollingBankroll(
  current: Rolling12hStats,
  roundVolume: number,
  roundProfit: number,
  now = Date.now(),
  settings = DEFAULT_HOUSE_RISK_SETTINGS
): Rolling12hStats {
  let stats = { ...current };
  const rolloverPercent = clamp(settings.twelveHourCushionPercent, 5, 50) / 100;

  // Check if 12-hour window has elapsed
  if (now - stats.windowStartMs >= TWELVE_HOURS_MS) {
    const cycleProfit = Math.max(0, stats.windowHouseProfit);
    const newCushion = Math.max(500, Math.round(cycleProfit * rolloverPercent));

    stats = {
      windowStartMs: now,
      windowVolume: 0,
      windowHouseProfit: 0,
      cushionTotal: newCushion,
      cushionRemaining: newCushion,
      cushionPercentLeft: 100,
      status: 'HEALTHY',
      houseWinRate: stats.windowVolume > 0 ? (stats.windowHouseProfit / stats.windowVolume) * 100 : settings.targetHouseMarginPercent,
      lastCycleProfit: cycleProfit,
    };
  }

  // Accumulate volume & profit
  stats.windowVolume += roundVolume;
  stats.windowHouseProfit += roundProfit;

  const standardHouseTake = roundVolume * (settings.targetHouseMarginPercent / 100);

  if (roundVolume > 0 && stats.cushionTotal > 0) {
    if (roundProfit < standardHouseTake) {
      // Player won more than standard allowance -> deduct shortfall from cushion
      const excessPayoutGiven = Math.max(0, standardHouseTake - roundProfit);
      stats.cushionRemaining = Math.max(0, stats.cushionRemaining - excessPayoutGiven);
    } else {
      // House earned surplus above target take -> replenish cushion from surplus
      const surplus = roundProfit - standardHouseTake;
      const dynamicCap = Math.max(stats.cushionTotal, Math.round(Math.max(0, stats.windowHouseProfit) * rolloverPercent));
      stats.cushionTotal = Math.max(stats.cushionTotal, dynamicCap);
      stats.cushionRemaining = Math.min(stats.cushionTotal, stats.cushionRemaining + surplus);
    }
  }

  // Calculate cushion health percentage
  stats.cushionPercentLeft = stats.cushionTotal > 0
    ? clamp(Math.round((stats.cushionRemaining / stats.cushionTotal) * 100), 0, 100)
    : 0;

  // Determine system mode (never trigger full lockdown when house 12h net profit is solidly positive)
  if (stats.cushionPercentLeft <= settings.cushionEmergencyThreshold && stats.windowHouseProfit <= 0) {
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

/**
 * Updates per-player session & streak metrics after a round is settled.
 */
export function updatePlayerSessions(
  sessions: Map<string, PlayerSessionStats>,
  bets: MinimalBet[],
  winningDigit: number,
  now = Date.now()
): void {
  if (bets.length === 0) return;

  const byUser = new Map<string, MinimalBet[]>();
  for (const b of bets) {
    const list = byUser.get(b.userId);
    if (list) list.push(b);
    else byUser.set(b.userId, [b]);
  }

  for (const [userId, userBets] of byUser) {
    const prev = sessions.get(userId) ?? emptyPlayerSession(userId, now);
    const roundStake = userBets.reduce((s, b) => s + b.amount, 0);
    if (roundStake <= 0) continue;

    const roundPayout = userBets.reduce((s, b) => s + b.amount * payoutMultiplier(b.choice, winningDigit), 0);

    // Check if the user placed an unhedged bet (at least 1 digit out of 0..9 yields net profit)
    let canWinAnyDigit = false;
    for (let d = 0; d < 10; d++) {
      const pot = userBets.reduce((s, b) => s + b.amount * payoutMultiplier(b.choice, d), 0);
      if (pot > roundStake) {
        canWinAnyDigit = true;
        break;
      }
    }

    const wonRound = roundPayout > roundStake;
    let consecutiveLosses = prev.consecutiveLosses;
    let consecutiveWins = prev.consecutiveWins;
    let consecutiveEscalations = prev.consecutiveEscalations;
    const recentOutcomes = [...prev.recentOutcomes];

    if (canWinAnyDigit) {
      if (wonRound) {
        consecutiveWins += 1;
        consecutiveLosses = 0;
        consecutiveEscalations = 0;
        recentOutcomes.push(1);
      } else {
        consecutiveLosses += 1;
        consecutiveWins = 0;
        if (prev.roundsPlayed > 0 && prev.lastStake > 0 && roundStake >= prev.lastStake * 1.6) {
          consecutiveEscalations += 1;
        } else {
          consecutiveEscalations = 0;
        }
        recentOutcomes.push(0);
      }
      if (recentOutcomes.length > 20) recentOutcomes.shift();
    }

    const avgStake = prev.roundsPlayed === 0 ? roundStake : prev.avgStake * 0.75 + roundStake * 0.25;

    sessions.set(userId, {
      userId,
      roundsPlayed: prev.roundsPlayed + 1,
      consecutiveLosses,
      consecutiveWins,
      consecutiveEscalations,
      totalStaked: prev.totalStaked + roundStake,
      totalWon: prev.totalWon + roundPayout,
      lastStake: roundStake,
      avgStake,
      recentOutcomes,
      updatedAt: now,
    });
  }
}

/** Keeps only the most recently active players in memory/KV storage. */
export function prunePlayerSessions(
  sessions: Map<string, PlayerSessionStats>,
  maxEntries = 500
): Record<string, PlayerSessionStats> {
  const entries = Array.from(sessions.values())
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, maxEntries);
  const out: Record<string, PlayerSessionStats> = {};
  for (const s of entries) out[s.userId] = s;
  return out;
}

export interface RiskResolutionResult {
  digit: number;
  settledBy: 'algorithm' | 'admin_override';
  reason: string;
  payout: number;
  houseProfit: number;
  houseMarginPercent: number;
}

interface PlayerRoundProfile {
  userId: string;
  stake: number;
  session: PlayerSessionStats;
  winningDigits: number[];
  naturalWinProb: number;
  isHedged: boolean;
  isStakeSpike: boolean;
  isMartingaleDoubling: boolean;
  isHeavy: boolean;
  playerNetContributed: number;
  playerInNetProfit: boolean;
}

/**
 * Core Casino Algorithm: Evaluates all 10 outcomes (0-9) using probabilistic session pacing
 * with NO max-loss cap, guaranteeing long-term house profit while delivering natural wins & losses.
 */
export function resolveRiskOptimizedDigit(
  bets: MinimalBet[],
  naturalDigit: number,
  settings: HouseRiskSettings = DEFAULT_HOUSE_RISK_SETTINGS,
  stats12h: Rolling12hStats = initialRolling12hStats(),
  manualOverride?: { digit?: number | null; choice?: 'BIG' | 'SMALL' | 'GREEN' | 'RED' | 'VIOLET' | null },
  playerSessions?: Map<string, PlayerSessionStats>,
  roundSeed?: string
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
      if (prof > maxProfit || (prof === maxProfit && d === naturalDigit)) {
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

  // Deterministic per-round seed so admin live feed & actual settlement stay consistent
  const betSig = bets.slice(0, 6).map((b) => `${b.userId}:${b.choice}:${b.amount}`).join('|');
  const baseSeed = `${roundSeed ?? 'r'}:${naturalDigit}:${pool}:${bets.length}:${betSig}`;
  const rng01 = seededFloat(`roll:${baseSeed}`);
  const rngTie = seededFloat(`tie:${baseSeed}`);

  // Step 2: Group bets by user and build per-player casino pacing profiles
  const betsByUser = new Map<string, MinimalBet[]>();
  const userStakes = new Map<string, number>();
  for (const b of bets) {
    userStakes.set(b.userId, (userStakes.get(b.userId) || 0) + b.amount);
    const list = betsByUser.get(b.userId);
    if (list) list.push(b);
    else betsByUser.set(b.userId, [b]);
  }
  const distinctPlayers = userStakes.size;

  const isHeavyUser = (userId: string) => {
    const stake = userStakes.get(userId) || 0;
    return stake >= settings.heavyBetThreshold || (pool >= 500 && distinctPlayers > 1 && stake >= pool * 0.45);
  };

  const warmupRounds = Math.max(2, settings.warmupRounds ?? 6);
  const profiles = new Map<string, PlayerRoundProfile>();
  let totalRecoverablePlayerNet = 0;

  for (const [userId, uBets] of betsByUser) {
    const stake = userStakes.get(userId) || 0;
    const session = playerSessions?.get(userId) ?? emptyPlayerSession(userId);
    const winningDigits: number[] = [];

    for (let d = 0; d < 10; d++) {
      const pot = uBets.reduce((s, b) => s + b.amount * payoutMultiplier(b.choice, d), 0);
      if (pot > stake) winningDigits.push(d);
    }

    const naturalWinProb = winningDigits.length / 10;
    const isHedged = winningDigits.length === 0;

    const isStakeSpike =
      session.roundsPlayed >= 2 &&
      session.avgStake > 0 &&
      stake >= session.avgStake * 2.5 &&
      stake >= settings.heavyBetThreshold;

    const isMartingaleDoubling =
      session.consecutiveLosses >= 2 &&
      session.consecutiveEscalations >= 1 &&
      session.lastStake > 0 &&
      stake >= session.lastStake * 1.6;

    const playerNetContributed = Math.max(0, session.totalStaked - session.totalWon);
    totalRecoverablePlayerNet += playerNetContributed;
    const playerInNetProfit = session.totalWon > session.totalStaked;

    profiles.set(userId, {
      userId,
      stake,
      session,
      winningDigits,
      naturalWinProb,
      isHedged,
      isStakeSpike,
      isMartingaleDoubling,
      isHeavy: isHeavyUser(userId),
      playerNetContributed,
      playerInNetProfit,
    });
  }

  // Step 3: Compute solvency budget for this round (how much negative variance house can safely absorb)
  let maxRoundDeficit = 0;
  if (stats12h.status === 'EMERGENCY_LOCKDOWN') {
    maxRoundDeficit = 0;
  } else if (stats12h.status === 'TIGHTENING') {
    maxRoundDeficit = Math.min(
      Math.max(100, stats12h.cushionRemaining * 0.2),
      Math.max(150, settings.heavyBetThreshold * 0.45)
    );
  } else {
    const smallFloor = Math.min(settings.heavyBetThreshold * 0.4, 220);
    const cushionAllowance = Math.max(smallFloor, stats12h.cushionRemaining * 0.4);
    const profitAllowance = Math.max(0, stats12h.windowHouseProfit * 0.12);
    const playerAllowance = totalRecoverablePlayerNet * 0.45;
    maxRoundDeficit = cushionAllowance + profitAllowance + playerAllowance;
  }

  // Step 4: Compute outcomes for all 10 candidate digits (0 through 9)
  interface DigitCandidate {
    digit: number;
    payout: number;
    profit: number;
    marginPercent: number;
    userPayouts: Map<string, number>;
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
    const userPayouts = new Map<string, number>();

    for (const b of bets) {
      const mult = payoutMultiplier(b.choice, d);
      const won = b.amount * mult;
      payout += won;
      userPayouts.set(b.userId, (userPayouts.get(b.userId) || 0) + won);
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
      userPayouts,
      smallPlayerWinAmount: smallWin,
      heavyPlayerWinAmount: heavyWin,
      smallPlayersWonCount: smallWinners.size,
      heavyPlayersWonCount: heavyWinners.size,
    });
  }

  // Helper to pick naturally among near-equivalent digits (preferring naturalDigit if present)
  const pickNaturalVariant = (list: DigitCandidate[]): DigitCandidate => {
    const nat = list.find((c) => c.digit === naturalDigit);
    if (nat && rngTie < 0.65) return nat;
    const idx = Math.floor(rngTie * list.length) % list.length;
    return list[idx];
  };

  // STEP 5: SINGLE-PLAYER MODE (Probabilistic Casino Variance + Guaranteed Long-Run House Profit, NO Max-Loss Cap)
  if (distinctPlayers === 1) {
    const profile = Array.from(profiles.values())[0];
    const {
      session,
      stake,
      naturalWinProb,
      isHedged,
      isStakeSpike,
      isMartingaleDoubling,
      playerNetContributed,
      playerInNetProfit,
    } = profile;

    if (isHedged) {
      const best = [...candidates].sort((a, b) => b.profit - a.profit || (a.digit === naturalDigit ? -1 : 1))[0];
      return {
        digit: best.digit,
        settledBy: 'algorithm',
        reason: 'Hedged single-player bet settled at optimal house retention',
        payout: best.payout,
        houseProfit: best.profit,
        houseMarginPercent: Math.round(best.marginPercent * 10) / 10,
      };
    }

    const winDigits = candidates.filter((c) => c.payout > stake);
    const loseDigits = candidates.filter((c) => c.profit >= 0);

    // Effective margin ramps smoothly from early warm-up to configured targetHouseMarginPercent
    const targetMargin = clamp(settings.targetHouseMarginPercent / 100, 0.10, 0.90);
    const maturity = clamp(session.roundsPlayed / warmupRounds, 0, 1);
    const earlyMargin = Math.max(Math.min(targetMargin, 0.25), targetMargin * 0.65);
    let effectiveMargin = earlyMargin + (targetMargin - earlyMargin) * maturity;

    if (stats12h.status === 'TIGHTENING') effectiveMargin = Math.max(effectiveMargin, Math.min(0.85, targetMargin + 0.12));
    if (stats12h.status === 'EMERGENCY_LOCKDOWN') effectiveMargin = 1.0;

    const avgWinMult = winDigits.reduce((s, c) => s + c.payout / stake, 0) / Math.max(1, winDigits.length);
    const baseWinProb = clamp((1 - effectiveMargin) / Math.max(1.1, avgWinMult), 0.03, naturalWinProb);
    let winProb = baseWinProb;

    // Session RTP feedback loop (purely probabilistic, converges cleanly toward effectiveMargin)
    if (session.roundsPlayed >= 2 && session.totalStaked > 0) {
      const actualRtp = session.totalWon / session.totalStaked;
      const targetRtp = 1 - effectiveMargin;
      const rtpDiff = actualRtp - targetRtp;
      if (rtpDiff > 0.04) {
        // Player is running ahead -> compress win probability so house reclaims edge
        winProb *= clamp(1 - rtpDiff * 1.6, 0.08, 0.78);
      } else if (rtpDiff < -0.10 && !isStakeSpike && !isMartingaleDoubling && !playerInNetProfit) {
        // Gentle probabilistic bump when deeply behind target RTP (bounded relative to target winProb)
        const maxProbCap = Math.min(naturalWinProb, Math.max(0.18, baseWinProb * 1.35));
        winProb = Math.min(maxProbCap, winProb + Math.min(0.08, -rtpDiff * 0.25));
      }
    }

    // Soft probabilistic smoothing after extended losing streaks (keeps gameplay engaging without breaking edge)
    if (!isStakeSpike && !isMartingaleDoubling && !playerInNetProfit && session.consecutiveLosses >= 5) {
      const softNudge = Math.min(0.12, (session.consecutiveLosses - 4) * 0.03);
      const streakCap = targetMargin >= 0.50 ? 0.34 : 0.44;
      const maxProbCap = Math.min(naturalWinProb, naturalWinProb >= 0.4 ? streakCap : naturalWinProb >= 0.2 ? 0.22 : 0.12);
      winProb = Math.min(maxProbCap, winProb + softNudge);
    }

    // Cool down winning streaks and prevent hit-and-run net-positive exits
    if (session.consecutiveWins === 2) winProb *= 0.40;
    else if (session.consecutiveWins >= 3) winProb *= 0.10;

    if (playerInNetProfit) {
      winProb *= session.roundsPlayed <= 2 ? 0.22 : 0.30;
    }

    if (isStakeSpike || isMartingaleDoubling) {
      winProb = Math.min(winProb, baseWinProb * 0.40);
    }

    if (stats12h.status === 'EMERGENCY_LOCKDOWN') {
      winProb = 0;
    }

    // Enforce solvency + smooth retention floor so early winners cannot farm and exit net-positive
    const round0Cap = Math.min(maxRoundDeficit, Math.max(120, settings.heavyBetThreshold * 0.35));
    const effectiveDeficitCap = session.roundsPlayed === 0 ? round0Cap : maxRoundDeficit;
    const spikeMaxDeficit = playerNetContributed * 0.40 + settings.heavyBetThreshold * 0.20;
    const retentionRamp = session.roundsPlayed >= 2 ? clamp((session.roundsPlayed - 1) / 4, 0.25, 1) : 0;
    const minHouseRetentionRatio = retentionRamp * Math.max(0.18, effectiveMargin * 0.55);

    const affordableWinDigits = winDigits.filter((c) => {
      const deficit = Math.max(0, -c.profit);
      if (deficit > effectiveDeficitCap) return false;
      if ((isStakeSpike || isMartingaleDoubling) && deficit > spikeMaxDeficit) return false;
      if (session.roundsPlayed >= 2) {
        const projectedStaked = session.totalStaked + stake;
        const projectedWon = session.totalWon + c.payout;
        if (projectedWon > projectedStaked * (1 - minHouseRetentionRatio)) return false;
      }
      return true;
    });

    const wantWin = rng01 < winProb && affordableWinDigits.length > 0;
    let chosen: DigitCandidate;
    let reason: string;

    if (wantWin) {
      chosen = pickNaturalVariant(affordableWinDigits);
      const tag = session.roundsPlayed < warmupRounds
        ? 'early casino pacing win'
        : `probabilistic variance (${Math.round(winProb * 100)}% chance)`;
      reason = `Single-player ${tag} -> digit #${chosen.digit} (paid ৳${chosen.payout.toFixed(0)})`;
    } else if (loseDigits.length > 0) {
      // For multi-pick bets (e.g. BIG + GREEN), prefer full-retention losing digits over 97%-refund digits
      // so partial refunds don't bleed margin or inflate totalWon and lock out genuine wins.
      const strongLoseDigits = loseDigits.filter((c) => c.marginPercent >= effectiveMargin * 100);
      const playerBehindTarget =
        session.totalStaked > 0 && session.totalWon / session.totalStaked < 1 - effectiveMargin - 0.08;
      const losePool =
        strongLoseDigits.length > 0 && (!playerBehindTarget || rngTie >= 0.20) ? strongLoseDigits : loseDigits;
      chosen = pickNaturalVariant(losePool);
      const tag = affordableWinDigits.length === 0 && winDigits.length > 0
        ? 'house edge & capital lock'
        : `house edge pacing (target ${Math.round(effectiveMargin * 100)}%)`;
      reason = `Single-player ${tag} -> house retained ৳${chosen.profit.toFixed(0)}`;
    } else {
      chosen = [...candidates].sort((a, b) => b.profit - a.profit)[0];
      reason = `Single-player minimum liability -> digit #${chosen.digit}`;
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

  // STEP 6: MULTIPLAYER BOARD (Normalized Per-Player Pacing + Dynamic Margin Catch-Up)
  const targetIdeal = settings.targetHouseMarginPercent;
  const actual12hMargin = stats12h.windowVolume > 0 ? stats12h.houseWinRate : targetIdeal;
  const marginDeficit = targetIdeal - actual12hMargin;
  const allowFriendlyVariance =
    stats12h.status === 'HEALTHY' &&
    stats12h.windowHouseProfit > 0 &&
    marginDeficit <= 2 &&
    rng01 < 0.20;

  let roundTargetMargin = targetIdeal;
  if (stats12h.status === 'EMERGENCY_LOCKDOWN') {
    roundTargetMargin = Math.max(75, settings.maxHouseMarginPercent);
  } else if (stats12h.status === 'TIGHTENING' || marginDeficit > 4) {
    // When cumulative board margin trails target (e.g. balanced multiplayer pools), maximize safe retention
    roundTargetMargin = Math.min(95, Math.max(targetIdeal + 15, settings.maxHouseMarginPercent));
  } else if (allowFriendlyVariance) {
    roundTargetMargin = Math.max(15, targetIdeal - 15);
  }

  const hasNonNegativeCandidate = candidates.some((c) => c.profit >= 0);

  const scoreCandidate = (c: DigitCandidate) => {
    const deficit = Math.max(0, -c.profit);
    if (deficit > maxRoundDeficit) {
      return -10000 - deficit;
    }

    // Never allow a negative-margin round when a non-negative digit exists unless house is ahead & variance rolled
    if (c.profit < 0 && hasNonNegativeCandidate && (!allowFriendlyVariance || marginDeficit > 2 || stats12h.status !== 'HEALTHY')) {
      return -5000 - deficit;
    }

    let score = 0;
    if (c.profit >= 0) {
      score += 100 - Math.abs(c.marginPercent - roundTargetMargin) * 1.5;
    } else {
      score += 35 - Math.abs(c.marginPercent - roundTargetMargin) * 0.7 - (deficit / Math.max(1, pool)) * 65;
    }

    // Normalized per-player pacing so large boards don't drown out the house margin objective
    let pacingSum = 0;
    for (const [uid, prof] of profiles) {
      const won = c.userPayouts.get(uid) || 0;
      const netWon = won > prof.stake;
      const s = prof.session;
      const stakeWeight = prof.stake / Math.max(1, pool);

      if (netWon) {
        if (prof.playerInNetProfit && s.roundsPlayed >= 2) {
          pacingSum -= 60 * Math.max(1 / distinctPlayers, stakeWeight * 2.5);
        } else if (s.consecutiveLosses >= 3 && !prof.isStakeSpike && !prof.isMartingaleDoubling) {
          pacingSum += Math.min(25, (s.consecutiveLosses - 2) * 8) / distinctPlayers;
        }

        const recentWins = s.recentOutcomes.reduce((a, b) => a + b, 0);
        if (s.roundsPlayed < warmupRounds && recentWins < 2 && !prof.playerInNetProfit) {
          pacingSum += 10 / distinctPlayers;
        }

        if (s.consecutiveWins >= 2) {
          pacingSum -= (25 * (s.consecutiveWins - 1)) / distinctPlayers;
        }

        if (prof.isStakeSpike || prof.isMartingaleDoubling) {
          pacingSum -= 140 * (won / Math.max(1, pool));
        }

        if (settings.favorSmallPlayers && !prof.isHeavy && !prof.playerInNetProfit) {
          pacingSum += 8 / distinctPlayers;
        }
        if (prof.isHeavy && (stats12h.status !== 'HEALTHY' || marginDeficit > 4)) {
          pacingSum -= 120 * stakeWeight;
        }
      }
    }
    score += clamp(pacingSum, -45, 20);

    // Natural digit variation so equal-value digits don't repeat robotically
    if (c.digit === naturalDigit) score += 3;
    score += seededFloat(`d:${baseSeed}:${c.digit}`) * 3;

    return score;
  };

  const sorted = [...candidates].sort((a, b) => scoreCandidate(b) - scoreCandidate(a));
  const chosen = sorted[0];

  const reason =
    chosen.profit < 0
      ? `Casino variance payout (${chosen.marginPercent.toFixed(1)}% margin, cushion-backed ৳${Math.abs(chosen.profit).toFixed(0)})`
      : `Balanced casino margin ${chosen.marginPercent.toFixed(1)}% (House kept ৳${chosen.profit.toFixed(0)})`;

  return {
    digit: chosen.digit,
    settledBy: 'algorithm',
    reason,
    payout: chosen.payout,
    houseProfit: chosen.profit,
    houseMarginPercent: Math.round(chosen.marginPercent * 10) / 10,
  };
}
