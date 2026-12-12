import { useState, type FormEvent } from 'react';
import { ShieldAlert, KeyRound, AlertCircle, LogOut } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import type { UserProfile } from '../types';

interface ForcePasswordChangeScreenProps {
  user: UserProfile;
  onPasswordChanged: (updatedUser: UserProfile) => void;
  onLogout: () => void;
}

export function ForcePasswordChangeScreen({
  user,
  onPasswordChanged,
  onLogout,
}: ForcePasswordChangeScreenProps) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (!currentPassword || !newPassword || !confirmPassword) {
      setError('Complete all password fields to continue.');
      return;
    }
    setLoading(true);
    try {
      const res = await api.changePassword(currentPassword, newPassword, confirmPassword);
      onPasswordChanged(res.user);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to update password.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#F2F3F7] text-slate-900 flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-sm overflow-hidden">
        <div className="bg-[#F97316] px-6 py-4 text-white flex items-center gap-3">
          <ShieldAlert className="w-5 h-5 shrink-0" />
          <div>
            <h1 className="font-display text-lg font-bold">Mandatory Security Update</h1>
            <p className="text-xs text-orange-100">
              Account {user.loginId} · First-Login Password Change Required
            </p>
          </div>
        </div>

        <div className="p-6">
          <p className="text-sm text-slate-600 leading-relaxed mb-5">
            Before accessing the {user.role === 'ADMIN' ? 'Admin Dashboard' : 'Exchange'}, set a new secure password containing both letters and numbers.
          </p>

          {error && (
            <div
              role="alert"
              className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200 flex items-start gap-2 text-xs text-red-700"
            >
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="force-current" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Current Initial Password
              </label>
              <input
                id="force-current"
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Enter current password"
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F8FAFC] border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-[#2563EB] focus:bg-white"
              />
            </div>

            <div>
              <label htmlFor="force-new" className="block text-xs font-semibold text-slate-700 mb-1.5">
                New Secure Password
              </label>
              <input
                id="force-new"
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Minimum 6 chars with letters & numbers"
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F8FAFC] border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-[#2563EB] focus:bg-white"
              />
            </div>

            <div>
              <label htmlFor="force-confirm" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Confirm New Password
              </label>
              <input
                id="force-confirm"
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter new password"
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F8FAFC] border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-[#2563EB] focus:bg-white"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full min-h-[46px] rounded-xl bg-[#F97316] hover:bg-[#EA580C] disabled:opacity-50 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <KeyRound className="w-4 h-4" />
              <span>{loading ? 'Securing Account...' : 'Update Password & Continue'}</span>
            </button>

            <button
              type="button"
              onClick={onLogout}
              className="w-full min-h-[44px] rounded-xl bg-[#F2F3F7] hover:bg-slate-200 text-slate-700 text-sm font-medium flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>Sign Out</span>
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
