import { useCallback, useEffect, useState } from 'react';
import { api, setAuthToken } from './lib/api';
import type { UserProfile } from './types';
import { AuthScreen } from './components/AuthScreen';
import { ForcePasswordChangeScreen } from './components/ForcePasswordChangeScreen';
import { UserDashboard } from './components/user/UserDashboard';
import { AdminDashboard } from './components/admin/AdminDashboard';

export default function App() {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [authModalMode, setAuthModalMode] = useState<'login' | 'register' | null>(null);
  const [welcomeBanner, setWelcomeBanner] = useState('');
  const [liveVersion, setLiveVersion] = useState(0);
  const [sessionChecked, setSessionChecked] = useState(false);

  // Restore active Admin or User session from HttpOnly cookie across page reloads
  useEffect(() => {
    let active = true;
    api
      .getSession()
      .then((res) => {
        if (active && res.user) setUser(res.user);
      })
      .catch(() => {
        // Not signed in yet
      })
      .finally(() => {
        if (active) setSessionChecked(true);
      });
    return () => {
      active = false;
    };
  }, []);

  // Real-time Server-Sent Events subscription for instant score/ratio/settlement/wallet updates
  useEffect(() => {
    if (user && user.role !== 'ADMIN' && user.mustChangePassword) return;
    let source: EventSource | null = null;
    try {
      source = new EventSource('/api/stream');
      source.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data) as { version?: number };
          if (typeof data.version === 'number') {
            setLiveVersion(data.version);
          }
        } catch {
          // Ignore keepalive frames
        }
      };
    } catch {
      // Fallback gracefully if EventSource unavailable
    }
    return () => {
      source?.close();
    };
  }, [user?.id, user?.role, user?.mustChangePassword]);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [user?.id, user?.mustChangePassword]);

  const handleAuthenticated = useCallback((token: string, authedUser: UserProfile, banner?: string) => {
    setAuthToken(token);
    setUser(authedUser);
    setAuthModalMode(null);
    setWelcomeBanner(banner || '');
  }, []);

  const handleLogout = useCallback(async () => {
    try {
      await api.logout();
    } catch {
      // Ignore network errors on sign out
    }
    setAuthToken(null);
    setUser(null);
    setAuthModalMode(null);
    setWelcomeBanner('');
  }, []);

  if (!sessionChecked) {
    return (
      <div className="min-h-screen bg-[#F2F3F7] flex items-center justify-center">
        <div className="w-8 h-8 rounded-full border-3 border-orange-200 border-t-[#F97316] animate-spin" />
      </div>
    );
  }

  if (user && user.role !== 'ADMIN' && user.mustChangePassword) {
    return (
      <ForcePasswordChangeScreen
        user={user}
        onPasswordChanged={(updated) => setUser(updated)}
        onLogout={() => void handleLogout()}
      />
    );
  }

  if (user?.role === 'ADMIN') {
    return (
      <AdminDashboard
        user={user}
        liveVersion={liveVersion}
        onUserUpdate={setUser}
        onLogout={() => void handleLogout()}
      />
    );
  }

  return (
    <>
      <UserDashboard
        user={user}
        welcomeBanner={welcomeBanner}
        liveVersion={liveVersion}
        onRequireAuth={(mode) => setAuthModalMode(mode)}
        onUserUpdate={setUser}
        onLogout={() => void handleLogout()}
      />

      {authModalMode && (
        <AuthScreen
          key={authModalMode}
          initialMode={authModalMode}
          onClose={() => setAuthModalMode(null)}
          onAuthenticated={handleAuthenticated}
        />
      )}
    </>
  );
}
