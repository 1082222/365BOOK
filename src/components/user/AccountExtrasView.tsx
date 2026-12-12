import { useState, type FormEvent } from 'react';
import {
  Bell,
  User,
  KeyRound,
  LifeBuoy,
  CheckCircle2,
  AlertCircle,
  ShieldCheck,
  Send,
} from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import type { NotificationItem, SupportTicket, UserProfile } from '../../types';

interface AccountExtrasViewProps {
  initialTab?: 'profile' | 'notifications' | 'security' | 'support';
  user: UserProfile;
  notifications: NotificationItem[];
  tickets: SupportTicket[];
  onUserUpdate: (user: UserProfile) => void;
  onRefreshExtras: () => void;
}

export function AccountExtrasView({
  initialTab = 'profile',
  user,
  notifications,
  tickets,
  onUserUpdate,
  onRefreshExtras,
}: AccountExtrasViewProps) {
  const [subTab, setSubTab] = useState<'profile' | 'notifications' | 'security' | 'support'>(
    initialTab
  );
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // Profile & KYC state
  const [fullName, setFullName] = useState(user.fullName);
  const [jurisdiction, setJurisdiction] = useState(user.jurisdiction);
  const [kycRef, setKycRef] = useState(user.kycDocumentRef || '');
  const [savingProfile, setSavingProfile] = useState(false);

  // Change Password state
  const [curPwd, setCurPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [cfmPwd, setCfmPwd] = useState('');
  const [savingPwd, setSavingPwd] = useState(false);

  // Support state
  const [subject, setSubject] = useState('');
  const [supportMessage, setSupportMessage] = useState('');
  const [sendingTicket, setSendingTicket] = useState(false);

  function clearBanners() {
    setStatusMsg('');
    setErrorMsg('');
  }

  async function handleProfileSave(e: FormEvent) {
    e.preventDefault();
    clearBanners();
    setSavingProfile(true);
    try {
      const res = await api.updateProfile({
        fullName: fullName.trim(),
        jurisdiction,
        kycDocumentRef: kycRef.trim(),
        submitKyc: kycRef.trim().length >= 5,
      });
      onUserUpdate(res.user);
      setStatusMsg('Profile and KYC preferences updated.');
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Unable to update profile.');
    } finally {
      setSavingProfile(false);
    }
  }

  async function handlePasswordSave(e: FormEvent) {
    e.preventDefault();
    clearBanners();
    setSavingPwd(true);
    try {
      const res = await api.changePassword(curPwd, newPwd, cfmPwd);
      onUserUpdate(res.user);
      setCurPwd('');
      setNewPwd('');
      setCfmPwd('');
      setStatusMsg('Password updated securely.');
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Password change failed.');
    } finally {
      setSavingPwd(false);
    }
  }

  async function handleSupportSubmit(e: FormEvent) {
    e.preventDefault();
    clearBanners();
    setSendingTicket(true);
    try {
      await api.createSupportTicket(subject.trim(), supportMessage.trim());
      setSubject('');
      setSupportMessage('');
      setStatusMsg('Support inquiry submitted. Admin replies appear directly below.');
      onRefreshExtras();
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Unable to send support ticket.');
    } finally {
      setSendingTicket(false);
    }
  }

  async function handleMarkAllRead() {
    clearBanners();
    await api.markNotificationsRead();
    onRefreshExtras();
    setStatusMsg('All notifications marked as read.');
  }

  const unreadCount = notifications.filter((n) => !n.isRead).length;

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900">
            Account, Alerts &amp; Settings
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Personal phone numbers stay strictly private and visible only to you and authorized administrators.
          </p>
        </div>

        <div className="inline-flex flex-wrap p-1 rounded-xl bg-[#F2F3F7] border border-slate-200 gap-1">
          {[
            { id: 'profile', label: 'Profile & KYC', icon: User },
            { id: 'notifications', label: `Alerts (${unreadCount})`, icon: Bell },
            { id: 'security', label: 'Password', icon: KeyRound },
            { id: 'support', label: 'Support', icon: LifeBuoy },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setSubTab(item.id as typeof subTab);
                  clearBanners();
                }}
                className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                  subTab === item.id
                    ? 'bg-[#F97316] text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {statusMsg && (
        <div
          role="status"
          className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center gap-2 text-sm text-emerald-800"
        >
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{statusMsg}</span>
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="p-3.5 rounded-xl bg-red-50 border border-red-200 flex items-center gap-2 text-sm text-red-700"
        >
          <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {subTab === 'profile' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <form
            onSubmit={handleProfileSave}
            className="lg:col-span-7 rounded-xl bg-white border border-slate-200 p-5 space-y-4"
          >
            <h2 className="font-display text-base font-bold text-slate-900">
              User Profile &amp; Verification
            </h2>

            <div>
              <label htmlFor="prof-name" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Full Name
              </label>
              <input
                id="prof-name"
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F8FAFC] border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-[#2563EB] focus:bg-white"
              />
            </div>

            <div>
              <label
                htmlFor="prof-jurisdiction"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                Jurisdiction / Account Mode
              </label>
              <select
                id="prof-jurisdiction"
                value={jurisdiction}
                onChange={(e) => setJurisdiction(e.target.value)}
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F8FAFC] border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-[#2563EB]"
              >
                <option value="Standard Account">Standard Account</option>
                <option value="Verified Account (KYC)">Verified Account (KYC)</option>
              </select>
            </div>

            <div>
              <label htmlFor="prof-kyc" className="block text-xs font-semibold text-slate-700 mb-1.5">
                KYC Document Reference ID (Optional)
              </label>
              <input
                id="prof-kyc"
                type="text"
                value={kycRef}
                onChange={(e) => setKycRef(e.target.value)}
                placeholder="e.g. KYC-ID-90421"
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F8FAFC] border border-slate-300 text-slate-900 font-mono text-sm focus:outline-none focus:border-[#2563EB] focus:bg-white"
              />
            </div>

            <button
              type="submit"
              disabled={savingProfile}
              className="min-h-[44px] px-6 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white text-sm font-semibold cursor-pointer"
            >
              {savingProfile ? 'Saving...' : 'Save Profile & Submit KYC'}
            </button>
          </form>

          <div className="lg:col-span-5 rounded-xl bg-white border border-slate-200 p-5 space-y-4">
            <h2 className="font-display text-base font-bold text-slate-900">
              Privacy &amp; Compliance
            </h2>
            <div className="space-y-3 text-sm">
              <div className="flex justify-between py-2 border-b border-slate-100">
                <span className="text-slate-500">Private Contact</span>
                <span className="font-mono text-slate-900 font-medium">
                  {user.maskedMobile || 'Protected'}
                </span>
              </div>
              <div className="flex justify-between py-2 border-b border-slate-100">
                <span className="text-slate-500">18+ Age Verification</span>
                <span className="text-emerald-600 font-semibold">
                  {user.ageVerified ? 'Confirmed' : 'Required'}
                </span>
              </div>
              <div className="flex justify-between py-2 border-b border-slate-100">
                <span className="text-slate-500">KYC Status</span>
                <span
                  className={`font-semibold ${
                    user.kycStatus === 'VERIFIED'
                      ? 'text-emerald-600'
                      : user.kycStatus === 'PENDING'
                        ? 'text-[#EA580C]'
                        : 'text-slate-500'
                  }`}
                >
                  {user.kycStatus}
                </span>
              </div>
              <div className="flex justify-between py-2">
                <span className="text-slate-500">Account Type</span>
                <span className="text-slate-900 font-semibold">
                  {user.kycStatus === 'VERIFIED' ? 'Verified Account' : 'Standard Account'}
                </span>
              </div>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed pt-2 border-t border-slate-100 flex items-start gap-2">
              <ShieldCheck className="w-4 h-4 text-[#2563EB] shrink-0 mt-0.5" />
              <span>
                Your phone number and payout credentials are never displayed publicly anywhere on the cricket exchange.
              </span>
            </p>
          </div>
        </div>
      )}

      {subTab === 'notifications' && (
        <section className="rounded-xl bg-white border border-slate-200 overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-slate-200 flex items-center justify-between">
            <h2 className="font-display text-base font-bold text-slate-900">
              Account Notifications
            </h2>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={handleMarkAllRead}
                className="min-h-[38px] px-3.5 rounded-lg bg-blue-50 hover:bg-blue-100 border border-blue-200 text-xs font-semibold text-[#1D4ED8] cursor-pointer"
              >
                Mark All Read
              </button>
            )}
          </div>
          {notifications.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">No notifications yet.</div>
          ) : (
            <div className="divide-y divide-slate-100">
              {notifications.map((n) => (
                <div key={n.id} className="p-4 flex items-start justify-between gap-4">
                  <div>
                    <p className="text-sm font-semibold text-slate-900">
                      {n.title}{' '}
                      {!n.isRead && (
                        <span className="text-xs font-semibold text-[#EA580C]">· New</span>
                      )}
                    </p>
                    <p className="text-xs text-slate-600 mt-1 leading-relaxed">{n.message}</p>
                  </div>
                  <span className="text-[11px] font-mono text-slate-500 shrink-0">
                    {n.category}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {subTab === 'security' && (
        <form
          onSubmit={handlePasswordSave}
          className="max-w-lg rounded-xl bg-white border border-slate-200 p-5 space-y-4"
        >
          <h2 className="font-display text-base font-bold text-slate-900">
            Change Account Password
          </h2>
          <div>
            <label htmlFor="sec-cur" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Current Password
            </label>
            <input
              id="sec-cur"
              type="password"
              value={curPwd}
              onChange={(e) => setCurPwd(e.target.value)}
              className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F8FAFC] border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-[#2563EB] focus:bg-white"
            />
          </div>
          <div>
            <label htmlFor="sec-new" className="block text-xs font-semibold text-slate-700 mb-1.5">
              New Password
            </label>
            <input
              id="sec-new"
              type="password"
              value={newPwd}
              onChange={(e) => setNewPwd(e.target.value)}
              placeholder="Choose new password (min 4 characters)"
              className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F8FAFC] border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-[#2563EB] focus:bg-white"
            />
          </div>
          <div>
            <label htmlFor="sec-cfm" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Confirm New Password
            </label>
            <input
              id="sec-cfm"
              type="password"
              value={cfmPwd}
              onChange={(e) => setCfmPwd(e.target.value)}
              className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F8FAFC] border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-[#2563EB] focus:bg-white"
            />
          </div>
          <button
            type="submit"
            disabled={savingPwd}
            className="min-h-[44px] px-6 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white text-sm font-semibold cursor-pointer"
          >
            {savingPwd ? 'Updating...' : 'Update Password'}
          </button>
        </form>
      )}

      {subTab === 'support' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <form
            onSubmit={handleSupportSubmit}
            className="lg:col-span-5 rounded-xl bg-white border border-slate-200 p-5 space-y-4"
          >
            <h2 className="font-display text-base font-bold text-slate-900">Contact Support</h2>
            <p className="text-xs text-slate-500">
              Request Admin wallet credit verification, KYC assistance, or market settlement clarification.
            </p>
            <div>
              <label htmlFor="sup-subj" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Subject
              </label>
              <input
                id="sup-subj"
                type="text"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="e.g. Request Wallet Credit Verification"
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F8FAFC] border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-[#2563EB] focus:bg-white"
              />
            </div>
            <div>
              <label htmlFor="sup-msg" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Message
              </label>
              <textarea
                id="sup-msg"
                rows={4}
                value={supportMessage}
                onChange={(e) => setSupportMessage(e.target.value)}
                placeholder="Describe your request clearly..."
                className="w-full p-3.5 rounded-xl bg-[#F8FAFC] border border-slate-300 text-slate-900 text-sm focus:outline-none focus:border-[#2563EB] focus:bg-white"
              />
            </div>
            <button
              type="submit"
              disabled={sendingTicket}
              className="w-full min-h-[44px] rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <Send className="w-4 h-4" />
              <span>{sendingTicket ? 'Submitting...' : 'Submit Support Request'}</span>
            </button>
          </form>

          <div className="lg:col-span-7 rounded-xl bg-white border border-slate-200 p-5">
            <h2 className="font-display text-base font-bold text-slate-900 mb-4">
              Your Support Tickets
            </h2>
            {tickets.length === 0 ? (
              <p className="text-sm text-slate-500">No support tickets submitted yet.</p>
            ) : (
              <div className="space-y-3">
                {tickets.map((t) => (
                  <div
                    key={t.id}
                    className="p-4 rounded-xl bg-[#F8FAFC] border border-slate-200 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-sm text-slate-900">{t.subject}</span>
                      <span
                        className={`text-xs font-bold ${
                          t.status === 'RESOLVED' ? 'text-emerald-600' : 'text-[#EA580C]'
                        }`}
                      >
                        {t.ticketCode} · {t.status}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600">{t.message}</p>
                    {t.adminReply && (
                      <div className="pt-2 border-t border-slate-200 text-xs text-emerald-700">
                        <span className="font-semibold">Admin Reply:</span> {t.adminReply}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
