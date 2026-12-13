import { useState } from 'react';
import { CheckCircle2, Copy, KeyRound, ShieldCheck, Smartphone } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { ClientUser } from '../types';

interface SecurityViewProps {
  user: ClientUser | null;
  onUserUpdate: (u: ClientUser) => void;
  onRequireAuth: () => void;
  onOpenFairness: () => void;
}

export function SecurityView({
  user,
  onUserUpdate,
  onRequireAuth,
  onOpenFairness,
}: SecurityViewProps) {
  const [setupData, setSetupData] = useState<{
    secret: string;
    otpauthUri: string;
    qrCodeDataUrl: string;
  } | null>(null);
  const [verifyCode, setVerifyCode] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [disableCode, setDisableCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [copiedRecovery, setCopiedRecovery] = useState(false);

  if (!user) {
    return (
      <div className="bg-white dark:bg-[#18171A] border border-stone-200 dark:border-amber-500/[0.14] rounded-xl p-10 text-center space-y-4">
        <h2 className="text-xl font-bold text-stone-900 dark:text-white">
          Account Security &amp; Two-Factor Authentication
        </h2>
        <p className="text-sm text-stone-600 dark:text-stone-400 max-w-md mx-auto">
          Sign in to configure RFC 6238 TOTP authenticator codes, recovery keys, and provably fair seed commitments.
        </p>
        <button
          type="button"
          onClick={onRequireAuth}
          className="px-5 py-2.5 rounded-lg bg-gradient-to-r from-yellow-400 via-amber-400 to-orange-500 hover:brightness-105 text-stone-950 font-bold text-sm cursor-pointer"
        >
          Sign In to Continue
        </button>
      </div>
    );
  }

  const handleStartSetup = async () => {
    setError('');
    setLoading(true);
    try {
      const res = await apiRequest<{
        secret: string;
        otpauthUri: string;
        qrCodeDataUrl: string;
      }>('/api/security/2fa/setup', { method: 'POST' });
      setSetupData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start 2FA setup.');
    } finally {
      setLoading(false);
    }
  };

  const handleEnable = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiRequest<{ recoveryCodes: string[]; user: ClientUser }>(
        '/api/security/2fa/enable',
        {
          method: 'POST',
          body: JSON.stringify({ code: verifyCode }),
        }
      );
      onUserUpdate(res.user);
      setRecoveryCodes(res.recoveryCodes);
      setSetupData(null);
      setVerifyCode('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid authenticator code.');
    } finally {
      setLoading(false);
    }
  };

  const handleDisable = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiRequest<{ user: ClientUser }>('/api/security/2fa/disable', {
        method: 'POST',
        body: JSON.stringify({ code: disableCode }),
      });
      onUserUpdate(res.user);
      setDisableCode('');
      setRecoveryCodes(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to disable 2FA.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 animate-fade-up">
      <div className="bg-white dark:bg-[#18171A] border border-amber-500/35 rounded-xl p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Smartphone className="w-5 h-5 text-amber-500 dark:text-amber-400" />
            <h2 className="font-display text-base font-semibold text-stone-900 dark:text-white">
              Two-Factor Authentication (TOTP)
            </h2>
          </div>
          <span
            className={`text-xs font-mono font-semibold ${
              user.twoFactorEnabled
                ? 'text-blue-600 dark:text-blue-400'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            {user.twoFactorEnabled ? 'ENABLED' : 'DISABLED'}
          </span>
        </div>

        <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
          Protect your account sign-in with RFC 6238 time-based one-time passwords via Google Authenticator, 1Password, or Authy. Withdrawals remain instant-queued (5–20 mins) with no KYC or extra verification.
        </p>

        {recoveryCodes && (
          <div className="bg-yellow-400/10 border border-yellow-400/40 rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-yellow-700 dark:text-yellow-300">
                Save Your 6 One-Time Recovery Codes
              </span>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(recoveryCodes.join('\n'));
                  setCopiedRecovery(true);
                  setTimeout(() => setCopiedRecovery(false), 1500);
                }}
                className="inline-flex items-center gap-1 text-xs text-yellow-700 dark:text-yellow-300 hover:underline cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                {copiedRecovery ? 'Copied' : 'Copy All'}
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {recoveryCodes.map((code) => (
                <div
                  key={code}
                  className="bg-slate-50 dark:bg-[#111113] border border-stone-200 dark:border-amber-500/[0.14] rounded px-2.5 py-1.5 text-xs font-mono text-slate-900 dark:text-white text-center"
                >
                  {code}
                </div>
              ))}
            </div>
            <p className="text-[11px] text-slate-700 dark:text-slate-300">
              Each recovery code can be used once if you lose access to your authenticator device.
            </p>
          </div>
        )}

        {user.twoFactorEnabled ? (
          <form
            onSubmit={handleDisable}
            className="space-y-3 pt-2 border-t border-slate-200 dark:border-white/[0.08]"
          >
            <div className="flex items-center gap-2 text-xs text-blue-600 dark:text-blue-400">
              <CheckCircle2 className="w-4 h-4" />
              <span>2FA is active for account sign-in.</span>
            </div>
            <div>
              <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                Enter 6-digit TOTP or Recovery Code to Disable
              </label>
              <input
                type="text"
                required
                value={disableCode}
                onChange={(e) => setDisableCode(e.target.value)}
                placeholder="123456"
                className="w-full bg-slate-50 dark:bg-[#111113] border border-stone-300 dark:border-amber-500/[0.14] rounded-lg px-3 py-2 text-sm font-mono text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
              />
            </div>
            {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
            <button
              type="submit"
              disabled={loading}
              className="px-4 py-2 rounded-lg bg-red-600/15 hover:bg-red-600/25 border border-red-500/40 text-red-700 dark:text-red-300 font-medium text-xs cursor-pointer"
            >
              Disable 2FA
            </button>
          </form>
        ) : setupData ? (
          <form
            onSubmit={handleEnable}
            className="space-y-4 pt-2 border-t border-slate-200 dark:border-white/[0.08]"
          >
            <div className="flex flex-col sm:flex-row items-center gap-4 bg-slate-50 dark:bg-[#111113] border border-stone-200 dark:border-amber-500/[0.14] rounded-xl p-4">
              <img
                src={setupData.qrCodeDataUrl}
                alt="2FA QR Code"
                className="w-36 h-36 rounded-lg bg-white p-1.5 border border-slate-200 dark:border-transparent shrink-0"
              />
              <div className="space-y-2 text-xs min-w-0">
                <p className="text-slate-700 dark:text-slate-300">
                  Scan this QR code with your authenticator app, or enter the Base32 secret manually:
                </p>
                <div className="bg-white dark:bg-[#18171A] border border-stone-200 dark:border-amber-500/[0.14] rounded px-2.5 py-2 font-mono text-amber-600 dark:text-amber-300 break-all">
                  {setupData.secret}
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                Verify 6-Digit Authenticator Code
              </label>
              <input
                type="text"
                required
                value={verifyCode}
                onChange={(e) => setVerifyCode(e.target.value)}
                placeholder="000000"
                className="w-full bg-slate-50 dark:bg-[#111113] border border-stone-300 dark:border-amber-500/[0.14] rounded-lg px-3 py-2 text-sm font-mono text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
              />
            </div>

            {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}

            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={loading}
                className="px-4 py-2.5 rounded-lg bg-gradient-to-r from-yellow-400 via-amber-400 to-orange-500 hover:brightness-105 text-stone-950 font-bold text-xs cursor-pointer"
              >
                Verify &amp; Activate 2FA
              </button>
              <button
                type="button"
                onClick={() => setSetupData(null)}
                className="px-4 py-2.5 rounded-lg bg-stone-100 hover:bg-stone-200 dark:bg-[#221F25] dark:hover:bg-[#2B2730] text-stone-700 dark:text-stone-300 text-xs cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </form>
        ) : (
          <div className="pt-2">
            {error && <p className="text-xs text-red-600 dark:text-red-400 mb-2">{error}</p>}
            <button
              type="button"
              disabled={loading}
              onClick={handleStartSetup}
              className="px-4 py-2.5 rounded-lg bg-gradient-to-r from-yellow-400 via-amber-400 to-orange-500 hover:brightness-105 text-stone-950 font-bold text-xs cursor-pointer"
            >
              Generate 2FA Secret &amp; QR Code
            </button>
          </div>
        )}
      </div>

      {/* Account & Provably Fair Summary */}
      <div className="bg-white dark:bg-[#18171A] border border-stone-200 dark:border-amber-500/[0.14] rounded-xl p-5 space-y-4">
        <div className="flex items-center gap-2">
          <KeyRound className="w-5 h-5 text-yellow-500 dark:text-yellow-400" />
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Session &amp; Provably Fair Seed
          </h2>
        </div>

        <div className="bg-slate-50 dark:bg-[#111113] border border-stone-200 dark:border-amber-500/[0.14] rounded-xl p-4 space-y-2.5 text-xs">
          <div className="flex justify-between">
            <span className="text-slate-600 dark:text-slate-400">Account Username</span>
            <span className="font-mono text-slate-900 dark:text-white">{user.username}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-600 dark:text-slate-400">Authentication Method</span>
            <span className="capitalize text-slate-800 dark:text-slate-200">{user.authMethod}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-600 dark:text-slate-400">Withdrawals</span>
            <span className="font-mono text-yellow-600 dark:text-yellow-400">5–20 mins · No KYC</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-600 dark:text-slate-400">Current Fairness Nonce</span>
            <span className="font-mono tabular-nums text-slate-900 dark:text-white">
              {user.fairness.nonce}
            </span>
          </div>
        </div>

        <div className="bg-slate-50 dark:bg-[#111113] border border-stone-200 dark:border-amber-500/[0.14] rounded-xl p-4 space-y-2">
          <div className="text-xs text-slate-600 dark:text-slate-400">
            Active Server Seed SHA-256 Commitment
          </div>
          <div className="text-xs font-mono text-slate-800 dark:text-slate-200 break-all">
            {user.fairness.serverSeedHash}
          </div>
          <button
            type="button"
            onClick={onOpenFairness}
            className="mt-2 inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-gradient-to-r from-yellow-400 via-amber-400 to-orange-500 hover:brightness-105 text-stone-950 text-xs font-bold cursor-pointer"
          >
            <ShieldCheck className="w-4 h-4" />
            Manage Seeds &amp; Verify Bets
          </button>
        </div>
      </div>
    </div>
  );
}
