import { CurrencyBadge, formatCryptoAmount, formatUsd } from '../CryptoIcon';
import type { ClientUser, RainConfig, WalletType } from '../../types';

interface BetControlsProps {
  user: ClientUser | null;
  rates: RainConfig['rates'];
  walletType: WalletType;
  setWalletType: (w: WalletType) => void;
  betAmount: string;
  setBetAmount: (val: string) => void;
  disabled?: boolean;
  layout?: 'vertical' | 'horizontal';
}

export function BetControls({
  user,
  rates,
  walletType,
  setWalletType,
  betAmount,
  setBetAmount,
  disabled,
  layout = 'vertical',
}: BetControlsProps) {
  const numericBet = Number(betAmount) || 0;
  const mainBal = user ? user.balances.USDT || 0 : 0;
  const rainBal = user ? user.rainBalanceUsdt || 0 : 0;
  const bonusBal = user ? user.bonusBalanceUsdt || 0 : 0;
  const available =
    walletType === 'bonus' ? bonusBal : walletType === 'rain' ? rainBal : mainBal;
  const usdEq = numericBet * (rates.USDT || 1);

  const scaleBet = (factor: number) => {
    const next = numericBet > 0 ? numericBet * factor : 1;
    const capped = available > 0 ? Math.min(next, available) : next;
    setBetAmount(capped.toFixed(4));
  };

  const setMax = () => {
    if (!user) return;
    setBetAmount(formatCryptoAmount(available, 'USDT'));
  };

  return (
    <div
      className={
        layout === 'horizontal'
          ? 'grid grid-cols-1 sm:grid-cols-2 gap-3 items-start'
          : 'space-y-2.5'
      }
    >
      <div>
        <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-400 mb-1">
          <span>Wallet Source</span>
          <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
            Avail: {formatCryptoAmount(available, 'USDT')} USDT
          </span>
        </div>
        <div className="grid grid-cols-3 gap-1 bg-stone-100 dark:bg-[#111113] p-1 rounded-lg border border-stone-200 dark:border-amber-500/[0.14]">
          <button
            type="button"
            disabled={disabled}
            onClick={() => setWalletType('main')}
            className={`flex flex-col items-center justify-center py-1 px-1 rounded-md text-[10px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              walletType === 'main'
                ? 'bg-white dark:bg-[#221F25] text-emerald-700 dark:text-emerald-400 border border-emerald-400/50 shadow-xs dark:shadow-none'
                : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200 border border-transparent'
            } disabled:opacity-50`}
          >
            <span>Main</span>
            <span className="text-[10px] font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
              {formatCryptoAmount(mainBal, 'USDT')}
            </span>
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => setWalletType('rain')}
            className={`flex flex-col items-center justify-center py-1 px-1 rounded-md text-[10px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              walletType === 'rain'
                ? 'bg-white dark:bg-[#221F25] text-cyan-700 dark:text-cyan-400 border border-cyan-500/50 shadow-xs dark:shadow-none'
                : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200 border border-transparent'
            } disabled:opacity-50`}
          >
            <span>Rain</span>
            <span className="text-[10px] font-mono tabular-nums text-cyan-600 dark:text-cyan-400">
              {formatCryptoAmount(rainBal, 'USDT')}
            </span>
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => setWalletType('bonus')}
            className={`flex flex-col items-center justify-center py-1 px-1 rounded-md text-[10px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              walletType === 'bonus'
                ? 'bg-white dark:bg-[#221F25] text-violet-700 dark:text-violet-400 border border-violet-500/50 shadow-xs dark:shadow-none'
                : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200 border border-transparent'
            } disabled:opacity-50`}
          >
            <span>Bonus</span>
            <span className="text-[10px] font-mono tabular-nums text-violet-600 dark:text-violet-400">
              {formatCryptoAmount(bonusBal, 'USDT')}
            </span>
          </button>
        </div>
        {walletType === 'rain' && user && (user.rainWagerRemainingUsd || 0) > 0.005 && (
          <div className="mt-1 text-[10px] font-mono text-cyan-700 dark:text-cyan-400">
            Rain wager left: {formatUsd(user.rainWagerRemainingUsd)} (≥1.20x unlocks)
          </div>
        )}
        {walletType === 'bonus' && user && (user.bonusWagerRemainingUsd || 0) > 0.005 && (
          <div className="mt-1 text-[10px] font-mono text-violet-600 dark:text-violet-400">
            Bonus wager left: {formatUsd(user.bonusWagerRemainingUsd)} (≥1.20x unlocks)
          </div>
        )}
      </div>

      <div>
        <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-400 mb-1">
          <span>Wager Amount</span>
          <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
            ≈ {formatUsd(usdEq)}
          </span>
        </div>
        <div className="flex items-center gap-1.5 bg-stone-50 dark:bg-[#111113] border border-stone-300 dark:border-amber-500/[0.16] rounded-lg px-2.5 py-1.5 focus-within:border-amber-400">
          <CurrencyBadge currency="USDT" size="sm" />
          <input
            type="number"
            step="any"
            min="0"
            disabled={disabled}
            value={betAmount}
            onChange={(e) => setBetAmount(e.target.value)}
            className="w-full bg-transparent text-xs sm:text-sm font-mono tabular-nums text-stone-900 dark:text-white focus:outline-none disabled:opacity-60"
            placeholder="0.00"
          />
          <button
            type="button"
            disabled={disabled}
            onClick={() => scaleBet(0.5)}
            className="px-1.5 py-1 text-[10px] font-mono bg-stone-200 hover:bg-stone-300 dark:bg-[#221F25] dark:hover:bg-amber-500/25 text-stone-700 dark:text-stone-300 rounded transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer"
          >
            1/2
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => scaleBet(2)}
            className="px-1.5 py-1 text-[10px] font-mono bg-stone-200 hover:bg-stone-300 dark:bg-[#221F25] dark:hover:bg-amber-500/25 text-stone-700 dark:text-stone-300 rounded transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer"
          >
            2x
          </button>
          <button
            type="button"
            disabled={disabled || !user}
            onClick={setMax}
            className="px-1.5 py-1 text-[10px] font-mono bg-stone-200 hover:bg-stone-300 dark:bg-[#221F25] dark:hover:bg-emerald-500/25 text-stone-700 dark:text-emerald-400 rounded transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer"
          >
            Max
          </button>
        </div>
      </div>
    </div>
  );
}
