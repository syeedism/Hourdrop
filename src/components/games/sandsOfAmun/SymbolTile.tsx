import React, { useState } from 'react';
import { SYMBOLS } from './symbols';
import type { SymbolId } from './types';

interface SymbolTileProps {
  symbolId: SymbolId;
  isWinning?: boolean;
  isScatterHit?: boolean;
  isExpanded?: boolean;
  isDimmed?: boolean;
  compact?: boolean;
}

const PyramidArt: React.FC = () => (
  <svg viewBox="0 0 120 120" className="w-full h-full" aria-hidden="true">
    <defs>
      <radialGradient id="pyrBg" cx="50%" cy="42%" r="58%">
        <stop offset="0%" stopColor="#3B2A14" />
        <stop offset="65%" stopColor="#19130D" />
        <stop offset="100%" stopColor="#0C0A08" />
      </radialGradient>
      <linearGradient id="pyrGoldL" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor="#FFE498" />
        <stop offset="45%" stopColor="#D49B35" />
        <stop offset="100%" stopColor="#855814" />
      </linearGradient>
      <linearGradient id="pyrGoldR" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor="#A67422" />
        <stop offset="100%" stopColor="#4A300B" />
      </linearGradient>
      <linearGradient id="sunDisc" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stopColor="#FFF1B8" />
        <stop offset="100%" stopColor="#E5A22E" />
      </linearGradient>
    </defs>
    <rect width="120" height="120" fill="url(#pyrBg)" />
    <circle cx="60" cy="36" r="19" fill="url(#sunDisc)" opacity="0.22" />
    <circle cx="60" cy="36" r="12" fill="url(#sunDisc)" opacity="0.88" />
    <polygon points="88,92 108,92 94,62" fill="#5A3D15" opacity="0.7" />
    <polygon points="12,92 34,92 24,66" fill="#704B19" opacity="0.65" />
    <polygon points="60,24 18,94 60,94" fill="url(#pyrGoldL)" />
    <polygon points="60,24 60,94 102,94" fill="url(#pyrGoldR)" />
    <polygon points="60,24 49,42 60,42" fill="#FFF2BF" />
    <polygon points="60,24 60,42 71,42" fill="#E0A73A" />
    <g stroke="#291B09" strokeWidth="1" opacity="0.45">
      <line x1="44" y1="52" x2="76" y2="52" />
      <line x1="36" y1="65" x2="84" y2="65" />
      <line x1="28" y1="78" x2="92" y2="78" />
    </g>
    <rect x="14" y="94" width="92" height="3.5" rx="1.5" fill="#D49B35" opacity="0.8" />
  </svg>
);

const ChaliceArt: React.FC = () => (
  <svg viewBox="0 0 120 120" className="w-full h-full" aria-hidden="true">
    <defs>
      <radialGradient id="chBg" cx="50%" cy="45%" r="58%">
        <stop offset="0%" stopColor="#352512" />
        <stop offset="68%" stopColor="#17120D" />
        <stop offset="100%" stopColor="#0C0A08" />
      </radialGradient>
      <linearGradient id="chGold" x1="0%" y1="0%" x2="100%" y2="0%">
        <stop offset="0%" stopColor="#9B6A19" />
        <stop offset="32%" stopColor="#FFE79E" />
        <stop offset="55%" stopColor="#D69E36" />
        <stop offset="100%" stopColor="#6D470F" />
      </linearGradient>
      <linearGradient id="chGem" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stopColor="#5BE8DC" />
        <stop offset="100%" stopColor="#0F7A78" />
      </linearGradient>
    </defs>
    <rect width="120" height="120" fill="url(#chBg)" />
    <circle
      cx="60"
      cy="60"
      r="44"
      fill="none"
      stroke="#D49B35"
      strokeWidth="1.25"
      strokeDasharray="4 4"
      opacity="0.35"
    />
    <path
      d="M35,34 C22,36 22,56 38,58"
      fill="none"
      stroke="url(#chGold)"
      strokeWidth="4.5"
      strokeLinecap="round"
    />
    <path
      d="M85,34 C98,36 98,56 82,58"
      fill="none"
      stroke="url(#chGold)"
      strokeWidth="4.5"
      strokeLinecap="round"
    />
    <path
      d="M32,26 L88,26 L81,56 C78,68 70,74 60,74 C50,74 42,68 39,56 Z"
      fill="url(#chGold)"
      stroke="#FCE292"
      strokeWidth="1"
    />
    <rect x="29" y="23" width="62" height="6" rx="3" fill="#FFE8A3" />
    <polygon points="60,36 68,48 60,60 52,48" fill="url(#chGem)" stroke="#FFE599" strokeWidth="1.4" />
    <rect x="54" y="73" width="12" height="16" fill="url(#chGold)" />
    <ellipse cx="60" cy="80" rx="10" ry="3.5" fill="#FCE292" />
    <path d="M36,96 C40,89 80,89 84,96 Z" fill="url(#chGold)" />
    <rect x="33" y="95" width="54" height="4" rx="2" fill="#FFE599" />
  </svg>
);

