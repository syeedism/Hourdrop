import { useEffect, useRef, useState } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { soundFX } from '../../lib/sound';
import type { BetRecord, ClientUser, RainConfig, WalletType } from '../../types';
import { formatCryptoAmount } from '../CryptoIcon';
import { BetControls } from './BetControls';

interface SlideGameProps {
  user: ClientUser | null;
  rates: RainConfig['rates'];
  houseEdge?: number;
  walletType?: WalletType;
  onWalletTypeChange?: (w: WalletType) => void;
  onUserUpdate: (u: ClientUser) => void;
  onBetCompleted: (b: BetRecord) => void;
  onRequireAuth: () => void;
}

interface SlideRoundOutcome {
  id: number;
  crashMultiplier: number;
  targetMultiplier: number;
  won: boolean;
  payout: number;
}

interface ReelTile {
  key: string;
  mult: number;
  isWinnerSlot: boolean;
}

const PRESET_TILES = [1.12, 1.45, 2.15, 1.04, 3.8, 1.72, 6.4, 1.28, 11.2, 1.9, 2.65, 1.08, 4.9, 1.55, 8.2];
const TILE_WIDTH = 96; // px
const TILE_GAP = 8; // px
const STEP_PX = TILE_WIDTH + TILE_GAP;
const TARGET_INDEX = 24;

function buildSlideReel(landedMult: number, roundId: number): ReelTile[] {
  const tiles: ReelTile[] = [];
  for (let i = 0; i < 31; i++) {
    const mult =
      i === TARGET_INDEX
        ? landedMult
        : PRESET_TILES[(i * 7 + roundId * 3) % PRESET_TILES.length];
    tiles.push({
      key: `r${roundId}-i${i}`,
      mult,
      isWinnerSlot: i === TARGET_INDEX,
    });
  }
  return tiles;
}

function getTileTone(mult: number, isHit: boolean): string {
  if (isHit) {
    return 'bg-emerald-500/20 border-emerald-400 text-emerald-700 dark:text-emerald-200 shadow-lg shadow-emerald-500/20 animate-slot-bounce';
  }
  if (mult >= 8) {
    return 'bg-amber-500/15 border-amber-500/45 text-amber-700 dark:text-amber-300';
  }
  if (mult >= 4) {
    return 'bg-violet-500/15 border-violet-500/45 text-violet-700 dark:text-violet-300';
  }
  if (mult >= 2) {
    return 'bg-cyan-500/15 border-cyan-500/45 text-cyan-700 dark:text-cyan-300';
  }
  return 'bg-slate-100 dark:bg-[#18171A] border-slate-300 dark:border-amber-500/[0.16] text-slate-700 dark:text-slate-300';
}

