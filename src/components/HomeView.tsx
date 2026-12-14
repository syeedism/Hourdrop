import { useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  Clock,
  Crown,
  Dices,
  Folder,
  FolderOpen,
  Gem,
  Grid3X3,
  Palette,
  Rocket,
  ShieldCheck,
  SlidersHorizontal,
  Spade,
  Sun,
  Swords,
  TrendingUp,
  Trophy,
  Wallet,
} from 'lucide-react';
import originalZoneImg from '../assets/images/zone_original_casino_1797153402804.jpg';
import skillZoneImg from '../assets/images/zone_skill_arena_1797153401800.jpg';
import sportsZoneImg from '../assets/images/zone_sports_book_1797153403125.jpg';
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

type HomeFolderId = 'original' | 'skill' | 'sports';

const ORIGINAL_CASINO_GAMES: {
  id: GameType;
  name: string;
  tagline: string;
  icon: typeof Gem;
  iconBg: string;
}[] = [
  {
    id: 'mines',
    name: 'Mines',
    tagline: 'Uncover gems & cash out before hitting mines',
    icon: Gem,
    iconBg: 'bg-gradient-to-br from-emerald-400 to-teal-500 text-slate-950 shadow-xs',
  },
  {
    id: 'dice',
    name: 'Dice',
    tagline: '0.00–99.99 over/under probability roll',
    icon: Dices,
    iconBg: 'bg-gradient-to-br from-cyan-400 to-sky-500 text-slate-950 shadow-xs',
  },
  {
    id: 'tower',
    name: 'Tower',
    tagline: 'Ascend 8 floors across escalating risk tiers',
    icon: Building2,
    iconBg: 'bg-gradient-to-br from-amber-400 to-orange-500 text-slate-950 shadow-xs',
  },
  {
    id: 'blackjack',
    name: 'Blackjack',
    tagline: 'Classic 21 with 3:2 natural payouts',
    icon: Spade,
    iconBg: 'bg-gradient-to-br from-violet-500 to-fuchsia-600 text-white shadow-xs',
  },
  {
    id: 'baccarat',
    name: 'Baccarat',
    tagline: 'Fast Punto Banco for Player, Banker, or Tie',
    icon: Crown,
    iconBg: 'bg-gradient-to-br from-rose-500 to-red-600 text-white shadow-xs',
  },
  {
    id: 'limbo',
    name: 'Limbo',
    tagline: 'Target multipliers up to 1,000,000x',
    icon: Rocket,
    iconBg: 'bg-gradient-to-br from-orange-400 to-amber-500 text-slate-950 shadow-xs',
  },
  {
    id: 'keno',
    name: 'Keno',
    tagline: 'Pick up to 10 numbers with custom risk',
    icon: Grid3X3,
    iconBg: 'bg-gradient-to-br from-teal-400 to-emerald-600 text-slate-950 shadow-xs',
  },
  {
    id: 'crash',
    name: 'Crash',
    tagline: 'Ride the rising multiplier before crash',
    icon: TrendingUp,
    iconBg: 'bg-gradient-to-br from-orange-500 to-red-600 text-white shadow-xs',
  },
  {
    id: 'slide',
    name: 'Slide',
    tagline: 'Spin the multiplier reel past your target',
    icon: SlidersHorizontal,
    iconBg: 'bg-gradient-to-br from-sky-400 to-blue-600 text-white shadow-xs',
  },
  {
    id: 'color_game',
    name: 'Color Game',
    tagline: 'Predict Red, Green, or Violet prism drops',
    icon: Palette,
    iconBg: 'bg-gradient-to-br from-red-500 to-orange-500 text-white shadow-xs',
  },
  {
    id: 'sands_of_amun',
    name: 'Sands of Amun',
    tagline: '3×3 Egyptian slot with expanding Anubis jackpots & Free Spins',
    icon: Sun,
    iconBg: 'bg-gradient-to-br from-amber-400 via-yellow-500 to-orange-600 text-stone-950 shadow-xs',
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
  sands_of_amun: 1,
};

function CasinoHologramSvg({ className = '' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 160 120"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      {/* Holographic projection base ellipse */}
      <ellipse
        cx="80"
        cy="104"
        rx="54"
        ry="9"
        stroke="url(#casHoloGrad)"
        strokeWidth="1.2"
        strokeDasharray="4 3"
        opacity="0.7"
      />
      {/* Projection beam lines */}
      <path
        d="M36 102 L58 34 M124 102 L102 34 M80 108 L80 22"
        stroke="url(#casHoloGrad)"
        strokeWidth="0.9"
        opacity="0.35"
      />
      {/* Isometric Playing Card + Diamond Core */}
      <rect
        x="52"
        y="22"
        width="38"
        height="52"
        rx="6"
        transform="rotate(-12 71 48)"
        stroke="url(#casHoloGrad)"
        strokeWidth="1.6"
        fill="rgba(250, 204, 21, 0.08)"
      />
      <rect
        x="70"
        y="26"
        width="38"
        height="52"
        rx="6"
        transform="rotate(10 89 52)"
        stroke="url(#casHoloGrad)"
        strokeWidth="1.6"
        fill="rgba(249, 115, 22, 0.09)"
      />
      {/* Center Hourglass Diamond Emblem */}
      <path
        d="M80 34 L94 52 L80 70 L66 52 Z"
        stroke="#FACC15"
        strokeWidth="1.8"
        fill="rgba(250, 204, 21, 0.16)"
      />
      <circle cx="80" cy="52" r="3.5" fill="#FACC15" />
      {/* Orbiting Dice pips */}
      <circle cx="42" cy="48" r="2.2" fill="#F97316" opacity="0.85" />
      <circle cx="118" cy="44" r="2.2" fill="#DC2626" opacity="0.85" />
      <circle cx="112" cy="82" r="1.8" fill="#FACC15" opacity="0.75" />
      <defs>
        <linearGradient id="casHoloGrad" x1="26" y1="20" x2="134" y2="104" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FACC15" />
          <stop offset="55%" stopColor="#F97316" />
          <stop offset="100%" stopColor="#DC2626" />
        </linearGradient>
      </defs>
    </svg>
  );
}

function SkillHologramSvg({ className = '' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 160 120"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      {/* Projection base ring */}
      <ellipse
        cx="80"
        cy="104"
        rx="54"
        ry="9"
        stroke="url(#skillHoloGrad)"
        strokeWidth="1.2"
        strokeDasharray="4 3"
        opacity="0.7"
      />
      {/* Precision Tactical Rings */}
      <circle
        cx="80"
        cy="54"
        r="34"
        stroke="url(#skillHoloGrad)"
        strokeWidth="1.3"
        strokeDasharray="6 4"
        opacity="0.75"
      />
      <circle
        cx="80"
        cy="54"
        r="22"
        stroke="#22D3EE"
        strokeWidth="1.2"
        opacity="0.65"
      />
      {/* Hexagon Arena Frame */}
      <polygon
        points="80,24 106,39 106,69 80,84 54,69 54,39"
        stroke="url(#skillHoloGrad)"
        strokeWidth="1.6"
        fill="rgba(34, 211, 238, 0.08)"
      />
      {/* Crossed Duel Vectors */}
      <path
        d="M62 72 L98 36 M98 72 L62 36"
        stroke="#F59E0B"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <circle cx="80" cy="54" r="4.5" fill="#22D3EE" />
      <path
        d="M42 54 H50 M110 54 H118 M80 16 V24 M80 84 V92"
        stroke="#F59E0B"
        strokeWidth="1.4"
        strokeLinecap="round"
        opacity="0.8"
      />
      <defs>
        <linearGradient id="skillHoloGrad" x1="34" y1="22" x2="126" y2="96" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#F59E0B" />
          <stop offset="55%" stopColor="#22D3EE" />
          <stop offset="100%" stopColor="#FACC15" />
        </linearGradient>
      </defs>
    </svg>
  );
}

function SportsHologramSvg({ className = '' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 160 120"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      {/* Stadium turf & projection base */}
      <ellipse
        cx="80"
        cy="104"
        rx="56"
        ry="9"
        stroke="url(#sportHoloGrad)"
        strokeWidth="1.2"
        strokeDasharray="4 3"
        opacity="0.7"
      />
      {/* Stadium Kinetic Arcs */}
      <path
        d="M32 76 C44 38, 116 38, 128 76"
        stroke="url(#sportHoloGrad)"
        strokeWidth="1.4"
        strokeDasharray="5 3"
        opacity="0.7"
      />
      <path
        d="M44 82 C54 52, 106 52, 116 82"
        stroke="#F97316"
        strokeWidth="1.2"
        opacity="0.55"
      />
      {/* Championship Cup Hologram */}
      <path
        d="M64 30 H96 V48 C96 58, 89 65, 80 65 C71 65, 64 58, 64 48 Z"
        stroke="url(#sportHoloGrad)"
        strokeWidth="1.8"
        fill="rgba(249, 115, 22, 0.14)"
      />
      <path
        d="M64 35 H55 C55 46, 59 51, 65 51 M96 35 H105 C105 46, 101 51, 95 51"
        stroke="#F97316"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <path
        d="M80 65 V78 M68 78 H92"
        stroke="#FACC15"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      {/* Motion Stars / Odds Spark */}
      <circle cx="48" cy="40" r="2.2" fill="#FACC15" opacity="0.85" />
      <circle cx="114" cy="38" r="2.2" fill="#DC2626" opacity="0.85" />
      <circle cx="80" cy="46" r="3" fill="#FACC15" opacity="0.9" />
      <defs>
        <linearGradient id="sportHoloGrad" x1="32" y1="26" x2="128" y2="92" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#DC2626" />
          <stop offset="50%" stopColor="#F97316" />
          <stop offset="100%" stopColor="#FACC15" />
        </linearGradient>
      </defs>
    </svg>
  );
}

export function HomeView({
  user,
  siteSettings,
  rainConfig,
  onNavigateSection,
  onLaunchGame,
  onRequireAuth,
}: HomeViewProps) {
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [failedZoneImgs, setFailedZoneImgs] = useState<Partial<Record<HomeFolderId, boolean>>>({});
  const [openFolder, setOpenFolder] = useState<HomeFolderId | null>(null);
  const brandName = siteSettings?.siteName || 'HourDrop';

  const markZoneImgFailed = (id: HomeFolderId) => {
    setFailedZoneImgs((prev) => ({ ...prev, [id]: true }));
  };

  return (
    <div className="space-y-8 pb-10 max-w-6xl mx-auto">
      {/* Minimal Brand Header */}
      <section className="relative overflow-hidden rounded-2xl border border-stone-200 dark:border-amber-500/[0.16] bg-white dark:bg-[#18171A] p-6 sm:p-8 animate-fade-up">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-0 left-0 right-0 h-[2px] valence-spectrum-bar"
        />

        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="flex items-start sm:items-center gap-4 sm:gap-5">
            <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl overflow-hidden border border-stone-200 dark:border-amber-500/30 bg-[#161618] shrink-0 flex items-center justify-center">
              {!heroImgFailed ? (
                <img
                  src="/assets/aistudio/1797083378671_bf045f2e.jpg"
                  alt={`${brandName} emblem`}
                  referrerPolicy="no-referrer"
                  onError={() => setHeroImgFailed(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <span className="font-display text-lg font-extrabold text-amber-400">
                  {brandName.slice(0, 1).toUpperCase()}
                </span>
              )}
            </div>

            <div className="space-y-1.5 min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-stone-500 dark:text-stone-400">
                <span className="font-semibold text-amber-600 dark:text-amber-400">{brandName}</span>
                <span aria-hidden="true">·</span>
                <span>Provably Fair Crypto Gaming</span>
              </div>
              <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-stone-950 dark:text-white leading-tight text-balance">
                Select a Gaming Zone
              </h1>
              <p className="text-xs sm:text-sm text-stone-600 dark:text-stone-400 max-w-xl leading-relaxed">
                Enter the Original Zone to play provably fair games in a dedicated window.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                if (!user) onRequireAuth();
                else onNavigateSection('wallet');
              }}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-yellow-400 via-amber-400 to-orange-500 hover:brightness-105 text-stone-950 font-bold text-xs whitespace-nowrap shrink-0 cursor-pointer transition-all"
            >
              <Wallet className="w-4 h-4" />
              <span>{user ? 'Open Wallets' : 'Sign In'}</span>
            </button>
          </div>
        </div>
      </section>

      {openFolder === null ? (
        /* Animated 3D Folders Overview with Hologram Shadows */
        <div className="grid grid-cols-1 md:grid-cols-3 gap-7 pt-1 animate-fade-up">
          {/* 1. Casino -> Original Folder */}
          <section aria-labelledby="folder-casino-heading" className="flex flex-col">
            <div className="flex items-center justify-between px-1 mb-2.5">
              <h2
                id="folder-casino-heading"
                className="font-display text-sm font-bold text-stone-900 dark:text-white"
              >
                1. Casino
              </h2>
              <span className="text-[11px] font-mono text-emerald-600 dark:text-emerald-400 font-semibold">
                Live
              </span>
            </div>

            <button
              type="button"
              onClick={() => setOpenFolder('original')}
              className="group relative text-left flex-1 flex flex-col cursor-pointer focus:outline-none folder-stage pt-3"
            >
              {/* Volumetric Shadow Hologram Under-Glow */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -bottom-3 inset-x-4 h-12 rounded-full bg-gradient-to-r from-red-600/35 via-amber-400/45 to-orange-500/35 dark:from-red-500/40 dark:via-amber-400/50 dark:to-orange-500/40 blur-2xl opacity-55 group-hover:opacity-95 transition-opacity duration-300"
              />

              {/* Folder Backplate & Tab */}
              <div className="relative flex-1 flex flex-col">
                <div className="inline-flex items-center gap-2 self-start px-4 py-1.5 rounded-t-xl border border-b-0 border-amber-500/35 bg-stone-100 dark:bg-[#221F25] text-[11px] font-mono font-semibold text-amber-700 dark:text-amber-300 transition-colors group-hover:border-amber-400/70 relative z-10">
                  <Folder className="w-3.5 h-3.5 text-amber-500" />
                  <span>Original Zone</span>
                </div>

                {/* Inner Peeking Sheets (slide up when hovering folder) */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute top-5 left-4 right-10 h-16 rounded-xl border border-amber-400/30 bg-gradient-to-br from-amber-200/70 to-orange-100/50 dark:from-[#2B2520] dark:to-[#1F1A18] folder-sheet-left z-0"
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute top-4 left-8 right-5 h-16 rounded-xl border border-red-400/30 bg-gradient-to-br from-yellow-100/80 to-amber-100/60 dark:from-[#32271D] dark:to-[#241B19] folder-sheet-right z-0"
                />

                {/* Front Animated Folder Cover + Themed Artwork + Hologram */}
                <div className="folder-cover-3d relative z-10 flex-1 overflow-hidden rounded-2xl rounded-tl-none border border-stone-200 dark:border-amber-500/35 bg-white dark:bg-[#18171A] flex flex-col justify-between shadow-[0_18px_38px_-18px_rgba(245,158,11,0.38)] group-hover:border-amber-500/75 dark:group-hover:border-amber-400/75 group-hover:shadow-[0_24px_48px_-14px_rgba(245,158,11,0.55)]">
                  {/* Themed Folder Topic Artwork */}
                  <div className="relative aspect-[16/9] w-full overflow-hidden bg-[#141316]">
                    {!failedZoneImgs.original ? (
                      <img
                        src={originalZoneImg}
                        alt="Original Zone crypto casino table with gold chips, crimson cards, and amber dice"
                        referrerPolicy="no-referrer"
                        onError={() => markZoneImgFailed('original')}
                        className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-[#231915] via-[#18171A] to-[#111113]">
                        <CasinoHologramSvg className="w-36 h-28" />
                      </div>
                    )}

                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 valence-grid-bg opacity-35 dark:opacity-50 mix-blend-screen"
                    />
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-0 top-0 h-16 bg-gradient-to-b from-amber-400/20 via-orange-400/5 to-transparent animate-hologram-scan"
                    />
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 bg-gradient-to-t from-white via-white/25 to-black/20 dark:from-[#18171A] dark:via-[#18171A]/30 dark:to-black/25"
                    />

                    {/* Subtle Projected Hologram Accent */}
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute right-2 top-2 w-24 h-20 opacity-45 group-hover:opacity-90 folder-hologram-proj drop-shadow-[0_8px_14px_rgba(245,158,11,0.45)]"
                    >
                      <CasinoHologramSvg className="w-full h-full" />
                    </div>

                    <div className="absolute bottom-3 left-5 w-11 h-11 rounded-xl bg-gradient-to-br from-yellow-400 via-amber-400 to-orange-500 text-stone-950 flex items-center justify-center shadow-md transition-transform duration-200 group-hover:scale-105">
                      <FolderOpen className="w-5 h-5" />
                    </div>
                  </div>

                  <div className="relative z-10 flex-1 p-5 sm:p-6 pt-3 flex flex-col justify-between gap-5">
                    <div className="space-y-1.5">
                      <h3 className="font-display text-xl font-extrabold text-stone-950 dark:text-white">
                        Original Zone
                      </h3>
                      <p className="text-xs sm:text-sm text-stone-600 dark:text-stone-400 leading-relaxed">
                        All {ORIGINAL_CASINO_GAMES.length} provably fair originals inside one clean zone.
                      </p>
                    </div>

                    <div className="pt-4 border-t border-stone-200 dark:border-amber-500/[0.14] flex items-center justify-between text-xs font-mono">
                      <span className="inline-flex items-center gap-1.5 text-stone-600 dark:text-stone-300">
                        <ShieldCheck className="w-3.5 h-3.5 text-amber-500" />
                        <span className="tabular-nums">{ORIGINAL_CASINO_GAMES.length} Games</span>
                      </span>
                      <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-gradient-to-r from-yellow-400 via-amber-400 to-orange-500 group-hover:brightness-105 text-stone-950 font-sans font-bold text-xs shadow-xs transition-all">
                        <span>Open</span>
                        <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </button>
          </section>

          {/* 2. Skill Game Zone (Coming Soon) */}
          <section aria-labelledby="folder-skill-heading" className="flex flex-col">
            <div className="flex items-center justify-between px-1 mb-2.5">
              <h2
                id="folder-skill-heading"
                className="font-display text-sm font-bold text-stone-900 dark:text-white"
              >
                2. Skill Game Zone
              </h2>
              <span className="text-[11px] font-mono text-amber-600 dark:text-amber-400 font-semibold">
                Coming Soon
              </span>
            </div>

            <button
              type="button"
              onClick={() => setOpenFolder('skill')}
              className="group relative text-left flex-1 flex flex-col cursor-pointer focus:outline-none folder-stage pt-3"
            >
              {/* Volumetric Shadow Hologram Under-Glow */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -bottom-3 inset-x-4 h-12 rounded-full bg-gradient-to-r from-amber-400/30 via-cyan-400/35 to-amber-500/30 dark:from-amber-400/35 dark:via-cyan-400/40 dark:to-amber-500/35 blur-2xl opacity-45 group-hover:opacity-90 transition-opacity duration-300"
              />

              <div className="relative flex-1 flex flex-col">
                {/* Folder Tab */}
                <div className="inline-flex items-center gap-2 self-start px-4 py-1.5 rounded-t-xl border border-b-0 border-stone-200 dark:border-amber-500/25 bg-stone-100 dark:bg-[#1E1C21] text-[11px] font-mono font-semibold text-stone-700 dark:text-stone-300 transition-colors group-hover:border-cyan-400/50 relative z-10">
                  <Folder className="w-3.5 h-3.5 text-amber-500/90" />
                  <span>Skill Game Zone</span>
                </div>

                {/* Inner Peeking Sheets */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute top-5 left-4 right-10 h-16 rounded-xl border border-cyan-400/25 bg-gradient-to-br from-cyan-100/60 to-amber-100/40 dark:from-[#1B262B] dark:to-[#1E1C21] folder-sheet-left z-0"
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute top-4 left-8 right-5 h-16 rounded-xl border border-amber-400/25 bg-gradient-to-br from-amber-100/60 to-stone-100/50 dark:from-[#262119] dark:to-[#1D1B20] folder-sheet-right z-0"
                />

                {/* Front Animated Folder Cover + Themed Artwork + Hologram */}
                <div className="folder-cover-3d relative z-10 flex-1 overflow-hidden rounded-2xl rounded-tl-none border border-stone-200 dark:border-amber-500/[0.22] bg-white dark:bg-[#18171A] flex flex-col justify-between shadow-[0_18px_36px_-18px_rgba(34,211,238,0.28)] group-hover:border-cyan-500/55 dark:group-hover:border-cyan-400/55 group-hover:shadow-[0_24px_46px_-14px_rgba(34,211,238,0.42)]">
                  {/* Themed Folder Topic Artwork */}
                  <div className="relative aspect-[16/9] w-full overflow-hidden bg-[#141316]">
                    {!failedZoneImgs.skill ? (
                      <img
                        src={skillZoneImg}
                        alt="Skill Game Zone tactical obsidian and gold chess strategy board"
                        referrerPolicy="no-referrer"
                        onError={() => markZoneImgFailed('skill')}
                        className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-[#162025] via-[#18171A] to-[#111113]">
                        <SkillHologramSvg className="w-36 h-28" />
                      </div>
                    )}

                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 valence-grid-bg opacity-30 dark:opacity-45 mix-blend-screen"
                    />
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-0 top-0 h-16 bg-gradient-to-b from-cyan-400/15 via-amber-400/5 to-transparent animate-hologram-scan"
                    />
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 bg-gradient-to-t from-white via-white/25 to-black/20 dark:from-[#18171A] dark:via-[#18171A]/30 dark:to-black/25"
                    />

                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute right-2 top-2 w-24 h-20 opacity-45 group-hover:opacity-90 folder-hologram-proj drop-shadow-[0_8px_14px_rgba(34,211,238,0.4)]"
                    >
                      <SkillHologramSvg className="w-full h-full" />
                    </div>

                    <div className="absolute bottom-3 left-5 w-11 h-11 rounded-xl bg-white/90 dark:bg-[#221F25]/95 border border-amber-500/35 text-amber-600 dark:text-amber-400 flex items-center justify-center shadow-md backdrop-blur-xs transition-transform duration-200 group-hover:scale-105">
                      <Swords className="w-5 h-5" />
                    </div>
                  </div>

                  <div className="relative z-10 flex-1 p-5 sm:p-6 pt-3 flex flex-col justify-between gap-5">
                    <div className="space-y-1.5">
                      <h3 className="font-display text-xl font-extrabold text-stone-950 dark:text-white">
                        Skill Game Zone
                      </h3>
                      <p className="text-xs sm:text-sm text-stone-600 dark:text-stone-400 leading-relaxed">
                        Head-to-head strategy matches and bracketed skill competitions.
                      </p>
                    </div>

                    <div className="pt-4 border-t border-stone-200 dark:border-amber-500/[0.12] flex items-center justify-between text-xs font-mono text-stone-500 dark:text-stone-400">
                      <span>PvP Lobbies</span>
                      <span className="inline-flex items-center gap-1.5 text-amber-600 dark:text-amber-400 font-semibold">
                        <Clock className="w-3.5 h-3.5" />
                        <span>Coming Soon</span>
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </button>
          </section>

          {/* 3. Sports Book Zone (Coming Soon) */}
          <section aria-labelledby="folder-sports-heading" className="flex flex-col">
            <div className="flex items-center justify-between px-1 mb-2.5">
              <h2
                id="folder-sports-heading"
                className="font-display text-sm font-bold text-stone-900 dark:text-white"
              >
                3. Sports Book Zone
              </h2>
              <span className="text-[11px] font-mono text-orange-600 dark:text-orange-400 font-semibold">
                Coming Soon
              </span>
            </div>

            <button
              type="button"
              onClick={() => setOpenFolder('sports')}
              className="group relative text-left flex-1 flex flex-col cursor-pointer focus:outline-none folder-stage pt-3"
            >
              {/* Volumetric Shadow Hologram Under-Glow */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -bottom-3 inset-x-4 h-12 rounded-full bg-gradient-to-r from-red-600/35 via-orange-500/40 to-amber-400/30 dark:from-red-500/40 dark:via-orange-500/45 dark:to-amber-400/35 blur-2xl opacity-45 group-hover:opacity-90 transition-opacity duration-300"
              />

              <div className="relative flex-1 flex flex-col">
                {/* Folder Tab */}
                <div className="inline-flex items-center gap-2 self-start px-4 py-1.5 rounded-t-xl border border-b-0 border-stone-200 dark:border-orange-500/25 bg-stone-100 dark:bg-[#221B1B] text-[11px] font-mono font-semibold text-stone-700 dark:text-stone-300 transition-colors group-hover:border-orange-400/55 relative z-10">
                  <Folder className="w-3.5 h-3.5 text-orange-500/90" />
                  <span>Sports Book Zone</span>
                </div>

                {/* Inner Peeking Sheets */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute top-5 left-4 right-10 h-16 rounded-xl border border-red-400/25 bg-gradient-to-br from-red-100/60 to-orange-100/40 dark:from-[#2A191A] dark:to-[#1F1718] folder-sheet-left z-0"
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute top-4 left-8 right-5 h-16 rounded-xl border border-orange-400/25 bg-gradient-to-br from-orange-100/60 to-amber-100/50 dark:from-[#2B1F18] dark:to-[#1F1A17] folder-sheet-right z-0"
                />

                {/* Front Animated Folder Cover + Themed Artwork + Hologram */}
                <div className="folder-cover-3d relative z-10 flex-1 overflow-hidden rounded-2xl rounded-tl-none border border-stone-200 dark:border-orange-500/[0.22] bg-white dark:bg-[#18171A] flex flex-col justify-between shadow-[0_18px_36px_-18px_rgba(234,88,12,0.32)] group-hover:border-orange-500/60 dark:group-hover:border-orange-400/60 group-hover:shadow-[0_24px_46px_-14px_rgba(234,88,12,0.48)]">
                  {/* Themed Folder Topic Artwork */}
                  <div className="relative aspect-[16/9] w-full overflow-hidden bg-[#141316]">
                    {!failedZoneImgs.sports ? (
                      <img
                        src={sportsZoneImg}
                        alt="Sports Book Zone illuminated night stadium and golden championship trophy"
                        referrerPolicy="no-referrer"
                        onError={() => markZoneImgFailed('sports')}
                        className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-[#271614] via-[#18171A] to-[#111113]">
                        <SportsHologramSvg className="w-36 h-28" />
                      </div>
                    )}

                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 valence-grid-bg opacity-30 dark:opacity-45 mix-blend-screen"
                    />
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-0 top-0 h-16 bg-gradient-to-b from-orange-500/15 via-red-500/5 to-transparent animate-hologram-scan"
                    />
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 bg-gradient-to-t from-white via-white/25 to-black/20 dark:from-[#18171A] dark:via-[#18171A]/30 dark:to-black/25"
                    />

                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute right-2 top-2 w-24 h-20 opacity-45 group-hover:opacity-90 folder-hologram-proj drop-shadow-[0_8px_14px_rgba(234,88,12,0.45)]"
                    >
                      <SportsHologramSvg className="w-full h-full" />
                    </div>

                    <div className="absolute bottom-3 left-5 w-11 h-11 rounded-xl bg-white/90 dark:bg-[#241B1A]/95 border border-red-500/35 text-red-600 dark:text-orange-400 flex items-center justify-center shadow-md backdrop-blur-xs transition-transform duration-200 group-hover:scale-105">
                      <Trophy className="w-5 h-5" />
                    </div>
                  </div>

                  <div className="relative z-10 flex-1 p-5 sm:p-6 pt-3 flex flex-col justify-between gap-5">
                    <div className="space-y-1.5">
                      <h3 className="font-display text-xl font-extrabold text-stone-950 dark:text-white">
                        Sports Book Zone
                      </h3>
                      <p className="text-xs sm:text-sm text-stone-600 dark:text-stone-400 leading-relaxed">
                        Pre-match and live in-play markets across global sports and esports.
                      </p>
                    </div>

                    <div className="pt-4 border-t border-stone-200 dark:border-amber-500/[0.12] flex items-center justify-between text-xs font-mono text-stone-500 dark:text-stone-400">
                      <span>Global Markets</span>
                      <span className="inline-flex items-center gap-1.5 text-orange-600 dark:text-orange-400 font-semibold">
                        <Clock className="w-3.5 h-3.5" />
                        <span>Coming Soon</span>
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </button>
          </section>
        </div>
      ) : openFolder === 'original' ? (
        /* Animated Open Folder View: Casino / Original */
        <section className="relative overflow-hidden rounded-2xl border border-stone-200 dark:border-amber-500/30 bg-white dark:bg-[#18171A] p-5 sm:p-6 space-y-5 animate-folder-open shadow-[0_24px_60px_-22px_rgba(245,158,11,0.32)]">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-20 right-6 w-72 h-56 opacity-20 dark:opacity-30 folder-hologram-proj"
          >
            <CasinoHologramSvg className="w-full h-full" />
          </div>

          <div className="relative z-10 flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-stone-200 dark:border-amber-500/[0.14]">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setOpenFolder(null)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-stone-100 hover:bg-stone-200 dark:bg-[#221F25] dark:hover:bg-[#2C2830] border border-stone-200 dark:border-amber-500/[0.15] text-xs font-semibold text-stone-800 dark:text-stone-200 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back to Zones</span>
              </button>

              <div className="flex items-center gap-2">
                <FolderOpen className="w-4 h-4 text-amber-500 shrink-0" />
                <div className="flex items-center gap-1.5 text-sm font-display font-bold text-stone-950 dark:text-white">
                  <span className="text-stone-500 dark:text-stone-400 font-normal">Casino /</span>
                  <span>Original Zone</span>
                </div>
              </div>
            </div>

            <span className="text-xs font-mono text-stone-500 dark:text-stone-400 tabular-nums">
              {ORIGINAL_CASINO_GAMES.length} Provably Fair Games
            </span>
          </div>

          <div className="relative z-10 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3">
            {ORIGINAL_CASINO_GAMES.map((g, idx) => {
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
                  className={`group text-left rounded-xl border border-stone-200 dark:border-amber-500/[0.14] bg-stone-50/75 dark:bg-[#111113] hover:border-amber-500/55 dark:hover:border-amber-400/55 p-4 flex flex-col justify-between gap-4 valence-card-hover animate-folder-item transition-colors ${
                    isPaused && !user?.isAdmin ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div
                      className={`w-9 h-9 rounded-lg ${g.iconBg} flex items-center justify-center transition-transform duration-200 group-hover:scale-105`}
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
                      {isPaused ? 'Paused' : rtpLabel}
                    </span>
                  </div>

                  <div>
                    <div className="font-display text-sm font-bold text-stone-950 dark:text-white flex items-center justify-between gap-2">
                      <span className="truncate">{g.name}</span>
                      <ArrowRight className="w-3.5 h-3.5 text-stone-400 group-hover:text-amber-500 group-hover:translate-x-0.5 transition-all shrink-0" />
                    </div>
                    <p className="text-xs text-stone-600 dark:text-stone-400 mt-1 leading-snug line-clamp-2">
                      {g.tagline}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      ) : (
        /* Animated Open Folder View: Skill Games or Sports Book (Coming Soon) */
        <section className="relative overflow-hidden rounded-2xl border border-stone-200 dark:border-amber-500/25 bg-white dark:bg-[#18171A] p-6 sm:p-8 space-y-6 animate-folder-open">
          <div className="relative z-10 flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-stone-200 dark:border-amber-500/[0.12]">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setOpenFolder(null)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-stone-100 hover:bg-stone-200 dark:bg-[#221F25] dark:hover:bg-[#2C2830] border border-stone-200 dark:border-amber-500/[0.15] text-xs font-semibold text-stone-800 dark:text-stone-200 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back to Zones</span>
              </button>

              <div className="flex items-center gap-2">
                <FolderOpen className="w-4 h-4 text-amber-500 shrink-0" />
                <span className="text-sm font-display font-bold text-stone-950 dark:text-white">
                  {openFolder === 'skill' ? '2. Skill Game Zone' : '3. Sports Book Zone'}
                </span>
              </div>
            </div>

            <span className="inline-flex items-center gap-1.5 text-xs font-mono font-semibold text-amber-600 dark:text-amber-400">
              <Clock className="w-3.5 h-3.5" />
              <span>Coming Soon</span>
            </span>
          </div>

          <div className="relative z-10 flex flex-col md:flex-row items-center justify-between gap-8 py-4">
            <div className="space-y-3 max-w-lg text-center md:text-left">
              <h3 className="font-display text-2xl font-extrabold text-stone-950 dark:text-white">
                {openFolder === 'skill'
                  ? 'Skill Game Zone Coming Soon'
                  : 'Sports Book Zone Coming Soon'}
              </h3>
              <p className="text-sm text-stone-600 dark:text-stone-400 leading-relaxed">
                {openFolder === 'skill'
                  ? 'Competitive head-to-head strategy lobbies, skill ratings, and bracketed USDT tournaments are currently being built for this zone.'
                  : 'Pre-match and live in-play odds across football, basketball, tennis, and esports with instant 3-wallet USDT settlement will launch in this zone soon.'}
              </p>
              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => setOpenFolder('original')}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-gradient-to-r from-yellow-400 via-amber-400 to-orange-500 hover:brightness-105 text-stone-950 font-bold text-xs cursor-pointer transition-all"
                >
                  <FolderOpen className="w-4 h-4" />
                  <span>Open Original Zone</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="w-full md:w-80 aspect-[16/9] shrink-0 relative rounded-xl overflow-hidden border border-stone-200 dark:border-amber-500/25 bg-[#141316] shadow-[0_18px_36px_-14px_rgba(245,158,11,0.35)]">
              {openFolder === 'skill' ? (
                !failedZoneImgs.skill ? (
                  <img
                    src={skillZoneImg}
                    alt="Skill Game Zone obsidian and gold chess strategy board"
                    referrerPolicy="no-referrer"
                    onError={() => markZoneImgFailed('skill')}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center">
                    <SkillHologramSvg className="w-40 h-32" />
                  </div>
                )
              ) : !failedZoneImgs.sports ? (
                <img
                  src={sportsZoneImg}
                  alt="Sports Book Zone illuminated night stadium and golden trophy"
                  referrerPolicy="no-referrer"
                  onError={() => markZoneImgFailed('sports')}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center">
                  <SportsHologramSvg className="w-40 h-32" />
                </div>
              )}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/45 via-transparent to-transparent"
              />
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
