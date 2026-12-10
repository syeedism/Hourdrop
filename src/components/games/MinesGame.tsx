import { useState, useEffect } from 'react';
import { Bomb, Gem } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { soundFX } from '../../lib/sound';
import type { BetRecord, ClientUser, RainConfig, WalletType } from '../../types';
import { formatCryptoAmount } from '../CryptoIcon';
import { BetControls } from './BetControls';

interface MinesGameProps {
  user: ClientUser | null;
  rates: RainConfig['rates'];
  onUserUpdate: (u: ClientUser) => void;
  onBetCompleted: (b: BetRecord) => void;
  onRequireAuth: () => void;
}

export function MinesGame({
  user,
  rates,
  onUserUpdate,
  onBetCompleted,
  onRequireAuth,
}: MinesGameProps) {
  const [walletType, setWalletType] = useState<WalletType>('main');
  const [betAmount, setBetAmount] = useState('10.0000');
  const [minesCount, setMinesCount] = useState(3);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [lastResult, setLastResult] = useState<{
    status: 'busted' | 'cashed_out';
    minePositions: number[];
    revealedTiles: number[];
    hitTile?: number;
    multiplier: number;
    payout?: number;
  } | null>(null);

  const active = user?.activeMines || null;

  useEffect(() => {
    if (active) {
      setWalletType(active.walletType || 'main');
      setBetAmount(formatCryptoAmount(active.betAmount, 'USDT'));
      setMinesCount(active.minesCount);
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
      const res = await apiRequest<{ user: ClientUser }>('/api/games/mines/start', {
        method: 'POST',
        body: JSON.stringify({
          currency: 'USDT',
          walletType,
          betAmount: Number(betAmount),
          minesCount,
        }),
      });
      onUserUpdate(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start Mines.');
    } finally {
      setLoading(false);
    }
  };

  const handleReveal = async (tileIndex: number) => {
    if (!active || loading || active.revealedTiles.includes(tileIndex)) return;
    setError('');
    setLoading(true);
    try {
      const res = await apiRequest<{
        status: 'active' | 'busted' | 'cashed_out';
        minePositions?: number[];
        revealedTiles: number[];
        multiplier: number;
        payout?: number;
        bet?: BetRecord;
        user: ClientUser;
      }>('/api/games/mines/reveal', {
        method: 'POST',
        body: JSON.stringify({ tileIndex }),
      });
      onUserUpdate(res.user);
      if (res.status === 'active') {
        soundFX.safeTile(res.revealedTiles.length);
      } else if (res.status === 'busted') {
        soundFX.bust();
        setLastResult({
          status: 'busted',
          minePositions: res.minePositions || [],
          revealedTiles: res.revealedTiles,
          hitTile: tileIndex,
          multiplier: 0,
        });
        if (res.bet) onBetCompleted(res.bet);
      } else if (res.status === 'cashed_out') {
        soundFX.win();
        setLastResult({
          status: 'cashed_out',
          minePositions: res.minePositions || [],
          revealedTiles: res.revealedTiles,
          multiplier: res.multiplier,
          payout: res.payout,
        });
        if (res.bet) onBetCompleted(res.bet);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reveal tile.');
    } finally {
      setLoading(false);
    }
  };

  const handleCashout = async () => {
    if (!active || loading || active.revealedTiles.length === 0) return;
    setError('');
    setLoading(true);
    try {
      const res = await apiRequest<{
        status: 'cashed_out';
        minePositions: number[];
        revealedTiles: number[];
        multiplier: number;
        payout: number;
        bet: BetRecord;
        user: ClientUser;
      }>('/api/games/mines/cashout', { method: 'POST' });
      soundFX.win();
      onUserUpdate(res.user);
      setLastResult({
        status: 'cashed_out',
        minePositions: res.minePositions,
        revealedTiles: res.revealedTiles,
        multiplier: res.multiplier,
        payout: res.payout,
      });
      onBetCompleted(res.bet);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to cash out.');
    } finally {
      setLoading(false);
    }
  };

  const currentPayout = active ? active.betAmount * active.multiplier : 0;

  return (
    <div className="flex flex-col gap-3.5">
      {/* Top Compact Viewport-Fit Graphic Vault Board */}
      <div
        className={`rounded-2xl border border-emerald-500/30 dark:border-emerald-500/25 p-3.5 sm:p-5 flex flex-col items-center justify-between gap-3.5 relative overflow-hidden bg-gradient-to-b from-emerald-50 via-slate-50 to-white dark:bg-[radial-gradient(circle_at_50%_25%,rgba(16,185,129,0.16),rgba(15,23,42,0.94)_58%,#0B0E14_100%)] shadow-sm dark:shadow-none ${
          lastResult?.status === 'busted' ? 'animate-board-shake' : ''
        }`}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-16 left-1/4 w-48 h-48 rounded-full bg-emerald-400/15 dark:bg-emerald-400/10 blur-3xl animate-ambient-float"
        />

        <div className="w-full flex flex-wrap items-center justify-between gap-2 text-xs z-10">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-lg bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center">
              <Gem className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            </div>
            <div>
              <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                Emerald Mines
              </span>
              <span className="ml-2 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                5×5 Vault · Gems: {active ? `${active.revealedTiles.length}/${25 - active.minesCount}` : `${25 - minesCount}`} · Mines: {active ? active.minesCount : minesCount}
              </span>
            </div>
          </div>
          <div
            key={active ? active.revealedTiles.length : 'idle'}
            className="font-mono tabular-nums font-bold text-amber-700 dark:text-amber-300 animate-game-pop"
          >
            {active ? `Live ${active.multiplier.toFixed(2)}x` : 'Pick any tile after starting'}
          </div>
        </div>

        <div className="grid grid-cols-5 gap-1.5 sm:gap-2 w-full max-w-[330px] sm:max-w-[360px] z-10">
          {Array.from({ length: 25 }, (_, idx) => {
            const isRevealedActive = active?.revealedTiles.includes(idx);
            const isRevealedEnd = lastResult?.revealedTiles.includes(idx);
            const isMineEnd = lastResult?.minePositions.includes(idx);
            const isHitMine = lastResult?.hitTile === idx;
            const isGem = Boolean(isRevealedActive || isRevealedEnd);

            let tileStyle =
              'bg-gradient-to-b from-white to-slate-100 dark:from-[#232d42] dark:to-[#171e2d] border-slate-300 dark:border-slate-600/80 shadow-[0_3px_0_0_#cbd5e1] dark:shadow-[0_3px_0_0_#0b0f18] hover:-translate-y-0.5 hover:border-emerald-500 dark:hover:border-emerald-400/70 hover:from-emerald-50 dark:hover:from-[#293650] cursor-pointer';
            if (isGem) {
              tileStyle =
                'bg-gradient-to-br from-emerald-500/25 via-teal-500/15 to-emerald-100 dark:from-emerald-500/30 dark:via-teal-500/20 dark:to-[#0d2620] border-emerald-500 dark:border-emerald-400 shadow-[0_0_18px_-4px_rgba(16,185,129,0.55)]';
            } else if (isHitMine) {
              tileStyle =
                'bg-gradient-to-br from-rose-500/35 via-orange-500/20 to-rose-100 dark:from-rose-600/45 dark:via-orange-600/25 dark:to-[#2a0c14] border-rose-500 dark:border-rose-400 shadow-[0_0_22px_-2px_rgba(244,63,94,0.65)]';
            } else if (isMineEnd) {
              tileStyle =
                'bg-gradient-to-br from-rose-500/15 to-rose-50 dark:from-rose-500/20 dark:to-[#1f1018] border-rose-400 dark:border-rose-500/45';
            } else if (!active) {
              tileStyle =
                'bg-gradient-to-b from-slate-100 to-slate-200/80 dark:from-[#1a2234] dark:to-[#121825] border-slate-300 dark:border-slate-800/90 opacity-90 dark:opacity-85';
            }

            return (
              <button
                key={idx}
                type="button"
                disabled={!active || loading || Boolean(isRevealedActive)}
                onClick={() => handleReveal(idx)}
                className={`relative aspect-square rounded-xl border-2 flex items-center justify-center transition-all duration-150 active:scale-95 ${tileStyle}`}
                aria-label={`Tile ${idx + 1}`}
              >
                {isGem && (
                  <>
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-1 rounded-lg border border-emerald-400/60 dark:border-emerald-300/60 animate-win-ring"
                    />
                    <svg
                      className="w-6 h-6 sm:w-7 sm:h-7 drop-shadow-[0_0_8px_rgba(16,185,129,0.6)] animate-game-pop"
                      viewBox="0 0 40 40"
                      fill="none"
                    >
                      <polygon
                        points="12,6 28,6 36,16 20,35 4,16"
                        fill="url(#gemGrad)"
                        stroke="#10b981"
                        strokeWidth="1.6"
                      />
                      <polygon points="12,6 20,16 28,6" fill="#a7f3d0" fillOpacity="0.7" />
                      <polygon points="20,16 36,16 20,35" fill="#059669" fillOpacity="0.55" />
                      <defs>
                        <linearGradient id="gemGrad" x1="4" y1="6" x2="36" y2="35" gradientUnits="userSpaceOnUse">
                          <stop stopColor="#34d399" />
                          <stop offset="1" stopColor="#0d9488" />
                        </linearGradient>
                      </defs>
                    </svg>
                  </>
                )}
                {isMineEnd && (
                  <div className="relative flex items-center justify-center animate-game-pop">
                    {isHitMine && (
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute -inset-2 rounded-full border-2 border-rose-400/75 animate-win-ring"
                      />
                    )}
                    <Bomb
                      className={`w-5 h-5 sm:w-6 sm:h-6 ${
                        isHitMine
                          ? 'text-rose-700 dark:text-rose-200'
                          : 'text-rose-600 dark:text-rose-400/85'
                      }`}
                    />
                  </div>
                )}
                {!isGem && !isMineEnd && active && (
                  <span className="w-2 h-2 rounded-full bg-emerald-500/40 dark:bg-emerald-400/30 transition-transform group-hover:scale-125" />
                )}
              </button>
            );
          })}
        </div>

        <div className="min-h-[32px] flex items-center justify-center z-10">
          {lastResult ? (
            <div
              className={`px-4 py-1.5 rounded-xl border text-xs font-mono tabular-nums font-semibold flex items-center gap-2 shadow-sm dark:shadow-lg animate-game-pop ${
                lastResult.status === 'cashed_out'
                  ? 'bg-emerald-500/15 dark:bg-emerald-500/20 border-emerald-500/60 dark:border-emerald-400/60 text-emerald-800 dark:text-emerald-200'
                  : 'bg-rose-500/15 dark:bg-rose-500/20 border-rose-500/60 dark:border-rose-400/60 text-rose-800 dark:text-rose-200'
              }`}
            >
              {lastResult.status === 'cashed_out' ? (
                <span>
                  Cashed out {lastResult.multiplier.toFixed(2)}x · Won{' '}
                  {formatCryptoAmount(lastResult.payout || 0, 'USDT')} USDT
                </span>
              ) : (
                <span>Mine detonated · Round lost</span>
              )}
            </div>
          ) : (
            <span className="text-[11px] text-slate-600 dark:text-slate-400 text-center">
              Reveal emerald gems to grow your multiplier · Cash out anytime
            </span>
          )}
        </div>
      </div>

      {/* Bottom Game Control Panel */}
      <div className="bg-white dark:bg-gradient-to-b dark:from-[#151b29] dark:to-[#111622] border border-emerald-500/30 dark:border-emerald-500/25 rounded-2xl p-3.5 sm:p-4 shadow-sm dark:shadow-xl space-y-3">
        {active && (
          <div className="bg-emerald-500/10 dark:bg-gradient-to-r dark:from-emerald-500/15 dark:to-[#0B0E14] border border-emerald-500/35 rounded-xl px-3.5 py-2 flex flex-wrap items-center justify-between gap-3 text-xs animate-game-pop">
            <div className="flex items-center gap-4">
              <span>
                <span className="text-slate-600 dark:text-slate-400 mr-1.5">Gems:</span>
                <span className="font-mono tabular-nums text-emerald-700 dark:text-emerald-300 font-semibold">
                  {active.revealedTiles.length} / {25 - active.minesCount}
                </span>
              </span>
              <span>
                <span className="text-slate-600 dark:text-slate-400 mr-1.5">Multiplier:</span>
                <span
                  className={`font-mono tabular-nums font-bold ${
                    active.multiplier >= 1.2
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-amber-600 dark:text-amber-300'
                  }`}
                >
                  {active.multiplier.toFixed(2)}x
                </span>
              </span>
            </div>
            <span>
              <span className="text-slate-600 dark:text-slate-400 mr-1.5">Cashout Value:</span>
              <span className="font-mono tabular-nums text-amber-600 dark:text-amber-400 font-bold">
                {formatCryptoAmount(currentPayout, 'USDT')} USDT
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

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-slate-700 dark:text-slate-300">
              <span>Mines (1–24) · ≥1.20x unlocks wager</span>
              <span className="font-mono tabular-nums text-rose-600 dark:text-rose-400 font-semibold">
                {minesCount} mines · {25 - minesCount} gems
              </span>
            </div>
            <input
              type="range"
              min={1}
              max={24}
              disabled={Boolean(active)}
              value={minesCount}
              onChange={(e) => setMinesCount(Number(e.target.value))}
              className="w-full accent-emerald-500 dark:accent-emerald-400 cursor-pointer"
            />
            <div className="grid grid-cols-4 gap-1.5">
              {[1, 3, 5, 12].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  disabled={Boolean(active)}
                  onClick={() => setMinesCount(preset)}
                  className={`py-1 text-xs font-mono font-semibold rounded-lg border transition-colors cursor-pointer ${
                    minesCount === preset
                      ? 'bg-emerald-500/15 dark:bg-emerald-500/20 border-emerald-500 dark:border-emerald-400 text-emerald-700 dark:text-emerald-300'
                      : 'bg-slate-50 dark:bg-[#0B0E14] border-slate-300 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  } disabled:opacity-50`}
                >
                  {preset}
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
                disabled={loading || active.revealedTiles.length === 0}
                onClick={handleCashout}
                className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-amber-400 to-orange-400 hover:from-amber-300 hover:to-orange-300 text-slate-950 font-bold text-xs sm:text-sm transition-all shadow-lg disabled:opacity-40 cursor-pointer whitespace-nowrap"
              >
                Cash Out {active.revealedTiles.length > 0 ? `(${active.multiplier.toFixed(2)}x)` : ''}
              </button>
            ) : (
              <button
                type="button"
                disabled={loading}
                onClick={handleStart}
                className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-emerald-400 to-teal-400 hover:from-emerald-300 hover:to-teal-300 text-slate-950 font-bold text-xs sm:text-sm transition-all shadow-lg disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                {user ? 'Start Mines Round' : 'Sign In to Play'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
