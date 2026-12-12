import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  Building2,
  Clock,
  CloudRain,
  Coins,
  Crown,
  Dices,
  Flame,
  Gamepad2,
  Gem,
  Grid3X3,
  HelpCircle,
  Megaphone,
  Palette,
  Pin,
  Rocket,
  ShieldCheck,
  SlidersHorizontal,
  Spade,
  Sparkles,
  TrendingUp,
  Trophy,
  Wallet,
} from 'lucide-react';
import type {
  ChatMessage,
  ClientUser,
  CoinDropRecord,
  GameType,
  PromoBannerConfig,
  RainConfig,
  RainRound,
  SiteSettings,
  TriviaDropRecord,
  WagerRaceRecord,
} from '../types';
import { formatUsd } from './CryptoIcon';
import { PlayerAvatar } from './PlayerAvatar';
import type { AppSectionId } from './AppSidebar';

interface HomeViewProps {
  user: ClientUser | null;
  siteSettings?: SiteSettings;
  promoBanners: PromoBannerConfig[];
  chatMessages: ChatMessage[];
  pinnedChatMessage: ChatMessage | null;
  coinDrops: CoinDropRecord[];
  triviaDrops: TriviaDropRecord[];
  rainConfig: RainConfig;
  currentRainRound: RainRound | null;
  nextRainAt: number;
  currentWagerRainRound: RainRound | null;
  nextWagerRainAt: number;
  wagerRaces: WagerRaceRecord[];
  onNavigateSection: (s: AppSectionId) => void;
  onLaunchGame: (g: GameType) => void;
  onOpenChat: () => void;
  onRequireAuth: () => void;
}

function formatCountdown(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hrs > 0) return `${hrs}h ${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`;
  return `${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`;
}

const GAME_SHORTCUT_CARDS: {
  id: GameType;
  name: string;
  tagline: string;
  icon: typeof Gem;
  iconBg: string;
  hoverBorder: string;
}[] = [
  {
    id: 'mines',
    name: 'Mines',
    tagline: 'Uncover gems & cash out before hitting traps',
    icon: Gem,
    iconBg: 'bg-gradient-to-br from-emerald-400 to-teal-500 text-slate-950 shadow-sm',
    hoverBorder: 'hover:border-emerald-500/60 dark:hover:border-emerald-400/60',
  },
  {
    id: 'dice',
    name: 'Dice',
    tagline: 'Classic 0.00–99.99 over/under probability roll',
    icon: Dices,
    iconBg: 'bg-gradient-to-br from-cyan-400 to-sky-500 text-slate-950 shadow-sm',
    hoverBorder: 'hover:border-cyan-500/60 dark:hover:border-cyan-400/60',
  },
  {
    id: 'tower',
    name: 'Tower',
    tagline: 'Ascend 8 floors with escalating risk tiers',
    icon: Building2,
    iconBg: 'bg-gradient-to-br from-amber-400 to-orange-500 text-slate-950 shadow-sm',
    hoverBorder: 'hover:border-amber-500/60 dark:hover:border-amber-400/60',
  },
  {
    id: 'blackjack',
    name: 'Blackjack',
    tagline: 'Beat the dealer with 3:2 natural payouts',
    icon: Spade,
    iconBg: 'bg-gradient-to-br from-violet-500 to-fuchsia-600 text-white shadow-sm',
    hoverBorder: 'hover:border-violet-500/60 dark:hover:border-violet-400/60',
  },
  {
    id: 'baccarat',
    name: 'Baccarat',
    tagline: 'Fast Punto Banco draws for Player, Banker, or Tie',
    icon: Crown,
    iconBg: 'bg-gradient-to-br from-rose-500 to-pink-600 text-white shadow-sm',
    hoverBorder: 'hover:border-rose-500/60 dark:hover:border-rose-400/60',
  },
  {
    id: 'limbo',
    name: 'Limbo',
    tagline: 'Set your target multiplier up to 1,000,000x',
    icon: Rocket,
    iconBg: 'bg-gradient-to-br from-indigo-500 to-blue-600 text-white shadow-sm',
    hoverBorder: 'hover:border-indigo-500/60 dark:hover:border-indigo-400/60',
  },
  {
    id: 'keno',
    name: 'Keno',
    tagline: 'Pick up to 10 lucky numbers with risk presets',
    icon: Grid3X3,
    iconBg: 'bg-gradient-to-br from-teal-400 to-emerald-600 text-slate-950 shadow-sm',
    hoverBorder: 'hover:border-teal-500/60 dark:hover:border-teal-400/60',
  },
  {
    id: 'crash',
    name: 'Crash',
    tagline: 'Ride the rising multiplier curve to your auto-cashout',
    icon: TrendingUp,
    iconBg: 'bg-gradient-to-br from-orange-500 to-rose-600 text-white shadow-sm',
    hoverBorder: 'hover:border-orange-500/60 dark:hover:border-orange-400/60',
  },
  {
    id: 'slide',
    name: 'Slide',
    tagline: 'Spin the smooth multiplier reel past your target',
    icon: SlidersHorizontal,
    iconBg: 'bg-gradient-to-br from-sky-400 to-indigo-600 text-white shadow-sm',
    hoverBorder: 'hover:border-sky-500/60 dark:hover:border-sky-400/60',
  },
  {
    id: 'color_game',
    name: 'Color Game',
    tagline: 'Predict Red, Green, or high-payout Violet prism drops',
    icon: Palette,
    iconBg: 'bg-gradient-to-br from-fuchsia-500 to-rose-500 text-white shadow-sm',
    hoverBorder: 'hover:border-fuchsia-500/60 dark:hover:border-fuchsia-400/60',
  },
];

