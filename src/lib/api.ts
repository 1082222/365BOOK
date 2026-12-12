import type {
  AdminOverviewStats,
  AnnouncementItem,
  AuditLogEntry,
  BetRecord,
  BetSelection,
  CricketMatch,
  MarketResultStatus,
  NotificationItem,
  PayoutMethod,
  SupportTicket,
  TeamSide,
  UserProfile,
  WalletTransaction,
  WithdrawalRequest,
} from '../types';

// Keep auth token strictly in memory (never localStorage or sessionStorage)
let memoryAuthToken: string | null = null;

export function setAuthToken(token: string | null): void {
  memoryAuthToken = token;
}

export function getAuthToken(): string | null {
  return memoryAuthToken;
}

export class ApiError extends Error {
  public readonly status: number;
  public readonly code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function request<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'CreaseLine',
    ...(options.headers as Record<string, string> | undefined),
  };
  if (memoryAuthToken) {
    headers.Authorization = `Bearer ${memoryAuthToken}`;
  }

  const res = await fetch(url, {
    ...options,
    credentials: 'same-origin',
    headers,
  });

  const text = await res.text();
  let data: Record<string, unknown> = {};
  if (text) {
    try {
      data = JSON.parse(text) as Record<string, unknown>;
    } catch {
      data = { error: text };
    }
  }

  if (!res.ok) {
    throw new ApiError(
      typeof data.error === 'string' ? data.error : `Request failed (${res.status})`,
      res.status,
      typeof data.code === 'string' ? data.code : undefined
    );
  }
  return data as T;
}

