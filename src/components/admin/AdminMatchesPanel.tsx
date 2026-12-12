import { useEffect, useState, type FormEvent } from 'react';
import {
  Plus,
  Pencil,
  Trash2,
  Lock,
  Unlock,
  Eye,
  EyeOff,
  SlidersHorizontal,
  CheckCircle2,
  AlertCircle,
  X,
} from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import type {
  CricketMatch,
  LeagueCategory,
  MatchFilterCategory,
  MatchStatus,
} from '../../types';

interface AdminMatchesPanelProps {
  matches: CricketMatch[];
  openCreateSignal?: number;
  onRefresh: () => void;
  onOpenMarketsForMatch: (matchId: string) => void;
}

const LEAGUE_CATEGORIES: LeagueCategory[] = [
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

export function AdminMatchesPanel({
  matches,
  openCreateSignal = 0,
  onRefresh,
  onOpenMarketsForMatch,
}: AdminMatchesPanelProps) {
  const [showForm, setShowForm] = useState(openCreateSignal > 0);
  const [editingMatch, setEditingMatch] = useState<CricketMatch | null>(null);
  const [lastCreatedMatchId, setLastCreatedMatchId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [team1Name, setTeam1Name] = useState('');
  const [team2Name, setTeam2Name] = useState('');
  const [seriesName, setSeriesName] = useState('International T20 Series');
  const [leagueCategory, setLeagueCategory] = useState<LeagueCategory>('International Cricket');
  const [filterCategory, setFilterCategory] = useState<MatchFilterCategory>('In-Play');
  const [format, setFormat] = useState<'T20' | 'ODI' | 'TEST'>('T20');
  const [status, setStatus] = useState<MatchStatus>('LIVE');
  const [currentScore, setCurrentScore] = useState('0');
  const [wickets, setWickets] = useState('0');
  const [currentOver, setCurrentOver] = useState('0.0');
  const [currentInnings, setCurrentInnings] = useState<1 | 2>(1);
  const [matchResult, setMatchResult] = useState('');

  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (openCreateSignal > 0) {
      openCreateForm();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, [openCreateSignal]);

  function openCreateForm() {
    setEditingMatch(null);
    setTeam1Name('');
    setTeam2Name('');
    setSeriesName('International T20 Series');
    setLeagueCategory('International Cricket');
    setFilterCategory('In-Play');
    setFormat('T20');
    setStatus('LIVE');
    setCurrentScore('0');
    setWickets('0');
    setCurrentOver('0.0');
    setCurrentInnings(1);
    setMatchResult('');
    setError('');
    setShowForm(true);
  }

  function openEditForm(m: CricketMatch) {
    setEditingMatch(m);
    setTeam1Name(m.team1Name);
    setTeam2Name(m.team2Name);
    setSeriesName(m.seriesName);
    setLeagueCategory(m.leagueCategory || 'International Cricket');
    setFilterCategory(m.filterCategory || 'In-Play');
    setFormat(m.format);
    setStatus(m.status);
    setCurrentScore(String(m.currentScore));
    setWickets(String(m.wickets));
    setCurrentOver(m.currentOver);
    setCurrentInnings(m.currentInnings === 2 ? 2 : 1);
    setMatchResult(m.matchResult);
    setError('');
    setShowForm(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function handleSaveMatch(e: FormEvent) {
    e.preventDefault();
    setError('');
    setFeedback('');
    setLastCreatedMatchId(null);
    if (team1Name.trim().length < 2 || team2Name.trim().length < 2) {
      setError('Enter valid names for both Team 1 and Team 2.');
      return;
    }
    if (team1Name.trim().toLowerCase() === team2Name.trim().toLowerCase()) {
      setError('Team 1 and Team 2 names must be different.');
      return;
    }
    setBusy(true);
    try {
      if (editingMatch) {
        await api.adminUpdateMatch(editingMatch.id, {
          team1Name: team1Name.trim(),
          team1Logo: '',
          team2Name: team2Name.trim(),
          team2Logo: '',
          seriesName: seriesName.trim(),
          leagueCategory,
          filterCategory,
          format,
          status,
          currentScore: Number(currentScore),
          wickets: Number(wickets),
          currentOver: currentOver.trim(),
          currentInnings,
          matchResult: matchResult.trim(),
        });
        setFeedback(`Updated match: ${team1Name.trim()} vs ${team2Name.trim()}.`);
      } else {
        const res = await api.adminCreateMatch({
          team1Name: team1Name.trim(),
          team1Logo: '',
          team2Name: team2Name.trim(),
          team2Logo: '',
          seriesName: seriesName.trim(),
          leagueCategory,
          filterCategory,
          format,
          status,
          currentScore: Number(currentScore) || 0,
          wickets: Number(wickets) || 0,
          currentOver: currentOver.trim() || '0.0',
          matchResult: matchResult.trim(),
        });
        setLastCreatedMatchId(res.match.id);
        setFeedback(
          `Match added: ${res.match.team1Name} vs ${res.match.team2Name} — live now for users with Back/Lay Winner, Toss, and 1st & 2nd Innings Fancy markets.`
        );
      }
      setShowForm(false);
      onRefresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to save cricket match.');
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleActive(m: CricketMatch) {
    setFeedback('');
    setError('');
    try {
      await api.adminUpdateMatch(m.id, { isActive: !m.isActive });
      setFeedback(
        `${m.team1Name} vs ${m.team2Name} ${!m.isActive ? 'activated' : 'deactivated'}.`
      );
      onRefresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Update failed.');
    }
  }

  async function handleToggleLockAll(m: CricketMatch) {
    setFeedback('');
    setError('');
    try {
      await api.adminUpdateMatch(m.id, { allMarketsLocked: !m.allMarketsLocked });
      setFeedback(
        `All markets for ${m.team1Name} vs ${m.team2Name} ${
          !m.allMarketsLocked ? 'locked' : 'unlocked'
        }.`
      );
      onRefresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Update failed.');
    }
  }

  async function handleDeleteMatch(matchId: string) {
    setFeedback('');
    setError('');
    try {
      await api.adminDeleteMatch(matchId);
      setConfirmDeleteId(null);
      setFeedback('Match removed and any pending bets refunded atomically.');
      onRefresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to delete match.');
    }
  }

  return (
    <div className="space-y-5">
      <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900">Manage Cricket Matches</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Add, edit, categorize by league, lock markets, or remove fixtures. New matches auto-create Fixed &amp; Over Fancy markets.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreateForm}
          className="min-h-[42px] px-4 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white text-xs font-semibold inline-flex items-center gap-2 self-start cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Add New Match</span>
        </button>
      </div>

      {feedback && (
        <div
          role="status"
          className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 flex flex-wrap items-center justify-between gap-3 text-sm text-emerald-800"
        >
          <span className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{feedback}</span>
          </span>
          {lastCreatedMatchId && (
            <button
              type="button"
              onClick={() => onOpenMarketsForMatch(lastCreatedMatchId)}
              className="min-h-[36px] px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
            >
              Configure Odds &amp; Sessions
            </button>
          )}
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

      {showForm && (
        <form
          onSubmit={handleSaveMatch}
          className="rounded-xl bg-white border-2 border-[#F97316]/40 p-5 space-y-4 shadow-xs"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-bold text-slate-900">
              {editingMatch
                ? `Edit Match · ${editingMatch.team1Name} vs ${editingMatch.team2Name}`
                : 'Add New Cricket Match'}
            </h2>
            <button
              type="button"
              aria-label="Close match form"
              onClick={() => setShowForm(false)}
              className="min-w-[38px] min-h-[38px] rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-500 hover:text-slate-900 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label htmlFor="m-t1-name" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Team 1 Name
              </label>
              <input
                id="m-t1-name"
                type="text"
                value={team1Name}
                onChange={(e) => setTeam1Name(e.target.value)}
                placeholder="e.g. India"
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F8FAFC] border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-[#2563EB] focus:bg-white"
              />
            </div>

            <div>
              <label htmlFor="m-t2-name" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Team 2 Name
              </label>
              <input
                id="m-t2-name"
                type="text"
                value={team2Name}
                onChange={(e) => setTeam2Name(e.target.value)}
                placeholder="e.g. Australia"
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F8FAFC] border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-[#2563EB] focus:bg-white"
              />
            </div>

            <div>
              <label htmlFor="m-league" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Cricket League Section
              </label>
              <select
                id="m-league"
                value={leagueCategory}
                onChange={(e) => setLeagueCategory(e.target.value as LeagueCategory)}
                className="w-full min-h-[44px] px-3 rounded-xl bg-[#F8FAFC] border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-[#2563EB]"
              >
                {LEAGUE_CATEGORIES.map((lc) => (
                  <option key={lc} value={lc}>
                    {lc}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="m-filter" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Exchange Filter Category
              </label>
              <select
                id="m-filter"
                value={filterCategory}
                onChange={(e) => setFilterCategory(e.target.value as MatchFilterCategory)}
                className="w-full min-h-[44px] px-3 rounded-xl bg-[#F8FAFC] border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-[#2563EB]"
              >
                {FILTER_CATEGORIES.map((fc) => (
                  <option key={fc} value={fc}>
                    {fc}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="m-series" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Series / Tournament Name
              </label>
              <input
                id="m-series"
                type="text"
                value={seriesName}
                onChange={(e) => setSeriesName(e.target.value)}
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F8FAFC] border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-[#2563EB] focus:bg-white"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="m-format" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Format
                </label>
                <select
                  id="m-format"
                  value={format}
                  onChange={(e) => setFormat(e.target.value as 'T20' | 'ODI' | 'TEST')}
                  className="w-full min-h-[44px] px-3 rounded-xl bg-[#F8FAFC] border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-[#2563EB]"
                >
                  <option value="T20">T20</option>
                  <option value="ODI">ODI</option>
                  <option value="TEST">TEST</option>
                </select>
              </div>
              <div>
                <label htmlFor="m-status" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Match Status
                </label>
                <select
                  id="m-status"
                  value={status}
                  onChange={(e) => setStatus(e.target.value as MatchStatus)}
                  className="w-full min-h-[44px] px-3 rounded-xl bg-[#F8FAFC] border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-[#2563EB]"
                >
                  <option value="LIVE">LIVE</option>
                  <option value="UPCOMING">UPCOMING</option>
                  <option value="COMPLETED">COMPLETED</option>
                </select>
              </div>
            </div>

            {(editingMatch || status === 'LIVE') && (
              <div className="md:col-span-2 grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
                <div>
                  <label htmlFor="m-score" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Current Score
                  </label>
                  <input
                    id="m-score"
                    type="number"
                    min={0}
                    max={999}
                    value={currentScore}
                    onChange={(e) => setCurrentScore(e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-xl bg-[#F8FAFC] border border-slate-300 text-slate-900 font-mono text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="m-wkts" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Wickets (0-10)
                  </label>
                  <input
                    id="m-wkts"
                    type="number"
                    min={0}
                    max={10}
                    value={wickets}
                    onChange={(e) => setWickets(e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-xl bg-[#F8FAFC] border border-slate-300 text-slate-900 font-mono text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="m-over" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Current Over
                  </label>
                  <input
                    id="m-over"
                    type="text"
                    value={currentOver}
                    onChange={(e) => setCurrentOver(e.target.value)}
                    placeholder="10.2"
                    className="w-full min-h-[44px] px-3 rounded-xl bg-[#F8FAFC] border border-slate-300 text-slate-900 font-mono text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="m-innings" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Active Innings
                  </label>
                  <select
                    id="m-innings"
                    value={currentInnings}
                    onChange={(e) => setCurrentInnings(Number(e.target.value) === 2 ? 2 : 1)}
                    className="w-full min-h-[44px] px-3 rounded-xl bg-[#F8FAFC] border border-slate-300 text-slate-900 text-sm"
                  >
                    <option value={1}>1st Innings</option>
                    <option value={2}>2nd Innings</option>
                  </select>
                </div>
              </div>
            )}

            <div className="md:col-span-2">
              <label htmlFor="m-result" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Match Result (Optional, for completed fixtures)
              </label>
              <input
                id="m-result"
                type="text"
                value={matchResult}
                onChange={(e) => setMatchResult(e.target.value)}
                placeholder="e.g. India won by 6 wickets"
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F8FAFC] border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-[#2563EB] focus:bg-white"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="min-h-[42px] px-4 rounded-xl bg-[#F2F3F7] hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="min-h-[42px] px-5 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white text-xs font-semibold cursor-pointer"
            >
              {busy ? 'Saving...' : editingMatch ? 'Save Match Changes' : 'Create Cricket Match'}
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-3.5">
        {matches.map((m) => (
          <article
            key={m.id}
            className="rounded-xl bg-white border border-slate-200 p-4 sm:p-5 flex flex-col justify-between gap-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold text-[#2563EB]">
                  {m.leagueCategory || 'International Cricket'} · {m.filterCategory || 'In-Play'}
                </p>
                <h3 className="font-display text-base font-bold text-slate-900 truncate mt-0.5">
                  {m.team1Name} vs {m.team2Name}
                </h3>
                <p className="text-xs text-slate-500 truncate mt-0.5">
                  {m.seriesName} · {m.format} ·{' '}
                  <span
                    className={
                      m.status === 'LIVE' ? 'text-emerald-600 font-bold' : 'text-slate-700 font-semibold'
                    }
                  >
                    {m.status}
                  </span>
                  {!m.isActive && ' · Hidden'}
                </p>
              </div>
              <div className="text-right shrink-0">
                <p className="font-mono text-sm font-bold text-slate-900 tabular-nums">
                  {m.currentScore}/{m.wickets}
                </p>
                <p className="font-mono text-[11px] text-slate-500 tabular-nums">
                  {m.currentOver} ov
                </p>
              </div>
            </div>

            {m.matchResult && (
              <p className="text-xs font-medium text-[#EA580C]">{m.matchResult}</p>
            )}

            <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => onOpenMarketsForMatch(m.id)}
                className="min-h-[38px] px-3.5 rounded-lg bg-[#F97316] hover:bg-[#EA580C] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>Odds, Innings &amp; Settlement</span>
              </button>

              <button
                type="button"
                onClick={() => openEditForm(m)}
                aria-label={`Edit ${m.team1Name} vs ${m.team2Name}`}
                className="min-h-[38px] px-3 rounded-lg bg-[#F8FAFC] hover:bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>Edit</span>
              </button>

              <button
                type="button"
                onClick={() => handleToggleLockAll(m)}
                className={`min-h-[38px] px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                  m.allMarketsLocked
                    ? 'bg-orange-50 border-orange-300 text-[#EA580C]'
                    : 'bg-[#F8FAFC] border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                {m.allMarketsLocked ? (
                  <Unlock className="w-3.5 h-3.5" />
                ) : (
                  <Lock className="w-3.5 h-3.5" />
                )}
                <span>{m.allMarketsLocked ? 'Unlock All' : 'Lock All'}</span>
              </button>

              <button
                type="button"
                onClick={() => handleToggleActive(m)}
                className="min-h-[38px] px-3 rounded-lg bg-[#F8FAFC] hover:bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
              >
                {m.isActive ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                <span>{m.isActive ? 'Hide' : 'Show'}</span>
              </button>

              {confirmDeleteId === m.id ? (
                <div className="flex items-center gap-1.5 ml-auto">
                  <button
                    type="button"
                    onClick={() => handleDeleteMatch(m.id)}
                    className="min-h-[38px] px-3 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer"
                  >
                    Confirm Delete
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(null)}
                    className="min-h-[38px] px-2.5 rounded-lg bg-slate-100 text-xs font-medium text-slate-600 cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteId(m.id)}
                  aria-label={`Delete ${m.team1Name} vs ${m.team2Name}`}
                  className="min-h-[38px] px-3 rounded-lg bg-red-50 hover:bg-red-100 border border-red-200 text-xs font-semibold text-red-700 inline-flex items-center gap-1 ml-auto cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete</span>
                </button>
              )}
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
