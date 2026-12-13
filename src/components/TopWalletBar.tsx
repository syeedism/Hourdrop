import { Check, CloudRain, Gift, Plus, Wallet } from 'lucide-react';
import type { ClientUser, WalletType } from '../types';

interface TopWalletBarProps {
  user: ClientUser;
  selectedWallet: WalletType;
  onSelectWallet: (wallet: WalletType) => void;
  onOpenWallet: () => void;
  compact?: boolean;
}

function formatWalletUsd(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.max(0, amount) : 0;
  if (safe > 0 && safe < 0.01) {
    return `$${safe.toFixed(4)}`;
  }
  return `$${safe.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function TopWalletBar({
  user,
  selectedWallet,
  onSelectWallet,
  onOpenWallet,
  compact = false,
}: TopWalletBarProps) {
  const mainBal = user.balances.USDT || 0;
  const rainBal = user.rainBalanceUsdt || 0;
  const bonusBal = user.bonusBalanceUsdt || 0;

  const wallets: {
    id: WalletType;
    label: string;
    balance: number;
    icon: typeof Wallet;
    activeClass: string;
    iconActiveClass: string;
    balActiveClass: string;
  }[] = [
    {
      id: 'main',
      label: 'Main',
      balance: mainBal,
      icon: Wallet,
      activeClass:
        'bg-emerald-500/15 dark:bg-emerald-500/20 border-emerald-500/65 text-emerald-900 dark:text-emerald-200 shadow-xs',
      iconActiveClass: 'text-emerald-600 dark:text-emerald-400',
      balActiveClass: 'text-emerald-800 dark:text-emerald-300',
    },
    {
      id: 'rain',
      label: 'Rain',
      balance: rainBal,
      icon: CloudRain,
      activeClass:
        'bg-cyan-500/15 dark:bg-cyan-500/20 border-cyan-500/65 text-cyan-900 dark:text-cyan-200 shadow-xs',
      iconActiveClass: 'text-cyan-600 dark:text-cyan-400',
      balActiveClass: 'text-cyan-800 dark:text-cyan-300',
    },
    {
      id: 'bonus',
      label: 'Bonus',
      balance: bonusBal,
      icon: Gift,
      activeClass:
        'bg-violet-500/15 dark:bg-violet-500/20 border-violet-500/65 text-violet-900 dark:text-violet-200 shadow-xs',
      iconActiveClass: 'text-violet-600 dark:text-violet-400',
      balActiveClass: 'text-violet-800 dark:text-violet-300',
    },
  ];

  return (
    <div
      className={
        compact
          ? 'grid grid-cols-3 gap-1.5 w-full'
          : 'flex items-center gap-1.5 bg-stone-100/90 dark:bg-[#0F0E11] border border-stone-200 dark:border-amber-500/[0.16] rounded-xl p-1'
      }
      role="group"
      aria-label="Select active playing wallet"
    >
      {wallets.map((w) => {
        const Icon = w.icon;
        const isActive = selectedWallet === w.id;
        return (
          <button
            key={w.id}
            type="button"
            aria-pressed={isActive}
            onClick={() => onSelectWallet(w.id)}
            title={`Use ${w.label} Wallet (${formatWalletUsd(w.balance)} USDT) for games`}
            className={`flex items-center justify-between gap-1.5 rounded-lg border transition-all cursor-pointer whitespace-nowrap shrink-0 ${
              compact ? 'px-2 py-1.5 min-w-0' : 'px-2.5 py-1.5'
            } ${
              isActive
                ? w.activeClass
                : 'bg-white/85 dark:bg-[#1B1A1E]/90 border-stone-200/80 dark:border-transparent text-stone-700 dark:text-stone-300 hover:bg-white dark:hover:bg-[#252329] hover:border-stone-300 dark:hover:border-amber-500/25'
            }`}
          >
            <span className="inline-flex items-center gap-1 min-w-0">
              <Icon
                className={`w-3.5 h-3.5 shrink-0 ${
                  isActive ? w.iconActiveClass : 'text-stone-500 dark:text-stone-400'
                }`}
              />
              <span className="text-[11px] font-semibold tracking-tight">{w.label}</span>
            </span>
            <span className="inline-flex items-center gap-1 shrink-0">
              <span
                className={`text-[11px] font-mono tabular-nums font-bold ${
                  isActive ? w.balActiveClass : 'text-stone-900 dark:text-stone-100'
                }`}
              >
                {formatWalletUsd(w.balance)}
              </span>
              {isActive && (
                <Check className={`w-3 h-3 shrink-0 ${w.iconActiveClass}`} aria-hidden="true" />
              )}
            </span>
          </button>
        );
      })}

      {!compact && (
        <button
          type="button"
          onClick={onOpenWallet}
          title="Open 3-Wallet Cashier (Deposit, Withdraw & Transfer)"
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-gradient-to-r from-yellow-400 via-amber-400 to-orange-500 hover:brightness-105 text-stone-950 font-bold text-[11px] whitespace-nowrap shrink-0 cursor-pointer shadow-xs transition-all"
        >
          <Plus className="w-3.5 h-3.5 shrink-0" />
          <span>Cashier</span>
        </button>
      )}
    </div>
  );
}
