import { useState } from 'react';
import { Crown, Sparkles } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { soundFX } from '../../lib/sound';
import type { BetRecord, ClientUser, PlayingCard, RainConfig, WalletType } from '../../types';
import { CardView, formatCryptoAmount } from '../CryptoIcon';
import { BetControls } from './BetControls';

interface BaccaratGameProps {
  user: ClientUser | null;
  rates: RainConfig['rates'];
  houseEdge?: number;
  walletType?: WalletType;
  onWalletTypeChange?: (w: WalletType) => void;
  onUserUpdate: (u: ClientUser) => void;
  onBetCompleted: (b: BetRecord) => void;
  onRequireAuth: () => void;
}

export function BaccaratGame({
  user,
  rates,
  houseEdge = 1,
  walletType: controlledWalletType,
  onWalletTypeChange,
  onUserUpdate,
  onBetCompleted,
  onRequireAuth,
}: BaccaratGameProps) {
  const [internalWalletType, setInternalWalletType] = useState<WalletType>('main');
  const walletType = controlledWalletType ?? internalWalletType;
  const setWalletType = onWalletTypeChange ?? setInternalWalletType;
  const [betAmount, setBetAmount] = useState('10.0000');
  const [side, setSide] = useState<'player' | 'banker' | 'tie'>('player');
  const [loading, setLoading] = useState(false);
  const [dealSeq, setDealSeq] = useState(0);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{
    side: 'player' | 'banker' | 'tie';
    winner: 'player' | 'banker' | 'tie';
    playerCards: PlayingCard[];
    bankerCards: PlayingCard[];
    playerTotal: number;
    bankerTotal: number;
    multiplier: number;
    payout: number;
    won: boolean;
    pushed: boolean;
  } | null>(null);

  const handleDeal = async () => {
    if (!user) {
      onRequireAuth();
      return;
    }
    setError('');
    setLoading(true);
    try {
      soundFX.card();
      const res = await apiRequest<{
        side: 'player' | 'banker' | 'tie';
        winner: 'player' | 'banker' | 'tie';
        playerCards: PlayingCard[];
        bankerCards: PlayingCard[];
        playerTotal: number;
        bankerTotal: number;
        multiplier: number;
        payout: number;
        won: boolean;
        pushed: boolean;
        bet: BetRecord;
        user: ClientUser;
      }>('/api/games/baccarat/deal', {
        method: 'POST',
        body: JSON.stringify({
          currency: 'USDT',
          walletType,
          betAmount: Number(betAmount),
          side,
        }),
      });
      onUserUpdate(res.user);
      onBetCompleted(res.bet);
      setResult(res);
      setDealSeq((s) => s + 1);
      if (res.won) soundFX.win();
      else if (!res.pushed) soundFX.bust();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to deal Baccarat.');
    } finally {
      setLoading(false);
    }
  };

  const bacEdge = Math.min(25, Math.max(0.1, Number(houseEdge) || 1));
  const bacScale = ((100 - bacEdge) / 100) / 0.99;
  const playerMult = Math.max(1.1, Math.floor((1 + bacScale) * 100) / 100);
  const bankerMult = Math.max(1.1, Math.floor((1 + 0.95 * bacScale) * 100) / 100);
  const tieMult = Math.max(2, Math.floor((1 + 8 * bacScale) * 100) / 100);

  const sideOptions = [
    {
      id: 'player' as const,
      label: 'Player',
      mult: `${playerMult.toFixed(2)}x`,
      activeClass:
        'bg-sky-500/20 border-sky-400 text-sky-700 dark:text-sky-200',
      multColor: 'text-sky-600 dark:text-sky-300',
    },
    {
      id: 'tie' as const,
      label: 'Tie',
      mult: `${tieMult.toFixed(2)}x`,
      activeClass:
        'bg-amber-400/20 border-amber-400 text-amber-700 dark:text-amber-200',
      multColor: 'text-amber-600 dark:text-amber-300',
    },
    {
      id: 'banker' as const,
      label: 'Banker',
      mult: `${bankerMult.toFixed(2)}x`,
      activeClass:
        'bg-rose-500/20 border-rose-400 text-rose-700 dark:text-rose-200',
      multColor: 'text-rose-600 dark:text-rose-300',
    },
  ];

  return (
    <div className="flex flex-col gap-3.5">
      {/* Top Compact Viewport-Fit Punto Banco Arena */}
      <div
        className={`relative overflow-hidden rounded-2xl border border-amber-500/[0.16] bg-[radial-gradient(ellipse_at_top,#231719_0%,#161417_58%,#0e0d0f_100%)] p-3.5 sm:p-5 flex flex-col justify-between gap-3.5 min-h-[340px] ${
          result && !result.won && !result.pushed ? 'animate-board-shake' : ''
        }`}
      >
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          <div className="absolute -top-24 left-1/4 w-64 h-64 rounded-full bg-sky-500/14 blur-3xl animate-ambient-float" />
          <div className="absolute -top-24 right-1/4 w-64 h-64 rounded-full bg-rose-500/14 blur-3xl animate-ambient-float" />
        </div>

        <div className="relative z-10 flex items-center justify-between border-b border-white/[0.1] pb-2.5">
          <div className="flex items-center gap-2">
            <div className="w-6 h-6 rounded-lg bg-gradient-to-br from-rose-500 to-pink-600 flex items-center justify-center shadow-sm">
              <Crown className="w-3.5 h-3.5 text-white" />
            </div>
            <span className="text-xs sm:text-sm font-bold text-white">Royal Baccarat</span>
            <span className="hidden sm:inline text-[11px] font-mono text-rose-200/80">
              · Punto Banco · {(100 - bacEdge).toFixed(1)}% RTP
            </span>
          </div>
          <span className="text-[11px] font-mono text-slate-300">
            Pick:{' '}
            <strong
              className={
                side === 'player'
                  ? 'text-sky-300'
                  : side === 'banker'
                  ? 'text-rose-300'
                  : 'text-amber-300'
              }
            >
              {side.toUpperCase()}
            </strong>
          </span>
        </div>

        <div key={dealSeq} className="relative z-10 grid grid-cols-1 md:grid-cols-2 gap-3.5 items-stretch">
          {/* Player Wing */}
          <div
            className={`p-3 sm:p-4 rounded-2xl border-2 transition-all flex flex-col justify-between gap-3 relative ${
              result?.winner === 'player'
                ? 'bg-gradient-to-b from-sky-500/20 to-[#17161B] border-sky-400 shadow-lg shadow-sky-500/20'
                : result?.winner === 'tie'
                ? 'bg-gradient-to-b from-amber-500/12 to-[#17161B] border-amber-400/60'
                : side === 'player'
                ? 'bg-[#17161B]/85 border-sky-500/45'
                : 'bg-[#111113]/80 border-amber-500/[0.14]'
            }`}
          >
            <div className="flex items-center justify-between">
              <div>
                <div className="text-[10px] font-mono uppercase tracking-wider text-sky-300">
                  Punto · {playerMult.toFixed(2)}x
                </div>
                <div className="text-sm sm:text-base font-bold text-white flex items-center gap-1.5">
                  Player
                  {result?.winner === 'player' && (
                    <Crown className="w-4 h-4 text-amber-300 animate-game-pop" />
                  )}
                </div>
              </div>
              <div className="relative">
                {result?.winner === 'player' && (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute -inset-1.5 rounded-full border border-sky-300/70 animate-win-ring"
                  />
                )}
                <div
                  className={`relative w-10 h-10 rounded-full border-2 flex items-center justify-center font-mono tabular-nums text-lg font-extrabold shadow-inner ${
                    result?.winner === 'player'
                      ? 'bg-sky-500/25 border-sky-300 text-white animate-game-pop'
                      : 'bg-[#111113] border-sky-500/40 text-sky-300'
                  }`}
                >
                  {result ? result.playerTotal : '–'}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-2 min-h-[104px] items-center justify-center bg-[#111113]/75 border border-sky-400/15 rounded-xl p-2.5">
              {result ? (
                result.playerCards.map((c, i) => (
                  <CardView key={`p-${dealSeq}-${c.rank}${c.suit}${i}`} card={c} animDelayMs={i * 90} />
                ))
              ) : (
                <>
                  <CardView hidden animDelayMs={0} />
                  <CardView hidden animDelayMs={70} />
                </>
              )}
            </div>
          </div>

          {/* Banker Wing */}
          <div
            className={`p-3 sm:p-4 rounded-2xl border-2 transition-all flex flex-col justify-between gap-3 relative ${
              result?.winner === 'banker'
                ? 'bg-gradient-to-b from-rose-500/20 to-[#1a0d1c] border-rose-400 shadow-lg shadow-rose-500/20'
                : result?.winner === 'tie'
                ? 'bg-gradient-to-b from-amber-500/12 to-[#1a0d1c] border-amber-400/60'
                : side === 'banker'
                ? 'bg-[#1A1417]/85 border-rose-500/45'
                : 'bg-[#111113]/80 border-amber-500/[0.14]'
            }`}
          >
            <div className="flex items-center justify-between">
              <div>
                <div className="text-[10px] font-mono uppercase tracking-wider text-rose-300">
                  Banco · {bankerMult.toFixed(2)}x
                </div>
                <div className="text-sm sm:text-base font-bold text-white flex items-center gap-1.5">
                  Banker
                  {result?.winner === 'banker' && (
                    <Crown className="w-4 h-4 text-amber-300 animate-game-pop" />
                  )}
                </div>
              </div>
              <div className="relative">
                {result?.winner === 'banker' && (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute -inset-1.5 rounded-full border border-rose-300/70 animate-win-ring"
                  />
                )}
                <div
                  className={`relative w-10 h-10 rounded-full border-2 flex items-center justify-center font-mono tabular-nums text-lg font-extrabold shadow-inner ${
                    result?.winner === 'banker'
                      ? 'bg-rose-500/25 border-rose-300 text-white animate-game-pop'
                      : 'bg-[#111113] border-rose-500/40 text-rose-300'
                  }`}
                >
                  {result ? result.bankerTotal : '–'}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-2 min-h-[104px] items-center justify-center bg-[#111113]/75 border border-rose-400/15 rounded-xl p-2.5">
              {result ? (
                result.bankerCards.map((c, i) => (
                  <CardView key={`b-${dealSeq}-${c.rank}${c.suit}${i}`} card={c} animDelayMs={i * 90 + 120} />
                ))
              ) : (
                <>
                  <CardView hidden animDelayMs={0} />
                  <CardView hidden animDelayMs={70} />
                </>
              )}
            </div>
          </div>
        </div>

        {/* Outcome Banner */}
        <div className="relative z-10 flex items-center justify-center">
          {result ? (
            <div className="relative">
              {result.won && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute -inset-2 rounded-2xl border border-emerald-400/65 animate-win-burst"
                />
              )}
              <div
                key={`out-${dealSeq}`}
                className={`relative flex items-center gap-2 px-4 py-1.5 rounded-xl border text-xs font-bold font-mono tabular-nums shadow-lg animate-game-pop ${
                  result.won
                    ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-100'
                    : result.pushed
                    ? 'bg-amber-500/20 border-amber-400/60 text-amber-100'
                    : 'bg-rose-500/20 border-rose-400/60 text-rose-100'
                }`}
              >
                {result.won && <Sparkles className="w-3.5 h-3.5 text-emerald-300 shrink-0" />}
                <span>
                  {result.winner.toUpperCase()} WON ({result.playerTotal} vs {result.bankerTotal}) ·{' '}
                  {result.won
                    ? `Won ${formatCryptoAmount(result.payout, 'USDT')} USDT (${result.multiplier}x)`
                    : result.pushed
                    ? 'Tie Push — Stake Returned'
                    : 'House Won'}
                </span>
              </div>
            </div>
          ) : (
            <p className="text-[11px] font-mono text-indigo-100/75 text-center">
              Closest hand to 9 wins · Player {playerMult.toFixed(2)}x · Banker {bankerMult.toFixed(2)}x · Tie {tieMult.toFixed(2)}x
            </p>
          )}
        </div>
      </div>

      {/* Bottom Game Control Panel */}
      <div className="bg-white dark:bg-[#18171A] border border-slate-200 dark:border-amber-500/[0.14] rounded-2xl p-3.5 sm:p-4">
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1.15fr)_210px] gap-3.5 items-end">
          <BetControls
            user={user}
            rates={rates}
            walletType={walletType}
            setWalletType={setWalletType}
            betAmount={betAmount}
            setBetAmount={setBetAmount}
            disabled={loading}
            layout="horizontal"
          />

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-slate-700 dark:text-slate-300">
              <span className="font-medium">Select Wager Position</span>
              <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                Natural 8/9 Stand · Tie Push
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {sideOptions.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setSide(opt.id)}
                  className={`py-2 px-1.5 rounded-xl border text-center transition-all cursor-pointer ${
                    side === opt.id
                      ? opt.activeClass
                      : 'bg-slate-50 dark:bg-[#111113] border-slate-300 dark:border-amber-500/[0.12] text-slate-700 dark:text-slate-300 hover:border-slate-400 dark:hover:border-amber-500/30'
                  }`}
                >
                  <div className="text-xs font-bold">{opt.label}</div>
                  <div
                    className={`text-[10px] font-mono tabular-nums mt-0.5 font-semibold ${
                      side === opt.id ? opt.multColor : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {opt.mult}
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            {error && (
              <div className="text-[11px] text-rose-700 dark:text-rose-400 bg-rose-500/10 border border-rose-500/30 rounded-lg px-2.5 py-1.5">
                {error}
              </div>
            )}
            <button
              type="button"
              disabled={loading}
              onClick={handleDeal}
              className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-rose-500 to-pink-600 hover:brightness-110 text-white font-bold text-xs sm:text-sm transition-all disabled:opacity-50 cursor-pointer whitespace-nowrap shadow-md shadow-rose-500/20"
            >
              {loading ? 'Dealing...' : user ? 'Deal Baccarat' : 'Sign In to Deal'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
