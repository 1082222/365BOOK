import { useState, type FormEvent } from 'react';
import {
  Wallet,
  ArrowDownToLine,
  ShieldCheck,
  XCircle,
  AlertCircle,
  Receipt,
  X,
} from 'lucide-react';
import { api, ApiError, formatAmount } from '../../lib/api';
import type {
  PayoutMethod,
  UserProfile,
  WalletTransaction,
  WithdrawalRequest,
} from '../../types';

interface WalletWithdrawalViewProps {
  initialSection: 'wallet' | 'withdraw';
  user: UserProfile;
  walletSummary: {
    availableBalance: number;
    totalDeposits: number;
    totalWithdrawals: number;
    totalWinnings: number;
    minWithdrawalAmount?: number;
  };
  transactions: WalletTransaction[];
  withdrawals: WithdrawalRequest[];
  onRefresh: () => void;
  onUserUpdate: (u: UserProfile) => void;
  onOpenSupportForDeposit: () => void;
}

function maskUpiPreview(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return 'Not entered';
  if (trimmed.includes('@')) {
    const [h, p] = trimmed.split('@');
    if (!h || !p) return '****';
    return `${h.slice(0, h.length <= 2 ? 1 : 2)}***@${p}`;
  }
  const digits = trimmed.replace(/[^\d]/g, '');
  if (digits.length >= 4) return `******${digits.slice(-4)}`;
  return '****';
}

function maskAccountPreview(raw: string): string {
  const digits = raw.replace(/\s+/g, '');
  if (digits.length <= 4) return '****';
  return `****${digits.slice(-4)}`;
}

function methodLabel(method: PayoutMethod): string {
  return method === 'BANK' ? 'Bank Account' : 'UPI';
}

