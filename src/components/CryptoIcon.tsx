import type { Currency, PlayingCard, UsdtNetwork } from '../types';

export function CurrencyBadge({
  currency: _currency = 'USDT',
  symbol,
  size = 'sm',
}: {
  currency?: Currency;
  symbol?: string;
  size?: 'sm' | 'md';
}) {
  const dim = size === 'sm' ? 'w-4 h-4 text-[10px]' : 'w-6 h-6 text-xs';
  const cleanSym = (symbol || 'USDT').toUpperCase();
  const glyph =
    cleanSym === 'USDT'
      ? '₮'
      : cleanSym === 'BTC'
        ? '₿'
        : cleanSym === 'ETH'
          ? 'Ξ'
          : cleanSym.slice(0, 2);
  const palette =
    cleanSym === 'USDT'
      ? 'bg-emerald-500/15 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-400'
      : cleanSym === 'BTC'
        ? 'bg-amber-500/15 dark:bg-amber-500/20 text-amber-700 dark:text-amber-300'
        : cleanSym === 'ETH'
          ? 'bg-indigo-500/15 dark:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300'
          : cleanSym === 'SOL'
            ? 'bg-violet-500/15 dark:bg-violet-500/20 text-violet-700 dark:text-violet-300'
            : cleanSym === 'BNB'
              ? 'bg-amber-500/15 dark:bg-amber-500/20 text-amber-700 dark:text-amber-300'
              : cleanSym === 'TRX'
                ? 'bg-rose-500/15 dark:bg-rose-500/20 text-rose-700 dark:text-rose-300'
                : 'bg-cyan-500/15 dark:bg-cyan-500/20 text-cyan-700 dark:text-cyan-300';
  return (
    <span
      className={`${dim} inline-flex items-center justify-center rounded-full ${palette} font-mono font-bold shrink-0`}
      aria-hidden="true"
    >
      {glyph}
    </span>
  );
}

export function NetworkLabel({ network }: { network: string }) {
  const upper = network.toUpperCase();
  const color =
    upper === 'ERC20'
      ? 'text-indigo-600 dark:text-indigo-400'
      : upper === 'BEP20'
        ? 'text-amber-600 dark:text-amber-300'
        : 'text-emerald-600 dark:text-emerald-400';
  return (
    <span className={`text-[10px] font-mono font-semibold uppercase tracking-wider ${color}`}>
      {network}
    </span>
  );
}

export function formatCryptoAmount(amount: number, _currency: Currency = 'USDT'): string {
  if (!Number.isFinite(amount)) return '0.0000';
  return amount.toFixed(4);
}

export function formatUsd(amount: number): string {
  if (!Number.isFinite(amount)) return '$0.00';
  return `$${amount.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function CardView({
  card,
  hidden = false,
  animDelayMs = 0,
}: {
  card?: PlayingCard;
  hidden?: boolean;
  animDelayMs?: number;
}) {
  const animStyle = animDelayMs > 0 ? { animationDelay: `${animDelayMs}ms` } : undefined;

  if (hidden || !card) {
    return (
      <div
        style={animStyle}
        className="w-13 h-19 sm:w-16 sm:h-24 rounded-lg border-2 border-cyan-400/50 bg-gradient-to-br from-[#131B36] via-[#0E1324] to-[#090D1A] p-1 shadow-lg select-none relative overflow-hidden animate-card-deal"
      >
        <div
          className="w-full h-full rounded-md border border-indigo-400/40 flex items-center justify-center relative overflow-hidden"
          style={{
            backgroundImage:
              'repeating-linear-gradient(45deg, rgba(6,182,212,0.16) 0px, rgba(6,182,212,0.16) 4px, transparent 4px, transparent 10px), repeating-linear-gradient(-45deg, rgba(139,92,246,0.16) 0px, rgba(139,92,246,0.16) 4px, transparent 4px, transparent 10px)',
          }}
        >
          <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-[#090D1A]/90 border border-cyan-400/65 flex items-center justify-center shadow-inner">
            <span className="bg-gradient-to-br from-emerald-300 via-cyan-300 to-violet-300 bg-clip-text text-transparent font-mono text-xs font-extrabold tracking-tight">
              V
            </span>
          </div>
        </div>
      </div>
    );
  }

  const isRed = card.suit === 'H' || card.suit === 'D';
  const isCourt = card.rank === 'K' || card.rank === 'Q' || card.rank === 'J';
  const suitGlyph =
    card.suit === 'S' ? '♠' : card.suit === 'H' ? '♥' : card.suit === 'D' ? '♦' : '♣';

  return (
    <div
      style={animStyle}
      className={`w-13 h-19 sm:w-16 sm:h-24 rounded-lg border-2 ${
        isRed ? 'border-rose-200' : 'border-slate-300'
      } bg-gradient-to-b from-white via-[#fcfcfd] to-[#f1f5f9] text-slate-900 flex flex-col justify-between p-1.5 shadow-lg select-none transition-transform duration-150 hover:-translate-y-0.5 relative overflow-hidden animate-card-deal`}
    >
      <div
        className={`text-[11px] sm:text-xs font-extrabold leading-none font-mono flex items-center gap-0.5 ${
          isRed ? 'text-rose-600' : 'text-slate-900'
        }`}
      >
        <span>{card.rank}</span>
        <span className="text-[10px] sm:text-[11px]">{suitGlyph}</span>
      </div>

      <div className="self-center flex flex-col items-center justify-center">
        {isCourt ? (
          <div
            className={`w-7 h-9 sm:w-9 sm:h-10 rounded border flex flex-col items-center justify-center ${
              isRed
                ? 'border-rose-300/80 bg-rose-50/70 text-rose-600'
                : 'border-slate-300 bg-slate-100/80 text-slate-900'
            }`}
          >
            <span className="text-sm sm:text-base font-black leading-none font-mono">
              {card.rank}
            </span>
            <span className="text-xs sm:text-sm leading-none">{suitGlyph}</span>
          </div>
        ) : (
          <div
            className={`text-xl sm:text-2xl leading-none drop-shadow-xs ${
              isRed ? 'text-rose-600' : 'text-slate-900'
            }`}
          >
            {suitGlyph}
          </div>
        )}
      </div>

      <div
        className={`text-[11px] sm:text-xs font-extrabold leading-none font-mono self-end rotate-180 flex items-center gap-0.5 ${
          isRed ? 'text-rose-600' : 'text-slate-900'
        }`}
      >
        <span>{card.rank}</span>
        <span className="text-[10px] sm:text-[11px]">{suitGlyph}</span>
      </div>
    </div>
  );
}
