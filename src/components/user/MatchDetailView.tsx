import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Lock,
  PauseCircle,
  CheckCircle2,
  XCircle,
  ShieldCheck,
  AlertCircle,
  ArrowRight,
  X,
} from 'lucide-react';
import { api, ApiError, formatAmount } from '../../lib/api';
import type {
  BetRecord,
  BetSelection,
  CricketMarket,
  CricketMatch,
  TeamSide,
  UserProfile,
} from '../../types';

interface MatchDetailViewProps {
  match: CricketMatch;
  user: UserProfile | null;
  defaultCategory: 'FANCY' | 'FIXED';
  onBack: () => void;
  onRequireAuth: (mode: 'login' | 'register') => void;
  onBetPlaced: (bet: BetRecord, updatedUser: UserProfile) => void;
  onGoToMyBets: () => void;
}

const QUICK_STAKES = [100, 500, 1000, 2500, 5000];

export function MatchDetailView({
  match,
  user,
  defaultCategory,
  onBack,
  onRequireAuth,
  onBetPlaced,
  onGoToMyBets,
}: MatchDetailViewProps) {
  const [marketTab, setMarketTab] = useState<'ALL' | 'FIXED' | 'INN1' | 'INN2'>(
    defaultCategory === 'FIXED' ? 'FIXED' : 'ALL'
  );
  const [selectedMarket, setSelectedMarket] = useState<CricketMarket | null>(null);
  const [selection, setSelection] = useState<BetSelection>('YES');
  const [selectedTeamSide, setSelectedTeamSide] = useState<TeamSide | undefined>(undefined);
  const [stakeInput, setStakeInput] = useState('500');
  const [step, setStep] = useState<'input' | 'summary' | 'confirmed'>('input');
  const [idempotencyKey, setIdempotencyKey] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [confirmedBet, setConfirmedBet] = useState<BetRecord | null>(null);

  const fixedMarkets = useMemo(
    () => match.markets.filter((m) => m.category === 'MATCH'),
    [match.markets]
  );
  const firstInningsFancy = useMemo(
    () => match.markets.filter((m) => m.category === 'OVER_FANCY' && (m.innings ?? 1) === 1),
    [match.markets]
  );
  const secondInningsFancy = useMemo(
    () => match.markets.filter((m) => m.category === 'OVER_FANCY' && m.innings === 2),
    [match.markets]
  );

  function getActiveRatio(
    market: CricketMarket | null,
    sel: BetSelection,
    teamSide?: TeamSide
  ): number {
    if (!market) return 0;
    if (market.category === 'MATCH' && (sel === 'BACK' || sel === 'LAY')) {
      if (teamSide === 'TEAM2') {
        return sel === 'BACK'
          ? (market.team2BackRatio ?? market.noRatio)
          : (market.team2LayRatio ?? market.yesRatio);
      }
      return sel === 'BACK'
        ? (market.team1BackRatio ?? market.yesRatio)
        : (market.team1LayRatio ?? market.noRatio);
    }
    return sel === 'YES' ? market.yesRatio : market.noRatio;
  }

  const activeRatio = getActiveRatio(selectedMarket, selection, selectedTeamSide);
  const selectedTeamName =
    selectedTeamSide === 'TEAM1'
      ? match.team1Name
      : selectedTeamSide === 'TEAM2'
        ? match.team2Name
        : '';

  const stakeNum = Number(stakeInput);
  const potentialReturn =
    Number.isFinite(stakeNum) && stakeNum > 0 && activeRatio > 1
      ? Math.round(stakeNum * activeRatio * 100) / 100
      : 0;

  function openBackLaySlip(market: CricketMarket, teamSide: TeamSide, side: 'BACK' | 'LAY') {
    if (
      match.allMarketsLocked ||
      match.status === 'COMPLETED' ||
      market.isLocked ||
      market.isSuspended ||
      market.isSettled
    ) {
      return;
    }
    const isActive =
      teamSide === 'TEAM1'
        ? side === 'BACK'
          ? (market.team1BackActive ?? market.yesActive)
          : (market.team1LayActive ?? market.noActive)
        : side === 'BACK'
          ? (market.team2BackActive ?? market.noActive)
          : (market.team2LayActive ?? market.yesActive);
    if (!isActive) return;

    if (!user) {
      onRequireAuth('login');
      return;
    }

    setSelectedMarket(market);
    setSelectedTeamSide(teamSide);
    setSelection(side);
    setStakeInput('500');
    setStep('input');
    setError('');
    setConfirmedBet(null);
    setIdempotencyKey(`bet-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`);
  }

  function openFancySlip(market: CricketMarket, side: 'YES' | 'NO') {
    if (
      match.allMarketsLocked ||
      match.status === 'COMPLETED' ||
      market.isLocked ||
      market.isSuspended ||
      market.isSettled
    ) {
      return;
    }
    if (side === 'YES' && !market.yesActive) return;
    if (side === 'NO' && !market.noActive) return;

    if (!user) {
      onRequireAuth('login');
      return;
    }

    setSelectedMarket(market);
    setSelectedTeamSide(undefined);
    setSelection(side);
    setStakeInput('500');
    setStep('input');
    setError('');
    setConfirmedBet(null);
    setIdempotencyKey(`bet-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`);
  }

  function closeBetSlip() {
    setSelectedMarket(null);
    setSelectedTeamSide(undefined);
    setError('');
    setStep('input');
  }

  function handleReviewSummary() {
    if (!user) return;
    setError('');
    if (!Number.isFinite(stakeNum) || stakeNum < 10) {
      setError('Minimum stake amount is 10.');
      return;
    }
    if (stakeNum > user.walletBalance) {
      setError('Insufficient wallet balance. Lower your stake or request an Admin wallet credit.');
      return;
    }
    setStep('summary');
  }

  async function handleConfirmBet() {
    if (!selectedMarket || submitting || !user) return;
    setError('');
    setSubmitting(true);
    try {
      const res = await api.placeBet({
        matchId: match.id,
        marketId: selectedMarket.id,
        selection,
        teamSide: selectedTeamSide,
        stake: stakeNum,
        idempotencyKey,
      });
      setConfirmedBet(res.bet);
      setStep('confirmed');
      onBetPlaced(res.bet, res.user);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Bet placement failed. Please retry.');
      setStep('input');
    } finally {
      setSubmitting(false);
    }
  }

  function renderFixedMarketCard(market: CricketMarket) {
    const locked = match.allMarketsLocked || match.status === 'COMPLETED' || market.isLocked;
    const suspended = market.isSuspended;
    const settled = market.isSettled;
    const unavailable = locked || suspended || settled;

    const statusLabel = settled
      ? `SETTLED · ${market.winningTeamName ? `${market.winningTeamName} Won` : market.resultStatus}`
      : suspended
        ? 'SUSPENDED'
        : locked
          ? 'LOCKED'
          : 'OPEN';

    const teams: Array<{
      side: TeamSide;
      name: string;
      backRatio: number;
      layRatio: number;
      backActive: boolean;
      layActive: boolean;
      isWinner: boolean;
    }> = [
      {
        side: 'TEAM1',
        name: match.team1Name,
        backRatio: market.team1BackRatio ?? market.yesRatio,
        layRatio: market.team1LayRatio ?? market.noRatio,
        backActive: market.team1BackActive ?? market.yesActive,
        layActive: market.team1LayActive ?? market.noActive,
        isWinner: settled && market.winningTeam === 'TEAM1',
      },
      {
        side: 'TEAM2',
        name: match.team2Name,
        backRatio: market.team2BackRatio ?? market.noRatio,
        layRatio: market.team2LayRatio ?? market.yesRatio,
        backActive: market.team2BackActive ?? market.noActive,
        layActive: market.team2LayActive ?? market.yesActive,
        isWinner: settled && market.winningTeam === 'TEAM2',
      },
    ];

    return (
      <section
        key={market.id}
        className="rounded-xl bg-white border border-slate-200 overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
      >
        {/* Market Header */}
        <div className="px-4 py-2.5 bg-[#EFF6FF] border-b border-blue-200 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 className="font-display text-sm sm:text-base font-bold text-[#1E3A8A]">
              {market.name}
            </h2>
            <p className="text-[11px] text-slate-600 truncate">{market.currentTarget}</p>
          </div>
          <span
            className={`text-xs font-bold shrink-0 ${
              settled
                ? 'text-emerald-700'
                : suspended
                  ? 'text-[#EA580C]'
                  : locked
                    ? 'text-slate-500'
                    : 'text-emerald-700'
            }`}
          >
            {statusLabel}
          </span>
        </div>

        {/* Column Header Row */}
        <div className="px-4 py-2 bg-[#F8FAFC] border-b border-slate-100 flex items-center justify-between gap-2 text-[11px] font-bold">
          <span className="text-slate-600">Team Selection</span>
          <div className="grid grid-cols-2 gap-2 w-[184px] sm:w-[228px] text-center shrink-0">
            <span className="text-[#1D4ED8]">BACK</span>
            <span className="text-[#BE185D]">LAY</span>
          </div>
        </div>

        {/* Both Teams Rows */}
        <div className="divide-y divide-slate-100">
          {teams.map((team) => (
            <div
              key={team.side}
              className="px-4 py-3 flex items-center justify-between gap-3 bg-white"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="font-display text-base font-bold text-slate-950 truncate">
                    {team.name}
                  </h3>
                  {team.isWinner && (
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Winner
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-500">
                  {team.side === 'TEAM1' ? 'Team A' : 'Team B'} · Back to Win / Lay Against
                </p>
              </div>

              {unavailable ? (
                <div className="w-[184px] sm:w-[228px] min-h-[52px] rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center gap-1.5 text-xs font-bold text-slate-500 shrink-0">
                  {settled ? (
                    <>
                      {team.isWinner ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                      ) : (
                        <XCircle className="w-4 h-4 text-slate-400" />
                      )}
                      <span>{team.isWinner ? 'WON' : 'SETTLED'}</span>
                    </>
                  ) : suspended ? (
                    <>
                      <PauseCircle className="w-4 h-4 text-[#EA580C]" />
                      <span>SUSPENDED</span>
                    </>
                  ) : (
                    <>
                      <Lock className="w-4 h-4" />
                      <span>LOCKED</span>
                    </>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2 w-[184px] sm:w-[228px] shrink-0">
                  {/* Light Blue BACK Box */}
                  <button
                    type="button"
                    disabled={!team.backActive}
                    onClick={() => openBackLaySlip(market, team.side, 'BACK')}
                    aria-label={`BACK ${team.name} in ${market.name} at ratio ${team.backRatio.toFixed(2)}`}
                    className="min-h-[54px] px-2 py-1.5 rounded-lg bg-[#9CD0FA] hover:bg-[#7CC0F8] border border-[#60A5FA] disabled:opacity-40 disabled:cursor-not-allowed flex flex-col items-center justify-center transition-colors cursor-pointer"
                  >
                    <span className="font-mono text-base font-bold text-slate-950 tabular-nums leading-tight">
                      {team.backActive ? team.backRatio.toFixed(2) : 'OFF'}
                    </span>
                    <span className="text-[10px] font-bold text-slate-800 tracking-wide mt-0.5">
                      BACK
                    </span>
                  </button>

                  {/* Light Pink LAY Box */}
                  <button
                    type="button"
                    disabled={!team.layActive}
                    onClick={() => openBackLaySlip(market, team.side, 'LAY')}
                    aria-label={`LAY ${team.name} in ${market.name} at ratio ${team.layRatio.toFixed(2)}`}
                    className="min-h-[54px] px-2 py-1.5 rounded-lg bg-[#FBC2CE] hover:bg-[#F8A5B8] border border-[#F472B6]/60 disabled:opacity-40 disabled:cursor-not-allowed flex flex-col items-center justify-center transition-colors cursor-pointer"
                  >
                    <span className="font-mono text-base font-bold text-slate-950 tabular-nums leading-tight">
                      {team.layActive ? team.layRatio.toFixed(2) : 'OFF'}
                    </span>
                    <span className="text-[10px] font-bold text-slate-800 tracking-wide mt-0.5">
                      LAY
                    </span>
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>

        {settled && market.resultNote && (
          <div className="px-4 py-2 bg-emerald-50 border-t border-emerald-200 text-xs text-emerald-800 font-medium">
            Official Result: {market.resultNote}
          </div>
        )}
      </section>
    );
  }

  function renderFancyRow(market: CricketMarket, inningsScoreText: string) {
    const locked = match.allMarketsLocked || match.status === 'COMPLETED' || market.isLocked;
    const suspended = market.isSuspended;
    const settled = market.isSettled;
    const unavailable = locked || suspended || settled;

    return (
      <div
        key={market.id}
        className="px-4 py-3.5 border-t border-slate-100 first:border-t-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white"
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="font-display text-base font-bold text-slate-900">{market.name}</h3>
            <span className="text-xs font-mono font-bold text-[#2563EB] tabular-nums">
              Line {market.sessionValue}
            </span>
            <span
              className={`text-[11px] font-bold ${
                market.resultStatus === 'PASS'
                  ? 'text-emerald-700'
                  : market.resultStatus === 'FAIL'
                    ? 'text-red-600'
                    : 'text-slate-500'
              }`}
            >
              · {market.resultStatus}
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            {market.currentTarget} · Innings Score:{' '}
            <span className="font-mono font-semibold text-slate-700 tabular-nums">
              {inningsScoreText}
            </span>
          </p>
        </div>

        {settled ? (
          <div className="flex items-center gap-2 sm:w-[228px] justify-end">
            {market.resultStatus === 'PASS' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <XCircle className="w-4 h-4 text-red-600 shrink-0" />
            )}
            <div className="text-right">
              <p
                className={`text-xs font-bold ${
                  market.resultStatus === 'PASS' ? 'text-emerald-700' : 'text-red-600'
                }`}
              >
                Settled · {market.resultStatus}
              </p>
              {market.resultNote && (
                <p className="text-[11px] text-slate-500 truncate max-w-[180px]">
                  {market.resultNote}
                </p>
              )}
            </div>
          </div>
        ) : unavailable ? (
          <div className="sm:w-[228px] min-h-[52px] rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center gap-1.5 text-xs font-semibold text-slate-500">
            {suspended ? (
              <PauseCircle className="w-4 h-4 text-[#EA580C]" />
            ) : (
              <Lock className="w-4 h-4" />
            )}
            <span>{suspended ? 'SUSPENDED' : 'LOCKED'}</span>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2 sm:w-[228px] shrink-0">
            {/* Light Blue YES Box */}
            <button
              type="button"
              disabled={!market.yesActive}
              onClick={() => openFancySlip(market, 'YES')}
              aria-label={`Bet YES on ${market.innings === 2 ? '2nd Innings' : '1st Innings'} ${market.name} at ratio ${market.yesRatio.toFixed(2)}`}
              className="min-h-[52px] px-2.5 py-1.5 rounded-lg bg-[#9CD0FA] hover:bg-[#7CC0F8] border border-[#60A5FA] disabled:opacity-40 disabled:cursor-not-allowed flex flex-col items-center justify-center transition-colors cursor-pointer"
            >
              <span className="font-mono text-base font-bold text-slate-950 tabular-nums leading-tight">
                {market.yesActive ? market.yesRatio.toFixed(2) : 'OFF'}
              </span>
              <span className="text-[11px] font-bold text-slate-800 leading-tight mt-0.5">
                YES · {market.sessionValue}
              </span>
            </button>

            {/* Light Pink NO Box */}
            <button
              type="button"
              disabled={!market.noActive}
              onClick={() => openFancySlip(market, 'NO')}
              aria-label={`Bet NO on ${market.innings === 2 ? '2nd Innings' : '1st Innings'} ${market.name} at ratio ${market.noRatio.toFixed(2)}`}
              className="min-h-[52px] px-2.5 py-1.5 rounded-lg bg-[#FBC2CE] hover:bg-[#F8A5B8] border border-[#F472B6]/60 disabled:opacity-40 disabled:cursor-not-allowed flex flex-col items-center justify-center transition-colors cursor-pointer"
            >
              <span className="font-mono text-base font-bold text-slate-950 tabular-nums leading-tight">
                {market.noActive ? market.noRatio.toFixed(2) : 'OFF'}
              </span>
              <span className="text-[11px] font-bold text-slate-800 leading-tight mt-0.5">
                NO · {market.sessionValue}
              </span>
            </button>
          </div>
        )}
      </div>
    );
  }

  const inn1ScoreText = `${match.innings1Score ?? match.currentScore}/${match.innings1Wickets ?? match.wickets} (${match.innings1Over ?? match.currentOver} ov)`;
  const inn2ScoreText = `${match.innings2Score ?? 0}/${match.innings2Wickets ?? 0} (${match.innings2Over ?? '0.0'} ov)`;
  const isBlueSelection = selection === 'YES' || selection === 'BACK';

  return (
    <div className="space-y-4">
      {/* Top Return & Balance Strip */}
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="min-h-[42px] px-3.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-sm font-semibold text-slate-800 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4 text-[#F97316]" />
          <span>Back to Matches</span>
        </button>

        {user ? (
          <div className="text-right">
            <p className="text-[11px] text-slate-500">Wallet Balance</p>
            <p className="font-mono text-sm font-bold text-[#2563EB] tabular-nums">
              {formatAmount(user.walletBalance)} PTS
            </p>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => onRequireAuth('login')}
            className="min-h-[40px] px-3.5 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white text-xs font-semibold cursor-pointer"
          >
            Login to Bet
          </button>
        )}
      </div>

      {/* Live Match Scoreboard Card (Text-only teams, zero logos, zero dates/times) */}
      <section className="rounded-xl bg-white border border-slate-200 overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="px-4 py-2.5 bg-slate-900 text-white flex items-center justify-between gap-2 text-xs">
          <span className="font-medium truncate">
            {match.leagueCategory} · {match.seriesName} · {match.format}
          </span>
          <span
            className={`font-bold shrink-0 ${
              match.status === 'LIVE'
                ? 'text-[#FB923C]'
                : match.status === 'UPCOMING'
                  ? 'text-sky-300'
                  : 'text-slate-300'
            }`}
          >
            {match.status}
          </span>
        </div>

        <div className="p-4 sm:p-5 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900">
                {match.team1Name}{' '}
                <span className="text-[#F97316] text-base font-bold mx-1">vs</span>{' '}
                {match.team2Name}
              </h1>
              <p className="text-xs text-slate-500">
                {match.status === 'LIVE'
                  ? `${match.battingTeam} batting · ${match.currentInnings === 2 ? '2nd Innings' : '1st Innings'}`
                  : match.matchResult || 'Cricket Match Markets Open'}
              </p>
            </div>

            <div className="px-4 py-2.5 rounded-xl bg-[#F2F3F7] border border-slate-200 flex items-center justify-between sm:justify-end gap-5">
              <div>
                <p className="text-[11px] font-medium text-slate-500">Current Score</p>
                <p className="font-mono text-2xl font-bold text-slate-950 tabular-nums">
                  {match.currentScore}/{match.wickets}
                </p>
              </div>
              <div className="text-right">
                <p className="text-[11px] font-medium text-slate-500">Overs</p>
                <p className="font-mono text-lg font-bold text-[#2563EB] tabular-nums">
                  {match.currentOver}
                </p>
                {match.targetScore && (
                  <p className="font-mono text-[11px] font-semibold text-[#EA580C] tabular-nums">
                    Target {match.targetScore}
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* Separate 1st Innings & 2nd Innings Score Strip */}
          <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100 text-xs">
            <div className="px-3 py-2 rounded-lg bg-[#FFF7ED] border border-orange-200/70 flex items-center justify-between gap-2">
              <span className="font-bold text-[#9A3412]">1st Innings</span>
              <span className="font-mono font-bold text-slate-900 tabular-nums">{inn1ScoreText}</span>
            </div>
            <div className="px-3 py-2 rounded-lg bg-[#EFF6FF] border border-blue-200/70 flex items-center justify-between gap-2">
              <span className="font-bold text-[#1E3A8A]">2nd Innings</span>
              <span className="font-mono font-bold text-slate-900 tabular-nums">{inn2ScoreText}</span>
            </div>
          </div>
        </div>
      </section>

      {/* Market View Switcher */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1 p-1 rounded-xl bg-white border border-slate-200">
        {[
          { id: 'ALL', label: 'All Markets' },
          { id: 'FIXED', label: 'Winner & Toss' },
          { id: 'INN1', label: '1st Innings Fancy' },
          { id: 'INN2', label: '2nd Innings Fancy' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setMarketTab(t.id as typeof marketTab)}
            className={`min-h-[40px] px-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
              marketTab === t.id
                ? 'bg-[#F97316] text-white'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* FIXED MARKETS: Match Winner & Toss Winner (Both Teams BACK & LAY) */}
      {(marketTab === 'ALL' || marketTab === 'FIXED') && (
        <div className="space-y-3">{fixedMarkets.map(renderFixedMarketCard)}</div>
      )}

      {/* FIRST INNINGS FANCY SESSIONS (Strictly Separate) */}
      {(marketTab === 'ALL' || marketTab === 'INN1') && (
        <section className="rounded-xl bg-white border border-slate-200 overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="px-4 py-2.5 bg-[#FFF7ED] border-b border-orange-200 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-sm font-bold text-[#9A3412]">
                FIRST INNINGS · Over Fancy Sessions (1st, 6th, 10th, 15th, 20th Over)
              </h2>
              <p className="text-[11px] text-[#9A3412]/80 font-mono tabular-nums">
                1st Innings Score: {inn1ScoreText}
              </p>
            </div>
            <div className="hidden sm:grid grid-cols-2 gap-2 w-[228px] text-center text-[11px] font-bold">
              <span className="text-[#1D4ED8]">YES (Blue)</span>
              <span className="text-[#BE185D]">NO (Pink)</span>
            </div>
          </div>
          <div>{firstInningsFancy.map((mk) => renderFancyRow(mk, inn1ScoreText))}</div>
        </section>
      )}

      {/* SECOND INNINGS FANCY SESSIONS (Strictly Separate) */}
      {(marketTab === 'ALL' || marketTab === 'INN2') && (
        <section className="rounded-xl bg-white border border-slate-200 overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="px-4 py-2.5 bg-[#EFF6FF] border-b border-blue-200 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-sm font-bold text-[#1E3A8A]">
                SECOND INNINGS · Over Fancy Sessions (1st, 6th, 10th, 15th, 20th Over)
              </h2>
              <p className="text-[11px] text-[#1E40AF]/80 font-mono tabular-nums">
                2nd Innings Score: {inn2ScoreText}
              </p>
            </div>
            <div className="hidden sm:grid grid-cols-2 gap-2 w-[228px] text-center text-[11px] font-bold">
              <span className="text-[#1D4ED8]">YES (Blue)</span>
              <span className="text-[#BE185D]">NO (Pink)</span>
            </div>
          </div>
          <div>{secondInningsFancy.map((mk) => renderFancyRow(mk, inn2ScoreText))}</div>
        </section>
      )}

      {/* Exchange Bet Placement Slip Modal */}
      {selectedMarket && user && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="bet-slip-title"
          className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div className="w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl bg-white border border-slate-200 shadow-xl overflow-hidden max-h-[90vh] flex flex-col">
            <div
              className={`px-5 py-4 flex items-center justify-between shrink-0 ${
                isBlueSelection ? 'bg-[#9CD0FA] text-slate-950' : 'bg-[#FBC2CE] text-slate-950'
              }`}
            >
              <div>
                <h3 id="bet-slip-title" className="font-display text-lg font-bold">
                  {step === 'confirmed'
                    ? 'Bet Placed Successfully'
                    : selectedTeamName
                      ? `${selection} · ${selectedTeamName}`
                      : `${selection} · ${selectedMarket.innings === 2 ? '2nd Inn' : '1st Inn'} ${selectedMarket.name}`}
                </h3>
                <p className="text-xs font-medium text-slate-800">
                  {selectedMarket.name} · {match.team1Name} vs {match.team2Name}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close bet slip"
                onClick={closeBetSlip}
                className="min-w-[40px] min-h-[40px] rounded-lg hover:bg-black/10 flex items-center justify-center text-slate-900 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4">
              {error && (
                <div
                  role="alert"
                  className="p-3 rounded-xl bg-red-50 border border-red-200 flex items-start gap-2 text-xs text-red-700"
                >
                  <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              {step === 'input' && (
                <div className="space-y-4">
                  <div className="p-3.5 rounded-xl bg-[#F2F3F7] border border-slate-200 space-y-2 text-sm">
                    <div className="flex justify-between">
                      <span className="text-slate-600">Market</span>
                      <span className="font-bold text-slate-900">
                        {selectedMarket.category === 'OVER_FANCY'
                          ? `${selectedMarket.innings === 2 ? '2nd Innings' : '1st Innings'} · ${selectedMarket.name}`
                          : selectedMarket.name}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600">Selection</span>
                      <span className="font-mono font-bold text-slate-900">
                        {selectedTeamName
                          ? `${selectedTeamName} · ${selection}`
                          : `${selection} · Line ${selectedMarket.sessionValue}`}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600">Accepted Ratio</span>
                      <span className="font-mono font-bold text-[#2563EB] tabular-nums">
                        {activeRatio.toFixed(2)}
                      </span>
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="bet-stake-input"
                      className="block text-xs font-semibold text-slate-700 mb-1.5"
                    >
                      Stake Amount (Available: {formatAmount(user.walletBalance)} PTS)
                    </label>
                    <input
                      id="bet-stake-input"
                      type="number"
                      min={10}
                      step={10}
                      value={stakeInput}
                      onChange={(e) => setStakeInput(e.target.value)}
                      className="w-full min-h-[46px] px-4 rounded-xl bg-[#F8FAFC] border border-slate-300 text-slate-950 font-mono text-lg font-bold focus:outline-none focus:border-[#2563EB] focus:bg-white"
                    />
                    <div className="grid grid-cols-5 gap-2 mt-2">
                      {QUICK_STAKES.map((amt) => (
                        <button
                          key={amt}
                          type="button"
                          onClick={() => setStakeInput(String(amt))}
                          className="min-h-[38px] rounded-lg bg-[#F2F3F7] hover:bg-orange-100 border border-slate-200 text-xs font-mono font-semibold text-slate-800 cursor-pointer"
                        >
                          {amt}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="p-3.5 rounded-xl bg-[#EFF6FF] border border-blue-200 flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#1E40AF]">Potential Return</span>
                    <span className="font-mono text-xl font-bold text-[#1D4ED8] tabular-nums">
                      {formatAmount(potentialReturn)} PTS
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={handleReviewSummary}
                    className="w-full min-h-[48px] rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <span>Review Bet Summary</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              )}

              {step === 'summary' && (
                <div className="space-y-4">
                  <div className="p-4 rounded-xl bg-[#F8FAFC] border border-slate-200 space-y-2 text-sm">
                    <p className="text-xs font-bold text-[#EA580C]">Confirm Your Selection</p>
                    <div className="flex justify-between">
                      <span className="text-slate-600">Match</span>
                      <span className="font-semibold text-slate-900">
                        {match.team1Name} vs {match.team2Name}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600">Market</span>
                      <span className="font-semibold text-slate-900">
                        {selectedMarket.category === 'OVER_FANCY'
                          ? `${selectedMarket.innings === 2 ? '2nd Inn' : '1st Inn'} · ${selectedMarket.name}`
                          : selectedMarket.name}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600">Pick &amp; Ratio</span>
                      <span className="font-mono font-bold text-[#2563EB]">
                        {selectedTeamName ? `${selectedTeamName} ${selection}` : selection} @{' '}
                        {activeRatio.toFixed(2)}
                      </span>
                    </div>
                    <div className="flex justify-between pt-2 border-t border-slate-200">
                      <span className="text-slate-600">Stake Amount</span>
                      <span className="font-mono font-bold text-slate-950 tabular-nums">
                        {formatAmount(stakeNum)} PTS
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-700 font-semibold">Potential Return</span>
                      <span className="font-mono text-lg font-bold text-emerald-700 tabular-nums">
                        {formatAmount(potentialReturn)} PTS
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => setStep('input')}
                      className="min-h-[46px] rounded-xl bg-[#F2F3F7] hover:bg-slate-200 text-slate-800 font-semibold text-sm cursor-pointer"
                    >
                      Edit Stake
                    </button>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={handleConfirmBet}
                      className="min-h-[46px] rounded-xl bg-[#F97316] hover:bg-[#EA580C] disabled:opacity-50 text-white font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <ShieldCheck className="w-4 h-4" />
                      <span>{submitting ? 'Confirming...' : 'Confirm Bet'}</span>
                    </button>
                  </div>
                </div>
              )}

              {step === 'confirmed' && confirmedBet && (
                <div className="space-y-4 text-center">
                  <div className="w-14 h-14 mx-auto rounded-full bg-emerald-100 flex items-center justify-center">
                    <CheckCircle2 className="w-8 h-8 text-emerald-600" />
                  </div>
                  <div>
                    <p className="font-display text-lg font-bold text-slate-900">Bet Recorded</p>
                    <p className="text-xs text-slate-500 mt-1">
                      Stake deducted from wallet and accepted ratio preserved.
                    </p>
                  </div>

                  <div className="p-4 rounded-xl bg-[#F8FAFC] border border-slate-200 text-left space-y-2 text-xs">
                    <div className="flex justify-between">
                      <span className="text-slate-500">Transaction ID</span>
                      <span className="font-mono text-slate-900 font-bold">
                        {confirmedBet.transactionId}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Selection</span>
                      <span className="font-semibold text-slate-900">
                        {confirmedBet.marketName} (
                        {confirmedBet.teamNameSnapshot
                          ? `${confirmedBet.teamNameSnapshot} · ${confirmedBet.selection}`
                          : confirmedBet.selection}
                        )
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Stake @ Ratio</span>
                      <span className="font-mono text-slate-900 tabular-nums">
                        {formatAmount(confirmedBet.stake)} @ {confirmedBet.acceptedRatio.toFixed(2)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Potential Return</span>
                      <span className="font-mono text-emerald-700 font-bold tabular-nums">
                        {formatAmount(confirmedBet.potentialReturn)} PTS
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={closeBetSlip}
                      className="min-h-[44px] rounded-xl bg-[#F2F3F7] text-slate-800 text-sm font-semibold cursor-pointer"
                    >
                      Done
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        closeBetSlip();
                        onGoToMyBets();
                      }}
                      className="min-h-[44px] rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold cursor-pointer"
                    >
                      View My Bets
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
