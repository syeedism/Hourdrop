import { useEffect, useState } from 'react';

interface StartupSplashProps {
  siteName?: string;
}

export function StartupSplash({ siteName = 'HourDrop' }: StartupSplashProps) {
  const [exiting, setExiting] = useState(false);
  const [dismissed, setDismissed] = useState(
    () =>
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('autostart') === '1'
  );

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const exitDelay = prefersReduced ? 350 : 1750;
    const unmountDelay = exitDelay + 420;

    const t1 = window.setTimeout(() => setExiting(true), exitDelay);
    const t2 = window.setTimeout(() => setDismissed(true), unmountDelay);

    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, []);

  if (dismissed) return null;

  const handleSkip = () => {
    setExiting(true);
    window.setTimeout(() => setDismissed(true), 280);
  };

  return (
    <div
      role="status"
      aria-label={`Loading ${siteName}`}
      onClick={handleSkip}
      className={`fixed inset-0 z-[100] bg-[#111113] flex flex-col items-center justify-center px-6 select-none overflow-hidden transition-all duration-400 cursor-pointer ${
        exiting ? 'opacity-0 scale-[1.03] pointer-events-none' : 'opacity-100 scale-100'
      }`}
    >
      {/* Top tri-color signature line */}
      <div className="fixed top-0 left-0 right-0 h-[3px] valence-spectrum-bar" />

      {/* Ambient warm Crimson / Gold / Ember glow matching the logo */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute w-[420px] h-[420px] rounded-full bg-[radial-gradient(circle,rgba(245,158,11,0.18)_0%,rgba(234,88,12,0.1)_42%,rgba(220,38,38,0.06)_68%,transparent_80%)] blur-2xl"
      />

      {/* Expanding Amber Ring Pulse */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute w-48 h-48 rounded-full border border-amber-400/50 animate-hourdrop-ring-pulse"
      />

      {/* Choreographed 3-Piece Logo Assembly + Official Logo Reveal */}
      <div className="relative w-36 h-36 sm:w-44 sm:h-44 flex items-center justify-center">
        {/* Phase 1: Geometric 3-Wing Assembly SVG (snaps together before photo crossfades in) */}
        <svg
          viewBox="0 0 180 180"
          className="absolute inset-0 w-full h-full drop-shadow-[0_14px_28px_rgba(0,0,0,0.7)]"
          fill="none"
          aria-hidden="true"
        >
          {/* Left Crimson Wing */}
          <g className="animate-hourdrop-wing-left">
            <path d="M72 34L30 58V122L72 146V126L48 112V68L72 54V34Z" fill="#DC2626" />
            <path d="M58 76H72V86H58V76Z" fill="#B91C1C" />
            <path d="M58 94H72V104H58V94Z" fill="#B91C1C" />
          </g>

          {/* Center Gold Hourglass Pillar */}
          <g className="animate-hourdrop-pillar-drop">
            <path d="M77 28L90 20L103 28V42H77V28Z" fill="#FACC15" />
            <path
              d="M77 48H103C103 65 94 74 92 90C94 106 103 115 103 132H77C77 115 86 106 88 90C86 74 77 65 77 48Z"
              fill="#F59E0B"
            />
            <path d="M83 54H97C96 64 91 71 90 79C89 71 84 64 83 54Z" fill="#111113" />
            <path d="M83 126H97C96 116 91 109 90 101C89 109 84 116 83 126Z" fill="#111113" />
            <path d="M77 138H103V152L90 160L77 152V138Z" fill="#FACC15" />
          </g>

          {/* Right Blaze Orange Wing */}
          <g className="animate-hourdrop-wing-right">
            <path d="M108 34L150 58V122L108 146V126L132 112V68L108 54V34Z" fill="#EA580C" />
            <path d="M108 64L124 73V107L108 116V64Z" fill="#F97316" />
          </g>
        </svg>

        {/* Phase 2: Official Embossed Brand Logo Image Seamless Reveal */}
        <div className="relative z-10 w-32 h-32 sm:w-40 sm:h-40 rounded-3xl overflow-hidden border border-amber-400/35 bg-[#19191B] shadow-[0_20px_50px_-12px_rgba(245,158,11,0.4)] animate-hourdrop-emblem-reveal">
          <img
            src="/assets/aistudio/1797083378671_bf045f2e.jpg"
            alt={`${siteName} Emblem`}
            className="w-full h-full object-cover scale-[1.08]"
          />
          {/* Subtle animated golden hourglass droplet glint down the center */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-2.5 h-3.5 rounded-full bg-amber-300 shadow-[0_0_12px_rgba(250,204,21,0.95)] animate-hourdrop-sand-fall"
          />
        </div>
      </div>

      {/* Brand Title & Animated Crimson-Gold-Orange Bar */}
      <div className="mt-6 flex flex-col items-center text-center space-y-3 animate-fade-up">
        <div className="space-y-1">
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight bg-gradient-to-r from-red-400 via-amber-300 to-orange-400 bg-clip-text text-transparent">
            {siteName}
          </h1>
          <p className="text-[11px] font-mono uppercase tracking-[0.22em] text-stone-400">
            Provably Fair · 3-Wallet Vault
          </p>
        </div>

        <div className="w-44 h-1 rounded-full bg-stone-800 overflow-hidden">
          <div className="h-full w-full valence-spectrum-bar animate-hourdrop-bar-fill" />
        </div>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            handleSkip();
          }}
          className="pt-1 text-[11px] font-mono text-stone-500 hover:text-amber-300 transition-colors cursor-pointer"
        >
          Tap anywhere to skip
        </button>
      </div>
    </div>
  );
}