const FallbackRelicSvg: React.FC<{ symbolId: SymbolId }> = ({ symbolId }) => {
  if (symbolId === 'PYRAMID') return <PyramidArt />;
  if (symbolId === 'CHALICE') return <ChaliceArt />;

  const def = SYMBOLS[symbolId];
  return (
    <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-b from-[#2A2013] to-[#110D09] p-2 text-center">
      <svg viewBox="0 0 48 48" className="w-10 h-10 mb-1" aria-hidden="true">
        <polygon
          points="24,4 44,24 24,44 4,24"
          fill="none"
          stroke={def.accentColor}
          strokeWidth="2.5"
        />
        <circle cx="24" cy="24" r="6" fill={def.accentColor} />
      </svg>
      <span className="font-egyptian text-[11px] font-semibold text-[#F4DDA0] tracking-wide">
        {def.name}
      </span>
    </div>
  );
};

export const SymbolTile: React.FC<SymbolTileProps> = ({
  symbolId,
  isWinning = false,
  isScatterHit = false,
  isExpanded = false,
  isDimmed = false,
  compact = false,
}) => {
  const [imgError, setImgError] = useState(false);
  const def = SYMBOLS[symbolId];
  const isSpecial = def.role === 'wild' || def.role === 'scatter' || def.role === 'jackpot';

  const borderStyle = isExpanded
    ? 'border-[#FFD966] shadow-[0_0_26px_rgba(245,200,76,0.62)]'
    : isScatterHit
      ? 'border-[#25D0C1] shadow-[0_0_24px_rgba(37,208,193,0.55)]'
      : isWinning
        ? 'border-[#F5D061] shadow-[0_0_24px_rgba(245,208,97,0.52)]'
        : isSpecial
          ? 'border-[#7E6028]/70'
          : 'border-[#3A2E1E]/80';

  return (
    <div
      className={`relative w-full aspect-square rounded-lg overflow-hidden border bg-[#110E0B] select-none transition-all duration-200 ${borderStyle} ${
        isWinning || isScatterHit ? 'animate-win-pulse z-10' : ''
      } ${isDimmed ? 'opacity-40 saturate-75 scale-[0.985]' : 'opacity-100'}`}
    >
      {def.imageUrl && !imgError ? (
        <img
          src={def.imageUrl}
          alt={def.name}
          referrerPolicy="no-referrer"
          onError={() => setImgError(true)}
          className="w-full h-full object-cover"
          draggable={false}
        />
      ) : (
        <FallbackRelicSvg symbolId={symbolId} />
      )}

      <div
        className="pointer-events-none absolute inset-0 shadow-[inset_0_0_18px_rgba(0,0,0,0.62)]"
        aria-hidden="true"
      />

      {(isWinning || isExpanded || isScatterHit) && (
        <>
          <div
            className={`pointer-events-none absolute inset-0 bg-gradient-to-tr ${
              isScatterHit
                ? 'from-[#25D0C1]/15 via-[#8EFBF0]/20 to-transparent'
                : 'from-[#F5C84C]/12 via-[#FFF2B2]/25 to-transparent'
            }`}
            aria-hidden="true"
          />
          <div
            className={`pointer-events-none absolute -inset-y-6 w-12 bg-gradient-to-r from-transparent ${
              isScatterHit ? 'via-[#9EFDF3]/45' : 'via-[#FFF6CE]/50'
            } to-transparent animate-tile-sheen`}
            aria-hidden="true"
          />
        </>
      )}

      {def.shortTag && !compact && (
        <div
          className={`pointer-events-none absolute inset-x-0 bottom-0 pt-4 pb-1 px-1.5 text-center bg-gradient-to-t ${
            def.role === 'scatter'
              ? 'from-[#072122]/95 via-[#072122]/75 to-transparent'
              : 'from-[#140E05]/95 via-[#140E05]/75 to-transparent'
          }`}
        >
          <span
            className={`font-egyptian block text-[10px] sm:text-[11px] font-bold tracking-[0.14em] leading-none ${
              def.role === 'scatter' ? 'text-[#5BF0E2]' : 'text-[#FFE28A]'
            }`}
          >
            {def.shortTag}
          </span>
        </div>
      )}
    </div>
  );
};
