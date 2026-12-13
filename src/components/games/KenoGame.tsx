import { useEffect, useRef, useState } from 'react';
import { Check, Eraser, Grid3X3, Shuffle, Sparkles } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { soundFX } from '../../lib/sound';
import type { BetRecord, ClientUser, KenoRisk, RainConfig, WalletType } from '../../types';
import { formatCryptoAmount } from '../CryptoIcon';
import { BetControls } from './BetControls';

interface KenoGameProps {
  user: ClientUser | null;
  rates: RainConfig['rates'];
  houseEdge?: number;
  walletType?: WalletType;
  onWalletTypeChange?: (w: WalletType) => void;
  onUserUpdate: (u: ClientUser) => void;
  onBetCompleted: (b: BetRecord) => void;
  onRequireAuth: () => void;
}

const KENO_PAYOUT_TABLES: Record<KenoRisk, Record<number, number[]>> = {
  low: {
    1: [0, 3.96],
    2: [0, 1.85, 4.8],
    3: [0, 1.0, 2.2, 20.5],
    4: [0, 0.5, 2.1, 6.2, 32],
    5: [0, 0.5, 1.3, 3.8, 10, 50],
    6: [0, 0, 1.1, 2.5, 9, 44, 220],
    7: [0, 0, 0.9, 2.1, 4.5, 14, 62, 290],
    8: [0, 0, 0.65, 1.55, 3.3, 9.0, 28, 125, 450],
    9: [0, 0, 0.4, 1.3, 2.4, 5.8, 18, 70, 260, 600],
    10: [0, 0, 0.3, 1.1, 1.85, 4.0, 12, 48, 180, 450, 900],
  },
  medium: {
    1: [0, 3.96],
    2: [0, 1.5, 7.1],
    3: [0, 0, 2.95, 48],
    4: [0, 0, 2.1, 10.5, 55],
    5: [0, 0, 1.4, 4.8, 17, 150],
    6: [0, 0, 0, 4.0, 15, 55, 280],
    7: [0, 0, 0, 2.7, 7.5, 22, 95, 450],
    8: [0, 0, 0, 1.9, 4.5, 11, 40, 180, 750],
    9: [0, 0, 0, 1.45, 2.9, 6.8, 22, 90, 360, 900],
    10: [0, 0, 0, 1.15, 2.0, 4.6, 14, 52, 220, 600, 1000],
  },
  high: {
    1: [0, 3.96],
    2: [0, 0, 17.1],
    3: [0, 0, 0, 81.5],
    4: [0, 0, 0, 13.5, 198],
    5: [0, 0, 0, 6.2, 42, 250],
    6: [0, 0, 0, 0, 25, 170, 1000],
    7: [0, 0, 0, 0, 12, 60, 240, 1000],
    8: [0, 0, 0, 0, 6.6, 26, 105, 450, 1000],
    9: [0, 0, 0, 0, 4.0, 12.5, 52, 210, 650, 1000],
    10: [0, 0, 0, 0, 2.8, 7.0, 24, 105, 380, 800, 1000],
  },
};

