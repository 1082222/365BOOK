import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Menu,
  Search,
  ListChecks,
  Settings,
  Home,
  Trophy,
  Wallet,
  UserCircle2,
  ChevronDown,
  ChevronRight,
  LogOut,
  X,
  ArrowDownToLine,
} from 'lucide-react';
import { api, formatAmount } from '../../lib/api';
import type {
  BetRecord,
  CricketMatch,
  LeagueCategory,
  MatchFilterCategory,
  NotificationItem,
  SupportTicket,
  UserProfile,
  WalletTransaction,
  WithdrawalRequest,
} from '../../types';
import { MatchDetailView } from './MatchDetailView';
import { WalletWithdrawalView } from './WalletWithdrawalView';
import { MyBetsView } from './MyBetsView';
import { AccountExtrasView } from './AccountExtrasView';

type BottomNavTab = 'home' | 'matches' | 'bets' | 'wallet' | 'profile';
type MarketModeTab = 'FANCY' | 'FIXED';

const LEAGUE_ORDER: LeagueCategory[] = [
  'International Cricket',
  'T20 Leagues',
  'Test Matches',
  'One Day Matches',
  'Domestic Cricket',
];

const FILTER_CATEGORIES: MatchFilterCategory[] = [
  'In-Play',
  'Today',
  'Early',
  'Champion',
  'Other Competitions',
];

interface UserDashboardProps {
  user: UserProfile | null;
  welcomeBanner?: string;
  liveVersion: number;
  onRequireAuth: (mode: 'login' | 'register') => void;
  onUserUpdate: (u: UserProfile) => void;
  onLogout: () => void;
}