export function WalletWithdrawalView({
  initialSection,
  user,
  walletSummary,
  transactions,
  withdrawals,
  onRefresh,
  onUserUpdate,
  onOpenSupportForDeposit,
}: WalletWithdrawalViewProps) {
  const minWithdrawal = walletSummary.minWithdrawalAmount || 100;
  const [tab, setTab] = useState<'wallet' | 'withdraw'>(initialSection);
  const [amountInput, setAmountInput] = useState('');
  const [payoutMethod, setPayoutMethod] = useState<PayoutMethod>('UPI');
  // Option A: UPI
  const [upiId, setUpiId] = useState('');
  // Option B: Bank Account
  const [accountHolderName, setAccountHolderName] = useState('');
  const [bankName, setBankName] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [ifscCode, setIfscCode] = useState('');

  const [error, setError] = useState('');
  const [phase, setPhase] = useState<'form' | 'processing' | 'result'>('form');
  const [latestWithdrawal, setLatestWithdrawal] = useState<WithdrawalRequest | null>(null);
  const [receiptModal, setReceiptModal] = useState<WithdrawalRequest | null>(null);
  const [showAddMoneyNotice, setShowAddMoneyNotice] = useState(false);

  async function handleWithdrawalSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    const amt = Number(amountInput);
    if (!Number.isFinite(amt) || amt < minWithdrawal) {
      setError(`Minimum withdrawal amount is ${formatAmount(minWithdrawal)}.`);
      return;
    }
    if (amt > walletSummary.availableBalance) {
      setError('Withdrawal amount exceeds your available wallet balance.');
      return;
    }

    if (payoutMethod === 'UPI') {
      const cleanUpi = upiId.trim();
      const isUpiId = /^[a-zA-Z0-9._-]{2,64}@[a-zA-Z0-9.-]{2,32}$/.test(cleanUpi);
      const digitsOnly = cleanUpi.replace(/[^\d]/g, '');
      const isUpiNumber =
        /^\d{10}$/.test(cleanUpi) ||
        (cleanUpi.replace(/[\s+-]/g, '') === digitsOnly && /^\d{10}$/.test(digitsOnly));
      if (!isUpiId && !isUpiNumber) {
        setError('Enter a valid UPI ID (example: name@okaxis) or 10-digit UPI mobile number.');
        return;
      }
    } else {
      const holder = accountHolderName.trim();
      const bank = bankName.trim();
      const acc = accountNumber.replace(/\s+/g, '');
      const ifsc = ifscCode.trim().toUpperCase();
      if (holder.length < 2) {
        setError('Enter the Account Holder Name.');
        return;
      }
      if (bank.length < 2) {
        setError('Enter the Bank Name.');
        return;
      }
      if (!/^\d{9,18}$/.test(acc)) {
        setError('Enter a valid Bank Account Number (9 to 18 digits).');
        return;
      }
      if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) {
        setError('Enter a valid 11-character IFSC Code (example: HDFC0001234).');
        return;
      }
    }

    setPhase('processing');
    try {
      const payload =
        payoutMethod === 'UPI'
          ? {
              amount: amt,
              payoutMethod: 'UPI' as const,
              upiId: upiId.trim(),
            }
          : {
              amount: amt,
              payoutMethod: 'BANK' as const,
              accountHolderName: accountHolderName.trim(),
              bankName: bankName.trim(),
              accountNumber: accountNumber.replace(/\s+/g, ''),
              ifscCode: ifscCode.trim().toUpperCase(),
            };

      const [res] = await Promise.all([
        api.submitWithdrawal(payload),
        new Promise((resolve) => setTimeout(resolve, 3000)),
      ]);
      onUserUpdate(res.user);
      setLatestWithdrawal(res.withdrawal);
      setPhase('result');
      setAmountInput('');
      setUpiId('');
      setAccountHolderName('');
      setBankName('');
      setAccountNumber('');
      setIfscCode('');
      onRefresh();
    } catch (err) {
      setPhase('form');
      setError(err instanceof ApiError ? err.message : 'Unable to process withdrawal request.');
    }
  }

  const maskedSummaryPreview =
    payoutMethod === 'UPI'
      ? maskUpiPreview(upiId)
      : bankName.trim() || accountNumber.trim() || ifscCode.trim()
        ? `${bankName.trim() || 'Bank'} · A/C ${maskAccountPreview(accountNumber)}${ifscCode.trim() ? ` · IFSC ${ifscCode.trim().toUpperCase()}` : ''}`
        : 'Enter bank account details above';

  return (
    <div className="space-y-4">
      {/* Header + Mode Switcher */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900">Wallet &amp; Withdrawals</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Transaction History · Admin-Controlled Credits &amp; Verified Withdrawals
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex p-1 rounded-xl bg-[#F2F3F7] border border-slate-200">
            <button
              type="button"
              onClick={() => setTab('wallet')}
              className={`min-h-[38px] px-3.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                tab === 'wallet'
                  ? 'bg-[#F97316] text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Transaction History
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('withdraw');
                setPhase('form');
                setError('');
              }}
              className={`min-h-[38px] px-3.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                tab === 'withdraw'
                  ? 'bg-[#F97316] text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Withdraw
            </button>
          </div>
          <button
            type="button"
            onClick={() => setShowAddMoneyNotice((v) => !v)}
            className="min-h-[40px] px-3.5 rounded-xl bg-blue-50 hover:bg-blue-100 border border-blue-200 text-xs font-semibold text-[#1D4ED8] whitespace-nowrap cursor-pointer"
          >
            Add Money
          </button>
        </div>
      </div>

      {showAddMoneyNotice && (
        <div className="rounded-xl bg-white border border-orange-200 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <p className="font-display text-base font-bold text-slate-900">
              Admin-Controlled Wallet Credits
            </p>
            <p className="text-xs text-slate-600 leading-relaxed max-w-2xl">
              Wallet deposits are credited exclusively by an authorized Administrator after verification. Every credit records a unique transaction ID in your ledger.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenSupportForDeposit}
            className="min-h-[42px] px-4 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
          >
            Request Credit via Support
          </button>
        </div>
      )}

      {/* 4 Wallet KPI Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl bg-white border border-slate-200 p-4">
          <p className="text-xs font-medium text-slate-500">Available Balance</p>
          <p className="font-mono text-2xl font-bold text-[#1D4ED8] tabular-nums mt-1">
            {formatAmount(walletSummary.availableBalance)}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">Wallet Balance (PTS)</p>
        </div>
        <div className="rounded-xl bg-white border border-slate-200 p-4">
          <p className="text-xs font-medium text-slate-500">Total Deposits</p>
          <p className="font-mono text-2xl font-bold text-slate-900 tabular-nums mt-1">
            {formatAmount(walletSummary.totalDeposits)}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">Admin Authorized</p>
        </div>
        <div className="rounded-xl bg-white border border-slate-200 p-4">
          <p className="text-xs font-medium text-slate-500">Total Withdrawals</p>
          <p className="font-mono text-2xl font-bold text-slate-900 tabular-nums mt-1">
            {formatAmount(walletSummary.totalWithdrawals)}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">Confirmed Payouts</p>
        </div>
        <div className="rounded-xl bg-white border border-slate-200 p-4">
          <p className="text-xs font-medium text-slate-500">Total Winnings</p>
          <p className="font-mono text-2xl font-bold text-emerald-600 tabular-nums mt-1">
            {formatAmount(walletSummary.totalWinnings)}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">Settled PASS Credits</p>
        </div>
      </div>

      {tab === 'withdraw' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Withdrawal Submission / 3s Processing / Verified Green Success Screen */}
          <div className="lg:col-span-6 rounded-xl bg-white border border-slate-200 overflow-hidden">
            {phase === 'form' && (
              <form onSubmit={handleWithdrawalSubmit} className="p-5 space-y-4">
                <div>
                  <h2 className="font-display text-lg font-bold text-slate-900">
                    Withdraw Funds
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Select UPI or Bank Account to withdraw your wallet balance.
                  </p>
                </div>

                {/* Available Wallet Balance & Minimum Withdrawal Amount */}
                <div className="grid grid-cols-2 gap-2.5 p-3 rounded-xl bg-[#F8FAFC] border border-slate-200">
                  <div>
                    <p className="text-[11px] font-medium text-slate-500">Available Wallet Balance</p>
                    <p className="font-mono text-base font-bold text-[#1D4ED8] tabular-nums mt-0.5">
                      {formatAmount(walletSummary.availableBalance)} PTS
                    </p>
                  </div>
                  <div className="border-l border-slate-200 pl-3">
                    <p className="text-[11px] font-medium text-slate-500">Minimum Withdrawal</p>
                    <p className="font-mono text-base font-bold text-slate-900 tabular-nums mt-0.5">
                      {formatAmount(minWithdrawal)} PTS
                    </p>
                  </div>
                </div>

                {error && (
                  <div
                    role="alert"
                    className="p-3 rounded-xl bg-red-50 border border-red-200 flex items-start gap-2 text-xs text-red-700"
                  >
                    <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                    <span>{error}</span>
                  </div>
                )}

                {/* Payment Method Selector: Option A (UPI) / Option B (Bank Account) */}
                <div>
                  <span className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Selected Payment Method
                  </span>
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        setPayoutMethod('UPI');
                        setError('');
                      }}
                      className={`min-h-[46px] px-3 rounded-xl border text-sm font-semibold transition-colors cursor-pointer ${
                        payoutMethod === 'UPI'
                          ? 'bg-[#9CD0FA]/40 border-[#2563EB] text-[#1D4ED8]'
                          : 'bg-[#F8FAFC] border-slate-300 text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      UPI Withdrawal
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPayoutMethod('BANK');
                        setError('');
                      }}
                      className={`min-h-[46px] px-3 rounded-xl border text-sm font-semibold transition-colors cursor-pointer ${
                        payoutMethod === 'BANK'
                          ? 'bg-[#9CD0FA]/40 border-[#2563EB] text-[#1D4ED8]'
                          : 'bg-[#F8FAFC] border-slate-300 text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Bank Account
                    </button>
                  </div>
                </div>

                {payoutMethod === 'UPI' ? (
                  <div>
                    <label
                      htmlFor="withdraw-upi"
                      className="block text-xs font-semibold text-slate-700 mb-1.5"
                    >
                      UPI ID / UPI Number
                    </label>
                    <input
                      id="withdraw-upi"
                      type="text"
                      value={upiId}
                      onChange={(e) => setUpiId(e.target.value)}
                      placeholder="yourname@okaxis or 10-digit UPI number"
                      className="w-full min-h-[46px] px-4 rounded-xl bg-[#F8FAFC] border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-[#2563EB] focus:bg-white"
                    />
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div>
                      <label
                        htmlFor="withdraw-holder"
                        className="block text-xs font-semibold text-slate-700 mb-1"
                      >
                        Account Holder Name
                      </label>
                      <input
                        id="withdraw-holder"
                        type="text"
                        value={accountHolderName}
                        onChange={(e) => setAccountHolderName(e.target.value)}
                        placeholder="Full name as on bank account"
                        className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F8FAFC] border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-[#2563EB] focus:bg-white"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="withdraw-bank"
                        className="block text-xs font-semibold text-slate-700 mb-1"
                      >
                        Bank Name
                      </label>
                      <input
                        id="withdraw-bank"
                        type="text"
                        value={bankName}
                        onChange={(e) => setBankName(e.target.value)}
                        placeholder="e.g. HDFC Bank, State Bank of India"
                        className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F8FAFC] border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-[#2563EB] focus:bg-white"
                      />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label
                          htmlFor="withdraw-account"
                          className="block text-xs font-semibold text-slate-700 mb-1"
                        >
                          Account Number
                        </label>
                        <input
                          id="withdraw-account"
                          type="text"
                          inputMode="numeric"
                          maxLength={18}
                          value={accountNumber}
                          onChange={(e) =>
                            setAccountNumber(e.target.value.replace(/[^\d]/g, '').slice(0, 18))
                          }
                          placeholder="9 to 18 digits"
                          className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F8FAFC] border border-slate-300 text-slate-900 font-mono text-sm focus:outline-none focus:border-[#2563EB] focus:bg-white"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="withdraw-ifsc"
                          className="block text-xs font-semibold text-slate-700 mb-1"
                        >
                          IFSC Code
                        </label>
                        <input
                          id="withdraw-ifsc"
                          type="text"
                          maxLength={11}
                          value={ifscCode}
                          onChange={(e) =>
                            setIfscCode(
                              e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 11)
                            )
                          }
                          placeholder="HDFC0001234"
                          className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F8FAFC] border border-slate-300 text-slate-900 font-mono uppercase text-sm focus:outline-none focus:border-[#2563EB] focus:bg-white"
                        />
                      </div>
                    </div>
                  </div>
                )}

                <div>
                  <label
                    htmlFor="withdraw-amount"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    Withdrawal Amount (Min {formatAmount(minWithdrawal)} · Max{' '}
                    {formatAmount(walletSummary.availableBalance)})
                  </label>
                  <input
                    id="withdraw-amount"
                    type="number"
                    min={minWithdrawal}
                    step={10}
                    value={amountInput}
                    onChange={(e) => setAmountInput(e.target.value)}
                    placeholder={`Enter amount (min ${formatAmount(minWithdrawal)})`}
                    className="w-full min-h-[46px] px-4 rounded-xl bg-[#F8FAFC] border border-slate-300 text-slate-900 font-mono text-base focus:outline-none focus:border-[#2563EB] focus:bg-white"
                  />
                </div>

                {/* Masked Payment Review Strip */}
                <div className="p-3 rounded-xl bg-[#F8FAFC] border border-slate-200 space-y-1.5 text-xs">
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">Selected Payment Method</span>
                    <span className="font-semibold text-slate-900">
                      {methodLabel(payoutMethod)}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">Payment Details (Masked)</span>
                    <span className="font-mono text-slate-800 text-right truncate max-w-[65%]">
                      {maskedSummaryPreview}
                    </span>
                  </div>
                </div>

                <button
                  type="submit"
                  className="w-full min-h-[48px] rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <ArrowDownToLine className="w-4 h-4" />
                  <span>Confirm Withdrawal</span>
                </button>
              </form>
            )}

            {phase === 'processing' && (
              <div className="p-8 py-14 text-center space-y-4">
                <div className="w-16 h-16 mx-auto rounded-full border-4 border-orange-200 border-t-[#F97316] animate-spin" />
                <div>
                  <h3 className="font-display text-lg font-bold text-slate-900">
                    Processing Withdrawal Request
                  </h3>
                  <p className="text-xs text-slate-500 mt-1 max-w-xs mx-auto">
                    Validating wallet balance, masking payment credentials, and submitting request...
                  </p>
                </div>
              </div>
            )}

            {phase === 'result' && latestWithdrawal && (
              <div>
                {/* Full Emerald Green Success Screen */}
                <div className="bg-gradient-to-b from-emerald-600 to-emerald-700 px-6 pt-8 pb-7 text-center text-white">
                  <ConfirmedSuccessBlock withdrawal={latestWithdrawal} onDarkBanner />
                </div>
                <div className="p-5 space-y-3 bg-white">
                  <div className="p-4 rounded-xl bg-[#F8FAFC] border border-slate-200 space-y-2 text-xs">
                    <div className="flex justify-between">
                      <span className="text-slate-500">Withdrawn Amount</span>
                      <span className="font-mono text-sm font-bold text-emerald-700 tabular-nums">
                        {formatAmount(latestWithdrawal.amount)} PTS
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Transaction ID</span>
                      <span className="font-mono font-bold text-slate-900">
                        {latestWithdrawal.transactionId}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Payment Method</span>
                      <span className="font-semibold text-slate-900">
                        {methodLabel(latestWithdrawal.payoutMethod)}
                      </span>
                    </div>
                    <div className="flex justify-between gap-3">
                      <span className="text-slate-500 shrink-0">Payment Details</span>
                      <span className="font-mono text-slate-800 font-medium text-right">
                        {latestWithdrawal.maskedPayoutDetails || latestWithdrawal.payoutDetails}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Payment Reference</span>
                      <span className="font-mono text-slate-700">
                        {latestWithdrawal.paymentReferenceNumber}
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setPhase('form')}
                    className="w-full min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold cursor-pointer"
                  >
                    Done · New Withdrawal
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Recent Withdrawals & Receipts */}
          <div className="lg:col-span-6 rounded-xl bg-white border border-slate-200 p-5">
            <h2 className="font-display text-lg font-bold text-slate-900 mb-1">
              Withdrawal History
            </h2>
            <p className="text-xs text-slate-500 mb-4">
              View completed withdrawal receipts and transaction details.
            </p>

            {withdrawals.length === 0 ? (
              <div className="py-10 text-center text-sm text-slate-500">
                No withdrawals completed yet.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {withdrawals.map((wd) => (
                  <div key={wd.id} className="py-3.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono text-base font-bold text-slate-900 tabular-nums">
                          {formatAmount(wd.amount)} PTS
                        </span>
                        <span className="text-xs text-slate-300">·</span>
                        <span
                          className={`text-xs font-bold ${
                            wd.status === 'REJECTED' ? 'text-red-600' : 'text-emerald-600'
                          }`}
                        >
                          {wd.status === 'REJECTED' ? 'REJECTED' : 'SUCCESSFUL'}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 truncate mt-0.5">
                        {methodLabel(wd.payoutMethod)}:{' '}
                        <span className="font-mono">{wd.maskedPayoutDetails || wd.payoutDetails}</span>
                      </p>
                      <p className="font-mono text-[11px] text-slate-500 mt-0.5">
                        {wd.transactionId} · Ref {wd.paymentReferenceNumber}
                      </p>
                    </div>
                    {wd.status === 'REJECTED' ? (
                      <span className="text-xs font-semibold text-red-600 inline-flex items-center gap-1 shrink-0">
                        <XCircle className="w-4 h-4" /> Refunded
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setReceiptModal(wd)}
                        className="min-h-[40px] px-3.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-xs font-semibold text-emerald-700 inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                      >
                        <Receipt className="w-3.5 h-3.5" />
                        <span>View Receipt</span>
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : (
        /* Immutable Wallet Transaction Ledger */
        <section className="rounded-xl bg-white border border-slate-200 overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-slate-200 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <Wallet className="w-5 h-5 text-[#F97316]" />
              <div>
                <h2 className="font-display text-base font-bold text-slate-900">
                  Transaction History
                </h2>
                <p className="text-xs text-slate-500">
                  Every wallet credit, stake, winning payout, and withdrawal
                </p>
              </div>
            </div>
            <span className="font-mono text-xs text-slate-500 tabular-nums">
              {transactions.length} Entries
            </span>
          </div>

          {transactions.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              No wallet transactions recorded yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-[#F8FAFC] text-[11px] font-semibold text-slate-500">
                    <th className="py-3 px-4">Transaction ID</th>
                    <th className="py-3 px-4">Category &amp; Remarks</th>
                    <th className="py-3 px-4 text-right">Amount</th>
                    <th className="py-3 px-4 text-right">Balance After</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {transactions.map((tx) => (
                    <tr key={tx.id} className="hover:bg-slate-50">
                      <td className="py-3 px-4 font-mono text-xs text-slate-600 whitespace-nowrap">
                        {tx.transactionId}
                      </td>
                      <td className="py-3 px-4">
                        <p className="font-semibold text-slate-900 text-xs sm:text-sm">
                          {tx.type.replace(/_/g, ' ')}
                        </p>
                        <p className="text-xs text-slate-500 mt-0.5">{tx.remarks}</p>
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
          )}
        </section>
      )}

      {/* Confirmed Withdrawal Payment Success Modal */}
      {receiptModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Confirmed Withdrawal Receipt"
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-[2px] flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-xl overflow-hidden">
            <div className="bg-gradient-to-b from-emerald-600 to-emerald-700 px-6 pt-8 pb-7 text-center relative">
              <button
                type="button"
                aria-label="Close receipt"
                onClick={() => setReceiptModal(null)}
                className="absolute top-3 right-3 min-w-[40px] min-h-[40px] rounded-full bg-black/15 hover:bg-black/30 text-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
              <ConfirmedSuccessBlock withdrawal={receiptModal} onDarkBanner />
            </div>

            <div className="p-6 space-y-3 bg-white">
              <div className="flex justify-between text-xs">
                <span className="text-slate-500">Withdrawn Amount</span>
                <span className="font-mono text-base font-bold text-emerald-600 tabular-nums">
                  {formatAmount(receiptModal.amount)} PTS
                </span>
              </div>
              <div className="flex justify-between text-xs">
                <span className="text-slate-500">Transaction ID</span>
                <span className="font-mono text-slate-900 font-semibold">
                  {receiptModal.transactionId}
                </span>
              </div>
              <div className="flex justify-between text-xs">
                <span className="text-slate-500">Payment Reference Number</span>
                <span className="font-mono text-slate-900 font-semibold">
                  {receiptModal.paymentReferenceNumber}
                </span>
              </div>
              <div className="flex justify-between text-xs">
                <span className="text-slate-500">Payment Method</span>
                <span className="text-slate-900 font-semibold">
                  {methodLabel(receiptModal.payoutMethod)}
                </span>
              </div>
              <div className="flex justify-between gap-3 text-xs">
                <span className="text-slate-500 shrink-0">Payment Details</span>
                <span className="font-mono text-slate-800 font-medium text-right">
                  {receiptModal.maskedPayoutDetails || receiptModal.payoutDetails}
                </span>
              </div>
              {receiptModal.adminRemarks && (
                <div className="pt-2 border-t border-slate-100 text-xs text-slate-600 flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>{receiptModal.adminRemarks}</span>
                </div>
              )}

              <button
                type="button"
                onClick={() => setReceiptModal(null)}
                className="w-full min-h-[46px] mt-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-sm cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function ConfirmedSuccessBlock({
  withdrawal,
  onDarkBanner = false,
}: {
  withdrawal: WithdrawalRequest;
  onDarkBanner?: boolean;
}) {
  return (
    <div className="flex flex-col items-center">
      <div className="relative w-24 h-24 flex items-center justify-center mb-4">
        <div
          className="absolute inset-0 rounded-full border-2 border-emerald-200/70 animate-tick-ring"
          aria-hidden="true"
        />
        <svg viewBox="0 0 96 96" className="w-24 h-24" aria-hidden="true">
          <circle
            cx="48"
            cy="48"
            r="40"
            fill={onDarkBanner ? 'rgba(255,255,255,0.18)' : 'rgba(16,185,129,0.14)'}
            stroke={onDarkBanner ? '#FFFFFF' : '#059669'}
            strokeWidth="4.5"
            className="animate-tick-circle"
          />
          <path
            d="M30 49.5L42.5 62L67 36"
            fill="none"
            stroke={onDarkBanner ? '#FFFFFF' : '#059669'}
            strokeWidth="6"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="animate-tick-check"
          />
        </svg>
      </div>
      <h3
        className={`font-display text-2xl font-bold ${
          onDarkBanner ? 'text-white' : 'text-slate-900'
        }`}
      >
        Withdrawal Successful
      </h3>
      <p
        className={`font-mono text-3xl font-bold mt-2 tabular-nums ${
          onDarkBanner ? 'text-white' : 'text-emerald-600'
        }`}
      >
        {formatAmount(withdrawal.amount)} PTS
      </p>
      <p className={`font-mono text-xs mt-1.5 ${onDarkBanner ? 'text-emerald-100' : 'text-slate-600'}`}>
        Transaction ID: {withdrawal.transactionId}
      </p>
      <p className={`text-xs font-semibold mt-1 ${onDarkBanner ? 'text-white' : 'text-slate-800'}`}>
        Payment Method: {methodLabel(withdrawal.payoutMethod)}
      </p>
      <p className={`text-[11px] mt-1 ${onDarkBanner ? 'text-emerald-100/90' : 'text-slate-500'}`}>
        Withdrawal Completed
      </p>
    </div>
  );
}
