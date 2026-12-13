export type Choice = 'BIG' | 'SMALL';
export type Digit = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
/** Everything a player can bet on in WinGo: size, colour or an exact number (`N0`–`N9`). */
export type BetPick = Choice | 'GREEN' | 'RED' | 'VIOLET' | `N${Digit}`;
export type RoundStatus = 'open' | 'locked' | 'settled' | 'paused';
export type UserRole = 'player' | 'admin';
export type SettledBy = 'algorithm' | 'admin_override';
export type AdminMode = 'MAX_PROFIT' | 'MANUAL_OVERRIDE' | 'PARI_MUTUEL_PURE';

export type IntervalSeconds = 30 | 60 | 180 | 300;

export interface User {
  id: string;
  username: string;
  balance: number;
  role: UserRole;
  createdAt: string;
}

export interface Bet {
  id: string;
  round_id: string;
  user_id: string;
  username: string;
  choice: BetPick;
  amount: number;
  payout: number;
  created_at: string;
  status: 'pending' | 'won' | 'lost' | 'refunded';
}

export interface Round {
  id: string;
  interval_seconds: IntervalSeconds;
  status: RoundStatus;
  total_big_pool: number;
  total_small_pool: number;
  winning_choice: Choice | null;
  winning_digit: number | null; // 0-4 for SMALL, 5-9 for BIG
  winning_multiplier: number;
  house_profit: number;
  settled_by: SettledBy;
  forced_choice?: Choice | null;
  starts_at: string;
  ends_at: string;
  remaining_seconds: number;
  multiplier_big: number;
  multiplier_small: number;
}

export interface TimerTickPayload {
  roundId: string;
  intervalSeconds: IntervalSeconds;
  remainingSeconds: number;
  status: RoundStatus;
}

export interface OddsUpdatePayload {
  roundId: string;
  intervalSeconds: IntervalSeconds;
  totalBig: number;
  totalSmall: number;
  multiplierBig: number;
  multiplierSmall: number;
}

export interface RoundResultPayload {
  roundId: string;
  intervalSeconds: IntervalSeconds;
  winningChoice: Choice;
  winningDigit: number;
  multiplier: number;
  userPayout: number;
  isWinner: boolean;
  totalBig: number;
  totalSmall: number;
  houseProfit: number;
  settledBy: SettledBy;
  userBalances?: Record<string, number>;
  userOutcomes?: Record<
    string,
    {
      outcome: 'won' | 'lost';
      winAmount: number;
      lossAmount: number;
      choice: BetPick;
      stake: number;
      multiplier: number;
    }
  >;
}

export interface AdminLiveFeedPayload {
  intervalSeconds: IntervalSeconds;
  currentRoundPool: number;
  liabilityBig: number;
  liabilitySmall: number;
  projectedAdminProfitIfBig: number;
  projectedAdminProfitIfSmall: number;
  autoSelectedWinner: Choice;
  override?: { choice: Choice | 'GREEN' | 'RED' | 'VIOLET' | null; digit: number | null; color?: 'GREEN' | 'RED' | 'VIOLET' | null } | null;
  algoSuggestion?: { choice: Choice; digit: number; maxProfit: number; minLiability: number } | null;
  riskReason?: string;
}

export interface HouseRiskSettings {
  targetHouseMarginPercent: number; // default 60% (target house retention over time)
  minHouseMarginPercent: number; // default 50%
  maxHouseMarginPercent: number; // default 70%
  heavyBetThreshold: number; // default 500 BDT
  twelveHourCushionPercent: number; // default 20%
  cushionTightenThreshold: number; // default 10%
  cushionEmergencyThreshold: number; // default 5%
  favorSmallPlayers: boolean; // default true
  warmupRounds?: number; // default 6 (early session pacing rounds)
}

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

export interface GameSettings {
  houseCutPercent: number; // default 5.0 (1.0% - 20.0%)
  adminMode: AdminMode;
  manualOverrideChoice: Record<IntervalSeconds, Choice | 'GREEN' | 'RED' | 'VIOLET' | null>;
  manualOverrideDigit?: Record<IntervalSeconds, number | null>;
  isPaused: Record<IntervalSeconds, boolean>;
  marketBotsEnabled: boolean;
  houseRisk?: HouseRiskSettings;
}

export interface PlatformStats {
  totalVolume: number;
  netAdminProfit: number;
  dailyHouseProfit?: number;
  monthlyHouseProfit?: number;
  liveBoardRunningProfit?: number;
  activePlayers: number;
  currentOpenLiability: number;
  rolling12h?: Rolling12hStats;
}

export interface StateSyncPayload {
  currentUser: User;
  usersList: User[];
  settings: GameSettings;
  stats: PlatformStats;
  rounds: Record<IntervalSeconds, Round>;
  recentHistory: Record<IntervalSeconds, Round[]>;
  userBets: Bet[];
  allRecentRoundsAudit: Round[];
  liveFeed?: Record<IntervalSeconds, AdminLiveFeedPayload>;
}

export interface LiveFeedBet {
  id: string;
  username: string;
  choice: BetPick;
  amount: number;
  time: string;
  intervalSeconds: IntervalSeconds;
}