export function SlideGame({
  user,
  rates,
  houseEdge = 1,
  walletType: controlledWalletType,
  onWalletTypeChange,
  onUserUpdate,
  onBetCompleted,
  onRequireAuth,
}: SlideGameProps) {
  const [internalWalletType, setInternalWalletType] = useState<WalletType>('main');
  const walletType = controlledWalletType ?? internalWalletType;
  const setWalletType = onWalletTypeChange ?? setInternalWalletType;
  const [betAmount, setBetAmount] = useState('10.0000');
  const [targetInput, setTargetInput] = useState('2.00');
  const [loading, setLoading] = useState(false);
  const [sliding, setSliding] = useState(false);
  const [error, setError] = useState('');
  const [reelTiles, setReelTiles] = useState<ReelTile[]>(() => buildSlideReel(2.0, 0));
  const [offsetPx, setOffsetPx] = useState<number>(STEP_PX * 4);
  const [transitionMs, setTransitionMs] = useState(0);
  const [lastOutcome, setLastOutcome] = useState<SlideRoundOutcome | null>(null);
  const [history, setHistory] = useState<SlideRoundOutcome[]>([]);
  const timerRef = useRef<number | null>(null);
  const seqRef = useRef(0);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const edgePct = Math.min(25, Math.max(0.1, Number(houseEdge) || 1));
  const rtpPct = Math.round((100 - edgePct) * 100) / 100;
  const parsedTarget = Number(targetInput);
  const validTarget = Number.isFinite(parsedTarget)
    ? Math.min(1_000_000, Math.max(1.01, Math.round(parsedTarget * 100) / 100))
    : 2.0;
  const winChance = Math.min(
    98.99,
    Math.max(0.0001, Math.round((rtpPct / validTarget) * 10000) / 10000)
  );
  const numericBet = Number(betAmount) || 0;
  const projectedPayout = numericBet * validTarget;

  const triggerReelSlide = (landedMult: number, roundId: number, won: boolean) => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);

    const nextTiles = buildSlideReel(landedMult, roundId);
    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const finalCenterOffset = TARGET_INDEX * STEP_PX + TILE_WIDTH / 2;
    if (reducedMotion) {
      setReelTiles(nextTiles);
      setTransitionMs(0);
      setOffsetPx(finalCenterOffset);
      setSliding(false);
      if (won) soundFX.win();
      else soundFX.bust();
      return;
    }

    setReelTiles(nextTiles);
    setTransitionMs(0);
    setOffsetPx(3 * STEP_PX + TILE_WIDTH / 2);
    setSliding(true);

    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        setTransitionMs(1250);
        // Subtle off-center stop jitter (+/- 10px inside the winning tile) for arcade realism
        const jitter = ((roundId % 5) - 2) * 5;
        setOffsetPx(finalCenterOffset + jitter);
      });
    });

    timerRef.current = window.setTimeout(() => {
      setSliding(false);
      if (won) soundFX.win();
      else soundFX.bust();
      timerRef.current = null;
    }, 1280);
  };

  const handlePlay = async () => {
    if (!user) {
      onRequireAuth();
      return;
    }
    setError('');
    setLoading(true);
    try {
      soundFX.click();
      const res = await apiRequest<{
        crashMultiplier: number;
        targetMultiplier: number;
        winChance: number;
        won: boolean;
        multiplier: number;
        payout: number;
        bet: BetRecord;
        user: ClientUser;
      }>('/api/games/slide/play', {
        method: 'POST',
        body: JSON.stringify({
          currency: 'USDT',
          walletType,
          betAmount: numericBet,
          targetMultiplier: validTarget,
        }),
      });

      const roundId = ++seqRef.current;
      const outcome: SlideRoundOutcome = {
        id: roundId,
        crashMultiplier: res.crashMultiplier,
        targetMultiplier: res.targetMultiplier,
        won: res.won,
        payout: res.payout,
      };

      onUserUpdate(res.user);
      onBetCompleted(res.bet);
      setLastOutcome(outcome);
      setHistory((prev) => [outcome, ...prev].slice(0, 12));

      triggerReelSlide(res.crashMultiplier, roundId, res.won);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Slide round failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex flex-col gap-3.5">
      {/* Top Game Display Arena */}
      <div
        className={`rounded-2xl border border-slate-200 dark:border-amber-500/[0.14] p-4 sm:p-6 flex flex-col justify-between gap-5 min-h-[285px] relative overflow-hidden bg-white dark:bg-[#18171A] ${
          lastOutcome && !sliding && !lastOutcome.won ? 'animate-board-shake' : ''
        }`}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-14 left-1/4 w-64 h-64 rounded-full bg-sky-500/15 blur-3xl animate-ambient-float"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-16 right-1/4 w-56 h-56 rounded-full bg-indigo-500/12 blur-3xl animate-ambient-float"
        />

        {/* Header & Recent Slide Results */}
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-sky-500 to-indigo-600 text-white flex items-center justify-center shadow-md shadow-sky-500/25">
              <SlidersHorizontal className="w-4 h-4" />
            </div>
            <div>
              <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                Slide
              </span>
              <span className="ml-2 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                {rtpPct.toFixed(2)}% RTP · {edgePct.toFixed(2)}% Edge
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {history.length === 0 ? (
              <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                Recent slides will appear here
              </span>
            ) : (
              history.map((item) => (
                <span
                  key={item.id}
                  className={`px-2 py-0.5 rounded-lg text-[11px] font-mono tabular-nums font-semibold border ${
                    item.won
                      ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-700 dark:text-emerald-300'
                      : 'bg-slate-100 dark:bg-[#111113] border-slate-300 dark:border-amber-500/[0.14] text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {item.crashMultiplier.toFixed(2)}x
                </span>
              ))
            )}
          </div>
        </div>

        {/* Horizontal Multiplier Tape Track */}
        <div className="relative z-10 rounded-xl border border-slate-200 dark:border-amber-500/[0.14] bg-slate-50 dark:bg-[#111113] py-6 overflow-hidden">
          {/* Center Pointer Pin */}
          <div className="pointer-events-none absolute inset-y-0 left-1/2 -translate-x-1/2 z-20 flex flex-col items-center justify-between">
            <div className="w-3 h-3 rotate-45 bg-cyan-400 border border-white dark:border-[#111113] -mt-1.5 shadow" />
            <div className="w-0.5 flex-1 bg-gradient-to-b from-cyan-400 via-indigo-400 to-cyan-400 opacity-90" />
            <div className="w-3 h-3 rotate-45 bg-cyan-400 border border-white dark:border-[#111113] -mb-1.5 shadow" />
          </div>

          {/* Left & Right edge fades */}
          <div className="pointer-events-none absolute inset-y-0 left-0 w-14 bg-gradient-to-r from-slate-50 dark:from-[#111113] to-transparent z-10" />
          <div className="pointer-events-none absolute inset-y-0 right-0 w-14 bg-gradient-to-l from-slate-50 dark:from-[#111113] to-transparent z-10" />

          {/* Sliding Track */}
          <div
            className="flex items-center will-change-transform"
            style={{
              gap: `${TILE_GAP}px`,
              transform: `translateX(calc(50% - ${offsetPx}px))`,
              transition:
                transitionMs > 0
                  ? `transform ${transitionMs}ms cubic-bezier(0.12, 0.85, 0.18, 1)`
                  : 'none',
            }}
          >
            {reelTiles.map((tile) => {
              const isHighlighted = Boolean(lastOutcome && !sliding && tile.isWinnerSlot);
              return (
                <div
                  key={tile.key}
                  style={{ width: `${TILE_WIDTH}px` }}
                  className={`shrink-0 h-20 rounded-xl border-2 flex flex-col items-center justify-center transition-colors ${getTileTone(
                    tile.mult,
                    isHighlighted && Boolean(lastOutcome?.won)
                  )} ${
                    isHighlighted && !lastOutcome?.won
                      ? '!border-rose-500 !bg-rose-500/15 !text-rose-700 dark:!text-rose-300 animate-slot-bounce'
                      : ''
                  }`}
                >
                  <span className="text-[10px] font-mono uppercase opacity-70">Mult</span>
                  <span className="text-lg font-mono font-black tabular-nums">
                    {tile.mult.toFixed(2)}x
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Status Banner */}
        <div className="relative z-10 flex items-center justify-center min-h-[30px] text-center">
          {lastOutcome && !sliding ? (
            <div className="relative inline-flex items-center justify-center">
              {lastOutcome.won && (
                <span
                  aria-hidden="true"
                  className="absolute inset-0 -m-1 rounded-xl border border-emerald-400/60 animate-win-burst pointer-events-none"
                />
              )}
              <div
                className={`px-3.5 py-1 rounded-xl border text-xs font-mono tabular-nums font-semibold animate-game-pop ${
                  lastOutcome.won
                    ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-800 dark:text-emerald-200'
                    : 'bg-rose-500/15 border-rose-500/50 text-rose-700 dark:text-rose-200'
                }`}
              >
                {lastOutcome.won
                  ? `Slid onto ${lastOutcome.crashMultiplier.toFixed(2)}x · Won ${formatCryptoAmount(lastOutcome.payout, 'USDT')} USDT!`
                  : `Stopped at ${lastOutcome.crashMultiplier.toFixed(2)}x · Needed ${lastOutcome.targetMultiplier.toFixed(2)}x+`}
              </div>
            </div>
          ) : (
            <span className="text-xs text-slate-600 dark:text-slate-400">
              {sliding
                ? 'Sliding multiplier tape...'
                : `Target ${validTarget.toFixed(2)}x · Land on or above your target to win`}
            </span>
          )}
        </div>
      </div>

      {/* Bottom Game Control Panel */}
      <div className="bg-white dark:bg-[#18171A] border border-slate-200 dark:border-amber-500/[0.14] rounded-2xl p-3.5 sm:p-4">
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_210px] gap-3.5 items-end">
          <BetControls
            user={user}
            rates={rates}
            walletType={walletType}
            setWalletType={setWalletType}
            betAmount={betAmount}
            setBetAmount={setBetAmount}
            disabled={loading || sliding}
            layout="horizontal"
          />

          <div className="space-y-2">
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                  <span>Target Multiplier</span>
                  <span className="font-mono text-sky-600 dark:text-sky-400">x</span>
                </div>
                <input
                  type="number"
                  min={1.01}
                  max={1000000}
                  step={0.01}
                  disabled={loading || sliding}
                  value={targetInput}
                  onChange={(e) => setTargetInput(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-[#111113] border border-slate-300 dark:border-amber-500/[0.16] rounded-lg px-2.5 py-1.5 text-xs sm:text-sm font-mono tabular-nums font-bold text-slate-900 dark:text-white focus:outline-none focus:border-sky-500"
                />
              </div>

              <div className="bg-slate-50 dark:bg-[#111113] border border-slate-200 dark:border-amber-500/[0.14] rounded-lg px-2.5 py-1.5 flex flex-col justify-center">
                <div className="flex justify-between text-[10px] text-slate-600 dark:text-slate-400">
                  <span>Chance</span>
                  <span className="font-mono tabular-nums font-semibold text-sky-600 dark:text-sky-400">
                    {winChance.toFixed(2)}%
                  </span>
                </div>
                <div className="flex justify-between text-[10px] text-slate-600 dark:text-slate-400 mt-0.5">
                  <span>Payout</span>
                  <span className="font-mono tabular-nums font-semibold text-emerald-600 dark:text-emerald-400">
                    {formatCryptoAmount(projectedPayout, 'USDT')}
                  </span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-5 gap-1.5">
              {[1.5, 2, 3, 5, 10].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  disabled={loading || sliding}
                  onClick={() => setTargetInput(preset.toFixed(2))}
                  className={`py-1 text-[11px] font-mono font-semibold rounded-lg border transition-colors cursor-pointer ${
                    Math.abs(validTarget - preset) < 0.005
                      ? 'bg-gradient-to-r from-sky-500 to-indigo-600 text-white border-sky-400/50'
                      : 'bg-slate-50 dark:bg-[#111113] border-slate-300 dark:border-amber-500/[0.14] text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  } disabled:opacity-50`}
                >
                  {preset}x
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
              disabled={loading || sliding}
              onClick={handlePlay}
              className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-sky-500 to-indigo-600 hover:from-sky-400 hover:to-indigo-500 text-white font-bold text-xs sm:text-sm transition-all shadow-lg shadow-sky-500/25 disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              {loading || sliding ? 'Sliding...' : user ? 'Spin Slide' : 'Sign In to Play'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
