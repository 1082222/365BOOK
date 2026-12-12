import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculatePotentialReturn,
  computeMarketSettlement,
  createRateLimiter,
  hashPassword,
  maskBankAccountNumber,
  maskUpiDetails,
  sanitizeImageUrl,
  validateBetPlacement,
  validatePasswordStrength,
  validateRegistrationInput,
  validateStructuredWithdrawal,
  validateWithdrawalInput,
  verifyPassword,
} from './bettingEngine.ts';
import type { BetRecord, CricketMarket, CricketMatch } from '../src/types.ts';

function makeMarket(overrides: Partial<CricketMarket> = {}): CricketMarket {
  return {
    id: 'mkt-10',
    matchId: 'match-1',
    name: '10th Over Fancy',
    category: 'OVER_FANCY',
    marketType: 'OVER_FANCY',
    innings: 1,
    overNumber: 10,
    sessionValue: '65',
    currentTarget: '65 Runs',
    yesRatio: 1.9,
    noRatio: 1.85,
    yesActive: true,
    noActive: true,
    isLocked: false,
    isSuspended: false,
    resultStatus: 'PENDING',
    isSettled: false,
    ...overrides,
  };
}

function makeMatchWinnerMarket(overrides: Partial<CricketMarket> = {}): CricketMarket {
  return {
    id: 'mkt-winner',
    matchId: 'match-1',
    name: 'Match Winner',
    category: 'MATCH',
    marketType: 'MATCH_WINNER',
    sessionValue: 'India vs Australia',
    currentTarget: 'Full Match Winner',
    yesRatio: 1.85,
    noRatio: 1.89,
    yesActive: true,
    noActive: true,
    team1BackRatio: 1.85,
    team1LayRatio: 1.89,
    team2BackRatio: 2.12,
    team2LayRatio: 2.18,
    team1BackActive: true,
    team1LayActive: true,
    team2BackActive: true,
    team2LayActive: true,
    isLocked: false,
    isSuspended: false,
    resultStatus: 'PENDING',
    isSettled: false,
    ...overrides,
  };
}

function makeMatch(markets: CricketMarket[], overrides: Partial<CricketMatch> = {}): CricketMatch {
  return {
    id: 'match-1',
    team1Name: 'India',
    team1Short: 'IND',
    team1Logo: '',
    team2Name: 'Australia',
    team2Short: 'AUS',
    team2Logo: '',
    seriesName: 'Champions Trophy',
    leagueCategory: 'International Cricket',
    filterCategory: 'In-Play',
    format: 'T20',
    status: 'LIVE',
    isActive: true,
    allMarketsLocked: false,
    battingTeam: 'India',
    currentInnings: 1,
    currentScore: 74,
    wickets: 2,
    currentOver: '8.4',
    matchResult: '',
    markets,
    sequenceOrder: 1,
    ...overrides,
  };
}

test('password hashing uses salted scrypt and flexible user-chosen passwords are accepted', () => {
  const hash1 = hashPassword('Cricket@2026');
  const hash2 = hashPassword('Cricket@2026');
  assert.notEqual(hash1, hash2);
  assert.equal(verifyPassword('Cricket@2026', hash1), true);
  assert.equal(verifyPassword('WrongPass1', hash1), false);

  // Flexible user-chosen passwords (no forced 6-char rule or forced character classes)
  assert.equal(validatePasswordStrength('pass'), null);
  assert.equal(validatePasswordStrength('hello'), null);
  assert.equal(validatePasswordStrength('MyOwnSecret!'), null);
  assert.match(validatePasswordStrength('abc') || '', /at least 4/);
});