export function UserDashboard({
  user,
  welcomeBanner,
  liveVersion,
  onRequireAuth,
  onUserUpdate,
  onLogout,
}: UserDashboardProps) {
  const [activeTab, setActiveTab] = useState<BottomNavTab>('home');
  const [walletInitialSection, setWalletInitialSection] = useState<'wallet' | 'withdraw'>('wallet');
  const [profileInitialTab, setProfileInitialTab] = useState<
    'profile' | 'notifications' | 'security' | 'support'
  >('profile');
  const [selectedMatchId, setSelectedMatchId] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);

  // Betting Categories: FANCY selected by default
  const [marketMode, setMarketMode] = useState<MarketModeTab>('FANCY');
  const [selectedFilter, setSelectedFilter] = useState<'ALL' | MatchFilterCategory>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [collapsedLeagues, setCollapsedLeagues] = useState<Record<string, boolean>>({});

  // Data
  const [matches, setMatches] = useState<CricketMatch[]>([]);
  const [bets, setBets] = useState<BetRecord[]>([]);
  const [walletSummary, setWalletSummary] = useState({
    availableBalance: user?.walletBalance || 0,
    totalDeposits: user?.totalDeposits || 0,
    totalWithdrawals: user?.totalWithdrawals || 0,
    totalWinnings: user?.totalWinnings || 0,
    minWithdrawalAmount: 100,
  });
  const [transactions, setTransactions] = useState<WalletTransaction[]>([]);
  const [withdrawals, setWithdrawals] = useState<WithdrawalRequest[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState(welcomeBanner || '');

  useEffect(() => {
    if (welcomeBanner) setBanner(welcomeBanner);
  }, [welcomeBanner]);

  const loadAll = useCallback(async () => {
    try {
      if (!user) {
        const pub = await api.getPublicMatches();
        setMatches(pub.matches);
        setBets([]);
        setTransactions([]);
        setWithdrawals([]);
        setNotifications([]);
        setTickets([]);
        return;
      }
      const [meRes, matchRes, betRes, walletRes, notifRes, supRes] = await Promise.all([
        api.me(),
        api.getMatches(),
        api.getMyBets(),
        api.getWallet(),
        api.getNotifications(),
        api.getSupportTickets(),
      ]);
      onUserUpdate(meRes.user);
      setMatches(matchRes.matches);
      setBets(betRes.bets);
      setWalletSummary(walletRes.wallet);
      setTransactions(walletRes.transactions);
      setWithdrawals(walletRes.withdrawals);
      setNotifications(notifRes.notifications);
      setTickets(supRes.tickets);
    } catch {
      // Keep last known good state
    } finally {
      setLoading(false);
    }
  }, [user?.id, onUserUpdate]);

  useEffect(() => {
    void loadAll();
  }, [loadAll, liveVersion]);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [activeTab, selectedMatchId]);

  const selectedMatch = useMemo(
    () => matches.find((m) => m.id === selectedMatchId) || null,
    [matches, selectedMatchId]
  );

  const filteredMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return matches.filter((m) => {
      if (selectedFilter !== 'ALL') {
        if (selectedFilter === 'In-Play' && m.status !== 'LIVE') return false;
        if (selectedFilter === 'Early' && m.status !== 'UPCOMING' && m.filterCategory !== 'Early') {
          return false;
        }
        if (
          selectedFilter !== 'In-Play' &&
          selectedFilter !== 'Early' &&
          m.filterCategory !== selectedFilter
        ) {
          return false;
        }
      }
      if (!q) return true;
      return (
        m.team1Name.toLowerCase().includes(q) ||
        m.team2Name.toLowerCase().includes(q) ||
        m.seriesName.toLowerCase().includes(q) ||
        m.leagueCategory.toLowerCase().includes(q)
      );
    });
  }, [matches, selectedFilter, searchQuery]);

  const groupedLeagues = useMemo(() => {
    return LEAGUE_ORDER.map((league) => ({
      league,
      items: filteredMatches.filter((m) => m.leagueCategory === league),
    })).filter((g) => g.items.length > 0);
  }, [filteredMatches]);

  function navigateAuthed(
    tab: BottomNavTab,
    options?: {
      walletSection?: 'wallet' | 'withdraw';
      profileSection?: 'profile' | 'notifications' | 'security' | 'support';
    }
  ) {
    setDrawerOpen(false);
    if ((tab === 'bets' || tab === 'wallet' || tab === 'profile') && !user) {
      onRequireAuth('login');
      return;
    }
    setSelectedMatchId(null);
    if (options?.walletSection) setWalletInitialSection(options.walletSection);
    if (options?.profileSection) setProfileInitialTab(options.profileSection);
    setActiveTab(tab);
  }

  function toggleLeague(league: string) {
    setCollapsedLeagues((prev) => ({ ...prev, [league]: !prev[league] }));
  }

  function getFeaturedMarket(match: CricketMatch) {
    if (marketMode === 'FIXED') {
      return match.markets.find((mk) => mk.name === 'Match Winner') || match.markets[0];
    }
    const openFancy = match.markets.find(
      (mk) => mk.category === 'OVER_FANCY' && !mk.isSettled && !mk.isLocked
    );
    return (
      openFancy ||
      match.markets.find((mk) => mk.category === 'OVER_FANCY') ||
      match.markets[0]
    );
  }

  return (
    <div className="min-h-screen bg-[#F2F3F7] text-slate-900 pb-[72px] md:pb-8">
      {/* 1. COMPACT WHITE HEADER: Menu Icon · Website Name (text only) · Login & Sign Up */}
      <header className="sticky top-0 z-30 bg-white border-b border-slate-200">
        <div className="max-w-6xl mx-auto h-[52px] px-3 sm:px-5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              aria-label="Open menu"
              onClick={() => setDrawerOpen(true)}
              className="min-w-[40px] min-h-[40px] -ml-1 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-800 cursor-pointer shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setSelectedMatchId(null);
                setActiveTab('home');
              }}
              className="font-display text-xl font-extrabold tracking-tight text-slate-950 whitespace-nowrap shrink-0 cursor-pointer"
            >
              365BOOK
            </button>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {user ? (
              <>
                <button
                  type="button"
                  onClick={() => navigateAuthed('wallet', { walletSection: 'wallet' })}
                  className="min-h-[38px] px-3 rounded-lg bg-[#EFF6FF] hover:bg-blue-100 border border-blue-200 text-xs font-mono font-bold text-[#1D4ED8] tabular-nums whitespace-nowrap cursor-pointer"
                >
                  {formatAmount(walletSummary.availableBalance)} PTS
                </button>
                <button
                  type="button"
                  onClick={onLogout}
                  className="min-h-[38px] px-3 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-800 inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign Out</span>
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => onRequireAuth('login')}
                  className="min-h-[38px] px-3.5 rounded-lg bg-white hover:bg-blue-50 border border-[#2563EB] text-xs font-bold text-[#2563EB] whitespace-nowrap cursor-pointer"
                >
                  Login
                </button>
                <button
                  type="button"
                  onClick={() => onRequireAuth('register')}
                  className="min-h-[38px] px-3.5 rounded-lg bg-[#F97316] hover:bg-[#EA580C] text-xs font-bold text-white whitespace-nowrap cursor-pointer"
                >
                  Sign Up
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      {/* 2. BRIGHT ORANGE MAIN NAVIGATION BAR: Cricket Icon · Search League or Match · My Bets · Settings */}
      <div className="bg-[#F97316] text-white border-b border-orange-600/40">
        <div className="max-w-6xl mx-auto px-3 sm:px-5 py-2 flex items-center gap-2 sm:gap-3">
          <button
            type="button"
            onClick={() => {
              setSelectedMatchId(null);
              setActiveTab('matches');
            }}
            className="min-h-[40px] px-2.5 rounded-lg bg-white/15 hover:bg-white/25 inline-flex items-center gap-1.5 text-xs font-bold text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            {/* Clean Cricket Bat & Ball inline affordance icon */}
            <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
              <path d="M14.5 4.5L19.5 9.5L10.5 18.5L5.5 13.5L14.5 4.5Z" strokeLinejoin="round" />
              <path d="M5.5 13.5L3 21L10.5 18.5" strokeLinejoin="round" />
              <circle cx="18" cy="18" r="2.2" fill="currentColor" stroke="none" />
            </svg>
            <span>Cricket</span>
          </button>

          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-orange-100 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              aria-label="Search League or Match"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                if (selectedMatchId) setSelectedMatchId(null);
                if (activeTab !== 'home' && activeTab !== 'matches') setActiveTab('matches');
              }}
              placeholder="Search League or Match"
              className="w-full min-h-[40px] pl-9 pr-3 rounded-lg bg-white/18 hover:bg-white/22 focus:bg-white focus:text-slate-900 placeholder:text-orange-100 focus:placeholder:text-slate-400 text-xs sm:text-sm font-medium outline-none transition-colors"
            />
          </div>

          <button
            type="button"
            onClick={() => navigateAuthed('bets')}
            className="min-h-[40px] px-2.5 sm:px-3.5 rounded-lg bg-white/15 hover:bg-white/25 inline-flex items-center gap-1.5 text-xs font-bold text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ListChecks className="w-4 h-4" />
            <span className="hidden xs:inline sm:inline">My Bets</span>
          </button>

          <button
            type="button"
            aria-label="Settings"
            onClick={() => navigateAuthed('profile', { profileSection: 'security' })}
            className="min-w-[40px] min-h-[40px] px-2 sm:px-3 rounded-lg bg-white/15 hover:bg-white/25 inline-flex items-center justify-center gap-1.5 text-xs font-bold text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Settings className="w-4 h-4" />
            <span className="hidden md:inline">Settings</span>
          </button>
        </div>
      </div>

      {/* Main Content Container */}
      <main className="max-w-6xl mx-auto px-3 sm:px-5 pt-3 sm:pt-4 space-y-3.5">
        {banner && (
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-between gap-2 text-xs font-medium text-emerald-900">
            <span>{banner}</span>
            <button
              type="button"
              onClick={() => setBanner('')}
              className="text-emerald-700 font-bold cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {selectedMatch ? (
          <MatchDetailView
            match={selectedMatch}
            user={user}
            defaultCategory={marketMode}
            onBack={() => setSelectedMatchId(null)}
            onRequireAuth={onRequireAuth}
            onBetPlaced={(_bet, updatedUser) => {
              onUserUpdate(updatedUser);
              void loadAll();
            }}
            onGoToMyBets={() => {
              setSelectedMatchId(null);
              setActiveTab('bets');
            }}
          />
        ) : activeTab === 'home' || activeTab === 'matches' ? (
          <div className="space-y-3.5">
            {/* Signed-in Compact Account Strip */}
            {user && (
              <section className="rounded-xl bg-white border border-slate-200 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-xs text-slate-500">
                    Welcome, <strong className="text-slate-900">{user.fullName}</strong>
                  </p>
                  <p className="font-mono text-lg font-bold text-[#1D4ED8] tabular-nums">
                    {formatAmount(walletSummary.availableBalance)} PTS
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => navigateAuthed('wallet', { walletSection: 'wallet' })}
                    className="min-h-[38px] px-3 rounded-lg bg-[#EFF6FF] hover:bg-blue-100 border border-blue-200 text-xs font-bold text-[#1D4ED8] cursor-pointer"
                  >
                    Wallet
                  </button>
                  <button
                    type="button"
                    onClick={() => navigateAuthed('wallet', { walletSection: 'withdraw' })}
                    className="min-h-[38px] px-3 rounded-lg bg-[#F97316] hover:bg-[#EA580C] text-xs font-bold text-white cursor-pointer"
                  >
                    Withdraw
                  </button>
                  <button
                    type="button"
                    onClick={() => navigateAuthed('bets')}
                    className="min-h-[38px] px-3 rounded-lg bg-[#F2F3F7] hover:bg-slate-200 text-xs font-bold text-slate-800 cursor-pointer"
                  >
                    My Bets ({bets.length})
                  </button>
                </div>
              </section>
            )}

            {/* 3. BETTING CATEGORIES: FANCY (Default) | FIXED + Filter Strip */}
            <section className="rounded-xl bg-white border border-slate-200 overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
              <div className="grid grid-cols-2 border-b border-slate-200">
                <button
                  type="button"
                  onClick={() => setMarketMode('FANCY')}
                  className={`min-h-[46px] text-sm font-display font-bold tracking-wide transition-colors cursor-pointer ${
                    marketMode === 'FANCY'
                      ? 'bg-[#FFF7ED] text-[#EA580C] border-b-2 border-[#F97316]'
                      : 'bg-white text-slate-600 hover:text-slate-900'
                  }`}
                >
                  FANCY
                </button>
                <button
                  type="button"
                  onClick={() => setMarketMode('FIXED')}
                  className={`min-h-[46px] text-sm font-display font-bold tracking-wide transition-colors cursor-pointer ${
                    marketMode === 'FIXED'
                      ? 'bg-[#EFF6FF] text-[#1D4ED8] border-b-2 border-[#2563EB]'
                      : 'bg-white text-slate-600 hover:text-slate-900'
                  }`}
                >
                  FIXED
                </button>
              </div>

              {/* Filter Categories: In-Play, Today, Early, Champion, Other Competitions */}
              <div className="px-3 py-2.5 bg-[#F8FAFC] flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                <button
                  type="button"
                  onClick={() => setSelectedFilter('ALL')}
                  className={`min-h-[36px] px-3 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    selectedFilter === 'ALL'
                      ? 'bg-[#2563EB] text-white'
                      : 'bg-white border border-slate-200 text-slate-700 hover:border-slate-300'
                  }`}
                >
                  All Cricket
                </button>
                {FILTER_CATEGORIES.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSelectedFilter(cat)}
                    className={`min-h-[36px] px-3 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                      selectedFilter === cat
                        ? 'bg-[#F97316] text-white'
                        : 'bg-white border border-slate-200 text-slate-700 hover:border-slate-300'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </section>

            {/* 4. EXPANDABLE CRICKET LEAGUE SECTIONS + ROUNDED WHITE MATCH CARDS */}
            {loading ? (
              <div className="space-y-3">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="h-28 rounded-xl bg-white border border-slate-200 animate-pulse" />
                ))}
              </div>
            ) : groupedLeagues.length === 0 ? (
              <div className="rounded-xl bg-white border border-slate-200 p-8 text-center space-y-2">
                <p className="text-sm font-semibold text-slate-700">
                  No cricket matches found for this filter.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedFilter('ALL');
                    setSearchQuery('');
                  }}
                  className="min-h-[40px] px-4 rounded-lg bg-[#F97316] text-white text-xs font-bold cursor-pointer"
                >
                  Show All Cricket Leagues
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {groupedLeagues.map(({ league, items }) => {
                  const isCollapsed = Boolean(collapsedLeagues[league]);
                  return (
                    <section key={league} className="space-y-2">
                      {/* Expandable League Header */}
                      <button
                        type="button"
                        aria-expanded={!isCollapsed}
                        onClick={() => toggleLeague(league)}
                        className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-900 text-white flex items-center justify-between gap-2 transition-colors cursor-pointer"
                      >
                        <span className="font-display text-sm font-bold tracking-wide flex items-center gap-2">
                          <span>{league}</span>
                          <span className="font-mono text-xs font-semibold text-[#FB923C] tabular-nums">
                            ({items.length})
                          </span>
                        </span>
                        {isCollapsed ? (
                          <ChevronRight className="w-4 h-4 text-slate-300" />
                        ) : (
                          <ChevronDown className="w-4 h-4 text-slate-300" />
                        )}
                      </button>

                      {/* Rounded White Match Cards Grid */}
                      {!isCollapsed && (
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
                          {items.map((match) => {
                            const featured = getFeaturedMarket(match);
                            const winnerMarket = match.markets.find(
                              (mk) => mk.name === 'Match Winner'
                            );
                            const locked =
                              match.allMarketsLocked ||
                              match.status === 'COMPLETED' ||
                              featured?.isLocked ||
                              featured?.isSettled;

                            return (
                              <article
                                key={match.id}
                                className="rounded-xl bg-white border border-slate-200 hover:border-[#2563EB]/50 transition-colors p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] flex flex-col justify-between gap-3"
                              >
                                <div className="flex items-start justify-between gap-3">
                                  <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-2 text-xs">
                                      <span
                                        className={`font-bold ${
                                          match.status === 'LIVE'
                                            ? 'text-[#EA580C]'
                                            : match.status === 'UPCOMING'
                                              ? 'text-[#2563EB]'
                                              : 'text-slate-500'
                                        }`}
                                      >
                                        {match.status}
                                      </span>
                                      <span className="text-slate-300">·</span>
                                      <span className="text-slate-500 truncate">
                                        {match.seriesName} · {match.format}
                                      </span>
                                    </div>

                                    {/* Team 1 Name & Team 2 Name (No Team Logos) */}
                                    <div className="mt-2 space-y-1">
                                      <div className="flex items-center justify-between gap-2">
                                        <h3 className="font-display text-base sm:text-lg font-bold text-slate-950 leading-tight">
                                          {match.team1Name}
                                        </h3>
                                        {match.status !== 'UPCOMING' &&
                                          match.battingTeam === match.team1Name && (
                                            <span className="font-mono text-base font-bold text-[#1D4ED8] tabular-nums">
                                              {match.currentScore}/{match.wickets}
                                            </span>
                                          )}
                                      </div>
                                      <div className="flex items-center justify-between gap-2">
                                        <p className="font-display text-base sm:text-lg font-bold text-slate-950 leading-tight">
                                          {match.team2Name}
                                        </p>
                                        {match.status !== 'UPCOMING' &&
                                          match.battingTeam === match.team2Name && (
                                            <span className="font-mono text-base font-bold text-[#1D4ED8] tabular-nums">
                                              {match.currentScore}/{match.wickets}
                                            </span>
                                          )}
                                      </div>
                                    </div>

                                    {/* Current Score / Wickets / Over Line */}
                                    <p className="mt-1.5 text-xs font-mono text-slate-600 tabular-nums">
                                      {match.status === 'LIVE'
                                        ? `${match.battingTeam} ${match.currentScore}/${match.wickets} · ${match.currentOver} ov`
                                        : match.status === 'COMPLETED'
                                          ? match.matchResult ||
                                            `Final ${match.currentScore}/${match.wickets} (${match.currentOver} ov)`
                                          : 'Score 0/0 · 0.0 ov · Pre-Match Open'}
                                    </p>
                                  </div>

                                  {/* Quick Blue (YES/BACK) & Pink (NO/LAY) Exchange Odds Preview */}
                                  {featured && (
                                    <div className="w-[152px] shrink-0 space-y-1.5">
                                      <p className="text-[11px] font-semibold text-slate-500 text-right truncate">
                                        {featured.category === 'MATCH'
                                          ? `${featured.name} (${match.team1Name})`
                                          : `${featured.innings === 2 ? '2nd Inn' : '1st Inn'} · ${featured.name} (${featured.sessionValue})`}
                                      </p>
                                      {locked ? (
                                        <div className="min-h-[46px] rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center text-[11px] font-bold text-slate-500">
                                          {match.status === 'COMPLETED' ? 'SETTLED' : 'LOCKED'}
                                        </div>
                                      ) : (
                                        <div className="grid grid-cols-2 gap-1.5">
                                          <button
                                            type="button"
                                            onClick={() => setSelectedMatchId(match.id)}
                                            aria-label={`Open ${match.team1Name} vs ${match.team2Name} ${featured.category === 'MATCH' ? 'BACK' : 'YES'}`}
                                            className="min-h-[46px] rounded-lg bg-[#9CD0FA] hover:bg-[#7CC0F8] border border-[#60A5FA] flex flex-col items-center justify-center cursor-pointer"
                                          >
                                            <span className="font-mono text-sm font-bold text-slate-950 tabular-nums">
                                              {(featured.category === 'MATCH'
                                                ? (featured.team1BackRatio ?? featured.yesRatio)
                                                : featured.yesRatio
                                              ).toFixed(2)}
                                            </span>
                                            <span className="text-[10px] font-bold text-slate-800">
                                              {featured.category === 'MATCH' ? 'BACK' : 'YES'}
                                            </span>
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => setSelectedMatchId(match.id)}
                                            aria-label={`Open ${match.team1Name} vs ${match.team2Name} ${featured.category === 'MATCH' ? 'LAY' : 'NO'}`}
                                            className="min-h-[46px] rounded-lg bg-[#FBC2CE] hover:bg-[#F8A5B8] border border-[#F472B6]/60 flex flex-col items-center justify-center cursor-pointer"
                                          >
                                            <span className="font-mono text-sm font-bold text-slate-950 tabular-nums">
                                              {(featured.category === 'MATCH'
                                                ? (featured.team1LayRatio ?? featured.noRatio)
                                                : featured.noRatio
                                              ).toFixed(2)}
                                            </span>
                                            <span className="text-[10px] font-bold text-slate-800">
                                              {featured.category === 'MATCH' ? 'LAY' : 'NO'}
                                            </span>
                                          </button>
                                        </div>
                                      )}
                                    </div>
                                  )}
                                </div>

                                {/* Footer Strip: Match Winner quick info + View Markets CTA */}
                                <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2">
                                  <span className="text-xs text-slate-500 truncate">
                                    Match Winner:{' '}
                                    <strong className="font-mono text-slate-800">
                                      {winnerMarket
                                        ? `${(winnerMarket.team1BackRatio ?? winnerMarket.yesRatio).toFixed(2)} / ${(winnerMarket.team2BackRatio ?? winnerMarket.noRatio).toFixed(2)}`
                                        : 'Open'}
                                    </strong>{' '}
                                    · 1st &amp; 2nd Inn Fancy
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => setSelectedMatchId(match.id)}
                                    className="min-h-[38px] px-3.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold whitespace-nowrap cursor-pointer"
                                  >
                                    View Markets
                                  </button>
                                </div>
                              </article>
                            );
                          })}
                        </div>
                      )}
                    </section>
                  );
                })}
              </div>
            )}
          </div>
        ) : activeTab === 'bets' && user ? (
          <MyBetsView bets={bets} onBrowseMatches={() => setActiveTab('matches')} />
        ) : activeTab === 'wallet' && user ? (
          <WalletWithdrawalView
            key={walletInitialSection}
            initialSection={walletInitialSection}
            user={user}
            walletSummary={walletSummary}
            transactions={transactions}
            withdrawals={withdrawals}
            onRefresh={() => void loadAll()}
            onUserUpdate={onUserUpdate}
            onOpenSupportForDeposit={() =>
              navigateAuthed('profile', { profileSection: 'support' })
            }
          />
        ) : activeTab === 'profile' && user ? (
          <AccountExtrasView
            key={profileInitialTab}
            initialTab={profileInitialTab}
            user={user}
            notifications={notifications}
            tickets={tickets}
            onUserUpdate={onUserUpdate}
            onRefreshExtras={() => void loadAll()}
          />
        ) : null}
      </main>

      {/* Slide-out Header Menu Drawer */}
      {drawerOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Navigation Menu"
          className="fixed inset-0 z-50 bg-slate-900/45 flex"
        >
          <div className="w-72 max-w-[85vw] bg-white h-full shadow-xl flex flex-col">
            <div className="bg-[#F97316] px-5 py-4 text-white flex items-center justify-between">
              <span className="font-display text-lg font-extrabold">365BOOK</span>
              <button
                type="button"
                aria-label="Close menu"
                onClick={() => setDrawerOpen(false)}
                className="min-w-[40px] min-h-[40px] rounded-lg hover:bg-white/15 flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
              {[
                { label: 'Home', icon: Home, action: () => navigateAuthed('home') },
                { label: 'Cricket Matches', icon: Trophy, action: () => navigateAuthed('matches') },
                { label: 'My Bets & Winning History', icon: ListChecks, action: () => navigateAuthed('bets') },
                {
                  label: 'Wallet & Transaction History',
                  icon: Wallet,
                  action: () => navigateAuthed('wallet', { walletSection: 'wallet' }),
                },
                {
                  label: 'Withdraw Money',
                  icon: ArrowDownToLine,
                  action: () => navigateAuthed('wallet', { walletSection: 'withdraw' }),
                },
                {
                  label: 'Profile & Settings',
                  icon: UserCircle2,
                  action: () => navigateAuthed('profile', { profileSection: 'profile' }),
                },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.label}
                    type="button"
                    onClick={item.action}
                    className="w-full min-h-[44px] px-3.5 rounded-xl hover:bg-[#F2F3F7] text-left text-sm font-semibold text-slate-800 flex items-center gap-3 cursor-pointer"
                  >
                    <Icon className="w-4 h-4 text-[#F97316]" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>

            <div className="p-4 border-t border-slate-200 space-y-2">
              {user ? (
                <button
                  type="button"
                  onClick={() => {
                    setDrawerOpen(false);
                    onLogout();
                  }}
                  className="w-full min-h-[44px] rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Sign Out</span>
                </button>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setDrawerOpen(false);
                      onRequireAuth('login');
                    }}
                    className="min-h-[44px] rounded-xl border border-[#2563EB] text-[#2563EB] text-xs font-bold cursor-pointer"
                  >
                    Login
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDrawerOpen(false);
                      onRequireAuth('register');
                    }}
                    className="min-h-[44px] rounded-xl bg-[#F97316] text-white text-xs font-bold cursor-pointer"
                  >
                    Sign Up
                  </button>
                </div>
              )}
            </div>
          </div>
          <button
            type="button"
            aria-label="Close backdrop"
            onClick={() => setDrawerOpen(false)}
            className="flex-1 cursor-default"
          />
        </div>
      )}

      {/* 5. FIXED MOBILE BOTTOM NAVIGATION: Home · Matches · My Bets · Wallet · Profile */}
      <nav
        aria-label="Mobile Bottom Navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 h-[60px] pb-safe bg-white border-t border-slate-200 grid grid-cols-5 items-center"
      >
        {[
          { id: 'home', label: 'Home', icon: Home },
          { id: 'matches', label: 'Matches', icon: Trophy },
          { id: 'bets', label: 'My Bets', icon: ListChecks },
          { id: 'wallet', label: 'Wallet', icon: Wallet },
          { id: 'profile', label: 'Profile', icon: UserCircle2 },
        ].map((item) => {
          const Icon = item.icon;
          const isCurrent = activeTab === item.id && !selectedMatchId;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() =>
                navigateAuthed(item.id as BottomNavTab, {
                  walletSection: 'wallet',
                  profileSection: 'profile',
                })
              }
              className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer ${
                isCurrent ? 'text-[#EA580C]' : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="text-[10px] font-bold tracking-tight">{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
