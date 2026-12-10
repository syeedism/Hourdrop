import { useState } from 'react';
import {
  ArrowRight,
  Building2,
  Crown,
  Dices,
  Gem,
  Grid3X3,
  Rocket,
  Search,
  ShieldCheck,
  Spade,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { soundFX } from '../../lib/sound';
import type { BetRecord, ClientUser, GameType, PromoBannerConfig, RainConfig } from '../../types';
import { CurrencyBadge, formatCryptoAmount, formatUsd } from '../CryptoIcon';
import { PlayerAvatar } from '../PlayerAvatar';
import { MinesGame } from './MinesGame';
import { DiceGame } from './DiceGame';
import { TowerGame } from './TowerGame';
import { BlackjackGame } from './BlackjackGame';
import { BaccaratGame } from './BaccaratGame';
import { LimboGame } from './LimboGame';
import { KenoGame } from './KenoGame';

interface GamesHubProps {
  user: ClientUser | null;
  rates: RainConfig['rates'];
  promoBanners?: PromoBannerConfig[];
  recentBets: BetRecord[];
  onUserUpdate: (u: ClientUser) => void;
  onBetCompleted: (b: BetRecord) => void;
  onRequireAuth: () => void;
  onNavigateSection?: (s: 'games' | 'rain' | 'wallet' | 'security') => void;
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
      'bg-gradient-to-br from-emerald-500/20 via-teal-500/10 to-white dark:from-emerald-500/25 dark:via-teal-500/15 dark:to-[#1A202E] border-emerald-500/60 dark:border-emerald-400/70 text-emerald-700 dark:text-emerald-300 shadow-[0_0_20px_-6px_rgba(16,185,129,0.35)]',
    iconWrap: 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-400',
  },
  {
    id: 'dice',
    label: 'Dice',
    subtitle: '0.00–99.99',
    icon: Dices,
    activeClass:
      'bg-gradient-to-br from-cyan-500/20 via-sky-500/10 to-white dark:from-cyan-500/25 dark:via-sky-500/15 dark:to-[#1A202E] border-cyan-500/60 dark:border-cyan-400/70 text-cyan-700 dark:text-cyan-300 shadow-[0_0_20px_-6px_rgba(6,182,212,0.35)]',
    iconWrap: 'bg-cyan-500/20 text-cyan-600 dark:text-cyan-400',
  },
  {
    id: 'tower',
    label: 'Tower',
    subtitle: '8-Tier Climb',
    icon: Building2,
    activeClass:
      'bg-gradient-to-br from-amber-500/20 via-orange-500/10 to-white dark:from-amber-500/25 dark:via-orange-500/15 dark:to-[#1A202E] border-amber-500/60 dark:border-amber-400/70 text-amber-700 dark:text-amber-300 shadow-[0_0_20px_-6px_rgba(245,158,11,0.35)]',
    iconWrap: 'bg-amber-500/20 text-amber-600 dark:text-amber-400',
  },
  {
    id: 'blackjack',
    label: 'Blackjack',
    subtitle: 'Pays 3 : 2',
    icon: Spade,
    activeClass:
      'bg-gradient-to-br from-violet-500/20 via-fuchsia-500/10 to-white dark:from-violet-500/25 dark:via-fuchsia-500/15 dark:to-[#1A202E] border-violet-500/60 dark:border-violet-400/70 text-violet-700 dark:text-violet-300 shadow-[0_0_20px_-6px_rgba(139,92,246,0.35)]',
    iconWrap: 'bg-violet-500/20 text-violet-600 dark:text-violet-400',
  },
  {
    id: 'baccarat',
    label: 'Baccarat',
    subtitle: 'Punto Banco',
    icon: Crown,
    activeClass:
      'bg-gradient-to-br from-rose-500/20 via-amber-500/10 to-white dark:from-rose-500/25 dark:via-amber-500/15 dark:to-[#1A202E] border-rose-500/60 dark:border-rose-400/70 text-rose-700 dark:text-rose-300 shadow-[0_0_20px_-6px_rgba(244,63,94,0.35)]',
    iconWrap: 'bg-rose-500/20 text-rose-600 dark:text-rose-400',
  },
  {
    id: 'limbo',
    label: 'Limbo',
    subtitle: 'Target Mult',
    icon: Rocket,
    activeClass:
      'bg-gradient-to-br from-indigo-500/20 via-cyan-500/10 to-white dark:from-indigo-500/25 dark:via-cyan-500/15 dark:to-[#1A202E] border-indigo-500/60 dark:border-indigo-400/70 text-indigo-700 dark:text-indigo-300 shadow-[0_0_20px_-6px_rgba(99,102,241,0.35)]',
    iconWrap: 'bg-indigo-500/20 text-indigo-600 dark:text-indigo-400',
  },
  {
    id: 'keno',
    label: 'Keno',
    subtitle: 'Pick 1–10',
    icon: Grid3X3,
    activeClass:
      'bg-gradient-to-br from-teal-500/20 via-emerald-500/10 to-white dark:from-teal-500/25 dark:via-emerald-500/15 dark:to-[#1A202E] border-teal-500/60 dark:border-teal-400/70 text-teal-700 dark:text-teal-300 shadow-[0_0_20px_-6px_rgba(20,184,166,0.35)]',
    iconWrap: 'bg-teal-500/20 text-teal-600 dark:text-teal-400',
  },
];

