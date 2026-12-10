import { useEffect, useRef, useState } from 'react';
import { Camera, CheckCircle2, Moon, Sun, Trash2, User } from 'lucide-react';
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
    <div className="bg-white dark:bg-[#131722] border border-slate-200 dark:border-slate-800/80 rounded-xl p-5 space-y-4 shadow-xs dark:shadow-none">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            Display Theme
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
            Switch between bright Light Mode and Night Dark Mode across the entire platform.
          </p>
        </div>
        <span className="text-[11px] font-mono font-semibold uppercase px-2.5 py-1 rounded-md bg-slate-100 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300">
          Active: {theme === 'light' ? 'Light' : 'Dark'}
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <button
          type="button"
          onClick={() => onThemeChange?.('light')}
          className={`flex items-center gap-3 p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
            theme === 'light'
              ? 'bg-emerald-500/10 border-emerald-500 text-slate-900 shadow-xs'
              : 'bg-slate-50 dark:bg-[#0B0E14] border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'
          }`}
        >
          <div className="w-9 h-9 rounded-lg bg-amber-500/15 border border-amber-500/35 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
            <Sun className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-semibold text-slate-900 dark:text-white">Light Theme</div>
            <div className="text-[11px] text-slate-600 dark:text-slate-400">
              High-contrast daylight cards &amp; surfaces
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onThemeChange?.('dark')}
          className={`flex items-center gap-3 p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
            theme === 'dark'
              ? 'bg-emerald-500/15 border-emerald-500 text-white shadow-xs'
              : 'bg-slate-50 dark:bg-[#0B0E14] border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'
          }`}
        >
          <div className="w-9 h-9 rounded-lg bg-slate-800 border border-slate-700 text-emerald-400 flex items-center justify-center shrink-0">
            <Moon className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-semibold text-slate-900 dark:text-white">Dark Theme</div>
            <div className="text-[11px] text-slate-600 dark:text-slate-400">
              Deep slate interface for low-light play
            </div>
          </div>
        </button>
      </div>
    </div>
  );

  if (!user) {
    return (
      <div className="space-y-6 max-w-3xl">
        <div className="bg-white dark:bg-[#131722] border border-slate-200 dark:border-slate-800/80 rounded-xl p-8 text-center space-y-3 shadow-xs dark:shadow-none">
          <User className="w-8 h-8 text-emerald-600 dark:text-emerald-400 mx-auto" />
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">Player Profile</h2>
          <p className="text-xs text-slate-600 dark:text-slate-400 max-w-md mx-auto">
            Sign in to customize your public username and upload a profile avatar across player chat and live games.
          </p>
          <button
            type="button"
            onClick={onRequireAuth}
            className="px-5 py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs cursor-pointer"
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

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-white">Player Profile</h1>
        <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
          Set your public display username, switch light/dark mode, and install the Android mobile app.
        </p>
      </div>

      {/* Avatar & Identity Card */}
      <div className="bg-white dark:bg-[#131722] border border-slate-200 dark:border-slate-800/80 rounded-xl p-6 space-y-6 shadow-xs dark:shadow-none">
        <div className="flex flex-wrap items-center gap-5">
          <PlayerAvatar
            username={username || user.username}
            avatarUrl={avatarPreview}
            size="xl"
            isAdmin={user.isAdmin}
          />

          <div className="flex-1 min-w-[220px] space-y-2.5">
            <div>
              <div className="text-sm font-semibold text-slate-900 dark:text-white">
                {user.username}
              </div>
              <div className="text-xs text-slate-600 dark:text-slate-400">{user.email}</div>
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
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs cursor-pointer disabled:opacity-50"
              >
                <Camera className="w-3.5 h-3.5" />
                {processingImage ? 'Processing...' : avatarPreview ? 'Change Avatar' : 'Upload Avatar'}
              </button>

              {avatarPreview && (
                <button
                  type="button"
                  disabled={processingImage || saving}
                  onClick={() => void handleRemoveAvatar()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-[#1A202E] dark:hover:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-300 hover:text-rose-600 dark:hover:text-rose-300 cursor-pointer disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Remove
                </button>
              )}
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              PNG, JPEG, or WebP up to 5 MB. Automatically center-cropped to a square profile image.
            </p>
          </div>
        </div>

        <form
          onSubmit={(e) => void handleSaveProfile(e)}
          className="pt-5 border-t border-slate-200 dark:border-slate-800/80 space-y-4"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="profile-username"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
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
                className="w-full bg-slate-50 dark:bg-[#0B0E14] border border-slate-300 dark:border-slate-800 rounded-lg px-3.5 py-2.5 text-sm font-mono text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
              />
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                3–20 characters: letters, numbers, and underscores only.
              </p>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Account Sign-In Method
              </label>
              <div className="bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800/80 rounded-lg px-3.5 py-2.5 text-sm text-slate-700 dark:text-slate-300 flex items-center justify-between">
                <span className="capitalize">
                  {user.authMethod === 'google' ? 'Google Sign-In' : 'Email & Password'}
                </span>
                <span className="text-[11px] font-mono text-emerald-600 dark:text-emerald-400">
                  {user.twoFactorEnabled ? '2FA Enabled' : 'Active'}
                </span>
              </div>
            </div>
          </div>

          {error && (
            <div className="text-xs text-rose-700 dark:text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg px-3.5 py-2.5">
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
              className="px-5 py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs cursor-pointer disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Save Username'}
            </button>
          </div>
        </form>
      </div>

      {/* Theme Switcher */}
      {onThemeChange && appearanceCard}

      {/* Android & Mobile App Install */}
      <PWAInstallCard />

      {/* Account Snapshot */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-white dark:bg-[#131722] border border-slate-200 dark:border-slate-800/80 rounded-xl p-4 shadow-xs dark:shadow-none">
          <div className="text-xs text-slate-600 dark:text-slate-400">Main USDT Balance</div>
          <div className="text-lg font-mono tabular-nums font-bold text-slate-900 dark:text-white mt-1">
            {formatUsd(user.totalBalanceUsd)}
          </div>
        </div>
        <div className="bg-white dark:bg-[#131722] border border-slate-200 dark:border-slate-800/80 rounded-xl p-4 shadow-xs dark:shadow-none">
          <div className="text-xs text-slate-600 dark:text-slate-400">Total Wagered</div>
          <div className="text-lg font-mono tabular-nums font-bold text-emerald-600 dark:text-emerald-400 mt-1">
            {formatUsd(user.wagerCompletedUsd || 0)}
          </div>
        </div>
        <div className="bg-white dark:bg-[#131722] border border-slate-200 dark:border-slate-800/80 rounded-xl p-4 shadow-xs dark:shadow-none">
          <div className="text-xs text-slate-600 dark:text-slate-400">Member Since</div>
          <div className="text-lg font-mono tabular-nums font-bold text-slate-800 dark:text-slate-200 mt-1">
            {new Date(user.createdAt).toLocaleDateString()}
          </div>
        </div>
      </div>
    </div>
  );
}