export function KenoGame({
  user,
  rates,
  houseEdge = 1,
  walletType: controlledWalletType,
  onWalletTypeChange,
  onUserUpdate,
  onBetCompleted,
  onRequireAuth,
}: KenoGameProps) {
  const [internalWalletType, setInternalWalletType] = useState<WalletType>('main');
  const walletType = controlledWalletType ?? internalWalletType;
  const setWalletType = onWalletTypeChange ?? setInternalWalletType;
  const [betAmount, setBetAmount] = useState('10.0000');
  const [risk, setRisk] = useState<KenoRisk>('medium');
  const [picks, setPicks] = useState<number[]>([3, 7, 14, 22, 31]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [revealedCount, setRevealedCount] = useState(0);
  const [lastResult, setLastResult] = useState<{
    picks: number[];
    drawn: number[];
    hits: number[];
    multiplier: number;
    payout: number;
    won: boolean;
  } | null>(null);

  const revealTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (revealTimerRef.current !== null) {
        window.clearInterval(revealTimerRef.current);
      }
    };
  }, []);

  const togglePick = (num: number) => {
    if (loading) return;
    setError('');
    setLastResult(null);
    setRevealedCount(0);
    soundFX.click();
    setPicks((prev) => {
      if (prev.includes(num)) {
        return prev.filter((n) => n !== num);
      }
      if (prev.length >= 10) {
        setError('Maximum 10 numbers can be selected.');
        return prev;
      }
      return [...prev, num].sort((a, b) => a - b);
    });
  };

  const handleAutoPick = (count = 5) => {
    if (loading) return;
    setError('');
    setLastResult(null);
    setRevealedCount(0);
    soundFX.click();
    const targetCount = Math.min(10, Math.max(1, picks.length > 0 ? picks.length : count));
    const pool = Array.from({ length: 40 }, (_, i) => i + 1);
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    setPicks(pool.slice(0, targetCount).sort((a, b) => a - b));
  };

  const handleClear = () => {
    if (loading) return;
    setError('');
    setLastResult(null);
    setRevealedCount(0);
    setPicks([]);
  };

  const handlePlay = async () => {
    if (!user) {
      onRequireAuth();
      return;
    }
    if (picks.length < 1) {
      setError('Select at least 1 number on the grid (1–10).');
      return;
    }
    if (revealTimerRef.current !== null) {
      window.clearInterval(revealTimerRef.current);
      revealTimerRef.current = null;
    }

    setError('');
    setLoading(true);
    setRevealedCount(0);

    try {
      soundFX.click();
      const res = await apiRequest<{
        risk: KenoRisk;
        picks: number[];
        drawn: number[];
        hits: number[];
        multiplier: number;
        payout: number;
        won: boolean;
        bet: BetRecord;
        user: ClientUser;
      }>('/api/games/keno/play', {
        method: 'POST',
        body: JSON.stringify({
          currency: 'USDT',
          walletType,
          betAmount: Number(betAmount),
          picks,
          risk,
        }),
      });

      onUserUpdate(res.user);
      onBetCompleted(res.bet);
      setLastResult({
        picks: res.picks,
        drawn: res.drawn,
        hits: res.hits,
        multiplier: res.multiplier,
        payout: res.payout,
        won: res.won,
      });

      const reducedMotion =
        typeof window !== 'undefined' &&
        window.matchMedia &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;

      if (reducedMotion) {
        setRevealedCount(res.drawn.length);
        setLoading(false);
        if (res.won) soundFX.win();
        else soundFX.bust();
        return;
      }

      let step = 0;
      revealTimerRef.current = window.setInterval(() => {
        step += 1;
        setRevealedCount(step);
        const drawnNum = res.drawn[step - 1];
        if (res.picks.includes(drawnNum)) {
          soundFX.safeTile(step);
        }
        if (step >= res.drawn.length) {
          if (revealTimerRef.current !== null) {
            window.clearInterval(revealTimerRef.current);
            revealTimerRef.current = null;
          }
          setLoading(false);
          if (res.won) soundFX.win();
          else soundFX.bust();
        }
      }, 45);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Keno round failed.');
      setLoading(false);
    }
  };

  const edgePct = Math.min(25, Math.max(0.1, Number(houseEdge) || 1));
  const kenoScale = ((100 - edgePct) / 100) / 0.99;
  const activeTable =
    picks.length > 0
      ? KENO_PAYOUT_TABLES[risk][picks.length].map((m) =>
          m <= 0 ? 0 : Math.max(0.1, Math.round(m * kenoScale * 100) / 100)
        )
      : [];
  const visibleDrawn = lastResult ? lastResult.drawn.slice(0, revealedCount) : [];
  const revealComplete = Boolean(lastResult && revealedCount >= lastResult.drawn.length);
  const currentVisibleHits = lastResult
    ? visibleDrawn.filter((n) => lastResult.picks.includes(n)).length
    : 0;

  return (
    <div className="flex flex-col gap-3.5">
      {/* Top Game Display Arena */}
      <div className="rounded-2xl border border-slate-200 dark:border-amber-500/[0.14] p-3.5 sm:p-5 flex flex-col justify-between gap-3.5 relative overflow-hidden bg-white dark:bg-[#18171A]">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-16 right-1/4 w-60 h-60 rounded-full bg-teal-500/15 blur-3xl animate-ambient-float"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-16 left-1/4 w-52 h-52 rounded-full bg-emerald-500/12 blur-3xl animate-ambient-float"
        />

        {/* Header Row */}
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-teal-500 to-emerald-500 text-slate-950 flex items-center justify-center shadow-md shadow-teal-500/25">
              <Grid3X3 className="w-4 h-4" />
            </div>
            <div>
              <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                Keno
              </span>
              <span className="ml-2 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                40 Numbers · Pick 1–10 · {(100 - edgePct).toFixed(1)}% RTP
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3 font-mono tabular-nums text-[11px]">
            <span className="text-slate-700 dark:text-slate-300">
              Selected: <strong>{picks.length}/10</strong>
            </span>
            {lastResult && (
              <span className="text-emerald-600 dark:text-emerald-400 font-bold">
                Hits: {currentVisibleHits}/{lastResult.picks.length}
              </span>
            )}
          </div>
        </div>

        {/* 8x5 Keno Number Grid */}
        <div className="relative z-10 grid grid-cols-8 gap-1.5 sm:gap-2 max-w-2xl w-full mx-auto">
          {Array.from({ length: 40 }, (_, idx) => {
            const num = idx + 1;
            const isPicked = picks.includes(num);
            const isDrawn = visibleDrawn.includes(num);
            const isHit = isPicked && isDrawn;

            let tileCls =
              'bg-slate-50 dark:bg-[#111113] border-slate-300 dark:border-amber-500/[0.16] text-slate-800 dark:text-slate-200 hover:border-teal-500 dark:hover:border-teal-400';
            if (isHit) {
              tileCls =
                'bg-gradient-to-br from-emerald-400/30 to-teal-400/20 border-emerald-400 text-emerald-900 dark:text-emerald-200 shadow-[0_0_18px_-4px_rgba(16,185,129,0.65)] scale-[1.03] animate-tile-flip';
            } else if (isDrawn) {
              tileCls =
                'bg-rose-500/15 border-rose-500/55 text-rose-700 dark:text-rose-300 animate-tile-flip';
            } else if (isPicked) {
              tileCls =
                'bg-gradient-to-br from-teal-500 to-cyan-600 text-white border-teal-400 shadow-sm';
            }

            return (
              <button
                key={num}
                type="button"
                disabled={loading}
                onClick={() => togglePick(num)}
                className={`relative h-10 sm:h-11 rounded-xl border-2 font-mono tabular-nums text-xs sm:text-sm font-bold flex items-center justify-center transition-all duration-150 active:scale-95 cursor-pointer disabled:cursor-default ${tileCls}`}
                aria-label={`Number ${num}${isHit ? ' hit' : isPicked ? ' selected' : ''}`}
              >
                <span>{num}</span>
                {isHit && (
                  <Sparkles
                    className="w-3 h-3 text-emerald-500 dark:text-emerald-300 absolute top-1 right-1 animate-game-pop"
                    aria-hidden="true"
                  />
                )}
                {!isHit && isPicked && (
                  <Check
                    className="w-2.5 h-2.5 text-white/90 absolute top-1 right-1"
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
        </div>

        {/* Dynamic Payout Multiplier Strip */}
        <div className="relative z-10 max-w-2xl w-full mx-auto space-y-2">
          {picks.length > 0 ? (
            <div className="grid grid-cols-4 sm:grid-cols-6 md:grid-cols-11 gap-1">
              {activeTable.map((mult, hitIdx) => {
                const isMatchedTier = revealComplete && lastResult?.hits.length === hitIdx;
                return (
                  <div
                    key={hitIdx}
                    className={`rounded-lg border px-1.5 py-1 text-center font-mono tabular-nums transition-all ${
                      isMatchedTier
                        ? mult > 0
                          ? 'bg-emerald-500/20 border-emerald-400 text-emerald-700 dark:text-emerald-200 font-bold animate-game-pop'
                          : 'bg-rose-500/15 border-rose-500/60 text-rose-700 dark:text-rose-200 font-bold'
                        : 'bg-slate-50 dark:bg-[#111113] border-slate-200 dark:border-amber-500/[0.14] text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    <div className="text-[10px] font-bold">
                      {mult >= 100 ? `${mult}x` : `${mult.toFixed(2)}x`}
                    </div>
                    <div className="text-[9px] text-slate-500 dark:text-slate-400">
                      {hitIdx} {hitIdx === 1 ? 'hit' : 'hits'}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="text-center text-xs text-slate-600 dark:text-slate-400">
              Tap 1–10 numbers on the grid or use Auto Pick below to view multipliers
            </div>
          )}

          {/* Result Status Line */}
          <div className="min-h-[30px] flex items-center justify-center relative">
            {revealComplete && lastResult ? (
              <div className="relative inline-flex items-center justify-center">
                {lastResult.won && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-0 -m-1 rounded-xl border border-emerald-400/60 animate-win-burst pointer-events-none"
                  />
                )}
                <div
                  className={`px-3.5 py-1 rounded-xl border text-xs font-mono tabular-nums font-semibold animate-game-pop ${
                    lastResult.won
                      ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-800 dark:text-emerald-200'
                      : 'bg-rose-500/15 border-rose-500/50 text-rose-700 dark:text-rose-200'
                  }`}
                >
                  {lastResult.won
                    ? `Matched ${lastResult.hits.length}/${lastResult.picks.length} · Won ${formatCryptoAmount(lastResult.payout, 'USDT')} USDT (${lastResult.multiplier.toFixed(2)}x)`
                    : `Matched ${lastResult.hits.length}/${lastResult.picks.length} · 0.00x`}
                </div>
              </div>
            ) : (
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Rose tiles = house draw · Emerald tiles = matched hits
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Bottom Game Control Panel */}
      <div className="bg-white dark:bg-[#18171A] border border-slate-200 dark:border-amber-500/[0.14] rounded-2xl p-3.5 sm:p-4">
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)_220px] gap-3.5 items-end">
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

          <div className="space-y-2">
            <div>
              <span className="block text-[11px] text-slate-700 dark:text-slate-300 mb-1">
                Risk Level
              </span>
              <div className="grid grid-cols-3 gap-1 bg-slate-100 dark:bg-[#111113] p-1 rounded-xl border border-slate-200 dark:border-amber-500/[0.14]">
                {(['low', 'medium', 'high'] as KenoRisk[]).map((level) => (
                  <button
                    key={level}
                    type="button"
                    disabled={loading}
                    onClick={() => setRisk(level)}
                    className={`py-1.5 text-xs font-semibold rounded-lg capitalize transition-colors cursor-pointer ${
                      risk === level
                        ? 'bg-gradient-to-r from-teal-500 to-cyan-600 text-white'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    } disabled:opacity-50`}
                  >
                    {level}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={loading}
                onClick={() => handleAutoPick(5)}
                className="py-1.5 px-3 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-[#111113] dark:hover:bg-white/[0.06] border border-slate-300 dark:border-amber-500/[0.14] text-xs font-medium text-slate-800 dark:text-slate-200 flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <Shuffle className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                <span>Auto Pick</span>
              </button>
              <button
                type="button"
                disabled={loading || picks.length === 0}
                onClick={handleClear}
                className="py-1.5 px-3 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-[#111113] dark:hover:bg-white/[0.06] border border-slate-300 dark:border-amber-500/[0.14] text-xs font-medium text-slate-800 dark:text-slate-200 flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40 whitespace-nowrap"
              >
                <Eraser className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                <span>Clear Table</span>
              </button>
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
              disabled={loading || picks.length === 0}
              onClick={handlePlay}
              className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-teal-400 to-emerald-500 hover:from-teal-300 hover:to-emerald-400 text-slate-950 font-bold text-xs sm:text-sm transition-all shadow-lg shadow-emerald-500/20 disabled:opacity-45 cursor-pointer whitespace-nowrap"
            >
              {loading
                ? 'Drawing...'
                : user
                  ? `Play Keno (${picks.length}/10)`
                  : 'Sign In to Play'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
