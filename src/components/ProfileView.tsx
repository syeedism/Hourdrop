import { useEffect, useRef, useState } from 'react';
import { Camera, CheckCircle2, Mail, Moon, Sun, Trash2, User } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { ThemeMode } from '../lib/theme';
import type { ClientUser } from '../types';
import { formatUsd } from './CryptoIcon';
import { PlayerAvatar } from './PlayerAvatar';
import { PWAInstallCard } from './PWAInstallPrompt';

interface ProfileViewProps {
  user: ClientUser | null;
  theme?: ThemeMode;
  onThemeChange?: (next: ThemeMode) => void;
  onUserUpdate: (u: ClientUser) => void;
  onRequireAuth: () => void;
}

const ACCEPTED_TYPES = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp']);

async function compressAvatarFile(file: File): Promise<string> {
  if (!ACCEPTED_TYPES.has(file.type)) {
    throw new Error('Please choose a PNG, JPEG, or WebP image.');
  }
  if (file.size > 5 * 1024 * 1024) {
    throw new Error('Selected image must be under 5 MB.');
  }

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read the selected image file.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Invalid or corrupted image file.'));
    image.src = dataUrl;
  });

  const targetSize = 160;
  const canvas = document.createElement('canvas');
  canvas.width = targetSize;
  canvas.height = targetSize;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas image processing is unavailable in this browser.');
  }

  const side = Math.min(img.naturalWidth || img.width, img.naturalHeight || img.height);
  const sx = Math.max(0, Math.floor(((img.naturalWidth || img.width) - side) / 2));
  const sy = Math.max(0, Math.floor(((img.naturalHeight || img.height) - side) / 2));

  ctx.clearRect(0, 0, targetSize, targetSize);
  ctx.drawImage(img, sx, sy, side, side, 0, 0, targetSize, targetSize);

  const output = canvas.toDataURL('image/jpeg', 0.85);
  if (output.length > 175_000) {
    return canvas.toDataURL('image/jpeg', 0.68);
  }
  return output;
}

