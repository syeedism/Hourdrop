import React from 'react';
import { motion } from 'motion/react';
import type { CanopicBonusState, CanopicJarItem } from './types';

interface CanopicBonusModalProps {
  bonus: CanopicBonusState;
  currency: string;
  picking?: boolean;
  collecting?: boolean;
  onPickJar: (index: number) => void;
  onCollect: () => void;
}

function formatUsdtVal(n: number): string {
  const num = Number(n) || 0;
  if (Math.abs(num - Number(num.toFixed(2))) < 0.0001) {
    return num.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  return num.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 4 });
}

const CanopicJarSvg: React.FC<{ opened: boolean; highlight?: 'gold' | 'teal' | 'trap' }> = ({
  opened,
  highlight,
}) => {
  const stroke =
    highlight === 'teal'
      ? '#4CE3D5'
      : highlight === 'trap'
        ? '#C2594E'
        : '#E5B84B';

  return (
    <svg viewBox="0 0 80 96" className="w-14 h-16 mx-auto" aria-hidden="true">
      <defs>
        <linearGradient id="jarGoldBody" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#7C5616" />
          <stop offset="35%" stopColor="#F8D97C" />
          <stop offset="65%" stopColor="#C88E28" />
          <stop offset="100%" stopColor="#5C3D0E" />
        </linearGradient>
      </defs>
      <g
        style={{
          transform: opened ? 'translateY(-11px) rotate(-16deg)' : 'translateY(0)',
          transformOrigin: '40px 24px',
          transition: 'transform 320ms cubic-bezier(0.16, 1, 0.3, 1)',
        }}
      >
        <path
          d="M27,26 C27,13 33,8 40,8 C47,8 53,13 53,26 Z"
          fill="url(#jarGoldBody)"
          stroke={stroke}
          strokeWidth="1.2"
        />
        <rect x="23" y="24" width="34" height="5" rx="2.5" fill="#FFE69A" />
      </g>
      <path
        d="M24,31 L56,31 C61,45 58,69 51,84 L29,84 C22,69 19,45 24,31 Z"
        fill={opened ? '#1D1710' : 'url(#jarGoldBody)'}
        stroke={stroke}
        strokeWidth="1.6"
      />
      <rect
        x="24"
        y="46"
        width="32"
        height="11"
        fill={opened ? '#2C2215' : '#21180D'}
        opacity="0.72"
      />
      <circle cx="40" cy="51.5" r="3" fill={stroke} />
      <rect x="27" y="84" width="26" height="5" rx="2" fill="#D5A038" />
    </svg>
  );
};

