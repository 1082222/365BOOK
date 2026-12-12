import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  LayoutDashboard,
  Users,
  Trophy,
  SlidersHorizontal,
  Wallet,
  ArrowDownToLine,
  ReceiptText,
  FileClock,
  Megaphone,
  LogOut,
  Menu,
  X,
  Trash2,
  Send,
  CheckCircle2,
  AlertCircle,
  Plus,
} from 'lucide-react';
import { api, ApiError, formatAmount } from '../../lib/api';
import type {
  AdminOverviewStats,
  AnnouncementItem,
  AuditLogEntry,
  CricketMatch,
  SupportTicket,
  UserProfile,
  WalletTransaction,
  WithdrawalRequest,
} from '../../types';
import { AdminMatchesPanel } from './AdminMatchesPanel';
import { AdminMarketsPanel } from './AdminMarketsPanel';
import { AdminFinancePanel } from './AdminFinancePanel';

type AdminSection =
  | 'overview'
  | 'users'
  | 'matches'
  | 'markets'
  | 'wallet'
  | 'withdrawals'
  | 'transactions'
  | 'audit'
  | 'comms';

interface AdminDashboardProps {
  user: UserProfile;
  liveVersion: number;
  onUserUpdate: (u: UserProfile) => void;
  onLogout: () => void;
}

