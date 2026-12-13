import { useEffect, useRef, useState } from 'react';
import { Rocket } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { soundFX } from '../../lib/sound';
import type { BetRecord, ClientUser, RainConfig, WalletType } from '../../types';
import { formatCryptoAmount } from '../CryptoIcon';
import { BetControls } from './BetControls';

interface LimboGameProps {
  user: ClientUser | null;
  rates: RainConfig['rates'];
  houseEdge?: number;
  walletType?: WalletType;
  onWalletTypeChange?: (w: WalletType) => void;
  onUserUpdate: (u: ClientUser) => void;
  onBetCompleted: (b: BetRecord) => void;
  onRequireAuth: () => void;
}

interface LimboRoundOutcome {
  id: number;
  crashMultiplier: number;
  targetMultiplier: number;
  won: boolean;
  payout: number;
}

export function LimboGame({
  user,
  rates,
  houseEdge = 1,
  walletType: controlledWalletType,
  onWalletTypeChange,
  onUserUpdate,
  onBetCompleted,
  onRequireAuth,
}: LimboGameProps) {
  const [internalWalletType, setInternalWalletType] = useState<WalletType>('main');
  const walletType = controlledWalletType ?? internalWalletType;
  const setWalletType = onWalletTypeChange ?? setInternalWalletType;
  const [betAmount, setBetAmount] = useState('10.0000');
  const [targetInput, setTargetInput] = useState('2.00');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [displayMult, setDisplayMult] = useState(1.0);
  const [lastOutcome, setLastOutcome] = useState<LimboRoundOutcome | null>(null);
  const [history, setHistory] = useState<LimboRoundOutcome[]>([]);
  const rafRef = useRef<number | null>(null);
  const seqRef = useRef(0);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
      }
    };
  }, []);

  const edgePct = Math.min(25, Math.max(0.1, Number(houseEdge) || 1));
  const rtpPct = Math.round((100 - edgePct) * 100) / 100;
  const parsedTarget = Number(targetInput);
  const validTarget = Number.isFinite(parsedTarget)
    ? Math.min(1_000_000, Math.max(1.01, Math.round(parsedTarget * 100) / 100))
    : 2.0;
  const winChance = Math.min(98.99, Math.max(0.0001, Math.round((rtpPct / validTarget) * 10000) / 10000));
  const numericBet = Number(betAmount) || 0;
  const projectedPayout = numericBet * validTarget;

  const animateRollTo = (finalMult: number, onDone: () => void) => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
    }
    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion || finalMult <= 1.01) {
      setDisplayMult(finalMult);
      onDone();
      return;
    }

    const duration = Math.min(480, Math.max(220, 180 + Math.log10(Math.max(1, finalMult)) * 120));
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const current = 1 + (finalMult - 1) * eased;
      setDisplayMult(t < 1 ? current : finalMult);
      if (t < 1) {
        rafRef.current = requestAnimationFrame(step);
      } else {
        rafRef.current = null;
        onDone();
      }
    };
    rafRef.current = requestAnimationFrame(step);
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
      }>('/api/games/limbo/play', {
        method: 'POST',
        body: JSON.stringify({
          currency: 'USDT',
          walletType,
          betAmount: numericBet,
          targetMultiplier: validTarget,
        }),
      });

      const outcome: LimboRoundOutcome = {
        id: ++seqRef.current,
        crashMultiplier: res.crashMultiplier,
        targetMultiplier: res.targetMultiplier,
        won: res.won,
        payout: res.payout,
      };

      onUserUpdate(res.user);
      onBetCompleted(res.bet);
      setLastOutcome(outcome);
      setHistory((prev) => [outcome, ...prev].slice(0, 10));

      animateRollTo(res.crashMultiplier, () => {
        if (res.won) soundFX.win();
        else soundFX.bust();
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Limbo round failed.');
    } finally {
      setLoading(false);
    }
  };

  const progressRatio = lastOutcome
    ? Math.min(100, Math.max(4, (lastOutcome.crashMultiplier / lastOutcome.targetMultiplier) * 100))
    : 50;

  return (
    <div className="flex flex-col gap-3.5">
      {/* Top Game Display Arena */}
      <div
        className={`rounded-2xl border border-slate-200 dark:border-amber-500/[0.14] p-4 sm:p-6 flex flex-col justify-between gap-5 min-h-[280px] relative overflow-hidden bg-white dark:bg-[#18171A] ${
          lastOutcome && !lastOutcome.won ? 'animate-board-shake' : ''
        }`}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-16 left-1/3 w-64 h-64 rounded-full bg-indigo-500/15 blur-3xl animate-ambient-float"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-16 right-1/4 w-56 h-56 rounded-full bg-cyan-500/12 blur-3xl animate-ambient-float"
        />

        {/* Top Bar: Game Header & Recent Multipliers */}
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-indigo-500 to-cyan-500 text-white flex items-center justify-center shadow-md shadow-indigo-500/25">
              <Rocket className={`w-4 h-4 ${loading ? 'animate-rocket-hover' : ''}`} />
            </div>
            <div>
              <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                Limbo
              </span>
              <span className="ml-2 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                {rtpPct.toFixed(1)}% RTP · 1.01x – 1,000,000x
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {history.length === 0 ? (
              <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                Recent results will appear here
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

        {/* Center Multiplier Telemetry Display */}
        <div className="relative z-10 flex flex-col items-center justify-center py-2 text-center">
          <div className="mb-2 relative flex items-center justify-center">
            {lastOutcome?.won && (
              <span
                key={`limbo-burst-${lastOutcome.id}`}
                aria-hidden="true"
                className="absolute inset-0 -m-3 rounded-2xl border-2 border-emerald-400/60 animate-win-burst pointer-events-none"
              />
            )}
            <div
              className={`w-12 h-12 rounded-2xl border flex items-center justify-center transition-all ${
                loading
                  ? 'bg-indigo-500/20 border-cyan-400/60 text-cyan-500 animate-rocket-hover shadow-lg shadow-cyan-500/25'
                  : lastOutcome
                    ? lastOutcome.won
                      ? 'bg-emerald-500/15 border-emerald-400/60 text-emerald-500 shadow-lg shadow-emerald-500/20'
                      : 'bg-rose-500/15 border-rose-500/50 text-rose-500'
                    : 'bg-slate-100 dark:bg-[#111113] border-slate-200 dark:border-amber-500/[0.14] text-indigo-500'
              }`}
            >
              <Rocket className="w-6 h-6" />
            </div>
          </div>

          <span className="text-[11px] font-mono text-slate-600 dark:text-slate-400 uppercase tracking-wider">
            Target {validTarget.toFixed(2)}x · Win Chance {winChance.toFixed(2)}%
          </span>
          <div
            key={lastOutcome ? `limbo-${lastOutcome.id}` : 'limbo-idle'}
            className={`mt-1 text-5xl sm:text-6xl font-mono font-black tabular-nums tracking-tight animate-game-pop ${
              lastOutcome
                ? lastOutcome.won
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
                : 'text-indigo-600 dark:text-cyan-400'
            }`}
          >
            {displayMult.toFixed(2)}x
          </div>

          <div className="mt-3 min-h-[28px] flex items-center justify-center">
            {lastOutcome ? (
              <div
                className={`px-3.5 py-1 rounded-xl border text-xs font-mono tabular-nums font-semibold animate-game-pop ${
                  lastOutcome.won
                    ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-800 dark:text-emerald-200'
                    : 'bg-rose-500/15 border-rose-500/50 text-rose-700 dark:text-rose-200'
                }`}
              >
                {lastOutcome.won
                  ? `Won ${formatCryptoAmount(lastOutcome.payout, 'USDT')} USDT · Cleared ${lastOutcome.targetMultiplier.toFixed(2)}x`
                  : `Crashed at ${lastOutcome.crashMultiplier.toFixed(2)}x · Below ${lastOutcome.targetMultiplier.toFixed(2)}x target`}
              </div>
            ) : (
              <span className="text-xs text-slate-600 dark:text-slate-400">
                Set your target multiplier below and launch — hit at or above your target to win
              </span>
            )}
          </div>
        </div>

        {/* Target Progress Gauge */}
        <div className="relative z-10 max-w-xl w-full mx-auto space-y-1.5">
          <div className="flex justify-between text-[10px] font-mono tabular-nums text-slate-600 dark:text-slate-400">
            <span>1.00x</span>
            <span>Target Threshold: {validTarget.toFixed(2)}x</span>
          </div>
          <div className="h-2.5 rounded-full overflow-hidden bg-slate-200 dark:bg-[#111113] border border-slate-300 dark:border-amber-500/[0.14]">
            <div
              className={`h-full transition-all duration-300 ${
                lastOutcome
                  ? lastOutcome.won
                    ? 'bg-gradient-to-r from-emerald-500 to-cyan-400'
                    : 'bg-gradient-to-r from-rose-500 to-pink-500'
                  : 'bg-gradient-to-r from-indigo-500 via-cyan-500 to-emerald-400'
              }`}
              style={{ width: `${progressRatio}%` }}
            />
          </div>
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
            disabled={loading}
            layout="horizontal"
          />

          <div className="space-y-2">
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                  <span>Target Multiplier</span>
                  <span className="font-mono text-cyan-600 dark:text-cyan-400">x</span>
                </div>
                <input
                  type="number"
                  min={1.01}
                  max={1000000}
                  step={0.01}
                  disabled={loading}
                  value={targetInput}
                  onChange={(e) => setTargetInput(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-[#111113] border border-slate-300 dark:border-amber-500/[0.16] rounded-lg px-2.5 py-1.5 text-xs sm:text-sm font-mono tabular-nums font-bold text-slate-900 dark:text-white focus:outline-none focus:border-cyan-500"
                />
              </div>

              <div className="bg-slate-50 dark:bg-[#111113] border border-slate-200 dark:border-amber-500/[0.14] rounded-lg px-2.5 py-1.5 flex flex-col justify-center">
                <div className="flex justify-between text-[10px] text-slate-600 dark:text-slate-400">
                  <span>Chance</span>
                  <span className="font-mono tabular-nums font-semibold text-cyan-600 dark:text-cyan-400">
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
              {[1.25, 2, 5, 10, 50].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  disabled={loading}
                  onClick={() => setTargetInput(preset.toFixed(2))}
                  className={`py-1 text-[11px] font-mono font-semibold rounded-lg border transition-colors cursor-pointer ${
                    Math.abs(validTarget - preset) < 0.005
                      ? 'bg-gradient-to-r from-indigo-600 to-cyan-600 text-white border-cyan-400/50'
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
              disabled={loading}
              onClick={handlePlay}
              className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-indigo-500 to-cyan-500 hover:from-indigo-400 hover:to-cyan-400 text-white font-bold text-xs sm:text-sm transition-all shadow-lg shadow-indigo-500/25 disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              {loading ? 'Launching...' : user ? 'Play Limbo' : 'Sign In to Play'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
