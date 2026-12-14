import {
  Building2,
  CloudRain,
  Crown,
  Dices,
  ExternalLink,
  Gamepad2,
  Gem,
  Grid3X3,
  Headphones,
  Home,
  MessageSquare,
  Moon,
  Palette,
  PanelLeftClose,
  PanelLeftOpen,
  Rocket,
  Scale,
  Shield,
  ShieldCheck,
  SlidersHorizontal,
  Spade,
  Sparkles,
  Sun,
  TrendingUp,
  User,
  Wallet,
  X,
} from 'lucide-react';
import type { ClientUser, GameType, SiteSettings } from '../types';
import { formatUsd } from './CryptoIcon';

export type AppSectionId =
  | 'home'
  | 'games'
  | 'rain'
  | 'wallet'
  | 'profile'
  | 'security'
  | 'admin';

interface AppSidebarProps {
  section: AppSectionId;
  activeGame: GameType;
  collapsed: boolean;
  mobileOpen: boolean;
  user: ClientUser | null;
  siteSettings?: SiteSettings;
  liveWagerRacesCount: number;
  liveRainWindowOpen: boolean;
  theme?: 'light' | 'dark';
  onToggleTheme?: () => void;
  onToggleCollapse: () => void;
  onCloseMobile: () => void;
  onSelectSection: (s: AppSectionId) => void;
  onSelectGame: (g: GameType) => void;
  onOpenFairness: () => void;
  onOpenSupport: () => void;
  onRequireAuth: () => void;
}

const GAME_SHORTCUTS: {
  id: GameType;
  label: string;
  tag: string;
  icon: typeof Gem;
  iconBg: string;
  activeTone: string;
}[] = [
  {
    id: 'mines',
    label: 'Mines',
    tag: 'Grid',
    icon: Gem,
    iconBg: 'bg-gradient-to-br from-emerald-500 to-teal-500 text-white shadow-xs',
    activeTone:
      'bg-gradient-to-r from-emerald-500/20 to-teal-500/10 border-emerald-500/50 text-emerald-800 dark:text-emerald-300',
  },
  {
    id: 'dice',
    label: 'Dice',
    tag: 'Roll',
    icon: Dices,
    iconBg: 'bg-gradient-to-br from-cyan-500 to-sky-500 text-white shadow-xs',
    activeTone:
      'bg-gradient-to-r from-cyan-500/20 to-sky-500/10 border-cyan-500/50 text-cyan-800 dark:text-cyan-300',
  },
  {
    id: 'tower',
    label: 'Tower',
    tag: 'Climb',
    icon: Building2,
    iconBg: 'bg-gradient-to-br from-amber-400 to-orange-500 text-slate-950 shadow-xs',
    activeTone:
      'bg-gradient-to-r from-amber-500/20 to-orange-500/10 border-amber-500/50 text-amber-800 dark:text-amber-300',
  },
  {
    id: 'blackjack',
    label: 'Blackjack',
    tag: '3:2',
    icon: Spade,
    iconBg: 'bg-gradient-to-br from-violet-500 to-fuchsia-600 text-white shadow-xs',
    activeTone:
      'bg-gradient-to-r from-violet-500/20 to-fuchsia-500/10 border-violet-500/50 text-violet-800 dark:text-violet-300',
  },
  {
    id: 'baccarat',
    label: 'Baccarat',
    tag: 'Banco',
    icon: Crown,
    iconBg: 'bg-gradient-to-br from-rose-500 to-pink-600 text-white shadow-xs',
    activeTone:
      'bg-gradient-to-r from-rose-500/20 to-amber-500/10 border-rose-500/50 text-rose-800 dark:text-rose-300',
  },
  {
    id: 'limbo',
    label: 'Limbo',
    tag: 'Target',
    icon: Rocket,
    iconBg: 'bg-gradient-to-br from-indigo-500 to-blue-600 text-white shadow-xs',
    activeTone:
      'bg-gradient-to-r from-indigo-500/20 to-cyan-500/10 border-indigo-500/50 text-indigo-800 dark:text-indigo-300',
  },
  {
    id: 'keno',
    label: 'Keno',
    tag: 'Pick 10',
    icon: Grid3X3,
    iconBg: 'bg-gradient-to-br from-teal-500 to-emerald-600 text-white shadow-xs',
    activeTone:
      'bg-gradient-to-r from-teal-500/20 to-emerald-500/10 border-teal-500/50 text-teal-800 dark:text-teal-300',
  },
  {
    id: 'crash',
    label: 'Crash',
    tag: 'Curve',
    icon: TrendingUp,
    iconBg: 'bg-gradient-to-br from-orange-500 to-rose-600 text-white shadow-xs',
    activeTone:
      'bg-gradient-to-r from-orange-500/20 to-rose-500/10 border-orange-500/50 text-orange-800 dark:text-orange-300',
  },
  {
    id: 'slide',
    label: 'Slide',
    tag: 'Reel',
    icon: SlidersHorizontal,
    iconBg: 'bg-gradient-to-br from-sky-500 to-indigo-600 text-white shadow-xs',
    activeTone:
      'bg-gradient-to-r from-sky-500/20 to-indigo-500/10 border-sky-500/50 text-sky-800 dark:text-sky-300',
  },
  {
    id: 'color_game',
    label: 'Color Game',
    tag: '3 Colors',
    icon: Palette,
    iconBg: 'bg-gradient-to-br from-fuchsia-500 to-rose-500 text-white shadow-xs',
    activeTone:
      'bg-gradient-to-r from-fuchsia-500/20 to-emerald-500/10 border-fuchsia-500/50 text-fuchsia-800 dark:text-fuchsia-300',
  },
  {
    id: 'sands_of_amun',
    label: 'Sands of Amun',
    tag: '3×3 Slot',
    icon: Sun,
    iconBg: 'bg-gradient-to-br from-amber-400 via-yellow-500 to-orange-600 text-stone-950 shadow-xs',
    activeTone:
      'bg-gradient-to-r from-amber-500/20 to-yellow-500/10 border-amber-500/50 text-amber-800 dark:text-amber-300',
  },
];