test('registration validation enforces 10-digit mobile, matching password, and age check', () => {
  assert.equal(
    validateRegistrationInput({
      countryCode: '+91',
      mobileNumber: '9876543210',
      fullName: 'Aarav Sharma',
      password: 'Password123',
      confirmPassword: 'Password123',
      ageVerified: true,
    }),
    null
  );

  assert.match(
    validateRegistrationInput({
      countryCode: '+91',
      mobileNumber: '12345',
      fullName: 'Aarav Sharma',
      password: 'Password123',
      confirmPassword: 'Password123',
      ageVerified: true,
    }) || '',
    /10 digits/
  );

  assert.match(
    validateRegistrationInput({
      countryCode: '+91',
      mobileNumber: '9876543210',
      fullName: 'Aarav Sharma',
      password: 'Password123',
      confirmPassword: 'Different123',
      ageVerified: true,
    }) || '',
    /do not match/
  );
});

test('bet placement validates Over Fancy YES/NO and both-team Match Winner BACK/LAY ratios', () => {
  const fancy = makeMarket();
  const winner = makeMatchWinnerMarket();
  const match = makeMatch([winner, fancy]);

  const validFancy = validateBetPlacement({
    match,
    market: fancy,
    selection: 'YES',
    stake: 500,
    availableBalance: 2000,
    idempotencyKey: 'bet-key-1001',
    existingIdempotencyKeys: new Set(),
  });
  assert.equal(validFancy.ok, true);
  assert.equal(validFancy.acceptedRatio, 1.9);
  assert.equal(validFancy.potentialReturn, 950);

  const validTeam2Back = validateBetPlacement({
    match,
    market: winner,
    selection: 'BACK',
    teamSide: 'TEAM2',
    stake: 1000,
    availableBalance: 2000,
    idempotencyKey: 'bet-key-back2',
    existingIdempotencyKeys: new Set(),
  });
  assert.equal(validTeam2Back.ok, true);
  assert.equal(validTeam2Back.acceptedRatio, 2.12);
  assert.equal(validTeam2Back.potentialReturn, 2120);
  assert.equal(validTeam2Back.resolvedTeamName, 'Australia');

  const validTeam1Lay = validateBetPlacement({
    match,
    market: winner,
    selection: 'LAY',
    teamSide: 'TEAM1',
    stake: 500,
    availableBalance: 2000,
    idempotencyKey: 'bet-key-lay1',
    existingIdempotencyKeys: new Set(),
  });
  assert.equal(validTeam1Lay.ok, true);
  assert.equal(validTeam1Lay.acceptedRatio, 1.89);
  assert.equal(validTeam1Lay.potentialReturn, 945);

  const insufficient = validateBetPlacement({
    match,
    market: fancy,
    selection: 'YES',
    stake: 5000,
    availableBalance: 2000,
    idempotencyKey: 'bet-key-1002',
    existingIdempotencyKeys: new Set(),
  });
  assert.equal(insufficient.ok, false);
  assert.match(insufficient.error || '', /Insufficient wallet balance/);

  const duplicate = validateBetPlacement({
    match,
    market: fancy,
    selection: 'YES',
    stake: 100,
    availableBalance: 2000,
    idempotencyKey: 'bet-key-1001',
    existingIdempotencyKeys: new Set(['bet-key-1001']),
  });
  assert.equal(duplicate.ok, false);
  assert.match(duplicate.error || '', /Duplicate/);

  const locked = validateBetPlacement({
    match,
    market: makeMarket({ isLocked: true }),
    selection: 'YES',
    stake: 100,
    availableBalance: 2000,
    idempotencyKey: 'bet-key-1003',
    existingIdempotencyKeys: new Set(),
  });
  assert.equal(locked.ok, false);
  assert.match(locked.error || '', /locked/i);
});