export const CanopicBonusModal: React.FC<CanopicBonusModalProps> = ({
  bonus,
  currency,
  picking = false,
  collecting = false,
  onPickJar,
  onCollect,
}) => {
  const effectiveMultiplier = bonus.multiplier * (bonus.hasScarabKey ? 2 : 1);
  const currentTotal = bonus.completed
    ? bonus.totalAwarded
    : Number((bonus.collectedCoins * effectiveMultiplier).toFixed(4));

  const getJarHighlight = (jar: CanopicJarItem): 'gold' | 'teal' | 'trap' | undefined => {
    if (!jar.opened) return undefined;
    if (jar.rewardType === 'MUMMY_SEAL') return 'trap';
    if (jar.rewardType === 'FREE_SPINS' || jar.rewardType === 'SCARAB_KEY') return 'teal';
    return 'gold';
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.25 }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/82 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="canopic-bonus-title"
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.94, y: 14 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 10 }}
        transition={{ duration: 0.32, ease: [0.16, 1, 0.3, 1] }}
        className="w-full max-w-2xl rounded-2xl border border-[#A87D2F]/70 bg-[#14100C] shadow-[0_30px_90px_rgba(0,0,0,0.92)] overflow-hidden"
      >
        <div className="h-1 w-full bg-gradient-to-r from-[#136966] via-[#5FF0E2] to-[#F5C84C]" />
        <div className="p-6 sm:p-7">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#2D2418] pb-4">
            <div>
              <p className="text-xs font-medium text-[#5BF0E2] tracking-wide">
                Scarab Vault Bonus Minigame
              </p>
              <h2
                id="canopic-bonus-title"
                className="font-egyptian text-2xl sm:text-3xl font-bold text-[#FCE394] mt-1"
              >
                Chamber of Canopic Jars
              </h2>
            </div>
            <div className="text-right">
              <div className="text-xs text-[#9C8D77]">Picks Remaining</div>
              <div className="font-mono tabular-nums text-2xl font-bold text-[#F5D061]">
                {bonus.picksRemaining}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-4 py-4 border-b border-[#2D2418] text-center">
            <div>
              <div className="text-xs text-[#9C8D77]">Treasure Base</div>
              <div className="font-mono tabular-nums text-lg font-bold text-[#F4ECE0] mt-0.5">
                ${formatUsdtVal(bonus.collectedCoins)}
              </div>
            </div>
            <div>
              <div className="text-xs text-[#9C8D77]">Vault Multiplier</div>
              <div className="font-mono tabular-nums text-lg font-bold text-[#5BF0E2] mt-0.5">
                {effectiveMultiplier}×{bonus.hasScarabKey ? ' (Key 2×)' : ''}
              </div>
            </div>
            <div>
              <div className="text-xs text-[#9C8D77]">Total Bonus Haul</div>
              <div className="font-mono tabular-nums text-lg font-bold text-[#FFE285] mt-0.5">
                {formatUsdtVal(currentTotal)} {currency}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3 sm:gap-4 my-5">
            {bonus.jars.map((jar) => {
              const highlight = getJarHighlight(jar);
              const isTrap = jar.opened && jar.rewardType === 'MUMMY_SEAL';
              const isSpecial =
                jar.opened &&
                (jar.rewardType === 'FREE_SPINS' || jar.rewardType === 'SCARAB_KEY');
              return (
                <motion.button
                  key={jar.index}
                  type="button"
                  disabled={jar.opened || bonus.completed || picking}
                  onClick={() => onPickJar(jar.index)}
                  whileHover={
                    !jar.opened && !bonus.completed && !picking
                      ? { y: -3, scale: 1.02 }
                      : undefined
                  }
                  whileTap={
                    !jar.opened && !bonus.completed && !picking ? { scale: 0.97 } : undefined
                  }
                  transition={{ duration: 0.16 }}
                  className={`group relative rounded-xl border p-3.5 text-center transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-[#F5D061] ${
                    jar.opened
                      ? isTrap
                        ? 'border-[#96433A] bg-[#241311]'
                        : isSpecial
                          ? 'border-[#25D0C1]/80 bg-[#0F2626] shadow-[0_0_20px_rgba(37,208,193,0.22)]'
                          : 'border-[#C99736]/80 bg-[#231B0E] shadow-[0_0_20px_rgba(245,200,76,0.18)]'
                      : 'border-[#4B3A23] bg-[#1A150F] hover:border-[#E5B84B] hover:bg-[#231B11] cursor-pointer'
                  } disabled:cursor-default`}
                >
                  <CanopicJarSvg opened={jar.opened} highlight={highlight} />
                  <div className="mt-2 min-h-[28px] flex items-center justify-center">
                    {jar.opened ? (
                      <motion.span
                        initial={{ opacity: 0, scale: 0.85 }}
                        animate={{ opacity: 1, scale: 1 }}
                        transition={{ duration: 0.22 }}
                        className={`text-xs sm:text-sm font-semibold ${
                          isTrap
                            ? 'text-[#F0948B]'
                            : isSpecial
                              ? 'text-[#6CF5E8]'
                              : 'text-[#FFE28A]'
                        }`}
                      >
                        {jar.label}
                      </motion.span>
                    ) : (
                      <span className="text-xs font-medium text-[#A89982] group-hover:text-[#F5D061] transition-colors">
                        {picking ? 'Unsealing...' : 'Open Jar'}
                      </span>
                    )}
                  </div>
                </motion.button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-[#2D2418]">
            <div className="text-xs sm:text-sm text-[#BFB09A]">
              {bonus.completed ? (
                <span>
                  Vault sealed — you claimed{' '}
                  <strong className="font-mono tabular-nums text-[#FFE28A]">
                    {formatUsdtVal(bonus.totalAwarded)} {currency}
                  </strong>
                  {bonus.extraFreeSpins > 0 && (
                    <span>
                      {' '}
                      and{' '}
                      <strong className="text-[#5BF0E2]">
                        +{bonus.extraFreeSpins} Free Spins
                      </strong>
                    </span>
                  )}
                  .
                </span>
              ) : (
                <span>
                  Choose sealed alabaster jars to reveal gold, multipliers, extra free spins, or the 2× Scarab Key.
                </span>
              )}
            </div>
            {bonus.completed && (
              <button
                type="button"
                disabled={collecting}
                onClick={onCollect}
                className="h-11 px-6 rounded-lg bg-gradient-to-b from-[#F8D568] to-[#C88E24] font-egyptian text-sm font-bold tracking-[0.08em] text-[#1A1205] hover:brightness-110 disabled:opacity-60 transition-all whitespace-nowrap shrink-0 cursor-pointer"
              >
                {collecting ? 'Claiming...' : 'Claim Treasure'}
              </button>
            )}
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
};
