import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import express, { type NextFunction, type Request, type Response } from 'express';
import path from 'node:path';
import type {
  AdminOverviewStats,
  BetSelection,
  CricketMatch,
  MarketResultStatus,
  PayoutMethod,
  WithdrawalRequest,
} from './src/types.ts';
import {
  computeMarketSettlement,
  createRateLimiter,
  generatePaymentRef,
  generateTxnId,
  hashPassword,
  maskBankAccountNumber,
  maskMobileNumber,
  maskUpiDetails,
  normalizeMobile,
  roundCurrency,
  sanitizeImageUrl,
  validateBetPlacement,
  validatePasswordStrength,
  validateRegistrationInput,
  validateStructuredWithdrawal,
  verifyPassword,
} from './server/bettingEngine.ts';
import { buildDefaultMarkets, db, type StoredUser } from './server/store.ts';

const PORT = Number(process.env.PORT) || 3000;
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const SESSION_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours

interface SessionTokenPayload {
  uid: string;
  role: 'USER' | 'ADMIN';
  jti: string;
  exp: number;
}

const revokedTokenIds = new Set<string>();

function signSessionToken(user: StoredUser): string {
  const payload: SessionTokenPayload = {
    uid: user.id,
    role: user.role,
    jti: crypto.randomBytes(12).toString('hex'),
    exp: Date.now() + SESSION_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifySessionToken(token: string): SessionTokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionTokenPayload;
    if (!payload.uid || !payload.exp || payload.exp < Date.now()) return null;
    if (revokedTokenIds.has(payload.jti)) return null;
    return payload;
  } catch {
    return null;
  }
}

interface AuthedRequest extends Request {
  authUser?: StoredUser;
  authTokenPayload?: SessionTokenPayload;
}

const loginLimiter = createRateLimiter(25, 60_000);
const actionLimiter = createRateLimiter(60, 60_000);

function getClientKey(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'unknown';
}

function enforceRateLimit(limiter: ReturnType<typeof createRateLimiter>) {
  return (req: Request, res: Response, next: NextFunction) => {
    const result = limiter.check(getClientKey(req));
    if (!result.allowed) {
      res.status(429).json({
        error: `Too many requests. Please wait ${result.retryAfterSec} seconds and try again.`,
      });
      return;
    }
    next();
  };
}

const SESSION_COOKIE_NAME = 'creaseline_session';

function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie || '';
  const out: Record<string, string> = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(val);
      } catch {
        out[key] = val;
      }
    }
  }
  return out;
}

function isHttpsRequest(req: Request): boolean {
  const proto = req.headers['x-forwarded-proto'];
  if (typeof proto === 'string') {
    return proto.split(',')[0].trim().toLowerCase() === 'https';
  }
  return Boolean(req.secure);
}

