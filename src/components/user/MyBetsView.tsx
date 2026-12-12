import { useMemo, useState } from 'react';
import { Trophy, CheckCircle2, XCircle, Clock, RotateCcw } from 'lucide-react';
import { formatAmount } from '../../lib/api';
import type { BetRecord } from '../../types';

interface MyBetsViewProps {
  bets: BetRecord[];
  onBrowseMatches: () => void;
}

export function MyBetsView({ bets, onBrowseMatches }: MyBetsViewProps) {
  const [filter, setFilter] = useState<'ALL' | 'PENDING' | 'PASS' | 'FAIL'>('ALL');

  const filtered = useMemo(() => {
    if (filter === 'ALL') return bets;
    return bets.filter((b) => b.status === filter);
  }, [bets, filter]);

  const wonBets = useMemo(() => bets.filter((b) => b.status === 'PASS'), [bets]);
  const totalWonAmount = useMemo(
    () => wonBets.reduce((sum, b) => sum + b.payoutAmount, 0),
    [wonBets]
  );

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900">
            My Bets &amp; Winning History
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Accepted ratios remain locked to your original bet slip · Final results publish after Admin confirmation
          </p>
        </div>

        <div className="inline-flex p-1 rounded-xl bg-[#F2F3F7] border border-slate-200 self-start">
          {(['ALL', 'PENDING', 'PASS', 'FAIL'] as const).map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => setFilter(status)}
              className={`min-h-[38px] px-3.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                filter === status
                  ? 'bg-[#F97316] text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {status === 'ALL' ? 'All Bets' : status}
            </button>
          ))}
        </div>
      </div>

      {/* Winning History Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="rounded-xl bg-white border border-slate-200 p-4 flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-slate-500">Total Bets Placed</p>
            <p className="font-mono text-2xl font-bold text-slate-900 tabular-nums mt-1">
              {bets.length}
            </p>
          </div>
          <Clock className="w-5 h-5 text-slate-400" />
        </div>
        <div className="rounded-xl bg-white border border-slate-200 p-4 flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-slate-500">Settled Wins (PASS)</p>
            <p className="font-mono text-2xl font-bold text-emerald-600 tabular-nums mt-1">
              {wonBets.length}
            </p>
          </div>
          <CheckCircle2 className="w-5 h-5 text-emerald-600" />
        </div>
        <div className="rounded-xl bg-white border border-slate-200 p-4 flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-slate-500">Total Winning Payouts</p>
            <p className="font-mono text-2xl font-bold text-[#2563EB] tabular-nums mt-1">
              {formatAmount(totalWonAmount)}
            </p>
          </div>
          <Trophy className="w-5 h-5 text-[#F97316]" />
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-xl bg-white border border-slate-200 p-10 text-center space-y-3">
          <p className="text-sm text-slate-600">No betting records match this filter yet.</p>
          <button
            type="button"
            onClick={onBrowseMatches}
            className="min-h-[44px] px-5 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white text-sm font-semibold cursor-pointer"
          >
            Browse Cricket Matches
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
          {filtered.map((bet) => (
            <article
              key={bet.id}
              className="rounded-xl bg-white border border-slate-200 p-4 sm:p-5 space-y-3"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="font-display text-base font-bold text-slate-900">
                    {bet.matchName}
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {bet.marketName} · Session{' '}
                    <span className="font-mono font-semibold text-slate-800">
                      {bet.sessionSnapshot}
                    </span>
                  </p>
                </div>
                <span
                  className={`inline-flex items-center gap-1.5 text-xs font-bold shrink-0 ${
                    bet.status === 'PASS'
                      ? 'text-emerald-600'
                      : bet.status === 'FAIL'
                        ? 'text-red-600'
                        : bet.status === 'REFUNDED'
                          ? 'text-slate-600'
                          : 'text-[#EA580C]'
                  }`}
                >
                  {bet.status === 'PASS' && <CheckCircle2 className="w-4 h-4" />}
                  {bet.status === 'FAIL' && <XCircle className="w-4 h-4" />}
                  {bet.status === 'PENDING' && <Clock className="w-4 h-4" />}
                  {bet.status === 'REFUNDED' && <RotateCcw className="w-4 h-4" />}
                  <span>{bet.status}</span>
                </span>
              </div>

              <div className="grid grid-cols-4 gap-2 pt-3 border-t border-slate-100 text-xs">
                <div>
                  <p className="text-slate-500">Selection</p>
                  <p
                    className={`font-bold mt-0.5 ${
                      bet.selection === 'YES' || bet.selection === 'BACK'
                        ? 'text-[#1D4ED8]'
                        : 'text-[#BE185D]'
                    }`}
                  >
                    {bet.teamNameSnapshot
                      ? `${bet.teamNameSnapshot} · ${bet.selection}`
                      : bet.selection}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Stake</p>
                  <p className="font-mono font-semibold text-slate-900 tabular-nums mt-0.5">
                    {formatAmount(bet.stake)}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Ratio</p>
                  <p className="font-mono font-semibold text-[#EA580C] tabular-nums mt-0.5">
                    {bet.acceptedRatio.toFixed(2)}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-slate-500">
                    {bet.status === 'PASS' ? 'Paid Out' : 'Potential'}
                  </p>
                  <p
                    className={`font-mono font-bold tabular-nums mt-0.5 ${
                      bet.status === 'FAIL'
                        ? 'text-slate-400 line-through'
                        : 'text-emerald-600'
                    }`}
                  >
                    {formatAmount(bet.status === 'PASS' ? bet.payoutAmount : bet.potentialReturn)}
                  </p>
                </div>
              </div>

              <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500 font-mono">
                <span>TXN {bet.transactionId}</span>
                <span>{bet.marketCategory === 'OVER_FANCY' ? 'Fancy Market' : 'Fixed Market'}</span>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
