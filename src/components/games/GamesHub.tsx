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
  Sparkles,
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
} from '../../types';
import { CurrencyBadge, formatCryptoAmount, formatUsd } from '../CryptoIcon';
import { PlayerAvatar } from '../PlayerAvatar';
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
};

interface GamesHubProps {
  user: ClientUser | null;
  siteSettings?: SiteSettings;
  rates: RainConfig['rates'];
  gameHouseEdges?: GameHouseEdges;
  promoBanners?: PromoBannerConfig[];
  recentBets: BetRecord[];
  activeGame?: GameType;
  onSelectGame?: (game: GameType) => void;
  onUserUpdate: (u: ClientUser) => void;
  onBetCompleted: (b: BetRecord) => void;
  onRequireAuth: () => void;
  onNavigateSection?: (s: 'home' | 'games' | 'rain' | 'wallet' | 'security') => void;
  onOpenFairness: (bet: BetRecord | null) => void;
}

const GAME_TABS: {
  id: GameType;
  label: string;
  subtitle: string;
  icon: typeof Gem;
  activeClass: string;
  iconWrap: string;
}[] = [
  {
    id: 'mines',
    label: 'Mines',
    subtitle: 'Gems & Traps',
    icon: Gem,
    activeClass:
      'bg-gradient-to-r from-emerald-500/20 to-teal-500/10 border-emerald-500 text-emerald-800 dark:text-emerald-300 shadow-xs',
    iconWrap: 'bg-gradient-to-br from-emerald-400 to-teal-500 text-slate-950',
  },
  {
    id: 'dice',
    label: 'Dice',
    subtitle: '0.00–99.99',
    icon: Dices,
    activeClass:
      'bg-gradient-to-r from-cyan-500/20 to-sky-500/10 border-cyan-500 text-cyan-800 dark:text-cyan-300 shadow-xs',
    iconWrap: 'bg-gradient-to-br from-cyan-400 to-sky-500 text-slate-950',
  },
  {
    id: 'tower',
    label: 'Tower',
    subtitle: '8-Tier Climb',
    icon: Building2,
    activeClass:
      'bg-gradient-to-r from-amber-500/20 to-orange-500/10 border-amber-500 text-amber-800 dark:text-amber-300 shadow-xs',
    iconWrap: 'bg-gradient-to-br from-amber-400 to-orange-500 text-slate-950',
  },
  {
    id: 'blackjack',
    label: 'Blackjack',
    subtitle: 'Pays 3 : 2',
    icon: Spade,
    activeClass:
      'bg-gradient-to-r from-violet-500/20 to-fuchsia-500/10 border-violet-500 text-violet-800 dark:text-violet-300 shadow-xs',
    iconWrap: 'bg-gradient-to-br from-violet-500 to-fuchsia-600 text-white',
  },
  {
    id: 'baccarat',
    label: 'Baccarat',
    subtitle: 'Punto Banco',
    icon: Crown,
    activeClass:
      'bg-gradient-to-r from-rose-500/20 to-pink-500/10 border-rose-500 text-rose-800 dark:text-rose-300 shadow-xs',
    iconWrap: 'bg-gradient-to-br from-rose-500 to-pink-600 text-white',
  },
  {
    id: 'limbo',
    label: 'Limbo',
    subtitle: 'Target Mult',
    icon: Rocket,
    activeClass:
      'bg-gradient-to-r from-indigo-500/20 to-blue-500/10 border-indigo-500 text-indigo-800 dark:text-indigo-300 shadow-xs',
    iconWrap: 'bg-gradient-to-br from-indigo-500 to-blue-600 text-white',
  },
  {
    id: 'keno',
    label: 'Keno',
    subtitle: 'Pick 1–10',
    icon: Grid3X3,
    activeClass:
      'bg-gradient-to-r from-teal-500/20 to-emerald-500/10 border-teal-500 text-teal-800 dark:text-teal-300 shadow-xs',
    iconWrap: 'bg-gradient-to-br from-teal-400 to-emerald-600 text-slate-950',
  },
  {
    id: 'crash',
    label: 'Crash',
    subtitle: 'Auto Cashout',
    icon: TrendingUp,
    activeClass:
      'bg-gradient-to-r from-orange-500/20 to-rose-500/10 border-orange-500 text-orange-800 dark:text-orange-300 shadow-xs',
    iconWrap: 'bg-gradient-to-br from-orange-500 to-rose-600 text-white',
  },
  {
    id: 'slide',
    label: 'Slide',
    subtitle: 'Reel Target',
    icon: SlidersHorizontal,
    activeClass:
      'bg-gradient-to-r from-sky-500/20 to-indigo-500/10 border-sky-500 text-sky-800 dark:text-sky-300 shadow-xs',
    iconWrap: 'bg-gradient-to-br from-sky-400 to-indigo-600 text-white',
  },
  {
    id: 'color_game',
    label: 'Color Game',
    subtitle: 'Red·Grn·Vio',
    icon: Palette,
    activeClass:
      'bg-gradient-to-r from-fuchsia-500/20 to-rose-500/10 border-fuchsia-500 text-fuchsia-800 dark:text-fuchsia-300 shadow-xs',
    iconWrap: 'bg-gradient-to-br from-fuchsia-500 to-rose-500 text-white',
  },
];

