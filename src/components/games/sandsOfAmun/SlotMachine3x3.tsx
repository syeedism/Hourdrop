import React, { useEffect, useState } from 'react';
import { Minus, Music, Plus, RotateCw, Sparkles, Volume2, VolumeX, Zap } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type { WalletType } from '../../../types';
import { PAYLINES, SYMBOL_ORDER, SYMBOLS } from './symbols';
import { SymbolTile } from './SymbolTile';
import type { JackpotTier, SlotGameState, SpinResult, SymbolId } from './types';

interface SlotMachine3x3Props {
  state: SlotGameState;
  displayGrid: SymbolId[][];
  spinningCols: [boolean, boolean, boolean];
  landedCols: [boolean, boolean, boolean];
  isSpinning: boolean;
  autoSpin: boolean;
  turbo: boolean;
  soundEnabled: boolean;
  musicEnabled: boolean;
  activeResult: SpinResult | null;
  bannerText: string | null;
  bannerTone: 'gold' | 'teal' | 'neutral';
  isAuthenticated: boolean;
  walletType: WalletType;
  walletBalances: { main: number; rain: number; bonus: number };
  onWalletTypeChange: (w: WalletType) => void;
  onRequireAuth: () => void;
  onSpin: () => void;
  onStepBet: (dir: -1 | 1) => void;
  onMaxBet: () => void;
  onToggleAutoSpin: () => void;
  onToggleTurbo: () => void;
  onToggleSound: () => void;
  onToggleMusic: () => void;
}

const JACKPOT_ORDER: { tier: JackpotTier; label: string; accent: string }[] = [
  { tier: 'MINI', label: 'Mini', accent: 'text-[#D8B46C]' },
  { tier: 'MINOR', label: 'Minor', accent: 'text-[#4CE3D5]' },
  { tier: 'MAJOR', label: 'Major', accent: 'text-[#F3BA49]' },
  { tier: 'GRAND', label: 'Grand', accent: 'text-[#FFE285]' },
];

const REEL_STRIPS: [SymbolId[], SymbolId[], SymbolId[]] = [
  ['EYE', 'WILD', 'ANKH', 'SCATTER', 'PYRAMID', 'JACKPOT', 'EYE', 'WILD', 'ANKH', 'SCATTER', 'PYRAMID', 'JACKPOT'],
  ['JACKPOT', 'CHALICE', 'EYE', 'WILD', 'SCATTER', 'ANKH', 'JACKPOT', 'CHALICE', 'EYE', 'WILD', 'SCATTER', 'ANKH'],
  ['ANKH', 'PYRAMID', 'SCATTER', 'EYE', 'JACKPOT', 'WILD', 'ANKH', 'PYRAMID', 'SCATTER', 'EYE', 'JACKPOT', 'WILD'],
];

function formatUsdtVal(n: number): string {
  const num = Number(n) || 0;
  if (Math.abs(num - Number(num.toFixed(2))) < 0.0001) {
    return num.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  return num.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 4 });
}