export function GamesHub({
  user,
  rates,
  promoBanners = [],
  recentBets,
  onUserUpdate,
  onBetCompleted,
  onRequireAuth,
  onNavigateSection,
  onOpenFairness,
}: GamesHubProps) {
  const [activeGame, setActiveGame] = useState<GameType>('mines');
  const [muted, setMuted] = useState(soundFX.muted);

  const toggleMute = () => {
    soundFX.muted = !soundFX.muted;
    setMuted(soundFX.muted);
  };

  const visibleBanners = promoBanners.filter((b) => b.enabled);
  const rainWagerLeft = user?.rainWagerRemainingUsd || 0;
  const bonusWagerLeft = user?.bonusWagerRemainingUsd || 0;

  return (
    <div className="space-y-3.5">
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
                className={`relative overflow-hidden rounded-xl border px-4 py-3 flex flex-wrap items-center justify-between gap-3 ${
                  isAurora
                    ? 'bg-gradient-to-r from-emerald-500/15 via-cyan-500/15 to-amber-500/15 dark:from-emerald-500/25 dark:via-cyan-500/20 dark:to-amber-500/25 border-cyan-500/45 dark:border-cyan-400/50 shadow-[0_8px_28px_-12px_rgba(6,182,212,0.35)]'
                    : isAmberBanner
                      ? 'bg-gradient-to-r from-amber-500/15 via-white to-amber-50/70 dark:via-[#131722] dark:to-[#1A202E] border-amber-500/40'
                      : 'bg-gradient-to-r from-emerald-500/15 via-white to-emerald-50/70 dark:via-[#131722] dark:to-[#1A202E] border-emerald-500/40'
                }`}
              >
                {isAurora && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_15%_20%,rgba(16,185,129,0.18),transparent_42%),radial-gradient(circle_at_85%_80%,rgba(245,158,11,0.18),transparent_45%)]"
                  />
                )}
                <div className="relative space-y-0.5 flex-1 min-w-[210px]">
                  <div
                    className={`inline-flex items-center gap-1.5 text-[10px] font-mono font-bold uppercase tracking-wider ${
                      isAurora
                        ? 'text-cyan-700 dark:text-cyan-300'
                        : isAmberBanner
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-emerald-700 dark:text-emerald-400'
                    }`}
                  >
                    <Sparkles className="w-3 h-3" />
                    <span>{banner.badge}</span>
                  </div>
                  <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white tracking-tight leading-snug">
                    {banner.title}
                  </h2>
                  {banner.subtitle && (
                    <p className="text-xs text-slate-700 dark:text-slate-200 leading-snug max-w-2xl">
                      {banner.subtitle}
                    </p>
                  )}
                  {isAurora && (
                    <div className="pt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10px] font-mono">
                      <span className="text-emerald-700 dark:text-emerald-300 font-semibold">
                        Main Wallet: 0x Wager
                      </span>
                      <span className="text-cyan-700 dark:text-cyan-300 font-semibold">
                        Rain Wallet: Transferable
                      </span>
                      <span className="text-amber-700 dark:text-amber-300 font-semibold">
                        Bonus Wallet: Transferable
                      </span>
                    </div>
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
                  className={`relative inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl font-bold text-xs whitespace-nowrap shrink-0 cursor-pointer transition-all ${
                    isAurora
                      ? 'bg-gradient-to-r from-emerald-400 via-cyan-400 to-amber-300 hover:brightness-110 text-slate-950 shadow-lg'
                      : isAmberBanner
                        ? 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                        : 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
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
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-1.5 flex-1 min-w-[260px]">
          {GAME_TABS.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeGame === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveGame(tab.id)}
                className={`flex items-center gap-2 px-2.5 py-2 rounded-xl border text-left transition-all duration-150 cursor-pointer ${
                  isActive
                    ? tab.activeClass
                    : 'bg-white dark:bg-[#131722] border-slate-200 dark:border-slate-800/90 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700 hover:bg-slate-50 dark:hover:bg-[#181E2C] shadow-xs dark:shadow-none'
                }`}
              >
                <div className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${tab.iconWrap}`}>
                  <Icon className="w-3.5 h-3.5" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold leading-tight whitespace-nowrap">{tab.label}</div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400 font-mono truncate">
                    {tab.subtitle}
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
            className="flex items-center gap-1.5 px-2.5 py-2 rounded-xl bg-white hover:bg-slate-100 dark:bg-[#131722] dark:hover:bg-[#1A202E] border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap shrink-0 cursor-pointer shadow-xs dark:shadow-none"
            title={muted ? 'Unmute game sounds' : 'Mute game sounds'}
          >
            {muted ? (
              <VolumeX className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
            ) : (
              <Volume2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            )}
            <span>{muted ? 'Muted' : 'Sound On'}</span>
          </button>

          <button
            type="button"
            onClick={() => onOpenFairness(null)}
            className="flex items-center gap-1.5 px-2.5 py-2 rounded-xl bg-white hover:bg-slate-100 dark:bg-[#131722] dark:hover:bg-[#1A202E] border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap shrink-0 cursor-pointer shadow-xs dark:shadow-none"
          >
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            <span>Provably Fair</span>
          </button>
        </div>
      </div>

      <div key={activeGame} className="animate-game-pop">
        {activeGame === 'mines' && (
          <MinesGame
            user={user}
            rates={rates}
            onUserUpdate={onUserUpdate}
            onBetCompleted={onBetCompleted}
            onRequireAuth={onRequireAuth}
          />
        )}
        {activeGame === 'dice' && (
          <DiceGame
            user={user}
            rates={rates}
            onUserUpdate={onUserUpdate}
            onBetCompleted={onBetCompleted}
            onRequireAuth={onRequireAuth}
          />
        )}
        {activeGame === 'tower' && (
          <TowerGame
            user={user}
            rates={rates}
            onUserUpdate={onUserUpdate}
            onBetCompleted={onBetCompleted}
            onRequireAuth={onRequireAuth}
          />
        )}
        {activeGame === 'blackjack' && (
          <BlackjackGame
            user={user}
            rates={rates}
            onUserUpdate={onUserUpdate}
            onBetCompleted={onBetCompleted}
            onRequireAuth={onRequireAuth}
          />
        )}
        {activeGame === 'baccarat' && (
          <BaccaratGame
            user={user}
            rates={rates}
            onUserUpdate={onUserUpdate}
            onBetCompleted={onBetCompleted}
            onRequireAuth={onRequireAuth}
          />
        )}
        {activeGame === 'limbo' && (
          <LimboGame
            user={user}
            rates={rates}
            onUserUpdate={onUserUpdate}
            onBetCompleted={onBetCompleted}
            onRequireAuth={onRequireAuth}
          />
        )}
        {activeGame === 'keno' && (
          <KenoGame
            user={user}
            rates={rates}
            onUserUpdate={onUserUpdate}
            onBetCompleted={onBetCompleted}
            onRequireAuth={onRequireAuth}
          />
        )}
      </div>

      {user && (rainWagerLeft > 0.005 || bonusWagerLeft > 0.005) && (
        <div className="bg-white dark:bg-[#131722] border border-slate-200 dark:border-slate-800/80 rounded-xl px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs shadow-xs dark:shadow-none">
          <span className="text-slate-700 dark:text-slate-300">
            Wallet unlock playthrough on bets with{' '}
            <span className="font-mono text-emerald-600 dark:text-emerald-400">≥ 1.20x multiplier</span>{' '}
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
              <span className="text-amber-700 dark:text-amber-300">
                Bonus Wallet Left: {formatUsd(bonusWagerLeft)}
              </span>
            )}
          </span>
        </div>
      )}

      <div className="bg-white dark:bg-[#131722] border border-slate-200 dark:border-slate-800/80 rounded-xl overflow-hidden shadow-xs dark:shadow-none">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800/80 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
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
                <tr className="border-b border-slate-200 dark:border-slate-800/80 text-[11px] font-medium text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-transparent">
                  <th className="py-2.5 px-4">Game</th>
                  <th className="py-2.5 px-4">Player</th>
                  <th className="py-2.5 px-4 text-right">Wager</th>
                  <th className="py-2.5 px-4 text-right">Multiplier</th>
                  <th className="py-2.5 px-4 text-right">Payout</th>
                  <th className="py-2.5 px-4">Outcome</th>
                  <th className="py-2.5 px-4 text-right">Proof</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800/60 text-xs">
                {recentBets.slice(0, 20).map((b) => (
                  <tr
                    key={b.id}
                    className="hover:bg-slate-50 dark:hover:bg-[#1A202E]/50 transition-colors"
                  >
                    <td className="py-2.5 px-4 font-medium capitalize text-slate-800 dark:text-slate-200">
                      {b.game}
                      {b.walletType === 'rain' && (
                        <span className="ml-1.5 text-[10px] font-mono text-cyan-700 dark:text-cyan-300 uppercase">
                          · Rain
                        </span>
                      )}
                      {b.walletType === 'bonus' && (
                        <span className="ml-1.5 text-[10px] font-mono text-amber-600 dark:text-amber-400 uppercase">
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
                            ? 'text-amber-600 dark:text-amber-300'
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
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-100 hover:bg-slate-200 dark:bg-[#1A202E] dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700/80 text-[11px] font-medium text-emerald-700 dark:text-emerald-400 cursor-pointer"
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
