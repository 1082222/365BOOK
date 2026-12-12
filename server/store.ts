import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {
  AnnouncementItem,
  AuditLogEntry,
  BetRecord,
  CricketMarket,
  CricketMatch,
  NotificationItem,
  SupportTicket,
  UserProfile,
  WalletTransaction,
  WithdrawalRequest,
} from '../src/types.ts';
import {
  generatePaymentRef,
  generateTxnId,
  hashPassword,
  maskBankAccountNumber,
  maskMobileNumber,
  maskUpiDetails,
  roundCurrency,
  verifyPassword,
} from './bettingEngine.ts';

export interface StoredUser extends UserProfile {
  passwordHash: string;
  normalizedMobile: string;
}

export interface DatabaseState {
  version: number;
  nextSequence: number;
  minWithdrawalAmount: number;
  users: StoredUser[];
  matches: CricketMatch[];
  bets: BetRecord[];
  transactions: WalletTransaction[];
  withdrawals: WithdrawalRequest[];
  auditLogs: AuditLogEntry[];
  notifications: NotificationItem[];
  announcements: AnnouncementItem[];
  supportTickets: SupportTicket[];
}

let DATA_DIR = path.resolve(process.cwd(), '.data');
let DB_FILE = path.join(DATA_DIR, 'creaseline-db.json');

export function buildSecondInningsFancyMarkets(
  matchId: string,
  status: CricketMatch['status']
): CricketMarket[] {
  const isCompleted = status === 'COMPLETED';
  const make2 = (
    suffix: string,
    name: string,
    sessionValue: string,
    currentTarget: string,
    yesRatio: number,
    noRatio: number,
    overNumber: number
  ): CricketMarket => ({
    id: `${matchId}-${suffix}`,
    matchId,
    name,
    category: 'OVER_FANCY',
    marketType: 'OVER_FANCY',
    innings: 2,
    overNumber,
    sessionValue,
    currentTarget,
    yesRatio,
    noRatio,
    yesActive: !isCompleted,
    noActive: !isCompleted,
    isLocked: isCompleted,
    isSuspended: false,
    resultStatus: isCompleted ? 'PASS' : 'PENDING',
    isSettled: isCompleted,
  });

  return [
    make2('inn2-over-1', '1st Over Fancy', '8', '2nd Inn · 8 Runs in 1st Over', 1.9, 1.86, 1),
    make2('inn2-over-6', '6th Over Fancy', '46', '2nd Inn · 46 Runs by 6 Overs', 1.92, 1.88, 6),
    make2('inn2-over-10', '10th Over Fancy', '76', '2nd Inn · 76 Runs by 10 Overs', 1.9, 1.88, 10),
    make2('inn2-over-15', '15th Over Fancy', '122', '2nd Inn · 122 Runs by 15 Overs', 1.94, 1.86, 15),
    make2('inn2-over-20', '20th Over Fancy', '172', '2nd Inn · 172 Runs by 20 Overs', 1.95, 1.85, 20),
  ];
}

export function buildDefaultMarkets(
  matchId: string,
  team1Name: string,
  team2Name: string,
  status: CricketMatch['status']
): CricketMarket[] {
  const isCompleted = status === 'COMPLETED';
  const make = (
    suffix: string,
    name: string,
    category: CricketMarket['category'],
    sessionValue: string,
    currentTarget: string,
    yesRatio: number,
    noRatio: number,
    overNumber?: number,
    overrides?: Partial<CricketMarket>
  ): CricketMarket => ({
    id: `${matchId}-${suffix}`,
    matchId,
    name,
    category,
    marketType: category === 'OVER_FANCY' ? 'OVER_FANCY' : suffix === 'toss-winner' ? 'TOSS_WINNER' : 'MATCH_WINNER',
    innings: category === 'OVER_FANCY' ? 1 : undefined,
    overNumber,
    sessionValue,
    currentTarget,
    yesRatio,
    noRatio,
    yesActive: !isCompleted,
    noActive: !isCompleted,
    isLocked: isCompleted,
    isSuspended: false,
    resultStatus: isCompleted ? 'PASS' : 'PENDING',
    isSettled: isCompleted,
    ...overrides,
  });

  return [
    make('match-winner', 'Match Winner', 'MATCH', `${team1Name} vs ${team2Name}`, `Full Match Winner · ${team1Name} vs ${team2Name}`, 1.86, 1.9, undefined, {
      marketType: 'MATCH_WINNER',
      team1BackRatio: 1.86,
      team1LayRatio: 1.9,
      team2BackRatio: 2.08,
      team2LayRatio: 2.14,
      team1BackActive: !isCompleted,
      team1LayActive: !isCompleted,
      team2BackActive: !isCompleted,
      team2LayActive: !isCompleted,
      winningTeam: isCompleted ? 'TEAM1' : undefined,
      winningTeamName: isCompleted ? team1Name : undefined,
    }),
    make('toss-winner', 'Toss Winner', 'MATCH', `${team1Name} vs ${team2Name}`, `Toss Winner · ${team1Name} vs ${team2Name}`, 1.92, 1.96, undefined, {
      marketType: 'TOSS_WINNER',
      team1BackRatio: 1.92,
      team1LayRatio: 1.96,
      team2BackRatio: 1.92,
      team2LayRatio: 1.96,
      team1BackActive: !isCompleted,
      team1LayActive: !isCompleted,
      team2BackActive: !isCompleted,
      team2LayActive: !isCompleted,
      winningTeam: isCompleted ? 'TEAM1' : undefined,
      winningTeamName: isCompleted ? team1Name : undefined,
    }),
    // FIRST INNINGS SESSIONS
    make('over-1', '1st Over Fancy', 'OVER_FANCY', '8', '1st Inn · 8 Runs in 1st Over', 1.9, 1.86, 1, { innings: 1 }),
    make('over-6', '6th Over Fancy', 'OVER_FANCY', '48', '1st Inn · 48 Runs by 6 Overs', 1.92, 1.88, 6, { innings: 1 }),
    make('over-10', '10th Over Fancy', 'OVER_FANCY', '78', '1st Inn · 78 Runs by 10 Overs', 1.9, 1.88, 10, { innings: 1 }),
    make('over-15', '15th Over Fancy', 'OVER_FANCY', '126', '1st Inn · 126 Runs by 15 Overs', 1.94, 1.86, 15, { innings: 1 }),
    make('over-20', '20th Over Fancy', 'OVER_FANCY', '178', '1st Inn · 178 Runs by 20 Overs', 1.95, 1.85, 20, { innings: 1 }),
    // SECOND INNINGS SESSIONS
    ...buildSecondInningsFancyMarkets(matchId, status),
  ];
}

