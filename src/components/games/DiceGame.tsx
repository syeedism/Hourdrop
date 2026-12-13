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
  houseEdge?: number;
  walletType?: WalletType;
  onWalletTypeChange?: (w: WalletType) => void;
  onUserUpdate: (u: ClientUser) => void;
  onBetCompleted: (b: BetRecord) => void;
  onRequireAuth: () => void;
}

export function DiceGame({
  user,
  rates,
  houseEdge = 1,
  walletType: controlledWalletType,
  onWalletTypeChange,
  onUserUpdate,
  onBetCompleted,
  onRequireAuth,
}: DiceGameProps) {
  const [internalWalletType, setInternalWalletType] = useState<WalletType>('main');
  const walletType = controlledWalletType ?? internalWalletType;
  const setWalletType = onWalletTypeChange ?? setInternalWalletType;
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

  const edgePct = Math.min(25, Math.max(0.1, Number(houseEdge) || 1));
  const rtpPct = Math.round((100 - edgePct) * 100) / 100;
  const clampedTarget = Math.min(98, Math.max(2, target));
  const winChance =
    mode === 'under'
      ? clampedTarget
      : Math.round((99.99 - clampedTarget) * 100) / 100;
  const multiplier = Math.max(1.01, Math.floor((rtpPct / winChance) * 10000) / 10000);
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
      <div
        className={`rounded-2xl border border-slate-200 dark:border-amber-500/[0.14] p-4 sm:p-5 flex flex-col justify-between gap-4 relative overflow-hidden bg-white dark:bg-[#18171A] ${
          lastRoll && !loading && !lastRoll.won ? 'animate-board-shake' : ''
        }`}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-16 right-1/4 w-56 h-56 rounded-full bg-cyan-500/15 blur-3xl animate-ambient-float"
        />

        {/* Header Row */}
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-cyan-400 to-sky-500 text-slate-950 flex items-center justify-center shadow-sm">
              <Dices className="w-4 h-4" />
            </div>
            <div>
              <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                Precision Dice
              </span>
              <span className="ml-2 text-[11px] font-mono text-cyan-600 dark:text-cyan-400">
                {rtpPct.toFixed(1)}% RTP · 0.00–99.99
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
            {lastRoll?.won && !loading && (
              <>
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute -inset-3 rounded-3xl border-2 border-emerald-400/60 animate-win-ring"
                />
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute -inset-6 rounded-full bg-emerald-400/20 blur-xl animate-win-burst"
                />
              </>
            )}
            <div
              className={`w-12 h-12 sm:w-14 sm:h-14 rounded-2xl border-2 flex items-center justify-center shadow-lg -rotate-6 transition-all ${
                loading ? 'animate-dice-spin' : rollSeq > 0 ? 'animate-dice-tumble' : ''
              } ${
                lastRoll && !loading
                  ? lastRoll.won
                    ? 'bg-emerald-500/20 border-emerald-400 text-emerald-700 dark:text-emerald-300'
                    : 'bg-rose-500/20 border-rose-500 text-rose-700 dark:text-rose-300'
                  : 'bg-cyan-500/15 border-cyan-400/70 text-cyan-700 dark:text-cyan-300'
              }`}
            >
              <span className="font-mono text-xl sm:text-2xl font-black">{tensDigit}</span>
            </div>
            <div
              style={!loading && rollSeq > 0 ? { animationDelay: '55ms' } : undefined}
              className={`w-12 h-12 sm:w-14 sm:h-14 rounded-2xl border-2 flex items-center justify-center shadow-lg rotate-6 transition-all ${
                loading ? 'animate-dice-spin' : rollSeq > 0 ? 'animate-dice-tumble' : ''
              } ${
                lastRoll && !loading
                  ? lastRoll.won
                    ? 'bg-emerald-500/20 border-emerald-400 text-emerald-700 dark:text-emerald-300'
                    : 'bg-rose-500/20 border-rose-500 text-rose-700 dark:text-rose-300'
                  : 'bg-cyan-500/15 border-cyan-400/70 text-cyan-700 dark:text-cyan-300'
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
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                  : 'text-cyan-600 dark:text-cyan-400'
              }`}
            >
              {lastRoll ? lastRoll.roll.toFixed(2) : '50.00'}
            </div>
            {lastRoll && (
              <p
                className={`mt-1 text-xs font-mono tabular-nums font-semibold animate-game-pop ${
                  lastRoll.won
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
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
            <div className="h-3.5 rounded-full overflow-hidden flex bg-slate-200 dark:bg-[#111113] border-2 border-slate-300 dark:border-amber-500/[0.14] shadow-inner">
              {mode === 'under' ? (
                <>
                  <div
                    className="bg-gradient-to-r from-emerald-400 to-cyan-400 h-full transition-all duration-200"
                    style={{ width: `${clampedTarget}%` }}
                  />
                  <div className="bg-rose-500/80 h-full flex-1" />
                </>
              ) : (
                <>
                  <div
                    className="bg-rose-500/80 h-full transition-all duration-200"
                    style={{ width: `${clampedTarget}%` }}
                  />
                  <div className="bg-gradient-to-r from-cyan-400 to-emerald-400 h-full flex-1" />
                </>
              )}
            </div>

            {lastRoll && (
              <div
                className={`absolute top-0 -translate-x-1/2 px-2 py-0.5 rounded-md text-[11px] font-mono font-bold tabular-nums border shadow-md transition-all duration-300 ease-out ${
                  lastRoll.won
                    ? 'bg-emerald-400 text-slate-950 border-emerald-300'
                    : 'bg-rose-600 text-white border-rose-400'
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
            <div className="bg-slate-50 dark:bg-[#111113] border border-cyan-500/35 rounded-xl p-2.5">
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
            <div className="bg-slate-50 dark:bg-[#111113] border border-slate-200 dark:border-amber-500/[0.12] rounded-xl p-2.5">
              <span className="block text-[10px] text-slate-600 dark:text-slate-400 mb-0.5">Multiplier</span>
              <span className="font-mono tabular-nums text-sm text-cyan-600 dark:text-cyan-400 font-bold">
                {multiplier.toFixed(4)}x
              </span>
            </div>
            <div className="bg-slate-50 dark:bg-[#111113] border border-slate-200 dark:border-amber-500/[0.12] rounded-xl p-2.5">
              <span className="block text-[10px] text-slate-600 dark:text-slate-400 mb-0.5">Win Chance</span>
              <span className="font-mono tabular-nums text-sm font-bold text-emerald-600 dark:text-emerald-400">
                {winChance.toFixed(2)}%
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Game Control Panel */}
      <div className="bg-white dark:bg-[#18171A] border border-slate-200 dark:border-amber-500/[0.14] rounded-2xl p-3.5 sm:p-4">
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
            <div className="grid grid-cols-2 gap-1.5 bg-slate-100 dark:bg-[#111113] p-1 rounded-xl border border-slate-200 dark:border-amber-500/[0.12]">
              <button
                type="button"
                onClick={() => setMode('over')}
                className={`py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                  mode === 'over'
                    ? 'bg-gradient-to-r from-cyan-500 to-sky-500 text-slate-950 font-bold'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                Roll Over
              </button>
              <button
                type="button"
                onClick={() => setMode('under')}
                className={`py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                  mode === 'under'
                    ? 'bg-gradient-to-r from-cyan-500 to-sky-500 text-slate-950 font-bold'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                Roll Under
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2 bg-slate-50 dark:bg-[#111113] border border-slate-200 dark:border-amber-500/[0.12] rounded-xl px-3 py-1.5 text-[11px]">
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
              className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-cyan-400 to-sky-400 hover:brightness-105 text-slate-950 font-bold text-xs sm:text-sm transition-all disabled:opacity-50 cursor-pointer whitespace-nowrap shadow-md shadow-cyan-500/20"
            >
              {loading ? 'Rolling...' : user ? 'Roll Dice' : 'Sign In to Roll'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
