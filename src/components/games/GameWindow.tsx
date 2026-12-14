import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Building2,
  CloudRain,
  Crown,
  Dices,
  Gem,
  Gift,
  Grid3X3,
  Palette,
  Rocket,
  SlidersHorizontal,
  Spade,
  Sun,
  TrendingUp,
  Volume2,
  VolumeX,
  Wallet,
  X,
} from 'lucide-react';
import { soundFX } from '../../lib/sound';
import type {
  BetRecord,
  ClientUser,
  GameHouseEdges,
  GameType,
  RainConfig,
  SiteSettings,
  WalletType,
} from '../../types';
import { formatCryptoAmount } from '../CryptoIcon';
import { MinesGame } from './MinesGame';
import { DiceGame } from './DiceGame';
import { TowerGame } from './TowerGame';
import { BlackjackGame } from './BlackjackGame';
import { BaccaratGame } from './BaccaratGame';
import { LimboGame } from './LimboGame';
import { KenoGame } from './KenoGame';
import { CrashGame } from './CrashGame';
import { SlideGame } from './SlideGame';
import { ColorGame } from './ColorGame';
import { SandsOfAmunGame } from './SandsOfAmunGame';

const DEFAULT_GAME_HOUSE_EDGES: Record<GameType, number> = {
  mines: 1,
  dice: 1,
  tower: 1,
  blackjack: 0.5,
  baccarat: 1,
  limbo: 1,
  keno: 1,
  crash: 1,
  slide: 1,
  color_game: 1,
  sands_of_amun: 1,
};

const GAME_META: Record<
  GameType,
  { label: string; icon: typeof Gem; iconBg: string }
> = {
  mines: {
    label: 'Mines',
    icon: Gem,
    iconBg: 'bg-gradient-to-br from-emerald-400 to-teal-500 text-slate-950',
  },
  dice: {
    label: 'Dice',
    icon: Dices,
    iconBg: 'bg-gradient-to-br from-cyan-400 to-sky-500 text-slate-950',
  },
  tower: {
    label: 'Tower',
    icon: Building2,
    iconBg: 'bg-gradient-to-br from-amber-400 to-orange-500 text-slate-950',
  },
  blackjack: {
    label: 'Blackjack',
    icon: Spade,
    iconBg: 'bg-gradient-to-br from-violet-500 to-fuchsia-600 text-white',
  },
  baccarat: {
    label: 'Baccarat',
    icon: Crown,
    iconBg: 'bg-gradient-to-br from-rose-500 to-red-600 text-white',
  },
  limbo: {
    label: 'Limbo',
    icon: Rocket,
    iconBg: 'bg-gradient-to-br from-orange-400 to-amber-500 text-slate-950',
  },
  keno: {
    label: 'Keno',
    icon: Grid3X3,
    iconBg: 'bg-gradient-to-br from-teal-400 to-emerald-600 text-slate-950',
  },
  crash: {
    label: 'Crash',
    icon: TrendingUp,
    iconBg: 'bg-gradient-to-br from-orange-500 to-red-600 text-white',
  },
  slide: {
    label: 'Slide',
    icon: SlidersHorizontal,
    iconBg: 'bg-gradient-to-br from-sky-400 to-blue-600 text-white',
  },
  color_game: {
    label: 'Color Game',
    icon: Palette,
    iconBg: 'bg-gradient-to-br from-red-500 to-orange-500 text-white',
  },
  sands_of_amun: {
    label: 'Sands of Amun',
    icon: Sun,
    iconBg: 'bg-gradient-to-br from-amber-400 via-yellow-500 to-orange-600 text-stone-950',
  },
};

interface GameWindowProps {
  game: GameType;
  user: ClientUser | null;
  siteSettings?: SiteSettings;
  rates: RainConfig['rates'];
  gameHouseEdges?: GameHouseEdges;
  walletType: WalletType;
  disableEscapeClose?: boolean;
  onWalletTypeChange: (w: WalletType) => void;
  onUserUpdate: (u: ClientUser) => void;
  onBetCompleted: (b: BetRecord) => void;
  onRequireAuth: () => void;
  onClose: () => void;
}

