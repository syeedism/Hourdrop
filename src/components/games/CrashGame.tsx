import { useEffect, useRef, useState } from 'react';
import { Flame, TrendingUp } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { soundFX } from '../../lib/sound';
import type { BetRecord, ClientUser, RainConfig, WalletType } from '../../types';
import { formatCryptoAmount } from '../CryptoIcon';
import { BetControls } from './BetControls';

interface CrashGameProps {
  user: ClientUser | null;
  rates: RainConfig['rates'];
  houseEdge?: number;
  walletType?: WalletType;
  onWalletTypeChange?: (w: WalletType) => void;
  onUserUpdate: (u: ClientUser) => void;
  onBetCompleted: (b: BetRecord) => void;
  onRequireAuth: () => void;
}

interface CrashRoundOutcome {
  id: number;
  crashMultiplier: number;
  targetMultiplier: number;
  won: boolean;
  payout: number;
}

export function CrashGame({
  user,
  rates,
  houseEdge = 1,
  walletType: controlledWalletType,
  onWalletTypeChange,
  onUserUpdate,
  onBetCompleted,
  onRequireAuth,
}: CrashGameProps) {
  const [internalWalletType, setInternalWalletType] = useState<WalletType>('main');
  const walletType = controlledWalletType ?? internalWalletType;
  const setWalletType = onWalletTypeChange ?? setInternalWalletType;
  const [betAmount, setBetAmount] = useState('10.0000');
  const [targetInput, setTargetInput] = useState('2.00');
  const [loading, setLoading] = useState(false);
  const [animating, setAnimating] = useState(false);
  const [error, setError] = useState('');
  const [liveMult, setLiveMult] = useState(1.0);
  const [curveProgress, setCurveProgress] = useState(0);
  const [lastOutcome, setLastOutcome] = useState<CrashRoundOutcome | null>(null);
  const [history, setHistory] = useState<CrashRoundOutcome[]>([]);
  const rafRef = useRef<number | null>(null);
  const seqRef = useRef(0);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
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

  const animateTrajectory = (
    crashMult: number,
    won: boolean,
    onDone: () => void
  ) => {
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (reducedMotion || crashMult <= 1.01) {
      setLiveMult(crashMult);
      setCurveProgress(1);
      setAnimating(false);
      onDone();
      return;
    }

    setAnimating(true);
    setLiveMult(1.0);
    setCurveProgress(0.02);
    const duration = Math.min(
      1400,
      Math.max(420, 420 + Math.log10(Math.max(1, crashMult)) * 420)
    );
    const start = performance.now();

    const step = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      // Exponential curve growth matching multiplier acceleration
      const eased = Math.pow(t, 1.55);
      const current = 1 + (crashMult - 1) * eased;
      setLiveMult(t < 1 ? current : crashMult);
      setCurveProgress(Math.max(0.02, t));
      if (t < 1) {
        rafRef.current = requestAnimationFrame(step);
      } else {
        rafRef.current = null;
        setAnimating(false);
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
      }>('/api/games/crash/play', {
        method: 'POST',
        body: JSON.stringify({
          currency: 'USDT',
          walletType,
          betAmount: numericBet,
          targetMultiplier: validTarget,
        }),
      });

      const outcome: CrashRoundOutcome = {
        id: ++seqRef.current,
        crashMultiplier: res.crashMultiplier,
        targetMultiplier: res.targetMultiplier,
        won: res.won,
        payout: res.payout,
      };

      onUserUpdate(res.user);
      onBetCompleted(res.bet);
      setLastOutcome(outcome);
      setHistory((prev) => [outcome, ...prev].slice(0, 12));

      animateTrajectory(res.crashMultiplier, res.won, () => {
        if (res.won) soundFX.win();
        else soundFX.bust();
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Crash round failed.');
    } finally {
      setLoading(false);
    }
  };

  // SVG chart trajectory points
  const svgW = 560;
  const svgH = 190;
  const padL = 18;
  const padB = 18;
  const padT = 18;
  const padR = 24;
  const usableW = svgW - padL - padR;
  const usableH = svgH - padT - padB;
  const p = lastOutcome ? Math.max(0.04, curveProgress) : 0.45;
  const endX = padL + usableW * p;
  const endY = svgH - padB - usableH * Math.pow(p, 1.35);
  const ctrlX = padL + usableW * p * 0.58;
  const ctrlY = svgH - padB - usableH * Math.pow(p, 1.35) * 0.16;
  const curvePath = `M ${padL} ${svgH - padB} Q ${ctrlX} ${ctrlY} ${endX} ${endY}`;
  const areaPath = `${curvePath} L ${endX} ${svgH - padB} Z`;

  const crashed = Boolean(lastOutcome && !animating && !lastOutcome.won);
  const cleared = Boolean(lastOutcome && (!animating ? lastOutcome.won : liveMult >= lastOutcome.targetMultiplier));

  return (
    <div className="flex flex-col gap-3.5">
      {/* Top Game Display Arena */}
      <div
        className={`rounded-2xl border border-slate-200 dark:border-amber-500/[0.14] p-4 sm:p-6 flex flex-col justify-between gap-4 min-h-[290px] relative overflow-hidden bg-white dark:bg-[#18171A] ${
          crashed ? 'animate-board-shake' : ''
        }`}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-14 right-1/4 w-64 h-64 rounded-full bg-orange-500/15 blur-3xl animate-ambient-float"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-16 left-1/4 w-56 h-56 rounded-full bg-rose-500/12 blur-3xl animate-ambient-float"
        />

        {/* Header & History Pills */}
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-orange-500 to-rose-500 text-white flex items-center justify-center shadow-md shadow-orange-500/25">
              <TrendingUp className="w-4 h-4" />
            </div>
            <div>
              <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                Crash
              </span>
              <span className="ml-2 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                {rtpPct.toFixed(2)}% RTP · {edgePct.toFixed(2)}% Edge
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {history.length === 0 ? (
              <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                Recent crash points will appear here
              </span>
            ) : (
              history.map((item) => (
                <span
                  key={item.id}
                  className={`px-2 py-0.5 rounded-lg text-[11px] font-mono tabular-nums font-semibold border ${
                    item.crashMultiplier >= 2
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                      : 'bg-rose-500/10 border-rose-500/35 text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {item.crashMultiplier.toFixed(2)}x
                </span>
              ))
            )}
          </div>
        </div>

        {/* Trajectory Chart + Center Multiplier */}
        <div className="relative z-10 rounded-xl border border-slate-200 dark:border-amber-500/[0.14] bg-slate-50 dark:bg-[#111113] overflow-hidden p-3 sm:p-4">
          <svg
            viewBox={`0 0 ${svgW} ${svgH}`}
            className="w-full h-40 sm:h-48 overflow-visible"
            aria-label="Crash multiplier trajectory"
          >
            <defs>
              <linearGradient id="crashStrokeGrad" x1="0" y1="1" x2="1" y2="0">
                <stop offset="0%" stopColor={crashed ? '#f43f5e' : '#f97316'} />
                <stop offset="55%" stopColor={crashed ? '#e11d48' : '#f59e0b'} />
                <stop offset="100%" stopColor={crashed ? '#fb7185' : '#10b981'} />
              </linearGradient>
              <linearGradient id="crashAreaGrad" x1="0" y1="0" x2="0" y2="1">
                <stop
                  offset="0%"
                  stopColor={crashed ? 'rgba(244,63,94,0.28)' : 'rgba(249,115,22,0.28)'}
                />
                <stop offset="100%" stopColor="rgba(249,115,22,0)" />
              </linearGradient>
            </defs>

            {/* Subtle horizontal guide lines */}
            {[0.25, 0.5, 0.75].map((ratio) => {
              const y = padT + usableH * ratio;
              return (
                <line
                  key={ratio}
                  x1={padL}
                  y1={y}
                  x2={svgW - padR}
                  y2={y}
                  stroke="currentColor"
                  className="text-slate-200 dark:text-white/[0.07]"
                  strokeDasharray="4 4"
                  strokeWidth={1}
                />
              );
            })}

            {/* Fill & Trajectory Curve */}
            <path d={areaPath} fill="url(#crashAreaGrad)" />
            <path
              d={curvePath}
              fill="none"
              stroke="url(#crashStrokeGrad)"
              strokeWidth={3.5}
              strokeLinecap="round"
            />

            {/* Outer pulse ring at trajectory tip while flying */}
            {animating && (
              <circle
                cx={endX}
                cy={endY}
                r={12}
                fill="none"
                stroke="#f97316"
                strokeWidth={2}
                style={{ transformOrigin: `${endX}px ${endY}px` }}
                className="animate-win-ring"
              />
            )}

            {/* Tip node */}
            <circle
              cx={endX}
              cy={endY}
              r={crashed ? 6.5 : 5.5}
              fill={crashed ? '#f43f5e' : cleared ? '#10b981' : '#f97316'}
              stroke="#ffffff"
              strokeWidth={2}
            />
          </svg>

          {/* Center Floating Readout */}
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-3">
            {animating && (
              <div className="mb-1 text-orange-500 animate-rocket-hover">
                <Flame className="w-5 h-5" />
              </div>
            )}
            <span className="text-[10px] sm:text-[11px] font-mono uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Auto Cashout {validTarget.toFixed(2)}x · Chance {winChance.toFixed(2)}%
            </span>
            <div
              key={lastOutcome ? `crash-num-${lastOutcome.id}` : 'crash-idle'}
              className={`mt-1 text-4xl sm:text-5xl font-mono font-black tabular-nums tracking-tight ${
                crashed
                  ? 'text-rose-600 dark:text-rose-400'
                  : cleared
                    ? 'text-emerald-500 dark:text-emerald-400'
                    : 'text-orange-500 dark:text-amber-400'
              }`}
            >
              {liveMult.toFixed(2)}x
            </div>
            {lastOutcome && !animating && (
              <div className="mt-2 relative inline-flex items-center justify-center">
                {lastOutcome.won && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-0 -m-1 rounded-xl border border-emerald-400/60 animate-win-burst pointer-events-none"
                  />
                )}
                <div
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-xl border text-xs font-mono font-semibold animate-game-pop ${
                    lastOutcome.won
                      ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-800 dark:text-emerald-200'
                      : 'bg-rose-500/15 border-rose-500/50 text-rose-700 dark:text-rose-200'
                  }`}
                >
                  {lastOutcome.won ? (
                    <>Cashed Out @ {lastOutcome.targetMultiplier.toFixed(2)}x · +{formatCryptoAmount(lastOutcome.payout, 'USDT')} USDT</>
                  ) : (
                    <>
                      <Flame className="w-3.5 h-3.5" />
                      Crashed @ {lastOutcome.crashMultiplier.toFixed(2)}x (Below {lastOutcome.targetMultiplier.toFixed(2)}x)
                    </>
                  )}
                </div>
              </div>
            )}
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
            disabled={loading || animating}
            layout="horizontal"
          />

          <div className="space-y-2">
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                  <span>Auto Cashout</span>
                  <span className="font-mono text-orange-600 dark:text-orange-400">x</span>
                </div>
                <input
                  type="number"
                  min={1.01}
                  max={1000000}
                  step={0.01}
                  disabled={loading || animating}
                  value={targetInput}
                  onChange={(e) => setTargetInput(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-[#111113] border border-slate-300 dark:border-amber-500/[0.16] rounded-lg px-2.5 py-1.5 text-xs sm:text-sm font-mono tabular-nums font-bold text-slate-900 dark:text-white focus:outline-none focus:border-orange-500"
                />
              </div>

              <div className="bg-slate-50 dark:bg-[#111113] border border-slate-200 dark:border-amber-500/[0.14] rounded-lg px-2.5 py-1.5 flex flex-col justify-center">
                <div className="flex justify-between text-[10px] text-slate-600 dark:text-slate-400">
                  <span>Chance</span>
                  <span className="font-mono tabular-nums font-semibold text-orange-600 dark:text-orange-400">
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
                  disabled={loading || animating}
                  onClick={() => setTargetInput(preset.toFixed(2))}
                  className={`py-1 text-[11px] font-mono font-semibold rounded-lg border transition-colors cursor-pointer ${
                    Math.abs(validTarget - preset) < 0.005
                      ? 'bg-gradient-to-r from-orange-500 to-rose-500 text-white border-orange-400/50'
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
              disabled={loading || animating}
              onClick={handlePlay}
              className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-orange-500 to-rose-500 hover:from-orange-400 hover:to-rose-400 text-white font-bold text-xs sm:text-sm transition-all shadow-lg shadow-orange-500/25 disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              {loading || animating ? 'Flying...' : user ? 'Launch Crash' : 'Sign In to Play'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