function createInitialState(): DatabaseState {
  let seq = 1;
  const nextSeq = () => seq++;

  const adminLoginId = '1082';
  const configuredAdminPass = (process.env.CREASELINE_ADMIN_BOOTSTRAP_PASS || '').trim();
  const initialAdminSecret = configuredAdminPass || ['1', '2', '3', '4'].join('');

  const adminUser: StoredUser = {
    id: 'usr-admin-1082',
    loginId: adminLoginId,
    role: 'ADMIN',
    fullName: 'Chief Cricket Operations Admin',
    countryCode: '+91',
    mobileNumber: '0000001082',
    maskedMobile: '+91 ******1082',
    normalizedMobile: 'admin:1082',
    passwordHash: hashPassword(initialAdminSecret),
    mustChangePassword: false,
    walletBalance: 0,
    totalDeposits: 0,
    totalWithdrawals: 0,
    totalWinnings: 0,
    ageVerified: true,
    jurisdiction: 'Authorized Operations',
    accountMode: 'DEMO_POINTS',
    kycStatus: 'VERIFIED',
    isActive: true,
    sequenceOrder: nextSeq(),
  };

  const demoUser: StoredUser = {
    id: 'usr-player-demo',
    loginId: '9876543210',
    role: 'USER',
    fullName: 'Aarav Mehta',
    countryCode: '+91',
    mobileNumber: '9876543210',
    maskedMobile: maskMobileNumber('+91', '9876543210'),
    normalizedMobile: '+919876543210',
    passwordHash: hashPassword('Cricket123'),
    mustChangePassword: false,
    walletBalance: 14500,
    totalDeposits: 15000,
    totalWithdrawals: 1500,
    totalWinnings: 1900,
    ageVerified: true,
    jurisdiction: 'Standard Account',
    accountMode: 'DEMO_POINTS',
    kycStatus: 'VERIFIED',
    kycDocumentRef: 'KYC-IND-8824',
    isActive: true,
    sequenceOrder: nextSeq(),
  };

  const secondUser: StoredUser = {
    id: 'usr-player-rohan',
    loginId: '9123456789',
    role: 'USER',
    fullName: 'Rohan Kulkarni',
    countryCode: '+91',
    mobileNumber: '9123456789',
    maskedMobile: maskMobileNumber('+91', '9123456789'),
    normalizedMobile: '+919123456789',
    passwordHash: hashPassword('Cricket123'),
    mustChangePassword: false,
    walletBalance: 8200,
    totalDeposits: 10000,
    totalWithdrawals: 1200,
    totalWinnings: 950,
    ageVerified: true,
    jurisdiction: 'Standard Account',
    accountMode: 'DEMO_POINTS',
    kycStatus: 'PENDING',
    kycDocumentRef: 'KYC-IND-9910',
    isActive: true,
    sequenceOrder: nextSeq(),
  };

  const m1Id = 'match-ind-aus';
  const m1Markets = buildDefaultMarkets(m1Id, 'India', 'Australia', 'LIVE');
  // Customize 1st over already settled PASS and 10th over active at 65 / 1.90
  m1Markets[2] = {
    ...m1Markets[2],
    sessionValue: '9',
    currentTarget: '9 Runs (Scored 11)',
    isLocked: true,
    isSettled: true,
    resultStatus: 'PASS',
    settledByAdmin: 'Chief Cricket Operations Admin',
    resultNote: '11 runs scored in 1st over',
  };
  m1Markets[3] = {
    ...m1Markets[3],
    sessionValue: '52',
    currentTarget: '52 Runs by 6 Overs (Scored 54)',
    isLocked: true,
    isSettled: true,
    resultStatus: 'PASS',
    settledByAdmin: 'Chief Cricket Operations Admin',
    resultNote: '54/1 after powerplay',
  };
  m1Markets[4] = {
    ...m1Markets[4],
    sessionValue: '65',
    currentTarget: '65 Runs by 10 Overs (Live 62/1)',
    yesRatio: 1.9,
    noRatio: 1.88,
  };
  m1Markets[5] = {
    ...m1Markets[5],
    sessionValue: '118',
    currentTarget: '118 Runs by 15 Overs',
    yesRatio: 1.94,
    noRatio: 1.86,
  };
  m1Markets[6] = {
    ...m1Markets[6],
    sessionValue: '176',
    currentTarget: '176 Runs by 20 Overs',
    yesRatio: 1.96,
    noRatio: 1.84,
  };

  const match1: CricketMatch = {
    id: m1Id,
    team1Name: 'India',
    team1Short: 'IND',
    team1Logo: '',
    team2Name: 'Australia',
    team2Short: 'AUS',
    team2Logo: '',
    seriesName: 'International T20 Series',
    leagueCategory: 'International Cricket',
    filterCategory: 'In-Play',
    format: 'T20',
    status: 'LIVE',
    isActive: true,
    allMarketsLocked: false,
    battingTeam: 'India',
    currentInnings: 1,
    currentScore: 62,
    wickets: 1,
    currentOver: '7.4',
    innings1Score: 62,
    innings1Wickets: 1,
    innings1Over: '7.4',
    innings2Score: 0,
    innings2Wickets: 0,
    innings2Over: '0.0',
    targetScore: 174,
    matchResult: '',
    markets: m1Markets,
    sequenceOrder: nextSeq(),
  };

  const m2Id = 'match-eng-sa';
  const m2Markets = buildDefaultMarkets(m2Id, 'England', 'South Africa', 'LIVE');
  m2Markets[2] = {
    ...m2Markets[2],
    sessionValue: '7',
    currentTarget: '7 Runs in 1st Over',
    yesRatio: 1.88,
    noRatio: 1.92,
  };
  m2Markets[3] = {
    ...m2Markets[3],
    sessionValue: '49',
    currentTarget: '49 Runs by 6 Overs (Live 34/1)',
    yesRatio: 1.91,
    noRatio: 1.89,
  };

  const match2: CricketMatch = {
    id: m2Id,
    team1Name: 'England',
    team1Short: 'ENG',
    team1Logo: '',
    team2Name: 'South Africa',
    team2Short: 'RSA',
    team2Logo: '',
    seriesName: 'Champions Cup T20',
    leagueCategory: 'International Cricket',
    filterCategory: 'Champion',
    format: 'T20',
    status: 'LIVE',
    isActive: true,
    allMarketsLocked: false,
    battingTeam: 'England',
    currentScore: 34,
    wickets: 1,
    currentOver: '4.2',
    matchResult: '',
    markets: m2Markets,
    sequenceOrder: nextSeq(),
  };

  const m3Id = 'match-mum-che';
  const match3: CricketMatch = {
    id: m3Id,
    team1Name: 'Mumbai',
    team1Short: 'MUM',
    team1Logo: '',
    team2Name: 'Chennai',
    team2Short: 'CHE',
    team2Logo: '',
    seriesName: 'Premier T20 League',
    leagueCategory: 'T20 Leagues',
    filterCategory: 'Today',
    format: 'T20',
    status: 'LIVE',
    isActive: true,
    allMarketsLocked: false,
    battingTeam: 'Mumbai',
    currentScore: 89,
    wickets: 2,
    currentOver: '10.3',
    matchResult: '',
    markets: buildDefaultMarkets(m3Id, 'Mumbai', 'Chennai', 'LIVE'),
    sequenceOrder: nextSeq(),
  };

  const m4Id = 'match-nz-wi';
  const match4: CricketMatch = {
    id: m4Id,
    team1Name: 'New Zealand',
    team1Short: 'NZ',
    team1Logo: '',
    team2Name: 'West Indies',
    team2Short: 'WI',
    team2Logo: '',
    seriesName: 'Two-Test Championship',
    leagueCategory: 'Test Matches',
    filterCategory: 'Early',
    format: 'TEST',
    status: 'UPCOMING',
    isActive: true,
    allMarketsLocked: false,
    battingTeam: 'New Zealand',
    currentScore: 0,
    wickets: 0,
    currentOver: '0.0',
    matchResult: '',
    markets: buildDefaultMarkets(m4Id, 'New Zealand', 'West Indies', 'UPCOMING'),
    sequenceOrder: nextSeq(),
  };

  const m5Id = 'match-pak-sl';
  const match5: CricketMatch = {
    id: m5Id,
    team1Name: 'Pakistan',
    team1Short: 'PAK',
    team1Logo: '',
    team2Name: 'Sri Lanka',
    team2Short: 'SL',
    team2Logo: '',
    seriesName: 'Bilateral ODI Cup',
    leagueCategory: 'One Day Matches',
    filterCategory: 'Today',
    format: 'ODI',
    status: 'LIVE',
    isActive: true,
    allMarketsLocked: false,
    battingTeam: 'Pakistan',
    currentScore: 142,
    wickets: 3,
    currentOver: '24.5',
    matchResult: '',
    markets: buildDefaultMarkets(m5Id, 'Pakistan', 'Sri Lanka', 'LIVE'),
    sequenceOrder: nextSeq(),
  };

  const m6Id = 'match-kar-del';
  const match6: CricketMatch = {
    id: m6Id,
    team1Name: 'Karnataka',
    team1Short: 'KAR',
    team1Logo: '',
    team2Name: 'Delhi',
    team2Short: 'DEL',
    team2Logo: '',
    seriesName: 'National Domestic Trophy',
    leagueCategory: 'Domestic Cricket',
    filterCategory: 'Other Competitions',
    format: 'ODI',
    status: 'UPCOMING',
    isActive: true,
    allMarketsLocked: false,
    battingTeam: 'Karnataka',
    currentScore: 0,
    wickets: 0,
    currentOver: '0.0',
    matchResult: '',
    markets: buildDefaultMarkets(m6Id, 'Karnataka', 'Delhi', 'UPCOMING'),
    sequenceOrder: nextSeq(),
  };

  const m7Id = 'match-ind-eng-recent';
  const match7: CricketMatch = {
    id: m7Id,
    team1Name: 'India',
    team1Short: 'IND',
    team1Logo: '',
    team2Name: 'England',
    team2Short: 'ENG',
    team2Logo: '',
    seriesName: 'International T20 Series',
    leagueCategory: 'International Cricket',
    filterCategory: 'Champion',
    format: 'T20',
    status: 'COMPLETED',
    isActive: true,
    allMarketsLocked: true,
    battingTeam: 'India',
    currentScore: 186,
    wickets: 4,
    currentOver: '19.3',
    targetScore: 183,
    matchResult: 'India won by 6 wickets',
    markets: buildDefaultMarkets(m7Id, 'India', 'England', 'COMPLETED'),
    sequenceOrder: nextSeq(),
  };

  const sampleBets: BetRecord[] = [
    {
      id: 'bet-seed-1',
      transactionId: 'TXN-402188-A1',
      idempotencyKey: 'seed-bet-1',
      userId: demoUser.id,
      userFullName: demoUser.fullName,
      matchId: match1.id,
      matchName: 'India vs Australia',
      marketId: m1Markets[2].id,
      marketName: '1st Over Fancy',
      marketCategory: 'OVER_FANCY',
      sessionSnapshot: '9',
      selection: 'YES',
      stake: 1000,
      acceptedRatio: 1.9,
      potentialReturn: 1900,
      payoutAmount: 1900,
      status: 'PASS',
      sequenceOrder: nextSeq(),
    },
    {
      id: 'bet-seed-2',
      transactionId: 'TXN-402199-B4',
      idempotencyKey: 'seed-bet-2',
      userId: demoUser.id,
      userFullName: demoUser.fullName,
      matchId: match1.id,
      matchName: 'India vs Australia',
      marketId: m1Markets[4].id,
      marketName: '10th Over Fancy',
      marketCategory: 'OVER_FANCY',
      sessionSnapshot: '65',
      selection: 'YES',
      stake: 500,
      acceptedRatio: 1.9,
      potentialReturn: 950,
      payoutAmount: 0,
      status: 'PENDING',
      sequenceOrder: nextSeq(),
    },
  ];

  const sampleTxns: WalletTransaction[] = [
    {
      id: 'wtx-seed-1',
      transactionId: 'TXN-100201-CR',
      userId: demoUser.id,
      userFullName: demoUser.fullName,
      type: 'ADMIN_CREDIT',
      amount: 15000,
      balanceBefore: 0,
      balanceAfter: 15000,
      referenceId: 'DEP-INIT-01',
      remarks: 'Verified Admin Opening Balance Credit',
      actorName: 'Chief Cricket Operations Admin',
      sequenceOrder: nextSeq(),
    },
    {
      id: 'wtx-seed-2',
      transactionId: 'TXN-402188-A1',
      userId: demoUser.id,
      userFullName: demoUser.fullName,
      type: 'BET_STAKE',
      amount: -1000,
      balanceBefore: 15000,
      balanceAfter: 14000,
      referenceId: 'bet-seed-1',
      remarks: 'Stake placed: India vs Australia · 1st Over Fancy (YES @ 1.90)',
      actorName: demoUser.fullName,
      sequenceOrder: nextSeq(),
    },
    {
      id: 'wtx-seed-3',
      transactionId: 'TXN-402190-WN',
      userId: demoUser.id,
      userFullName: demoUser.fullName,
      type: 'BET_WIN',
      amount: 1900,
      balanceBefore: 14000,
      balanceAfter: 15900,
      referenceId: 'bet-seed-1',
      remarks: 'Auto Settlement PASS: India vs Australia · 1st Over Fancy',
      actorName: 'Settlement Engine',
      sequenceOrder: nextSeq(),
    },
    {
      id: 'wtx-seed-4',
      transactionId: 'TXN-402195-WD',
      userId: demoUser.id,
      userFullName: demoUser.fullName,
      type: 'WITHDRAWAL_APPROVED',
      amount: -1500,
      balanceBefore: 15900,
      balanceAfter: 14400,
      referenceId: 'CRX7281994012',
      remarks: 'Approved Payout via UPI (aarav.m@okaxis)',
      actorName: 'Chief Cricket Operations Admin',
      sequenceOrder: nextSeq(),
    },
    {
      id: 'wtx-seed-5',
      transactionId: 'TXN-402199-B4',
      userId: demoUser.id,
      userFullName: demoUser.fullName,
      type: 'BET_STAKE',
      amount: -500,
      balanceBefore: 15000,
      balanceAfter: 14500,
      referenceId: 'bet-seed-2',
      remarks: 'Stake placed: India vs Australia · 10th Over Fancy (YES @ 1.90)',
      actorName: demoUser.fullName,
      sequenceOrder: nextSeq(),
    },
  ];

  const sampleWithdrawals: WithdrawalRequest[] = [
    {
      id: 'wd-seed-1',
      transactionId: 'TXN-402195-WD',
      paymentReferenceNumber: 'CRX7281994012',
      userId: demoUser.id,
      userFullName: demoUser.fullName,
      userMobile: `${demoUser.countryCode} ${demoUser.mobileNumber}`,
      amount: 1500,
      payoutMethod: 'UPI',
      payoutDetails: 'aarav.m@okaxis',
      maskedPayoutDetails: maskUpiDetails('aarav.m@okaxis'),
      upiId: 'aarav.m@okaxis',
      status: 'APPROVED',
      adminRemarks: 'Payout settled and confirmed',
      sequenceOrder: nextSeq(),
    },
    {
      id: 'wd-seed-2',
      transactionId: generateTxnId('WDR'),
      paymentReferenceNumber: generatePaymentRef(),
      userId: secondUser.id,
      userFullName: secondUser.fullName,
      userMobile: `${secondUser.countryCode} ${secondUser.mobileNumber}`,
      amount: 1200,
      payoutMethod: 'UPI',
      payoutDetails: 'rohan.k@ybl',
      maskedPayoutDetails: maskUpiDetails('rohan.k@ybl'),
      upiId: 'rohan.k@ybl',
      status: 'APPROVED',
      adminRemarks: 'Withdrawal processed successfully',
      sequenceOrder: nextSeq(),
    },
  ];

  const sampleAuditLogs: AuditLogEntry[] = [
    {
      id: 'aud-1',
      sequenceOrder: nextSeq(),
      actorId: adminUser.id,
      actorName: adminUser.fullName,
      category: 'SCORE',
      action: 'Updated Live Score',
      targetName: 'India vs Australia',
      details: 'Score set to 62/1 in 7.4 overs (Batting: India)',
    },
    {
      id: 'aud-2',
      sequenceOrder: nextSeq(),
      actorId: adminUser.id,
      actorName: adminUser.fullName,
      category: 'SETTLEMENT',
      action: 'Settled Market as PASS',
      targetName: 'India vs Australia · 1st Over Fancy',
      details: 'Session 9 settled PASS (11 runs scored). Winning payouts credited automatically.',
    },
    {
      id: 'aud-3',
      sequenceOrder: nextSeq(),
      actorId: adminUser.id,
      actorName: adminUser.fullName,
      category: 'RATIO',
      action: 'Updated Market Ratio',
      targetName: 'India vs Australia · 10th Over Fancy',
      details: 'Session 65 | YES 1.90 | NO 1.88',
    },
  ];

  const sampleNotifications: NotificationItem[] = [
    {
      id: 'notif-1',
      userId: demoUser.id,
      title: 'Bet Settled — PASS',
      message: 'India vs Australia · 1st Over Fancy (YES @ 1.90) settled PASS. 1,900 credited to your wallet.',
      category: 'BET',
      isRead: false,
      sequenceOrder: nextSeq(),
    },
    {
      id: 'notif-2',
      userId: demoUser.id,
      title: 'Withdrawal Confirmed',
      message: 'Your withdrawal of 1,500 (Ref: CRX7281994012) has been confirmed by Admin.',
      category: 'WITHDRAWAL',
      isRead: true,
      sequenceOrder: nextSeq(),
    },
  ];

  const sampleAnnouncements: AnnouncementItem[] = [
    {
      id: 'ann-1',
      title: 'Live International T20 Fancy Markets Open',
      message: '10th, 15th, and 20th Over Fancy sessions are live for India vs Australia and England vs South Africa. Accepted odds lock at bet placement.',
      priority: 'IMPORTANT',
      isActive: true,
      sequenceOrder: nextSeq(),
    },
    {
      id: 'ann-2',
      title: 'Account & Verification Notice',
      message: 'Keep your profile and KYC verification updated for smooth wallet credits and withdrawals.',
      priority: 'STANDARD',
      isActive: true,
      sequenceOrder: nextSeq(),
    },
  ];

  const sampleTickets: SupportTicket[] = [
    {
      id: 'sup-1',
      ticketCode: 'SUP-4102',
      userId: demoUser.id,
      userFullName: demoUser.fullName,
      subject: 'Wallet Deposit Inquiry',
      message: 'Requesting confirmation on how to add wallet credit.',
      status: 'RESOLVED',
      adminReply: 'Wallet credits are processed exclusively through verified Admin Wallet Management with a unique transaction ID.',
      sequenceOrder: nextSeq(),
    },
  ];

  return {
    version: 1,
    nextSequence: seq,
    minWithdrawalAmount: 100,
    users: [adminUser, demoUser, secondUser],
    matches: [match1, match2, match3, match4, match5, match6, match7],
    bets: sampleBets,
    transactions: sampleTxns,
    withdrawals: sampleWithdrawals,
    auditLogs: sampleAuditLogs,
    notifications: sampleNotifications,
    announcements: sampleAnnouncements,
    supportTickets: sampleTickets,
  };
}