export const api = {
  // Auth
  login: (loginId: string, password: string) =>
    request<{ token: string; user: UserProfile }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ loginId, password }),
    }),

  register: (payload: {
    countryCode: string;
    mobileNumber: string;
    fullName: string;
    password: string;
    confirmPassword: string;
    ageVerified: boolean;
    jurisdiction: string;
  }) =>
    request<{ token: string; user: UserProfile; message: string }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getSession: () => request<{ user: UserProfile | null }>('/api/auth/session'),

  me: () => request<{ user: UserProfile }>('/api/auth/me'),

  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),

  changePassword: (currentPassword: string, newPassword: string, confirmPassword: string) =>
    request<{ user: UserProfile; message: string }>('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword, confirmPassword }),
    }),

  updateProfile: (payload: {
    fullName?: string;
    jurisdiction?: string;
    kycDocumentRef?: string;
    submitKyc?: boolean;
  }) =>
    request<{ user: UserProfile }>('/api/auth/profile', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  // Matches
  getPublicMatches: () => request<{ matches: CricketMatch[] }>('/api/public/matches'),

  getMatches: (params?: { q?: string; status?: string }) => {
    const qs = new URLSearchParams();
    if (params?.q) qs.set('q', params.q);
    if (params?.status) qs.set('status', params.status);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<{ matches: CricketMatch[] }>(`/api/matches${suffix}`);
  },

  getMatch: (id: string) => request<{ match: CricketMatch }>(`/api/matches/${encodeURIComponent(id)}`),

  // Bets
  placeBet: (payload: {
    matchId: string;
    marketId: string;
    selection: BetSelection;
    teamSide?: TeamSide;
    stake: number;
    idempotencyKey: string;
  }) =>
    request<{ bet: BetRecord; user: UserProfile }>('/api/bets', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getMyBets: () => request<{ bets: BetRecord[] }>('/api/bets/my'),

  // Wallet & Withdrawals
  getWallet: () =>
    request<{
      wallet: {
        availableBalance: number;
        totalDeposits: number;
        totalWithdrawals: number;
        totalWinnings: number;
        minWithdrawalAmount: number;
        accountMode: UserProfile['accountMode'];
        kycStatus: UserProfile['kycStatus'];
      };
      transactions: WalletTransaction[];
      withdrawals: WithdrawalRequest[];
    }>('/api/wallet'),

  submitWithdrawal: (payload: {
    amount: number;
    payoutMethod: PayoutMethod;
    upiId?: string;
    accountHolderName?: string;
    bankName?: string;
    accountNumber?: string;
    ifscCode?: string;
    payoutDetails?: string;
  }) =>
    request<{ withdrawal: WithdrawalRequest; user: UserProfile }>('/api/withdrawals', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  confirmDemoWithdrawal: (withdrawalId: string) =>
    request<{ withdrawal: WithdrawalRequest; user: UserProfile }>(
      `/api/withdrawals/${encodeURIComponent(withdrawalId)}/demo-confirm`,
      { method: 'POST' }
    ),

  // Notifications, Announcements, Support
  getNotifications: () => request<{ notifications: NotificationItem[] }>('/api/notifications'),
  markNotificationsRead: () => request<{ ok: boolean }>('/api/notifications/read', { method: 'POST' }),
  getAnnouncements: () => request<{ announcements: AnnouncementItem[] }>('/api/announcements'),
  getSupportTickets: () => request<{ tickets: SupportTicket[] }>('/api/support'),
  createSupportTicket: (subject: string, message: string) =>
    request<{ ticket: SupportTicket }>('/api/support', {
      method: 'POST',
      body: JSON.stringify({ subject, message }),
    }),

  // Admin APIs
  adminOverview: () => request<{ stats: AdminOverviewStats }>('/api/admin/overview'),
  adminUsers: (q?: string) =>
    request<{ users: UserProfile[] }>(`/api/admin/users${q ? `?q=${encodeURIComponent(q)}` : ''}`),

  adminAdjustWallet: (userId: string, operation: 'CREDIT' | 'DEDUCT', amount: number, remarks: string) =>
    request<{ user: UserProfile; transaction: WalletTransaction }>(
      `/api/admin/users/${encodeURIComponent(userId)}/wallet`,
      {
        method: 'POST',
        body: JSON.stringify({ operation, amount, remarks }),
      }
    ),

  adminUpdateUserStatus: (userId: string, payload: { kycStatus?: UserProfile['kycStatus']; isActive?: boolean }) =>
    request<{ user: UserProfile }>(`/api/admin/users/${encodeURIComponent(userId)}/kyc`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  adminCreateMatch: (payload: {
    team1Name: string;
    team1Logo: string;
    team2Name: string;
    team2Logo: string;
    seriesName: string;
    leagueCategory?: CricketMatch['leagueCategory'];
    filterCategory?: CricketMatch['filterCategory'];
    format: 'T20' | 'ODI' | 'TEST';
    status: 'LIVE' | 'UPCOMING' | 'COMPLETED';
    currentScore?: number;
    wickets?: number;
    currentOver?: string;
    matchResult: string;
  }) =>
    request<{ match: CricketMatch }>('/api/admin/matches', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  adminUpdateMatch: (
    matchId: string,
    payload: Partial<{
      team1Name: string;
      team1Logo: string;
      team2Name: string;
      team2Logo: string;
      seriesName: string;
      leagueCategory: CricketMatch['leagueCategory'];
      filterCategory: CricketMatch['filterCategory'];
      format: 'T20' | 'ODI' | 'TEST';
      status: 'LIVE' | 'UPCOMING' | 'COMPLETED';
      matchResult: string;
      isActive: boolean;
      allMarketsLocked: boolean;
      currentScore: number;
      wickets: number;
      currentOver: string;
      currentInnings: 1 | 2;
    }>
  ) =>
    request<{ match: CricketMatch }>(`/api/admin/matches/${encodeURIComponent(matchId)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  adminDeleteMatch: (matchId: string) =>
    request<{ ok: boolean }>(`/api/admin/matches/${encodeURIComponent(matchId)}`, {
      method: 'DELETE',
    }),

  adminUpdateScore: (
    matchId: string,
    payload: {
      currentScore: number;
      wickets: number;
      currentOver: string;
      battingTeam: string;
      currentInnings?: 1 | 2;
      innings1Score?: number;
      innings1Wickets?: number;
      innings1Over?: string;
      innings2Score?: number;
      innings2Wickets?: number;
      innings2Over?: string;
      targetScore?: number | '';
    }
  ) =>
    request<{ match: CricketMatch }>(`/api/admin/matches/${encodeURIComponent(matchId)}/score`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  adminUpdateMarket: (
    matchId: string,
    marketId: string,
    payload: Partial<{
      sessionValue: string;
      currentTarget: string;
      yesRatio: number;
      noRatio: number;
      yesActive: boolean;
      noActive: boolean;
      team1BackRatio: number;
      team1LayRatio: number;
      team2BackRatio: number;
      team2LayRatio: number;
      team1BackActive: boolean;
      team1LayActive: boolean;
      team2BackActive: boolean;
      team2LayActive: boolean;
      isLocked: boolean;
      isSuspended: boolean;
    }>
  ) =>
    request<{ match: CricketMatch }>(
      `/api/admin/matches/${encodeURIComponent(matchId)}/markets/${encodeURIComponent(marketId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }
    ),

  adminSettleMarket: (
    matchId: string,
    marketId: string,
    outcome: Exclude<MarketResultStatus, 'PENDING'>,
    resultNote: string,
    winningTeam?: TeamSide
  ) =>
    request<{ match: CricketMatch; settledCount: number; totalPayout: number }>(
      `/api/admin/matches/${encodeURIComponent(matchId)}/markets/${encodeURIComponent(marketId)}/settle`,
      {
        method: 'POST',
        body: JSON.stringify({ outcome, resultNote, winningTeam }),
      }
    ),

  adminWithdrawals: () =>
    request<{ withdrawals: WithdrawalRequest[]; minWithdrawalAmount: number }>(
      '/api/admin/withdrawals'
    ),

  adminUpdateMinWithdrawal: (minWithdrawalAmount: number) =>
    request<{ minWithdrawalAmount: number }>('/api/admin/settings/withdrawal', {
      method: 'PATCH',
      body: JSON.stringify({ minWithdrawalAmount }),
    }),

  adminDecideWithdrawal: (
    withdrawalId: string,
    decision: 'APPROVE' | 'REJECT',
    adminRemarks: string,
    paymentReferenceNumber?: string
  ) =>
    request<{ withdrawal: WithdrawalRequest }>(
      `/api/admin/withdrawals/${encodeURIComponent(withdrawalId)}/decision`,
      {
        method: 'POST',
        body: JSON.stringify({ decision, adminRemarks, paymentReferenceNumber }),
      }
    ),

  adminTransactions: () => request<{ transactions: WalletTransaction[] }>('/api/admin/transactions'),
  adminBets: () => request<{ bets: BetRecord[] }>('/api/admin/bets'),
  adminAuditLogs: () => request<{ auditLogs: AuditLogEntry[] }>('/api/admin/audit-logs'),
  adminAnnouncements: () => request<{ announcements: AnnouncementItem[] }>('/api/admin/announcements'),
  adminCreateAnnouncement: (title: string, message: string, priority: 'STANDARD' | 'IMPORTANT') =>
    request<{ announcement: AnnouncementItem }>('/api/admin/announcements', {
      method: 'POST',
      body: JSON.stringify({ title, message, priority }),
    }),
  adminDeleteAnnouncement: (id: string) =>
    request<{ ok: boolean }>(`/api/admin/announcements/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  adminSupportTickets: () => request<{ tickets: SupportTicket[] }>('/api/admin/support'),
  adminReplySupport: (id: string, adminReply: string) =>
    request<{ ticket: SupportTicket }>(`/api/admin/support/${encodeURIComponent(id)}/reply`, {
      method: 'POST',
      body: JSON.stringify({ adminReply }),
    }),
};

export function formatAmount(value: number): string {
  return new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(value);
}
