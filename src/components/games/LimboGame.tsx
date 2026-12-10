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
  onUserUpdate,
  onBetCompleted,
  onRequireAuth,
}: LimboGameProps) {
  const [walletType, setWalletType] = useState<WalletType>('main');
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

  const parsedTarget = Number(targetInput);
  const validTarget = Number.isFinite(parsedTarget)
    ? Math.min(1_000_000, Math.max(1.01, Math.round(parsedTarget * 100) / 100))
    : 2.0;
  const winChance = Math.min(98.02, Math.max(0.0001, Math.round((99 / validTarget) * 10000) / 10000));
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
        className={`rounded-2xl border border-indigo-500/30 dark:border-indigo-500/25 p-4 sm:p-6 flex flex-col justify-between gap-5 min-h-[270px] relative overflow-hidden bg-gradient-to-b from-indigo-50 via-slate-50 to-white dark:bg-[radial-gradient(circle_at_50%_20%,rgba(99,102,241,0.18),rgba(15,23,42,0.94)_60%,#0B0E14_100%)] shadow-sm dark:shadow-none ${
          lastOutcome && !lastOutcome.won ? 'animate-board-shake' : ''
        }`}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-16 left-1/3 w-56 h-56 rounded-full bg-indigo-400/15 dark:bg-indigo-400/10 blur-3xl animate-ambient-float"
        />

        {/* Top Bar: Game Header & Recent Multipliers */}
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-indigo-500/15 dark:bg-indigo-500/20 border border-indigo-500/40 flex items-center justify-center">
              <Rocket className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            </div>
            <div>
              <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                Limbo
              </span>
              <span className="ml-2 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                99% RTP · 1.01x – 1,000,000x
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
                  className={`px-2 py-0.5 rounded-md text-[11px] font-mono tabular-nums font-semibold border ${
                    item.won
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                      : 'bg-slate-200/70 dark:bg-slate-800/80 border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400'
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
          <span className="text-[11px] font-mono text-slate-600 dark:text-slate-400 uppercase tracking-wider">
            Target {validTarget.toFixed(2)}x · Win Chance {winChance.toFixed(2)}%
          </span>
          <div
            key={lastOutcome ? `limbo-${lastOutcome.id}` : 'limbo-idle'}
            className={`mt-1 text-5xl sm:text-6xl font-mono font-black tabular-nums tracking-tight animate-game-pop ${
              lastOutcome
                ? lastOutcome.won
                  ? 'text-emerald-600 dark:text-emerald-400 dark:drop-shadow-[0_0_16px_rgba(52,211,153,0.4)]'
                  : 'text-rose-600 dark:text-rose-400 dark:drop-shadow-[0_0_16px_rgba(244,63,94,0.35)]'
                : 'text-indigo-700 dark:text-indigo-300'
            }`}
          >
            {displayMult.toFixed(2)}x
          </div>

          <div className="mt-3 min-h-[28px] flex items-center justify-center">
            {lastOutcome ? (
              <div
                className={`px-3.5 py-1 rounded-xl border text-xs font-mono tabular-nums font-semibold animate-game-pop ${
                  lastOutcome.won
                    ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-800 dark:text-emerald-200'
                    : 'bg-rose-500/15 border-rose-500/50 text-rose-800 dark:text-rose-200'
                }`}
              >
                {lastOutcome.won
                  ? `Won ${formatCryptoAmount(lastOutcome.payout, 'USDT')} USDT (Target ${lastOutcome.targetMultiplier.toFixed(2)}x cleared)`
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
          <div className="h-2.5 rounded-full overflow-hidden bg-slate-200 dark:bg-[#0B0E14] border border-slate-300 dark:border-slate-800">
            <div
              className={`h-full transition-all duration-300 ${
                lastOutcome
                  ? lastOutcome.won
                    ? 'bg-gradient-to-r from-emerald-500 to-teal-400'
                    : 'bg-gradient-to-r from-rose-500 to-orange-400'
                  : 'bg-gradient-to-r from-indigo-500 to-cyan-400'
              }`}
              style={{ width: `${progressRatio}%` }}
            />
          </div>
        </div>
      </div>

      {/* Bottom Game Control Panel */}
      <div className="bg-white dark:bg-gradient-to-b dark:from-[#151b2b] dark:to-[#101522] border border-indigo-500/30 dark:border-indigo-500/25 rounded-2xl p-3.5 sm:p-4 shadow-sm dark:shadow-xl">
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
                  <span className="font-mono text-indigo-600 dark:text-indigo-400">x</span>
                </div>
                <input
                  type="number"
                  min={1.01}
                  max={1000000}
                  step={0.01}
                  disabled={loading}
                  value={targetInput}
                  onChange={(e) => setTargetInput(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-[#0B0E14] border border-slate-300 dark:border-slate-800 rounded-lg px-2.5 py-1.5 text-xs sm:text-sm font-mono tabular-nums font-bold text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div className="bg-slate-50 dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 flex flex-col justify-center">
                <div className="flex justify-between text-[10px] text-slate-600 dark:text-slate-400">
                  <span>Chance</span>
                  <span className="font-mono tabular-nums font-semibold text-emerald-600 dark:text-emerald-400">
                    {winChance.toFixed(2)}%
                  </span>
                </div>
                <div className="flex justify-between text-[10px] text-slate-600 dark:text-slate-400 mt-0.5">
                  <span>Payout</span>
                  <span className="font-mono tabular-nums font-semibold text-amber-600 dark:text-amber-400">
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
                      ? 'bg-indigo-500/15 dark:bg-indigo-500/20 border-indigo-500 dark:border-indigo-400 text-indigo-700 dark:text-indigo-300'
                      : 'bg-slate-50 dark:bg-[#0B0E14] border-slate-300 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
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
              className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-indigo-500 to-emerald-400 hover:brightness-110 text-white dark:text-slate-950 font-bold text-xs sm:text-sm transition-all shadow-lg disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              {loading ? 'Launching...' : user ? 'Play Limbo' : 'Sign In to Play'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
