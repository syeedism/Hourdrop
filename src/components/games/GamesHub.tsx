import { useState } from 'react';
import {
  ArrowRight,
  Building2,
  Crown,
  Dices,
  Gem,
  Grid3X3,
  Palette,
  Rocket,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Spade,
  Sun,
  TrendingUp,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { soundFX } from '../../lib/sound';
import type {
  BetRecord,
  ClientUser,
  GameHouseEdges,
  GameType,
  PromoBannerConfig,
  RainConfig,
  SiteSettings,
  WalletType,
} from '../../types';
import { CurrencyBadge, formatCryptoAmount } from '../CryptoIcon';
import { PlayerAvatar } from '../PlayerAvatar';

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

interface GamesHubProps {
  user: ClientUser | null;
  siteSettings?: SiteSettings;
  rates?: RainConfig['rates'];
  gameHouseEdges?: GameHouseEdges;
  promoBanners?: PromoBannerConfig[];
  recentBets: BetRecord[];
  activeGame?: GameType;
  walletType?: WalletType;
  onWalletTypeChange?: (w: WalletType) => void;
  onSelectGame?: (game: GameType) => void;
  onLaunchGame?: (game: GameType) => void;
  onUserUpdate?: (u: ClientUser) => void;
  onBetCompleted?: (b: BetRecord) => void;
  onRequireAuth?: () => void;
  onNavigateSection?: (s: 'home' | 'games' | 'rain' | 'wallet' | 'security') => void;
  onOpenFairness: (bet: BetRecord | null) => void;
}

const GAME_CARDS: {
  id: GameType;
  label: string;
  subtitle: string;
  icon: typeof Gem;
  iconWrap: string;
}[] = [
  {
    id: 'mines',
    label: 'Mines',
    subtitle: 'Gems & Traps',
    icon: Gem,
    iconWrap: 'bg-gradient-to-br from-emerald-400 to-teal-500 text-slate-950',
  },
  {
    id: 'dice',
    label: 'Dice',
    subtitle: '0.00–99.99',
    icon: Dices,
    iconWrap: 'bg-gradient-to-br from-cyan-400 to-sky-500 text-slate-950',
  },
  {
    id: 'tower',
    label: 'Tower',
    subtitle: '8-Tier Climb',
    icon: Building2,
    iconWrap: 'bg-gradient-to-br from-amber-400 to-orange-500 text-slate-950',
  },
  {
    id: 'blackjack',
    label: 'Blackjack',
    subtitle: 'Pays 3 : 2',
    icon: Spade,
    iconWrap: 'bg-gradient-to-br from-violet-500 to-fuchsia-600 text-white',
  },
  {
    id: 'baccarat',
    label: 'Baccarat',
    subtitle: 'Punto Banco',
    icon: Crown,
    iconWrap: 'bg-gradient-to-br from-rose-500 to-red-600 text-white',
  },
  {
    id: 'limbo',
    label: 'Limbo',
    subtitle: 'Target Mult',
    icon: Rocket,
    iconWrap: 'bg-gradient-to-br from-orange-400 to-amber-500 text-slate-950',
  },
  {
    id: 'keno',
    label: 'Keno',
    subtitle: 'Pick 1–10',
    icon: Grid3X3,
    iconWrap: 'bg-gradient-to-br from-teal-400 to-emerald-600 text-slate-950',
  },
  {
    id: 'crash',
    label: 'Crash',
    subtitle: 'Auto Cashout',
    icon: TrendingUp,
    iconWrap: 'bg-gradient-to-br from-orange-500 to-red-600 text-white',
  },
  {
    id: 'slide',
    label: 'Slide',
    subtitle: 'Reel Target',
    icon: SlidersHorizontal,
    iconWrap: 'bg-gradient-to-br from-sky-400 to-blue-600 text-white',
  },
  {
    id: 'color_game',
    label: 'Color Game',
    subtitle: 'Red·Grn·Vio',
    icon: Palette,
    iconWrap: 'bg-gradient-to-br from-red-500 to-orange-500 text-white',
  },
  {
    id: 'sands_of_amun',
    label: 'Sands of Amun',
    subtitle: '3×3 Slot',
    icon: Sun,
    iconWrap: 'bg-gradient-to-br from-amber-400 via-yellow-500 to-orange-600 text-stone-950',
  },
];

export function GamesHub({
  user,
  siteSettings,
  gameHouseEdges,
  recentBets,
  onSelectGame,
  onLaunchGame,
  onOpenFairness,
}: GamesHubProps) {
  const [muted, setMuted] = useState(soundFX.muted);

  const getEdge = (game: GameType) =>
    gameHouseEdges?.[game] ?? DEFAULT_GAME_HOUSE_EDGES[game];

  const toggleMute = () => {
    soundFX.muted = !soundFX.muted;
    setMuted(soundFX.muted);
  };

  const openGame = (id: GameType) => {
    if (onLaunchGame) {
      onLaunchGame(id);
    } else if (onSelectGame) {
      onSelectGame(id);
    }
  };

  return (
    <div className="space-y-6 animate-fade-up max-w-6xl mx-auto pb-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-xs font-mono text-amber-600 dark:text-amber-400 font-semibold">
            Provably Fair Originals
          </div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-stone-950 dark:text-white tracking-tight">
            Casino
          </h1>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={toggleMute}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white hover:bg-stone-100 dark:bg-[#18171A] dark:hover:bg-[#221F25] border border-stone-200 dark:border-amber-500/[0.14] text-xs font-medium text-stone-700 dark:text-stone-300 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            {muted ? (
              <VolumeX className="w-3.5 h-3.5 text-rose-500" />
            ) : (
              <Volume2 className="w-3.5 h-3.5 text-emerald-500 dark:text-emerald-400" />
            )}
            <span>{muted ? 'Muted' : 'Sound On'}</span>
          </button>

          <button
            type="button"
            onClick={() => onOpenFairness(null)}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white hover:bg-stone-100 dark:bg-[#18171A] dark:hover:bg-[#221F25] border border-stone-200 dark:border-amber-500/[0.14] text-xs font-medium text-stone-800 dark:text-stone-200 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            <ShieldCheck className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
            <span>Provably Fair</span>
          </button>
        </div>
      </div>

      {/* 11 Provably Fair Games Grid — clicking opens dedicated Game Window */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3">
        {GAME_CARDS.map((card) => {
          const Icon = card.icon;
          const isPaused = Boolean(siteSettings?.disabledGames?.includes(card.id));
          const rtp = (100 - getEdge(card.id)).toFixed(1);
          return (
            <button
              key={card.id}
              type="button"
              disabled={isPaused && !user?.isAdmin}
              onClick={() => openGame(card.id)}
              className={`group text-left rounded-xl border border-stone-200 dark:border-amber-500/[0.14] bg-white dark:bg-[#18171A] hover:border-amber-500/50 dark:hover:border-amber-400/50 p-4 flex flex-col justify-between gap-4 valence-card-hover transition-colors ${
                isPaused && !user?.isAdmin ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div
                  className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 transition-transform duration-150 group-hover:scale-105 shadow-xs ${card.iconWrap}`}
                >
                  <Icon className="w-4 h-4" />
                </div>
                <span
                  className={`font-mono tabular-nums text-[11px] font-medium ${
                    isPaused
                      ? 'text-red-600 dark:text-red-400'
                      : 'text-stone-500 dark:text-stone-400'
                  }`}
                >
                  {isPaused ? 'Paused' : `${rtp}% RTP`}
                </span>
              </div>

              <div>
                <div className="font-display text-sm font-bold text-stone-950 dark:text-white flex items-center justify-between gap-2">
                  <span className="truncate">{card.label}</span>
                  <ArrowRight className="w-3.5 h-3.5 text-stone-400 group-hover:text-amber-500 group-hover:translate-x-0.5 transition-all shrink-0" />
                </div>
                <div className="text-xs font-mono text-stone-500 dark:text-stone-400 mt-0.5">
                  {card.subtitle}
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Live Provably Fair Bets Verifier */}
      <div className="bg-white dark:bg-[#18171A] border border-stone-200 dark:border-amber-500/[0.14] rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-stone-200 dark:border-amber-500/[0.12] flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-stone-950 dark:text-white">
            Live Provably Fair Bets
          </h2>
          <span className="text-xs text-stone-500 dark:text-stone-400">
            Click any bet to verify cryptographic proof
          </span>
        </div>

        {recentBets.length === 0 ? (
          <div className="p-8 text-center text-sm text-stone-500 dark:text-stone-400">
            No bets recorded yet. Open any game above to place a wager.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-stone-200 dark:border-amber-500/[0.12] text-[11px] font-medium text-stone-500 dark:text-stone-400 bg-stone-50/70 dark:bg-[#111113]">
                  <th className="py-2.5 px-4">Game</th>
                  <th className="py-2.5 px-4">Player</th>
                  <th className="py-2.5 px-4 text-right">Wager</th>
                  <th className="py-2.5 px-4 text-right">Multiplier</th>
                  <th className="py-2.5 px-4 text-right">Payout</th>
                  <th className="py-2.5 px-4">Outcome</th>
                  <th className="py-2.5 px-4 text-right">Proof</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-200 dark:divide-amber-500/[0.08] text-xs">
                {recentBets.slice(0, 20).map((b) => (
                  <tr
                    key={b.id}
                    className="hover:bg-stone-50 dark:hover:bg-white/[0.03] transition-colors"
                  >
                    <td className="py-2.5 px-4 font-medium capitalize text-stone-900 dark:text-stone-200">
                      {b.game.replace(/_/g, ' ')}
                      {b.walletType === 'rain' && (
                        <span className="ml-1.5 text-[10px] font-mono text-cyan-600 dark:text-cyan-400">
                          · Rain
                        </span>
                      )}
                      {b.walletType === 'bonus' && (
                        <span className="ml-1.5 text-[10px] font-mono text-violet-600 dark:text-violet-400">
                          · Bonus
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-stone-700 dark:text-stone-300">
                      <span className="inline-flex items-center gap-2">
                        <PlayerAvatar username={b.username} avatarUrl={b.avatarUrl} size="xs" />
                        <span className="truncate max-w-[140px]">{b.username}</span>
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-stone-800 dark:text-stone-200">
                      <span className="inline-flex items-center justify-end gap-1.5">
                        <CurrencyBadge currency="USDT" size="sm" />
                        {formatCryptoAmount(b.betAmount, 'USDT')} USDT
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-stone-700 dark:text-stone-300">
                      {b.multiplier.toFixed(2)}x
                      {b.qualifiesForWager && (
                        <span
                          className="ml-1 text-[10px] text-emerald-600 dark:text-emerald-400"
                          title="Counted toward wager playthrough"
                        >
                          ✓
                        </span>
                      )}
                    </td>
                    <td
                      className={`py-2.5 px-4 text-right font-mono tabular-nums font-medium ${
                        b.won
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : b.multiplier === 1
                            ? 'text-cyan-600 dark:text-cyan-300'
                            : 'text-stone-500 dark:text-stone-400'
                      }`}
                    >
                      {formatCryptoAmount(b.payoutAmount, 'USDT')} USDT
                    </td>
                    <td className="py-2.5 px-4 text-stone-600 dark:text-stone-400 max-w-[220px] truncate">
                      {b.summary}
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => onOpenFairness(b)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-stone-100 hover:bg-amber-400 hover:text-stone-950 dark:bg-[#221F25] dark:hover:bg-amber-400 border border-stone-200 dark:border-amber-500/[0.14] text-[11px] font-medium text-amber-700 dark:text-amber-300 dark:hover:text-stone-950 cursor-pointer transition-colors"
                      >
                        <Search className="w-3 h-3" />
                        Inspect
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
