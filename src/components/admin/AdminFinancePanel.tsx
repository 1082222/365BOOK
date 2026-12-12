import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Search,
  PlusCircle,
  MinusCircle,
  CheckCircle2,
  XCircle,
  AlertCircle,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';
import { api, ApiError, formatAmount } from '../../lib/api';
import type { UserProfile, WalletTransaction, WithdrawalRequest } from '../../types';

interface AdminFinancePanelProps {
  mode: 'users' | 'wallet' | 'withdrawals' | 'transactions';
  users: UserProfile[];
  withdrawals: WithdrawalRequest[];
  minWithdrawalAmount?: number;
  transactions: WalletTransaction[];
  onRefresh: () => void;
}

export function AdminFinancePanel({
  mode,
  users,
  withdrawals,
  minWithdrawalAmount = 100,
  transactions,
  onRefresh,
}: AdminFinancePanelProps) {
  const [search, setSearch] = useState('');
  const [selectedUserId, setSelectedUserId] = useState(users[0]?.id || '');
  const [walletOp, setWalletOp] = useState<'CREDIT' | 'DEDUCT'>('CREDIT');
  const [walletAmount, setWalletAmount] = useState('');
  const [walletRemarks, setWalletRemarks] = useState('');

  const [minLimitInput, setMinLimitInput] = useState(String(minWithdrawalAmount));
  const [savingMinLimit, setSavingMinLimit] = useState(false);

  const [wdRemarkMap, setWdRemarkMap] = useState<Record<string, string>>({});
  const [wdRefMap, setWdRefMap] = useState<Record<string, string>>({});
  const [txFilter, setTxFilter] = useState<'ALL' | 'DEPOSIT' | 'WITHDRAWAL' | 'BET'>('ALL');

  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    setMinLimitInput(String(minWithdrawalAmount));
  }, [minWithdrawalAmount]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        u.fullName.toLowerCase().includes(q) ||
        (u.mobileNumber || '').includes(q) ||
        u.loginId.toLowerCase().includes(q)
    );
  }, [users, search]);

  const activeUser = users.find((u) => u.id === selectedUserId) || users[0] || null;

  const filteredTransactions = useMemo(() => {
    const q = search.trim().toLowerCase();
    return transactions.filter((t) => {
      if (txFilter === 'DEPOSIT' && t.type !== 'ADMIN_CREDIT' && t.type !== 'ADMIN_DEBIT')
        return false;
      if (
        txFilter === 'WITHDRAWAL' &&
        t.type !== 'WITHDRAWAL_HOLD' &&
        t.type !== 'WITHDRAWAL_APPROVED' &&
        t.type !== 'WITHDRAWAL_REFUND'
      ) {
        return false;
      }
      if (
        txFilter === 'BET' &&
        t.type !== 'BET_STAKE' &&
        t.type !== 'BET_WIN' &&
        t.type !== 'BET_REFUND'
      ) {
        return false;
      }
      if (!q) return true;
      return (
        t.transactionId.toLowerCase().includes(q) ||
        t.userFullName.toLowerCase().includes(q) ||
        t.remarks.toLowerCase().includes(q)
      );
    });
  }, [transactions, txFilter, search]);

  async function handleWalletSubmit(e: FormEvent) {
    e.preventDefault();
    if (!activeUser) return;
    setError('');
    setFeedback('');
    const amt = Number(walletAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setError('Enter a valid positive amount.');
      return;
    }
    if (walletRemarks.trim().length < 3) {
      setError('Enter transaction remarks (minimum 3 characters).');
      return;
    }
    setBusy(true);
    try {
      const res = await api.adminAdjustWallet(activeUser.id, walletOp, amt, walletRemarks.trim());
      setFeedback(
        `${walletOp === 'CREDIT' ? 'Credited' : 'Deducted'} ${formatAmount(amt)} PTS for ${activeUser.fullName} · TXN ${res.transaction.transactionId}`
      );
      setWalletAmount('');
      setWalletRemarks('');
      onRefresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Wallet operation failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleKycChange(userId: string, kycStatus: UserProfile['kycStatus']) {
    setError('');
    setFeedback('');
    try {
      await api.adminUpdateUserStatus(userId, { kycStatus });
      setFeedback(`Updated KYC status to ${kycStatus}.`);
      onRefresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to update KYC status.');
    }
  }

  async function handleToggleUserActive(u: UserProfile) {
    setError('');
    setFeedback('');
    try {
      await api.adminUpdateUserStatus(u.id, { isActive: !u.isActive });
      setFeedback(`${u.fullName} ${!u.isActive ? 'activated' : 'suspended'}.`);
      onRefresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to update account status.');
    }
  }

  async function handleSaveMinWithdrawal(e: FormEvent) {
    e.preventDefault();
    setError('');
    setFeedback('');
    const num = Number(minLimitInput);
    if (!Number.isFinite(num) || num < 10 || num > 1000000) {
      setError('Minimum withdrawal amount must be between 10 and 1,000,000.');
      return;
    }
    setSavingMinLimit(true);
    try {
      const res = await api.adminUpdateMinWithdrawal(num);
      setFeedback(
        `Minimum withdrawal amount updated to ${formatAmount(res.minWithdrawalAmount)} PTS.`
      );
      onRefresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to update minimum withdrawal amount.');
    } finally {
      setSavingMinLimit(false);
    }
  }

  async function handleWithdrawalDecision(wd: WithdrawalRequest, decision: 'APPROVE' | 'REJECT') {
    setError('');
    setFeedback('');
    setBusy(true);
    try {
      const remarks =
        wdRemarkMap[wd.id]?.trim() ||
        (decision === 'APPROVE' ? 'Payment verified and settled' : 'Declined by Admin');
      const refNum = wdRefMap[wd.id]?.trim() || wd.paymentReferenceNumber;
      await api.adminDecideWithdrawal(wd.id, decision, remarks, refNum);
      setFeedback(
        decision === 'APPROVE'
          ? `Approved withdrawal ${wd.transactionId} (${formatAmount(wd.amount)} PTS) · Ref ${refNum}.`
          : `Rejected withdrawal ${wd.transactionId}. Full amount refunded to user wallet.`
      );
      onRefresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to process withdrawal.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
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

      {mode === 'users' && (
        <div className="space-y-4">
          <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h1 className="font-display text-xl font-bold text-slate-900">Manage Users</h1>
              <p className="text-xs text-slate-500 mt-0.5">
                Authorized Admin View · Private phone numbers, KYC approval, and account status
              </p>
            </div>
            <div className="relative w-full sm:w-72">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search name or mobile..."
                className="w-full min-h-[42px] pl-10 pr-4 rounded-xl bg-[#F8FAFC] border border-slate-300 text-sm text-slate-900"
              />
            </div>
          </div>

          <div className="rounded-xl bg-white border border-slate-200 overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-[#F8FAFC] text-[11px] font-semibold text-slate-500">
                  <th className="py-3 px-4">Player</th>
                  <th className="py-3 px-4">Private Mobile</th>
                  <th className="py-3 px-4 text-right">Wallet Balance</th>
                  <th className="py-3 px-4">KYC Status</th>
                  <th className="py-3 px-4 text-right">Access</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredUsers.map((u) => (
                  <tr key={u.id} className="hover:bg-slate-50">
                    <td className="py-3.5 px-4">
                      <p className="font-semibold text-slate-900">{u.fullName}</p>
                      <p className="text-xs text-slate-500">{u.jurisdiction}</p>
                    </td>
                    <td className="py-3.5 px-4 font-mono text-xs text-slate-700 whitespace-nowrap">
                      {u.countryCode} {u.mobileNumber}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono font-bold text-[#1D4ED8] tabular-nums whitespace-nowrap">
                      {formatAmount(u.walletBalance)}
                    </td>
                    <td className="py-3.5 px-4">
                      <select
                        aria-label={`KYC status for ${u.fullName}`}
                        value={u.kycStatus}
                        onChange={(e) =>
                          handleKycChange(u.id, e.target.value as UserProfile['kycStatus'])
                        }
                        className="min-h-[36px] px-2.5 rounded-lg bg-[#F8FAFC] border border-slate-300 text-xs text-slate-900"
                      >
                        <option value="UNVERIFIED">UNVERIFIED</option>
                        <option value="PENDING">PENDING</option>
                        <option value="VERIFIED">VERIFIED</option>
                      </select>
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => handleToggleUserActive(u)}
                        className={`min-h-[36px] px-3 rounded-lg border text-xs font-semibold cursor-pointer ${
                          u.isActive
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                            : 'bg-red-50 border-red-200 text-red-700'
                        }`}
                      >
                        {u.isActive ? 'Active' : 'Suspended'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {mode === 'wallet' && (
        <div className="space-y-4">
          <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5">
            <h1 className="font-display text-xl font-bold text-slate-900">
              Admin Wallet Management
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Search players, view balances, and authorize wallet credits or deductions with transaction remarks.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* User Selector List */}
            <div className="lg:col-span-5 rounded-xl bg-white border border-slate-200 p-4 space-y-3">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search player name or mobile..."
                  className="w-full min-h-[42px] pl-10 pr-3 rounded-xl bg-[#F8FAFC] border border-slate-300 text-sm text-slate-900"
                />
              </div>

              <div className="divide-y divide-slate-100 max-h-[380px] overflow-y-auto">
                {filteredUsers.map((u) => (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => setSelectedUserId(u.id)}
                    className={`w-full py-3 px-3 text-left flex items-center justify-between gap-2 rounded-xl transition-colors cursor-pointer ${
                      activeUser?.id === u.id
                        ? 'bg-orange-50 border border-orange-300'
                        : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 truncate">{u.fullName}</p>
                      <p className="font-mono text-[11px] text-slate-500">
                        {u.countryCode} {u.mobileNumber}
                      </p>
                    </div>
                    <span className="font-mono text-sm font-bold text-[#1D4ED8] tabular-nums shrink-0">
                      {formatAmount(u.walletBalance)}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {/* Credit / Deduct Form */}
            <form
              onSubmit={handleWalletSubmit}
              className="lg:col-span-7 rounded-xl bg-white border border-slate-200 p-5 space-y-4"
            >
              {activeUser ? (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-100">
                    <div>
                      <h2 className="font-display text-lg font-bold text-slate-900">
                        {activeUser.fullName}
                      </h2>
                      <p className="font-mono text-xs text-slate-500">
                        {activeUser.countryCode} {activeUser.mobileNumber} · Deposits{' '}
                        {formatAmount(activeUser.totalDeposits)} · Withdrawals{' '}
                        {formatAmount(activeUser.totalWithdrawals)}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-xs text-slate-500">Current Balance</p>
                      <p className="font-mono text-2xl font-bold text-[#1D4ED8] tabular-nums">
                        {formatAmount(activeUser.walletBalance)} PTS
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setWalletOp('CREDIT')}
                      className={`min-h-[44px] rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer ${
                        walletOp === 'CREDIT'
                          ? 'bg-emerald-50 border-emerald-500 text-emerald-700'
                          : 'bg-[#F8FAFC] border-slate-300 text-slate-600'
                      }`}
                    >
                      <PlusCircle className="w-4 h-4" />
                      <span>Add Wallet Balance</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setWalletOp('DEDUCT')}
                      className={`min-h-[44px] rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer ${
                        walletOp === 'DEDUCT'
                          ? 'bg-red-50 border-red-500 text-red-700'
                          : 'bg-[#F8FAFC] border-slate-300 text-slate-600'
                      }`}
                    >
                      <MinusCircle className="w-4 h-4" />
                      <span>Deduct Wallet Balance</span>
                    </button>
                  </div>

                  <div>
                    <label htmlFor="adm-w-amt" className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Amount
                    </label>
                    <input
                      id="adm-w-amt"
                      type="number"
                      min={1}
                      step="0.01"
                      value={walletAmount}
                      onChange={(e) => setWalletAmount(e.target.value)}
                      placeholder="Enter amount to credit or deduct"
                      className="w-full min-h-[44px] px-4 rounded-xl bg-[#F8FAFC] border border-slate-300 text-slate-900 font-mono text-base"
                    />
                  </div>

                  <div>
                    <label htmlFor="adm-w-rem" className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Authorization Remarks (Recorded in Ledger)
                    </label>
                    <input
                      id="adm-w-rem"
                      type="text"
                      value={walletRemarks}
                      onChange={(e) => setWalletRemarks(e.target.value)}
                      placeholder="e.g. Verified UPI Deposit Ref #88412"
                      className="w-full min-h-[44px] px-4 rounded-xl bg-[#F8FAFC] border border-slate-300 text-slate-900 text-sm"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={busy}
                    className={`w-full min-h-[46px] rounded-xl text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer ${
                      walletOp === 'CREDIT'
                        ? 'bg-[#F97316] hover:bg-[#EA580C]'
                        : 'bg-red-600 hover:bg-red-700'
                    }`}
                  >
                    <ShieldCheck className="w-4 h-4" />
                    <span>
                      {busy
                        ? 'Processing...'
                        : walletOp === 'CREDIT'
                          ? 'Authorize & Credit Wallet'
                          : 'Authorize & Deduct Balance'}
                    </span>
                  </button>
                </>
              ) : (
                <p className="text-sm text-slate-500">No player accounts registered yet.</p>
              )}
            </form>
          </div>
        </div>
      )}

      {mode === 'withdrawals' && (
        <div className="space-y-4">
          <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div>
              <h1 className="font-display text-xl font-bold text-slate-900">Withdrawal Requests</h1>
              <p className="text-xs text-slate-500 mt-0.5">
                Review full UPI &amp; Bank details, approve verified payouts, or reject to refund automatically.
              </p>
            </div>

            <form
              onSubmit={handleSaveMinWithdrawal}
              className="flex flex-wrap items-end gap-2 p-3 rounded-xl bg-[#F8FAFC] border border-slate-200"
            >
              <div>
                <label
                  htmlFor="admin-min-withdrawal"
                  className="block text-[11px] font-semibold text-slate-600 mb-1"
                >
                  Minimum Withdrawal Amount (PTS)
                </label>
                <input
                  id="admin-min-withdrawal"
                  type="number"
                  min={10}
                  max={1000000}
                  step={10}
                  value={minLimitInput}
                  onChange={(e) => setMinLimitInput(e.target.value)}
                  className="w-36 min-h-[38px] px-3 rounded-lg bg-white border border-slate-300 font-mono text-sm font-semibold text-slate-900"
                />
              </div>
              <button
                type="submit"
                disabled={savingMinLimit}
                className="min-h-[38px] px-4 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>{savingMinLimit ? 'Saving...' : 'Update Limit'}</span>
              </button>
            </form>
          </div>

          {withdrawals.length === 0 ? (
            <div className="rounded-xl bg-white border border-slate-200 p-10 text-center text-sm text-slate-500">
              No withdrawal requests yet.
            </div>
          ) : (
            <div className="space-y-3.5">
              {withdrawals.map((wd) => (
                <div
                  key={wd.id}
                  className="rounded-xl bg-white border border-slate-200 p-5 space-y-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1.5 min-w-0 flex-1">
                      <p className="font-display text-base font-bold text-slate-900">
                        {wd.userFullName}{' '}
                        <span className="font-mono text-xs font-normal text-slate-500">
                          · {wd.userMobile}
                        </span>
                      </p>
                      <p className="font-mono text-[11px] text-slate-500">
                        Transaction ID: <span className="font-semibold text-slate-800">{wd.transactionId}</span> · Ref{' '}
                        {wd.paymentReferenceNumber}
                      </p>

                      {/* Admin-only Full Payment Details (UPI or Bank Account) */}
                      {wd.payoutMethod === 'BANK' ? (
                        <div className="mt-2 p-3 rounded-xl bg-[#F8FAFC] border border-slate-200 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 text-xs">
                          <div>
                            <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                              Payment Method
                            </p>
                            <p className="font-bold text-[#1D4ED8] mt-0.5">Bank Account</p>
                          </div>
                          <div>
                            <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                              Account Holder
                            </p>
                            <p className="font-semibold text-slate-900 mt-0.5">
                              {wd.accountHolderName || '—'}
                            </p>
                          </div>
                          <div>
                            <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                              Bank &amp; IFSC Code
                            </p>
                            <p className="font-semibold text-slate-900 mt-0.5">
                              {wd.bankName || '—'}{' '}
                              {wd.ifscCode && (
                                <span className="font-mono text-slate-600">· {wd.ifscCode}</span>
                              )}
                            </p>
                          </div>
                          <div>
                            <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                              Account Number
                            </p>
                            <p className="font-mono font-bold text-slate-900 mt-0.5">
                              {wd.accountNumber || wd.payoutDetails}
                            </p>
                          </div>
                        </div>
                      ) : (
                        <div className="mt-2 p-3 rounded-xl bg-[#F8FAFC] border border-slate-200 flex flex-wrap items-center gap-x-6 gap-y-1 text-xs">
                          <div>
                            <span className="text-slate-500">Payment Method: </span>
                            <span className="font-bold text-[#1D4ED8]">UPI</span>
                          </div>
                          <div>
                            <span className="text-slate-500">UPI ID / Number: </span>
                            <span className="font-mono font-bold text-slate-900">
                              {wd.upiId || wd.payoutDetails}
                            </span>
                          </div>
                        </div>
                      )}
                    </div>
                    <div className="text-right shrink-0">
                      <p className="font-mono text-2xl font-bold text-[#1D4ED8] tabular-nums">
                        {formatAmount(wd.amount)} PTS
                      </p>
                      <span
                        className={`text-xs font-bold ${
                          wd.status === 'APPROVED'
                            ? 'text-emerald-600'
                            : wd.status === 'REJECTED'
                              ? 'text-red-600'
                              : 'text-[#EA580C]'
                        }`}
                      >
                        {wd.status === 'APPROVED' ? 'SUCCESSFUL' : wd.status}
                      </span>
                    </div>
                  </div>

                  {wd.status === 'PENDING' ? (
                    <div className="grid grid-cols-1 md:grid-cols-12 gap-3 pt-3 border-t border-slate-100 items-end">
                      <div className="md:col-span-4">
                        <label
                          htmlFor={`ref-${wd.id}`}
                          className="block text-[11px] font-semibold text-slate-600 mb-1"
                        >
                          Payment Reference Number
                        </label>
                        <input
                          id={`ref-${wd.id}`}
                          type="text"
                          value={wdRefMap[wd.id] ?? wd.paymentReferenceNumber}
                          onChange={(e) =>
                            setWdRefMap((prev) => ({ ...prev, [wd.id]: e.target.value }))
                          }
                          className="w-full min-h-[40px] px-3 rounded-xl bg-[#F8FAFC] border border-slate-300 text-slate-900 font-mono text-xs"
                        />
                      </div>
                      <div className="md:col-span-4">
                        <label
                          htmlFor={`rem-${wd.id}`}
                          className="block text-[11px] font-semibold text-slate-600 mb-1"
                        >
                          Admin Remarks
                        </label>
                        <input
                          id={`rem-${wd.id}`}
                          type="text"
                          value={wdRemarkMap[wd.id] ?? ''}
                          onChange={(e) =>
                            setWdRemarkMap((prev) => ({ ...prev, [wd.id]: e.target.value }))
                          }
                          placeholder="e.g. UTR verified & released"
                          className="w-full min-h-[40px] px-3 rounded-xl bg-[#F8FAFC] border border-slate-300 text-slate-900 text-xs"
                        />
                      </div>
                      <div className="md:col-span-4 flex gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleWithdrawalDecision(wd, 'APPROVE')}
                          aria-label={`Approve withdrawal ${wd.transactionId}`}
                          className="flex-1 min-h-[40px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Approve</span>
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleWithdrawalDecision(wd, 'REJECT')}
                          aria-label={`Reject withdrawal ${wd.transactionId}`}
                          className="flex-1 min-h-[40px] rounded-xl bg-red-50 hover:bg-red-100 border border-red-200 text-red-700 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>Reject</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500 pt-2 border-t border-slate-100">
                      Remarks: {wd.adminRemarks}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {mode === 'transactions' && (
        <div className="space-y-4">
          <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h1 className="font-display text-xl font-bold text-slate-900">
                Transaction History
              </h1>
              <p className="text-xs text-slate-500 mt-0.5">
                Complete deposit, withdrawal, bet stake, and automatic settlement ledger
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex p-1 rounded-xl bg-[#F2F3F7] border border-slate-200">
                {(['ALL', 'DEPOSIT', 'WITHDRAWAL', 'BET'] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setTxFilter(f)}
                    className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold cursor-pointer ${
                      txFilter === f
                        ? 'bg-[#F97316] text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {f === 'ALL' ? 'All' : f}
                  </button>
                ))}
              </div>
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search TXN or user..."
                className="min-h-[38px] px-3.5 rounded-xl bg-[#F8FAFC] border border-slate-300 text-xs text-slate-900"
              />
            </div>
          </div>

          <div className="rounded-xl bg-white border border-slate-200 overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-[#F8FAFC] text-[11px] font-semibold text-slate-500">
                  <th className="py-3 px-4">Transaction ID</th>
                  <th className="py-3 px-4">User</th>
                  <th className="py-3 px-4">Type &amp; Remarks</th>
                  <th className="py-3 px-4 text-right">Amount</th>
                  <th className="py-3 px-4 text-right">Balance After</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs sm:text-sm">
                {filteredTransactions.map((tx) => (
                  <tr key={tx.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4 font-mono text-xs text-slate-600 whitespace-nowrap">
                      {tx.transactionId}
                    </td>
                    <td className="py-3 px-4 font-semibold text-slate-900 whitespace-nowrap">
                      {tx.userFullName}
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-semibold text-slate-900">
                        {tx.type.replace(/_/g, ' ')}
                      </p>
                      <p className="text-xs text-slate-500">{tx.remarks}</p>
                    </td>
                    <td
                      className={`py-3 px-4 text-right font-mono font-bold tabular-nums whitespace-nowrap ${
                        tx.amount > 0
                          ? 'text-emerald-600'
                          : tx.amount < 0
                            ? 'text-red-600'
                            : 'text-slate-600'
                      }`}
                    >
                      {tx.amount > 0 ? `+${formatAmount(tx.amount)}` : formatAmount(tx.amount)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                      {formatAmount(tx.balanceAfter)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