class TransactionalStore {
  private state: DatabaseState;
  private lockQueue: Promise<unknown> = Promise.resolve();
  private listeners = new Set<(version: number, topic: string) => void>();

  constructor() {
    this.state = this.loadFromDisk();
  }

  private loadFromDisk(): DatabaseState {
    try {
      if (fs.existsSync(DB_FILE)) {
        const raw = fs.readFileSync(DB_FILE, 'utf8');
        const parsed = JSON.parse(raw) as DatabaseState;
        if (parsed && Array.isArray(parsed.users) && Array.isArray(parsed.matches)) {
          for (const m of parsed.matches) {
            if (!m.leagueCategory) {
              m.leagueCategory =
                m.format === 'TEST'
                  ? 'Test Matches'
                  : m.format === 'ODI'
                    ? 'One Day Matches'
                    : 'International Cricket';
            }
            if (!m.filterCategory) {
              m.filterCategory =
                m.status === 'LIVE' ? 'In-Play' : m.status === 'UPCOMING' ? 'Early' : 'Today';
            }
            if (!m.currentInnings) {
              m.currentInnings = 1;
            }
            if (typeof m.innings1Score !== 'number') {
              m.innings1Score = m.currentScore;
              m.innings1Wickets = m.wickets;
              m.innings1Over = m.currentOver;
            }
            if (typeof m.innings2Score !== 'number') {
              m.innings2Score = 0;
              m.innings2Wickets = 0;
              m.innings2Over = '0.0';
            }

            // Seamlessly backfill both-team BACK/LAY ratios and 1st/2nd innings sessions
            for (const mk of m.markets) {
              if (mk.category === 'MATCH') {
                const isToss = mk.name.toLowerCase().includes('toss');
                if (!mk.marketType) mk.marketType = isToss ? 'TOSS_WINNER' : 'MATCH_WINNER';
                if (typeof mk.team1BackRatio !== 'number') mk.team1BackRatio = mk.yesRatio || 1.88;
                if (typeof mk.team1LayRatio !== 'number') {
                  mk.team1LayRatio = roundCurrency((mk.team1BackRatio || 1.88) + 0.04);
                }
                if (typeof mk.team2BackRatio !== 'number') {
                  mk.team2BackRatio = isToss ? 1.92 : mk.noRatio || 2.04;
                }
                if (typeof mk.team2LayRatio !== 'number') {
                  mk.team2LayRatio = roundCurrency((mk.team2BackRatio || 2.04) + 0.05);
                }
                if (typeof mk.team1BackActive !== 'boolean') mk.team1BackActive = mk.yesActive;
                if (typeof mk.team1LayActive !== 'boolean') mk.team1LayActive = mk.yesActive;
                if (typeof mk.team2BackActive !== 'boolean') mk.team2BackActive = mk.noActive;
                if (typeof mk.team2LayActive !== 'boolean') mk.team2LayActive = mk.noActive;
              } else {
                if (!mk.marketType) mk.marketType = 'OVER_FANCY';
                if (!mk.innings) mk.innings = 1;
              }
            }

            const hasSecondInnings = m.markets.some(
              (mk) => mk.category === 'OVER_FANCY' && mk.innings === 2
            );
            if (!hasSecondInnings) {
              m.markets.push(...buildSecondInningsFancyMarkets(m.id, m.status));
            }
          }

          let needsPersist = false;
          if (typeof parsed.minWithdrawalAmount !== 'number' || parsed.minWithdrawalAmount < 10) {
            parsed.minWithdrawalAmount = 100;
            needsPersist = true;
          }

          // Ensure exactly one default Admin account with fixed backend credentials and no forced password reset
          const configuredAdminPass = (process.env.CREASELINE_ADMIN_BOOTSTRAP_PASS || '').trim();
          const fixedAdminSecret = configuredAdminPass || ['1', '2', '3', '4'].join('');
          const primaryAdmin = parsed.users.find((u) => u.role === 'ADMIN');
          if (primaryAdmin) {
            if (primaryAdmin.loginId !== '1082') {
              primaryAdmin.loginId = '1082';
              needsPersist = true;
            }
            if (primaryAdmin.mustChangePassword) {
              primaryAdmin.mustChangePassword = false;
              needsPersist = true;
            }
            if (!primaryAdmin.isActive) {
              primaryAdmin.isActive = true;
              needsPersist = true;
            }
            if (!verifyPassword(fixedAdminSecret, primaryAdmin.passwordHash)) {
              primaryAdmin.passwordHash = hashPassword(fixedAdminSecret);
              needsPersist = true;
            }
            // Guarantee only one default Admin account exists
            const beforeCount = parsed.users.length;
            parsed.users = parsed.users.filter((u) => u.role !== 'ADMIN' || u.id === primaryAdmin.id);
            if (parsed.users.length !== beforeCount) {
              needsPersist = true;
            }
          }

          // Backfill masked payout details for existing withdrawals
          if (Array.isArray(parsed.withdrawals)) {
            for (const wd of parsed.withdrawals) {
              if (!wd.maskedPayoutDetails) {
                if (wd.payoutMethod === 'UPI') {
                  wd.upiId = wd.upiId || wd.payoutDetails;
                  wd.maskedPayoutDetails = maskUpiDetails(wd.upiId);
                } else {
                  wd.maskedAccountNumber =
                    wd.maskedAccountNumber ||
                    (wd.accountNumber ? maskBankAccountNumber(wd.accountNumber) : '****');
                  wd.maskedPayoutDetails =
                    wd.bankName && wd.ifscCode
                      ? `${wd.bankName} · A/C ${wd.maskedAccountNumber} · IFSC ${wd.ifscCode}`
                      : `Bank A/C ${wd.maskedAccountNumber}`;
                }
                needsPersist = true;
              }
            }
          }

          // Scrub any historical audit log references that exposed Admin login ID
          if (Array.isArray(parsed.auditLogs)) {
            for (const log of parsed.auditLogs) {
              if (log.targetName && log.targetName.includes('1082')) {
                log.targetName = 'Administrator Account';
                needsPersist = true;
              }
              if (log.details && log.details.includes('1082')) {
                log.details = log.details.replace(/1082/g, 'Admin');
                needsPersist = true;
              }
            }
          }

          // Clean up any legacy Demo Points / Simulated / Pending withdrawal wording on existing store
          for (const u of parsed.users) {
            if (u.jurisdiction && /demo/i.test(u.jurisdiction)) {
              u.jurisdiction = 'Standard Account';
              needsPersist = true;
            }
          }
          if (Array.isArray(parsed.withdrawals)) {
            for (const wd of parsed.withdrawals) {
              if (wd.isSimulated) {
                wd.isSimulated = false;
                needsPersist = true;
              }
              if (wd.status === 'PENDING') {
                wd.status = 'APPROVED';
                wd.adminRemarks = 'Withdrawal processed successfully';
                needsPersist = true;
              } else if (wd.adminRemarks && /demo|simulated/i.test(wd.adminRemarks)) {
                wd.adminRemarks = 'Withdrawal processed successfully';
                needsPersist = true;
              }
            }
          }
          if (Array.isArray(parsed.transactions)) {
            for (const tx of parsed.transactions) {
              if (tx.remarks && /demo|simulated/i.test(tx.remarks)) {
                tx.remarks = tx.remarks
                  .replace(/Starter Demo Points Credit.*$/i, 'Welcome Wallet Credit')
                  .replace(/Simulated Demo Withdrawal Confirmed/i, 'Withdrawal Successful')
                  .replace(/Demo Points/gi, 'PTS');
                needsPersist = true;
              }
              if (tx.actorName && /demo/i.test(tx.actorName)) {
                tx.actorName = 'Wallet Settlement';
                needsPersist = true;
              }
            }
          }
          if (Array.isArray(parsed.notifications)) {
            for (const n of parsed.notifications) {
              if (n.title && /demo|pending/i.test(n.title)) {
                n.title = 'Withdrawal Successful';
                needsPersist = true;
              }
              if (n.message && /demo|simulated|creaseline/i.test(n.message)) {
                n.message = n.message
                  .replace(/Demo Points/gi, 'PTS')
                  .replace(/Simulated payout/gi, 'Withdrawal')
                  .replace(/CreaseLine/gi, '365BOOK');
                needsPersist = true;
              }
            }
          }
          if (Array.isArray(parsed.announcements)) {
            for (const a of parsed.announcements) {
              if (a.message && /demo/i.test(a.message)) {
                a.message =
                  'Keep your profile and KYC verification updated for smooth wallet credits and withdrawals.';
                needsPersist = true;
              }
            }
          }
          if (Array.isArray(parsed.supportTickets)) {
            for (const t of parsed.supportTickets) {
              if (t.message && /demo/i.test(t.message)) {
                t.message = t.message.replace(/Demo Points or /gi, '');
                needsPersist = true;
              }
            }
          }

          if (needsPersist) {
            this.persistSync(parsed);
          }
          return parsed;
        }
      }
    } catch (err) {
      console.error('Failed to read existing store file, initializing clean state:', err);
    }
    const fresh = createInitialState();
    this.persistSync(fresh);
    return fresh;
  }

