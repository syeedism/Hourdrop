import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import type { WheelOfRaState } from './types';

interface WheelOfRaModalProps {
  wheel: WheelOfRaState;
  currency: string;
  spinning?: boolean;
  collecting?: boolean;
  onSpinWheel: () => void;
  onSpinAnimationFinished: () => void;
  onWheelTick: (pitchOffset: number) => void;
  onCollect: () => void;
}

function formatUsdtVal(n: number): string {
  const num = Number(n) || 0;
  if (Math.abs(num - Number(num.toFixed(2))) < 0.0001) {
    return num.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  return num.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 4 });
}

export const WheelOfRaModal: React.FC<WheelOfRaModalProps> = ({
  wheel,
  currency,
  spinning = false,
  collecting = false,
  onSpinWheel,
  onSpinAnimationFinished,
  onWheelTick,
  onCollect,
}) => {
  const [rotationDeg, setRotationDeg] = useState(0);
  const [isAnimating, setIsAnimating] = useState(false);
  const [revealed, setRevealed] = useState(wheel.completed);
  const completedRef = useRef(wheel.completed);

  const segmentCount = wheel.segments.length;
  const sliceAngle = 360 / segmentCount;

  useEffect(() => {
    if (!wheel.spun || wheel.winningSegmentIndex === null || completedRef.current) return;
    setIsAnimating(true);

    const targetCenter = wheel.winningSegmentIndex * sliceAngle + sliceAngle / 2;
    const finalAngle = 360 * 5 + (360 - targetCenter);

    const raf = requestAnimationFrame(() => {
      setRotationDeg(finalAngle);
    });

    const tickTimers: number[] = [];
    const totalTicks = 30;
    for (let i = 0; i < totalTicks; i++) {
      const t = i / totalTicks;
      const ms = Math.round(Math.pow(t, 2.2) * 3950);
      tickTimers.push(
        window.setTimeout(() => {
          onWheelTick(i * 9);
        }, ms)
      );
    }

    const doneTimer = window.setTimeout(() => {
      completedRef.current = true;
      setIsAnimating(false);
      setRevealed(true);
      onSpinAnimationFinished();
    }, 4350);

    return () => {
      cancelAnimationFrame(raf);
      tickTimers.forEach((id) => window.clearTimeout(id));
      window.clearTimeout(doneTimer);
    };
  }, [wheel.spun, wheel.winningSegmentIndex, sliceAngle, onSpinAnimationFinished, onWheelTick]);

  const polarToCartesian = (cx: number, cy: number, r: number, angleDeg: number) => {
    const rad = ((angleDeg - 90) * Math.PI) / 180;
    return {
      x: cx + r * Math.cos(rad),
      y: cy + r * Math.sin(rad),
    };
  };

  const describeWedge = (
    cx: number,
    cy: number,
    r: number,
    startAngle: number,
    endAngle: number
  ) => {
    const start = polarToCartesian(cx, cy, r, endAngle);
    const end = polarToCartesian(cx, cy, r, startAngle);
    return `M ${cx} ${cy} L ${start.x} ${start.y} A ${r} ${r} 0 0 0 ${end.x} ${end.y} Z`;
  };

  const showResult = wheel.completed || revealed;

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.25 }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="wheel-of-ra-title"
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.92, y: 16 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 12 }}
        transition={{ duration: 0.34, ease: [0.16, 1, 0.3, 1] }}
        className="w-full max-w-xl rounded-2xl border border-[#C69332]/75 bg-[#14100B] shadow-[0_30px_90px_rgba(0,0,0,0.95)] overflow-hidden"
      >
        <div className="h-1 w-full bg-gradient-to-r from-[#8D5E14] via-[#FFE58E] to-[#8D5E14]" />
        <div className="p-6 sm:p-7 text-center">
          <p className="text-xs font-medium text-[#F5C84C] tracking-wide">
            Expanding Anubis Jackpot Feature
          </p>
          <h2
            id="wheel-of-ra-title"
            className="font-egyptian text-2xl sm:text-3xl font-bold text-[#FFF0BE] mt-1"
          >
            Wheel of Ra
          </h2>
          <p className="text-xs sm:text-sm text-[#B8A891] mt-1.5 max-w-md mx-auto">
            All three Anubis pillars expanded in gold. Spin the solar zodiac wheel for progressive jackpots or up to 50× your bet.
          </p>

          <div className="relative w-72 h-72 sm:w-80 sm:h-80 mx-auto my-6">
            <div
              className="pointer-events-none absolute -inset-6 rounded-full bg-[radial-gradient(circle,rgba(245,200,76,0.24)_0%,transparent_70%)]"
              aria-hidden="true"
            />
            {showResult && (
              <div
                className="pointer-events-none absolute -inset-8 rounded-full opacity-40 bg-[conic-gradient(from_0deg,transparent_0deg,rgba(255,224,132,0.4)_20deg,transparent_40deg,transparent_90deg,rgba(255,224,132,0.4)_110deg,transparent_130deg)] animate-ray-slow"
                aria-hidden="true"
              />
            )}

            <div
              className="absolute left-1/2 -top-2.5 -translate-x-1/2 z-20"
              aria-hidden="true"
            >
              <svg width="28" height="32" viewBox="0 0 28 32">
                <polygon
                  points="14,30 3,4 25,4"
                  fill="#FFE38A"
                  stroke="#5E3E0B"
                  strokeWidth="2"
                />
                <circle cx="14" cy="9" r="3" fill="#1A1206" />
              </svg>
            </div>

            <svg
              viewBox="0 0 320 320"
              className="w-full h-full drop-shadow-[0_14px_32px_rgba(0,0,0,0.85)]"
              style={{
                transform: `rotate(${rotationDeg}deg)`,
                transition: isAnimating
                  ? 'transform 4.2s cubic-bezier(0.14, 0.85, 0.22, 1)'
                  : 'none',
              }}
            >
              <circle cx="160" cy="160" r="156" fill="#2A1E0C" stroke="#E5B84B" strokeWidth="4" />
              {wheel.segments.map((seg, idx) => {
                const start = idx * sliceAngle;
                const end = start + sliceAngle;
                const mid = start + sliceAngle / 2;
                const labelPos = polarToCartesian(160, 160, 108, mid);
                return (
                  <g key={seg.id}>
                    <path
                      d={describeWedge(160, 160, 148, start, end)}
                      fill={seg.color}
                      stroke="#9F782E"
                      strokeWidth="1.2"
                    />
                    <text
                      x={labelPos.x}
                      y={labelPos.y}
                      fill={seg.accent}
                      fontSize={seg.type === 'JACKPOT' ? '12' : '11'}
                      fontWeight="700"
                      fontFamily="Cinzel, Georgia, serif"
                      textAnchor="middle"
                      dominantBaseline="middle"
                      transform={`rotate(${mid + 90}, ${labelPos.x}, ${labelPos.y})`}
                    >
                      {seg.label}
                    </text>
                  </g>
                );
              })}
              {wheel.segments.map((seg, idx) => {
                const peg = polarToCartesian(160, 160, 150, idx * sliceAngle);
                return (
                  <circle
                    key={`peg-${seg.id}`}
                    cx={peg.x}
                    cy={peg.y}
                    r="3.2"
                    fill="#FFE79E"
                    stroke="#5E3E0B"
                    strokeWidth="1"
                  />
                );
              })}
              <circle cx="160" cy="160" r="34" fill="#18120B" stroke="#F5C84C" strokeWidth="3.5" />
              <circle cx="160" cy="160" r="22" fill="#D59A2B" />
              <circle cx="160" cy="160" r="10" fill="#FFF3C2" />
            </svg>
          </div>

          <div className="min-h-[82px] flex flex-col items-center justify-center gap-3">
            {showResult ? (
              <motion.div
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.25 }}
                className="flex flex-col items-center gap-3"
              >
                <div>
                  <div className="text-xs font-medium text-[#C5B49A]">
                    {wheel.awardedTier
                      ? `${wheel.awardedTier} Progressive Jackpot Claimed`
                      : 'Solar Multiplier Awarded'}
                  </div>
                  <div className="font-mono tabular-nums text-3xl font-bold text-[#FFE38A] mt-0.5">
                    +{formatUsdtVal(wheel.awardedAmount)} {currency}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={collecting}
                  onClick={onCollect}
                  className="h-11 px-7 rounded-lg bg-gradient-to-b from-[#F8D568] to-[#C88E24] font-egyptian text-sm font-bold tracking-[0.1em] text-[#1A1205] hover:brightness-110 disabled:opacity-60 transition-all whitespace-nowrap cursor-pointer"
                >
                  {collecting ? 'Collecting...' : 'Collect Prize'}
                </button>
              </motion.div>
            ) : (
              <button
                type="button"
                onClick={onSpinWheel}
                disabled={wheel.spun || spinning}
                className="h-12 px-8 rounded-lg bg-gradient-to-b from-[#F8D568] to-[#C88E24] font-egyptian text-sm font-bold tracking-[0.12em] text-[#1A1205] shadow-[0_8px_24px_rgba(229,176,58,0.35)] hover:brightness-110 disabled:opacity-50 disabled:cursor-not-allowed transition-all whitespace-nowrap cursor-pointer"
              >
                {wheel.spun || spinning ? 'Spinning Wheel...' : 'Spin Wheel'}
              </button>
            )}
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
};