export function AdminDashboard({
  user,
  liveVersion,
  onUserUpdate: _onUserUpdate,
  onLogout,
}: AdminDashboardProps) {
  const [section, setSection] = useState<AdminSection>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [selectedMatchId, setSelectedMatchId] = useState('');
  const [openCreateSignal, setOpenCreateSignal] = useState(0);

  const [stats, setStats] = useState<AdminOverviewStats | null>(null);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [matches, setMatches] = useState<CricketMatch[]>([]);
  const [withdrawals, setWithdrawals] = useState<WithdrawalRequest[]>([]);
  const [minWithdrawalAmount, setMinWithdrawalAmount] = useState(100);
  const [transactions, setTransactions] = useState<WalletTransaction[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [announcements, setAnnouncements] = useState<AnnouncementItem[]>([]);
  const [supportTickets, setSupportTickets] = useState<SupportTicket[]>([]);

  // Announcements & Support state
  const [annTitle, setAnnTitle] = useState('');
  const [annMessage, setAnnMessage] = useState('');
  const [annPriority, setAnnPriority] = useState<'STANDARD' | 'IMPORTANT'>('IMPORTANT');
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [commsFeedback, setCommsFeedback] = useState('');
  const [commsError, setCommsError] = useState('');

  const loadAdminData = useCallback(async () => {
    try {
      const [ov, us, ms, wds, txs, aud, anns, sup] = await Promise.all([
        api.adminOverview(),
        api.adminUsers(),
        api.getMatches(),
        api.adminWithdrawals(),
        api.adminTransactions(),
        api.adminAuditLogs(),
        api.adminAnnouncements(),
        api.adminSupportTickets(),
      ]);
      setStats(ov.stats);
      setUsers(us.users);
      setMatches(ms.matches);
      setWithdrawals(wds.withdrawals);
      setMinWithdrawalAmount(wds.minWithdrawalAmount || 100);
      setTransactions(txs.transactions);
      setAuditLogs(aud.auditLogs);
      setAnnouncements(anns.announcements);
      setSupportTickets(sup.tickets);
      setSelectedMatchId((prev) => prev || ms.matches[0]?.id || '');
    } catch {
      // Keep last known good state
    }
  }, []);

  useEffect(() => {
    void loadAdminData();
  }, [loadAdminData, liveVersion]);

  async function handlePublishAnnouncement(e: FormEvent) {
    e.preventDefault();
    setCommsError('');
    setCommsFeedback('');
    try {
      await api.adminCreateAnnouncement(annTitle.trim(), annMessage.trim(), annPriority);
      setAnnTitle('');
      setAnnMessage('');
      setCommsFeedback('Announcement published.');
      void loadAdminData();
    } catch (err) {
      setCommsError(err instanceof ApiError ? err.message : 'Unable to publish announcement.');
    }
  }

  async function handleDeleteAnnouncement(id: string) {
    await api.adminDeleteAnnouncement(id);
    void loadAdminData();
  }

  async function handleReplyTicket(ticketId: string) {
    const reply = (replyDrafts[ticketId] || '').trim();
    if (!reply) return;
    setCommsError('');
    setCommsFeedback('');
    try {
      await api.adminReplySupport(ticketId, reply);
      setReplyDrafts((prev) => ({ ...prev, [ticketId]: '' }));
      setCommsFeedback('Support reply sent to user.');
      void loadAdminData();
    } catch (err) {
      setCommsError(err instanceof ApiError ? err.message : 'Unable to send reply.');
    }
  }

  const navItems: {
    id: AdminSection;
    label: string;
    icon: typeof LayoutDashboard;
    count?: number;
  }[] = [
    { id: 'overview', label: 'Dashboard Overview', icon: LayoutDashboard },
    { id: 'users', label: 'Manage Users', icon: Users, count: stats?.totalUsers },
    { id: 'matches', label: 'Manage Matches', icon: Trophy, count: stats?.activeMatches },
    { id: 'markets', label: 'Score, Odds & PASS/FAIL', icon: SlidersHorizontal },
    { id: 'wallet', label: 'Wallet Management', icon: Wallet },
    {
      id: 'withdrawals',
      label: 'Withdrawal Requests',
      icon: ArrowDownToLine,
      count: stats?.pendingWithdrawals,
    },
    { id: 'transactions', label: 'Transaction History', icon: ReceiptText },
    { id: 'audit', label: 'Admin Activity Logs', icon: FileClock },
    {
      id: 'comms',
      label: 'Support & Security',
      icon: Megaphone,
      count: stats?.openSupportTickets,
    },
  ];

  function selectSection(id: AdminSection) {
    setSection(id);
    setMobileMenuOpen(false);
  }

  function openAddMatchFlow() {
    setSection('matches');
    setMobileMenuOpen(false);
    setOpenCreateSignal((n) => n + 1);
  }

  return (
    <div className="min-h-screen bg-[#F2F3F7] text-[#0F172A] flex flex-col lg:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col w-64 shrink-0 bg-white border-r border-slate-200 min-h-screen sticky top-0 h-screen">
        <div className="h-14 px-5 bg-[#F97316] text-white flex items-center justify-between">
          <span className="font-display text-lg font-extrabold tracking-tight">365BOOK</span>
          <span className="text-[11px] font-bold tracking-wide text-orange-100">ADMIN</span>
        </div>

        <div className="p-3 pb-1">
          <button
            type="button"
            onClick={openAddMatchFlow}
            className="w-full min-h-[42px] px-3.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold flex items-center justify-center gap-2 shadow-xs transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Add New Match</span>
          </button>
        </div>

        <nav aria-label="Admin Navigation" className="flex-1 p-3 pt-2 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => selectSection(item.id)}
                className={`w-full min-h-[42px] px-3.5 rounded-xl text-left text-xs font-semibold flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#F97316] text-white shadow-xs'
                    : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {typeof item.count === 'number' && item.count > 0 && (
                  <span
                    className={`font-mono text-[11px] font-bold tabular-nums ${
                      active ? 'text-orange-100' : 'text-[#2563EB]'
                    }`}
                  >
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 space-y-3 bg-[#F8FAFC]">
          <div>
            <p className="text-xs font-bold text-slate-900 truncate">{user.fullName}</p>
            <p className="text-[11px] font-semibold text-emerald-700">Authenticated Admin Session</p>
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="w-full min-h-[40px] rounded-xl bg-white hover:bg-red-50 border border-slate-200 text-xs font-semibold text-slate-700 hover:text-red-700 inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Mobile Top Bar */}
      <header className="lg:hidden sticky top-0 z-30 h-[54px] bg-[#F97316] text-white px-4 flex items-center justify-between shadow-xs">
        <button
          type="button"
          aria-label="Open admin menu"
          onClick={() => setMobileMenuOpen((v) => !v)}
          className="min-w-[44px] min-h-[44px] -ml-2 flex items-center justify-center text-white"
        >
          {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
        <span className="font-display text-base font-extrabold tracking-tight">
          365BOOK Admin
        </span>
        <div className="flex items-center gap-1 -mr-1">
          <button
            type="button"
            onClick={openAddMatchFlow}
            className="min-h-[36px] px-2.5 rounded-lg bg-white/20 hover:bg-white/30 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Match</span>
          </button>
          <button
            type="button"
            onClick={onLogout}
            aria-label="Sign Out"
            className="min-w-[40px] min-h-[40px] flex items-center justify-center text-white"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="lg:hidden fixed inset-0 top-[54px] z-40 bg-white p-4 overflow-y-auto space-y-1.5 border-t border-slate-200">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => selectSection(item.id)}
                className={`w-full min-h-[46px] px-4 rounded-xl text-sm font-semibold flex items-center justify-between ${
                  section === item.id
                    ? 'bg-[#F97316] text-white'
                    : 'bg-[#F8FAFC] text-slate-800 border border-slate-200'
                }`}
              >
                <span className="flex items-center gap-3">
                  <Icon className="w-4 h-4" />
                  <span>{item.label}</span>
                </span>
                {typeof item.count === 'number' && item.count > 0 && (
                  <span
                    className={`font-mono text-xs font-bold ${
                      section === item.id ? 'text-orange-100' : 'text-[#2563EB]'
                    }`}
                  >
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* Main Content Area */}
      <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-6xl w-full mx-auto">
        {section === 'overview' && (
          <div className="space-y-5">
            <div className="bg-white rounded-xl border border-slate-200 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <p className="text-xs font-bold text-[#EA580C]">Operations Control Center</p>
                <h1 className="font-display text-2xl font-bold text-slate-900 mt-0.5">
                  Admin Dashboard Overview
                </h1>
              </div>
              <button
                type="button"
                onClick={openAddMatchFlow}
                className="min-h-[44px] px-5 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white text-sm font-bold inline-flex items-center justify-center gap-2 self-start sm:self-auto shadow-xs cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Add New Match</span>
              </button>
            </div>

            {stats && (
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
                <div className="rounded-xl bg-white border border-slate-200 p-4 sm:p-5">
                  <p className="text-xs font-medium text-slate-500">Registered Players</p>
                  <p className="font-mono text-3xl font-bold text-slate-900 tabular-nums mt-1">
                    {stats.totalUsers}
                  </p>
                </div>
                <div className="rounded-xl bg-white border border-slate-200 p-4 sm:p-5">
                  <p className="text-xs font-medium text-slate-500">Live Cricket Matches</p>
                  <p className="font-mono text-3xl font-bold text-emerald-600 tabular-nums mt-1">
                    {stats.liveMatches}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5">{stats.activeMatches} active</p>
                </div>
                <div className="rounded-xl bg-white border border-slate-200 p-4 sm:p-5">
                  <p className="text-xs font-medium text-slate-500">Pending Bets</p>
                  <p className="font-mono text-3xl font-bold text-[#EA580C] tabular-nums mt-1">
                    {stats.pendingBets}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {stats.totalBetsCount} total bets
                  </p>
                </div>
                <div className="rounded-xl bg-white border border-slate-200 p-4 sm:p-5">
                  <p className="text-xs font-medium text-slate-500">Pending Withdrawals</p>
                  <p className="font-mono text-3xl font-bold text-[#1D4ED8] tabular-nums mt-1">
                    {stats.pendingWithdrawals}
                  </p>
                  <p className="font-mono text-[11px] text-slate-500 tabular-nums mt-0.5">
                    {formatAmount(stats.pendingWithdrawalAmount)} PTS
                  </p>
                </div>
              </div>
            )}

            {/* Quick Operational Actions */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              <button
                type="button"
                onClick={openAddMatchFlow}
                className="rounded-xl bg-white hover:border-[#F97316] border border-slate-200 p-5 text-left transition-colors cursor-pointer"
              >
                <Plus className="w-5 h-5 text-[#F97316] mb-3" />
                <h2 className="font-display text-base font-bold text-slate-900">
                  Add New Cricket Match
                </h2>
                <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                  Create a new match with league, teams, live score, Back/Lay Winner &amp; Toss, and 1st &amp; 2nd Innings Fancy.
                </p>
              </button>

              <button
                type="button"
                onClick={() => selectSection('markets')}
                className="rounded-xl bg-white hover:border-[#F97316] border border-slate-200 p-5 text-left transition-colors cursor-pointer"
              >
                <SlidersHorizontal className="w-5 h-5 text-[#F97316] mb-3" />
                <h2 className="font-display text-base font-bold text-slate-900">
                  Live Score, Odds &amp; PASS/FAIL
                </h2>
                <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                  Update match score, Match Winner, Toss Winner, 1st–20th Over Fancy values, ratios, and settle bets.
                </p>
              </button>

              <button
                type="button"
                onClick={() => selectSection('wallet')}
                className="rounded-xl bg-white hover:border-[#2563EB] border border-slate-200 p-5 text-left transition-colors cursor-pointer"
              >
                <Wallet className="w-5 h-5 text-[#2563EB] mb-3" />
                <h2 className="font-display text-base font-bold text-slate-900">
                  Wallet Management
                </h2>
                <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                  Credit verified deposits or process authorized deductions with unique transaction IDs.
                </p>
              </button>

              <button
                type="button"
                onClick={() => selectSection('withdrawals')}
                className="rounded-xl bg-white hover:border-emerald-500 border border-slate-200 p-5 text-left transition-colors cursor-pointer"
              >
                <ArrowDownToLine className="w-5 h-5 text-emerald-600 mb-3" />
                <h2 className="font-display text-base font-bold text-slate-900">
                  Approve Withdrawals
                </h2>
                <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                  Confirm payout references to unlock player green success receipts or decline with instant refund.
                </p>
              </button>
            </div>

            {/* Recent Audit Logs Preview */}
            <section className="rounded-xl bg-white border border-slate-200 overflow-hidden">
              <div className="p-4 sm:p-5 border-b border-slate-200 flex items-center justify-between">
                <h2 className="font-display text-base font-bold text-slate-900">
                  Recent Admin Activity
                </h2>
                <button
                  type="button"
                  onClick={() => selectSection('audit')}
                  className="text-xs font-semibold text-[#2563EB] hover:underline cursor-pointer"
                >
                  View All Logs
                </button>
              </div>
              <div className="divide-y divide-slate-100">
                {auditLogs.slice(0, 6).map((log) => (
                  <div
                    key={log.id}
                    className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <span className="font-semibold text-slate-900">{log.action}</span>
                      <span className="text-slate-300"> · </span>
                      <span className="font-semibold text-[#EA580C]">{log.targetName}</span>
                      <p className="text-slate-500 mt-0.5">{log.details}</p>
                    </div>
                    <span className="font-mono text-[11px] font-semibold text-[#2563EB] shrink-0">
                      {log.category}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}

        {section === 'matches' && (
          <AdminMatchesPanel
            matches={matches}
            openCreateSignal={openCreateSignal}
            onRefresh={() => void loadAdminData()}
            onOpenMarketsForMatch={(matchId) => {
              setSelectedMatchId(matchId);
              setSection('markets');
            }}
          />
        )}

        {section === 'markets' && (
          <AdminMarketsPanel
            matches={matches}
            selectedMatchId={selectedMatchId}
            onSelectMatch={setSelectedMatchId}
            onRefresh={() => void loadAdminData()}
          />
        )}

        {(section === 'users' ||
          section === 'wallet' ||
          section === 'withdrawals' ||
          section === 'transactions') && (
          <AdminFinancePanel
            mode={section}
            users={users}
            withdrawals={withdrawals}
            minWithdrawalAmount={minWithdrawalAmount}
            transactions={transactions}
            onRefresh={() => void loadAdminData()}
          />
        )}

        {section === 'audit' && (
          <div className="space-y-4">
            <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5">
              <h1 className="font-display text-xl font-bold text-slate-900">
                Admin Activity &amp; Audit Logs
              </h1>
              <p className="text-xs text-slate-500 mt-0.5">
                Immutable audit trail of every score, fancy session, ratio, settlement, wallet, and match update
              </p>
            </div>
            <div className="rounded-xl bg-white border border-slate-200 divide-y divide-slate-100">
              {auditLogs.map((log) => (
                <div
                  key={log.id}
                  className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-start justify-between gap-2"
                >
                  <div>
                    <p className="text-sm font-semibold text-slate-900">
                      {log.action}{' '}
                      <span className="text-xs font-semibold text-[#EA580C]">
                        · {log.targetName}
                      </span>
                    </p>
                    <p className="text-xs text-slate-600 mt-1">{log.details}</p>
                    <p className="text-[11px] text-slate-500 mt-1">Actor: {log.actorName}</p>
                  </div>
                  <span className="font-mono text-xs font-semibold text-[#2563EB] shrink-0">
                    {log.category}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {section === 'comms' && (
          <div className="space-y-5">
            <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5">
              <h1 className="font-display text-xl font-bold text-slate-900">
                Support &amp; Platform Notices
              </h1>
              <p className="text-xs text-slate-500 mt-0.5">
                Resolve player support inquiries and publish platform notices.
              </p>
            </div>

            {commsFeedback && (
              <div
                role="status"
                className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center gap-2 text-sm text-emerald-800"
              >
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{commsFeedback}</span>
              </div>
            )}
            {commsError && (
              <div
                role="alert"
                className="p-3.5 rounded-xl bg-red-50 border border-red-200 flex items-center gap-2 text-sm text-red-700"
              >
                <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
                <span>{commsError}</span>
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              {/* Publish Announcement */}
              <form
                onSubmit={handlePublishAnnouncement}
                className="lg:col-span-6 rounded-xl bg-white border border-slate-200 p-5 space-y-3.5"
              >
                <h2 className="font-display text-base font-bold text-slate-900">
                  Publish Admin Notice
                </h2>
                <input
                  type="text"
                  value={annTitle}
                  onChange={(e) => setAnnTitle(e.target.value)}
                  placeholder="Notice Title"
                  className="w-full min-h-[42px] px-3.5 rounded-xl bg-[#F8FAFC] border border-slate-300 text-slate-900 text-sm"
                />
                <textarea
                  rows={3}
                  value={annMessage}
                  onChange={(e) => setAnnMessage(e.target.value)}
                  placeholder="Write official notice..."
                  className="w-full p-3.5 rounded-xl bg-[#F8FAFC] border border-slate-300 text-slate-900 text-sm"
                />
                <div className="flex items-center justify-between gap-3">
                  <select
                    value={annPriority}
                    onChange={(e) => setAnnPriority(e.target.value as 'STANDARD' | 'IMPORTANT')}
                    className="min-h-[40px] px-3 rounded-xl bg-[#F8FAFC] border border-slate-300 text-slate-900 text-xs"
                  >
                    <option value="IMPORTANT">Important Priority</option>
                    <option value="STANDARD">Standard Notice</option>
                  </select>
                  <button
                    type="submit"
                    className="min-h-[40px] px-5 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white text-xs font-semibold cursor-pointer"
                  >
                    Publish Notice
                  </button>
                </div>

                <div className="pt-3 border-t border-slate-100 space-y-2.5">
                  {announcements.map((a) => (
                    <div
                      key={a.id}
                      className="p-3 rounded-xl bg-[#F8FAFC] border border-slate-200 flex items-start justify-between gap-2"
                    >
                      <div>
                        <p className="text-xs font-bold text-[#EA580C]">{a.title}</p>
                        <p className="text-xs text-slate-600 mt-0.5">{a.message}</p>
                      </div>
                      <button
                        type="button"
                        aria-label={`Delete announcement ${a.title}`}
                        onClick={() => handleDeleteAnnouncement(a.id)}
                        className="text-slate-400 hover:text-red-600 p-1.5 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              </form>

              {/* Support Tickets + Admin Password Change */}
              <div className="lg:col-span-6 space-y-4">
                <section className="rounded-xl bg-white border border-slate-200 p-5 space-y-3">
                  <h2 className="font-display text-base font-bold text-slate-900">
                    Player Support Tickets
                  </h2>
                  {supportTickets.length === 0 ? (
                    <p className="text-xs text-slate-500">No player support tickets.</p>
                  ) : (
                    supportTickets.map((t) => (
                      <div
                        key={t.id}
                        className="p-3.5 rounded-xl bg-[#F8FAFC] border border-slate-200 space-y-2"
                      >
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-slate-900">
                            {t.userFullName} · {t.subject}
                          </span>
                          <span
                            className={`font-bold ${
                              t.status === 'RESOLVED' ? 'text-emerald-600' : 'text-[#EA580C]'
                            }`}
                          >
                            {t.ticketCode} · {t.status}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600">{t.message}</p>
                        {t.adminReply ? (
                          <p className="text-xs text-emerald-700 font-medium">
                            Replied: {t.adminReply}
                          </p>
                        ) : (
                          <div className="flex gap-2 pt-1">
                            <input
                              type="text"
                              value={replyDrafts[t.id] || ''}
                              onChange={(e) =>
                                setReplyDrafts((prev) => ({ ...prev, [t.id]: e.target.value }))
                              }
                              placeholder="Write official reply..."
                              className="flex-1 min-h-[38px] px-3 rounded-lg bg-white border border-slate-300 text-xs text-slate-900"
                            />
                            <button
                              type="button"
                              onClick={() => handleReplyTicket(t.id)}
                              className="min-h-[38px] px-3 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Send className="w-3.5 h-3.5" />
                              <span>Reply</span>
                            </button>
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </section>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