test('market settlement preserves acceptedRatio for Over Fancy YES/NO and both-team BACK/LAY', () => {
  const fancyBets: BetRecord[] = [
    {
      id: 'bet-1',
      transactionId: 'TXN-1',
      idempotencyKey: 'key-1',
      userId: 'u-1',
      userFullName: 'User One',
      matchId: 'match-1',
      matchName: 'India vs Australia',
      marketId: 'mkt-10',
      marketName: '10th Over Fancy',
      marketCategory: 'OVER_FANCY',
      innings: 1,
      sessionSnapshot: '65',
      selection: 'YES',
      stake: 1000,
      acceptedRatio: 1.95,
      potentialReturn: 1950,
      payoutAmount: 0,
      status: 'PENDING',
      sequenceOrder: 1,
    },
    {
      id: 'bet-2',
      transactionId: 'TXN-2',
      idempotencyKey: 'key-2',
      userId: 'u-2',
      userFullName: 'User Two',
      matchId: 'match-1',
      matchName: 'India vs Australia',
      marketId: 'mkt-10',
      marketName: '10th Over Fancy',
      marketCategory: 'OVER_FANCY',
      innings: 1,
      sessionSnapshot: '65',
      selection: 'NO',
      stake: 500,
      acceptedRatio: 1.85,
      potentialReturn: 925,
      payoutAmount: 0,
      status: 'PENDING',
      sequenceOrder: 2,
    },
  ];

  const passResults = computeMarketSettlement(fancyBets, 'mkt-10', 'PASS');
  assert.equal(passResults[0].newStatus, 'PASS');
  assert.equal(passResults[0].payoutAmount, 1950);
  assert.equal(passResults[1].newStatus, 'FAIL');
  assert.equal(passResults[1].payoutAmount, 0);

  // Both-team BACK & LAY settlement when TEAM2 (Australia) wins
  const winnerBets: BetRecord[] = [
    {
      id: 'bet-t1-back',
      transactionId: 'TXN-W1',
      idempotencyKey: 'key-w1',
      userId: 'u-1',
      userFullName: 'User One',
      matchId: 'match-1',
      matchName: 'India vs Australia',
      marketId: 'mkt-winner',
      marketName: 'Match Winner',
      marketCategory: 'MATCH',
      teamSide: 'TEAM1',
      teamNameSnapshot: 'India',
      sessionSnapshot: 'India',
      selection: 'BACK',
      stake: 1000,
      acceptedRatio: 1.85,
      potentialReturn: 1850,
      payoutAmount: 0,
      status: 'PENDING',
      sequenceOrder: 3,
    },
    {
      id: 'bet-t1-lay',
      transactionId: 'TXN-W2',
      idempotencyKey: 'key-w2',
      userId: 'u-2',
      userFullName: 'User Two',
      matchId: 'match-1',
      matchName: 'India vs Australia',
      marketId: 'mkt-winner',
      marketName: 'Match Winner',
      marketCategory: 'MATCH',
      teamSide: 'TEAM1',
      teamNameSnapshot: 'India',
      sessionSnapshot: 'India',
      selection: 'LAY',
      stake: 500,
      acceptedRatio: 1.9,
      potentialReturn: 950,
      payoutAmount: 0,
      status: 'PENDING',
      sequenceOrder: 4,
    },
    {
      id: 'bet-t2-back',
      transactionId: 'TXN-W3',
      idempotencyKey: 'key-w3',
      userId: 'u-3',
      userFullName: 'User Three',
      matchId: 'match-1',
      matchName: 'India vs Australia',
      marketId: 'mkt-winner',
      marketName: 'Match Winner',
      marketCategory: 'MATCH',
      teamSide: 'TEAM2',
      teamNameSnapshot: 'Australia',
      sessionSnapshot: 'Australia',
      selection: 'BACK',
      stake: 1000,
      acceptedRatio: 2.12,
      potentialReturn: 2120,
      payoutAmount: 0,
      status: 'PENDING',
      sequenceOrder: 5,
    },
  ];

  const team2Win = computeMarketSettlement(winnerBets, 'mkt-winner', 'FAIL', 'TEAM2');
  assert.equal(team2Win.length, 3);
  assert.equal(team2Win[0].newStatus, 'FAIL'); // TEAM1 BACK lost
  assert.equal(team2Win[1].newStatus, 'PASS'); // TEAM1 LAY won
  assert.equal(team2Win[1].payoutAmount, 950);
  assert.equal(team2Win[2].newStatus, 'PASS'); // TEAM2 BACK won
  assert.equal(team2Win[2].payoutAmount, 2120);
});

