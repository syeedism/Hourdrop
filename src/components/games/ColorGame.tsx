import { useEffect, useRef, useState } from 'react';
import { Palette } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { soundFX } from '../../lib/sound';
import type {
  BetRecord,
  ClientUser,
  ColorGameChoice,
  RainConfig,
  WalletType,
} from '../../types';
import { formatCryptoAmount } from '../CryptoIcon';
import { BetControls } from './BetControls';

interface ColorGameProps {
  user: ClientUser | null;
  rates: RainConfig['rates'];
  houseEdge?: number;
  walletType?: WalletType;
  onWalletTypeChange?: (w: WalletType) => void;
  onUserUpdate: (u: ClientUser) => void;
  onBetCompleted: (b: BetRecord) => void;
  onRequireAuth: () => void;
}

interface ColorOutcome {
  id: number;
  choice: ColorGameChoice;
  outcomeColor: ColorGameChoice;
  roll: number;
  won: boolean;
  payout: number;
  multiplier: number;
}

const COLOR_STYLES: Record<
  ColorGameChoice,
  {
    label: string;
    rangeLabel: string;
    chanceLabel: string;
    dot: string;
    badge: string;
    btnActive: string;
    orbGlow: string;
  }
> = {
  red: {
    label: 'Red',
    rangeLabel: '#00–#44',
    chanceLabel: '45%',
    dot: 'bg-rose-500 border-rose-300',
    badge:
      'bg-rose-500/15 border-rose-500/50 text-rose-700 dark:text-rose-300',
    btnActive:
      'bg-gradient-to-br from-rose-500 to-pink-600 text-white border-rose-400 shadow-lg shadow-rose-500/25',
    orbGlow:
      'from-rose-500 via-pink-500 to-orange-500 shadow-[0_0_40px_rgba(244,63,94,0.45)]',
  },
  green: {
    label: 'Green',
    rangeLabel: '#45–#89',
    chanceLabel: '45%',
    dot: 'bg-emerald-500 border-emerald-300',
    badge:
      'bg-emerald-500/15 border-emerald-500/50 text-emerald-700 dark:text-emerald-300',
    btnActive:
      'bg-gradient-to-br from-emerald-500 to-teal-500 text-slate-950 border-emerald-300 shadow-lg shadow-emerald-500/25',
    orbGlow:
      'from-emerald-400 via-teal-500 to-cyan-500 shadow-[0_0_40px_rgba(16,185,129,0.45)]',
  },
  violet: {
    label: 'Violet',
    rangeLabel: '#90–#99',
    chanceLabel: '10%',
    dot: 'bg-violet-500 border-violet-300',
    badge:
      'bg-violet-500/15 border-violet-500/50 text-violet-700 dark:text-violet-300',
    btnActive:
      'bg-gradient-to-br from-violet-500 to-fuchsia-600 text-white border-violet-300 shadow-lg shadow-violet-500/30',
    orbGlow:
      'from-violet-500 via-fuchsia-500 to-indigo-500 shadow-[0_0_40px_rgba(139,92,246,0.5)]',
  },
};

