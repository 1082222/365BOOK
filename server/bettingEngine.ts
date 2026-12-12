import crypto from 'node:crypto';
import type {
  BetRecord,
  BetSelection,
  CricketMarket,
  CricketMatch,
  TeamSide,
} from '../src/types.ts';

export function roundCurrency(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function validatePasswordStrength(password: string): string | null {
  if (typeof password !== 'string' || password.length < 4) {
    return 'Password must be at least 4 characters long.';
  }
  if (password.trim().length === 0) {
    return 'Password cannot be blank spaces only.';
  }
  if (password.length > 72) {
    return 'Password must not exceed 72 characters.';
  }
  return null;
}

export function normalizeMobile(countryCode: string, mobile: string): string {
  const cleanCode = countryCode.trim().startsWith('+')
    ? countryCode.trim()
    : `+${countryCode.trim().replace(/[^\d]/g, '')}`;
  const digits = mobile.replace(/[^\d]/g, '');
  return `${cleanCode}${digits}`;
}

export function maskMobileNumber(countryCode: string, mobile: string): string {
  const digits = mobile.replace(/[^\d]/g, '');
  if (digits.length < 4) return `${countryCode} ****`;
  return `${countryCode} ******${digits.slice(-4)}`;
}

export interface RegistrationValidationInput {
  countryCode: string;
  mobileNumber: string;
  fullName: string;
  password: string;
  confirmPassword: string;
  ageVerified: boolean;
}

export function validateRegistrationInput(input: RegistrationValidationInput): string | null {
  const code = (input.countryCode || '').trim();
  if (!/^\+\d{1,4}$/.test(code)) {
    return 'Select a valid country code (for example +91).';
  }
  const digits = (input.mobileNumber || '').replace(/[^\d]/g, '');
  if (!/^\d{10}$/.test(digits)) {
    return 'Mobile number must be exactly 10 digits.';
  }
  const name = (input.fullName || '').trim();
  if (name.length < 2 || name.length > 60) {
    return 'Full name must be between 2 and 60 characters.';
  }
  const pwdErr = validatePasswordStrength(input.password);
  if (pwdErr) return pwdErr;
  if (input.password !== input.confirmPassword) {
    return 'Password and Confirm Password do not match.';
  }
  if (!input.ageVerified) {
    return 'You must confirm that you are 18+ and accept jurisdiction terms.';
  }
  return null;
}

export function calculatePotentialReturn(stake: number, acceptedRatio: number): number {
  if (!Number.isFinite(stake) || stake <= 0) return 0;
  if (!Number.isFinite(acceptedRatio) || acceptedRatio <= 1) return 0;
  return roundCurrency(stake * acceptedRatio);
}

export interface BetValidationParams {
  match: CricketMatch | undefined;
  market: CricketMarket | undefined;
  selection: BetSelection;
  teamSide?: TeamSide;
  stake: number;
  availableBalance: number;
  idempotencyKey: string;
  existingIdempotencyKeys: Set<string>;
}

export interface BetValidationResult {
  ok: boolean;
  error?: string;
  acceptedRatio?: number;
  potentialReturn?: number;
  resolvedTeamSide?: TeamSide;
  resolvedTeamName?: string;
}

export function validateBetPlacement(params: BetValidationParams): BetValidationResult {
  const {
    match,
    market,
    selection,
    teamSide,
    stake,
    availableBalance,
    idempotencyKey,
    existingIdempotencyKeys,
  } = params;

  if (!idempotencyKey || idempotencyKey.trim().length < 6) {
    return { ok: false, error: 'Missing transaction confirmation key. Please retry.' };
  }
  if (existingIdempotencyKeys.has(idempotencyKey)) {
    return { ok: false, error: 'Duplicate bet submission detected and prevented.' };
  }
  if (!match || !match.isActive) {
    return { ok: false, error: 'This match is currently unavailable for betting.' };
  }
  if (match.status === 'COMPLETED') {
    return { ok: false, error: 'Betting is closed for completed matches.' };
  }
  if (match.allMarketsLocked) {
    return { ok: false, error: 'All markets for this match are currently locked by Admin.' };
  }
  if (!market) {
    return { ok: false, error: 'Selected cricket market was not found.' };
  }
  if (market.isSettled || market.resultStatus !== 'PENDING') {
    return { ok: false, error: 'This market has already been settled.' };
  }
  if (market.isLocked) {
    return { ok: false, error: 'This market is locked by Admin.' };
  }
  if (market.isSuspended) {
    return { ok: false, error: 'This market is temporarily suspended.' };
  }

  let acceptedRatio = 0;
  let resolvedTeamSide: TeamSide | undefined;
  let resolvedTeamName: string | undefined;

  if (market.category === 'MATCH' && (selection === 'BACK' || selection === 'LAY')) {
    if (teamSide !== 'TEAM1' && teamSide !== 'TEAM2') {
      return { ok: false, error: 'Select a valid team for BACK or LAY betting.' };
    }
    resolvedTeamSide = teamSide;
    resolvedTeamName = teamSide === 'TEAM1' ? match.team1Name : match.team2Name;

    if (teamSide === 'TEAM1' && selection === 'BACK') {
      if (market.team1BackActive === false) {
        return { ok: false, error: `${match.team1Name} BACK is currently disabled by Admin.` };
      }
      acceptedRatio = market.team1BackRatio ?? market.yesRatio;
    } else if (teamSide === 'TEAM1' && selection === 'LAY') {
      if (market.team1LayActive === false) {
        return { ok: false, error: `${match.team1Name} LAY is currently disabled by Admin.` };
      }
      acceptedRatio = market.team1LayRatio ?? market.noRatio;
    } else if (teamSide === 'TEAM2' && selection === 'BACK') {
      if (market.team2BackActive === false) {
        return { ok: false, error: `${match.team2Name} BACK is currently disabled by Admin.` };
      }
      acceptedRatio = market.team2BackRatio ?? market.noRatio;
    } else {
      if (market.team2LayActive === false) {
        return { ok: false, error: `${match.team2Name} LAY is currently disabled by Admin.` };
      }
      acceptedRatio = market.team2LayRatio ?? market.yesRatio;
    }
  } else if (selection === 'YES' || selection === 'NO') {
    if (selection === 'YES' && !market.yesActive) {
      return { ok: false, error: 'YES option is currently deactivated by Admin.' };
    }
    if (selection === 'NO' && !market.noActive) {
      return { ok: false, error: 'NO option is currently deactivated by Admin.' };
    }
    acceptedRatio = selection === 'YES' ? market.yesRatio : market.noRatio;
  } else {
    return {
      ok: false,
      error:
        market.category === 'MATCH'
          ? 'Selection must be BACK or LAY for Match/Toss markets.'
          : 'Selection must be YES or NO for Fancy sessions.',
    };
  }

  const cleanStake = roundCurrency(stake);
  if (!Number.isFinite(cleanStake) || cleanStake < 10) {
    return { ok: false, error: 'Minimum stake amount is 10.' };
  }
  if (cleanStake > 1000000) {
    return { ok: false, error: 'Maximum single stake limit is 1,000,000.' };
  }
  if (cleanStake > roundCurrency(availableBalance)) {
    return { ok: false, error: 'Insufficient wallet balance for this stake.' };
  }

  if (!Number.isFinite(acceptedRatio) || acceptedRatio <= 1.01) {
    return { ok: false, error: 'Market ratio is invalid. Contact administrator.' };
  }

  const potentialReturn = calculatePotentialReturn(cleanStake, acceptedRatio);
  return {
    ok: true,
    acceptedRatio: roundCurrency(acceptedRatio),
    potentialReturn,
    resolvedTeamSide,
    resolvedTeamName,
  };
}

export interface SettlementResultItem {
  betId: string;
  userId: string;
  newStatus: 'PASS' | 'FAIL';
  payoutAmount: number;
  acceptedRatio: number;
  stake: number;
}

/**
 * Evaluates pending bets for a settled market.
 * - For OVER_FANCY (YES/NO):
 *   - Outcome PASS -> YES bets win (stake * acceptedRatio); NO bets lose.
 *   - Outcome FAIL -> NO bets win (stake * acceptedRatio); YES bets lose.
 * - For MATCH / TOSS markets with BACK/LAY on TEAM1 or TEAM2:
 *   - winningTeam === 'TEAM1' (or legacy PASS):
 *     - TEAM1 BACK wins; TEAM2 LAY wins; TEAM1 LAY loses; TEAM2 BACK loses.
 *     - Legacy YES wins; legacy NO loses.
 *   - winningTeam === 'TEAM2' (or legacy FAIL):
 *     - TEAM2 BACK wins; TEAM1 LAY wins; TEAM2 LAY loses; TEAM1 BACK loses.
 *     - Legacy NO wins; legacy YES loses.
 * Original acceptedRatio stored on every bet record is ALWAYS preserved.
 */
export function computeMarketSettlement(
  bets: BetRecord[],
  marketId: string,
  marketOutcome: 'PASS' | 'FAIL',
  winningTeam?: TeamSide
): SettlementResultItem[] {
  const results: SettlementResultItem[] = [];
  const effectiveWinningTeam: TeamSide | undefined =
    winningTeam || (marketOutcome === 'PASS' ? 'TEAM1' : 'TEAM2');

  for (const bet of bets) {
    if (bet.marketId !== marketId) continue;
    if (bet.status !== 'PENDING') continue;

    let betWon = false;

    if ((bet.selection === 'BACK' || bet.selection === 'LAY') && bet.teamSide) {
      if (bet.selection === 'BACK') {
        betWon = bet.teamSide === effectiveWinningTeam;
      } else {
        // LAY wins when the laid team does NOT win
        betWon = bet.teamSide !== effectiveWinningTeam;
      }
    } else {
      betWon =
        (marketOutcome === 'PASS' && bet.selection === 'YES') ||
        (marketOutcome === 'FAIL' && bet.selection === 'NO');
    }

    const payoutAmount = betWon ? calculatePotentialReturn(bet.stake, bet.acceptedRatio) : 0;
    results.push({
      betId: bet.id,
      userId: bet.userId,
      newStatus: betWon ? 'PASS' : 'FAIL',
      payoutAmount,
      acceptedRatio: bet.acceptedRatio,
      stake: bet.stake,
    });
  }
  return results;
}

export function maskBankAccountNumber(accountNumber: string): string {
  const digits = (accountNumber || '').replace(/\s+/g, '');
  if (digits.length <= 4) return '****';
  return `****${digits.slice(-4)}`;
}

export function maskUpiDetails(upi: string): string {
  const trimmed = (upi || '').trim();
  if (!trimmed) return '****';
  if (trimmed.includes('@')) {
    const [handle, provider] = trimmed.split('@');
    if (!handle || !provider) return '****';
    const visible = handle.length <= 2 ? handle.slice(0, 1) : handle.slice(0, 2);
    return `${visible}***@${provider}`;
  }
  const digits = trimmed.replace(/[^\d]/g, '');
  if (digits.length >= 4) {
    return `******${digits.slice(-4)}`;
  }
  return `${trimmed.slice(0, 2)}***`;
}

export interface StructuredWithdrawalInput {
  amount: number;
  availableBalance: number;
  minWithdrawalAmount?: number;
  payoutMethod: string;
  upiId?: string;
  accountHolderName?: string;
  bankName?: string;
  accountNumber?: string;
  ifscCode?: string;
  payoutDetails?: string;
}

export interface StructuredWithdrawalResult {
  ok: boolean;
  error?: string;
  cleanAmount?: number;
  payoutMethod?: 'UPI' | 'BANK';
  rawPayoutDetails?: string;
  maskedPayoutDetails?: string;
  upiId?: string;
  accountHolderName?: string;
  bankName?: string;
  accountNumber?: string;
  maskedAccountNumber?: string;
  ifscCode?: string;
}

export function validateStructuredWithdrawal(
  input: StructuredWithdrawalInput
): StructuredWithdrawalResult {
  const minLimit =
    Number.isFinite(input.minWithdrawalAmount) && (input.minWithdrawalAmount as number) > 0
      ? roundCurrency(input.minWithdrawalAmount as number)
      : 100;
  const cleanAmount = roundCurrency(input.amount);
  if (!Number.isFinite(cleanAmount) || cleanAmount < minLimit) {
    return { ok: false, error: `Minimum withdrawal amount is ${minLimit}.` };
  }
  if (cleanAmount > 10000000) {
    return { ok: false, error: 'Withdrawal amount exceeds maximum single request limit.' };
  }
  if (cleanAmount > roundCurrency(input.availableBalance)) {
    return { ok: false, error: 'Withdrawal amount exceeds your available wallet balance.' };
  }
  if (input.payoutMethod !== 'UPI' && input.payoutMethod !== 'BANK') {
    return { ok: false, error: 'Choose UPI or Bank Account as payment method.' };
  }

  if (input.payoutMethod === 'UPI') {
    const rawUpi = (input.upiId ?? input.payoutDetails ?? '').trim();
    const isUpiId = /^[a-zA-Z0-9._-]{2,64}@[a-zA-Z0-9.-]{2,32}$/.test(rawUpi);
    const digitsOnly = rawUpi.replace(/[^\d]/g, '');
    const isUpiNumber = /^\d{10}$/.test(rawUpi) || (rawUpi.replace(/[\s+-]/g, '') === digitsOnly && /^\d{10}$/.test(digitsOnly));
    if (!isUpiId && !isUpiNumber) {
      return {
        ok: false,
        error: 'Enter a valid UPI ID (e.g. name@bank) or 10-digit UPI mobile number.',
      };
    }
    const cleanUpi = isUpiId ? rawUpi : digitsOnly;
    return {
      ok: true,
      cleanAmount,
      payoutMethod: 'UPI',
      rawPayoutDetails: cleanUpi,
      maskedPayoutDetails: maskUpiDetails(cleanUpi),
      upiId: cleanUpi,
    };
  }

  const holder = (input.accountHolderName || '').trim();
  const bank = (input.bankName || '').trim();
  const accDigits = (input.accountNumber || '').replace(/\s+/g, '');
  const ifsc = (input.ifscCode || '').trim().toUpperCase();

  if (holder.length < 2 || holder.length > 80) {
    return { ok: false, error: 'Enter a valid Account Holder Name (2–80 characters).' };
  }
  if (bank.length < 2 || bank.length > 80) {
    return { ok: false, error: 'Enter a valid Bank Name (2–80 characters).' };
  }
  if (!/^\d{9,18}$/.test(accDigits)) {
    return { ok: false, error: 'Enter a valid Bank Account Number (9 to 18 digits).' };
  }
  if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) {
    return {
      ok: false,
      error: 'Enter a valid 11-character IFSC Code (for example HDFC0001234).',
    };
  }

  const maskedAcc = maskBankAccountNumber(accDigits);
  return {
    ok: true,
    cleanAmount,
    payoutMethod: 'BANK',
    rawPayoutDetails: `${holder} · ${bank} · A/C ${accDigits} · IFSC ${ifsc}`,
    maskedPayoutDetails: `${bank} · A/C ${maskedAcc} · IFSC ${ifsc}`,
    accountHolderName: holder,
    bankName: bank,
    accountNumber: accDigits,
    maskedAccountNumber: maskedAcc,
    ifscCode: ifsc,
  };
}