export function GameWindow({
  game,
  user,
  siteSettings,
  rates,
  gameHouseEdges,
  walletType,
  disableEscapeClose = false,
  onWalletTypeChange,
  onUserUpdate,
  onBetCompleted,
  onRequireAuth,
  onClose,
}: GameWindowProps) {
  const [muted, setMuted] = useState(soundFX.muted);

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  useEffect(() => {
    if (disableEscapeClose) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [disableEscapeClose, onClose]);

  const toggleMute = () => {
    soundFX.muted = !soundFX.muted;
    setMuted(soundFX.muted);
  };

  const meta = GAME_META[game];
  const GameIcon = meta.icon;
  const edge = gameHouseEdges?.[game] ?? DEFAULT_GAME_HOUSE_EDGES[game];
  const isDisabled = Boolean(siteSettings?.disabledGames?.includes(game));

  const selectedBalance = user
    ? walletType === 'bonus'
      ? user.bonusBalanceUsdt || 0
      : walletType === 'rain'
        ? user.rainBalanceUsdt || 0
        : user.balances.USDT || 0
    : 0;

  const walletConfig =
    walletType === 'rain'
      ? {
          label: 'Rain Wallet',
          Icon: CloudRain,
          className:
            'bg-cyan-500/10 border-cyan-500/40 text-cyan-800 dark:text-cyan-200',
          iconClass: 'text-cyan-600 dark:text-cyan-400',
        }
      : walletType === 'bonus'
        ? {
            label: 'Bonus Wallet',
            Icon: Gift,
            className:
              'bg-violet-500/10 border-violet-500/40 text-violet-800 dark:text-violet-200',
            iconClass: 'text-violet-600 dark:text-violet-400',
          }
        : {
            label: 'Main Wallet',
            Icon: Wallet,
            className:
              'bg-emerald-500/10 border-emerald-500/40 text-emerald-800 dark:text-emerald-200',
            iconClass: 'text-emerald-600 dark:text-emerald-400',
          };

  const SelectedWalletIcon = walletConfig.Icon;

  return (
    <div
      className="fixed inset-0 z-[45] bg-[#FAF6F0] dark:bg-[#111113] flex flex-col overflow-y-auto animate-fade-up"
      role="dialog"
      aria-modal="true"
      aria-label={`${meta.label} game window`}
    >
      {/* Minimal Dedicated Window Header */}
      <header className="sticky top-0 z-10 h-14 px-3 sm:px-6 border-b border-stone-200 dark:border-amber-500/[0.14] bg-white/95 dark:bg-[#161518]/95 backdrop-blur-md flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-stone-100 hover:bg-stone-200 dark:bg-[#221F25] dark:hover:bg-[#2C2830] border border-stone-200 dark:border-amber-500/[0.15] text-xs font-semibold text-stone-800 dark:text-stone-200 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back</span>
          </button>

          <div className="flex items-center gap-2 min-w-0">
            <div
              className={`w-7 h-7 rounded-lg ${meta.iconBg} flex items-center justify-center shrink-0 shadow-xs`}
            >
              <GameIcon className="w-3.5 h-3.5" />
            </div>
            <h1 className="font-display text-sm sm:text-base font-bold text-stone-950 dark:text-white truncate">
              {meta.label}
            </h1>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {user ? (
            <div
              className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-medium whitespace-nowrap shrink-0 ${walletConfig.className}`}
              title="Active selected wallet balance"
            >
              <SelectedWalletIcon className={`w-3.5 h-3.5 shrink-0 ${walletConfig.iconClass}`} />
              <span className="hidden sm:inline">{walletConfig.label}</span>
              <span className="font-mono tabular-nums font-bold">
                {formatCryptoAmount(selectedBalance, 'USDT')} USDT
              </span>
            </div>
          ) : (
            <button
              type="button"
              onClick={onRequireAuth}
              className="px-3.5 py-1.5 rounded-lg bg-gradient-to-r from-yellow-400 via-amber-400 to-orange-500 hover:brightness-105 text-stone-950 font-bold text-xs whitespace-nowrap shrink-0 cursor-pointer transition-all"
            >
              Sign In to Play
            </button>
          )}

          <button
            type="button"
            onClick={toggleMute}
            className="p-2 rounded-lg bg-stone-100 hover:bg-stone-200 dark:bg-[#221F25] dark:hover:bg-[#2C2830] border border-stone-200 dark:border-amber-500/[0.15] text-stone-700 dark:text-stone-300 cursor-pointer transition-colors"
            title={muted ? 'Unmute sounds' : 'Mute sounds'}
            aria-label={muted ? 'Unmute sounds' : 'Mute sounds'}
          >
            {muted ? (
              <VolumeX className="w-4 h-4 text-rose-500" />
            ) : (
              <Volume2 className="w-4 h-4 text-emerald-500 dark:text-emerald-400" />
            )}
          </button>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg bg-stone-100 hover:bg-stone-200 dark:bg-[#221F25] dark:hover:bg-[#2C2830] border border-stone-200 dark:border-amber-500/[0.15] text-stone-600 dark:text-stone-400 hover:text-stone-950 dark:hover:text-white cursor-pointer transition-colors"
            title="Close game window"
            aria-label="Close game window"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Focused Game Panel Container */}
      <main className="flex-1 flex flex-col justify-center p-3 sm:p-6">
        <div className="w-full max-w-5xl mx-auto space-y-3">
          {isDisabled && (
            <div className="rounded-xl border border-amber-500/45 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-800 dark:text-amber-300">
              {user?.isAdmin
                ? `This game (${meta.label}) is paused for players. Admin preview active.`
                : `This game (${meta.label}) is temporarily paused by site administrators.`}
            </div>
          )}

          <div key={game} className="animate-game-pop">
            {game === 'mines' && (
              <MinesGame
                user={user}
                rates={rates}
                houseEdge={edge}
                walletType={walletType}
                onWalletTypeChange={onWalletTypeChange}
                onUserUpdate={onUserUpdate}
                onBetCompleted={onBetCompleted}
                onRequireAuth={onRequireAuth}
              />
            )}
            {game === 'dice' && (
              <DiceGame
                user={user}
                rates={rates}
                houseEdge={edge}
                walletType={walletType}
                onWalletTypeChange={onWalletTypeChange}
                onUserUpdate={onUserUpdate}
                onBetCompleted={onBetCompleted}
                onRequireAuth={onRequireAuth}
              />
            )}
            {game === 'tower' && (
              <TowerGame
                user={user}
                rates={rates}
                houseEdge={edge}
                walletType={walletType}
                onWalletTypeChange={onWalletTypeChange}
                onUserUpdate={onUserUpdate}
                onBetCompleted={onBetCompleted}
                onRequireAuth={onRequireAuth}
              />
            )}
            {game === 'blackjack' && (
              <BlackjackGame
                user={user}
                rates={rates}
                houseEdge={edge}
                walletType={walletType}
                onWalletTypeChange={onWalletTypeChange}
                onUserUpdate={onUserUpdate}
                onBetCompleted={onBetCompleted}
                onRequireAuth={onRequireAuth}
              />
            )}
            {game === 'baccarat' && (
              <BaccaratGame
                user={user}
                rates={rates}
                houseEdge={edge}
                walletType={walletType}
                onWalletTypeChange={onWalletTypeChange}
                onUserUpdate={onUserUpdate}
                onBetCompleted={onBetCompleted}
                onRequireAuth={onRequireAuth}
              />
            )}
            {game === 'limbo' && (
              <LimboGame
                user={user}
                rates={rates}
                houseEdge={edge}
                walletType={walletType}
                onWalletTypeChange={onWalletTypeChange}
                onUserUpdate={onUserUpdate}
                onBetCompleted={onBetCompleted}
                onRequireAuth={onRequireAuth}
              />
            )}
            {game === 'keno' && (
              <KenoGame
                user={user}
                rates={rates}
                houseEdge={edge}
                walletType={walletType}
                onWalletTypeChange={onWalletTypeChange}
                onUserUpdate={onUserUpdate}
                onBetCompleted={onBetCompleted}
                onRequireAuth={onRequireAuth}
              />
            )}
            {game === 'crash' && (
              <CrashGame
                user={user}
                rates={rates}
                houseEdge={edge}
                walletType={walletType}
                onWalletTypeChange={onWalletTypeChange}
                onUserUpdate={onUserUpdate}
                onBetCompleted={onBetCompleted}
                onRequireAuth={onRequireAuth}
              />
            )}
            {game === 'slide' && (
              <SlideGame
                user={user}
                rates={rates}
                houseEdge={edge}
                walletType={walletType}
                onWalletTypeChange={onWalletTypeChange}
                onUserUpdate={onUserUpdate}
                onBetCompleted={onBetCompleted}
                onRequireAuth={onRequireAuth}
              />
            )}
            {game === 'color_game' && (
              <ColorGame
                user={user}
                rates={rates}
                houseEdge={edge}
                walletType={walletType}
                onWalletTypeChange={onWalletTypeChange}
                onUserUpdate={onUserUpdate}
                onBetCompleted={onBetCompleted}
                onRequireAuth={onRequireAuth}
              />
            )}
            {game === 'sands_of_amun' && (
              <SandsOfAmunGame
                user={user}
                rates={rates}
                houseEdge={edge}
                walletType={walletType}
                onWalletTypeChange={onWalletTypeChange}
                onUserUpdate={onUserUpdate}
                onBetCompleted={onBetCompleted}
                onRequireAuth={onRequireAuth}
              />
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