export function ProfileView({
  user,
  theme = 'dark',
  onThemeChange,
  onUserUpdate,
  onRequireAuth,
}: ProfileViewProps) {
  const [username, setUsername] = useState(user?.username || '');
  const [avatarPreview, setAvatarPreview] = useState<string | undefined>(user?.avatarUrl);
  const [avatarTouched, setAvatarTouched] = useState(false);
  const [processingImage, setProcessingImage] = useState(false);
  const [saving, setSaving] = useState(false);
  const [emailSaving, setEmailSaving] = useState(false);
  const [emailPrefMsg, setEmailPrefMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (user) {
      setUsername(user.username);
      setAvatarPreview(user.avatarUrl);
      setAvatarTouched(false);
    }
  }, [user?.id, user?.username, user?.avatarUrl]);

  const appearanceCard = (
    <div className="bg-white dark:bg-[#18171A] border border-stone-200 dark:border-amber-500/[0.14] rounded-xl p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-stone-900 dark:text-white">
            Display Theme
          </h2>
          <p className="text-xs text-stone-600 dark:text-stone-400 mt-0.5">
            Switch between Warm Parchment and Obsidian Ember across the platform.
          </p>
        </div>
        <span className="text-[11px] font-mono font-semibold uppercase px-2.5 py-1 rounded-md bg-stone-100 dark:bg-[#111113] border border-stone-200 dark:border-amber-500/[0.14] text-stone-700 dark:text-stone-300">
          Active: {theme === 'light' ? 'Warm Parchment' : 'Obsidian Ember'}
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <button
          type="button"
          onClick={() => onThemeChange?.('light')}
          className={`flex items-center gap-3 p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
            theme === 'light'
              ? 'bg-amber-500/12 border-amber-500 text-stone-900 shadow-xs'
              : 'bg-stone-50 dark:bg-[#111113] border-stone-200 dark:border-amber-500/[0.14] text-stone-700 dark:text-stone-300 hover:border-stone-300 dark:hover:border-amber-500/30'
          }`}
        >
          <div className="w-9 h-9 rounded-lg bg-amber-400/15 border border-amber-400/40 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
            <Sun className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-semibold text-stone-900 dark:text-white">Warm Parchment</div>
            <div className="text-[11px] text-stone-600 dark:text-stone-400">
              Crisp daylight cards with warm amber trim
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onThemeChange?.('dark')}
          className={`flex items-center gap-3 p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
            theme === 'dark'
              ? 'bg-amber-500/15 border-amber-400 text-white shadow-xs'
              : 'bg-stone-50 dark:bg-[#111113] border-stone-200 dark:border-amber-500/[0.14] text-stone-700 dark:text-stone-300 hover:border-stone-300 dark:hover:border-amber-500/30'
          }`}
        >
          <div className="w-9 h-9 rounded-lg bg-orange-500/20 border border-amber-400/40 text-amber-400 flex items-center justify-center shrink-0">
            <Moon className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-semibold text-stone-900 dark:text-white">Obsidian Ember</div>
            <div className="text-[11px] text-stone-600 dark:text-stone-400">
              Matte charcoal surfaces with crimson &amp; gold accents
            </div>
          </div>
        </button>
      </div>
    </div>
  );

  if (!user) {
    return (
      <div className="space-y-6 max-w-3xl">
        <div className="bg-white dark:bg-[#18171A] border border-stone-200 dark:border-amber-500/[0.14] rounded-xl p-8 text-center space-y-3">
          <User className="w-8 h-8 text-amber-500 dark:text-amber-400 mx-auto" />
          <h2 className="text-lg font-bold text-stone-900 dark:text-white">Player Profile</h2>
          <p className="text-xs text-stone-600 dark:text-stone-400 max-w-md mx-auto">
            Sign in to customize your public username and upload a profile avatar across player chat and live games.
          </p>
          <button
            type="button"
            onClick={onRequireAuth}
            className="px-5 py-2.5 rounded-lg bg-gradient-to-r from-yellow-400 via-amber-400 to-orange-500 hover:brightness-105 text-stone-950 font-bold text-xs cursor-pointer"
          >
            Sign In
          </button>
        </div>

        {onThemeChange && appearanceCard}
        <PWAInstallCard />
      </div>
    );
  }

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setError('');
    setSuccessMsg('');
    setProcessingImage(true);
    try {
      const processed = await compressAvatarFile(file);
      setAvatarPreview(processed);
      setAvatarTouched(true);

      const res = await apiRequest<{ user: ClientUser }>('/api/profile', {
        method: 'POST',
        body: JSON.stringify({ avatarUrl: processed }),
      });
      onUserUpdate(res.user);
      setAvatarPreview(res.user.avatarUrl);
      setAvatarTouched(false);
      setSuccessMsg('Avatar uploaded and updated across your profile.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to upload avatar.');
    } finally {
      setProcessingImage(false);
    }
  };

  const handleRemoveAvatar = async () => {
    setError('');
    setSuccessMsg('');
    setSaving(true);
    try {
      const res = await apiRequest<{ user: ClientUser }>('/api/profile', {
        method: 'POST',
        body: JSON.stringify({ avatarUrl: null }),
      });
      onUserUpdate(res.user);
      setAvatarPreview(undefined);
      setAvatarTouched(false);
      setSuccessMsg('Avatar removed.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to remove avatar.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');

    const cleanName = username.trim();
    if (!/^[a-zA-Z0-9_]{3,20}$/.test(cleanName)) {
      setError('Username must be 3–20 alphanumeric or underscore characters.');
      return;
    }

    setSaving(true);
    try {
      const payload: { username: string; avatarUrl?: string | null } = {
        username: cleanName,
      };
      if (avatarTouched) {
        payload.avatarUrl = avatarPreview || null;
      }

      const res = await apiRequest<{ user: ClientUser }>('/api/profile', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      onUserUpdate(res.user);
      setUsername(res.user.username);
      setAvatarPreview(res.user.avatarUrl);
      setAvatarTouched(false);
      setSuccessMsg('Profile updated successfully.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update profile.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleEmailPromos = async (nextEnabled: boolean) => {
    setEmailPrefMsg(null);
    setEmailSaving(true);
    try {
      const res = await apiRequest<{
        ok: boolean;
        emailPromosEnabled: boolean;
        user: ClientUser;
      }>('/api/profile/email-preferences', {
        method: 'POST',
        body: JSON.stringify({ emailPromosEnabled: nextEnabled }),
      });
      onUserUpdate(res.user);
      setEmailPrefMsg({
        ok: true,
        text: res.emailPromosEnabled
          ? 'Promotional & bonus email alerts enabled.'
          : 'Promotional emails paused. Deposit & withdrawal receipts remain active.',
      });
    } catch (err) {
      setEmailPrefMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Unable to update email preferences.',
      });
    } finally {
      setEmailSaving(false);
    }
  };

  return (
    <div className="space-y-6 max-w-3xl animate-fade-up">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">Player Profile</h1>
        <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
          Set your public display username, switch light/dark mode, and install the Android mobile app.
        </p>
      </div>

      {/* Avatar & Identity Card */}
      <div className="bg-white dark:bg-[#18171A] border border-stone-200 dark:border-amber-500/[0.14] rounded-xl p-6 space-y-6">
        <div className="flex flex-wrap items-center gap-5">
          <PlayerAvatar
            username={username || user.username}
            avatarUrl={avatarPreview}
            size="xl"
            isAdmin={user.isAdmin}
          />

          <div className="flex-1 min-w-[220px] space-y-2.5">
            <div>
              <div className="text-sm font-semibold text-stone-900 dark:text-white">
                {user.username}
              </div>
              <div className="text-xs text-stone-600 dark:text-stone-400">{user.email}</div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => void handleFileChange(e)}
                className="hidden"
              />
              <button
                type="button"
                disabled={processingImage || saving}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-gradient-to-r from-yellow-400 via-amber-400 to-orange-500 hover:brightness-105 text-stone-950 font-bold text-xs cursor-pointer disabled:opacity-50"
              >
                <Camera className="w-3.5 h-3.5" />
                {processingImage ? 'Processing...' : avatarPreview ? 'Change Avatar' : 'Upload Avatar'}
              </button>

              {avatarPreview && (
                <button
                  type="button"
                  disabled={processingImage || saving}
                  onClick={() => void handleRemoveAvatar()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-stone-100 hover:bg-stone-200 dark:bg-[#221F25] dark:hover:bg-red-500/15 border border-stone-300 dark:border-amber-500/[0.14] text-xs text-stone-700 dark:text-stone-300 hover:text-red-600 dark:hover:text-red-400 cursor-pointer disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Remove
                </button>
              )}
            </div>
            <p className="text-[11px] text-stone-500 dark:text-stone-400">
              PNG, JPEG, or WebP up to 5 MB. Automatically center-cropped to a square profile image.
            </p>
          </div>
        </div>

        <form
          onSubmit={(e) => void handleSaveProfile(e)}
          className="pt-5 border-t border-stone-200 dark:border-amber-500/[0.12] space-y-4"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="profile-username"
                className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1.5"
              >
                Public Username
              </label>
              <input
                id="profile-username"
                type="text"
                required
                minLength={3}
                maxLength={20}
                pattern="[a-zA-Z0-9_]{3,20}"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="your_username"
                className="w-full bg-stone-50 dark:bg-[#111113] border border-stone-300 dark:border-amber-500/[0.14] rounded-lg px-3.5 py-2.5 text-sm font-mono text-stone-900 dark:text-white focus:outline-none focus:border-amber-400"
              />
              <p className="text-[11px] text-stone-500 dark:text-stone-400 mt-1">
                3–20 characters: letters, numbers, and underscores only.
              </p>
            </div>

            <div>
              <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1.5">
                Account Sign-In Method
              </label>
              <div className="bg-stone-50 dark:bg-[#111113] border border-stone-200 dark:border-amber-500/[0.14] rounded-lg px-3.5 py-2.5 text-sm text-stone-700 dark:text-stone-300 flex items-center justify-between">
                <span className="capitalize">
                  {user.authMethod === 'google' ? 'Google Sign-In' : 'Email & Password'}
                </span>
                <span className="text-[11px] font-mono text-amber-600 dark:text-amber-400">
                  {user.twoFactorEnabled ? '2FA Enabled' : 'Active'}
                </span>
              </div>
            </div>
          </div>

          {error && (
            <div className="text-xs text-red-700 dark:text-red-300 bg-red-500/10 border border-red-500/30 rounded-lg px-3.5 py-2.5">
              {error}
            </div>
          )}

          {successMsg && (
            <div className="text-xs text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 rounded-lg px-3.5 py-2.5 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          <div className="flex items-center justify-end">
            <button
              type="submit"
              disabled={saving || processingImage}
              className="px-5 py-2.5 rounded-lg bg-gradient-to-r from-yellow-400 via-amber-400 to-orange-500 hover:brightness-105 text-stone-950 font-bold text-xs cursor-pointer disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Save Username'}
            </button>
          </div>
        </form>
      </div>

      {/* Email Notifications & Promotions */}
      <div className="bg-white dark:bg-[#18171A] border border-stone-200 dark:border-amber-500/[0.14] rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <Mail className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Email Alerts &amp; Promotions
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                Automatic email notifications sent to <span className="font-mono text-slate-800 dark:text-slate-200">{user.email}</span>.
              </p>
            </div>
          </div>
          <span className="text-[11px] font-mono font-semibold uppercase px-2.5 py-1 rounded-md bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300">
            Wallet Receipts: Always On
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="p-3.5 rounded-xl bg-stone-50 dark:bg-[#111113] border border-stone-200 dark:border-amber-500/[0.14] space-y-1">
            <div className="font-semibold text-stone-900 dark:text-white">
              Deposit &amp; Withdrawal Receipts
            </div>
            <p className="text-[11px] text-stone-600 dark:text-stone-400 leading-relaxed">
              Instant confirmation emails whenever you request a deposit or withdrawal, and as soon as it is approved or updated.
            </p>
          </div>

          <label className="p-3.5 rounded-xl bg-stone-50 dark:bg-[#111113] border border-stone-200 dark:border-amber-500/[0.14] flex items-start justify-between gap-3 cursor-pointer hover:border-amber-500/40 transition-colors">
            <div className="space-y-1">
              <div className="font-semibold text-stone-900 dark:text-white">
                Promotions, Cash Codes &amp; Races
              </div>
              <p className="text-[11px] text-stone-600 dark:text-stone-400 leading-relaxed">
                Receive bonus offers, new promo banners, and limited-claim cash code drops by email.
              </p>
            </div>
            <input
              type="checkbox"
              disabled={emailSaving}
              checked={user.emailPromosEnabled !== false}
              onChange={(e) => void handleToggleEmailPromos(e.target.checked)}
              className="mt-1 h-4 w-4 accent-amber-500 cursor-pointer shrink-0"
            />
          </label>
        </div>

        {emailPrefMsg && (
          <div
            className={`text-xs rounded-lg px-3.5 py-2 border ${
              emailPrefMsg.ok
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                : 'bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-300'
            }`}
          >
            {emailPrefMsg.text}
          </div>
        )}
      </div>

      {/* Theme Switcher */}
      {onThemeChange && appearanceCard}

      {/* Android & Mobile App Install */}
      <PWAInstallCard />

      {/* Account Snapshot */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-white dark:bg-[#18171A] border border-stone-200 dark:border-amber-500/[0.14] rounded-xl p-4">
          <div className="text-xs text-stone-600 dark:text-stone-400">Main USDT Balance</div>
          <div className="text-lg font-mono tabular-nums font-bold text-amber-600 dark:text-amber-400 mt-1">
            {formatUsd(user.totalBalanceUsd)}
          </div>
        </div>
        <div className="bg-white dark:bg-[#18171A] border border-stone-200 dark:border-amber-500/[0.14] rounded-xl p-4">
          <div className="text-xs text-stone-600 dark:text-stone-400">Total Wagered</div>
          <div className="text-lg font-mono tabular-nums font-bold text-orange-600 dark:text-orange-400 mt-1">
            {formatUsd(user.wagerCompletedUsd || 0)}
          </div>
        </div>
        <div className="bg-white dark:bg-[#18171A] border border-stone-200 dark:border-amber-500/[0.14] rounded-xl p-4">
          <div className="text-xs text-stone-600 dark:text-stone-400">Member Since</div>
          <div className="text-lg font-mono tabular-nums font-bold text-stone-800 dark:text-stone-200 mt-1">
            {new Date(user.createdAt).toLocaleDateString()}
          </div>
        </div>
      </div>
    </div>
  );
}