export function validateWithdrawalInput(
  amount: number,
  availableBalance: number,
  payoutMethod: string,
  payoutDetails: string,
  minWithdrawalAmount = 100
): string | null {
  if (payoutMethod === 'UPI') {
    const res = validateStructuredWithdrawal({
      amount,
      availableBalance,
      minWithdrawalAmount,
      payoutMethod,
      upiId: payoutDetails,
    });
    return res.ok ? null : res.error || 'Invalid UPI withdrawal details.';
  }
  const cleanAmount = roundCurrency(amount);
  if (!Number.isFinite(cleanAmount) || cleanAmount < minWithdrawalAmount) {
    return `Minimum withdrawal amount is ${minWithdrawalAmount}.`;
  }
  if (cleanAmount > roundCurrency(availableBalance)) {
    return 'Withdrawal amount exceeds your available wallet balance.';
  }
  if (payoutMethod !== 'BANK') {
    return 'Choose UPI or Bank Account as payout method.';
  }
  const trimmedDetails = (payoutDetails || '').trim();
  if (trimmedDetails.length < 5 || trimmedDetails.length > 140) {
    return 'Enter valid Bank Account or UPI details.';
  }
  return null;
}

export function sanitizeImageUrl(url?: string): string {
  const trimmed = (url || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/src/assets/images/') && !trimmed.includes('..')) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    return '';
  }
  return '';
}

export function generateTxnId(prefix = 'TXN'): string {
  const randomDigits = crypto.randomInt(100000, 999999);
  const suffix = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `${prefix}-${randomDigits}-${suffix}`;
}

export function generatePaymentRef(): string {
  const block1 = crypto.randomInt(1000, 9999);
  const block2 = crypto.randomInt(100000, 999999);
  return `CRX${block1}${block2}`;
}

export interface RateLimiter {
  check(key: string, nowMs?: number): { allowed: boolean; retryAfterSec: number };
}

export function createRateLimiter(maxRequests: number, windowMs: number): RateLimiter {
  const buckets = new Map<string, number[]>();
  return {
    check(key: string, nowMs = Date.now()) {
      const cutoff = nowMs - windowMs;
      const entries = (buckets.get(key) || []).filter((ts) => ts > cutoff);
      if (entries.length >= maxRequests) {
        const oldest = entries[0] ?? nowMs;
        const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - nowMs) / 1000));
        buckets.set(key, entries);
        return { allowed: false, retryAfterSec };
      }
      entries.push(nowMs);
      buckets.set(key, entries);
      return { allowed: true, retryAfterSec: 0 };
    },
  };
}