const DEFAULT_HOME_HOUSE_EDGES: Record<GameType, number> = {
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

export function HomeView({
  user,
  siteSettings,
  promoBanners,
  chatMessages,
  pinnedChatMessage,
  coinDrops,
  triviaDrops,
  rainConfig,
  currentRainRound,
  nextRainAt,
  currentWagerRainRound,
  nextWagerRainAt,
  wagerRaces,
  onNavigateSection,
  onLaunchGame,
  onOpenChat,
  onRequireAuth,
}: HomeViewProps) {
  const [now, setNow] = useState(Date.now());
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const enabledPromos = promoBanners.filter((b) => b.enabled);
  const adminNotices = [...chatMessages]
    .filter((m) => m.type === 'admin_notice')
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, 6);

  const liveCoinDrops = coinDrops.filter((c) => c.status === 'LIVE' && c.endsAt > now);
  const liveTrivia = triviaDrops.filter((t) => t.status === 'LIVE' && t.endsAt > now);

  const liveBalanceRainRemaining =
    currentRainRound && currentRainRound.status === 'LIVE' && now < currentRainRound.endsAt
      ? currentRainRound.endsAt - now
      : Math.max(0, nextRainAt - now);

  const liveWagerRainRemaining =
    currentWagerRainRound &&
    currentWagerRainRound.status === 'LIVE' &&
    now < currentWagerRainRound.endsAt
      ? currentWagerRainRound.endsAt - now
      : Math.max(0, nextWagerRainAt - now);

  const liveRace =
    wagerRaces.find((r) => r.status === 'LIVE' && r.endsAt > now) ||
    wagerRaces.find((r) => r.status === 'LIVE') ||
    null;

  const topRaceEntries = liveRace
    ? Object.values(liveRace.entries || {})
        .sort((a, b) => b.wagerUsd - a.wagerUsd)
        .slice(0, 3)
    : [];

  const activeMilestones = (user?.wagerMilestones || []).filter((m) => m.status === 'ACTIVE');

  return (
    <div className="space-y-6 pb-8">
      {/* Chromatic Obsidian Hero Bento */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch animate-fade-up">
        {/* Main Showcase Card (8 cols) */}
        <div className="lg:col-span-8 relative overflow-hidden rounded-2xl border border-slate-200 dark:border-indigo-300/[0.12] bg-white dark:bg-[#0E1324] grid grid-cols-1 md:grid-cols-12 items-stretch">
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 valence-grid-bg opacity-75" />
          <div aria-hidden="true" className="pointer-events-none absolute top-0 left-0 right-0 h-[3px] valence-spectrum-bar z-20" />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-24 -left-16 w-72 h-72 rounded-full bg-cyan-500/12 blur-3xl animate-aurora"
          />

          <div className="md:col-span-7 relative z-10 p-6 sm:p-7 flex flex-col justify-between gap-6">
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-xs font-mono">
                <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                  {siteSettings?.siteName || 'Valence'} Originals
                </span>
                <span aria-hidden="true" className="text-slate-400">·</span>
                <span className="text-slate-600 dark:text-slate-400">Provably Fair Crypto Arcade</span>
              </div>

              <h1 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight text-slate-950 dark:text-white leading-[1.1] text-balance">
                {siteSettings?.heroHeadline || '10 Originals, Hourly Rain Pools & Instant 3-Wallet Play'}
              </h1>

              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-w-xl">
                {siteSettings?.heroSubtitle ||
                  'Review live platform notices, claim hourly balance and wager rain drops, climb active wager races, and launch any game instantly.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => onNavigateSection('games')}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-emerald-400 via-cyan-400 to-sky-400 hover:brightness-105 text-slate-950 font-bold text-xs whitespace-nowrap shrink-0 cursor-pointer shadow-sm transition-all"
              >
                <Gamepad2 className="w-4 h-4" />
                <span>{siteSettings?.heroCtaLabel || 'Play 10 Originals'}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onNavigateSection('rain')}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 hover:brightness-110 text-white font-semibold text-xs whitespace-nowrap shrink-0 cursor-pointer shadow-sm transition-all"
              >
                <CloudRain className="w-4 h-4" />
                <span>Rain &amp; Races</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!user) {
                    onRequireAuth();
                  } else {
                    onNavigateSection('wallet');
                  }
                }}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-[#141B32] dark:hover:bg-[#1B2442] border border-slate-200 dark:border-indigo-300/[0.14] text-slate-800 dark:text-slate-200 font-semibold text-xs whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              >
                <Wallet className="w-4 h-4 text-amber-500 dark:text-amber-400" />
                <span>{user ? 'Open 3 Wallets' : 'Sign In & Claim'}</span>
              </button>
            </div>
          </div>

          {/* Chromatic Obsidian Prism Visual Frame */}
          <div className="md:col-span-5 relative min-h-[190px] md:min-h-full overflow-hidden border-t md:border-t-0 md:border-l border-slate-200 dark:border-indigo-300/[0.1] bg-gradient-to-br from-slate-900 via-[#0E162E] to-[#13112B]">
            {!heroImgFailed ? (
              <img
                src="/src/assets/images/valence_spectrum_hero_1796977447823.jpg"
                alt="Valence chromatic prism refracting emerald, sapphire, coral, and amber light"
                referrerPolicy="no-referrer"
                onError={() => setHeroImgFailed(true)}
                className="w-full h-full object-cover opacity-90 transition-transform duration-700 hover:scale-105"
              />
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center bg-gradient-to-br from-emerald-500/20 via-cyan-500/15 to-violet-500/20">
                <Sparkles className="w-9 h-9 text-cyan-300 mb-2" />
                <span className="font-display text-sm font-bold text-white">Valence Spectrum</span>
              </div>
            )}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#070914]/85 via-[#070914]/25 to-transparent"
            />
            <div className="absolute bottom-3 left-3 right-3 z-10 flex items-center justify-between text-[11px] font-mono text-slate-200">
              <span>HMAC-SHA256 Verified</span>
              <span className="text-emerald-300 font-semibold">Up to 99.5% RTP</span>
            </div>
          </div>
        </div>

        {/* Live Telemetry Instrument Panel (4 cols) */}
        <div className="lg:col-span-4 rounded-2xl border border-slate-200 dark:border-indigo-300/[0.12] bg-white dark:bg-[#0E1324] divide-y divide-slate-200 dark:divide-indigo-300/[0.1] flex flex-col justify-between overflow-hidden">
          <div className="p-4 flex items-center justify-between gap-3 bg-gradient-to-r from-cyan-500/[0.06] to-transparent">
            <div>
              <div className="flex items-center gap-1.5 text-xs font-semibold text-cyan-700 dark:text-cyan-400">
                <CloudRain className="w-3.5 h-3.5" />
                <span>Balance Rain</span>
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                {rainConfig.rewardPercent}% hourly drop
              </div>
            </div>
            <div className="font-mono tabular-nums text-lg font-bold text-slate-950 dark:text-white">
              {formatCountdown(liveBalanceRainRemaining)}
            </div>
          </div>

          <div className="p-4 flex items-center justify-between gap-3 bg-gradient-to-r from-amber-500/[0.06] to-transparent">
            <div>
              <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-600 dark:text-amber-400">
                <Flame className="w-3.5 h-3.5" />
                <span>Wager Rain</span>
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                ${(rainConfig.wagerRainPotUsd || 5).toFixed(2)} equal split
              </div>
            </div>
            <div className="font-mono tabular-nums text-lg font-bold text-slate-950 dark:text-white">
              {formatCountdown(liveWagerRainRemaining)}
            </div>
          </div>

          <div className="p-4 bg-gradient-to-r from-violet-500/[0.08] via-indigo-500/[0.05] to-transparent">
            <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
              <span>{user ? `Account · ${user.username}` : '3-Wallet Architecture'}</span>
              {user?.rainBypassRequirements && (
                <span className="font-mono font-bold text-violet-600 dark:text-amber-300">
                  VIP Rain Pass
                </span>
              )}
            </div>
            <div className="font-mono tabular-nums text-sm font-bold text-slate-950 dark:text-white mt-1">
              {user
                ? `Main ${formatUsd(user.totalBalanceUsd)} · Bonus ${formatUsd(
                    user.bonusBalanceUsdt || 0
                  )}`
                : 'Main · Rain · Bonus USDT'}
            </div>
          </div>
        </div>
      </section>

      {/* Pinned Notice Highlight */}
      {pinnedChatMessage && (
        <section className="rounded-xl border border-amber-500/40 bg-gradient-to-r from-amber-500/[0.08] via-white to-white dark:from-amber-500/[0.1] dark:via-[#0E1324] dark:to-[#0E1324] p-4 sm:p-5 flex flex-wrap items-start justify-between gap-4 animate-fade-up">
          <div className="flex items-start gap-3 min-w-0 flex-1">
            <div className="w-9 h-9 rounded-lg bg-gradient-to-br from-amber-400 to-orange-500 text-slate-950 flex items-center justify-center shrink-0 shadow-xs">
              <Pin className="w-4 h-4" />
            </div>
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                <span className="font-bold text-amber-700 dark:text-amber-400">Pinned Notice</span>
                <span aria-hidden="true">·</span>
                <span>{new Date(pinnedChatMessage.createdAt).toLocaleString()}</span>
              </div>
              {typeof pinnedChatMessage.meta?.title === 'string' && (
                <h2 className="font-display text-sm sm:text-base font-bold text-slate-950 dark:text-white">
                  {pinnedChatMessage.meta.title}
                </h2>
              )}
              <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed break-words">
                {pinnedChatMessage.text}
              </p>
            </div>
          </div>
          {typeof pinnedChatMessage.meta?.ctaLabel === 'string' && (
            <button
              type="button"
              onClick={() => {
                const target = pinnedChatMessage.meta?.ctaTarget;
                if (target === 'wallet' || target === 'rain' || target === 'games') {
                  onNavigateSection(target);
                } else {
                  onOpenChat();
                }
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-gradient-to-r from-amber-400 to-orange-400 hover:brightness-105 text-slate-950 font-bold text-xs whitespace-nowrap shrink-0 cursor-pointer transition-all"
            >
              <span>{pinnedChatMessage.meta.ctaLabel}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </section>
      )}

      {/* Promotions Review Section */}
      <section className="space-y-3 animate-fade-up">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-violet-500 dark:text-cyan-400" />
            <h2 className="font-display text-lg font-bold text-slate-950 dark:text-white">
              Active Promotions
            </h2>
          </div>
          <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
            {enabledPromos.length > 0
              ? `${enabledPromos.length} Live Promotion${enabledPromos.length === 1 ? '' : 's'}`
              : 'Platform Rewards'}
          </span>
        </div>

        <div
          className={`grid gap-4 ${
            enabledPromos.length > 1 ? 'grid-cols-1 md:grid-cols-2' : 'grid-cols-1'
          }`}
        >
          {enabledPromos.length > 0 ? (
            enabledPromos.map((banner, index) => {
              const isAmber = banner.accentColor === 'amber';
              const isAurora = banner.accentColor === 'aurora';
              return (
                <div
                  key={banner.id}
                  style={{ animationDelay: `${index * 50}ms` }}
                  className={`relative overflow-hidden rounded-xl border p-5 flex flex-col justify-between gap-4 valence-card-hover animate-fade-up bg-white dark:bg-[#0E1324] ${
                    isAmber
                      ? 'border-amber-500/45 bg-gradient-to-br from-amber-500/[0.06] via-white to-white dark:via-[#0E1324] dark:to-[#0E1324]'
                      : isAurora
                        ? 'border-violet-500/45 bg-gradient-to-br from-violet-500/[0.08] via-white to-cyan-500/[0.04] dark:via-[#0E1324] dark:to-[#0F1B2E]'
                        : 'border-emerald-500/45 bg-gradient-to-br from-emerald-500/[0.07] via-white to-teal-500/[0.04] dark:via-[#0E1324] dark:to-[#0B1B22]'
                  }`}
                >
                  <div className="space-y-2">
                    <div
                      className={`text-[11px] font-mono font-bold ${
                        isAmber
                          ? 'text-amber-600 dark:text-amber-400'
                          : isAurora
                            ? 'text-violet-600 dark:text-violet-400'
                            : 'text-emerald-600 dark:text-emerald-400'
                      }`}
                    >
                      {banner.badge}
                    </div>
                    <h3 className="font-display text-xl font-extrabold text-slate-950 dark:text-white leading-snug">
                      {banner.title}
                    </h3>
                    {banner.subtitle && (
                      <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                        {banner.subtitle}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200 dark:border-indigo-300/[0.1]">
                    <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                      {banner.ctaTarget === 'wallet'
                        ? 'ERC20 & BEP20 Instant Wallets'
                        : banner.ctaTarget === 'rain'
                          ? 'Hourly USDT Drops'
                          : 'Provably Fair Originals'}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (!user && banner.ctaTarget === 'wallet') {
                          onRequireAuth();
                          return;
                        }
                        onNavigateSection(banner.ctaTarget || 'wallet');
                      }}
                      className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg font-bold text-xs whitespace-nowrap shrink-0 cursor-pointer transition-all ${
                        isAmber
                          ? 'bg-gradient-to-r from-amber-400 to-orange-400 hover:brightness-105 text-slate-950'
                          : isAurora
                            ? 'bg-gradient-to-r from-violet-600 to-cyan-500 hover:brightness-110 text-white'
                            : 'bg-gradient-to-r from-emerald-400 to-teal-400 hover:brightness-105 text-slate-950'
                      }`}
                    >
                      <span>{banner.ctaText || 'Claim Promotion'}</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })
          ) : (
            <div className="rounded-xl border border-cyan-500/35 bg-gradient-to-r from-cyan-500/[0.06] via-white to-violet-500/[0.06] dark:via-[#0E1324] dark:to-[#121633] p-5 flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="text-[11px] font-mono font-bold text-cyan-600 dark:text-cyan-400">
                  Hourly Rewards Active
                </div>
                <h3 className="font-display text-lg font-extrabold text-slate-950 dark:text-white">
                  Dual Hourly Rain Pools &amp; Wager Races Running 24/7
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Hold USDT for Balance Rain or wager on ≥1.20x odds for Wager Rain &amp; Races.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigateSection('rain')}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-gradient-to-r from-emerald-400 to-cyan-400 hover:brightness-105 text-slate-950 font-bold text-xs cursor-pointer transition-all"
              >
                <span>View Pools</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      </section>

      {/* Notices + Live Events + Wager Race Grid */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-5 animate-fade-up">
        {/* Notices & Live Chat Drops Feed (7 cols) */}
        <div className="xl:col-span-7 bg-white dark:bg-[#0E1324] border border-slate-200 dark:border-indigo-300/[0.12] rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Megaphone className="w-4 h-4 text-rose-500" />
              <h2 className="font-display text-base sm:text-lg font-bold text-slate-950 dark:text-white">
                Notices &amp; Live Chat Events
              </h2>
            </div>
            <button
              type="button"
              onClick={onOpenChat}
              className="text-xs font-semibold text-cyan-600 dark:text-cyan-400 hover:underline cursor-pointer"
            >
              Open Live Chat
            </button>
          </div>

          {/* Live Coin Drops & Trivia */}
          {(liveCoinDrops.length > 0 || liveTrivia.length > 0) && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {liveCoinDrops.map((cd) => (
                <div
                  key={cd.id}
                  className="rounded-lg bg-gradient-to-br from-amber-500/10 to-orange-500/[0.03] border border-amber-400/45 p-3.5 space-y-1.5"
                >
                  <div className="flex items-center justify-between text-[11px] font-mono font-bold text-amber-600 dark:text-amber-400">
                    <span className="inline-flex items-center gap-1">
                      <Coins className="w-3.5 h-3.5" />
                      Coin Drop
                    </span>
                    <span className="tabular-nums">{formatCountdown(cd.endsAt - now)}</span>
                  </div>
                  <div className="font-bold text-xs text-slate-950 dark:text-white truncate">
                    {cd.title} · ${cd.potUsdt.toFixed(2)} USDT
                  </div>
                  <button
                    type="button"
                    onClick={onOpenChat}
                    className="text-[11px] font-semibold text-cyan-600 dark:text-cyan-400 hover:underline cursor-pointer"
                  >
                    Join in Chat ({cd.participants.length}/{cd.maxParticipants}) →
                  </button>
                </div>
              ))}

              {liveTrivia.map((tr) => (
                <div
                  key={tr.id}
                  className="rounded-lg bg-gradient-to-br from-violet-500/10 to-indigo-500/[0.03] border border-violet-500/45 p-3.5 space-y-1.5"
                >
                  <div className="flex items-center justify-between text-[11px] font-mono font-bold text-violet-600 dark:text-violet-400">
                    <span className="inline-flex items-center gap-1">
                      <HelpCircle className="w-3.5 h-3.5" />
                      Live Trivia
                    </span>
                    <span className="tabular-nums">{formatCountdown(tr.endsAt - now)}</span>
                  </div>
                  <div className="font-bold text-xs text-slate-950 dark:text-white truncate">
                    Win ${tr.rewardUsdt.toFixed(2)} USDT: {tr.question}
                  </div>
                  <button
                    type="button"
                    onClick={onOpenChat}
                    className="text-[11px] font-semibold text-cyan-600 dark:text-cyan-400 hover:underline cursor-pointer"
                  >
                    Answer in Chat →
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Admin Notices Feed */}
          {adminNotices.length === 0 ? (
            <div className="rounded-lg bg-slate-50 dark:bg-[#090D1A] border border-slate-200 dark:border-indigo-300/[0.08] p-5 text-center space-y-1">
              <Bell className="w-5 h-5 text-slate-400 mx-auto" />
              <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
                No recent admin announcements posted.
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                New promotions, maintenance schedules, and coin drop notices posted by Admin appear here immediately.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-indigo-300/[0.08] border border-slate-200 dark:border-indigo-300/[0.1] rounded-lg overflow-hidden">
              {adminNotices.map((notice) => {
                const cat =
                  typeof notice.meta?.category === 'string' ? notice.meta.category : 'info';
                const catColor =
                  cat === 'alert'
                    ? 'text-rose-600 dark:text-rose-400'
                    : cat === 'maintenance'
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-cyan-600 dark:text-cyan-400';
                const NoticeIcon = cat === 'alert' ? AlertTriangle : Megaphone;

                return (
                  <div
                    key={notice.id}
                    className="bg-slate-50/50 dark:bg-[#090D1A] p-3.5 space-y-1"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
                      <span className={`inline-flex items-center gap-1.5 font-bold capitalize ${catColor}`}>
                        <NoticeIcon className="w-3.5 h-3.5" />
                        <span>{cat}</span>
                      </span>
                      <span className="text-slate-500 tabular-nums">
                        {new Date(notice.createdAt).toLocaleString()}
                      </span>
                    </div>
                    {typeof notice.meta?.title === 'string' && (
                      <div className="font-semibold text-xs sm:text-sm text-slate-950 dark:text-white">
                        {notice.meta.title}
                      </div>
                    )}
                    <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed break-words">
                      {notice.text}
                    </p>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Live Wager Race & Personal Milestones (5 cols) */}
        <div className="xl:col-span-5 space-y-4">
          {/* Wager Race Highlight */}
          <div className="bg-white dark:bg-[#0E1324] border border-violet-500/35 rounded-xl p-5 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="space-y-0.5">
                <div className="inline-flex items-center gap-1.5 text-xs font-mono font-bold text-violet-600 dark:text-violet-400">
                  <Trophy className="w-3.5 h-3.5 text-amber-500" />
                  <span>Wager Race</span>
                </div>
                <h3 className="font-display text-base font-bold text-slate-950 dark:text-white">
                  {liveRace ? liveRace.title : 'No Live Wager Race Right Now'}
                </h3>
              </div>
              {liveRace && (
                <div className="text-right font-mono tabular-nums">
                  <div className="text-sm font-extrabold text-amber-600 dark:text-amber-400">
                    ${liveRace.prizePoolUsdt.toFixed(2)} Pool
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center justify-end gap-1">
                    <Clock className="w-3 h-3" />
                    <span>{formatCountdown(liveRace.endsAt - now)}</span>
                  </div>
                </div>
              )}
            </div>

            {liveRace ? (
              <>
                <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                  Min Odd ≥ {liveRace.minOdd.toFixed(2)}x · Payout to{' '}
                  <span className="uppercase font-semibold text-slate-900 dark:text-white">
                    {liveRace.walletType}
                  </span>{' '}
                  Wallet
                </div>
                {topRaceEntries.length === 0 ? (
                  <div className="rounded-lg bg-slate-50 dark:bg-[#090D1A] border border-slate-200 dark:border-indigo-300/[0.08] p-3 text-xs text-slate-600 dark:text-slate-400">
                    Race is live — place a qualifying bet to claim #1 on the leaderboard!
                  </div>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-indigo-300/[0.08] border border-slate-200 dark:border-indigo-300/[0.1] rounded-lg overflow-hidden">
                    {topRaceEntries.map((entry, idx) => (
                      <div
                        key={entry.userId}
                        className="flex items-center justify-between gap-2 bg-slate-50/60 dark:bg-[#090D1A] px-3 py-2 text-xs"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-mono font-bold text-amber-600 dark:text-amber-400 w-5 shrink-0">
                            #{idx + 1}
                          </span>
                          <PlayerAvatar
                            username={entry.username}
                            avatarUrl={entry.avatarUrl}
                            size="xs"
                          />
                          <span className="font-semibold text-slate-900 dark:text-white truncate">
                            {entry.username}
                          </span>
                        </div>
                        <span className="font-mono tabular-nums font-bold text-cyan-600 dark:text-cyan-400 shrink-0">
                          {formatUsd(entry.wagerUsd)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                Admin launches live USDT Wager Races regularly. Top wagerers split the prize pool automatically when the countdown finishes.
              </p>
            )}

            <button
              type="button"
              onClick={() => onNavigateSection('rain')}
              className="w-full py-2 rounded-lg bg-gradient-to-r from-violet-600 to-indigo-600 hover:brightness-110 text-white font-semibold text-xs cursor-pointer transition-all"
            >
              Open Full Leaderboard &amp; Rain Pools →
            </button>
          </div>

          {/* Personal Milestones Snapshot */}
          <div className="bg-white dark:bg-[#0E1324] border border-slate-200 dark:border-indigo-300/[0.12] rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-500" />
                <h3 className="font-display text-sm font-bold text-slate-950 dark:text-white">
                  Your Wager Milestones
                </h3>
              </div>
              <span className="text-[11px] font-mono tabular-nums text-slate-500">
                {activeMilestones.length} active
              </span>
            </div>

            {!user ? (
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Sign in to track personal wager milestone rewards assigned to your account.
              </p>
            ) : activeMilestones.length === 0 ? (
              <p className="text-xs text-slate-600 dark:text-slate-400">
                No active custom wager milestones on your account right now.
              </p>
            ) : (
              <div className="space-y-2.5">
                {activeMilestones.slice(0, 3).map((m) => {
                  const pct =
                    m.targetWagerUsd > 0
                      ? Math.min(100, (m.progressWagerUsd / m.targetWagerUsd) * 100)
                      : 0;
                  return (
                    <div
                      key={m.id}
                      className="rounded-lg bg-slate-50 dark:bg-[#090D1A] border border-slate-200 dark:border-indigo-300/[0.08] p-3 space-y-1.5 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900 dark:text-white truncate">
                          {m.title}
                        </span>
                        <span className="font-mono tabular-nums font-bold text-emerald-600 dark:text-emerald-400 shrink-0">
                          +${m.rewardUsdt.toFixed(2)}
                        </span>
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                        <div
                          className="h-full bg-gradient-to-r from-emerald-400 via-cyan-400 to-violet-500 transition-all duration-300"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        <span>
                          ${m.progressWagerUsd.toFixed(2)} / ${m.targetWagerUsd.toFixed(2)}
                        </span>
                        <span>≥ {m.minOdd.toFixed(2)}x odd</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Originals Game Shortcuts Grid */}
      <section className="space-y-3 animate-fade-up">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Gamepad2 className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
            <h2 className="font-display text-lg font-bold text-slate-950 dark:text-white">
              Originals Collection
            </h2>
          </div>
          <button
            type="button"
            onClick={() => onNavigateSection('games')}
            className="text-xs font-semibold text-cyan-600 dark:text-cyan-400 hover:underline cursor-pointer"
          >
            Open Full Arcade →
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3">
          {GAME_SHORTCUT_CARDS.map((g, idx) => {
            const Icon = g.icon;
            const edge =
              rainConfig.gameHouseEdges?.[g.id] ?? DEFAULT_HOME_HOUSE_EDGES[g.id];
            const rtpLabel = `${(100 - edge).toFixed(1)}% RTP`;
            const isPaused = Boolean(siteSettings?.disabledGames?.includes(g.id));
            return (
              <button
                key={g.id}
                type="button"
                style={{ animationDelay: `${idx * 35}ms` }}
                disabled={isPaused && !user?.isAdmin}
                onClick={() => onLaunchGame(g.id)}
                className={`group text-left rounded-xl border border-slate-200 dark:border-indigo-300/[0.12] bg-white dark:bg-[#0E1324] ${g.hoverBorder} p-4 flex flex-col justify-between gap-3 valence-card-hover animate-fade-up ${
                  isPaused && !user?.isAdmin ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div
                    className={`w-9 h-9 rounded-lg ${g.iconBg} flex items-center justify-center transition-transform duration-200 group-hover:scale-110`}
                  >
                    <Icon className="w-4 h-4" />
                  </div>
                  <span
                    className={`font-mono tabular-nums text-[11px] font-semibold ${
                      isPaused
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {isPaused ? 'Paused' : rtpLabel}
                  </span>
                </div>

                <div>
                  <div className="font-display text-sm font-bold text-slate-950 dark:text-white flex items-center justify-between">
                    <span>{g.name}</span>
                    <ArrowRight className="w-3.5 h-3.5 opacity-50 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all" />
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 leading-snug line-clamp-2">
                    {g.tagline}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
