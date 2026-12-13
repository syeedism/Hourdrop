import { useEffect, useState } from 'react';
import { Spade, Sparkles, ShieldCheck } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { soundFX } from '../../lib/sound';
import type { BetRecord, ClientUser, PlayingCard, RainConfig, WalletType } from '../../types';
import { CardView, formatCryptoAmount } from '../CryptoIcon';
import { BetControls } from './BetControls';

interface BlackjackGameProps {
  user: ClientUser | null;
  rates: RainConfig['rates'];
  houseEdge?: number;
  walletType?: WalletType;
  onWalletTypeChange?: (w: WalletType) => void;
  onUserUpdate: (u: ClientUser) => void;
  onBetCompleted: (b: BetRecord) => void;
  onRequireAuth: () => void;
}

function calcTotal(hand: PlayingCard[]): number {
  let total = 0;
  let aces = 0;
  for (const c of hand) {
    total += c.value;
    if (c.rank === 'A') aces++;
  }
  while (total > 21 && aces > 0) {
    total -= 10;
    aces--;
  }
  return total;
}

export function BlackjackGame({
  user,
  rates,
  houseEdge = 0.5,
  walletType: controlledWalletType,
  onWalletTypeChange,
  onUserUpdate,
  onBetCompleted,
  onRequireAuth,
}: BlackjackGameProps) {
  const [internalWalletType, setInternalWalletType] = useState<WalletType>('main');
  const walletType = controlledWalletType ?? internalWalletType;
  const setWalletType = onWalletTypeChange ?? setInternalWalletType;
  const [betAmount, setBetAmount] = useState('10.0000');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [finishedState, setFinishedState] = useState<{
    outcome: string;
    playerHand: PlayingCard[];
    dealerHand: PlayingCard[];
    playerTotal: number;
    dealerTotal: number;
    multiplier: number;
    payout: number;
  } | null>(null);

  const active = user?.activeBlackjack || null;

  useEffect(() => {
    if (active) {
      if (!controlledWalletType) {
        setInternalWalletType(active.walletType || 'main');
      }
      setBetAmount(formatCryptoAmount(active.betAmount, 'USDT'));
    }
  }, [active?.id, controlledWalletType]);

  const handleDeal = async () => {
    if (!user) {
      onRequireAuth();
      return;
    }
    setError('');
    setFinishedState(null);
    setLoading(true);
    try {
      soundFX.card();
      const res = await apiRequest<{
        status: 'active' | 'finished';
        outcome?: string;
        playerHand: PlayingCard[];
        dealerHand?: PlayingCard[];
        playerTotal: number;
        dealerTotal?: number;
        multiplier?: number;
        payout?: number;
        bet?: BetRecord;
        user: ClientUser;
      }>('/api/games/blackjack/start', {
        method: 'POST',
        body: JSON.stringify({
          currency: 'USDT',
          walletType,
          betAmount: Number(betAmount),
        }),
      });
      onUserUpdate(res.user);
      if (res.status === 'finished') {
        setFinishedState({
          outcome: res.outcome || 'finished',
          playerHand: res.playerHand,
          dealerHand: res.dealerHand || [],
          playerTotal: res.playerTotal,
          dealerTotal: res.dealerTotal || 0,
          multiplier: res.multiplier || 0,
          payout: res.payout || 0,
        });
        if (res.outcome === 'blackjack') soundFX.win();
        else if (res.outcome === 'dealer_blackjack') soundFX.bust();
        if (res.bet) onBetCompleted(res.bet);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to deal hand.');
    } finally {
      setLoading(false);
    }
  };

  const handleAction = async (action: 'hit' | 'stand' | 'double') => {
    if (!active || loading) return;
    setError('');
    setLoading(true);
    try {
      soundFX.card();
      const res = await apiRequest<{
        status: 'active' | 'finished';
        outcome?: string;
        playerHand: PlayingCard[];
        dealerHand?: PlayingCard[];
        playerTotal: number;
        dealerTotal?: number;
        multiplier?: number;
        payout?: number;
        bet?: BetRecord;
        user: ClientUser;
      }>('/api/games/blackjack/action', {
        method: 'POST',
        body: JSON.stringify({ action }),
      });
      onUserUpdate(res.user);
      if (res.status === 'finished') {
        setFinishedState({
          outcome: res.outcome || 'lose',
          playerHand: res.playerHand,
          dealerHand: res.dealerHand || [],
          playerTotal: res.playerTotal,
          dealerTotal: res.dealerTotal || 0,
          multiplier: res.multiplier || 0,
          payout: res.payout || 0,
        });
        if (res.outcome === 'win') soundFX.win();
        else if (res.outcome === 'lose' || res.outcome === 'bust') soundFX.bust();
        if (res.bet) onBetCompleted(res.bet);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setLoading(false);
    }
  };

  const displayedPlayerHand = active ? active.playerHand : finishedState?.playerHand || [];
  const displayedDealerHand = active
    ? [active.dealerVisibleCard]
    : finishedState?.dealerHand || [];
  const playerScore = displayedPlayerHand.length > 0 ? calcTotal(displayedPlayerHand) : null;
  const activeAvail = active
    ? (active.walletType === 'bonus'
        ? user?.bonusBalanceUsdt
        : active.walletType === 'rain'
          ? user?.rainBalanceUsdt
          : user?.balances.USDT) || 0
    : 0;
  const canDouble =
    Boolean(active) &&
    active!.playerHand.length === 2 &&
    !active!.doubled &&
    activeAvail >= active!.betAmount;

  const playerWon =
    finishedState?.outcome === 'win' || finishedState?.outcome === 'blackjack';
  const isPush = finishedState?.outcome === 'push';
  const bjEdge = Math.min(25, Math.max(0.1, Number(houseEdge) || 0.5));
  const bjScale = ((100 - bjEdge) / 100) / 0.995;
  const bjWinMult = Math.max(1.1, Math.floor((1 + bjScale) * 100) / 100);
  const bjNaturalMult = Math.max(1.2, Math.floor((1 + 1.5 * bjScale) * 100) / 100);

  return (
    <div className="flex flex-col gap-3.5">
      {/* Top Compact Viewport-Fit Felt Casino Table Arena */}
      <div
        className={`relative overflow-hidden rounded-2xl border-2 ${
          playerWon ? 'border-emerald-400/80 shadow-[0_0_32px_-8px_rgba(16,185,129,0.45)]' : 'border-violet-500/40'
        } bg-[radial-gradient(ellipse_at_center,#1b2421_0%,#141416_58%,#0d0d0f_100%)] p-3.5 sm:p-5 flex flex-col justify-between min-h-[340px] ${
          finishedState && !playerWon && !isPush ? 'animate-board-shake' : ''
        }`}
      >
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          <div className="absolute -top-24 left-1/2 -translate-x-1/2 w-[480px] h-[200px] rounded-full bg-violet-500/15 blur-3xl animate-ambient-float" />
          <svg
            viewBox="0 0 800 200"
            className="w-full max-w-[600px] mx-auto opacity-30 mt-5"
            aria-hidden="true"
          >
            <path
              id="bj-arc"
              d="M 70 35 A 350 180 0 0 0 730 35"
              fill="none"
              stroke="#34d399"
              strokeWidth="1.5"
              strokeDasharray="5 5"
            />
            <text
              fill="#a7f3d0"
              fontSize="12"
              fontWeight="700"
              letterSpacing="4"
              textAnchor="middle"
            >
              <textPath href="#bj-arc" startOffset="50%">
                BLACKJACK PAYS 3 TO 2 · DEALER STANDS ON ALL 17
              </textPath>
            </text>
          </svg>
        </div>

        {/* Table Header */}
        <div className="relative z-10 flex items-center justify-between border-b border-white/[0.1] pb-2 mb-2.5">
          <div className="flex items-center gap-2">
            <div className="w-6 h-6 rounded-lg bg-gradient-to-br from-violet-500 to-fuchsia-600 flex items-center justify-center shadow-sm">
              <Spade className="w-3.5 h-3.5 text-white" />
            </div>
            <span className="text-xs sm:text-sm font-bold text-white">Blackjack 21</span>
          </div>
          <span className="text-[11px] font-mono text-emerald-300">
            {(100 - bjEdge).toFixed(1)}% RTP · Win {bjWinMult.toFixed(2)}x · Natural {bjNaturalMult.toFixed(2)}x
          </span>
        </div>

        {/* Dealer Hand Zone */}
        <div className="relative z-10 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] uppercase tracking-wider font-bold text-amber-100/90">
              Dealer Hand
            </span>
            <div className="px-2.5 py-0.5 rounded-lg bg-[#111113]/85 border border-violet-400/35 font-mono tabular-nums text-[11px] font-bold text-violet-200 shadow-inner">
              {active
                ? `${active.dealerVisibleCard.value === 11 ? '11' : active.dealerVisibleCard.value} + ?`
                : finishedState
                ? `Total: ${finishedState.dealerTotal}`
                : 'Ready'}
            </div>
          </div>

          <div className="flex flex-wrap gap-2.5 min-h-[104px] items-center justify-center sm:justify-start bg-[#111113]/60 border border-violet-300/15 rounded-xl p-2.5 shadow-inner">
            {displayedDealerHand.length === 0 ? (
              <>
                <CardView hidden animDelayMs={0} />
                <CardView hidden animDelayMs={60} />
              </>
            ) : (
              <>
                {displayedDealerHand.map((card, i) => (
                  <CardView
                    key={`${card.rank}${card.suit}${i}`}
                    card={card}
                    animDelayMs={i * 75}
                  />
                ))}
                {active && <CardView hidden animDelayMs={displayedDealerHand.length * 75} />}
              </>
            )}
          </div>
        </div>

        {/* Center Result / Table Crest */}
        <div className="relative z-10 my-2.5 flex items-center justify-center">
          {finishedState ? (
            <div className="relative">
              {playerWon && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute -inset-2 rounded-2xl border border-emerald-400/65 animate-win-burst"
                />
              )}
              <div
                className={`relative flex items-center gap-2 px-4 py-1.5 rounded-xl border text-xs font-bold font-mono tabular-nums shadow-lg backdrop-blur-sm animate-game-pop ${
                  playerWon
                    ? 'bg-emerald-500/20 border-emerald-300/60 text-emerald-100 shadow-emerald-500/20'
                    : isPush
                    ? 'bg-amber-500/20 border-amber-300/60 text-amber-100 shadow-amber-500/20'
                    : 'bg-rose-500/20 border-rose-400/60 text-rose-100 shadow-rose-500/20'
                }`}
              >
                {playerWon ? (
                  <Sparkles className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                ) : (
                  <ShieldCheck className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                )}
                <span>
                  {finishedState.outcome === 'blackjack' &&
                    `Natural Blackjack 3:2 · Won ${formatCryptoAmount(finishedState.payout, 'USDT')} USDT`}
                  {finishedState.outcome === 'win' &&
                    `You Won · ${formatCryptoAmount(finishedState.payout, 'USDT')} USDT`}
                  {finishedState.outcome === 'push' &&
                    `Push · Returned ${formatCryptoAmount(finishedState.payout, 'USDT')} USDT`}
                  {(finishedState.outcome === 'lose' ||
                    finishedState.outcome === 'bust' ||
                    finishedState.outcome === 'dealer_blackjack') &&
                    `Dealer Wins (${finishedState.outcome.replace('_', ' ')})`}
                </span>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-3 w-full">
              <div className="h-px flex-1 bg-gradient-to-r from-transparent via-emerald-400/35 to-violet-400/35" />
              <span className="text-[10px] font-mono uppercase tracking-[0.2em] text-emerald-200/80">
                {active ? 'Your Turn' : 'Place Bet to Deal'}
              </span>
              <div className="h-px flex-1 bg-gradient-to-l from-transparent via-emerald-400/35 to-violet-400/35" />
            </div>
          )}
        </div>

        {/* Player Hand Zone */}
        <div className="relative z-10 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] uppercase tracking-wider font-bold text-emerald-100">
              Your Hand
            </span>
            <div
              className={`px-2.5 py-0.5 rounded-lg border font-mono tabular-nums text-[11px] font-bold shadow-inner ${
                playerScore !== null && playerScore > 21
                  ? 'bg-rose-950/80 border-rose-400/50 text-rose-200'
                  : playerScore === 21
                  ? 'bg-emerald-950/80 border-emerald-300/60 text-emerald-200'
                  : 'bg-[#111113]/85 border-emerald-400/40 text-emerald-200'
              }`}
            >
              {playerScore !== null ? `Total: ${playerScore}` : 'Waiting'}
            </div>
          </div>

          <div
            className={`flex flex-wrap gap-2.5 min-h-[104px] items-center justify-center sm:justify-start rounded-xl p-2.5 border transition-colors shadow-inner ${
              playerWon
                ? 'bg-emerald-500/15 border-emerald-300/55'
                : 'bg-[#111113]/60 border-emerald-300/20'
            }`}
          >
            {displayedPlayerHand.length === 0 ? (
              <>
                <CardView hidden animDelayMs={0} />
                <CardView hidden animDelayMs={60} />
              </>
            ) : (
              displayedPlayerHand.map((card, i) => (
                <CardView
                  key={`${card.rank}${card.suit}${i}`}
                  card={card}
                  animDelayMs={i * 75}
                />
              ))
            )}
          </div>
        </div>
      </div>

      {/* Bottom Game Control Panel */}
      <div className="bg-white dark:bg-[#18171A] border border-slate-200 dark:border-amber-500/[0.14] rounded-2xl p-3.5 sm:p-4 space-y-3">
        {active && (
          <div className="bg-violet-500/10 border border-violet-500/35 rounded-xl px-3.5 py-2 flex items-center justify-between text-xs animate-game-pop">
            <span className="text-violet-600 dark:text-violet-300 font-medium">Active Stake</span>
            <span className="font-mono tabular-nums text-slate-900 dark:text-white font-bold">
              {formatCryptoAmount(active.betAmount, 'USDT')} USDT
            </span>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_240px] gap-3.5 items-end">
          <BetControls
            user={user}
            rates={rates}
            walletType={active ? active.walletType || walletType : walletType}
            setWalletType={setWalletType}
            betAmount={betAmount}
            setBetAmount={setBetAmount}
            disabled={Boolean(active)}
            layout="horizontal"
          />

          <div className="bg-slate-50 dark:bg-[#111113] border border-slate-200 dark:border-amber-500/[0.12] rounded-xl p-2.5 grid grid-cols-3 gap-2 text-[10px] sm:text-[11px] text-center">
            <div>
              <span className="block text-slate-500 dark:text-slate-400">Blackjack</span>
              <span className="font-mono tabular-nums text-emerald-600 dark:text-emerald-400 font-semibold">
                3:2 (2.50x)
              </span>
            </div>
            <div>
              <span className="block text-slate-500 dark:text-slate-400">Dealer</span>
              <span className="font-mono text-violet-600 dark:text-violet-400 font-semibold">
                Stands 17
              </span>
            </div>
            <div>
              <span className="block text-slate-500 dark:text-slate-400">Double</span>
              <span className="font-mono text-amber-600 dark:text-amber-400 font-semibold">
                Any 2 Cards
              </span>
            </div>
          </div>

          <div className="space-y-2">
            {error && (
              <div className="text-[11px] text-rose-700 dark:text-rose-400 bg-rose-500/10 border border-rose-500/30 rounded-lg px-2.5 py-1.5">
                {error}
              </div>
            )}
            {active ? (
              <div className="space-y-1.5">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => handleAction('hit')}
                    className="py-2.5 px-3 rounded-xl bg-gradient-to-r from-cyan-400 to-sky-400 hover:brightness-105 text-slate-950 font-bold text-xs sm:text-sm transition-all cursor-pointer disabled:opacity-50"
                  >
                    Hit
                  </button>
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => handleAction('stand')}
                    className="py-2.5 px-3 rounded-xl bg-gradient-to-r from-emerald-400 to-teal-400 hover:brightness-105 text-slate-950 font-bold text-xs sm:text-sm transition-all cursor-pointer disabled:opacity-50"
                  >
                    Stand
                  </button>
                </div>
                <button
                  type="button"
                  disabled={loading || !canDouble}
                  onClick={() => handleAction('double')}
                  className="w-full py-1.5 px-3 rounded-xl bg-violet-500/15 hover:bg-violet-500/25 border border-violet-500/45 text-violet-700 dark:text-violet-200 font-semibold text-xs transition-colors disabled:opacity-40 cursor-pointer"
                >
                  Double Down (2x Stake)
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={loading}
                onClick={handleDeal}
                className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-violet-500 to-fuchsia-600 hover:brightness-110 text-white font-bold text-xs sm:text-sm transition-all disabled:opacity-50 cursor-pointer whitespace-nowrap shadow-md shadow-violet-500/20"
              >
                {user ? 'Deal Blackjack' : 'Sign In to Deal'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
