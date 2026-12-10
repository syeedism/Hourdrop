import { useEffect, useState } from 'react';

interface PlayerAvatarProps {
  username: string;
  avatarUrl?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  isAdmin?: boolean;
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<PlayerAvatarProps['size']>, string> = {
  xs: 'w-5 h-5 text-[10px]',
  sm: 'w-6 h-6 text-[11px]',
  md: 'w-8 h-8 text-xs',
  lg: 'w-12 h-12 text-base',
  xl: 'w-20 h-20 text-2xl',
};

const PALETTE = [
  'bg-emerald-500/15 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border-emerald-500/35 dark:border-emerald-500/40',
  'bg-amber-500/15 dark:bg-amber-500/20 text-amber-700 dark:text-amber-300 border-amber-500/35 dark:border-amber-500/40',
  'bg-sky-500/15 dark:bg-sky-500/20 text-sky-700 dark:text-sky-300 border-sky-500/35 dark:border-sky-500/40',
  'bg-teal-500/15 dark:bg-teal-500/20 text-teal-700 dark:text-teal-300 border-teal-500/35 dark:border-teal-500/40',
  'bg-indigo-500/15 dark:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 border-indigo-500/35 dark:border-indigo-500/40',
];

function getInitial(name: string): string {
  const clean = (name || '?').trim();
  return clean ? clean[0].toUpperCase() : '?';
}

function getToneClass(name: string, isAdmin?: boolean): string {
  if (isAdmin) {
    return 'bg-amber-500/15 dark:bg-amber-500/20 text-amber-700 dark:text-amber-300 border-amber-500/45 dark:border-amber-500/50';
  }
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  }
  return PALETTE[hash % PALETTE.length];
}

export function PlayerAvatar({
  username,
  avatarUrl,
  size = 'sm',
  isAdmin = false,
  className = '',
}: PlayerAvatarProps) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [avatarUrl]);

  const sizeClass = SIZE_CLASSES[size];

  if (avatarUrl && !imgFailed) {
    return (
      <img
        src={avatarUrl}
        alt={`${username} avatar`}
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className={`${sizeClass} rounded-full object-cover border ${
          isAdmin ? 'border-amber-500/60' : 'border-slate-300 dark:border-slate-700/80'
        } bg-slate-100 dark:bg-[#0B0E14] shrink-0 ${className}`}
      />
    );
  }

  return (
    <span
      aria-label={`${username} avatar`}
      className={`${sizeClass} rounded-full border inline-flex items-center justify-center font-mono font-bold select-none shrink-0 ${getToneClass(
        username,
        isAdmin
      )} ${className}`}
    >
      {getInitial(username)}
    </span>
  );
}
