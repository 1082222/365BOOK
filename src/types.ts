export type UserRole = 'USER' | 'ADMIN';
export type AccountMode = 'DEMO_POINTS' | 'VERIFIED_REAL';
export type KycStatus = 'UNVERIFIED' | 'PENDING' | 'VERIFIED';

export interface UserProfile {
  id: string;
  loginId: string;
  role: UserRole;
  fullName: string;
  countryCode: string;
  mobileNumber?: string; // Never exposed publicly; only own profile or admin
  maskedMobile?: string;
  mustChangePassword: boolean;
  walletBalance: number;
  totalDeposits: number;
  totalWithdrawals: number;
  totalWinnings: number;
  ageVerified: boolean;
  jurisdiction: string;
  accountMode: AccountMode;
  kycStatus: KycStatus;
  kycDocumentRef?: string;
  isActive: boolean;
  sequenceOrder: number;
}

export type MatchStatus = 'LIVE' | 'UPCOMING' | 'COMPLETED';

export type LeagueCategory =
  | 'International Cricket'
  | 'T20 Leagues'
  | 'Test Matches'
  | 'One Day Matches'
  | 'Domestic Cricket';

export type MatchFilterCategory =
  | 'In-Play'
  | 'Today'
  | 'Early'
  | 'Champion'
  | 'Other Competitions';

export type MarketCategory = 'MATCH' | 'OVER_FANCY';
export type MarketType = 'MATCH_WINNER' | 'TOSS_WINNER' | 'OVER_FANCY';
export type MarketResultStatus = 'PENDING' | 'PASS' | 'FAIL';
export type TeamSide = 'TEAM1' | 'TEAM2';
export type InningsNumber = 1 | 2;

export interface CricketMarket {
  id: string;
  matchId: string;
  name: string;
  category: MarketCategory;
  marketType?: MarketType;
  innings?: InningsNumber; // 1 = First Innings, 2 = Second Innings (for OVER_FANCY)
  overNumber?: number;
  sessionValue: string;
  currentTarget: string;
  // Over Fancy YES / NO ratios (also legacy fallback)
  yesRatio: number;
  noRatio: number;
  yesActive: boolean;
  noActive: boolean;
  // Team A & Team B BACK / LAY ratios for Match Winner & Toss Winner
  team1BackRatio?: number;
  team1LayRatio?: number;
  team2BackRatio?: number;
  team2LayRatio?: number;
  team1BackActive?: boolean;
  team1LayActive?: boolean;
  team2BackActive?: boolean;
  team2LayActive?: boolean;
  // Settlement state
  isLocked: boolean;
  isSuspended: boolean;
  resultStatus: MarketResultStatus;
  winningTeam?: TeamSide;
  winningTeamName?: string;
  isSettled: boolean;
  settledByAdmin?: string;
  resultNote?: string;
}

export interface CricketMatch {
  id: string;
  team1Name: string;
  team1Short: string;
  team1Logo: string;
  team2Name: string;
  team2Short: string;
  team2Logo: string;
  seriesName: string;
  leagueCategory: LeagueCategory;
  filterCategory: MatchFilterCategory;
  format: 'T20' | 'ODI' | 'TEST';
  status: MatchStatus;
  isActive: boolean;
  allMarketsLocked: boolean;
  battingTeam: string;
  currentInnings?: InningsNumber;
  currentScore: number;
  wickets: number;
  currentOver: string;
  innings1Score?: number;
  innings1Wickets?: number;
  innings1Over?: string;
  innings2Score?: number;
  innings2Wickets?: number;
  innings2Over?: string;
  targetScore?: number;
  matchResult: string;
  markets: CricketMarket[];
  sequenceOrder: number;
}

export type BetSelection = 'YES' | 'NO' | 'BACK' | 'LAY';
export type BetStatus = 'PENDING' | 'PASS' | 'FAIL' | 'REFUNDED';

export interface BetRecord {
  id: string;
  transactionId: string;
  idempotencyKey: string;
  userId: string;
  userFullName: string;
  matchId: string;
  matchName: string;
  marketId: string;
  marketName: string;
  marketCategory: MarketCategory;
  innings?: InningsNumber;
  teamSide?: TeamSide;
  teamNameSnapshot?: string;
  sessionSnapshot: string;
  selection: BetSelection;
  stake: number;
  acceptedRatio: number;
  potentialReturn: number;
  payoutAmount: number;
  status: BetStatus;
  sequenceOrder: number;
}

export type TransactionType =
  | 'ADMIN_CREDIT'
  | 'ADMIN_DEBIT'
  | 'BET_STAKE'
  | 'BET_WIN'
  | 'BET_REFUND'
  | 'WITHDRAWAL_HOLD'
  | 'WITHDRAWAL_APPROVED'
  | 'WITHDRAWAL_REFUND';

export interface WalletTransaction {
  id: string;
  transactionId: string;
  userId: string;
  userFullName: string;
  type: TransactionType;
  amount: number;
  balanceBefore: number;
  balanceAfter: number;
  referenceId: string;
  remarks: string;
  actorName: string;
  sequenceOrder: number;
}

export type WithdrawalStatus = 'PENDING' | 'APPROVED' | 'REJECTED';
export type PayoutMethod = 'UPI' | 'BANK';

export interface WithdrawalRequest {
  id: string;
  transactionId: string;
  paymentReferenceNumber: string;
  userId: string;
  userFullName: string;
  userMobile?: string; // Admin-only
  amount: number;
  payoutMethod: PayoutMethod;
  payoutDetails: string;
  maskedPayoutDetails?: string;
  upiId?: string; // Admin-only raw UPI ID or 10-digit UPI number
  accountHolderName?: string;
  bankName?: string;
  accountNumber?: string; // Admin-only full bank account number
  maskedAccountNumber?: string;
  ifscCode?: string;
  status: WithdrawalStatus;
  isSimulated?: boolean;
  adminRemarks: string;
  sequenceOrder: number;
}

export interface AuditLogEntry {
  id: string;
  sequenceOrder: number;
  actorId: string;
  actorName: string;
  category:
    | 'SCORE'
    | 'SESSION'
    | 'RATIO'
    | 'SETTLEMENT'
    | 'MATCH'
    | 'WALLET'
    | 'WITHDRAWAL'
    | 'AUTH'
    | 'SYSTEM';
  action: string;
  targetName: string;
  details: string;
}

export interface NotificationItem {
  id: string;
  userId: string;
  title: string;
  message: string;
  category: 'BET' | 'WALLET' | 'WITHDRAWAL' | 'MATCH' | 'SYSTEM';
  isRead: boolean;
  sequenceOrder: number;
}

export interface AnnouncementItem {
  id: string;
  title: string;
  message: string;
  priority: 'STANDARD' | 'IMPORTANT';
  isActive: boolean;
  sequenceOrder: number;
}

export interface SupportTicket {
  id: string;
  ticketCode: string;
  userId: string;
  userFullName: string;
  subject: string;
  message: string;
  status: 'OPEN' | 'RESOLVED';
  adminReply: string;
  sequenceOrder: number;
}

export interface AdminOverviewStats {
  totalUsers: number;
  activeMatches: number;
  liveMatches: number;
  pendingBets: number;
  totalBetsCount: number;
  pendingWithdrawals: number;
  pendingWithdrawalAmount: number;
  totalUserWalletLiquidity: number;
  settledWinsCount: number;
  openSupportTickets: number;
}
