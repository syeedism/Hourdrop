import { useState } from 'react';
import { Lock, X } from 'lucide-react';
import { apiRequest, setSessionToken } from '../lib/api';
import {
  formatFirebaseAuthError,
  loginWithEmailPassword,
  registerWithEmailPassword,
  signInWithGooglePopup,
  signOutFirebase,
} from '../lib/firebase';
import {
  pullCurrentPlayerFromFirestore,
  syncCurrentPlayerToFirestore,
} from '../lib/firestoreSync';
import type { ClientUser, TransactionRecord } from '../types';

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  onAuthenticated: (user: ClientUser, transactions?: TransactionRecord[], theme?: 'dark' | 'light') => void;
}

export function AuthModal({ open, onClose, onAuthenticated }: AuthModalProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [twoFactorTempToken, setTwoFactorTempToken] = useState<string | null>(null);
  const [totpCode, setTotpCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  if (!open) return null;

  const resetAndClose = () => {
    setError('');
    setTwoFactorTempToken(null);
    setTotpCode('');
    onClose();
  };

  const handleLocalSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      if (mode === 'register') {
        const cleanUsername = username.trim();
        const cleanEmail = email.trim().toLowerCase();
        if (!/^[a-zA-Z0-9_]{3,20}$/.test(cleanUsername)) {
          throw new Error('Username must be 3-20 alphanumeric or underscore characters.');
        }
        if (password.length < 8) {
          throw new Error('Password must be at least 8 characters.');
        }

        // Check username availability before creating Firebase Auth account
        const avail = await apiRequest<{ available: boolean; reason?: string }>(
          `/api/auth/check-username?username=${encodeURIComponent(cleanUsername)}`
        );
        if (!avail.available) {
          throw new Error(avail.reason || 'This username is unavailable.');
        }

        const idToken = await registerWithEmailPassword(cleanEmail, password, cleanUsername);
        try {
          const res = await apiRequest<{
            token: string;
            user: ClientUser;
          }>('/api/auth/register', {
            method: 'POST',
            body: JSON.stringify({ username: cleanUsername, email: cleanEmail, password, idToken }),
          });
          setSessionToken(res.token);
          await syncCurrentPlayerToFirestore(res.user, []);
          onAuthenticated(res.user, []);
          resetAndClose();
        } catch (serverErr) {
          await signOutFirebase();
          throw serverErr;
        }
      } else {
        const cleanIdentifier = identifier.trim();
        let firebaseIdToken: string | undefined;

        if (cleanIdentifier.includes('@')) {
          firebaseIdToken = await loginWithEmailPassword(cleanIdentifier, password);
        }

        const res = await apiRequest<{
          token?: string;
          user?: ClientUser;
          transactions?: TransactionRecord[];
          requires2FA?: boolean;
          tempToken?: string;
        }>('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({
            identifier: cleanIdentifier,
            password,
            idToken: firebaseIdToken,
          }),
        });

        if (res.requires2FA && res.tempToken) {
          setTwoFactorTempToken(res.tempToken);
        } else if (res.token && res.user) {
          if (!firebaseIdToken && res.user.email) {
            // Ensure Firebase Auth is also signed in when user signed in with username
            try {
              firebaseIdToken = await loginWithEmailPassword(res.user.email, password);
            } catch {
              // Username login still proceeds; if Firebase Email/Password isn't matched, sync attempts when signed in
            }
          }
          setSessionToken(res.token);
          const fsPlayer = firebaseIdToken
            ? await pullCurrentPlayerFromFirestore().catch(() => null)
            : null;
          const mergedTxs =
            res.transactions && res.transactions.length > 0
              ? res.transactions
              : fsPlayer?.transactions || [];
          await syncCurrentPlayerToFirestore(res.user, mergedTxs, fsPlayer?.theme);
          onAuthenticated(res.user, mergedTxs, fsPlayer?.theme);
          resetAndClose();
        }
      }
    } catch (err) {
      setError(formatFirebaseAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError('');
    setLoading(true);
    try {
      const idToken = await signInWithGooglePopup();
      const res = await apiRequest<{
        token?: string;
        user?: ClientUser;
        transactions?: TransactionRecord[];
        requires2FA?: boolean;
        tempToken?: string;
      }>('/api/auth/google', {
        method: 'POST',
        body: JSON.stringify({ idToken }),
      });

      if (res.requires2FA && res.tempToken) {
        setTwoFactorTempToken(res.tempToken);
      } else if (res.token && res.user) {
        setSessionToken(res.token);
        const fsPlayer = await pullCurrentPlayerFromFirestore().catch(() => null);
        const mergedTxs =
          res.transactions && res.transactions.length > 0
            ? res.transactions
            : fsPlayer?.transactions || [];
        await syncCurrentPlayerToFirestore(res.user, mergedTxs, fsPlayer?.theme);
        onAuthenticated(res.user, mergedTxs, fsPlayer?.theme);
        resetAndClose();
      }
    } catch (err) {
      setError(formatFirebaseAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleVerify2FA = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!twoFactorTempToken) return;
    setError('');
    setLoading(true);
    try {
      const res = await apiRequest<{
        token: string;
        user: ClientUser;
        transactions?: TransactionRecord[];
      }>('/api/auth/verify-2fa', {
        method: 'POST',
        body: JSON.stringify({ tempToken: twoFactorTempToken, code: totpCode }),
      });
      setSessionToken(res.token);
      const fsPlayer = await pullCurrentPlayerFromFirestore().catch(() => null);
      const mergedTxs =
        res.transactions && res.transactions.length > 0
          ? res.transactions
          : fsPlayer?.transactions || [];
      await syncCurrentPlayerToFirestore(res.user, mergedTxs, fsPlayer?.theme);
      onAuthenticated(res.user, mergedTxs, fsPlayer?.theme);
      resetAndClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '2FA verification failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 dark:bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white dark:bg-[#131722] border border-slate-200 dark:border-slate-700/80 rounded-xl shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            {twoFactorTempToken
              ? 'Two-Factor Verification'
              : mode === 'login'
              ? 'Sign In to Valence'
              : 'Create Valence Account'}
          </h2>
          <button
            type="button"
            onClick={resetAndClose}
            className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white rounded-lg hover:bg-slate-100 dark:hover:bg-[#1A202E]"
            aria-label="Close sign in dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {twoFactorTempToken ? (
            <form onSubmit={handleVerify2FA} className="space-y-4">
              <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                <Lock className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>Enter the 6-digit code from your authenticator app or a recovery code.</span>
              </div>
              <input
                type="text"
                autoFocus
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value)}
                placeholder="123456 or XXXX-XXXX"
                className="w-full bg-slate-50 dark:bg-[#0B0E14] border border-slate-300 dark:border-slate-800 rounded-lg px-3.5 py-2.5 text-sm font-mono text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
              />
              {error && (
                <div className="text-xs text-rose-700 dark:text-rose-400 bg-rose-50 dark:bg-rose-500/10 border border-rose-300 dark:border-rose-500/30 rounded-lg px-3 py-2">
                  {error}
                </div>
              )}
              <button
                type="submit"
                disabled={loading || !totpCode.trim()}
                className="w-full py-2.5 px-4 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-sm cursor-pointer disabled:opacity-50"
              >
                Verify &amp; Continue
              </button>
            </form>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-1 bg-slate-100 dark:bg-[#0B0E14] p-1 rounded-lg border border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setError('');
                  }}
                  className={`py-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                    mode === 'login'
                      ? 'bg-white dark:bg-[#1A202E] text-slate-900 dark:text-white shadow-xs dark:shadow-none'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('register');
                    setError('');
                  }}
                  className={`py-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                    mode === 'register'
                      ? 'bg-white dark:bg-[#1A202E] text-slate-900 dark:text-white shadow-xs dark:shadow-none'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  Create Account
                </button>
              </div>

              <button
                type="button"
                disabled={loading}
                onClick={handleGoogleSignIn}
                className="w-full py-2.5 px-4 rounded-lg bg-slate-50 hover:bg-slate-100 dark:bg-white dark:hover:bg-slate-100 border border-slate-300 dark:border-transparent text-slate-900 font-semibold text-sm flex items-center justify-center gap-2.5 transition-colors cursor-pointer disabled:opacity-50"
              >
                <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z"
                  />
                </svg>
                <span>Continue with Google</span>
              </button>

              <div className="flex items-center gap-3 text-[11px] text-slate-500">
                <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
                <span>or with credentials</span>
                <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
              </div>

              <form onSubmit={handleLocalSubmit} className="space-y-3">
                {mode === 'register' ? (
                  <>
                    <div>
                      <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Username</label>
                      <input
                        type="text"
                        required
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        placeholder="satoshi_v"
                        className="w-full bg-slate-50 dark:bg-[#0B0E14] border border-slate-300 dark:border-slate-800 rounded-lg px-3 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Email</label>
                      <input
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="you@domain.com"
                        className="w-full bg-slate-50 dark:bg-[#0B0E14] border border-slate-300 dark:border-slate-800 rounded-lg px-3 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                      />
                    </div>
                  </>
                ) : (
                  <div>
                    <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Email or Username</label>
                    <input
                      type="text"
                      required
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      placeholder="you@domain.com"
                      className="w-full bg-slate-50 dark:bg-[#0B0E14] border border-slate-300 dark:border-slate-800 rounded-lg px-3 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Password</label>
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimum 8 characters"
                    className="w-full bg-slate-50 dark:bg-[#0B0E14] border border-slate-300 dark:border-slate-800 rounded-lg px-3 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>

                {error && (
                  <div className="text-xs text-rose-700 dark:text-rose-400 bg-rose-50 dark:bg-rose-500/10 border border-rose-300 dark:border-rose-500/30 rounded-lg px-3 py-2">
                    {error}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 px-4 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-sm transition-colors cursor-pointer disabled:opacity-50"
                >
                  {mode === 'login' ? 'Sign In' : 'Create Account'}
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
