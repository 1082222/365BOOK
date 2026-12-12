import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  XCircle,
  Lock,
  Unlock,
  PauseCircle,
  PlayCircle,
  Save,
  AlertCircle,
  ShieldCheck,
  Trophy,
} from 'lucide-react';
import { api, ApiError, formatAmount } from '../../lib/api';
import type { CricketMarket, CricketMatch, TeamSide } from '../../types';

interface AdminMarketsPanelProps {
  matches: CricketMatch[];
  selectedMatchId: string;
  onSelectMatch: (id: string) => void;
  onRefresh: () => void;
}

interface MarketDraft {
  sessionValue: string;
  currentTarget: string;
  yesRatio: string;
  noRatio: string;
  team1BackRatio: string;
  team1LayRatio: string;
  team2BackRatio: string;
  team2LayRatio: string;
}

interface SettleModalState {
  market: CricketMarket;
  outcome: 'PASS' | 'FAIL';
  winningTeam?: TeamSide;
  displayLabel: string;
}

export function AdminMarketsPanel({
  matches,
  selectedMatchId,
  onSelectMatch,
  onRefresh,
}: AdminMarketsPanelProps) {
  const activeMatch = matches.find((m) => m.id === selectedMatchId) || matches[0] || null;

  const [sectionTab, setSectionTab] = useState<'ALL' | 'FIXED' | 'INN1' | 'INN2'>('ALL');

  // Live Score & Independent Innings form state
  const [currentInnings, setCurrentInnings] = useState<1 | 2>(1);
  const [battingTeam, setBattingTeam] = useState('');
  const [targetScore, setTargetScore] = useState('');
  const [inn1Score, setInn1Score] = useState('0');
  const [inn1Wickets, setInn1Wickets] = useState('0');
  const [inn1Over, setInn1Over] = useState('0.0');
  const [inn2Score, setInn2Score] = useState('0');
  const [inn2Wickets, setInn2Wickets] = useState('0');
  const [inn2Over, setInn2Over] = useState('0.0');

  // Editable market drafts keyed by market.id
  const [drafts, setDrafts] = useState<Record<string, MarketDraft>>({});
  const [settleModal, setSettleModal] = useState<SettleModalState | null>(null);
  const [resultNote, setResultNote] = useState('');

  const [busyKey, setBusyKey] = useState('');
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!activeMatch) return;
    setCurrentInnings(activeMatch.currentInnings === 2 ? 2 : 1);
    setBattingTeam(activeMatch.battingTeam);
    setTargetScore(activeMatch.targetScore ? String(activeMatch.targetScore) : '');
    setInn1Score(String(activeMatch.innings1Score ?? activeMatch.currentScore));
    setInn1Wickets(String(activeMatch.innings1Wickets ?? activeMatch.wickets));
    setInn1Over(activeMatch.innings1Over ?? activeMatch.currentOver);
    setInn2Score(String(activeMatch.innings2Score ?? 0));
    setInn2Wickets(String(activeMatch.innings2Wickets ?? 0));
    setInn2Over(activeMatch.innings2Over ?? '0.0');

    const nextDrafts: Record<string, MarketDraft> = {};
    for (const mk of activeMatch.markets) {
      nextDrafts[mk.id] = {
        sessionValue: mk.sessionValue,
        currentTarget: mk.currentTarget,
        yesRatio: mk.yesRatio.toFixed(2),
        noRatio: mk.noRatio.toFixed(2),
        team1BackRatio: (mk.team1BackRatio ?? mk.yesRatio).toFixed(2),
        team1LayRatio: (mk.team1LayRatio ?? mk.noRatio).toFixed(2),
        team2BackRatio: (mk.team2BackRatio ?? mk.noRatio).toFixed(2),
        team2LayRatio: (mk.team2LayRatio ?? mk.yesRatio).toFixed(2),
      };
    }
    setDrafts(nextDrafts);
  }, [
    activeMatch?.id,
    activeMatch?.currentScore,
    activeMatch?.wickets,
    activeMatch?.currentOver,
    activeMatch?.currentInnings,
    activeMatch?.innings1Score,
    activeMatch?.innings2Score,
    activeMatch?.markets,
  ]);

  const fixedMarkets = useMemo(
    () => (activeMatch ? activeMatch.markets.filter((m) => m.category === 'MATCH') : []),
    [activeMatch]
  );
  const firstInningsFancy = useMemo(
    () =>
      activeMatch
        ? activeMatch.markets.filter((m) => m.category === 'OVER_FANCY' && (m.innings ?? 1) === 1)
        : [],
    [activeMatch]
  );
  const secondInningsFancy = useMemo(
    () =>
      activeMatch
        ? activeMatch.markets.filter((m) => m.category === 'OVER_FANCY' && m.innings === 2)
        : [],
    [activeMatch]
  );

  if (!activeMatch) {
    return (
      <div className="rounded-xl bg-white border border-slate-200 p-10 text-center text-sm text-slate-500">
        Create a cricket match first to configure live scores, Back/Lay ratios, 1st &amp; 2nd Innings sessions, and independent settlement.
      </div>
    );
  }

  async function handleScoreSubmit(e: FormEvent) {
    e.preventDefault();
    if (!activeMatch) return;
    setError('');
    setFeedback('');
    setBusyKey('score');

    const activeRuns = currentInnings === 2 ? Number(inn2Score) : Number(inn1Score);
    const activeWkts = currentInnings === 2 ? Number(inn2Wickets) : Number(inn1Wickets);
    const activeOv = currentInnings === 2 ? inn2Over.trim() : inn1Over.trim();

    try {
      await api.adminUpdateScore(activeMatch.id, {
        battingTeam,
        currentInnings,
        currentScore: activeRuns,
        wickets: activeWkts,
        currentOver: activeOv,
        innings1Score: Number(inn1Score),
        innings1Wickets: Number(inn1Wickets),
        innings1Over: inn1Over.trim(),
        innings2Score: Number(inn2Score),
        innings2Wickets: Number(inn2Wickets),
        innings2Over: inn2Over.trim(),
        targetScore: targetScore.trim() ? Number(targetScore) : '',
      });
      setFeedback(
        `Live score synced (${currentInnings === 2 ? '2nd' : '1st'} Innings): ${battingTeam} ${activeRuns}/${activeWkts} (${activeOv} ov).`
      );
      onRefresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to update live score.');
    } finally {
      setBusyKey('');
    }
  }

  async function handleSaveFixedMarket(market: CricketMarket) {
    if (!activeMatch) return;
    const d = drafts[market.id];
    if (!d) return;
    setError('');
    setFeedback('');
    setBusyKey(market.id);
    try {
      await api.adminUpdateMarket(activeMatch.id, market.id, {
        currentTarget: d.currentTarget.trim(),
        team1BackRatio: Number(d.team1BackRatio),
        team1LayRatio: Number(d.team1LayRatio),
        team2BackRatio: Number(d.team2BackRatio),
        team2LayRatio: Number(d.team2LayRatio),
      });
      setFeedback(
        `Updated ${market.name}: ${activeMatch.team1Name} (${Number(d.team1BackRatio).toFixed(2)}/${Number(d.team1LayRatio).toFixed(2)}) · ${activeMatch.team2Name} (${Number(d.team2BackRatio).toFixed(2)}/${Number(d.team2LayRatio).toFixed(2)}).`
      );
      onRefresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to update fixed market ratios.');
    } finally {
      setBusyKey('');
    }
  }

  async function handleSaveFancyMarket(market: CricketMarket) {
    if (!activeMatch) return;
    const d = drafts[market.id];
    if (!d) return;
    setError('');
    setFeedback('');
    setBusyKey(market.id);
    try {
      await api.adminUpdateMarket(activeMatch.id, market.id, {
        sessionValue: d.sessionValue.trim(),
        currentTarget: d.currentTarget.trim(),
        yesRatio: Number(d.yesRatio),
        noRatio: Number(d.noRatio),
      });
      setFeedback(
        `Updated ${market.innings === 2 ? '2nd Inn' : '1st Inn'} ${market.name}: Line ${d.sessionValue} · YES ${Number(d.yesRatio).toFixed(2)} / NO ${Number(d.noRatio).toFixed(2)}.`
      );
      onRefresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to update fancy session.');
    } finally {
      setBusyKey('');
    }
  }

  async function handleToggleMarketFlag(
    market: CricketMarket,
    field:
      | 'isLocked'
      | 'isSuspended'
      | 'yesActive'
      | 'noActive'
      | 'team1BackActive'
      | 'team1LayActive'
      | 'team2BackActive'
      | 'team2LayActive'
  ) {
    if (!activeMatch) return;
    setError('');
    setFeedback('');
    setBusyKey(`${market.id}-${field}`);
    try {
      await api.adminUpdateMarket(activeMatch.id, market.id, {
        [field]: !market[field],
      });
      setFeedback(`Updated ${market.name} availability immediately.`);
      onRefresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to toggle market status.');
    } finally {
      setBusyKey('');
    }
  }

  async function handleConfirmSettlement() {
    if (!activeMatch || !settleModal) return;
    setError('');
    setFeedback('');
    setBusyKey('settle');
    try {
      const res = await api.adminSettleMarket(
        activeMatch.id,
        settleModal.market.id,
        settleModal.outcome,
        resultNote.trim(),
        settleModal.winningTeam
      );
      setFeedback(
        `${settleModal.market.name} settled (${settleModal.displayLabel}). ${res.settledCount} bet(s) settled · ${formatAmount(res.totalPayout)} credited automatically.`
      );
      setSettleModal(null);
      setResultNote('');
      onRefresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Market settlement failed.');
    } finally {
      setBusyKey('');
    }
  }

  function renderFixedMarketEditor(market: CricketMarket) {
    const d = drafts[market.id] || {
      sessionValue: market.sessionValue,
      currentTarget: market.currentTarget,
      yesRatio: market.yesRatio.toFixed(2),
      noRatio: market.noRatio.toFixed(2),
      team1BackRatio: (market.team1BackRatio ?? market.yesRatio).toFixed(2),
      team1LayRatio: (market.team1LayRatio ?? market.noRatio).toFixed(2),
      team2BackRatio: (market.team2BackRatio ?? market.noRatio).toFixed(2),
      team2LayRatio: (market.team2LayRatio ?? market.yesRatio).toFixed(2),
    };
    const settled = market.isSettled;

    return (
      <div
        key={market.id}
        className="rounded-xl bg-white border border-slate-200 p-4 sm:p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-bold text-slate-900">
              {market.name}{' '}
              <span className="text-xs font-semibold text-[#2563EB]">· Both Teams Back / Lay</span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Status:{' '}
              <span
                className={
                  settled
                    ? 'text-emerald-700 font-bold'
                    : market.isSuspended
                      ? 'text-[#EA580C] font-bold'
                      : market.isLocked
                        ? 'text-slate-600 font-bold'
                        : 'text-emerald-600 font-bold'
                }
              >
                {settled
                  ? `SETTLED · Winner: ${market.winningTeamName || market.resultStatus}`
                  : market.isSuspended
                    ? 'SUSPENDED'
                    : market.isLocked
                      ? 'LOCKED'
                      : 'OPEN · PENDING'}
              </span>
            </p>
          </div>

          {!settled && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => handleToggleMarketFlag(market, 'isLocked')}
                className={`min-h-[38px] px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                  market.isLocked
                    ? 'bg-orange-50 border-orange-300 text-[#EA580C]'
                    : 'bg-[#F8FAFC] border-slate-200 text-slate-700'
                }`}
              >
                {market.isLocked ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                <span>{market.isLocked ? 'Unlock' : 'Lock'}</span>
              </button>
              <button
                type="button"
                onClick={() => handleToggleMarketFlag(market, 'isSuspended')}
                className={`min-h-[38px] px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                  market.isSuspended
                    ? 'bg-orange-50 border-orange-300 text-[#EA580C]'
                    : 'bg-[#F8FAFC] border-slate-200 text-slate-700'
                }`}
              >
                {market.isSuspended ? (
                  <PlayCircle className="w-3.5 h-3.5" />
                ) : (
                  <PauseCircle className="w-3.5 h-3.5" />
                )}
                <span>{market.isSuspended ? 'Resume' : 'Suspend'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setResultNote('');
                  setSettleModal({
                    market,
                    outcome: 'PASS',
                    winningTeam: 'TEAM1',
                    displayLabel: `${activeMatch.team1Name} Won`,
                  });
                }}
                aria-label={`Settle ${market.name}: ${activeMatch.team1Name} Won`}
                className="min-h-[38px] px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Trophy className="w-3.5 h-3.5" />
                <span>{activeMatch.team1Name} Won</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setResultNote('');
                  setSettleModal({
                    market,
                    outcome: 'FAIL',
                    winningTeam: 'TEAM2',
                    displayLabel: `${activeMatch.team2Name} Won`,
                  });
                }}
                aria-label={`Settle ${market.name}: ${activeMatch.team2Name} Won`}
                className="min-h-[38px] px-3 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Trophy className="w-3.5 h-3.5" />
                <span>{activeMatch.team2Name} Won</span>
              </button>
            </div>
          )}
        </div>

        {settled ? (
          <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-900">
            <span>
              Official Winner:{' '}
              <strong>{market.winningTeamName || market.resultStatus}</strong> · Final Ratios:{' '}
              <span className="font-mono">
                {activeMatch.team1Name} {(market.team1BackRatio ?? market.yesRatio).toFixed(2)}/{(market.team1LayRatio ?? market.noRatio).toFixed(2)} ·{' '}
                {activeMatch.team2Name} {(market.team2BackRatio ?? market.noRatio).toFixed(2)}/{(market.team2LayRatio ?? market.yesRatio).toFixed(2)}
              </span>
            </span>
            <span>{market.resultNote || `Settled by ${market.settledByAdmin || 'Admin'}`}</span>
          </div>
        ) : (
          <div className="space-y-3">
            {/* Team 1 Back/Lay Row */}
            <div className="p-3 rounded-xl bg-[#F8FAFC] border border-slate-200 grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
              <div className="sm:col-span-4">
                <p className="text-[11px] font-semibold text-slate-500">Team A</p>
                <p className="font-display text-base font-bold text-slate-900">
                  {activeMatch.team1Name}
                </p>
              </div>
              <div className="sm:col-span-4">
                <div className="flex items-center justify-between mb-1">
                  <label
                    htmlFor={`t1b-${market.id}`}
                    className="text-[11px] font-bold text-[#1D4ED8]"
                  >
                    BACK Ratio (Light Blue)
                  </label>
                  <button
                    type="button"
                    onClick={() => handleToggleMarketFlag(market, 'team1BackActive')}
                    className={`text-[10px] font-bold cursor-pointer ${
                      market.team1BackActive ? 'text-emerald-600' : 'text-red-600'
                    }`}
                  >
                    {market.team1BackActive ? 'Active' : 'Off'}
                  </button>
                </div>
                <input
                  id={`t1b-${market.id}`}
                  type="number"
                  step="0.01"
                  min="1.05"
                  max="25"
                  value={d.team1BackRatio}
                  onChange={(e) =>
                    setDrafts((prev) => ({
                      ...prev,
                      [market.id]: { ...d, team1BackRatio: e.target.value },
                    }))
                  }
                  className="w-full min-h-[42px] px-3 rounded-xl bg-[#9CD0FA]/40 border border-[#60A5FA] text-slate-950 font-mono text-sm font-bold"
                />
              </div>
              <div className="sm:col-span-4">
                <div className="flex items-center justify-between mb-1">
                  <label
                    htmlFor={`t1l-${market.id}`}
                    className="text-[11px] font-bold text-[#BE185D]"
                  >
                    LAY Ratio (Light Pink)
                  </label>
                  <button
                    type="button"
                    onClick={() => handleToggleMarketFlag(market, 'team1LayActive')}
                    className={`text-[10px] font-bold cursor-pointer ${
                      market.team1LayActive ? 'text-emerald-600' : 'text-red-600'
                    }`}
                  >
                    {market.team1LayActive ? 'Active' : 'Off'}
                  </button>
                </div>
                <input
                  id={`t1l-${market.id}`}
                  type="number"
                  step="0.01"
                  min="1.05"
                  max="25"
                  value={d.team1LayRatio}
                  onChange={(e) =>
                    setDrafts((prev) => ({
                      ...prev,
                      [market.id]: { ...d, team1LayRatio: e.target.value },
                    }))
                  }
                  className="w-full min-h-[42px] px-3 rounded-xl bg-[#FBC2CE]/45 border border-[#F472B6] text-slate-950 font-mono text-sm font-bold"
                />
              </div>
            </div>

            {/* Team 2 Back/Lay Row */}
            <div className="p-3 rounded-xl bg-[#F8FAFC] border border-slate-200 grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
              <div className="sm:col-span-4">
                <p className="text-[11px] font-semibold text-slate-500">Team B</p>
                <p className="font-display text-base font-bold text-slate-900">
                  {activeMatch.team2Name}
                </p>
              </div>
              <div className="sm:col-span-4">
                <div className="flex items-center justify-between mb-1">
                  <label
                    htmlFor={`t2b-${market.id}`}
                    className="text-[11px] font-bold text-[#1D4ED8]"
                  >
                    BACK Ratio (Light Blue)
                  </label>
                  <button
                    type="button"
                    onClick={() => handleToggleMarketFlag(market, 'team2BackActive')}
                    className={`text-[10px] font-bold cursor-pointer ${
                      market.team2BackActive ? 'text-emerald-600' : 'text-red-600'
                    }`}
                  >
                    {market.team2BackActive ? 'Active' : 'Off'}
                  </button>
                </div>
                <input
                  id={`t2b-${market.id}`}
                  type="number"
                  step="0.01"
                  min="1.05"
                  max="25"
                  value={d.team2BackRatio}
                  onChange={(e) =>
                    setDrafts((prev) => ({
                      ...prev,
                      [market.id]: { ...d, team2BackRatio: e.target.value },
                    }))
                  }
                  className="w-full min-h-[42px] px-3 rounded-xl bg-[#9CD0FA]/40 border border-[#60A5FA] text-slate-950 font-mono text-sm font-bold"
                />
              </div>
              <div className="sm:col-span-4">
                <div className="flex items-center justify-between mb-1">
                  <label
                    htmlFor={`t2l-${market.id}`}
                    className="text-[11px] font-bold text-[#BE185D]"
                  >
                    LAY Ratio (Light Pink)
                  </label>
                  <button
                    type="button"
                    onClick={() => handleToggleMarketFlag(market, 'team2LayActive')}
                    className={`text-[10px] font-bold cursor-pointer ${
                      market.team2LayActive ? 'text-emerald-600' : 'text-red-600'
                    }`}
                  >
                    {market.team2LayActive ? 'Active' : 'Off'}
                  </button>
                </div>
                <input
                  id={`t2l-${market.id}`}
                  type="number"
                  step="0.01"
                  min="1.05"
                  max="25"
                  value={d.team2LayRatio}
                  onChange={(e) =>
                    setDrafts((prev) => ({
                      ...prev,
                      [market.id]: { ...d, team2LayRatio: e.target.value },
                    }))
                  }
                  className="w-full min-h-[42px] px-3 rounded-xl bg-[#FBC2CE]/45 border border-[#F472B6] text-slate-950 font-mono text-sm font-bold"
                />
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
              <div className="flex-1">
                <label
                  htmlFor={`tg-${market.id}`}
                  className="block text-[11px] font-semibold text-slate-600 mb-1"
                >
                  Market Info Note
                </label>
                <input
                  id={`tg-${market.id}`}
                  type="text"
                  value={d.currentTarget}
                  onChange={(e) =>
                    setDrafts((prev) => ({
                      ...prev,
                      [market.id]: { ...d, currentTarget: e.target.value },
                    }))
                  }
                  className="w-full min-h-[42px] px-3 rounded-xl bg-[#F8FAFC] border border-slate-300 text-slate-900 text-xs"
                />
              </div>
              <button
                type="button"
                disabled={busyKey === market.id}
                onClick={() => handleSaveFixedMarket(market)}
                className="min-h-[42px] px-5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{busyKey === market.id ? 'Saving...' : `Save ${market.name} Ratios`}</span>
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  function renderFancyMarketEditor(market: CricketMarket) {
    const d = drafts[market.id] || {
      sessionValue: market.sessionValue,
      currentTarget: market.currentTarget,
      yesRatio: market.yesRatio.toFixed(2),
      noRatio: market.noRatio.toFixed(2),
      team1BackRatio: (market.team1BackRatio ?? market.yesRatio).toFixed(2),
      team1LayRatio: (market.team1LayRatio ?? market.noRatio).toFixed(2),
      team2BackRatio: (market.team2BackRatio ?? market.noRatio).toFixed(2),
      team2LayRatio: (market.team2LayRatio ?? market.yesRatio).toFixed(2),
    };
    const settled = market.isSettled;
    const innLabel = market.innings === 2 ? '2nd Innings' : '1st Innings';

    return (
      <div
        key={market.id}
        className="rounded-xl bg-white border border-slate-200 p-4 sm:p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-bold text-slate-900">
              {market.name}{' '}
              <span className="text-xs font-semibold text-[#EA580C]">· {innLabel}</span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Status:{' '}
              <span
                className={
                  market.resultStatus === 'PASS'
                    ? 'text-emerald-600 font-bold'
                    : market.resultStatus === 'FAIL'
                      ? 'text-red-600 font-bold'
                      : market.isSuspended
                        ? 'text-[#EA580C] font-bold'
                        : market.isLocked
                          ? 'text-slate-600 font-bold'
                          : 'text-emerald-600 font-bold'
                }
              >
                {settled
                  ? `SETTLED ${market.resultStatus} (Locked)`
                  : market.isSuspended
                    ? 'SUSPENDED'
                    : market.isLocked
                      ? 'LOCKED'
                      : 'OPEN · PENDING'}
              </span>
            </p>
          </div>

          {!settled && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => handleToggleMarketFlag(market, 'isLocked')}
                className={`min-h-[38px] px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                  market.isLocked
                    ? 'bg-orange-50 border-orange-300 text-[#EA580C]'
                    : 'bg-[#F8FAFC] border-slate-200 text-slate-700'
                }`}
              >
                {market.isLocked ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                <span>{market.isLocked ? 'Unlock' : 'Lock'}</span>
              </button>
              <button
                type="button"
                onClick={() => handleToggleMarketFlag(market, 'isSuspended')}
                className={`min-h-[38px] px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                  market.isSuspended
                    ? 'bg-orange-50 border-orange-300 text-[#EA580C]'
                    : 'bg-[#F8FAFC] border-slate-200 text-slate-700'
                }`}
              >
                {market.isSuspended ? (
                  <PlayCircle className="w-3.5 h-3.5" />
                ) : (
                  <PauseCircle className="w-3.5 h-3.5" />
                )}
                <span>{market.isSuspended ? 'Resume' : 'Suspend'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setResultNote('');
                  setSettleModal({
                    market,
                    outcome: 'PASS',
                    displayLabel: `${innLabel} PASS`,
                  });
                }}
                aria-label={`Settle ${innLabel} ${market.name} as PASS`}
                className="min-h-[38px] px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>PASS</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setResultNote('');
                  setSettleModal({
                    market,
                    outcome: 'FAIL',
                    displayLabel: `${innLabel} FAIL`,
                  });
                }}
                aria-label={`Settle ${innLabel} ${market.name} as FAIL`}
                className="min-h-[38px] px-3.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <XCircle className="w-3.5 h-3.5" />
                <span>FAIL</span>
              </button>
            </div>
          )}
        </div>

        {settled ? (
          <div className="p-3.5 rounded-xl bg-[#F8FAFC] border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
            <span>
              Final Session:{' '}
              <strong className="font-mono text-slate-900">{market.sessionValue}</strong> · Ratios:{' '}
              <span className="font-mono text-slate-800">
                YES {market.yesRatio.toFixed(2)} / NO {market.noRatio.toFixed(2)}
              </span>
            </span>
            <span className="text-slate-500">
              {market.resultNote || `Settled by ${market.settledByAdmin || 'Admin'}`}
            </span>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
            <div className="sm:col-span-2">
              <label
                htmlFor={`sv-${market.id}`}
                className="block text-[11px] font-semibold text-slate-600 mb-1"
              >
                Session Value
              </label>
              <input
                id={`sv-${market.id}`}
                type="text"
                value={d.sessionValue}
                onChange={(e) =>
                  setDrafts((prev) => ({
                    ...prev,
                    [market.id]: { ...d, sessionValue: e.target.value },
                  }))
                }
                className="w-full min-h-[42px] px-3 rounded-xl bg-[#F8FAFC] border border-slate-300 text-slate-900 font-mono text-sm font-bold"
              />
            </div>

            <div className="sm:col-span-4">
              <label
                htmlFor={`tg-${market.id}`}
                className="block text-[11px] font-semibold text-slate-600 mb-1"
              >
                Current Score / Target Label
              </label>
              <input
                id={`tg-${market.id}`}
                type="text"
                value={d.currentTarget}
                onChange={(e) =>
                  setDrafts((prev) => ({
                    ...prev,
                    [market.id]: { ...d, currentTarget: e.target.value },
                  }))
                }
                className="w-full min-h-[42px] px-3 rounded-xl bg-[#F8FAFC] border border-slate-300 text-slate-900 text-xs"
              />
            </div>

            <div className="sm:col-span-2">
              <div className="flex items-center justify-between mb-1">
                <label htmlFor={`yr-${market.id}`} className="text-[11px] font-bold text-[#1D4ED8]">
                  YES (Blue)
                </label>
                <button
                  type="button"
                  onClick={() => handleToggleMarketFlag(market, 'yesActive')}
                  className={`text-[10px] font-bold cursor-pointer ${
                    market.yesActive ? 'text-emerald-600' : 'text-red-600'
                  }`}
                >
                  {market.yesActive ? 'Active' : 'Off'}
                </button>
              </div>
              <input
                id={`yr-${market.id}`}
                type="number"
                step="0.01"
                min="1.05"
                max="25"
                value={d.yesRatio}
                onChange={(e) =>
                  setDrafts((prev) => ({
                    ...prev,
                    [market.id]: { ...d, yesRatio: e.target.value },
                  }))
                }
                className="w-full min-h-[42px] px-3 rounded-xl bg-[#9CD0FA]/35 border border-[#60A5FA] text-[#0F172A] font-mono text-sm font-bold"
              />
            </div>

            <div className="sm:col-span-2">
              <div className="flex items-center justify-between mb-1">
                <label htmlFor={`nr-${market.id}`} className="text-[11px] font-bold text-[#BE185D]">
                  NO (Pink)
                </label>
                <button
                  type="button"
                  onClick={() => handleToggleMarketFlag(market, 'noActive')}
                  className={`text-[10px] font-bold cursor-pointer ${
                    market.noActive ? 'text-emerald-600' : 'text-red-600'
                  }`}
                >
                  {market.noActive ? 'Active' : 'Off'}
                </button>
              </div>
              <input
                id={`nr-${market.id}`}
                type="number"
                step="0.01"
                min="1.05"
                max="25"
                value={d.noRatio}
                onChange={(e) =>
                  setDrafts((prev) => ({
                    ...prev,
                    [market.id]: { ...d, noRatio: e.target.value },
                  }))
                }
                className="w-full min-h-[42px] px-3 rounded-xl bg-[#FBC2CE]/40 border border-[#F472B6] text-[#0F172A] font-mono text-sm font-bold"
              />
            </div>

            <div className="sm:col-span-2">
              <button
                type="button"
                disabled={busyKey === market.id}
                onClick={() => handleSaveFancyMarket(market)}
                className="w-full min-h-[42px] px-3 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{busyKey === market.id ? 'Saving...' : 'Save'}</span>
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900">
            Live Score, Back/Lay Odds, Dual Innings &amp; Result Settlement
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Independently manage Match Winner, Toss Winner, 1st Innings Fancy, and 2nd Innings Fancy. All updates sync live.
          </p>
        </div>

        <div className="w-full lg:w-80">
          <label htmlFor="admin-match-select" className="sr-only">
            Select Cricket Match
          </label>
          <select
            id="admin-match-select"
            value={activeMatch.id}
            onChange={(e) => onSelectMatch(e.target.value)}
            className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F8FAFC] border-2 border-[#2563EB]/40 text-slate-900 text-sm font-semibold focus:outline-none focus:border-[#2563EB]"
          >
            {matches.map((m) => (
              <option key={m.id} value={m.id}>
                {m.team1Name} vs {m.team2Name} ({m.status})
              </option>
            ))}
          </select>
        </div>
      </div>

      {feedback && (
        <div
          role="status"
          className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center gap-2 text-sm text-emerald-800"
        >
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="p-3.5 rounded-xl bg-red-50 border border-red-200 flex items-center gap-2 text-sm text-red-700"
        >
          <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* 1. Live Cricket Scoreboard Updater (Separate 1st & 2nd Innings) */}
      <form
        onSubmit={handleScoreSubmit}
        className="rounded-xl bg-white border border-slate-200 p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-bold text-slate-900">
              Update Live Cricket Score &amp; Innings
            </h2>
            <p className="text-xs text-slate-500">
              {activeMatch.team1Name} vs {activeMatch.team2Name} · {activeMatch.seriesName}
            </p>
          </div>
          <span className="font-mono text-lg font-bold text-[#1D4ED8] tabular-nums">
            {activeMatch.currentScore}/{activeMatch.wickets} ({activeMatch.currentOver} ov)
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label htmlFor="sc-innings" className="block text-xs font-semibold text-slate-600 mb-1">
              Active Innings
            </label>
            <select
              id="sc-innings"
              value={currentInnings}
              onChange={(e) => setCurrentInnings(Number(e.target.value) === 2 ? 2 : 1)}
              className="w-full min-h-[42px] px-3 rounded-xl bg-[#F8FAFC] border border-slate-300 text-slate-900 text-sm font-semibold"
            >
              <option value={1}>1st Innings</option>
              <option value={2}>2nd Innings</option>
            </select>
          </div>
          <div>
            <label htmlFor="sc-batting" className="block text-xs font-semibold text-slate-600 mb-1">
              Currently Batting Team
            </label>
            <select
              id="sc-batting"
              value={battingTeam}
              onChange={(e) => setBattingTeam(e.target.value)}
              className="w-full min-h-[42px] px-3 rounded-xl bg-[#F8FAFC] border border-slate-300 text-slate-900 text-sm"
            >
              <option value={activeMatch.team1Name}>{activeMatch.team1Name}</option>
              <option value={activeMatch.team2Name}>{activeMatch.team2Name}</option>
            </select>
          </div>
          <div>
            <label htmlFor="sc-target" className="block text-xs font-semibold text-slate-600 mb-1">
              Target (Optional)
            </label>
            <input
              id="sc-target"
              type="number"
              min={1}
              value={targetScore}
              onChange={(e) => setTargetScore(e.target.value)}
              placeholder="e.g. 175"
              className="w-full min-h-[42px] px-3 rounded-xl bg-[#F8FAFC] border border-slate-300 text-slate-900 font-mono text-sm"
            />
          </div>
        </div>

        {/* Independent 1st & 2nd Innings Score Controls */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          <div className="p-3.5 rounded-xl bg-[#FFF7ED] border border-orange-200 space-y-2.5">
            <p className="text-xs font-bold text-[#9A3412]">1st Innings Scoreboard</p>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label htmlFor="inn1-runs" className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Runs
                </label>
                <input
                  id="inn1-runs"
                  type="number"
                  min={0}
                  max={999}
                  value={inn1Score}
                  onChange={(e) => setInn1Score(e.target.value)}
                  className="w-full min-h-[40px] px-2.5 rounded-lg bg-white border border-orange-200 font-mono text-sm font-bold text-slate-900"
                />
              </div>
              <div>
                <label htmlFor="inn1-wkts" className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Wickets
                </label>
                <input
                  id="inn1-wkts"
                  type="number"
                  min={0}
                  max={10}
                  value={inn1Wickets}
                  onChange={(e) => setInn1Wickets(e.target.value)}
                  className="w-full min-h-[40px] px-2.5 rounded-lg bg-white border border-orange-200 font-mono text-sm font-bold text-slate-900"
                />
              </div>
              <div>
                <label htmlFor="inn1-ov" className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Overs
                </label>
                <input
                  id="inn1-ov"
                  type="text"
                  value={inn1Over}
                  onChange={(e) => setInn1Over(e.target.value)}
                  className="w-full min-h-[40px] px-2.5 rounded-lg bg-white border border-orange-200 font-mono text-sm font-bold text-slate-900"
                />
              </div>
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-[#EFF6FF] border border-blue-200 space-y-2.5">
            <p className="text-xs font-bold text-[#1E3A8A]">2nd Innings Scoreboard</p>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label htmlFor="inn2-runs" className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Runs
                </label>
                <input
                  id="inn2-runs"
                  type="number"
                  min={0}
                  max={999}
                  value={inn2Score}
                  onChange={(e) => setInn2Score(e.target.value)}
                  className="w-full min-h-[40px] px-2.5 rounded-lg bg-white border border-blue-200 font-mono text-sm font-bold text-slate-900"
                />
              </div>
              <div>
                <label htmlFor="inn2-wkts" className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Wickets
                </label>
                <input
                  id="inn2-wkts"
                  type="number"
                  min={0}
                  max={10}
                  value={inn2Wickets}
                  onChange={(e) => setInn2Wickets(e.target.value)}
                  className="w-full min-h-[40px] px-2.5 rounded-lg bg-white border border-blue-200 font-mono text-sm font-bold text-slate-900"
                />
              </div>
              <div>
                <label htmlFor="inn2-ov" className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Overs
                </label>
                <input
                  id="inn2-ov"
                  type="text"
                  value={inn2Over}
                  onChange={(e) => setInn2Over(e.target.value)}
                  className="w-full min-h-[40px] px-2.5 rounded-lg bg-white border border-blue-200 font-mono text-sm font-bold text-slate-900"
                />
              </div>
            </div>
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={busyKey === 'score'}
            className="min-h-[42px] px-5 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
          >
            <Save className="w-4 h-4" />
            <span>{busyKey === 'score' ? 'Updating Score...' : 'Publish Score Update'}</span>
          </button>
        </div>
      </form>

      {/* Section Filter Switcher */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1 p-1 rounded-xl bg-white border border-slate-200">
        {[
          { id: 'ALL', label: 'All Markets (12)' },
          { id: 'FIXED', label: 'Match & Toss Winner' },
          { id: 'INN1', label: '1st Innings Fancy (5)' },
          { id: 'INN2', label: '2nd Innings Fancy (5)' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSectionTab(t.id as typeof sectionTab)}
            className={`min-h-[40px] px-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
              sectionTab === t.id
                ? 'bg-[#F97316] text-white'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* SECTION A: FIXED MARKETS (Match Winner & Toss Winner) */}
      {(sectionTab === 'ALL' || sectionTab === 'FIXED') && (
        <div className="space-y-3">
          <div className="px-4 py-2 rounded-xl bg-[#EFF6FF] border border-blue-200">
            <h2 className="font-display text-sm font-bold text-[#1E3A8A]">
              FIXED MARKETS · Match Winner &amp; Toss Winner (Both Teams BACK / LAY)
            </h2>
          </div>
          {fixedMarkets.map(renderFixedMarketEditor)}
        </div>
      )}

      {/* SECTION B: FIRST INNINGS FANCY SESSIONS */}
      {(sectionTab === 'ALL' || sectionTab === 'INN1') && (
        <div className="space-y-3">
          <div className="px-4 py-2 rounded-xl bg-[#FFF7ED] border border-orange-200">
            <h2 className="font-display text-sm font-bold text-[#9A3412]">
              FIRST INNINGS FANCY SESSIONS · 1st, 6th, 10th, 15th &amp; 20th Over
            </h2>
          </div>
          {firstInningsFancy.map(renderFancyMarketEditor)}
        </div>
      )}

      {/* SECTION C: SECOND INNINGS FANCY SESSIONS */}
      {(sectionTab === 'ALL' || sectionTab === 'INN2') && (
        <div className="space-y-3">
          <div className="px-4 py-2 rounded-xl bg-[#EFF6FF] border border-blue-200">
            <h2 className="font-display text-sm font-bold text-[#1E3A8A]">
              SECOND INNINGS FANCY SESSIONS · 1st, 6th, 10th, 15th &amp; 20th Over
            </h2>
          </div>
          {secondInningsFancy.map(renderFancyMarketEditor)}
        </div>
      )}

      {/* Settlement Confirmation Modal */}
      {settleModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Confirm Market Settlement"
          className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-[2px] flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-xl p-6 space-y-4">
            <div className="flex items-center gap-3">
              <div
                className={`w-11 h-11 rounded-xl flex items-center justify-center ${
                  settleModal.winningTeam
                    ? 'bg-blue-50 text-[#2563EB]'
                    : settleModal.outcome === 'PASS'
                      ? 'bg-emerald-50 text-emerald-600'
                      : 'bg-red-50 text-red-600'
                }`}
              >
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-display text-lg font-bold text-slate-900">
                  Confirm Result: {settleModal.displayLabel}
                </h3>
                <p className="text-xs text-slate-500">
                  {settleModal.market.name}{' '}
                  {settleModal.market.category === 'OVER_FANCY'
                    ? `· Line ${settleModal.market.sessionValue}`
                    : `· ${activeMatch.team1Name} vs ${activeMatch.team2Name}`}
                </p>
              </div>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              Publishing <strong className="text-slate-900">{settleModal.displayLabel}</strong> will
              permanently lock this market, automatically settle all pending user bets at their
              preserved accepted ratios, credit winning wallets atomically, and log an audit entry.
            </p>

            <div>
              <label
                htmlFor="settle-note"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                Official Result Note (Optional)
              </label>
              <input
                id="settle-note"
                type="text"
                value={resultNote}
                onChange={(e) => setResultNote(e.target.value)}
                placeholder="e.g. Official match / session score confirmation"
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F8FAFC] border border-slate-300 text-slate-900 text-sm"
              />
            </div>

            <div className="grid grid-cols-2 gap-3 pt-2">
              <button
                type="button"
                disabled={busyKey === 'settle'}
                onClick={() => setSettleModal(null)}
                className="min-h-[44px] rounded-xl bg-[#F2F3F7] hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyKey === 'settle'}
                onClick={handleConfirmSettlement}
                className={`min-h-[44px] rounded-xl text-white text-xs font-semibold cursor-pointer ${
                  settleModal.winningTeam
                    ? 'bg-[#2563EB] hover:bg-[#1D4ED8]'
                    : settleModal.outcome === 'PASS'
                      ? 'bg-emerald-600 hover:bg-emerald-700'
                      : 'bg-red-600 hover:bg-red-700'
                }`}
              >
                {busyKey === 'settle' ? 'Settling...' : `Publish ${settleModal.displayLabel}`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
