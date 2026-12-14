import React, { useEffect, useRef } from 'react';

export interface ParticleBurstSignal {
  id: number;
  intensity: 'win' | 'big' | 'scatter' | 'jackpot';
}

interface GoldenParticlesCanvasProps {
  burst: ParticleBurstSignal | null;
}

interface Particle {
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  life: number;
  maxLife: number;
  color: string;
  shape: 'spark' | 'coin' | 'trail';
  rotation: number;
  vr: number;
}

const GOLD_PALETTE = ['#FFE699', '#F5C84C', '#E09F2D', '#FFF5CC'];
const SCARAB_PALETTE = ['#4DF0E0', '#1FB6AA', '#FFE699', '#8EF7EC'];

export const GoldenParticlesCanvas: React.FC<GoldenParticlesCanvasProps> = ({ burst }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const particlesRef = useRef<Particle[]>([]);
  const ambientRef = useRef<
    { x: number; y: number; r: number; vy: number; phase: number; alpha: number }[]
  >([]);

  useEffect(() => {
    if (!burst) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    const width = canvas.width;
    const height = canvas.height;
    const cx = width * 0.5;
    const cy = height * 0.42;

    const count =
      burst.intensity === 'jackpot'
        ? 110
        : burst.intensity === 'big'
          ? 75
          : burst.intensity === 'scatter'
            ? 54
            : 36;
    const palette = burst.intensity === 'scatter' ? SCARAB_PALETTE : GOLD_PALETTE;

    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed =
        burst.intensity === 'jackpot'
          ? 2.8 + Math.random() * 7.2
          : 1.9 + Math.random() * 5.2;
      const roll = Math.random();
      const shape: Particle['shape'] =
        roll < 0.34 ? 'coin' : roll < 0.68 ? 'trail' : 'spark';
      const sx = cx + (Math.random() - 0.5) * (width * 0.36);
      const sy = cy + (Math.random() - 0.5) * (height * 0.24);
      particlesRef.current.push({
        x: sx,
        y: sy,
        prevX: sx,
        prevY: sy,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - (shape === 'coin' ? 3.1 : 1.4),
        size: shape === 'coin' ? 4.8 + Math.random() * 3.6 : 2.2 + Math.random() * 3.2,
        alpha: 1,
        life: 0,
        maxLife: 48 + Math.random() * 48,
        color: palette[Math.floor(Math.random() * palette.length)],
        shape,
        rotation: Math.random() * Math.PI * 2,
        vr: (Math.random() - 0.5) * 0.24,
      });
    }
  }, [burst]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      canvas.width = Math.max(300, Math.floor(rect.width));
      canvas.height = Math.max(200, Math.floor(rect.height));

      if (ambientRef.current.length === 0) {
        for (let i = 0; i < 28; i++) {
          ambientRef.current.push({
            x: Math.random() * canvas.width,
            y: Math.random() * canvas.height,
            r: 0.9 + Math.random() * 2.0,
            vy: -0.2 - Math.random() * 0.38,
            phase: Math.random() * Math.PI * 2,
            alpha: 0.14 + Math.random() * 0.28,
          });
        }
      }
    };

    resize();
    window.addEventListener('resize', resize);

    let rafId = 0;
    let frame = 0;

    const render = () => {
      frame++;
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      for (const mote of ambientRef.current) {
        mote.y += mote.vy;
        mote.x += Math.sin(frame * 0.015 + mote.phase) * 0.24;
        if (mote.y < -6) {
          mote.y = canvas.height + 6;
          mote.x = Math.random() * canvas.width;
        }
        ctx.beginPath();
        ctx.fillStyle = `rgba(245, 206, 102, ${mote.alpha})`;
        ctx.arc(mote.x, mote.y, mote.r, 0, Math.PI * 2);
        ctx.fill();
      }

      const list = particlesRef.current;
      for (let i = list.length - 1; i >= 0; i--) {
        const p = list[i];
        p.life++;
        if (p.life >= p.maxLife) {
          list.splice(i, 1);
          continue;
        }
        p.prevX = p.x;
        p.prevY = p.y;
        p.x += p.vx;
        p.y += p.vy;
        p.vy += p.shape === 'coin' ? 0.16 : 0.055;
        p.vx *= 0.985;
        p.rotation += p.vr;
        p.alpha = 1 - p.life / p.maxLife;

        ctx.save();
        ctx.globalAlpha = Math.max(0, p.alpha);
        if (p.shape === 'trail') {
          ctx.strokeStyle = p.color;
          ctx.lineWidth = 2;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(p.prevX, p.prevY);
          ctx.lineTo(p.x, p.y);
          ctx.stroke();
        } else {
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rotation);
          if (p.shape === 'coin') {
            ctx.fillStyle = p.color;
            ctx.beginPath();
            ctx.ellipse(
              0,
              0,
              p.size,
              p.size * (0.42 + Math.abs(Math.sin(p.rotation)) * 0.58),
              0,
              0,
              Math.PI * 2
            );
            ctx.fill();
            ctx.strokeStyle = '#996414';
            ctx.lineWidth = 0.8;
            ctx.stroke();
          } else {
            ctx.fillStyle = p.color;
            ctx.beginPath();
            ctx.moveTo(0, -p.size);
            ctx.lineTo(p.size * 0.65, 0);
            ctx.lineTo(0, p.size);
            ctx.lineTo(-p.size * 0.65, 0);
            ctx.closePath();
            ctx.fill();
          }
        }
        ctx.restore();
      }

      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 w-full h-full z-20"
    />
  );
};