function useAnimatedNumber(target: number, durationMs = 520): number {
  const [display, setDisplay] = useState(target);
  useEffect(() => {
    if (target === 0) {
      setDisplay(0);
      return;
    }
    const startVal = 0;
    const startTime = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const progress = Math.min(1, (now - startTime) / durationMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(Number((startVal + (target - startVal) * eased).toFixed(4)));
      if (progress < 1) {
        raf = requestAnimationFrame(tick);
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, durationMs]);
  return display;
}

export const SlotMachine3x3: React.FC<SlotMachine3x3Props> = ({
  state,
  displayGrid,
  spinningCols,
  landedCols,
  isSpinning,
  autoSpin,
  turbo,
  soundEnabled,
  musicEnabled,
  activeResult,
  bannerText,
  bannerTone,
  isAuthenticated,
  walletType,
  walletBalances,
  onWalletTypeChange,
  onRequireAuth,
  onSpin,
  onStepBet,
  onMaxBet,
  onToggleAutoSpin,
  onToggleTurbo,
  onToggleSound,
  onToggleMusic,
}) => {
  const winningCells = new Set<string>();
  const scatterCells = new Set<string>();
  if (!isSpinning && activeResult) {
    activeResult.lineWins.forEach((lw) => {
      lw.coords.forEach((c) => winningCells.add(`${c.col}-${c.row}`));
    });
    if (activeResult.scatterCount >= 2) {
      activeResult.scatterPositions.forEach((c) => scatterCells.add(`${c.col}-${c.row}`));
    }
  }

  const expandedColMap = new Map<number, 'WILD' | 'JACKPOT'>();
  if (!isSpinning && activeResult) {
    activeResult.expandedColumns.forEach((ec) => expandedColMap.set(ec.col, ec.symbol));
  }

  const hasAnyWinHighlight = winningCells.size > 0 || scatterCells.size > 0;
  const isFreeSpinMode = state.freeSpinsRemaining > 0;
  const hasOpenBonus = Boolean(state.canopicBonus?.active || state.wheelOfRa?.active);
  const isControlsLocked = isSpinning || isFreeSpinMode || hasOpenBonus;
  const isLowBalance = isAuthenticated && !isFreeSpinMode && state.balance < state.bet;
  const lastSpinWin = !isSpinning && activeResult ? activeResult.totalWin : 0;
  const animatedLastWin = useAnimatedNumber(lastSpinWin, 480);

  const coordToSvg = (col: number, row: number) => ({
    x: col * 33.333 + 16.666,
    y: row * 33.333 + 16.666,
  });

  void SYMBOL_ORDER;

  return (
    <div className="w-full max-w-[660px] mx-auto">
      <div className="relative rounded-2xl border border-[#8E6A2A]/55 bg-[#15120E]/95 shadow-[0_24px_70px_rgba(0,0,0,0.82)] overflow-hidden">
        <div
          className="h-1 w-full bg-gradient-to-r from-[#5A3F13] via-[#FCE18C] to-[#5A3F13] animate-gold-shimmer"
          aria-hidden="true"
        />

        {/* Progressive Expanding Jackpot Bar */}
        <div className="grid grid-cols-4 divide-x divide-[#3C2F1C]/80 border-b border-[#3C2F1C]/90 bg-[#100D0A]/95">
          {JACKPOT_ORDER.map(({ tier, label, accent }) => {
            const isAwarded = !isSpinning && activeResult?.expandingJackpotTier === tier;
            return (
              <div
                key={tier}
                className={`px-2.5 py-2.5 text-center transition-colors duration-300 ${
                  isAwarded ? 'bg-[#36260B]/85' : ''
                }`}
              >
                <div className="font-egyptian text-[11px] font-semibold tracking-[0.14em] text-[#B7A68C]">
                  {label}
                </div>
                <div
                  className={`font-mono tabular-nums text-sm sm:text-base font-bold mt-0.5 ${accent}`}
                >
                  ${formatUsdtVal(state.jackpots[tier])}
                </div>
              </div>
            );
          })}
        </div>

        {/* Status / Scarab Vault Meter / Integrated Music & SFX Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 sm:px-6 py-2.5 border-b border-[#2D2418] bg-[#17130E]">
          <div className="flex items-center gap-2.5">
            <span className="text-xs font-medium text-[#BFB09A] whitespace-nowrap">
              Scarab Vault
            </span>
            <div
              className="flex items-center gap-1.5"
              role="progressbar"
              aria-label="Scarab Vault Bonus Progress"
              aria-valuenow={state.scarabMeter}
              aria-valuemin={0}
              aria-valuemax={state.scarabMeterMax}
            >
              {Array.from({ length: state.scarabMeterMax }).map((_, i) => {
                const filled = i < state.scarabMeter;
                return (
                  <span
                    key={i}
                    className={`w-3 h-3 rotate-45 border transition-all duration-300 ${
                      filled
                        ? 'bg-[#25D0C1] border-[#96FAF0] shadow-[0_0_10px_rgba(37,208,193,0.75)] scale-110'
                        : 'bg-[#1D1812] border-[#4A3B26]'
                    }`}
                  />
                );
              })}
            </div>
            <span className="font-mono tabular-nums text-xs text-[#8E7F6A]">
              {state.scarabMeter}/{state.scarabMeterMax}
            </span>
          </div>

          <div className="flex items-center gap-2 ml-auto">
            {isFreeSpinMode && (
              <div className="flex items-center gap-2 text-xs font-semibold text-[#5FF0E2] mr-1">
                <Sparkles className="w-3.5 h-3.5 shrink-0" />
                <span className="whitespace-nowrap">
                  Free Spins:{' '}
                  <span className="font-mono tabular-nums">{state.freeSpinsRemaining}</span>
                </span>
                <span aria-hidden="true" className="text-[#4B6B68]">
                  ·
                </span>
                <span className="font-mono tabular-nums text-[#FFE184] whitespace-nowrap">
                  {state.freeSpinMultiplier}×
                </span>
              </div>
            )}

            <button
              type="button"
              onClick={onToggleMusic}
              aria-pressed={musicEnabled}
              title={musicEnabled ? 'Mute ancient background music' : 'Play ancient background music'}
              className={`h-8 px-2.5 rounded-md border text-[11px] font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                musicEnabled
                  ? 'border-[#7D5E26] bg-[#241B0D] text-[#FFE28A]'
                  : 'border-[#3A2E1E] bg-[#130F0B] text-[#8E7F6B] hover:text-[#D6C7B2]'
              }`}
            >
              <Music className="w-3.5 h-3.5" />
              <span>Music</span>
            </button>

            <button
              type="button"
              onClick={onToggleSound}
              aria-pressed={soundEnabled}
              title={soundEnabled ? 'Mute sound effects' : 'Enable sound effects'}
              className={`h-8 px-2.5 rounded-md border text-[11px] font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                soundEnabled
                  ? 'border-[#336864] bg-[#0F2322] text-[#6FF5E8]'
                  : 'border-[#3A2E1E] bg-[#130F0B] text-[#8E7F6B] hover:text-[#D6C7B2]'
              }`}
            >
              {soundEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
              <span>SFX</span>
            </button>
          </div>
        </div>

        {/* 3x3 Reel Chamber */}
        <div className="relative p-4 sm:p-6 bg-gradient-to-b from-[#110E0A] via-[#1A140D] to-[#100D0A]">
          <AnimatePresence>
            {isFreeSpinMode && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.4 }}
                className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_45%,rgba(37,208,193,0.12),transparent_70%)]"
                aria-hidden="true"
              />
            )}
          </AnimatePresence>

          <div className="relative rounded-xl border border-[#765824]/60 bg-[#0A0806] p-3 sm:p-4 shadow-[inset_0_0_32px_rgba(0,0,0,0.9)]">
            <div className="relative grid grid-cols-3 gap-2.5 sm:gap-3.5">
              {[0, 1, 2].map((colIdx) => {
                const colSpinning = spinningCols[colIdx];
                const colJustLanded = landedCols[colIdx];
                const expandedType = expandedColMap.get(colIdx);

                return (
                  <div
                    key={colIdx}
                    className={`relative rounded-lg p-1 overflow-hidden transition-all duration-300 ${
                      expandedType
                        ? 'bg-gradient-to-b from-[#F5C84C]/28 via-[#FFE89C]/16 to-[#F5C84C]/28 ring-1 ring-[#F5C84C]/85'
                        : 'bg-[#120F0B]/90'
                    }`}
                  >
                    {expandedType && !colSpinning && (
                      <div
                        className="pointer-events-none absolute -inset-6 opacity-35 bg-[conic-gradient(from_0deg,transparent_0deg,rgba(255,217,102,0.5)_24deg,transparent_48deg,transparent_120deg,rgba(255,217,102,0.45)_144deg,transparent_168deg)] animate-ray-slow"
                        aria-hidden="true"
                      />
                    )}

                    {expandedType && !colSpinning && (
                      <div
                        className="pointer-events-none absolute inset-0 rounded-lg border-2 border-[#FFD966] shadow-[0_0_28px_rgba(245,200,76,0.5)] animate-pillar-rise z-20"
                        aria-hidden="true"
                      >
                        <div className="absolute inset-x-0 top-0 py-0.5 bg-[#2A1D07]/92 border-b border-[#F5C84C]/65 text-center">
                          <span className="font-egyptian text-[9px] font-bold tracking-[0.16em] text-[#FFE596]">
                            {expandedType === 'JACKPOT' ? 'EXPANDED ANUBIS' : 'EXPANDED WILD'}
                          </span>
                        </div>
                      </div>
                    )}

                    <div className="relative w-full">
                      {colSpinning ? (
                        <div className="relative overflow-hidden rounded-md">
                          <div
                            className="invisible flex flex-col gap-2.5 sm:gap-3.5"
                            aria-hidden="true"
                          >
                            {[0, 1, 2].map((r) => (
                              <div key={r} className="w-full aspect-square" />
                            ))}
                          </div>
                          <div
                            className={`absolute inset-x-0 top-0 flex flex-col gap-2.5 sm:gap-3.5 ${
                              turbo ? 'animate-reel-strip-turbo' : 'animate-reel-strip'
                            }`}
                            style={{ filter: 'blur(0.6px)' }}
                          >
                            {REEL_STRIPS[colIdx].map((sym, idx) => (
                              <SymbolTile key={idx} symbolId={sym} compact />
                            ))}
                          </div>
                          <div
                            className="pointer-events-none absolute inset-x-0 top-0 h-8 bg-gradient-to-b from-[#0A0806]/85 to-transparent"
                            aria-hidden="true"
                          />
                          <div
                            className="pointer-events-none absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-[#0A0806]/85 to-transparent"
                            aria-hidden="true"
                          />
                        </div>
                      ) : (
                        <div
                          className={`flex flex-col gap-2.5 sm:gap-3.5 ${
                            colJustLanded ? 'animate-reel-land' : ''
                          }`}
                        >
                          {[0, 1, 2].map((rowIdx) => {
                            const symId = displayGrid[colIdx]?.[rowIdx] ?? 'EYE';
                            const cellKey = `${colIdx}-${rowIdx}`;
                            const isWinCell = winningCells.has(cellKey);
                            const isScatCell = scatterCells.has(cellKey);
                            const isDimmed =
                              !isSpinning &&
                              hasAnyWinHighlight &&
                              !isWinCell &&
                              !isScatCell &&
                              !expandedType;

                            return (
                              <SymbolTile
                                key={rowIdx}
                                symbolId={symId}
                                isWinning={isWinCell}
                                isScatterHit={isScatCell}
                                isExpanded={Boolean(expandedType)}
                                isDimmed={isDimmed}
                              />
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}

              {!isSpinning && activeResult && activeResult.lineWins.length > 0 && (
                <svg
                  viewBox="0 0 100 100"
                  preserveAspectRatio="none"
                  className="pointer-events-none absolute inset-0 w-full h-full z-30"
                  aria-hidden="true"
                >
                  <defs>
                    <filter id="paylineGlow" x="-20%" y="-20%" width="140%" height="140%">
                      <feGaussianBlur stdDeviation="1.5" result="blur" />
                      <feMerge>
                        <feMergeNode in="blur" />
                        <feMergeNode in="SourceGraphic" />
                      </feMerge>
                    </filter>
                  </defs>
                  {activeResult.lineWins.map((lw) => {
                    const lineDef = PAYLINES.find((p) => p.id === lw.lineId);
                    const strokeColor = lineDef?.color ?? '#F5D061';
                    const pts = lw.coords.map((c) => coordToSvg(c.col, c.row));
                    const d = `M ${pts[0].x} ${pts[0].y} L ${pts[1].x} ${pts[1].y} L ${pts[2].x} ${pts[2].y}`;
                    return (
                      <g key={lw.lineId} filter="url(#paylineGlow)">
                        <path
                          d={d}
                          fill="none"
                          stroke={strokeColor}
                          strokeWidth="1.5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          className="animate-payline-draw"
                        />
                        {pts.map((pt, idx) => (
                          <circle
                            key={idx}
                            cx={pt.x}
                            cy={pt.y}
                            r="2.0"
                            fill="#FFF7D6"
                            stroke={strokeColor}
                            strokeWidth="0.7"
                          />
                        ))}
                      </g>
                    );
                  })}
                </svg>
              )}
            </div>
          </div>

          <div className="min-h-[38px] mt-3.5 flex items-center justify-center text-center px-2">
            <AnimatePresence mode="wait">
              <motion.p
                key={bannerText ?? 'default-banner'}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.2 }}
                className={`text-sm font-semibold tracking-wide ${
                  bannerTone === 'teal'
                    ? 'text-[#5BF0E2]'
                    : bannerTone === 'gold'
                      ? 'text-[#FCE08B]'
                      : 'text-[#A89882]'
                }`}
              >
                {bannerText ??
                  'Match 3 relics across 5 paylines · 3 Scarabs unlock Free Spins · 2+ Anubis expand for Jackpots'}
              </motion.p>
            </AnimatePresence>
          </div>
        </div>

        {/* Metrics Readout Strip */}
        <div className="grid grid-cols-3 divide-x divide-[#2D2418] border-t border-[#2D2418] bg-[#13100C]">
          <div className="px-4 py-3">
            <div className="text-xs text-[#9C8D77] capitalize">{walletType} Balance</div>
            <div className="flex items-baseline gap-1.5 mt-0.5">
              <span className="font-mono tabular-nums text-base sm:text-lg font-bold text-[#F7EFE2]">
                {isAuthenticated ? `$${formatUsdtVal(state.balance)}` : '$0.00'}
              </span>
              <span className="text-xs text-[#8E7D65]">{state.currency}</span>
              {!isAuthenticated && (
                <button
                  type="button"
                  onClick={onRequireAuth}
                  className="ml-auto text-xs font-medium text-[#F5C84C] hover:text-[#FFE394] underline underline-offset-2 whitespace-nowrap cursor-pointer"
                >
                  Sign In
                </button>
              )}
            </div>
          </div>

          <div className="px-4 py-3">
            <div className="text-xs text-[#9C8D77]">Total Bet</div>
            <div className="flex items-baseline gap-1.5 mt-0.5">
              <span className="font-mono tabular-nums text-base sm:text-lg font-bold text-[#F5D061]">
                ${formatUsdtVal(state.bet)}
              </span>
              <span className="text-xs text-[#8E7D65]">{state.currency}</span>
            </div>
          </div>

          <div className="px-4 py-3">
            <div className="text-xs text-[#9C8D77]">
              {isFreeSpinMode ? 'Free Spins Win' : 'Last Win'}
            </div>
            <div className="flex items-baseline gap-1.5 mt-0.5">
              <span
                className={`font-mono tabular-nums text-base sm:text-lg font-bold transition-colors ${
                  (isFreeSpinMode ? state.freeSpinsWinTotal : lastSpinWin) > 0
                    ? 'text-[#FFE285]'
                    : 'text-[#8C7E69]'
                }`}
              >
                ${formatUsdtVal(isFreeSpinMode ? state.freeSpinsWinTotal : animatedLastWin)}
              </span>
              <span className="text-xs text-[#8E7D65]">{state.currency}</span>
            </div>
          </div>
        </div>

        {/* 3-Wallet Selector Bar */}
        <div className="px-4 sm:px-6 py-2.5 border-t border-[#2D2418] bg-[#120E0A] flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-medium text-[#9C8D77]">Wallet Source</span>
          <div className="grid grid-cols-3 gap-1.5 w-full sm:w-auto">
            {(
              [
                {
                  id: 'main' as const,
                  label: 'Main',
                  val: walletBalances.main,
                  activeClass: 'border-[#34D399]/70 bg-[#0D271E] text-[#6EE7B7]',
                },
                {
                  id: 'rain' as const,
                  label: 'Rain',
                  val: walletBalances.rain,
                  activeClass: 'border-[#25D0C1]/70 bg-[#0D2527] text-[#5FF0E2]',
                },
                {
                  id: 'bonus' as const,
                  label: 'Bonus',
                  val: walletBalances.bonus,
                  activeClass: 'border-[#A78BFA]/70 bg-[#1D1631] text-[#C4B5FD]',
                },
              ] as const
            ).map((w) => {
              const active = walletType === w.id;
              return (
                <button
                  key={w.id}
                  type="button"
                  disabled={isControlsLocked}
                  onClick={() => onWalletTypeChange(w.id)}
                  className={`px-3 py-1 rounded-md border text-[11px] font-medium flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                    active
                      ? w.activeClass
                      : 'border-[#332719] bg-[#17120D] text-[#A89882] hover:text-[#F4ECE0]'
                  } disabled:opacity-45 disabled:cursor-not-allowed`}
                >
                  <span>{w.label}</span>
                  <span className="font-mono tabular-nums">${formatUsdtVal(w.val)}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Control Deck */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-6 py-4 border-t border-[#362B1C] bg-[#19140E]">
          <div className="flex items-center gap-2">
            <div className="flex items-center rounded-lg border border-[#423421] bg-[#110E0A] p-0.5">
              <button
                type="button"
                onClick={() => onStepBet(-1)}
                disabled={isControlsLocked || state.bet <= state.betOptions[0]}
                aria-label="Decrease bet"
                className="w-10 h-10 flex items-center justify-center rounded-md text-[#D8C9B4] hover:bg-[#261E14] hover:text-[#FFE394] disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
              >
                <Minus className="w-4 h-4" />
              </button>
              <span className="px-3 font-mono tabular-nums text-sm font-semibold text-[#F4ECE0] whitespace-nowrap">
                ${formatUsdtVal(state.bet)}
              </span>
              <button
                type="button"
                onClick={() => onStepBet(1)}
                disabled={
                  isControlsLocked ||
                  state.bet >= state.betOptions[state.betOptions.length - 1]
                }
                aria-label="Increase bet"
                className="w-10 h-10 flex items-center justify-center rounded-md text-[#D8C9B4] hover:bg-[#261E14] hover:text-[#FFE394] disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>

            <button
              type="button"
              onClick={onMaxBet}
              disabled={isControlsLocked}
              className="h-11 px-3.5 rounded-lg border border-[#423421] bg-[#14100B] text-xs font-semibold text-[#DCCBB2] hover:border-[#8D6B2E] hover:text-[#FFE394] disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Max Bet
            </button>
          </div>

          <div className="flex items-center gap-2.5 ml-auto">
            <button
              type="button"
              onClick={onToggleTurbo}
              aria-pressed={turbo}
              className={`h-11 px-3 rounded-lg border text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                turbo
                  ? 'border-[#D9A73B] bg-[#31230C] text-[#FFE28A]'
                  : 'border-[#423421] bg-[#14100B] text-[#BCAE98] hover:text-[#F4ECE0]'
              }`}
            >
              <Zap className="w-3.5 h-3.5" />
              <span>Turbo</span>
            </button>

            <button
              type="button"
              onClick={onToggleAutoSpin}
              aria-pressed={autoSpin}
              className={`h-11 px-3.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                autoSpin
                  ? 'border-[#25D0C1] bg-[#0F2C2B] text-[#6FF5E8]'
                  : 'border-[#423421] bg-[#14100B] text-[#BCAE98] hover:text-[#F4ECE0]'
              }`}
            >
              <RotateCw className={`w-3.5 h-3.5 ${autoSpin ? 'animate-spin' : ''}`} />
              <span>{autoSpin ? 'Stop Auto' : 'Auto Spin'}</span>
            </button>

            <button
              type="button"
              onClick={onSpin}
              disabled={isSpinning || hasOpenBonus || isLowBalance}
              className={`h-11 min-w-[122px] px-6 rounded-lg font-egyptian text-sm font-bold tracking-[0.1em] transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F5D061] ${
                isFreeSpinMode
                  ? 'bg-gradient-to-b from-[#33E0D0] to-[#138A83] text-[#051B1A] shadow-[0_6px_22px_rgba(37,208,193,0.35)] hover:brightness-110 active:scale-[0.98]'
                  : 'bg-gradient-to-b from-[#F8D568] to-[#C88E24] text-[#1A1205] shadow-[0_6px_22px_rgba(229,176,58,0.36)] hover:brightness-110 active:scale-[0.98]'
              } disabled:opacity-45 disabled:cursor-not-allowed`}
            >
              {isSpinning
                ? 'Spinning...'
                : !isAuthenticated
                  ? 'Sign In'
                  : isFreeSpinMode
                    ? `Free Spin (${state.freeSpinsRemaining})`
                    : 'Spin'}
            </button>
          </div>
        </div>
      </div>

      {!isSpinning && activeResult && activeResult.lineWins.length > 0 && (
        <motion.div
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22 }}
          className="mt-3 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs text-[#C8B8A0]"
        >
          {activeResult.lineWins.map((lw) => (
            <span key={lw.lineId} className="whitespace-nowrap">
              {lw.lineName}:{' '}
              <span className="text-[#F5D061] font-semibold">{SYMBOLS[lw.symbol].name}</span>
              {lw.multiplierApplied > 1 && (
                <span className="text-[#5BF0E2] font-mono"> ({lw.multiplierApplied}×)</span>
              )}{' '}
              <span className="font-mono tabular-nums text-[#FFF0BE] font-semibold">
                +${formatUsdtVal(lw.payout)}
              </span>
            </span>
          ))}
        </motion.div>
      )}
    </div>
  );
};