export function ColorGame({
  user,
  rates,
  houseEdge = 1,
  walletType: controlledWalletType,
  onWalletTypeChange,
  onUserUpdate,
  onBetCompleted,
  onRequireAuth,
}: ColorGameProps) {
  const [internalWalletType, setInternalWalletType] = useState<WalletType>('main');
  const walletType = controlledWalletType ?? internalWalletType;
  const setWalletType = onWalletTypeChange ?? setInternalWalletType;
  const [betAmount, setBetAmount] = useState('10.0000');
  const [choice, setChoice] = useState<ColorGameChoice>('red');
  const [loading, setLoading] = useState(false);
  const [spinning, setSpinning] = useState(false);
  const [error, setError] = useState('');
  const [displayRoll, setDisplayRoll] = useState<number>(42);
  const [displayColor, setDisplayColor] = useState<ColorGameChoice>('green');
  const [lastOutcome, setLastOutcome] = useState<ColorOutcome | null>(null);
  const [history, setHistory] = useState<ColorOutcome[]>([]);
  const intervalRef = useRef<number | null>(null);
  const seqRef = useRef(0);

  useEffect(() => {
    return () => {
      if (intervalRef.current !== null) window.clearInterval(intervalRef.current);
    };
  }, []);

  const edgePct = Math.min(25, Math.max(0.1, Number(houseEdge) || 1));
  const rtp = (100 - edgePct) / 100;
  const rtpPct = Math.round(rtp * 10000) / 100;

  const multipliers: Record<ColorGameChoice, number> = {
    red: Math.max(1.05, Math.floor(((100 / 45) * rtp) * 100) / 100),
    green: Math.max(1.05, Math.floor(((100 / 45) * rtp) * 100) / 100),
    violet: Math.max(1.2, Math.floor(((100 / 10) * rtp) * 100) / 100),
  };

  const numericBet = Number(betAmount) || 0;
  const projectedPayout = numericBet * multipliers[choice];

  const animateColorReveal = (
    finalRoll: number,
    finalColor: ColorGameChoice,
    won: boolean
  ) => {
    if (intervalRef.current !== null) window.clearInterval(intervalRef.current);
    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (reducedMotion) {
      setDisplayRoll(finalRoll);
      setDisplayColor(finalColor);
      setSpinning(false);
      if (won) soundFX.win();
      else soundFX.bust();
      return;
    }

    setSpinning(true);
    let ticks = 0;
    const totalTicks = 12;
    const cycle: ColorGameChoice[] = ['red', 'green', 'violet'];
    intervalRef.current = window.setInterval(() => {
      ticks += 1;
      if (ticks < totalTicks) {
        const fakeRoll = (ticks * 17 + finalRoll) % 100;
        setDisplayRoll(fakeRoll);
        setDisplayColor(cycle[ticks % cycle.length]);
      } else {
        if (intervalRef.current !== null) window.clearInterval(intervalRef.current);
        intervalRef.current = null;
        setDisplayRoll(finalRoll);
        setDisplayColor(finalColor);
        setSpinning(false);
        if (won) soundFX.win();
        else soundFX.bust();
      }
    }, 55);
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
        choice: ColorGameChoice;
        outcomeColor: ColorGameChoice;
        roll: number;
        chosenMultiplier: number;
        won: boolean;
        multiplier: number;
        payout: number;
        bet: BetRecord;
        user: ClientUser;
      }>('/api/games/color-game/play', {
        method: 'POST',
        body: JSON.stringify({
          currency: 'USDT',
          walletType,
          betAmount: numericBet,
          choice,
        }),
      });

      const outcome: ColorOutcome = {
        id: ++seqRef.current,
        choice: res.choice,
        outcomeColor: res.outcomeColor,
        roll: res.roll,
        won: res.won,
        payout: res.payout,
        multiplier: res.multiplier,
      };

      onUserUpdate(res.user);
      onBetCompleted(res.bet);
      setLastOutcome(outcome);
      setHistory((prev) => [outcome, ...prev].slice(0, 14));
      animateColorReveal(res.roll, res.outcomeColor, res.won);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Color Game round failed.');
    } finally {
      setLoading(false);
    }
  };

  const activeTheme = COLOR_STYLES[displayColor];

  return (
    <div className="flex flex-col gap-3.5">
      {/* Top Game Display Arena */}
      <div
        className={`rounded-2xl border border-slate-200 dark:border-amber-500/[0.14] p-4 sm:p-6 flex flex-col justify-between gap-5 min-h-[290px] relative overflow-hidden bg-white dark:bg-[#18171A] ${
          lastOutcome && !spinning && !lastOutcome.won ? 'animate-board-shake' : ''
        }`}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-14 left-1/3 w-64 h-64 rounded-full bg-fuchsia-500/15 blur-3xl animate-ambient-float"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-16 right-1/4 w-56 h-56 rounded-full bg-violet-500/12 blur-3xl animate-ambient-float"
        />

        {/* Header & Recent Color Roll History */}
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-fuchsia-500 to-violet-600 text-white flex items-center justify-center shadow-md shadow-fuchsia-500/25">
              <Palette className="w-4 h-4" />
            </div>
            <div>
              <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                Color Game
              </span>
              <span className="ml-2 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                {rtpPct.toFixed(2)}% RTP · {edgePct.toFixed(2)}% Edge
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {history.length === 0 ? (
              <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                Recent color rolls will appear here
              </span>
            ) : (
              history.map((item) => (
                <span
                  key={item.id}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-mono font-semibold border ${
                    COLOR_STYLES[item.outcomeColor].badge
                  }`}
                >
                  <span className={`w-2 h-2 rounded-full ${COLOR_STYLES[item.outcomeColor].dot}`} />
                  #{item.roll.toString().padStart(2, '0')}
                </span>
              ))
            )}
          </div>
        </div>

        {/* Center Animated Color Prism + 00-99 Segment Meter */}
        <div className="relative z-10 flex flex-col items-center justify-center gap-4 py-1">
          <div className="relative flex items-center justify-center">
            {spinning && (
              <div
                aria-hidden="true"
                className="absolute -inset-3 rounded-[28px] border-2 border-dashed border-fuchsia-400/70 animate-prism-spin pointer-events-none"
              />
            )}
            {lastOutcome?.won && !spinning && (
              <div
                key={`color-burst-${lastOutcome.id}`}
                aria-hidden="true"
                className="absolute -inset-2 rounded-[26px] border-2 border-emerald-400/70 animate-win-burst pointer-events-none"
              />
            )}
            <div
              key={lastOutcome && !spinning ? `color-orb-${lastOutcome.id}` : 'color-orb-idle'}
              className={`w-28 h-28 sm:w-32 sm:h-32 rounded-3xl bg-gradient-to-br ${activeTheme.orbGlow} p-[3px] transition-all duration-300 ${
                spinning ? 'scale-105' : 'animate-game-pop'
              }`}
            >
              <div className="w-full h-full rounded-[21px] bg-white/95 dark:bg-[#111113]/95 flex flex-col items-center justify-center text-center">
                <span className="text-[10px] font-mono uppercase tracking-widest text-slate-500 dark:text-slate-400">
                  #{displayRoll.toString().padStart(2, '0')}
                </span>
                <span className="text-xl sm:text-2xl font-black uppercase tracking-wide text-slate-900 dark:text-white mt-0.5">
                  {activeTheme.label}
                </span>
                <span className="text-[11px] font-mono font-bold text-slate-600 dark:text-slate-300">
                  {multipliers[displayColor].toFixed(2)}x
                </span>
              </div>
            </div>
          </div>

          {/* 100-Slot Probability Strip with Roll Pointer */}
          <div className="w-full max-w-xl space-y-1.5">
            <div className="relative h-4 rounded-full overflow-hidden flex border border-slate-300 dark:border-slate-700 shadow-inner">
              <div className="h-full bg-gradient-to-r from-rose-500 to-pink-500" style={{ width: '45%' }} title="Red 00-44 (45%)" />
              <div className="h-full bg-gradient-to-r from-emerald-500 to-teal-500" style={{ width: '45%' }} title="Green 45-89 (45%)" />
              <div className="h-full bg-gradient-to-r from-violet-500 to-fuchsia-500" style={{ width: '10%' }} title="Violet 90-99 (10%)" />
              <div
                className="absolute top-0 bottom-0 w-1 bg-white shadow-[0_0_8px_#fff] transition-all duration-300"
                style={{ left: `calc(${Math.min(99, Math.max(0, displayRoll))}% - 2px)` }}
              />
            </div>
            <div className="flex justify-between text-[10px] font-mono text-slate-600 dark:text-slate-400">
              <span className="text-rose-600 dark:text-rose-400">Red 00–44 ({multipliers.red.toFixed(2)}x)</span>
              <span className="text-emerald-600 dark:text-emerald-400">Green 45–89 ({multipliers.green.toFixed(2)}x)</span>
              <span className="text-violet-600 dark:text-violet-400">Violet 90–99 ({multipliers.violet.toFixed(2)}x)</span>
            </div>
          </div>

          <div className="min-h-[28px] flex items-center justify-center">
            {lastOutcome && !spinning ? (
              <div
                className={`px-3.5 py-1 rounded-xl border text-xs font-mono tabular-nums font-semibold animate-game-pop ${
                  lastOutcome.won
                    ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-800 dark:text-emerald-200'
                    : 'bg-rose-500/15 border-rose-500/50 text-rose-800 dark:text-rose-200'
                }`}
              >
                {lastOutcome.won
                  ? `${COLOR_STYLES[lastOutcome.outcomeColor].label} #${lastOutcome.roll.toString().padStart(2, '0')}! Won ${formatCryptoAmount(lastOutcome.payout, 'USDT')} USDT (${lastOutcome.multiplier.toFixed(2)}x)`
                  : `Landed ${COLOR_STYLES[lastOutcome.outcomeColor].label} #${lastOutcome.roll.toString().padStart(2, '0')} · Picked ${COLOR_STYLES[lastOutcome.choice].label}`}
              </div>
            ) : (
              <span className="text-xs text-slate-600 dark:text-slate-400">
                {spinning
                  ? 'Drawing provably fair color roll...'
                  : 'Choose Red, Green, or Violet below and place your wager'}
              </span>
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
            disabled={loading || spinning}
            layout="horizontal"
          />

          <div className="space-y-2">
            <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-400">
              <span>Select Color</span>
              <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                Win: {formatCryptoAmount(projectedPayout, 'USDT')} USDT
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {(['red', 'green', 'violet'] as ColorGameChoice[]).map((c) => {
                const st = COLOR_STYLES[c];
                const isSelected = choice === c;
                return (
                  <button
                    key={c}
                    type="button"
                    disabled={loading || spinning}
                    onClick={() => setChoice(c)}
                    className={`rounded-xl border px-2.5 py-2 flex flex-col items-center justify-center transition-all cursor-pointer ${
                      isSelected
                        ? st.btnActive
                        : 'bg-slate-50 dark:bg-[#111113] border-slate-300 dark:border-amber-500/[0.14] text-slate-700 dark:text-slate-300 hover:border-slate-400 dark:hover:border-white/20'
                    } disabled:opacity-50`}
                  >
                    <div className="flex items-center gap-1.5 text-xs font-bold">
                      <span className={`w-2.5 h-2.5 rounded-full border ${st.dot}`} />
                      <span>{st.label}</span>
                    </div>
                    <span className="text-[11px] font-mono tabular-nums font-bold mt-0.5">
                      {multipliers[c].toFixed(2)}x
                    </span>
                    <span className="text-[10px] font-mono opacity-80">
                      {st.chanceLabel} ({st.rangeLabel})
                    </span>
                  </button>
                );
              })}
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
              disabled={loading || spinning}
              onClick={handlePlay}
              className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-fuchsia-500 to-violet-600 hover:from-fuchsia-400 hover:to-violet-500 text-white font-bold text-xs sm:text-sm transition-all shadow-lg shadow-fuchsia-500/25 disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              {loading || spinning
                ? 'Rolling Color...'
                : user
                  ? `Bet ${COLOR_STYLES[choice].label} (${multipliers[choice].toFixed(2)}x)`
                  : 'Sign In to Play'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