export function AppSidebar({
  section,
  activeGame,
  collapsed,
  mobileOpen,
  user,
  siteSettings,
  liveWagerRacesCount,
  liveRainWindowOpen,
  theme = 'dark',
  onToggleTheme,
  onToggleCollapse,
  onCloseMobile,
  onSelectSection,
  onSelectGame,
  onOpenFairness,
  onOpenSupport,
  onRequireAuth,
}: AppSidebarProps) {
  const mainNav: {
    id: AppSectionId;
    label: string;
    icon: typeof Home;
    badge?: string;
    activeClass: string;
    iconColor: string;
  }[] = [
    {
      id: 'home',
      label: 'Home & Notices',
      icon: Home,
      activeClass:
        'bg-gradient-to-r from-amber-500/20 via-emerald-500/15 to-cyan-500/10 border-amber-500/50 text-amber-800 dark:text-amber-300',
      iconColor: 'text-amber-500',
    },
    {
      id: 'games',
      label: 'Originals Games',
      icon: Gamepad2,
      activeClass:
        'bg-gradient-to-r from-cyan-500/20 to-indigo-500/10 border-cyan-500/50 text-cyan-800 dark:text-cyan-300',
      iconColor: 'text-cyan-500',
    },
    {
      id: 'rain',
      label: 'Hourly Rain & Race',
      icon: CloudRain,
      badge: liveRainWindowOpen
        ? 'JOIN'
        : liveWagerRacesCount > 0
          ? 'RACE'
          : undefined,
      activeClass:
        'bg-gradient-to-r from-sky-500/20 to-emerald-500/10 border-sky-500/50 text-sky-800 dark:text-sky-300',
      iconColor: 'text-sky-500',
    },
    {
      id: 'wallet',
      label: 'Wallet & Cash',
      icon: Wallet,
      activeClass:
        'bg-gradient-to-r from-emerald-500/20 to-teal-500/10 border-emerald-500/50 text-emerald-800 dark:text-emerald-300',
      iconColor: 'text-emerald-500',
    },
    {
      id: 'profile',
      label: 'Profile & VIP',
      icon: User,
      activeClass:
        'bg-gradient-to-r from-violet-500/20 to-fuchsia-500/10 border-violet-500/50 text-violet-800 dark:text-violet-300',
      iconColor: 'text-violet-500',
    },
    {
      id: 'security',
      label: 'Security & KYC',
      icon: ShieldCheck,
      activeClass:
        'bg-gradient-to-r from-rose-500/20 to-amber-500/10 border-rose-500/50 text-rose-800 dark:text-rose-300',
      iconColor: 'text-rose-500',
    },
    ...(user?.isAdmin
      ? [
          {
            id: 'admin' as const,
            label: 'Admin Console',
            icon: Shield,
            badge: 'OPS',
            activeClass:
              'bg-gradient-to-r from-fuchsia-500/20 to-amber-500/15 border-fuchsia-500/50 text-fuchsia-800 dark:text-fuchsia-300',
            iconColor: 'text-fuchsia-500',
          },
        ]
      : []),
  ];

  const renderContent = (isMobileDrawer: boolean) => {
    const isMini = !isMobileDrawer && collapsed;
    return (
      <div className="flex flex-col h-full">
        {/* Top bar inside sidebar */}
        <div
          className={`flex items-center ${
            isMini ? 'justify-center px-2' : 'justify-between px-3.5'
          } py-3 border-b border-stone-200/80 dark:border-amber-500/[0.12]`}
        >
          {!isMini && (
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-7 h-7 rounded-lg bg-[#19191B] border border-amber-400/45 overflow-hidden flex items-center justify-center shadow-sm shrink-0">
                <img
                  src="/assets/aistudio/1797083378671_bf045f2e.jpg"
                  alt={`${siteSettings?.siteName || 'HourDrop'} Hub`}
                  className="w-full h-full object-cover scale-[1.12]"
                />
              </span>
              <div className="min-w-0">
                <div className="font-display font-bold text-xs tracking-wide text-stone-900 dark:text-white truncate">
                  {siteSettings?.siteName || 'HourDrop'} Hub
                </div>
                <div className="text-[10px] text-stone-500 dark:text-stone-400 truncate">
                  Games &amp; Controls
                </div>
              </div>
            </div>
          )}

          {isMobileDrawer ? (
            <button
              type="button"
              onClick={onCloseMobile}
              className="p-1.5 rounded-lg bg-stone-100 dark:bg-[#221F26] text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-white cursor-pointer"
              aria-label="Close sidebar"
            >
              <X className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={onToggleCollapse}
              className="p-1.5 rounded-lg bg-stone-100 hover:bg-stone-200 dark:bg-[#1F1D22] dark:hover:bg-[#28252C] border border-stone-200 dark:border-amber-500/[0.15] text-stone-600 dark:text-stone-300 cursor-pointer transition-colors"
              title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            >
              {collapsed ? (
                <PanelLeftOpen className="w-4 h-4" />
              ) : (
                <PanelLeftClose className="w-4 h-4" />
              )}
            </button>
          )}
        </div>

        <div className="flex-1 overflow-y-auto px-2.5 py-3 space-y-5">
          {/* Primary Options */}
          <div className="space-y-1">
            {!isMini && (
              <div className="px-2 pb-1 text-[10px] font-mono uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Platform
              </div>
            )}
            {mainNav.map((item) => {
              const Icon = item.icon;
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  title={isMini ? item.label : undefined}
                  onClick={() => {
                    onSelectSection(item.id);
                    if (isMobileDrawer) onCloseMobile();
                  }}
                  className={`w-full flex items-center ${
                    isMini ? 'justify-center px-2' : 'justify-between px-3'
                  } py-2.5 rounded-xl border text-xs font-semibold transition-all duration-150 whitespace-nowrap cursor-pointer ${
                    active
                      ? `${item.activeClass} shadow-xs`
                      : 'border-transparent text-slate-700 dark:text-slate-300 hover:bg-slate-100/90 dark:hover:bg-[#221F25] hover:text-slate-950 dark:hover:text-white hover:translate-x-0.5'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        active ? '' : item.iconColor
                      }`}
                    />
                    {!isMini && <span className="truncate">{item.label}</span>}
                  </span>
                  {!isMini && item.badge && (
                    <span className="px-1.5 py-0.5 rounded-md bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 font-mono text-[9px] font-bold shrink-0">
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Direct Game Shortcuts */}
          <div className="space-y-1">
            {!isMini && (
              <div className="px-2 pb-1 flex items-center justify-between text-[10px] font-mono uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <span>Game Shortcuts</span>
                <span className="text-cyan-600 dark:text-cyan-400 font-bold">{GAME_SHORTCUTS.length}</span>
              </div>
            )}
            {GAME_SHORTCUTS.map((game) => {
              const Icon = game.icon;
              const active = section === 'games' && activeGame === game.id;
              const isPaused = Boolean(siteSettings?.disabledGames?.includes(game.id));
              return (
                <button
                  key={game.id}
                  type="button"
                  title={isMini ? `${game.label} (${isPaused ? 'Paused' : game.tag})` : undefined}
                  onClick={() => {
                    onSelectGame(game.id);
                    if (isMobileDrawer) onCloseMobile();
                  }}
                  className={`w-full flex items-center ${
                    isMini ? 'justify-center px-2' : 'justify-between px-2.5'
                  } py-1.5 rounded-xl border text-xs font-semibold transition-all duration-150 whitespace-nowrap cursor-pointer ${
                    active
                      ? `${game.activeTone} shadow-xs`
                      : 'border-transparent text-slate-700 dark:text-slate-300 hover:bg-slate-100/90 dark:hover:bg-[#221F25] hover:text-slate-950 dark:hover:text-white hover:translate-x-0.5'
                  } ${isPaused ? 'opacity-55' : ''}`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 transition-transform duration-150 ${game.iconBg}`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                    </span>
                    {!isMini && <span className="truncate">{game.label}</span>}
                  </span>
                  {!isMini && (
                    <span
                      className={`text-[10px] font-mono shrink-0 ${
                        isPaused
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {isPaused ? 'Paused' : game.tag}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Quick Actions */}
          <div className="space-y-1 pt-1 border-t border-stone-200/80 dark:border-amber-500/[0.12]">
            {!isMini && (
              <div className="px-2 pb-1 text-[10px] font-mono uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Quick Tools
              </div>
            )}
            <button
              type="button"
              title={isMini ? 'Provably Fair' : undefined}
              onClick={() => {
                onOpenFairness();
                if (isMobileDrawer) onCloseMobile();
              }}
              className={`w-full flex items-center ${
                isMini ? 'justify-center px-2' : 'gap-2.5 px-3'
              } py-2 rounded-xl text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#221F25] whitespace-nowrap cursor-pointer transition-colors`}
            >
              <Scale className="w-4 h-4 text-amber-500 dark:text-amber-400 shrink-0" />
              {!isMini && <span>Provably Fair</span>}
            </button>
            {user && !user.isAdmin && (
              <button
                type="button"
                title={isMini ? 'Admin Support Inbox' : undefined}
                onClick={() => {
                  onOpenSupport();
                  if (isMobileDrawer) onCloseMobile();
                }}
                className={`w-full flex items-center ${
                  isMini ? 'justify-center px-2' : 'gap-2.5 px-3'
                } py-2 rounded-xl text-xs font-medium text-violet-700 dark:text-violet-300 hover:bg-violet-500/10 whitespace-nowrap cursor-pointer transition-colors`}
              >
                <MessageSquare className="w-4 h-4 shrink-0" />
                {!isMini && <span>Personal Support</span>}
              </button>
            )}
            <a
              href={
                siteSettings?.telegramUrl?.startsWith('https://')
                  ? siteSettings.telegramUrl
                  : 'https://t.me/Hourdrop'
              }
              target="_blank"
              rel="noopener noreferrer"
              title={isMini ? 'Live Support (t.me/Hourdrop)' : undefined}
              onClick={() => {
                if (isMobileDrawer) onCloseMobile();
              }}
              className={`w-full flex items-center ${
                isMini ? 'justify-center px-2' : 'justify-between gap-2.5 px-3'
              } py-2 rounded-xl text-xs font-semibold text-sky-700 dark:text-sky-300 bg-sky-500/10 hover:bg-sky-500/20 border border-sky-400/25 whitespace-nowrap transition-colors`}
            >
              <span className="flex items-center gap-2.5">
                <Headphones className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
                {!isMini && <span>Live Support</span>}
              </span>
              {!isMini && <ExternalLink className="w-3.5 h-3.5 opacity-75 shrink-0" />}
            </a>
          </div>
        </div>

        {/* Bottom Theme Switcher & Account Summary */}
        <div className="p-3 border-t border-stone-200/80 dark:border-amber-500/[0.12] bg-gradient-to-br from-stone-50 via-white to-amber-50/40 dark:from-[#141316] dark:via-[#18171A] dark:to-[#1F1A17] space-y-2.5">
          {onToggleTheme && (
            isMini ? (
              <button
                type="button"
                onClick={onToggleTheme}
                title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
                className="w-full py-2 rounded-xl bg-stone-100 hover:bg-stone-200 dark:bg-[#221F25] dark:hover:bg-[#2B2730] border border-stone-200 dark:border-amber-500/[0.16] flex items-center justify-center text-stone-700 dark:text-amber-300 cursor-pointer transition-colors"
              >
                {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-orange-600" />}
              </button>
            ) : (
              <button
                type="button"
                onClick={onToggleTheme}
                className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-stone-100/90 hover:bg-stone-200/80 dark:bg-[#221F25] dark:hover:bg-[#2B2730] border border-stone-200 dark:border-amber-500/[0.15] text-xs font-semibold text-stone-800 dark:text-stone-200 cursor-pointer transition-colors"
              >
                <span className="flex items-center gap-2">
                  {theme === 'dark' ? (
                    <Moon className="w-3.5 h-3.5 text-amber-400" />
                  ) : (
                    <Sun className="w-3.5 h-3.5 text-orange-500" />
                  )}
                  <span>{theme === 'dark' ? 'Obsidian Ember' : 'Warm Parchment'}</span>
                </span>
                <span className="text-[10px] font-mono text-amber-600 dark:text-amber-400">
                  Switch
                </span>
              </button>
            )
          )}

          {!isMini && (
            user ? (
              <div className="space-y-1.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-stone-500 dark:text-stone-400">Main Wallet</span>
                  <span className="font-mono tabular-nums font-bold text-amber-600 dark:text-amber-400">
                    {formatUsd(user.totalBalanceUsd)}
                  </span>
                </div>
                {user.rainBypassRequirements && (
                  <div className="flex items-center gap-1.5 text-[10px] font-mono font-semibold text-amber-700 dark:text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg px-2 py-1">
                    <Sparkles className="w-3 h-3 shrink-0" />
                    <span className="truncate">VIP Rain Pass Active</span>
                  </div>
                )}
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  onRequireAuth();
                  if (isMobileDrawer) onCloseMobile();
                }}
                className="w-full py-2 rounded-xl bg-gradient-to-r from-yellow-400 via-amber-400 to-orange-500 hover:brightness-105 text-stone-950 font-bold text-xs cursor-pointer shadow-sm"
              >
                Sign In to Play
              </button>
            )
          )}
        </div>
      </div>
    );
  };

  return (
    <>
      {/* Desktop Docked Collapsible Rail */}
      <aside
        className={`hidden md:flex flex-col shrink-0 sticky top-[59px] h-[calc(100dvh-59px)] bg-white/95 dark:bg-[#151417]/95 backdrop-blur border-r border-stone-200 dark:border-amber-500/[0.14] transition-[width] duration-200 z-30 ${
          collapsed ? 'w-[64px]' : 'w-[216px] xl:w-[232px]'
        }`}
      >
        {renderContent(false)}
      </aside>

      {/* Mobile Slide-Over Drawer */}
      {mobileOpen && (
        <div className="md:hidden fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-stone-950/65 backdrop-blur-xs"
            onClick={onCloseMobile}
          />
          <aside className="relative w-[272px] max-w-[85vw] h-full bg-white dark:bg-[#151417] border-r border-stone-200 dark:border-amber-500/[0.14] shadow-2xl z-10">
            {renderContent(true)}
          </aside>
        </div>
      )}
    </>
  );
}