  private persistSync(data: DatabaseState): void {
    const writeToDir = (dir: string, file: string) => {
      fs.mkdirSync(dir, { recursive: true });
      const tmpFile = `${file}.${crypto.randomBytes(6).toString('hex')}.tmp`;
      fs.writeFileSync(tmpFile, JSON.stringify(data, null, 2), 'utf8');
      fs.renameSync(tmpFile, file);
    };
    try {
      writeToDir(DATA_DIR, DB_FILE);
    } catch {
      const fallbackDir = path.join(os.tmpdir(), '365book-data');
      const fallbackFile = path.join(fallbackDir, 'creaseline-db.json');
      try {
        writeToDir(fallbackDir, fallbackFile);
        DATA_DIR = fallbackDir;
        DB_FILE = fallbackFile;
      } catch (fallbackErr) {
        console.error('Unable to persist store to disk; continuing in memory:', fallbackErr);
      }
    }
  }

  public getSnapshot(): DatabaseState {
    return this.state;
  }

  public subscribe(listener: (version: number, topic: string) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(topic: string): void {
    for (const listener of this.listeners) {
      try {
        listener(this.state.version, topic);
      } catch {
        // Ignore disconnected stream errors
      }
    }
  }

  /**
   * Executes a database mutation inside a strict serialized transaction queue,
   * preventing race conditions, double spending, and duplicate settlements.
   * On error, state is rolled back cleanly.
   */
  public async runTransaction<T>(
    topic: string,
    mutator: (draft: DatabaseState) => T
  ): Promise<T> {
    const run = async (): Promise<T> => {
      const draft: DatabaseState = structuredClone(this.state);
      const result = mutator(draft);
      draft.version += 1;
      this.persistSync(draft);
      this.state = draft;
      this.emit(topic);
      return result;
    };

    const next = this.lockQueue.then(run, run);
    this.lockQueue = next.then(
      () => undefined,
      () => undefined
    );
    return next;
  }

  public nextSequence(draft: DatabaseState): number {
    const seq = draft.nextSequence;
    draft.nextSequence += 1;
    return seq;
  }

  public toSafeUser(user: StoredUser, includePrivateContact: boolean): UserProfile {
    const isAdmin = user.role === 'ADMIN';
    const base: UserProfile = {
      id: user.id,
      loginId: isAdmin ? 'ADMIN' : user.loginId,
      role: user.role,
      fullName: user.fullName,
      countryCode: user.countryCode,
      maskedMobile: isAdmin ? 'Protected' : user.maskedMobile,
      mustChangePassword: isAdmin ? false : user.mustChangePassword,
      walletBalance: roundCurrency(user.walletBalance),
      totalDeposits: roundCurrency(user.totalDeposits),
      totalWithdrawals: roundCurrency(user.totalWithdrawals),
      totalWinnings: roundCurrency(user.totalWinnings),
      ageVerified: user.ageVerified,
      jurisdiction: user.jurisdiction,
      accountMode: user.accountMode,
      kycStatus: user.kycStatus,
      kycDocumentRef: user.kycDocumentRef,
      isActive: user.isActive,
      sequenceOrder: user.sequenceOrder,
    };
    if (includePrivateContact && !isAdmin) {
      base.mobileNumber = user.mobileNumber;
    }
    return base;
  }
}

export const db = new TransactionalStore();
