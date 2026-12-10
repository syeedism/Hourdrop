import { useState } from 'react';
import { Dices } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { soundFX } from '../../lib/sound';
import type { BetRecord, ClientUser, RainConfig, WalletType } from '../../types';
import { formatCryptoAmount } from '../CryptoIcon';
import { BetControls } from './BetControls';

interface DiceGameProps {
  user: ClientUser | null;
  rates: RainConfig['rates'];
  onUserUpdate: (u: ClientUser) => void;
  onBetCompleted: (b: BetRecord) => void;
  onRequireAuth: () => void;
}

export function DiceGame({
  user,
  rates,
  onUserUpdate,
  onBetCompleted,
  onRequireAuth,
}: DiceGameProps) {
  const [walletType, setWalletType] = useState<WalletType>('main');
  const [betAmount, setBetAmount] = useState('10.0000');
  const [mode, setMode] = useState<'over' | 'under'>('over');
  const [target, setTarget] = useState(50.0);
  const [loading, setLoading] = useState(false);
  const [rollSeq, setRollSeq] = useState(0);
  const [error, setError] = useState('');
  const [lastRoll, setLastRoll] = useState<{
    roll: number;
    won: boolean;
    payout: number;
    multiplier: number;
  } | null>(null);

  const clampedTarget = Math.min(98, Math.max(2, target));
  const winChance =
    mode === 'under'
      ? clampedTarget
      : Math.round((99.99 - clampedTarget) * 100) / 100;
  const multiplier = Math.floor((99 / winChance) * 10000) / 10000;
  const numericBet = Number(betAmount) || 0;
  const projectedPayout = numericBet * multiplier;

  const handleRoll = async () => {
    if (!user) {
      onRequireAuth();
      return;
    }
    setError('');
    setLoading(true);
    setRollSeq((s) => s + 1);
    try {
      soundFX.click();
      const res = await apiRequest<{
        roll: number;
        won: boolean;
        multiplier: number;
        payout: number;
        bet: BetRecord;
        user: ClientUser;
      }>('/api/games/dice/roll', {
        method: 'POST',
        body: JSON.stringify({
          currency: 'USDT',
          walletType,
          betAmount: numericBet,
          mode,
          target: clampedTarget,
        }),
      });
      onUserUpdate(res.user);
      onBetCompleted(res.bet);
      setLastRoll({
        roll: res.roll,
        won: res.won,
        payout: res.payout,
        multiplier: res.multiplier,
      });
      setRollSeq((s) => s + 1);
      if (res.won) soundFX.win();
      else soundFX.bust();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Roll failed.');
    } finally {
      setLoading(false);
    }
  };

  const shownRoll = lastRoll ? lastRoll.roll : 50.0;
  const tensDigit = Math.floor(shownRoll / 10);
  const onesDigit = Math.floor(shownRoll % 10);

  return (
    <div className="flex flex-col gap-3.5">
      {/* Top Compact Graphic Neon Spectrum Dice Arena */}
      <div className="rounded-2xl border border-cyan-500/30 dark:border-cyan-500/25 p-4 sm:p-5 flex flex-col justify-between gap-4 relative overflow-hidden bg-gradient-to-b from-cyan-50 via-slate-50 to-white dark:bg-[radial-gradient(circle_at_50%_20%,rgba(6,182,212,0.16),rgba(15,23,42,0.94)_60%,#0B0E14_100%)] shadow-sm dark:shadow-none">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-16 right-1/4 w-48 h-48 rounded-full bg-cyan-400/15 dark:bg-cyan-400/10 blur-3xl animate-ambient-float"
        />

        {/* Header Row */}
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-cyan-500/20 border border-cyan-500/40 flex items-center justify-center">
              <Dices className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
            </div>
            <div>
              <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                Precision Dice
              </span>
              <span className="ml-2 text-[11px] font-mono text-cyan-700 dark:text-cyan-400">
                99% RTP · 0.00–99.99
              </span>
            </div>
          </div>
          <span className="text-[11px] font-mono text-slate-600 dark:text-slate-400">
            Roll {mode === 'over' ? `Over ${clampedTarget.toFixed(2)}` : `Under ${clampedTarget.toFixed(2)}`}
          </span>
        </div>

        {/* Dual Animated Dice Showcase */}
        <div className="flex flex-col items-center justify-center gap-2 z-10">
          <div key={rollSeq} className="flex items-center gap-3.5 relative">
            {lastRoll?.won && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute -inset-3 rounded-3xl border-2 border-emerald-500/50 dark:border-emerald-400/50 animate-win-ring"
              />
            )}
            <div
              className={`w-12 h-12 sm:w-14 sm:h-14 rounded-2xl border-2 flex items-center justify-center shadow-lg -rotate-6 transition-all ${
                rollSeq > 0 ? 'animate-dice-tumble' : ''
              } ${
                lastRoll
                  ? lastRoll.won
                    ? 'bg-gradient-to-br from-emerald-500/25 to-cyan-500/15 border-emerald-500 dark:border-emerald-400 text-emerald-800 dark:text-emerald-200'
                    : 'bg-gradient-to-br from-rose-500/25 to-orange-500/15 border-rose-500 dark:border-rose-400 text-rose-800 dark:text-rose-200'
                  : 'bg-gradient-to-br from-cyan-500/20 to-white dark:to-[#162033] border-cyan-500/60 dark:border-cyan-400/50 text-cyan-800 dark:text-cyan-200'
              }`}
            >
              <span className="font-mono text-xl sm:text-2xl font-black">{tensDigit}</span>
            </div>
            <div
              style={rollSeq > 0 ? { animationDelay: '45ms' } : undefined}
              className={`w-12 h-12 sm:w-14 sm:h-14 rounded-2xl border-2 flex items-center justify-center shadow-lg rotate-6 transition-all ${
                rollSeq > 0 ? 'animate-dice-tumble' : ''
              } ${
                lastRoll
                  ? lastRoll.won
                    ? 'bg-gradient-to-br from-emerald-500/25 to-cyan-500/15 border-emerald-500 dark:border-emerald-400 text-emerald-800 dark:text-emerald-200'
                    : 'bg-gradient-to-br from-rose-500/25 to-orange-500/15 border-rose-500 dark:border-rose-400 text-rose-800 dark:text-rose-200'
                  : 'bg-gradient-to-br from-cyan-500/20 to-white dark:to-[#162033] border-cyan-500/60 dark:border-cyan-400/50 text-cyan-800 dark:text-cyan-200'
              }`}
            >
              <span className="font-mono text-xl sm:text-2xl font-black">{onesDigit}</span>
            </div>
          </div>

          <div className="text-center">
            <span className="text-[10px] font-mono text-slate-600 dark:text-slate-400 uppercase tracking-wider">
              Outcome (0.00 – 99.99)
            </span>
            <div
              key={`val-${rollSeq}`}
              className={`text-4xl sm:text-5xl font-mono font-black tabular-nums tracking-tight mt-0.5 animate-game-pop ${
                lastRoll
                  ? lastRoll.won
                    ? 'text-emerald-600 dark:text-emerald-400 dark:drop-shadow-[0_0_14px_rgba(52,211,153,0.45)]'
                    : 'text-rose-600 dark:text-rose-400 dark:drop-shadow-[0_0_14px_rgba(244,63,94,0.45)]'
                  : 'text-cyan-700 dark:text-cyan-300'
              }`}
            >
              {lastRoll ? lastRoll.roll.toFixed(2) : '50.00'}
            </div>
            {lastRoll && (
              <p
                className={`mt-1 text-xs font-mono tabular-nums font-semibold animate-game-pop ${
                  lastRoll.won
                    ? 'text-emerald-700 dark:text-emerald-300'
                    : 'text-rose-700 dark:text-rose-300'
                }`}
              >
                {lastRoll.won
                  ? `Won ${formatCryptoAmount(lastRoll.payout, 'USDT')} USDT (${lastRoll.multiplier.toFixed(2)}x)`
                  : 'Missed target zone'}
              </p>
            )}
          </div>
        </div>

        {/* Vibrant Dual-Zone Range Slider */}
        <div className="space-y-3 max-w-2xl w-full mx-auto z-10">
          <div className="relative pt-7 pb-1">
            <div className="flex justify-between text-[10px] font-mono text-slate-600 dark:text-slate-400 mb-1">
              <span>0</span>
              <span>25</span>
              <span>50</span>
              <span>75</span>
              <span>100</span>
            </div>
            <div className="h-3.5 rounded-full overflow-hidden flex bg-slate-200 dark:bg-[#0B0E14] border-2 border-slate-300 dark:border-slate-700/80 shadow-inner">
              {mode === 'under' ? (
                <>
                  <div
                    className="bg-gradient-to-r from-emerald-500 to-cyan-400 h-full transition-all duration-200"
                    style={{ width: `${clampedTarget}%` }}
                  />
                  <div className="bg-gradient-to-r from-rose-600/80 to-rose-500/60 h-full flex-1" />
                </>
              ) : (
                <>
                  <div
                    className="bg-gradient-to-r from-rose-600/70 to-rose-500/80 h-full transition-all duration-200"
                    style={{ width: `${clampedTarget}%` }}
                  />
                  <div className="bg-gradient-to-r from-cyan-400 to-emerald-500 h-full flex-1" />
                </>
              )}
            </div>

            {lastRoll && (
              <div
                className={`absolute top-0 -translate-x-1/2 px-2 py-0.5 rounded-md text-[11px] font-mono font-bold tabular-nums border shadow-md transition-all duration-300 ease-out ${
                  lastRoll.won
                    ? 'bg-emerald-400 text-slate-950 border-emerald-200'
                    : 'bg-rose-500 text-white border-rose-300'
                }`}
                style={{ left: `${Math.min(97, Math.max(3, lastRoll.roll))}%` }}
              >
                {lastRoll.roll.toFixed(2)}
              </div>
            )}

            <input
              type="range"
              min={2}
              max={98}
              step={0.01}
              value={clampedTarget}
              onChange={(e) => setTarget(Number(e.target.value))}
              className="w-full mt-2.5 accent-cyan-500 dark:accent-cyan-400 cursor-pointer"
            />
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div className="bg-white dark:bg-[#0B0E14]/90 border border-cyan-500/35 dark:border-cyan-500/30 rounded-xl p-2.5">
              <label className="block text-[10px] text-slate-600 dark:text-slate-400 mb-0.5">
                Target ({mode === 'over' ? '>' : '<'})
              </label>
              <input
                type="number"
                min={2}
                max={98}
                step={0.01}
                value={target}
                onChange={(e) => setTarget(Number(e.target.value))}
                className="w-full bg-transparent font-mono tabular-nums text-sm font-bold text-slate-900 dark:text-white focus:outline-none"
              />
            </div>
            <div className="bg-white dark:bg-[#0B0E14]/90 border border-slate-200 dark:border-slate-800 rounded-xl p-2.5">
              <span className="block text-[10px] text-slate-600 dark:text-slate-400 mb-0.5">Multiplier</span>
              <span className="font-mono tabular-nums text-sm text-cyan-700 dark:text-cyan-300 font-bold">
                {multiplier.toFixed(4)}x
              </span>
            </div>
            <div className="bg-white dark:bg-[#0B0E14]/90 border border-slate-200 dark:border-slate-800 rounded-xl p-2.5">
              <span className="block text-[10px] text-slate-600 dark:text-slate-400 mb-0.5">Win Chance</span>
              <span className="font-mono tabular-nums text-sm font-bold text-emerald-600 dark:text-emerald-400">
                {winChance.toFixed(2)}%
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Game Control Panel */}
      <div className="bg-white dark:bg-gradient-to-b dark:from-[#131b2c] dark:to-[#101623] border border-cyan-500/35 dark:border-cyan-500/25 rounded-2xl p-3.5 sm:p-4 shadow-sm dark:shadow-xl">
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)_210px] gap-3.5 items-end">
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
            <div className="grid grid-cols-2 gap-1.5 bg-slate-100 dark:bg-[#0B0E14] p-1 rounded-xl border border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setMode('over')}
                className={`py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                  mode === 'over'
                    ? 'bg-white dark:bg-cyan-500/20 text-cyan-700 dark:text-cyan-300 border border-cyan-500/60 dark:border-cyan-400/50 shadow-xs dark:shadow-none'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 border border-transparent'
                }`}
              >
                Roll Over
              </button>
              <button
                type="button"
                onClick={() => setMode('under')}
                className={`py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                  mode === 'under'
                    ? 'bg-white dark:bg-cyan-500/20 text-cyan-700 dark:text-cyan-300 border border-cyan-500/60 dark:border-cyan-400/50 shadow-xs dark:shadow-none'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 border border-transparent'
                }`}
              >
                Roll Under
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2 bg-cyan-50/70 dark:bg-[#0B0E14] border border-cyan-500/30 dark:border-slate-800 rounded-xl px-3 py-1.5 text-[11px]">
              <div className="flex justify-between gap-2">
                <span className="text-slate-600 dark:text-slate-400">Payout</span>
                <span className="font-mono tabular-nums text-amber-600 dark:text-amber-400 font-semibold">
                  {formatCryptoAmount(projectedPayout, 'USDT')}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-600 dark:text-slate-400">Wager</span>
                <span
                  className={`font-mono font-medium ${
                    multiplier >= 1.2
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-amber-600 dark:text-amber-400'
                  }`}
                >
                  {multiplier >= 1.2 ? '≥1.20x OK' : '<1.20x'}
                </span>
              </div>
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
              onClick={handleRoll}
              className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-cyan-400 to-emerald-400 hover:from-cyan-300 hover:to-emerald-300 text-slate-950 font-bold text-xs sm:text-sm transition-all shadow-lg disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              {user ? 'Roll Dice' : 'Sign In to Roll'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
