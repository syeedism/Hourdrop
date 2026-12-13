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
  'bg-blue-500/15 dark:bg-blue-500/20 text-blue-700 dark:text-blue-300 border-blue-500/35 dark:border-blue-500/40',
  'bg-yellow-400/15 dark:bg-yellow-400/20 text-yellow-700 dark:text-yellow-300 border-yellow-400/35 dark:border-yellow-400/40',
  'bg-red-500/15 dark:bg-red-500/20 text-red-700 dark:text-red-300 border-red-500/35 dark:border-red-500/40',
  'bg-blue-600/15 dark:bg-blue-600/20 text-blue-700 dark:text-blue-300 border-blue-600/35 dark:border-blue-600/40',
  'bg-yellow-500/15 dark:bg-yellow-500/20 text-yellow-700 dark:text-yellow-300 border-yellow-500/35 dark:border-yellow-500/40',
];

function getInitial(name: string): string {
  const clean = (name || '?').trim();
  return clean ? clean[0].toUpperCase() : '?';
}

function getToneClass(name: string, isAdmin?: boolean): string {
  if (isAdmin) {
    return 'bg-yellow-400/15 dark:bg-yellow-400/20 text-yellow-700 dark:text-yellow-300 border-yellow-400/45 dark:border-yellow-400/50';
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
          isAdmin ? 'border-amber-400/65' : 'border-stone-300 dark:border-amber-500/[0.22]'
        } bg-stone-100 dark:bg-[#18171A] shrink-0 ${className}`}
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