test('structured UPI & Bank withdrawal validation, admin min limit, masking, image sanitizer, and rate limiter', () => {
  assert.equal(calculatePotentialReturn(250, 1.92), 480);
  assert.equal(validateWithdrawalInput(500, 1000, 'UPI', 'player@upi'), null);
  assert.equal(validateWithdrawalInput(500, 1000, 'UPI', '9876543210'), null);
  assert.match(validateWithdrawalInput(1500, 1000, 'UPI', 'player@upi') || '', /exceeds/);
  assert.match(validateWithdrawalInput(500, 1000, 'UPI', 'invalid-upi') || '', /valid UPI/);

  // Structured UPI ID and 10-digit UPI number + masking
  const upiRes = validateStructuredWithdrawal({
    amount: 300,
    availableBalance: 1000,
    minWithdrawalAmount: 250,
    payoutMethod: 'UPI',
    upiId: 'rohan.k@okaxis',
  });
  assert.equal(upiRes.ok, true);
  assert.equal(upiRes.maskedPayoutDetails, 'ro***@okaxis');

  const upiNumRes = validateStructuredWithdrawal({
    amount: 300,
    availableBalance: 1000,
    minWithdrawalAmount: 250,
    payoutMethod: 'UPI',
    upiId: '9876543210',
  });
  assert.equal(upiNumRes.ok, true);
  assert.equal(upiNumRes.maskedPayoutDetails, '******3210');

  // Below admin-configured minimum withdrawal amount
  const belowMin = validateStructuredWithdrawal({
    amount: 150,
    availableBalance: 1000,
    minWithdrawalAmount: 250,
    payoutMethod: 'UPI',
    upiId: 'rohan.k@okaxis',
  });
  assert.equal(belowMin.ok, false);
  assert.match(belowMin.error || '', /Minimum withdrawal amount is 250/);

  // Structured Bank Account validation & masking
  const bankRes = validateStructuredWithdrawal({
    amount: 500,
    availableBalance: 2000,
    minWithdrawalAmount: 200,
    payoutMethod: 'BANK',
    accountHolderName: 'Aarav Mehta',
    bankName: 'HDFC Bank',
    accountNumber: '123456789012',
    ifscCode: 'hdfc0001234',
  });
  assert.equal(bankRes.ok, true);
  assert.equal(bankRes.ifscCode, 'HDFC0001234');
  assert.equal(bankRes.maskedAccountNumber, '****9012');
  assert.equal(bankRes.maskedPayoutDetails, 'HDFC Bank · A/C ****9012 · IFSC HDFC0001234');
  assert.equal(maskBankAccountNumber('123456789012'), '****9012');
  assert.equal(maskUpiDetails('player@ybl'), 'pl***@ybl');

  // Invalid IFSC rejected
  const badIfsc = validateStructuredWithdrawal({
    amount: 500,
    availableBalance: 2000,
    payoutMethod: 'BANK',
    accountHolderName: 'Aarav Mehta',
    bankName: 'HDFC Bank',
    accountNumber: '123456789012',
    ifscCode: 'BADIFSC',
  });
  assert.equal(badIfsc.ok, false);
  assert.match(badIfsc.error || '', /IFSC/);

  assert.equal(sanitizeImageUrl('javascript:alert(1)'), '');
  assert.equal(sanitizeImageUrl('data:text/html;base64,abc'), '');
  assert.equal(
    sanitizeImageUrl('/src/assets/images/team_india_crest_1796932944899.jpg'),
    '/src/assets/images/team_india_crest_1796932944899.jpg'
  );

  const limiter = createRateLimiter(2, 10000);
  assert.equal(limiter.check('ip1', 1000).allowed, true);
  assert.equal(limiter.check('ip1', 2000).allowed, true);
  assert.equal(limiter.check('ip1', 3000).allowed, false);
  assert.equal(limiter.check('ip1', 12000).allowed, true);
});