function setSessionCookie(req: Request, res: Response, token: string): void {
  const maxAgeSec = Math.floor(SESSION_TTL_MS / 1000);
  const https = isHttpsRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    `Max-Age=${maxAgeSec}`,
    'HttpOnly',
    https ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (https) {
    parts.push('Secure', 'Partitioned');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(req: Request, res: Response): void {
  const https = isHttpsRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'Max-Age=0',
    'HttpOnly',
    https ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (https) {
    parts.push('Secure', 'Partitioned');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function toUserSafeWithdrawal(w: WithdrawalRequest): WithdrawalRequest {
  const masked =
    w.maskedPayoutDetails ||
    (w.payoutMethod === 'UPI'
      ? maskUpiDetails(w.upiId || w.payoutDetails)
      : `${w.bankName || 'Bank'} · A/C ${w.maskedAccountNumber || maskBankAccountNumber(w.accountNumber || '')}${w.ifscCode ? ` · IFSC ${w.ifscCode}` : ''}`);
  return {
    id: w.id,
    transactionId: w.transactionId,
    paymentReferenceNumber: w.paymentReferenceNumber,
    userId: w.userId,
    userFullName: w.userFullName,
    amount: w.amount,
    payoutMethod: w.payoutMethod,
    payoutDetails: masked,
    maskedPayoutDetails: masked,
    accountHolderName: w.accountHolderName,
    bankName: w.bankName,
    maskedAccountNumber: w.maskedAccountNumber,
    ifscCode: w.ifscCode,
    status: w.status,
    isSimulated: w.isSimulated,
    adminRemarks: w.adminRemarks,
    sequenceOrder: w.sequenceOrder,
  };
}

function requireAuth(allowDuringPasswordReset = false) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    const authHeader = req.headers.authorization || '';
    const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const cookieToken = !bearerToken ? parseCookies(req)[SESSION_COOKIE_NAME] || '' : '';
    const token = bearerToken || cookieToken;
    if (!token) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    // CSRF defense-in-depth when authenticating via HttpOnly cookie on state-changing requests
    if (!bearerToken && cookieToken && !['GET', 'HEAD', 'OPTIONS'].includes(req.method.toUpperCase())) {
      const requestedWith = req.headers['x-requested-with'];
      const origin = req.headers.origin;
      const host = (req.headers['x-forwarded-host'] || req.headers.host || '').toString().split(',')[0].trim();
      let sameOrigin = false;
      if (typeof origin === 'string' && host) {
        try {
          sameOrigin = new URL(origin).host === host;
        } catch {
          sameOrigin = false;
        }
      }
      if (requestedWith !== 'CreaseLine' && !sameOrigin) {
        res.status(403).json({ error: 'Invalid request origin.' });
        return;
      }
    }
    const payload = verifySessionToken(token);
    if (!payload) {
      if (cookieToken) clearSessionCookie(req, res);
      res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
      return;
    }
    const user = db.getSnapshot().users.find((u) => u.id === payload.uid);
    if (!user || !user.isActive) {
      res.status(401).json({ error: 'Account is disabled or unavailable.' });
      return;
    }
    if (!allowDuringPasswordReset && user.role !== 'ADMIN' && user.mustChangePassword) {
      res.status(403).json({
        error: 'Mandatory password change required before accessing the dashboard.',
        code: 'PASSWORD_CHANGE_REQUIRED',
      });
      return;
    }
    req.authUser = user;
    req.authTokenPayload = payload;
    next();
  };
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
  if (!req.authUser || req.authUser.role !== 'ADMIN') {
    res.status(403).json({ error: 'Administrator privileges required.' });
    return;
  }
  next();
}

function requireRegularUser(req: AuthedRequest, res: Response, next: NextFunction) {
  if (!req.authUser || req.authUser.role !== 'USER') {
    res.status(403).json({ error: 'This action is restricted to player accounts.' });
    return;
  }
  next();
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '512kb' }));

  // Basic security headers (iframe compatible)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.get(['/api/health', '/healthz'], (_req, res) => {
    res.json({ ok: true });
  });

  // --- REAL-TIME UPDATE STREAM (no PII — broadcasts version ticks only) ---
  app.get('/api/stream', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    res.write(`data: ${JSON.stringify({ version: db.getSnapshot().version, topic: 'connected' })}\n\n`);
    const unsubscribe = db.subscribe((version, topic) => {
      res.write(`data: ${JSON.stringify({ version, topic })}\n\n`);
    });
    const heartbeat = setInterval(() => {
      res.write(': ping\n\n');
    }, 25_000);

    req.on('close', () => {
      clearInterval(heartbeat);
      unsubscribe();
    });
  });

  // --- AUTHENTICATION ---
  app.post('/api/auth/login', enforceRateLimit(loginLimiter), (req, res) => {
    const loginIdRaw = typeof req.body?.loginId === 'string' ? req.body.loginId.trim() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!loginIdRaw || !password) {
      res.status(400).json({ error: 'Enter your Phone Number / Login ID and Password.' });
      return;
    }

    const digitsOnly = loginIdRaw.replace(/[^\d]/g, '');
    const users = db.getSnapshot().users;
    const found = users.find((u) => {
      if (u.loginId === loginIdRaw) return true;
      if (u.role === 'USER' && digitsOnly.length === 10 && u.mobileNumber === digitsOnly) return true;
      if (u.role === 'USER' && u.normalizedMobile === loginIdRaw.replace(/\s+/g, '')) return true;
      return false;
    });

    if (!found || !verifyPassword(password, found.passwordHash)) {
      res.status(401).json({ error: 'Invalid Login ID or password.' });
      return;
    }
    if (!found.isActive) {
      res.status(403).json({ error: 'This account has been deactivated by an administrator.' });
      return;
    }

    const token = signSessionToken(found);
    setSessionCookie(req, res, token);
    res.json({
      token,
      user: db.toSafeUser(found, true),
    });
  });

  app.post('/api/auth/register', enforceRateLimit(loginLimiter), async (req, res) => {
    const countryCode = typeof req.body?.countryCode === 'string' ? req.body.countryCode.trim() : '+91';
    const mobileNumber = typeof req.body?.mobileNumber === 'string' ? req.body.mobileNumber.replace(/[^\d]/g, '') : '';
    const fullName = typeof req.body?.fullName === 'string' ? req.body.fullName.trim() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const confirmPassword = typeof req.body?.confirmPassword === 'string' ? req.body.confirmPassword : '';
    const ageVerified = Boolean(req.body?.ageVerified);
    const jurisdiction =
      typeof req.body?.jurisdiction === 'string' && req.body.jurisdiction.trim()
        ? req.body.jurisdiction.trim().slice(0, 60)
        : 'Standard Account';

    const validationError = validateRegistrationInput({
      countryCode,
      mobileNumber,
      fullName,
      password,
      confirmPassword,
      ageVerified,
    });
    if (validationError) {
      res.status(400).json({ error: validationError });
      return;
    }

    const normalized = normalizeMobile(countryCode, mobileNumber);
    try {
      const created = await db.runTransaction('user:register', (draft) => {
        const duplicate = draft.users.find(
          (u) => u.normalizedMobile === normalized || u.mobileNumber === mobileNumber || u.loginId === mobileNumber
        );
        if (duplicate) {
          throw new Error('DUPLICATE_MOBILE');
        }
        const userId = `usr-${crypto.randomBytes(6).toString('hex')}`;
        const newUser: StoredUser = {
          id: userId,
          loginId: mobileNumber,
          role: 'USER',
          fullName,
          countryCode,
          mobileNumber,
          maskedMobile: maskMobileNumber(countryCode, mobileNumber),
          normalizedMobile: normalized,
          passwordHash: hashPassword(password),
          mustChangePassword: false,
          walletBalance: 1000,
          totalDeposits: 1000,
          totalWithdrawals: 0,
          totalWinnings: 0,
          ageVerified: true,
          jurisdiction,
          accountMode: 'DEMO_POINTS',
          kycStatus: 'UNVERIFIED',
          isActive: true,
          sequenceOrder: db.nextSequence(draft),
        };
        draft.users.push(newUser);
        draft.transactions.unshift({
          id: `wtx-${crypto.randomBytes(6).toString('hex')}`,
          transactionId: generateTxnId('WEL'),
          userId: newUser.id,
          userFullName: newUser.fullName,
          type: 'ADMIN_CREDIT',
          amount: 1000,
          balanceBefore: 0,
          balanceAfter: 1000,
          referenceId: 'WELCOME-CREDIT',
          remarks: 'Welcome Wallet Credit',
          actorName: 'System Onboarding',
          sequenceOrder: db.nextSequence(draft),
        });
        draft.notifications.unshift({
          id: `ntf-${crypto.randomBytes(6).toString('hex')}`,
          userId: newUser.id,
          title: 'Account Created Successfully',
          message: 'Welcome to 365BOOK. 1,000 PTS have been credited to your wallet.',
          category: 'SYSTEM',
          isRead: false,
          sequenceOrder: db.nextSequence(draft),
        });
        return newUser;
      });

      const token = signSessionToken(created);
      setSessionCookie(req, res, token);
      res.status(201).json({
        token,
        user: db.toSafeUser(created, true),
        message: 'Account created successfully.',
      });
    } catch (err) {
      if (err instanceof Error && err.message === 'DUPLICATE_MOBILE') {
        res.status(409).json({ error: 'An account with this mobile number already exists.' });
        return;
      }
      res.status(500).json({ error: 'Unable to complete registration.' });
    }
  });

  app.get('/api/auth/session', (req: Request, res: Response) => {
    const authHeader = req.headers.authorization || '';
    const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const cookieToken = !bearerToken ? parseCookies(req)[SESSION_COOKIE_NAME] || '' : '';
    const token = bearerToken || cookieToken;
    if (!token) {
      res.json({ user: null });
      return;
    }
    const payload = verifySessionToken(token);
    if (!payload) {
      if (cookieToken) clearSessionCookie(req, res);
      res.json({ user: null });
      return;
    }
    const user = db.getSnapshot().users.find((u) => u.id === payload.uid);
    if (!user || !user.isActive) {
      if (cookieToken) clearSessionCookie(req, res);
      res.json({ user: null });
      return;
    }
    res.json({ user: db.toSafeUser(user, true) });
  });

  app.get('/api/auth/me', requireAuth(true), (req: AuthedRequest, res) => {
    res.json({ user: db.toSafeUser(req.authUser!, true) });
  });

  app.post('/api/auth/logout', (req: Request, res: Response) => {
    const authHeader = req.headers.authorization || '';
    const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const cookieToken = parseCookies(req)[SESSION_COOKIE_NAME] || '';
    const token = bearerToken || cookieToken;
    if (token) {
      const payload = verifySessionToken(token);
      if (payload?.jti) {
        revokedTokenIds.add(payload.jti);
      }
    }
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  app.post('/api/auth/change-password', requireAuth(true), async (req: AuthedRequest, res) => {
    const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
    const confirmPassword = typeof req.body?.confirmPassword === 'string' ? req.body.confirmPassword : '';

    if (!verifyPassword(currentPassword, req.authUser!.passwordHash)) {
      res.status(400).json({ error: 'Current password is incorrect.' });
      return;
    }
    const pwdErr = validatePasswordStrength(newPassword);
    if (pwdErr) {
      res.status(400).json({ error: pwdErr });
      return;
    }
    if (newPassword !== confirmPassword) {
      res.status(400).json({ error: 'New password and confirmation do not match.' });
      return;
    }
    if (currentPassword === newPassword) {
      res.status(400).json({ error: 'New password must be different from your current password.' });
      return;
    }

    const updated = await db.runTransaction('auth:password', (draft) => {
      const target = draft.users.find((u) => u.id === req.authUser!.id);
      if (!target) throw new Error('USER_NOT_FOUND');
      target.passwordHash = hashPassword(newPassword);
      target.mustChangePassword = false;

      if (target.role === 'ADMIN') {
        draft.auditLogs.unshift({
          id: `aud-${crypto.randomBytes(6).toString('hex')}`,
          sequenceOrder: db.nextSequence(draft),
          actorId: target.id,
          actorName: target.fullName,
          category: 'AUTH',
          action: 'Admin Account Updated',
          targetName: 'Administrator Account',
          details: 'Admin account security updated.',
        });
      }
      return target;
    });

    res.json({ user: db.toSafeUser(updated, true), message: 'Password changed successfully.' });
  });

  app.patch('/api/auth/profile', requireAuth(), async (req: AuthedRequest, res) => {
    const fullName = typeof req.body?.fullName === 'string' ? req.body.fullName.trim() : '';
    const jurisdiction = typeof req.body?.jurisdiction === 'string' ? req.body.jurisdiction.trim() : '';
    const kycDocumentRef = typeof req.body?.kycDocumentRef === 'string' ? req.body.kycDocumentRef.trim() : '';
    const submitKyc = Boolean(req.body?.submitKyc);

    if (fullName && (fullName.length < 2 || fullName.length > 60)) {
      res.status(400).json({ error: 'Full name must be between 2 and 60 characters.' });
      return;
    }

    const updated = await db.runTransaction('user:profile', (draft) => {
      const target = draft.users.find((u) => u.id === req.authUser!.id);
      if (!target) throw new Error('USER_NOT_FOUND');
      if (fullName) target.fullName = fullName;
      if (jurisdiction) target.jurisdiction = jurisdiction.slice(0, 60);
      if (submitKyc && kycDocumentRef.length >= 5) {
        target.kycDocumentRef = kycDocumentRef.slice(0, 40);
        if (target.kycStatus !== 'VERIFIED') {
          target.kycStatus = 'PENDING';
        }
      }
      return target;
    });

    res.json({ user: db.toSafeUser(updated, true) });
  });

  // --- PUBLIC CRICKET MATCHES (Read-only, zero user PII — enables guest browsing before Login/Sign Up) ---
  app.get('/api/public/matches', (_req, res) => {
    const matches = db.getSnapshot().matches.filter((m) => m.isActive);
    res.json({ matches });
  });

  // --- MATCHES & MARKETS (User + Admin Read) ---
  app.get('/api/matches', requireAuth(), (req: AuthedRequest, res) => {
    const isAdmin = req.authUser!.role === 'ADMIN';
    const search = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
    const status = typeof req.query.status === 'string' ? req.query.status.toUpperCase() : 'ALL';

    let matches = db.getSnapshot().matches;
    if (!isAdmin) {
      matches = matches.filter((m) => m.isActive);
    }
    if (status !== 'ALL') {
      matches = matches.filter((m) => m.status === status);
    }
    if (search) {
      matches = matches.filter(
        (m) =>
          m.team1Name.toLowerCase().includes(search) ||
          m.team2Name.toLowerCase().includes(search) ||
          m.seriesName.toLowerCase().includes(search)
      );
    }
    res.json({ matches });
  });

  app.get('/api/matches/:id', requireAuth(), (req: AuthedRequest, res) => {
    const match = db.getSnapshot().matches.find((m) => m.id === req.params.id);
    if (!match || (!match.isActive && req.authUser!.role !== 'ADMIN')) {
      res.status(404).json({ error: 'Cricket match not found.' });
      return;
    }
    res.json({ match });
  });

  // --- USER BETTING ---
  app.post('/api/bets', requireAuth(), requireRegularUser, enforceRateLimit(actionLimiter), async (req: AuthedRequest, res) => {
    const matchId = typeof req.body?.matchId === 'string' ? req.body.matchId : '';
    const marketId = typeof req.body?.marketId === 'string' ? req.body.marketId : '';
    const selection = req.body?.selection as BetSelection;
    const teamSide =
      req.body?.teamSide === 'TEAM1' || req.body?.teamSide === 'TEAM2'
        ? (req.body.teamSide as 'TEAM1' | 'TEAM2')
        : undefined;
    const stake = Number(req.body?.stake);
    const idempotencyKey = typeof req.body?.idempotencyKey === 'string' ? req.body.idempotencyKey.trim() : '';

    try {
      const outcome = await db.runTransaction('bet:place', (draft) => {
        const user = draft.users.find((u) => u.id === req.authUser!.id);
        if (!user) throw new Error('USER_NOT_FOUND');

        const match = draft.matches.find((m) => m.id === matchId);
        const market = match?.markets.find((mk) => mk.id === marketId);
        const existingKeys = new Set(draft.bets.map((b) => b.idempotencyKey));

        const check = validateBetPlacement({
          match,
          market,
          selection,
          teamSide,
          stake,
          availableBalance: user.walletBalance,
          idempotencyKey,
          existingIdempotencyKeys: existingKeys,
        });

        if (!check.ok || !check.acceptedRatio || !check.potentialReturn) {
          throw new Error(`VALIDATION:${check.error || 'Invalid bet parameters.'}`);
        }

        const cleanStake = roundCurrency(stake);
        const balanceBefore = roundCurrency(user.walletBalance);
        const balanceAfter = roundCurrency(balanceBefore - cleanStake);
        if (balanceAfter < 0) {
          throw new Error('VALIDATION:Insufficient wallet balance.');
        }

        user.walletBalance = balanceAfter;

        const txnId = generateTxnId('BET');
        const betId = `bet-${crypto.randomBytes(6).toString('hex')}`;
        const inningsLabel =
          market!.category === 'OVER_FANCY'
            ? market!.innings === 2
              ? '2nd Inn · '
              : '1st Inn · '
            : '';
        const selectionLabel = check.resolvedTeamName
          ? `${check.resolvedTeamName} ${selection}`
          : selection;

        const bet = {
          id: betId,
          transactionId: txnId,
          idempotencyKey,
          userId: user.id,
          userFullName: user.fullName,
          matchId: match!.id,
          matchName: `${match!.team1Name} vs ${match!.team2Name}`,
          marketId: market!.id,
          marketName: `${inningsLabel}${market!.name}`,
          marketCategory: market!.category,
          innings: market!.innings,
          teamSide: check.resolvedTeamSide,
          teamNameSnapshot: check.resolvedTeamName,
          sessionSnapshot: check.resolvedTeamName || market!.sessionValue,
          selection,
          stake: cleanStake,
          acceptedRatio: check.acceptedRatio,
          potentialReturn: check.potentialReturn,
          payoutAmount: 0,
          status: 'PENDING' as const,
          sequenceOrder: db.nextSequence(draft),
        };
        draft.bets.unshift(bet);

        draft.transactions.unshift({
          id: `wtx-${crypto.randomBytes(6).toString('hex')}`,
          transactionId: txnId,
          userId: user.id,
          userFullName: user.fullName,
          type: 'BET_STAKE',
          amount: -cleanStake,
          balanceBefore,
          balanceAfter,
          referenceId: betId,
          remarks: `${bet.matchName} · ${bet.marketName} (${selectionLabel} @ ${check.acceptedRatio.toFixed(2)})`,
          actorName: user.fullName,
          sequenceOrder: db.nextSequence(draft),
        });

        draft.notifications.unshift({
          id: `ntf-${crypto.randomBytes(6).toString('hex')}`,
          userId: user.id,
          title: 'Bet Confirmed',
          message: `${bet.matchName} · ${bet.marketName} (${selectionLabel} @ ${check.acceptedRatio.toFixed(2)}) · Stake ${cleanStake.toLocaleString()} · TXN ${txnId}`,
          category: 'BET',
          isRead: false,
          sequenceOrder: db.nextSequence(draft),
        });

        return { bet, user: db.toSafeUser(user, true) };
      });

      res.status(201).json(outcome);
    } catch (err) {
      if (err instanceof Error && err.message.startsWith('VALIDATION:')) {
        res.status(400).json({ error: err.message.replace('VALIDATION:', '') });
        return;
      }
      res.status(500).json({ error: 'Unable to process bet placement.' });
    }
  });

  app.get('/api/bets/my', requireAuth(), (req: AuthedRequest, res) => {
    const bets = db.getSnapshot().bets.filter((b) => b.userId === req.authUser!.id);
    res.json({ bets });
  });

  // --- USER WALLET & WITHDRAWALS ---
  app.get('/api/wallet', requireAuth(), (req: AuthedRequest, res) => {
    const snap = db.getSnapshot();
    const user = snap.users.find((u) => u.id === req.authUser!.id)!;
    const transactions = snap.transactions.filter((t) => t.userId === user.id);
    const withdrawals = snap.withdrawals
      .filter((w) => w.userId === user.id)
      .map(toUserSafeWithdrawal);

    res.json({
      wallet: {
        availableBalance: roundCurrency(user.walletBalance),
        totalDeposits: roundCurrency(user.totalDeposits),
        totalWithdrawals: roundCurrency(user.totalWithdrawals),
        totalWinnings: roundCurrency(user.totalWinnings),
        minWithdrawalAmount: roundCurrency(snap.minWithdrawalAmount || 100),
        accountMode: user.accountMode,
        kycStatus: user.kycStatus,
      },
      transactions,
      withdrawals,
    });
  });

  app.post('/api/withdrawals', requireAuth(), requireRegularUser, enforceRateLimit(actionLimiter), async (req: AuthedRequest, res) => {
    const amount = Number(req.body?.amount);
    const payoutMethod = (req.body?.payoutMethod || 'UPI') as PayoutMethod;
    const upiId = typeof req.body?.upiId === 'string' ? req.body.upiId.trim() : '';
    const accountHolderName = typeof req.body?.accountHolderName === 'string' ? req.body.accountHolderName.trim() : '';
    const bankName = typeof req.body?.bankName === 'string' ? req.body.bankName.trim() : '';
    const accountNumber = typeof req.body?.accountNumber === 'string' ? req.body.accountNumber.trim() : '';
    const ifscCode = typeof req.body?.ifscCode === 'string' ? req.body.ifscCode.trim() : '';
    const payoutDetails = typeof req.body?.payoutDetails === 'string' ? req.body.payoutDetails.trim() : '';

    try {
      const outcome = await db.runTransaction('withdrawal:create', (draft) => {
        const user = draft.users.find((u) => u.id === req.authUser!.id);
        if (!user) throw new Error('USER_NOT_FOUND');

        const validation = validateStructuredWithdrawal({
          amount,
          availableBalance: user.walletBalance,
          minWithdrawalAmount: draft.minWithdrawalAmount || 100,
          payoutMethod,
          upiId,
          accountHolderName,
          bankName,
          accountNumber,
          ifscCode,
          payoutDetails,
        });
        if (!validation.ok) {
          throw new Error(`VALIDATION:${validation.error || 'Invalid withdrawal details.'}`);
        }

        const cleanAmount = validation.cleanAmount!;
        const balanceBefore = roundCurrency(user.walletBalance);
        const balanceAfter = roundCurrency(balanceBefore - cleanAmount);
        user.walletBalance = balanceAfter;
        user.totalWithdrawals = roundCurrency(user.totalWithdrawals + cleanAmount);

        const txnId = generateTxnId('WDR');
        const paymentRef = generatePaymentRef();
        const methodText = validation.payoutMethod === 'BANK' ? 'Bank Account' : 'UPI';
        const withdrawal: WithdrawalRequest = {
          id: `wd-${crypto.randomBytes(6).toString('hex')}`,
          transactionId: txnId,
          paymentReferenceNumber: paymentRef,
          userId: user.id,
          userFullName: user.fullName,
          userMobile: `${user.countryCode} ${user.mobileNumber}`,
          amount: cleanAmount,
          payoutMethod: validation.payoutMethod!,
          payoutDetails: validation.rawPayoutDetails!,
          maskedPayoutDetails: validation.maskedPayoutDetails!,
          upiId: validation.upiId,
          accountHolderName: validation.accountHolderName,
          bankName: validation.bankName,
          accountNumber: validation.accountNumber,
          maskedAccountNumber: validation.maskedAccountNumber,
          ifscCode: validation.ifscCode,
          status: 'APPROVED',
          isSimulated: false,
          adminRemarks: 'Withdrawal processed successfully',
          sequenceOrder: db.nextSequence(draft),
        };
        draft.withdrawals.unshift(withdrawal);

        draft.transactions.unshift({
          id: `wtx-${crypto.randomBytes(6).toString('hex')}`,
          transactionId: txnId,
          userId: user.id,
          userFullName: user.fullName,
          type: 'WITHDRAWAL_APPROVED',
          amount: -cleanAmount,
          balanceBefore,
          balanceAfter,
          referenceId: paymentRef,
          remarks: `Withdrawal Successful (${methodText}: ${validation.maskedPayoutDetails})`,
          actorName: user.fullName,
          sequenceOrder: db.nextSequence(draft),
        });

        draft.notifications.unshift({
          id: `ntf-${crypto.randomBytes(6).toString('hex')}`,
          userId: user.id,
          title: 'Withdrawal Successful',
          message: `Withdrawal of ${cleanAmount.toLocaleString()} PTS (TXN ${txnId}) via ${methodText} completed successfully.`,
          category: 'WITHDRAWAL',
          isRead: false,
          sequenceOrder: db.nextSequence(draft),
        });

        return { withdrawal: toUserSafeWithdrawal(withdrawal), user: db.toSafeUser(user, true) };
      });

      res.status(201).json(outcome);
    } catch (err) {
      if (err instanceof Error && err.message.startsWith('VALIDATION:')) {
        res.status(400).json({ error: err.message.replace('VALIDATION:', '') });
        return;
      }
      res.status(500).json({ error: 'Unable to submit withdrawal request.' });
    }
  });

  // Clearly labeled Simulated Demo Provider Confirmation (strictly blocked for real-money accounts)
  app.post('/api/withdrawals/:id/demo-confirm', requireAuth(), requireRegularUser, enforceRateLimit(actionLimiter), async (req: AuthedRequest, res) => {
    try {
      const outcome = await db.runTransaction('withdrawal:demo-confirm', (draft) => {
        const user = draft.users.find((u) => u.id === req.authUser!.id);
        if (!user) throw new Error('NOT_FOUND');
        if (user.accountMode !== 'DEMO_POINTS') {
          throw new Error('REAL_MODE_FORBIDDEN');
        }
        const target = draft.withdrawals.find(
          (w) => w.id === req.params.id && w.userId === user.id
        );
        if (!target) throw new Error('NOT_FOUND');
        if (target.status !== 'PENDING') throw new Error('ALREADY_PROCESSED');

        target.status = 'APPROVED';
        target.isSimulated = true;
        target.adminRemarks = 'Simulated Demo Payment Provider Confirmation (Demo Points Mode)';
        user.totalWithdrawals = roundCurrency(user.totalWithdrawals + target.amount);

        draft.transactions.unshift({
          id: `wtx-${crypto.randomBytes(6).toString('hex')}`,
          transactionId: generateTxnId('SIM'),
          userId: user.id,
          userFullName: user.fullName,
          type: 'WITHDRAWAL_APPROVED',
          amount: 0,
          balanceBefore: roundCurrency(user.walletBalance),
          balanceAfter: roundCurrency(user.walletBalance),
          referenceId: target.paymentReferenceNumber,
          remarks: `Simulated Demo Withdrawal Confirmed (${target.amount.toLocaleString()} PTS · Ref ${target.paymentReferenceNumber})`,
          actorName: 'Demo Payment Simulator',
          sequenceOrder: db.nextSequence(draft),
        });

        draft.notifications.unshift({
          id: `ntf-${crypto.randomBytes(6).toString('hex')}`,
          userId: user.id,
          title: 'Withdrawal Successful (Demo Mode)',
          message: `Simulated payout of ${target.amount.toLocaleString()} PTS confirmed · TXN ${target.transactionId}.`,
          category: 'WITHDRAWAL',
          isRead: false,
          sequenceOrder: db.nextSequence(draft),
        });

        return { withdrawal: toUserSafeWithdrawal(target), user: db.toSafeUser(user, true) };
      });

      res.json(outcome);
    } catch (err) {
      if (err instanceof Error && err.message === 'REAL_MODE_FORBIDDEN') {
        res.status(403).json({
          error: 'Real-money withdrawals require verified payment provider / Admin confirmation.',
        });
        return;
      }
      if (err instanceof Error && err.message === 'ALREADY_PROCESSED') {
        res.status(409).json({ error: 'This withdrawal has already been finalized.' });
        return;
      }
      res.status(404).json({ error: 'Withdrawal request not found.' });
    }
  });

  // --- NOTIFICATIONS, ANNOUNCEMENTS, SUPPORT ---
  app.get('/api/notifications', requireAuth(), (req: AuthedRequest, res) => {
    const notifications = db.getSnapshot().notifications.filter((n) => n.userId === req.authUser!.id);
    res.json({ notifications });
  });

  app.post('/api/notifications/read', requireAuth(), async (req: AuthedRequest, res) => {
    await db.runTransaction('notifications:read', (draft) => {
      for (const n of draft.notifications) {
        if (n.userId === req.authUser!.id) {
          n.isRead = true;
        }
      }
    });
    res.json({ ok: true });
  });

  app.get('/api/announcements', requireAuth(), (_req, res) => {
    const announcements = db.getSnapshot().announcements.filter((a) => a.isActive);
    res.json({ announcements });
  });

  app.get('/api/support', requireAuth(), (req: AuthedRequest, res) => {
    const tickets = db.getSnapshot().supportTickets.filter((t) => t.userId === req.authUser!.id);
    res.json({ tickets });
  });

  app.post('/api/support', requireAuth(), async (req: AuthedRequest, res) => {
    const subject = typeof req.body?.subject === 'string' ? req.body.subject.trim() : '';
    const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    if (subject.length < 3 || subject.length > 100 || message.length < 5 || message.length > 600) {
      res.status(400).json({ error: 'Provide a clear subject and support message.' });
      return;
    }

    const ticket = await db.runTransaction('support:create', (draft) => {
      const item = {
        id: `sup-${crypto.randomBytes(6).toString('hex')}`,
        ticketCode: `SUP-${crypto.randomInt(1000, 9999)}`,
        userId: req.authUser!.id,
        userFullName: req.authUser!.fullName,
        subject,
        message,
        status: 'OPEN' as const,
        adminReply: '',
        sequenceOrder: db.nextSequence(draft),
      };
      draft.supportTickets.unshift(item);
      return item;
    });

    res.status(201).json({ ticket });
  });

  // =========================================================================
  // ADMIN-ONLY ENDPOINTS (Strict RBAC via requireAuth() + requireAdmin)
  // =========================================================================

  app.get('/api/admin/overview', requireAuth(), requireAdmin, (_req, res) => {
    const snap = db.getSnapshot();
    const regularUsers = snap.users.filter((u) => u.role === 'USER');
    const pendingWithdrawals = snap.withdrawals.filter((w) => w.status === 'PENDING');
    const stats: AdminOverviewStats = {
      totalUsers: regularUsers.length,
      activeMatches: snap.matches.filter((m) => m.isActive).length,
      liveMatches: snap.matches.filter((m) => m.isActive && m.status === 'LIVE').length,
      pendingBets: snap.bets.filter((b) => b.status === 'PENDING').length,
      totalBetsCount: snap.bets.length,
      pendingWithdrawals: pendingWithdrawals.length,
      pendingWithdrawalAmount: roundCurrency(
        pendingWithdrawals.reduce((sum, w) => sum + w.amount, 0)
      ),
      totalUserWalletLiquidity: roundCurrency(
        regularUsers.reduce((sum, u) => sum + u.walletBalance, 0)
      ),
      settledWinsCount: snap.bets.filter((b) => b.status === 'PASS').length,
      openSupportTickets: snap.supportTickets.filter((t) => t.status === 'OPEN').length,
    };
    res.json({ stats });
  });

  app.get('/api/admin/users', requireAuth(), requireAdmin, (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
    let users = db
      .getSnapshot()
      .users.filter((u) => u.role === 'USER')
      .map((u) => db.toSafeUser(u, true));
    if (q) {
      users = users.filter(
        (u) =>
          u.fullName.toLowerCase().includes(q) ||
          (u.mobileNumber || '').includes(q) ||
          u.loginId.toLowerCase().includes(q)
      );
    }
    res.json({ users });
  });

  app.post('/api/admin/users/:id/wallet', requireAuth(), requireAdmin, async (req: AuthedRequest, res) => {
    const operation = req.body?.operation === 'DEDUCT' ? 'DEDUCT' : 'CREDIT';
    const amount = roundCurrency(Number(req.body?.amount));
    const remarks = typeof req.body?.remarks === 'string' ? req.body.remarks.trim() : '';

    if (!Number.isFinite(amount) || amount <= 0 || amount > 10_000_000) {
      res.status(400).json({ error: 'Enter a valid positive amount.' });
      return;
    }
    if (remarks.length < 3 || remarks.length > 160) {
      res.status(400).json({ error: 'Transaction remark is required (minimum 3 characters).' });
      return;
    }

    try {
      const result = await db.runTransaction('admin:wallet', (draft) => {
        const user = draft.users.find((u) => u.id === req.params.id && u.role === 'USER');
        if (!user) throw new Error('NOT_FOUND');

        const balanceBefore = roundCurrency(user.walletBalance);
        if (operation === 'DEDUCT' && amount > balanceBefore) {
          throw new Error('INSUFFICIENT');
        }

        const delta = operation === 'CREDIT' ? amount : -amount;
        const balanceAfter = roundCurrency(balanceBefore + delta);
        user.walletBalance = balanceAfter;
        if (operation === 'CREDIT') {
          user.totalDeposits = roundCurrency(user.totalDeposits + amount);
        }

        const txnId = generateTxnId(operation === 'CREDIT' ? 'CRD' : 'DEB');
        const txn = {
          id: `wtx-${crypto.randomBytes(6).toString('hex')}`,
          transactionId: txnId,
          userId: user.id,
          userFullName: user.fullName,
          type: operation === 'CREDIT' ? ('ADMIN_CREDIT' as const) : ('ADMIN_DEBIT' as const),
          amount: delta,
          balanceBefore,
          balanceAfter,
          referenceId: txnId,
          remarks,
          actorName: req.authUser!.fullName,
          sequenceOrder: db.nextSequence(draft),
        };
        draft.transactions.unshift(txn);

        draft.notifications.unshift({
          id: `ntf-${crypto.randomBytes(6).toString('hex')}`,
          userId: user.id,
          title: operation === 'CREDIT' ? 'Wallet Credited' : 'Wallet Adjusted',
          message: `${operation === 'CREDIT' ? '+' : '-'}${amount.toLocaleString()} · ${remarks} · TXN ${txnId}`,
          category: 'WALLET',
          isRead: false,
          sequenceOrder: db.nextSequence(draft),
        });

        draft.auditLogs.unshift({
          id: `aud-${crypto.randomBytes(6).toString('hex')}`,
          sequenceOrder: db.nextSequence(draft),
          actorId: req.authUser!.id,
          actorName: req.authUser!.fullName,
          category: 'WALLET',
          action: operation === 'CREDIT' ? 'Admin Wallet Credit' : 'Admin Wallet Deduction',
          targetName: user.fullName,
          details: `${operation === 'CREDIT' ? '+' : '-'}${amount.toLocaleString()} (${balanceBefore.toLocaleString()} -> ${balanceAfter.toLocaleString()}) · ${remarks} · ${txnId}`,
        });

        return { user: db.toSafeUser(user, true), transaction: txn };
      });
      res.json(result);
    } catch (err) {
      if (err instanceof Error && err.message === 'NOT_FOUND') {
        res.status(404).json({ error: 'User account not found.' });
        return;
      }
      if (err instanceof Error && err.message === 'INSUFFICIENT') {
        res.status(400).json({ error: 'Deduction exceeds user available balance.' });
        return;
      }
      res.status(500).json({ error: 'Wallet adjustment failed.' });
    }
  });

  app.post('/api/admin/users/:id/kyc', requireAuth(), requireAdmin, async (req: AuthedRequest, res) => {
    const kycStatus = req.body?.kycStatus;
    const isActive = typeof req.body?.isActive === 'boolean' ? req.body.isActive : undefined;
    if (kycStatus && !['UNVERIFIED', 'PENDING', 'VERIFIED'].includes(kycStatus)) {
      res.status(400).json({ error: 'Invalid KYC status.' });
      return;
    }

    const updated = await db.runTransaction('admin:user-status', (draft) => {
      const user = draft.users.find((u) => u.id === req.params.id && u.role === 'USER');
      if (!user) throw new Error('NOT_FOUND');
      if (kycStatus) user.kycStatus = kycStatus;
      if (typeof isActive === 'boolean') user.isActive = isActive;

      draft.auditLogs.unshift({
        id: `aud-${crypto.randomBytes(6).toString('hex')}`,
        sequenceOrder: db.nextSequence(draft),
        actorId: req.authUser!.id,
        actorName: req.authUser!.fullName,
        category: 'SYSTEM',
        action: 'Updated User Compliance / Access',
        targetName: user.fullName,
        details: `KYC: ${user.kycStatus} | Account Active: ${user.isActive ? 'Yes' : 'No'}`,
      });
      return db.toSafeUser(user, true);
    });
    res.json({ user: updated });
  });

  // --- ADMIN MATCH MANAGEMENT ---
  const VALID_LEAGUE_CATEGORIES = [
    'International Cricket',
    'T20 Leagues',
    'Test Matches',
    'One Day Matches',
    'Domestic Cricket',
  ] as const;

  const VALID_FILTER_CATEGORIES = [
    'In-Play',
    'Today',
    'Early',
    'Champion',
    'Other Competitions',
  ] as const;

  app.post('/api/admin/matches', requireAuth(), requireAdmin, async (req: AuthedRequest, res) => {
    const team1Name = typeof req.body?.team1Name === 'string' ? req.body.team1Name.trim() : '';
    const team2Name = typeof req.body?.team2Name === 'string' ? req.body.team2Name.trim() : '';
    const team1Logo = sanitizeImageUrl(req.body?.team1Logo);
    const team2Logo = sanitizeImageUrl(req.body?.team2Logo);
    const seriesName = typeof req.body?.seriesName === 'string' && req.body.seriesName.trim()
      ? req.body.seriesName.trim().slice(0, 80)
      : 'International Cricket Series';
    const format = ['T20', 'ODI', 'TEST'].includes(req.body?.format) ? req.body.format : 'T20';
    const status = ['LIVE', 'UPCOMING', 'COMPLETED'].includes(req.body?.status) ? req.body.status : 'UPCOMING';
    const leagueCategory = VALID_LEAGUE_CATEGORIES.includes(req.body?.leagueCategory)
      ? req.body.leagueCategory
      : format === 'TEST'
        ? 'Test Matches'
        : format === 'ODI'
          ? 'One Day Matches'
          : 'International Cricket';
    const filterCategory = VALID_FILTER_CATEGORIES.includes(req.body?.filterCategory)
      ? req.body.filterCategory
      : status === 'LIVE'
        ? 'In-Play'
        : 'Today';
    const matchResult = typeof req.body?.matchResult === 'string' ? req.body.matchResult.trim().slice(0, 120) : '';

    if (team1Name.length < 2 || team2Name.length < 2) {
      res.status(400).json({ error: 'Enter valid Team 1 and Team 2 names.' });
      return;
    }
    if (team1Name.toLowerCase() === team2Name.toLowerCase()) {
      res.status(400).json({ error: 'Team 1 and Team 2 names must be different.' });
      return;
    }

    const initScore = Number.isInteger(Number(req.body?.currentScore)) && Number(req.body?.currentScore) >= 0 && Number(req.body?.currentScore) <= 999
      ? Number(req.body?.currentScore)
      : 0;
    const initWickets = Number.isInteger(Number(req.body?.wickets)) && Number(req.body?.wickets) >= 0 && Number(req.body?.wickets) <= 10
      ? Number(req.body?.wickets)
      : 0;
    const initOver =
      typeof req.body?.currentOver === 'string' && /^\d{1,3}(\.[0-5])?$/.test(req.body.currentOver.trim())
        ? req.body.currentOver.trim()
        : '0.0';

    const toShort = (name: string) =>
      name
        .split(/\s+/)
        .map((w) => w[0] || '')
        .join('')
        .toUpperCase()
        .slice(0, 3) || name.slice(0, 3).toUpperCase();

    const match = await db.runTransaction('admin:match-create', (draft) => {
      const matchId = `match-${crypto.randomBytes(5).toString('hex')}`;
      const newMatch: CricketMatch = {
        id: matchId,
        team1Name: team1Name.slice(0, 50),
        team1Short: toShort(team1Name),
        team1Logo,
        team2Name: team2Name.slice(0, 50),
        team2Short: toShort(team2Name),
        team2Logo,
        seriesName,
        leagueCategory,
        filterCategory,
        format,
        status,
        isActive: true,
        allMarketsLocked: status === 'COMPLETED',
        battingTeam: team1Name.slice(0, 50),
        currentInnings: 1,
        currentScore: initScore,
        wickets: initWickets,
        currentOver: initOver,
        innings1Score: initScore,
        innings1Wickets: initWickets,
        innings1Over: initOver,
        innings2Score: 0,
        innings2Wickets: 0,
        innings2Over: '0.0',
        matchResult,
        markets: buildDefaultMarkets(matchId, team1Name.slice(0, 50), team2Name.slice(0, 50), status),
        sequenceOrder: db.nextSequence(draft),
      };
      draft.matches.unshift(newMatch);

      draft.auditLogs.unshift({
        id: `aud-${crypto.randomBytes(6).toString('hex')}`,
        sequenceOrder: db.nextSequence(draft),
        actorId: req.authUser!.id,
        actorName: req.authUser!.fullName,
        category: 'MATCH',
        action: 'Created Cricket Match',
        targetName: `${newMatch.team1Name} vs ${newMatch.team2Name}`,
        details: `League: ${newMatch.leagueCategory} | Format: ${newMatch.format} | Status: ${newMatch.status} | 12 markets initialized (Match Winner, Toss Winner, 1st & 2nd Innings Over Fancy).`,
      });
      return newMatch;
    });

    res.status(201).json({ match });
  });

  app.patch('/api/admin/matches/:id', requireAuth(), requireAdmin, async (req: AuthedRequest, res) => {
    try {
      const match = await db.runTransaction('admin:match-update', (draft) => {
        const target = draft.matches.find((m) => m.id === req.params.id);
        if (!target) throw new Error('NOT_FOUND');

        const oldTeam1 = target.team1Name;
        const oldTeam2 = target.team2Name;

        if (typeof req.body?.team1Name === 'string' && req.body.team1Name.trim().length >= 2) {
          target.team1Name = req.body.team1Name.trim().slice(0, 50);
          target.team1Short = target.team1Name.slice(0, 3).toUpperCase();
        }
        if (typeof req.body?.team2Name === 'string' && req.body.team2Name.trim().length >= 2) {
          target.team2Name = req.body.team2Name.trim().slice(0, 50);
          target.team2Short = target.team2Name.slice(0, 3).toUpperCase();
        }
        if (target.team1Name !== oldTeam1 || target.team2Name !== oldTeam2) {
          if (target.battingTeam === oldTeam1) target.battingTeam = target.team1Name;
          if (target.battingTeam === oldTeam2) target.battingTeam = target.team2Name;
          for (const mk of target.markets) {
            if (mk.category === 'MATCH' && !mk.isSettled) {
              mk.sessionValue = `${target.team1Name} vs ${target.team2Name}`;
              mk.currentTarget =
                mk.marketType === 'TOSS_WINNER'
                  ? `Toss Winner · ${target.team1Name} vs ${target.team2Name}`
                  : `Full Match Winner · ${target.team1Name} vs ${target.team2Name}`;
            }
          }
        }
        if (typeof req.body?.team1Logo === 'string') {
          target.team1Logo = sanitizeImageUrl(req.body.team1Logo);
        }
        if (typeof req.body?.team2Logo === 'string') {
          target.team2Logo = sanitizeImageUrl(req.body.team2Logo);
        }
        if (typeof req.body?.seriesName === 'string' && req.body.seriesName.trim()) {
          target.seriesName = req.body.seriesName.trim().slice(0, 80);
        }
        if (VALID_LEAGUE_CATEGORIES.includes(req.body?.leagueCategory)) {
          target.leagueCategory = req.body.leagueCategory;
        }
        if (VALID_FILTER_CATEGORIES.includes(req.body?.filterCategory)) {
          target.filterCategory = req.body.filterCategory;
        }
        if (['T20', 'ODI', 'TEST'].includes(req.body?.format)) {
          target.format = req.body.format;
        }
        if (['LIVE', 'UPCOMING', 'COMPLETED'].includes(req.body?.status)) {
          target.status = req.body.status;
        }
        if (typeof req.body?.matchResult === 'string') {
          target.matchResult = req.body.matchResult.trim().slice(0, 140);
        }
        if (typeof req.body?.isActive === 'boolean') {
          target.isActive = req.body.isActive;
        }
        if (typeof req.body?.allMarketsLocked === 'boolean') {
          target.allMarketsLocked = req.body.allMarketsLocked;
          for (const mk of target.markets) {
            if (!mk.isSettled) {
              mk.isLocked = req.body.allMarketsLocked;
            }
          }
        }
        if (req.body?.currentScore !== undefined) {
          const sc = Number(req.body.currentScore);
          if (Number.isInteger(sc) && sc >= 0 && sc <= 999) {
            target.currentScore = sc;
          }
        }
        if (req.body?.wickets !== undefined) {
          const wk = Number(req.body.wickets);
          if (Number.isInteger(wk) && wk >= 0 && wk <= 10) {
            target.wickets = wk;
          }
        }
        if (typeof req.body?.currentOver === 'string' && /^\d{1,3}(\.[0-5])?$/.test(req.body.currentOver.trim())) {
          target.currentOver = req.body.currentOver.trim();
        }
        if (req.body?.currentInnings === 1 || req.body?.currentInnings === 2) {
          target.currentInnings = req.body.currentInnings;
        }

        draft.auditLogs.unshift({
          id: `aud-${crypto.randomBytes(6).toString('hex')}`,
          sequenceOrder: db.nextSequence(draft),
          actorId: req.authUser!.id,
          actorName: req.authUser!.fullName,
          category: 'MATCH',
          action: 'Updated Match Configuration',
          targetName: `${target.team1Name} vs ${target.team2Name}`,
          details: `League: ${target.seriesName} | Status: ${target.status} | Score: ${target.currentScore}/${target.wickets} (${target.currentOver} ov) | Active: ${target.isActive ? 'Yes' : 'No'}`,
        });
        return target;
      });
      res.json({ match });
    } catch (err) {
      if (err instanceof Error && err.message === 'NOT_FOUND') {
        res.status(404).json({ error: 'Match not found.' });
        return;
      }
      res.status(500).json({ error: 'Unable to update match.' });
    }
  });

  app.delete('/api/admin/matches/:id', requireAuth(), requireAdmin, async (req: AuthedRequest, res) => {
    try {
      await db.runTransaction('admin:match-delete', (draft) => {
        const idx = draft.matches.findIndex((m) => m.id === req.params.id);
        if (idx === -1) throw new Error('NOT_FOUND');
        const removed = draft.matches[idx];
        draft.matches.splice(idx, 1);

        // Refund any pending bets on the deleted match atomically
        for (const bet of draft.bets) {
          if (bet.matchId === removed.id && bet.status === 'PENDING') {
            bet.status = 'REFUNDED';
            const user = draft.users.find((u) => u.id === bet.userId);
            if (user) {
              const before = roundCurrency(user.walletBalance);
              const after = roundCurrency(before + bet.stake);
              user.walletBalance = after;
              draft.transactions.unshift({
                id: `wtx-${crypto.randomBytes(6).toString('hex')}`,
                transactionId: generateTxnId('RFD'),
                userId: user.id,
                userFullName: user.fullName,
                type: 'BET_REFUND',
                amount: bet.stake,
                balanceBefore: before,
                balanceAfter: after,
                referenceId: bet.id,
                remarks: `Refund: Match removed (${removed.team1Name} vs ${removed.team2Name})`,
                actorName: req.authUser!.fullName,
                sequenceOrder: db.nextSequence(draft),
              });
            }
          }
        }

        draft.auditLogs.unshift({
          id: `aud-${crypto.randomBytes(6).toString('hex')}`,
          sequenceOrder: db.nextSequence(draft),
          actorId: req.authUser!.id,
          actorName: req.authUser!.fullName,
          category: 'MATCH',
          action: 'Deleted Cricket Match',
          targetName: `${removed.team1Name} vs ${removed.team2Name}`,
          details: 'Match removed and any pending bets atomically refunded.',
        });
      });
      res.json({ ok: true });
    } catch (err) {
      if (err instanceof Error && err.message === 'NOT_FOUND') {
        res.status(404).json({ error: 'Match not found.' });
        return;
      }
      res.status(500).json({ error: 'Unable to delete match.' });
    }
  });

  // --- ADMIN SCORE, SESSION, RATIO & PASS/FAIL SETTLEMENT ---
  app.patch('/api/admin/matches/:id/score', requireAuth(), requireAdmin, async (req: AuthedRequest, res) => {
    const currentScore = Number(req.body?.currentScore);
    const wickets = Number(req.body?.wickets);
    const currentOver = typeof req.body?.currentOver === 'string' ? req.body.currentOver.trim() : '';
    const battingTeam = typeof req.body?.battingTeam === 'string' ? req.body.battingTeam.trim() : '';
    const targetScore =
      req.body?.targetScore !== undefined && req.body?.targetScore !== '' && req.body?.targetScore !== null
        ? Number(req.body.targetScore)
        : undefined;

    if (!Number.isInteger(currentScore) || currentScore < 0 || currentScore > 999) {
      res.status(400).json({ error: 'Score must be a whole number between 0 and 999.' });
      return;
    }
    if (!Number.isInteger(wickets) || wickets < 0 || wickets > 10) {
      res.status(400).json({ error: 'Wickets must be between 0 and 10.' });
      return;
    }
    if (!/^\d{1,3}(\.[0-5])?$/.test(currentOver)) {
      res.status(400).json({ error: 'Enter a valid cricket over format (for example 10.3).' });
      return;
    }

    try {
      const match = await db.runTransaction('admin:score-update', (draft) => {
        const target = draft.matches.find((m) => m.id === req.params.id);
        if (!target) throw new Error('NOT_FOUND');

        target.currentScore = currentScore;
        target.wickets = wickets;
        target.currentOver = currentOver;
        if (battingTeam) target.battingTeam = battingTeam.slice(0, 50);

        const inningsNum = req.body?.currentInnings === 2 ? 2 : 1;
        target.currentInnings = inningsNum;
        if (inningsNum === 1) {
          target.innings1Score = currentScore;
          target.innings1Wickets = wickets;
          target.innings1Over = currentOver;
        } else {
          target.innings2Score = currentScore;
          target.innings2Wickets = wickets;
          target.innings2Over = currentOver;
        }
        if (req.body?.innings1Score !== undefined && Number.isInteger(Number(req.body.innings1Score))) {
          target.innings1Score = Number(req.body.innings1Score);
        }
        if (req.body?.innings1Wickets !== undefined && Number.isInteger(Number(req.body.innings1Wickets))) {
          target.innings1Wickets = Number(req.body.innings1Wickets);
        }
        if (typeof req.body?.innings1Over === 'string' && /^\d{1,3}(\.[0-5])?$/.test(req.body.innings1Over.trim())) {
          target.innings1Over = req.body.innings1Over.trim();
        }
        if (req.body?.innings2Score !== undefined && Number.isInteger(Number(req.body.innings2Score))) {
          target.innings2Score = Number(req.body.innings2Score);
        }
        if (req.body?.innings2Wickets !== undefined && Number.isInteger(Number(req.body.innings2Wickets))) {
          target.innings2Wickets = Number(req.body.innings2Wickets);
        }
        if (typeof req.body?.innings2Over === 'string' && /^\d{1,3}(\.[0-5])?$/.test(req.body.innings2Over.trim())) {
          target.innings2Over = req.body.innings2Over.trim();
        }

        if (targetScore !== undefined && Number.isFinite(targetScore) && targetScore > 0) {
          target.targetScore = Math.round(targetScore);
        } else if (req.body?.targetScore === '' || req.body?.targetScore === null) {
          target.targetScore = undefined;
        }

        draft.auditLogs.unshift({
          id: `aud-${crypto.randomBytes(6).toString('hex')}`,
          sequenceOrder: db.nextSequence(draft),
          actorId: req.authUser!.id,
          actorName: req.authUser!.fullName,
          category: 'SCORE',
          action: 'Updated Live Score',
          targetName: `${target.team1Name} vs ${target.team2Name}`,
          details: `Inn ${inningsNum} · ${target.battingTeam} ${currentScore}/${wickets} (${currentOver} ov)${target.targetScore ? ` · Target ${target.targetScore}` : ''}`,
        });
        return target;
      });
      res.json({ match });
    } catch {
      res.status(404).json({ error: 'Match not found.' });
    }
  });

  app.patch('/api/admin/matches/:matchId/markets/:marketId', requireAuth(), requireAdmin, async (req: AuthedRequest, res) => {
    try {
      const result = await db.runTransaction('admin:market-update', (draft) => {
        const match = draft.matches.find((m) => m.id === req.params.matchId);
        if (!match) throw new Error('NOT_FOUND');
        const market = match.markets.find((mk) => mk.id === req.params.marketId);
        if (!market) throw new Error('NOT_FOUND');
        if (market.isSettled) {
          throw new Error('SETTLED_LOCKED');
        }

        const changes: string[] = [];
        const validateRatio = (val: unknown) => {
          const r = roundCurrency(Number(val));
          if (!Number.isFinite(r) || r < 1.05 || r > 25) throw new Error('INVALID_RATIO');
          return r;
        };

        if (typeof req.body?.sessionValue === 'string' && req.body.sessionValue.trim()) {
          market.sessionValue = req.body.sessionValue.trim().slice(0, 60);
          changes.push(`Session ${market.sessionValue}`);
        }
        if (typeof req.body?.currentTarget === 'string' && req.body.currentTarget.trim()) {
          market.currentTarget = req.body.currentTarget.trim().slice(0, 90);
        }
        if (req.body?.yesRatio !== undefined) {
          market.yesRatio = validateRatio(req.body.yesRatio);
          changes.push(`YES ${market.yesRatio.toFixed(2)}`);
        }
        if (req.body?.noRatio !== undefined) {
          market.noRatio = validateRatio(req.body.noRatio);
          changes.push(`NO ${market.noRatio.toFixed(2)}`);
        }
        if (req.body?.team1BackRatio !== undefined) {
          market.team1BackRatio = validateRatio(req.body.team1BackRatio);
          market.yesRatio = market.team1BackRatio;
          changes.push(`${match.team1Name} BACK ${market.team1BackRatio.toFixed(2)}`);
        }
        if (req.body?.team1LayRatio !== undefined) {
          market.team1LayRatio = validateRatio(req.body.team1LayRatio);
          changes.push(`${match.team1Name} LAY ${market.team1LayRatio.toFixed(2)}`);
        }
        if (req.body?.team2BackRatio !== undefined) {
          market.team2BackRatio = validateRatio(req.body.team2BackRatio);
          market.noRatio = market.team2BackRatio;
          changes.push(`${match.team2Name} BACK ${market.team2BackRatio.toFixed(2)}`);
        }
        if (req.body?.team2LayRatio !== undefined) {
          market.team2LayRatio = validateRatio(req.body.team2LayRatio);
          changes.push(`${match.team2Name} LAY ${market.team2LayRatio.toFixed(2)}`);
        }
        if (typeof req.body?.team1BackActive === 'boolean') market.team1BackActive = req.body.team1BackActive;
        if (typeof req.body?.team1LayActive === 'boolean') market.team1LayActive = req.body.team1LayActive;
        if (typeof req.body?.team2BackActive === 'boolean') market.team2BackActive = req.body.team2BackActive;
        if (typeof req.body?.team2LayActive === 'boolean') market.team2LayActive = req.body.team2LayActive;

        if (typeof req.body?.yesActive === 'boolean') {
          market.yesActive = req.body.yesActive;
          changes.push(`YES ${req.body.yesActive ? 'Active' : 'Inactive'}`);
        }
        if (typeof req.body?.noActive === 'boolean') {
          market.noActive = req.body.noActive;
          changes.push(`NO ${req.body.noActive ? 'Active' : 'Inactive'}`);
        }
        if (typeof req.body?.isLocked === 'boolean') {
          market.isLocked = req.body.isLocked;
          changes.push(req.body.isLocked ? 'Locked' : 'Unlocked');
        }
        if (typeof req.body?.isSuspended === 'boolean') {
          market.isSuspended = req.body.isSuspended;
          changes.push(req.body.isSuspended ? 'Suspended' : 'Resumed');
        }

        const isRatioChange =
          req.body?.yesRatio !== undefined ||
          req.body?.noRatio !== undefined ||
          req.body?.team1BackRatio !== undefined ||
          req.body?.team1LayRatio !== undefined ||
          req.body?.team2BackRatio !== undefined ||
          req.body?.team2LayRatio !== undefined;
        const inningsTag =
          market.category === 'OVER_FANCY'
            ? market.innings === 2
              ? ' (2nd Inn)'
              : ' (1st Inn)'
            : '';

        draft.auditLogs.unshift({
          id: `aud-${crypto.randomBytes(6).toString('hex')}`,
          sequenceOrder: db.nextSequence(draft),
          actorId: req.authUser!.id,
          actorName: req.authUser!.fullName,
          category: isRatioChange ? 'RATIO' : 'SESSION',
          action: isRatioChange ? 'Updated Market Ratio & Session' : 'Updated Market Status',
          targetName: `${match.team1Name} vs ${match.team2Name} · ${market.name}${inningsTag}`,
          details: changes.join(' | ') || 'Market updated',
        });

        return { match, market };
      });
      res.json(result);
    } catch (err) {
      if (err instanceof Error && err.message === 'SETTLED_LOCKED') {
        res.status(409).json({ error: 'Settled markets are permanently locked against unauthorized modifications.' });
        return;
      }
      if (err instanceof Error && err.message === 'INVALID_RATIO') {
        res.status(400).json({ error: 'Ratio must be between 1.05 and 25.00.' });
        return;
      }
      res.status(404).json({ error: 'Match or market not found.' });
    }
  });

  app.post('/api/admin/matches/:matchId/markets/:marketId/settle', requireAuth(), requireAdmin, async (req: AuthedRequest, res) => {
    const rawOutcome = req.body?.outcome as MarketResultStatus | undefined;
    const winningTeam =
      req.body?.winningTeam === 'TEAM1' || req.body?.winningTeam === 'TEAM2'
        ? (req.body.winningTeam as 'TEAM1' | 'TEAM2')
        : undefined;
    const outcome: 'PASS' | 'FAIL' | undefined =
      rawOutcome === 'PASS' || rawOutcome === 'FAIL'
        ? rawOutcome
        : winningTeam === 'TEAM1'
          ? 'PASS'
          : winningTeam === 'TEAM2'
            ? 'FAIL'
            : undefined;
    const resultNote = typeof req.body?.resultNote === 'string' ? req.body.resultNote.trim().slice(0, 120) : '';

    if (!outcome) {
      res.status(400).json({ error: 'Settlement result must specify PASS, FAIL, or a winning team.' });
      return;
    }

    try {
      const summary = await db.runTransaction('admin:market-settle', (draft) => {
        const match = draft.matches.find((m) => m.id === req.params.matchId);
        if (!match) throw new Error('NOT_FOUND');
        const market = match.markets.find((mk) => mk.id === req.params.marketId);
        if (!market) throw new Error('NOT_FOUND');
        if (market.isSettled) {
          throw new Error('ALREADY_SETTLED');
        }

        const effectiveWinningTeam: 'TEAM1' | 'TEAM2' | undefined =
          market.category === 'MATCH'
            ? winningTeam || (outcome === 'PASS' ? 'TEAM1' : 'TEAM2')
            : undefined;
        const winnerName =
          effectiveWinningTeam === 'TEAM1'
            ? match.team1Name
            : effectiveWinningTeam === 'TEAM2'
              ? match.team2Name
              : undefined;

        // Lock market permanently upon Admin confirmation
        market.resultStatus = outcome;
        market.winningTeam = effectiveWinningTeam;
        market.winningTeamName = winnerName;
        market.isSettled = true;
        market.isLocked = true;
        market.isSuspended = false;
        market.settledByAdmin = req.authUser!.fullName;
        market.resultNote =
          resultNote ||
          (winnerName ? `Winner: ${winnerName}` : `Published ${outcome} by Admin`);

        const settlements = computeMarketSettlement(
          draft.bets,
          market.id,
          outcome,
          effectiveWinningTeam
        );
        let settledCount = 0;
        let totalPayout = 0;

        for (const item of settlements) {
          const bet = draft.bets.find((b) => b.id === item.betId);
          const user = draft.users.find((u) => u.id === item.userId);
          if (!bet || !user) continue;

          bet.status = item.newStatus;
          bet.payoutAmount = item.payoutAmount;
          settledCount += 1;

          const betSelectionDesc = bet.teamNameSnapshot
            ? `${bet.teamNameSnapshot} ${bet.selection}`
            : bet.selection;

          if (item.newStatus === 'PASS' && item.payoutAmount > 0) {
            const before = roundCurrency(user.walletBalance);
            const after = roundCurrency(before + item.payoutAmount);
            user.walletBalance = after;
            user.totalWinnings = roundCurrency(user.totalWinnings + item.payoutAmount);
            totalPayout = roundCurrency(totalPayout + item.payoutAmount);

            const txnId = generateTxnId('WIN');
            draft.transactions.unshift({
              id: `wtx-${crypto.randomBytes(6).toString('hex')}`,
              transactionId: txnId,
              userId: user.id,
              userFullName: user.fullName,
              type: 'BET_WIN',
              amount: item.payoutAmount,
              balanceBefore: before,
              balanceAfter: after,
              referenceId: bet.id,
              remarks: `Auto Settlement PASS: ${bet.matchName} · ${bet.marketName} (${betSelectionDesc} @ ${bet.acceptedRatio.toFixed(2)})`,
              actorName: 'Settlement Engine',
              sequenceOrder: db.nextSequence(draft),
            });

            draft.notifications.unshift({
              id: `ntf-${crypto.randomBytes(6).toString('hex')}`,
              userId: user.id,
              title: 'Bet Settled — PASS',
              message: `${bet.matchName} · ${bet.marketName} (${betSelectionDesc} @ ${bet.acceptedRatio.toFixed(2)}) won! ${item.payoutAmount.toLocaleString()} credited automatically.`,
              category: 'BET',
              isRead: false,
              sequenceOrder: db.nextSequence(draft),
            });
          } else {
            draft.notifications.unshift({
              id: `ntf-${crypto.randomBytes(6).toString('hex')}`,
              userId: user.id,
              title: 'Bet Settled — FAIL',
              message: `${bet.matchName} · ${bet.marketName} (${betSelectionDesc} @ ${bet.acceptedRatio.toFixed(2)}) settled as FAIL.`,
              category: 'BET',
              isRead: false,
              sequenceOrder: db.nextSequence(draft),
            });
          }
        }

        const inningsTag =
          market.category === 'OVER_FANCY'
            ? market.innings === 2
              ? ' (2nd Inn)'
              : ' (1st Inn)'
            : '';

        draft.auditLogs.unshift({
          id: `aud-${crypto.randomBytes(6).toString('hex')}`,
          sequenceOrder: db.nextSequence(draft),
          actorId: req.authUser!.id,
          actorName: req.authUser!.fullName,
          category: 'SETTLEMENT',
          action: winnerName
            ? `Settled ${market.name}: ${winnerName}`
            : `Published Market Result: ${outcome}`,
          targetName: `${match.team1Name} vs ${match.team2Name} · ${market.name}${inningsTag}`,
          details: `${winnerName ? `Winner: ${winnerName}` : `Session ${market.sessionValue} settled ${outcome}`}. ${settledCount} bet(s) settled; ${totalPayout.toLocaleString()} total winnings credited.`,
        });

        return { match, market, settledCount, totalPayout };
      });
      res.json(summary);
    } catch (err) {
      if (err instanceof Error && err.message === 'ALREADY_SETTLED') {
        res.status(409).json({ error: 'Market has already been settled and locked.' });
        return;
      }
      res.status(404).json({ error: 'Match or market not found.' });
    }
  });

  // --- ADMIN WITHDRAWALS, TRANSACTIONS, AUDIT LOGS, ANNOUNCEMENTS, SUPPORT ---
  app.get('/api/admin/withdrawals', requireAuth(), requireAdmin, (_req, res) => {
    const snap = db.getSnapshot();
    res.json({
      withdrawals: snap.withdrawals,
      minWithdrawalAmount: roundCurrency(snap.minWithdrawalAmount || 100),
    });
  });

  app.patch('/api/admin/settings/withdrawal', requireAuth(), requireAdmin, async (req: AuthedRequest, res) => {
    const value = roundCurrency(Number(req.body?.minWithdrawalAmount));
    if (!Number.isFinite(value) || value < 10 || value > 1000000) {
      res.status(400).json({ error: 'Minimum withdrawal amount must be between 10 and 1,000,000.' });
      return;
    }

    const updated = await db.runTransaction('admin:withdrawal-settings', (draft) => {
      const previous = roundCurrency(draft.minWithdrawalAmount || 100);
      draft.minWithdrawalAmount = value;
      draft.auditLogs.unshift({
        id: `aud-${crypto.randomBytes(6).toString('hex')}`,
        sequenceOrder: db.nextSequence(draft),
        actorId: req.authUser!.id,
        actorName: req.authUser!.fullName,
        category: 'WITHDRAWAL',
        action: 'Updated Minimum Withdrawal Amount',
        targetName: 'Withdrawal Policy',
        details: `Changed minimum withdrawal amount from ${previous} to ${value}.`,
      });
      return value;
    });

    res.json({ minWithdrawalAmount: updated });
  });

  app.post('/api/admin/withdrawals/:id/decision', requireAuth(), requireAdmin, async (req: AuthedRequest, res) => {
    const decision = req.body?.decision === 'APPROVE' ? 'APPROVE' : req.body?.decision === 'REJECT' ? 'REJECT' : '';
    const adminRemarks = typeof req.body?.adminRemarks === 'string' ? req.body.adminRemarks.trim().slice(0, 140) : '';
    const paymentRefInput =
      typeof req.body?.paymentReferenceNumber === 'string' ? req.body.paymentReferenceNumber.trim().slice(0, 40) : '';

    if (!decision) {
      res.status(400).json({ error: 'Decision must be APPROVE or REJECT.' });
      return;
    }

    try {
      const withdrawal = await db.runTransaction('admin:withdrawal-decision', (draft) => {
        const target = draft.withdrawals.find((w) => w.id === req.params.id);
        if (!target) throw new Error('NOT_FOUND');
        if (target.status !== 'PENDING') throw new Error('ALREADY_PROCESSED');

        const user = draft.users.find((u) => u.id === target.userId);
        if (!user) throw new Error('NOT_FOUND');

        if (decision === 'APPROVE') {
          target.status = 'APPROVED';
          if (paymentRefInput) target.paymentReferenceNumber = paymentRefInput;
          target.adminRemarks = adminRemarks || 'Payout confirmed and released';
          user.totalWithdrawals = roundCurrency(user.totalWithdrawals + target.amount);

          draft.transactions.unshift({
            id: `wtx-${crypto.randomBytes(6).toString('hex')}`,
            transactionId: generateTxnId('PAY'),
            userId: user.id,
            userFullName: user.fullName,
            type: 'WITHDRAWAL_APPROVED',
            amount: 0,
            balanceBefore: roundCurrency(user.walletBalance),
            balanceAfter: roundCurrency(user.walletBalance),
            referenceId: target.paymentReferenceNumber,
            remarks: `Withdrawal Approved (${target.amount.toLocaleString()} · Ref ${target.paymentReferenceNumber})`,
            actorName: req.authUser!.fullName,
            sequenceOrder: db.nextSequence(draft),
          });

          draft.notifications.unshift({
            id: `ntf-${crypto.randomBytes(6).toString('hex')}`,
            userId: user.id,
            title: 'Withdrawal Successful',
            message: `${target.amount.toLocaleString()} withdrawal confirmed! Ref: ${target.paymentReferenceNumber}. Open Wallet to view receipt.`,
            category: 'WITHDRAWAL',
            isRead: false,
            sequenceOrder: db.nextSequence(draft),
          });
        } else {
          target.status = 'REJECTED';
          target.adminRemarks = adminRemarks || 'Withdrawal declined and refunded to wallet';
          const before = roundCurrency(user.walletBalance);
          const after = roundCurrency(before + target.amount);
          user.walletBalance = after;

          draft.transactions.unshift({
            id: `wtx-${crypto.randomBytes(6).toString('hex')}`,
            transactionId: generateTxnId('RFD'),
            userId: user.id,
            userFullName: user.fullName,
            type: 'WITHDRAWAL_REFUND',
            amount: target.amount,
            balanceBefore: before,
            balanceAfter: after,
            referenceId: target.transactionId,
            remarks: `Withdrawal Rejected & Refunded: ${target.adminRemarks}`,
            actorName: req.authUser!.fullName,
            sequenceOrder: db.nextSequence(draft),
          });

          draft.notifications.unshift({
            id: `ntf-${crypto.randomBytes(6).toString('hex')}`,
            userId: user.id,
            title: 'Withdrawal Rejected — Refunded',
            message: `Your withdrawal of ${target.amount.toLocaleString()} was declined (${target.adminRemarks}). Full balance refunded.`,
            category: 'WITHDRAWAL',
            isRead: false,
            sequenceOrder: db.nextSequence(draft),
          });
        }

        draft.auditLogs.unshift({
          id: `aud-${crypto.randomBytes(6).toString('hex')}`,
          sequenceOrder: db.nextSequence(draft),
          actorId: req.authUser!.id,
          actorName: req.authUser!.fullName,
          category: 'WITHDRAWAL',
          action: decision === 'APPROVE' ? 'Approved Withdrawal' : 'Rejected Withdrawal',
          targetName: `${user.fullName} · ${target.transactionId}`,
          details: `Amount: ${target.amount.toLocaleString()} | Ref: ${target.paymentReferenceNumber} | ${target.adminRemarks}`,
        });

        return target;
      });
      res.json({ withdrawal });
    } catch (err) {
      if (err instanceof Error && err.message === 'ALREADY_PROCESSED') {
        res.status(409).json({ error: 'This withdrawal request has already been processed.' });
        return;
      }
      res.status(404).json({ error: 'Withdrawal request not found.' });
    }
  });

  app.get('/api/admin/transactions', requireAuth(), requireAdmin, (_req, res) => {
    res.json({ transactions: db.getSnapshot().transactions });
  });

  app.get('/api/admin/bets', requireAuth(), requireAdmin, (_req, res) => {
    res.json({ bets: db.getSnapshot().bets });
  });

  app.get('/api/admin/audit-logs', requireAuth(), requireAdmin, (_req, res) => {
    res.json({ auditLogs: db.getSnapshot().auditLogs });
  });

  app.get('/api/admin/announcements', requireAuth(), requireAdmin, (_req, res) => {
    res.json({ announcements: db.getSnapshot().announcements });
  });

  app.post('/api/admin/announcements', requireAuth(), requireAdmin, async (req: AuthedRequest, res) => {
    const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
    const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    const priority = req.body?.priority === 'IMPORTANT' ? 'IMPORTANT' : 'STANDARD';
    if (title.length < 3 || message.length < 5) {
      res.status(400).json({ error: 'Provide announcement title and message.' });
      return;
    }

    const announcement = await db.runTransaction('admin:announcement', (draft) => {
      const item = {
        id: `ann-${crypto.randomBytes(6).toString('hex')}`,
        title: title.slice(0, 100),
        message: message.slice(0, 300),
        priority: priority as 'STANDARD' | 'IMPORTANT',
        isActive: true,
        sequenceOrder: db.nextSequence(draft),
      };
      draft.announcements.unshift(item);
      draft.auditLogs.unshift({
        id: `aud-${crypto.randomBytes(6).toString('hex')}`,
        sequenceOrder: db.nextSequence(draft),
        actorId: req.authUser!.id,
        actorName: req.authUser!.fullName,
        category: 'SYSTEM',
        action: 'Published Announcement',
        targetName: item.title,
        details: item.message,
      });
      return item;
    });

    res.status(201).json({ announcement });
  });

  app.delete('/api/admin/announcements/:id', requireAuth(), requireAdmin, async (req: AuthedRequest, res) => {
    await db.runTransaction('admin:announcement-delete', (draft) => {
      draft.announcements = draft.announcements.filter((a) => a.id !== req.params.id);
    });
    res.json({ ok: true });
  });

  app.get('/api/admin/support', requireAuth(), requireAdmin, (_req, res) => {
    res.json({ tickets: db.getSnapshot().supportTickets });
  });

  app.post('/api/admin/support/:id/reply', requireAuth(), requireAdmin, async (req: AuthedRequest, res) => {
    const reply = typeof req.body?.adminReply === 'string' ? req.body.adminReply.trim() : '';
    if (reply.length < 3) {
      res.status(400).json({ error: 'Enter a support reply.' });
      return;
    }
    const ticket = await db.runTransaction('admin:support-reply', (draft) => {
      const target = draft.supportTickets.find((t) => t.id === req.params.id);
      if (!target) throw new Error('NOT_FOUND');
      target.adminReply = reply.slice(0, 500);
      target.status = 'RESOLVED';
      draft.notifications.unshift({
        id: `ntf-${crypto.randomBytes(6).toString('hex')}`,
        userId: target.userId,
        title: `Support Reply (${target.ticketCode})`,
        message: target.adminReply,
        category: 'SYSTEM',
        isRead: false,
        sequenceOrder: db.nextSequence(draft),
      });
      return target;
    });
    res.json({ ticket });
  });

  // --- VITE / STATIC FRONTEND SERVING ---
  const distDir = path.resolve(process.cwd(), 'dist');
  const hasDistBuild = fs.existsSync(path.join(distDir, 'index.html'));
  const isTsxDev = process.execArgv.some((arg) => arg.includes('tsx'));
  const serveStatic =
    process.env.NODE_ENV === 'production' ||
    (!isTsxDev && process.env.DISABLE_HMR !== 'true' && hasDistBuild);

  if (serveStatic && hasDistBuild) {
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) return next();
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  // Graceful error handler for malformed JSON or unexpected route errors
  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    console.error('Unhandled request error:', err);
    if (res.headersSent) return;
    if (req.path.startsWith('/api/')) {
      res.status(400).json({ error: 'Invalid request payload or server error.' });
      return;
    }
    res.status(500).send('Internal Server Error');
  });

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`365BOOK server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start 365BOOK server:', err);
  process.exit(1);
});
