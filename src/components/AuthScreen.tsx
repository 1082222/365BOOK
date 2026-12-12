import { useState, type FormEvent } from 'react';
import { Lock, Eye, EyeOff, ShieldCheck, AlertCircle, CheckCircle2, X } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import type { UserProfile } from '../types';

interface AuthScreenProps {
  initialMode?: 'login' | 'register';
  onClose?: () => void;
  onAuthenticated: (token: string, user: UserProfile, banner?: string) => void;
}

const COUNTRY_CODES = [
  { code: '+91', label: 'India (+91)' },
  { code: '+44', label: 'United Kingdom (+44)' },
  { code: '+61', label: 'Australia (+61)' },
  { code: '+64', label: 'New Zealand (+64)' },
  { code: '+27', label: 'South Africa (+27)' },
  { code: '+971', label: 'UAE (+971)' },
  { code: '+1', label: 'United States / Canada (+1)' },
  { code: '+94', label: 'Sri Lanka (+94)' },
];

export function AuthScreen({
  initialMode = 'login',
  onClose,
  onAuthenticated,
}: AuthScreenProps) {
  const [mode, setMode] = useState<'login' | 'register'>(initialMode);
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [successNotice, setSuccessNotice] = useState('');

  // Login form state
  const [loginId, setLoginId] = useState('');
  const [password, setPassword] = useState('');

  // Registration form state
  const [countryCode, setCountryCode] = useState('+91');
  const [mobileNumber, setMobileNumber] = useState('');
  const [fullName, setFullName] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [jurisdiction, setJurisdiction] = useState('Standard Account');
  const [ageVerified, setAgeVerified] = useState(false);

  async function handleLoginSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setSuccessNotice('');
    if (!loginId.trim() || !password) {
      setError('Enter your Phone Number / Login ID and Password.');
      return;
    }
    setLoading(true);
    try {
      const res = await api.login(loginId.trim(), password);
      onAuthenticated(res.token, res.user);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to sign in. Please retry.');
    } finally {
      setLoading(false);
    }
  }

  async function handleRegisterSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setSuccessNotice('');

    const cleanDigits = mobileNumber.replace(/[^\d]/g, '');
    if (cleanDigits.length !== 10) {
      setError('Enter a valid 10-digit phone number.');
      return;
    }
    if (fullName.trim().length < 2) {
      setError('Enter your full name.');
      return;
    }
    if (regPassword.length < 4 || regPassword.trim().length === 0) {
      setError('Password must be at least 4 characters long.');
      return;
    }
    if (regPassword.length > 72) {
      setError('Password must not exceed 72 characters.');
      return;
    }
    if (regPassword !== confirmPassword) {
      setError('Password and Confirm Password do not match.');
      return;
    }
    if (!ageVerified) {
      setError('Confirm you are 18+ and accept jurisdiction terms.');
      return;
    }

    setLoading(true);
    try {
      const res = await api.register({
        countryCode,
        mobileNumber: cleanDigits,
        fullName: fullName.trim(),
        password: regPassword,
        confirmPassword,
        ageVerified,
        jurisdiction,
      });
      setSuccessNotice('Account created successfully.');
      onAuthenticated(res.token, res.user, 'Account created successfully. Welcome to 365BOOK.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to create account.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-dialog-title"
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div className="w-full sm:max-w-md bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 shadow-xl overflow-hidden max-h-[92vh] flex flex-col">
        {/* Bright Orange Modal Header */}
        <div className="bg-[#F97316] px-5 py-4 flex items-center justify-between text-white shrink-0">
          <div>
            <h2 id="auth-dialog-title" className="font-display text-lg font-bold tracking-tight">
              {mode === 'login' ? 'Login to 365BOOK' : 'Sign Up for 365BOOK'}
            </h2>
            <p className="text-xs text-orange-100 mt-0.5">
              {mode === 'login'
                ? 'Players and Administrators use this single login portal'
                : 'Choose your own password · Phone numbers stay private'}
            </p>
          </div>
          {onClose && (
            <button
              type="button"
              aria-label="Close authentication modal"
              onClick={onClose}
              className="min-w-[40px] min-h-[40px] rounded-lg hover:bg-white/15 flex items-center justify-center text-white cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        <div className="p-5 sm:p-6 overflow-y-auto space-y-4">
          {/* Login / Sign Up Mode Tabs */}
          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#F2F3F7] border border-slate-200">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError('');
                setSuccessNotice('');
              }}
              className={`min-h-[42px] rounded-lg text-sm font-semibold transition-colors cursor-pointer ${
                mode === 'login'
                  ? 'bg-white text-[#EA580C] shadow-xs border border-slate-200/80'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Login
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError('');
                setSuccessNotice('');
              }}
              className={`min-h-[42px] rounded-lg text-sm font-semibold transition-colors cursor-pointer ${
                mode === 'register'
                  ? 'bg-white text-[#EA580C] shadow-xs border border-slate-200/80'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Sign Up
            </button>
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

          {successNotice && (
            <div
              role="status"
              className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 flex items-start gap-2 text-xs text-emerald-800"
            >
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <span>{successNotice}</span>
            </div>
          )}

          {mode === 'login' ? (
            <form onSubmit={handleLoginSubmit} className="space-y-4">
              <div>
                <label htmlFor="login-id" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Phone Number / Login ID
                </label>
                <input
                  id="login-id"
                  type="text"
                  autoComplete="username"
                  value={loginId}
                  onChange={(e) => setLoginId(e.target.value)}
                  placeholder="Enter 10-digit phone or Login ID"
                  className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F8FAFC] border border-slate-300 text-slate-900 placeholder:text-slate-400 text-sm focus:outline-none focus:border-[#2563EB] focus:bg-white"
                />
              </div>

              <div>
                <label htmlFor="login-password" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Password
                </label>
                <div className="relative">
                  <input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    className="w-full min-h-[44px] pl-3.5 pr-11 rounded-xl bg-[#F8FAFC] border border-slate-300 text-slate-900 placeholder:text-slate-400 text-sm focus:outline-none focus:border-[#2563EB] focus:bg-white"
                  />
                  <button
                    type="button"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[40px] min-h-[40px] flex items-center justify-center text-slate-500 hover:text-slate-800 cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full min-h-[46px] rounded-xl bg-[#F97316] hover:bg-[#EA580C] disabled:opacity-50 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Lock className="w-4 h-4" />
                <span>{loading ? 'Signing In...' : 'Login'}</span>
              </button>
            </form>
          ) : (
            <form onSubmit={handleRegisterSubmit} className="space-y-3.5">
              <div>
                <label htmlFor="reg-name" className="block text-xs font-semibold text-slate-700 mb-1">
                  Full Name
                </label>
                <input
                  id="reg-name"
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Enter your name"
                  className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F8FAFC] border border-slate-300 text-slate-900 placeholder:text-slate-400 text-sm focus:outline-none focus:border-[#2563EB] focus:bg-white"
                />
              </div>

              <div className="grid grid-cols-12 gap-2.5">
                <div className="col-span-5">
                  <label htmlFor="reg-country" className="block text-xs font-semibold text-slate-700 mb-1">
                    Country Code
                  </label>
                  <select
                    id="reg-country"
                    value={countryCode}
                    onChange={(e) => setCountryCode(e.target.value)}
                    className="w-full min-h-[44px] px-2.5 rounded-xl bg-[#F8FAFC] border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-[#2563EB]"
                  >
                    {COUNTRY_CODES.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="col-span-7">
                  <label htmlFor="reg-mobile" className="block text-xs font-semibold text-slate-700 mb-1">
                    10-Digit Phone Number
                  </label>
                  <input
                    id="reg-mobile"
                    type="tel"
                    inputMode="numeric"
                    maxLength={10}
                    value={mobileNumber}
                    onChange={(e) => setMobileNumber(e.target.value.replace(/[^\d]/g, '').slice(0, 10))}
                    placeholder="9876543210"
                    className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F8FAFC] border border-slate-300 text-slate-900 font-mono text-sm focus:outline-none focus:border-[#2563EB] focus:bg-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label htmlFor="reg-password" className="block text-xs font-semibold text-slate-700 mb-1">
                    Password
                  </label>
                  <input
                    id="reg-password"
                    type="password"
                    value={regPassword}
                    onChange={(e) => setRegPassword(e.target.value)}
                    placeholder="Choose your password (min 4 chars)"
                    className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F8FAFC] border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-[#2563EB] focus:bg-white"
                  />
                </div>
                <div>
                  <label htmlFor="reg-confirm" className="block text-xs font-semibold text-slate-700 mb-1">
                    Confirm Password
                  </label>
                  <input
                    id="reg-confirm"
                    type="password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter password"
                    className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F8FAFC] border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-[#2563EB] focus:bg-white"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="reg-jurisdiction" className="block text-xs font-semibold text-slate-700 mb-1">
                  Play Mode &amp; Jurisdiction
                </label>
                <select
                  id="reg-jurisdiction"
                  value={jurisdiction}
                  onChange={(e) => setJurisdiction(e.target.value)}
                  className="w-full min-h-[44px] px-3 rounded-xl bg-[#F8FAFC] border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-[#2563EB]"
                >
                  <option value="Standard Account">Standard Account</option>
                  <option value="Verified Account (KYC)">
                    Verified Account (KYC)
                  </option>
                </select>
              </div>

              <label className="flex items-start gap-2.5 p-3 rounded-xl bg-[#F8FAFC] border border-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={ageVerified}
                  onChange={(e) => setAgeVerified(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-[#F97316]"
                />
                <span className="text-xs text-slate-600 leading-relaxed">
                  I confirm I am 18+ and understand real-money features require authorized jurisdiction &amp; KYC. My phone number will remain private.
                </span>
              </label>

              <button
                type="submit"
                disabled={loading}
                className="w-full min-h-[46px] rounded-xl bg-[#F97316] hover:bg-[#EA580C] disabled:opacity-50 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <ShieldCheck className="w-4 h-4" />
                <span>{loading ? 'Creating Account...' : 'Create Account'}</span>
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
