import { useState, useEffect } from 'react';
import { Building2, Crown, Flame, ShieldCheck } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { soundFX } from '../../lib/sound';
import type { BetRecord, ClientUser, RainConfig, TowerDifficulty, WalletType } from '../../types';
import { formatCryptoAmount } from '../CryptoIcon';
import { BetControls } from './BetControls';

interface TowerGameProps {
  user: ClientUser | null;
  rates: RainConfig['rates'];
  onUserUpdate: (u: ClientUser) => void;
  onBetCompleted: (b: BetRecord) => void;
  onRequireAuth: () => void;
}

const SAFE_PER_FLOOR: Record<TowerDifficulty, number> = {
  easy: 3,
  medium: 2,
  hard: 1,
};

function previewFloorMultiplier(diff: TowerDifficulty, floorIdxZeroBased: number): number {
  const safe = SAFE_PER_FLOOR[diff];
  return Math.floor(0.99 * Math.pow(4 / safe, floorIdxZeroBased + 1) * 100) / 100;
}

export function TowerGame({
  user,
  rates,
  onUserUpdate,
  onBetCompleted,
  onRequireAuth,
}: TowerGameProps) {
  const [walletType, setWalletType] = useState<WalletType>('main');
  const [betAmount, setBetAmount] = useState('10.0000');
  const [difficulty, setDifficulty] = useState<TowerDifficulty>('medium');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [lastResult, setLastResult] = useState<{
    status: 'busted' | 'cashed_out';
    floors: number[][];
    clearedFloors: number[];
    failedFloor?: number;
    failedCol?: number;
    multiplier: number;
    payout?: number;
  } | null>(null);

  const active = user?.activeTower || null;

  useEffect(() => {
    if (active) {
      setWalletType(active.walletType || 'main');
      setBetAmount(formatCryptoAmount(active.betAmount, 'USDT'));
      setDifficulty(active.difficulty);
    }
  }, [active?.id]);

  const handleStart = async () => {
    if (!user) {
      onRequireAuth();
      return;
    }
    setError('');
    setLastResult(null);
    setLoading(true);
    try {
      soundFX.click();
      const res = await apiRequest<{ user: ClientUser }>('/api/games/tower/start', {
        method: 'POST',
        body: JSON.stringify({
          currency: 'USDT',
          walletType,
          betAmount: Number(betAmount),
          difficulty,
        }),
      });
      onUserUpdate(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start Tower.');
    } finally {
      setLoading(false);
    }
  };

  const handlePick = async (colIndex: number) => {
    if (!active || loading) return;
    setError('');
    setLoading(true);
    try {
      const res = await apiRequest<{
        status: 'active' | 'busted' | 'cashed_out';
        floor?: number;
        floors?: number[][];
        clearedFloors: number[];
        multiplier: number;
        payout?: number;
        bet?: BetRecord;
        user: ClientUser;
      }>('/api/games/tower/pick', {
        method: 'POST',
        body: JSON.stringify({ colIndex }),
      });
      onUserUpdate(res.user);
      if (res.status === 'active') {
        soundFX.safeTile(res.clearedFloors.length);
      } else if (res.status === 'busted') {
        soundFX.bust();
        setLastResult({
          status: 'busted',
          floors: res.floors || [],
          clearedFloors: res.clearedFloors,
          failedFloor: res.floor,
          failedCol: colIndex,
          multiplier: 0,
        });
        if (res.bet) onBetCompleted(res.bet);
      } else if (res.status === 'cashed_out') {
        soundFX.win();
        setLastResult({
          status: 'cashed_out',
          floors: res.floors || [],
          clearedFloors: res.clearedFloors,
          multiplier: res.multiplier,
          payout: res.payout,
        });
        if (res.bet) onBetCompleted(res.bet);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to climb.');
    } finally {
      setLoading(false);
    }
  };

  const handleCashout = async () => {
    if (!active || loading || active.clearedFloors.length === 0) return;
    setError('');
    setLoading(true);
    try {
      const res = await apiRequest<{
        status: 'cashed_out';
        floors: number[][];
        clearedFloors: number[];
        multiplier: number;
        payout: number;
        bet: BetRecord;
        user: ClientUser;
      }>('/api/games/tower/cashout', { method: 'POST' });
      soundFX.win();
      onUserUpdate(res.user);
      setLastResult({
        status: 'cashed_out',
        floors: res.floors,
        clearedFloors: res.clearedFloors,
        multiplier: res.multiplier,
        payout: res.payout,
      });
      onBetCompleted(res.bet);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cashout failed.');
    } finally {
      setLoading(false);
    }
  };

  const activeDiff = active?.difficulty || difficulty;

  return (
    <div className="flex flex-col gap-3.5">
      {/* Top Compact Viewport-Fit Citadel Tower Stage */}
      <div
        className={`rounded-2xl border border-amber-500/30 dark:border-amber-500/25 p-3.5 sm:p-5 flex flex-col items-center justify-center relative overflow-hidden bg-gradient-to-b from-amber-50 via-slate-50 to-white dark:bg-[radial-gradient(circle_at_50%_10%,rgba(245,158,11,0.18),rgba(15,23,42,0.94)_58%,#0B0E14_100%)] shadow-sm dark:shadow-none ${
          lastResult?.status === 'busted' ? 'animate-board-shake' : ''
        }`}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-12 left-1/2 -translate-x-1/2 w-56 h-36 rounded-full bg-amber-400/15 dark:bg-amber-400/12 blur-3xl animate-ambient-float"
        />

        <div className="w-full flex flex-wrap items-center justify-between gap-2 mb-2.5 z-10">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-amber-500/20 border border-amber-500/40 flex items-center justify-center">
              <Building2 className="w-4 h-4 text-amber-600 dark:text-amber-400" />
            </div>
            <div>
              <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                Amber Tower
              </span>
              <span className="ml-2 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                8 Floors · 4 Columns
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 text-[11px] font-mono text-amber-700 dark:text-amber-300">
            <Crown className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
            <span>Summit: {previewFloorMultiplier(activeDiff, 7).toFixed(2)}x</span>
          </div>
        </div>

        <div className="w-full max-w-[460px] space-y-1 z-10">
          {Array.from({ length: 8 }, (_, idx) => {
            const floorIdx = 7 - idx;
            const isCurrent = active && active.currentFloor === floorIdx;
            const clearedColActive = active?.clearedFloors[floorIdx];
            const clearedColEnd = lastResult?.clearedFloors[floorIdx];
            const bombsEnd = lastResult?.floors[floorIdx];
            const floorMult = previewFloorMultiplier(activeDiff, floorIdx);

            return (
              <div
                key={floorIdx}
                className={`grid grid-cols-[58px_repeat(4,minmax(0,1fr))] gap-1.5 items-center px-1.5 py-0.5 rounded-lg transition-all duration-200 ${
                  isCurrent
                    ? 'bg-amber-500/12 border border-amber-500/60 dark:border-amber-400/55 shadow-[0_0_18px_-6px_rgba(245,158,11,0.45)] scale-[1.01]'
                    : 'border border-transparent'
                }`}
              >
                <span
                  className={`text-[10px] sm:text-[11px] font-mono tabular-nums text-right pr-1 ${
                    isCurrent
                      ? 'text-amber-700 dark:text-amber-300 font-bold'
                      : clearedColActive !== undefined || clearedColEnd !== undefined
                      ? 'text-emerald-700 dark:text-emerald-300 font-semibold'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {floorMult.toFixed(2)}x
                </span>
                {[0, 1, 2, 3].map((col) => {
                  const isClearedPicked =
                    clearedColActive === col || clearedColEnd === col;
                  const isBombRevealed = bombsEnd?.includes(col);
                  const isFailedPick =
                    lastResult?.failedFloor === floorIdx && lastResult?.failedCol === col;

                  let cls =
                    'bg-white dark:bg-[#171d2c]/80 border-slate-300 dark:border-slate-800 text-slate-500';
                  if (isCurrent) {
                    cls =
                      'bg-gradient-to-b from-amber-400/30 to-amber-200/40 dark:from-amber-500/25 dark:to-amber-500/10 border-amber-500 dark:border-amber-400/70 hover:from-amber-400/45 dark:hover:from-amber-400/35 hover:border-amber-600 dark:hover:border-amber-300 hover:-translate-y-0.5 cursor-pointer text-amber-800 dark:text-amber-200 shadow-sm';
                  } else if (isClearedPicked) {
                    cls =
                      'bg-gradient-to-br from-emerald-500/25 to-teal-500/15 dark:from-emerald-500/30 dark:to-teal-500/20 border-emerald-500 dark:border-emerald-400 text-emerald-700 dark:text-emerald-300 shadow-[0_0_12px_-3px_rgba(16,185,129,0.55)]';
                  } else if (isFailedPick) {
                    cls =
                      'bg-gradient-to-br from-rose-500/35 to-orange-500/20 dark:from-rose-600/40 dark:to-orange-600/25 border-rose-500 dark:border-rose-400 text-rose-700 dark:text-rose-300';
                  } else if (isBombRevealed) {
                    cls =
                      'bg-rose-500/15 border-rose-400 dark:border-rose-500/40 text-rose-600 dark:text-rose-400/80';
                  }

                  return (
                    <button
                      key={col}
                      type="button"
                      disabled={!isCurrent || loading}
                      onClick={() => handlePick(col)}
                      className={`h-8 rounded-lg border flex items-center justify-center transition-all duration-150 active:scale-95 ${cls}`}
                    >
                      {isClearedPicked && (
                        <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-300 animate-game-pop" />
                      )}
                      {isBombRevealed && (
                        <Flame className="w-4 h-4 text-rose-600 dark:text-rose-400 animate-game-pop" />
                      )}
                      {!isClearedPicked && !isBombRevealed && isCurrent && (
                        <span className="text-[10px] font-mono font-bold text-amber-800 dark:text-amber-200">
                          STEP
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>

        {lastResult && (
          <div
            className={`mt-2.5 px-4 py-1.5 rounded-xl border text-xs font-mono tabular-nums font-semibold z-10 animate-game-pop ${
              lastResult.status === 'cashed_out'
                ? 'bg-emerald-500/15 dark:bg-emerald-500/20 border-emerald-500/60 dark:border-emerald-400/60 text-emerald-800 dark:text-emerald-200'
                : 'bg-rose-500/15 dark:bg-rose-500/20 border-rose-500/60 dark:border-rose-400/60 text-rose-800 dark:text-rose-200'
            }`}
          >
            {lastResult.status === 'cashed_out'
              ? `Cashed out @ ${lastResult.multiplier.toFixed(2)}x · Won ${formatCryptoAmount(lastResult.payout || 0, 'USDT')} USDT`
              : `Trap triggered on floor ${(lastResult.failedFloor ?? 0) + 1}`}
          </div>
        )}
      </div>

      {/* Bottom Game Control Panel */}
      <div className="bg-white dark:bg-gradient-to-b dark:from-[#1a1826] dark:to-[#111521] border border-amber-500/35 dark:border-amber-500/25 rounded-2xl p-3.5 sm:p-4 shadow-sm dark:shadow-xl space-y-3">
        {active && (
          <div className="bg-amber-500/10 dark:bg-gradient-to-r dark:from-amber-500/15 dark:to-[#0B0E14] border border-amber-500/35 rounded-xl px-3.5 py-2 flex flex-wrap items-center justify-between gap-3 text-xs animate-game-pop">
            <div className="flex items-center gap-4">
              <span>
                <span className="text-slate-600 dark:text-slate-400 mr-1.5">Cleared:</span>
                <span className="font-mono tabular-nums text-slate-900 dark:text-white font-semibold">
                  {active.clearedFloors.length} / 8
                </span>
              </span>
              <span>
                <span className="text-slate-600 dark:text-slate-400 mr-1.5">Multiplier:</span>
                <span className="font-mono tabular-nums text-emerald-600 dark:text-emerald-400 font-bold">
                  {active.multiplier.toFixed(2)}x
                </span>
              </span>
            </div>
            <span>
              <span className="text-slate-600 dark:text-slate-400 mr-1.5">Cashout Value:</span>
              <span className="font-mono tabular-nums text-amber-700 dark:text-amber-300 font-bold">
                {formatCryptoAmount(active.betAmount * active.multiplier, 'USDT')} USDT
              </span>
            </span>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)_220px] gap-3.5 items-end">
          <BetControls
            user={user}
            rates={rates}
            walletType={walletType}
            setWalletType={setWalletType}
            betAmount={betAmount}
            setBetAmount={setBetAmount}
            disabled={Boolean(active)}
            layout="horizontal"
          />

          <div>
            <div className="flex items-center justify-between text-[11px] text-slate-700 dark:text-slate-300 mb-1">
              <span>Difficulty (4 columns)</span>
              <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                {activeDiff === 'easy' && '3 safe · 1 trap'}
                {activeDiff === 'medium' && '2 safe · 2 traps'}
                {activeDiff === 'hard' && '1 safe · 3 traps'}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1 bg-slate-100 dark:bg-[#0B0E14] p-1 rounded-xl border border-slate-200 dark:border-slate-800">
              {(['easy', 'medium', 'hard'] as TowerDifficulty[]).map((d) => (
                <button
                  key={d}
                  type="button"
                  disabled={Boolean(active)}
                  onClick={() => setDifficulty(d)}
                  className={`py-1.5 text-xs font-semibold rounded-lg capitalize transition-colors cursor-pointer ${
                    difficulty === d
                      ? 'bg-white dark:bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-500/60 dark:border-amber-400/50 shadow-xs dark:shadow-none'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 border border-transparent'
                  } disabled:opacity-50`}
                >
                  {d}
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
            {active ? (
              <button
                type="button"
                disabled={loading || active.clearedFloors.length === 0}
                onClick={handleCashout}
                className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-amber-400 to-orange-400 hover:from-amber-300 hover:to-orange-300 text-slate-950 font-bold text-xs sm:text-sm transition-all shadow-lg disabled:opacity-40 cursor-pointer whitespace-nowrap"
              >
                Cash Out {active.clearedFloors.length > 0 ? `(${active.multiplier.toFixed(2)}x)` : ''}
              </button>
            ) : (
              <button
                type="button"
                disabled={loading}
                onClick={handleStart}
                className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-amber-400 to-emerald-400 hover:from-amber-300 hover:to-emerald-300 text-slate-950 font-bold text-xs sm:text-sm transition-all shadow-lg disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                {user ? 'Start Tower Climb' : 'Sign In to Play'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