export function GamesHub({
  user,
  siteSettings,
  rates,
  gameHouseEdges,
  promoBanners = [],
  recentBets,
  activeGame: controlledGame,
  onSelectGame,
  onUserUpdate,
  onBetCompleted,
  onRequireAuth,
  onNavigateSection,
  onOpenFairness,
}: GamesHubProps) {
  const [internalGame, setInternalGame] = useState<GameType>('mines');
  const activeGame = controlledGame ?? internalGame;
  const setActiveGame = onSelectGame ?? setInternalGame;
  const [muted, setMuted] = useState(soundFX.muted);
  const getEdge = (game: GameType) =>
    gameHouseEdges?.[game] ?? DEFAULT_GAME_HOUSE_EDGES[game];
  const isActiveGameDisabled = Boolean(siteSettings?.disabledGames?.includes(activeGame));

  const toggleMute = () => {
    soundFX.muted = !soundFX.muted;
    setMuted(soundFX.muted);
  };

  const visibleBanners = promoBanners.filter((b) => b.enabled);
  const rainWagerLeft = user?.rainWagerRemainingUsd || 0;
  const bonusWagerLeft = user?.bonusWagerRemainingUsd || 0;

  return (
    <div className="space-y-3.5 animate-fade-up">
      {visibleBanners.length > 0 && (
        <div
          className={`grid gap-2.5 ${
            visibleBanners.length > 1 ? 'grid-cols-1 md:grid-cols-2' : 'grid-cols-1'
          }`}
        >
          {visibleBanners.map((banner) => {
            const isAurora = banner.accentColor === 'aurora';
            const isAmberBanner = banner.accentColor === 'amber';
            return (
              <div
                key={banner.id}
                className={`rounded-xl border px-4 py-3 flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-[#0E1324] ${
                  isAurora
                    ? 'border-violet-500/45'
                    : isAmberBanner
                      ? 'border-amber-400/45'
                      : 'border-emerald-500/45'
                }`}
              >
                <div className="space-y-0.5 flex-1 min-w-[210px]">
                  <div
                    className={`inline-flex items-center gap-1.5 text-[11px] font-mono font-bold ${
                      isAurora
                        ? 'text-violet-600 dark:text-violet-400'
                        : isAmberBanner
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    <Sparkles className="w-3 h-3" />
                    <span>{banner.badge}</span>
                  </div>
                  <h2 className="text-base sm:text-lg font-extrabold text-slate-950 dark:text-white tracking-tight leading-snug">
                    {banner.title}
                  </h2>
                  {banner.subtitle && (
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-snug max-w-2xl">
                      {banner.subtitle}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (!user && banner.ctaTarget === 'wallet') {
                      onRequireAuth();
                      return;
                    }
                    if (onNavigateSection) {
                      onNavigateSection(banner.ctaTarget || 'wallet');
                    }
                  }}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg font-bold text-xs whitespace-nowrap shrink-0 cursor-pointer transition-all ${
                    isAurora
                      ? 'bg-gradient-to-r from-violet-600 to-cyan-500 hover:brightness-110 text-white'
                      : isAmberBanner
                        ? 'bg-gradient-to-r from-amber-400 to-orange-400 hover:brightness-105 text-slate-950'
                        : 'bg-gradient-to-r from-emerald-400 to-teal-400 hover:brightness-105 text-slate-950'
                  }`}
                >
                  <span>{banner.ctaText || 'Open 3 Wallets'}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="grid grid-cols-2 sm:grid-cols-5 lg:grid-cols-5 gap-1.5 flex-1 min-w-[260px]">
          {GAME_TABS.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeGame === tab.id;
            const isPaused = Boolean(siteSettings?.disabledGames?.includes(tab.id));
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveGame(tab.id)}
                className={`group flex items-center gap-2 px-2.5 py-2 rounded-xl border text-left transition-all duration-150 cursor-pointer ${
                  isActive
                    ? tab.activeClass
                    : 'bg-white dark:bg-[#0E1324] border-slate-200 dark:border-indigo-300/[0.1] text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-indigo-300/25 hover:bg-slate-50 dark:hover:bg-[#141B32] hover:-translate-y-0.5'
                } ${isPaused ? 'opacity-60' : ''}`}
              >
                <div className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 transition-transform duration-150 group-hover:scale-105 ${tab.iconWrap}`}>
                  <Icon className="w-3.5 h-3.5" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold leading-tight whitespace-nowrap">{tab.label}</div>
                  <div
                    className={`text-[10px] font-mono truncate ${
                      isPaused
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {isPaused ? 'Paused' : tab.subtitle}
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={toggleMute}
            className="flex items-center gap-1.5 px-2.5 py-2 rounded-xl bg-white hover:bg-slate-100 dark:bg-[#0E1324] dark:hover:bg-[#141B32] border border-slate-200 dark:border-indigo-300/[0.1] text-xs font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            title={muted ? 'Unmute game sounds' : 'Mute game sounds'}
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
            className="flex items-center gap-1.5 px-2.5 py-2 rounded-xl bg-white hover:bg-slate-100 dark:bg-[#0E1324] dark:hover:bg-[#141B32] border border-slate-200 dark:border-indigo-300/[0.1] text-xs font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            <ShieldCheck className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
            <span>Provably Fair</span>
          </button>
        </div>
      </div>

      {siteSettings && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-600 dark:text-slate-400 bg-white/70 dark:bg-[#0E1324]/70 border border-slate-200 dark:border-indigo-300/[0.1] rounded-lg px-3.5 py-1.5">
          <span>
            Table Limits: ${siteSettings.minBetUsdt.toFixed(2)} – $
            {siteSettings.maxBetUsdt.toLocaleString('en-US')} USDT
          </span>
          <span>
            Max Payout: ${siteSettings.maxPayoutUsdt.toLocaleString('en-US')} USDT · House Edge:{' '}
            {getEdge(activeGame)}%
          </span>
        </div>
      )}

      {isActiveGameDisabled && (
        <div className="rounded-xl border border-amber-500/45 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-800 dark:text-amber-300">
          {user?.isAdmin
            ? `This game (${activeGame.replace('_', ' ')}) is paused for players. Admin preview active.`
            : `This game (${activeGame.replace('_', ' ')}) is temporarily paused by site administrators.`}
        </div>
      )}

      <div key={activeGame} className="animate-game-pop">
        {activeGame === 'mines' && (
          <MinesGame
            user={user}
            rates={rates}
            houseEdge={getEdge('mines')}
            onUserUpdate={onUserUpdate}
            onBetCompleted={onBetCompleted}
            onRequireAuth={onRequireAuth}
          />
        )}
        {activeGame === 'dice' && (
          <DiceGame
            user={user}
            rates={rates}
            houseEdge={getEdge('dice')}
            onUserUpdate={onUserUpdate}
            onBetCompleted={onBetCompleted}
            onRequireAuth={onRequireAuth}
          />
        )}
        {activeGame === 'tower' && (
          <TowerGame
            user={user}
            rates={rates}
            houseEdge={getEdge('tower')}
            onUserUpdate={onUserUpdate}
            onBetCompleted={onBetCompleted}
            onRequireAuth={onRequireAuth}
          />
        )}
        {activeGame === 'blackjack' && (
          <BlackjackGame
            user={user}
            rates={rates}
            houseEdge={getEdge('blackjack')}
            onUserUpdate={onUserUpdate}
            onBetCompleted={onBetCompleted}
            onRequireAuth={onRequireAuth}
          />
        )}
        {activeGame === 'baccarat' && (
          <BaccaratGame
            user={user}
            rates={rates}
            houseEdge={getEdge('baccarat')}
            onUserUpdate={onUserUpdate}
            onBetCompleted={onBetCompleted}
            onRequireAuth={onRequireAuth}
          />
        )}
        {activeGame === 'limbo' && (
          <LimboGame
            user={user}
            rates={rates}
            houseEdge={getEdge('limbo')}
            onUserUpdate={onUserUpdate}
            onBetCompleted={onBetCompleted}
            onRequireAuth={onRequireAuth}
          />
        )}
        {activeGame === 'keno' && (
          <KenoGame
            user={user}
            rates={rates}
            houseEdge={getEdge('keno')}
            onUserUpdate={onUserUpdate}
            onBetCompleted={onBetCompleted}
            onRequireAuth={onRequireAuth}
          />
        )}
        {activeGame === 'crash' && (
          <CrashGame
            user={user}
            rates={rates}
            houseEdge={getEdge('crash')}
            onUserUpdate={onUserUpdate}
            onBetCompleted={onBetCompleted}
            onRequireAuth={onRequireAuth}
          />
        )}
        {activeGame === 'slide' && (
          <SlideGame
            user={user}
            rates={rates}
            houseEdge={getEdge('slide')}
            onUserUpdate={onUserUpdate}
            onBetCompleted={onBetCompleted}
            onRequireAuth={onRequireAuth}
          />
        )}
        {activeGame === 'color_game' && (
          <ColorGame
            user={user}
            rates={rates}
            houseEdge={getEdge('color_game')}
            onUserUpdate={onUserUpdate}
            onBetCompleted={onBetCompleted}
            onRequireAuth={onRequireAuth}
          />
        )}
      </div>

      {user && (rainWagerLeft > 0.005 || bonusWagerLeft > 0.005) && (
        <div className="bg-white dark:bg-[#0E1324] border border-slate-200 dark:border-indigo-300/[0.1] rounded-xl px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs shadow-xs dark:shadow-none">
          <span className="text-slate-700 dark:text-slate-300">
            Wallet unlock playthrough on bets with{' '}
            <span className="font-mono text-cyan-600 dark:text-cyan-400">≥ 1.20x multiplier</span>{' '}
            (Deposited Main Wallet USDT: 0x):
          </span>
          <span className="font-mono tabular-nums font-semibold">
            {rainWagerLeft > 0.005 && (
              <span className="text-cyan-700 dark:text-cyan-300">
                Rain Wallet Left: {formatUsd(rainWagerLeft)}
              </span>
            )}
            {rainWagerLeft > 0.005 && bonusWagerLeft > 0.005 ? ' · ' : ''}
            {bonusWagerLeft > 0.005 && (
              <span className="text-violet-700 dark:text-violet-300">
                Bonus Wallet Left: {formatUsd(bonusWagerLeft)}
              </span>
            )}
          </span>
        </div>
      )}

      <div className="bg-white dark:bg-[#0E1324] border border-slate-200 dark:border-indigo-300/[0.12] rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-indigo-300/[0.1] flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-950 dark:text-white">
            Live Provably Fair Bets
          </h3>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Click any bet to verify cryptographic proof
          </span>
        </div>

        {recentBets.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
            No bets recorded yet. Place a wager on any game above to verify live provable fairness.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-indigo-300/[0.1] text-[11px] font-medium text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-[#090D1A]">
                  <th className="py-2.5 px-4">Game</th>
                  <th className="py-2.5 px-4">Player</th>
                  <th className="py-2.5 px-4 text-right">Wager</th>
                  <th className="py-2.5 px-4 text-right">Multiplier</th>
                  <th className="py-2.5 px-4 text-right">Payout</th>
                  <th className="py-2.5 px-4">Outcome</th>
                  <th className="py-2.5 px-4 text-right">Proof</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-indigo-300/[0.08] text-xs">
                {recentBets.slice(0, 20).map((b) => (
                  <tr
                    key={b.id}
                    className="hover:bg-slate-50 dark:hover:bg-white/[0.03] transition-colors"
                  >
                    <td className="py-2.5 px-4 font-medium capitalize text-slate-900 dark:text-slate-200">
                      {b.game.replace('_', ' ')}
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
                    <td className="py-2.5 px-4 text-slate-700 dark:text-slate-300">
                      <span className="inline-flex items-center gap-2">
                        <PlayerAvatar username={b.username} avatarUrl={b.avatarUrl} size="xs" />
                        <span className="truncate max-w-[140px]">{b.username}</span>
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                      <span className="inline-flex items-center justify-end gap-1.5">
                        <CurrencyBadge currency="USDT" size="sm" />
                        {formatCryptoAmount(b.betAmount, 'USDT')} USDT
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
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
                            : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {formatCryptoAmount(b.payoutAmount, 'USDT')} USDT
                    </td>
                    <td className="py-2.5 px-4 text-slate-600 dark:text-slate-400 max-w-[220px] truncate">
                      {b.summary}
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => onOpenFairness(b)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-100 hover:bg-cyan-500 hover:text-slate-950 dark:bg-[#141B32] dark:hover:bg-cyan-500 border border-slate-200 dark:border-indigo-300/[0.12] text-[11px] font-medium text-cyan-700 dark:text-cyan-300 dark:hover:text-slate-950 cursor-pointer transition-colors"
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
