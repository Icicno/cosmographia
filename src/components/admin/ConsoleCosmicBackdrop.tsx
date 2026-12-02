'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { getAssetCandidateUrls } from '@/lib/assets';
import { useCosmicStore } from '@/store/useCosmicStore';

interface BgStar {
  x: number; // normalized [0, 1]
  y: number; // normalized [0, 1]
  r: number;
  baseAlpha: number;
  amp: number;
  speed: number;
  phase: number;
  rgb: string;
}

interface ShootingMeteor {
  active: boolean;
  startX: number;
  startY: number;
  vx: number;
  vy: number;
  length: number;
  elapsed: number;
  duration: number;
  nextSpawnIn: number;
  tint: string;
}

function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildStarList(count: number): BgStar[] {
  const rand = createSeededRandom(0xc05a8899);
  const colors = [
    '226, 232, 240', // silver white
    '219, 234, 254', // cool sapphire white
    '248, 250, 252', // crisp star white
    '254, 243, 199', // warm golden pearl
    '191, 219, 254', // pale ice blue
  ];
  const stars: BgStar[] = [];

  for (let i = 0; i < count; i += 1) {
    // Slightly concentrate 38% of stars along a diagonal Milky Way veil
    const alongBand = i < count * 0.38;
    let x: number;
    let y: number;
    if (alongBand) {
      const t = rand();
      const spread = (rand() + rand() - 1) * 0.22;
      x = Math.min(0.99, Math.max(0.01, t + spread * 0.45));
      y = Math.min(0.99, Math.max(0.01, 1 - t + spread));
    } else {
      x = rand();
      y = rand();
    }

    const mag = Math.pow(rand(), 2.3);
    stars.push({
      x,
      y,
      r: 0.45 + mag * 1.35,
      baseAlpha: 0.14 + mag * 0.48,
      amp: 0.08 + rand() * 0.26,
      speed: 0.55 + rand() * 1.45,
      phase: rand() * Math.PI * 2,
      rgb: colors[Math.floor(rand() * colors.length)] ?? colors[0],
    });
  }
  return stars;
}

/**
 * Lightweight 2D Canvas + CSS Milky Way deep-space backdrop for Commander Console
 * and Content Editor. Zero WebGL overhead; features a faint veiled Milky Way texture
 * (with automatic procedural nebula fallback), softly twinkling power-law stars,
 * occasional shooting meteors, and subtle observatory margin ticks.
 */
export function ConsoleCosmicBackdrop() {
  const reducedMotion = useCosmicStore((s) => s.reducedMotion);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [milkyWayUrl, setMilkyWayUrl] = useState<string | null>(null);

  const stars = useMemo(() => buildStarList(120), []);

  // Resolve optional R2 Milky Way panorama once (falls back silently to CSS nebula veil)
  useEffect(() => {
    const candidates = getAssetCandidateUrls('textures/milky_way_albedo_2k.webp');
    if (candidates.length === 0) return;

    let cancelled = false;
    const probe = new Image();
    probe.crossOrigin = 'anonymous';
    probe.onload = () => {
      if (!cancelled) {
        setMilkyWayUrl(candidates[0]);
      }
    };
    probe.onerror = () => {
      if (!cancelled && candidates[1]) {
        const fallbackImg = new Image();
        fallbackImg.crossOrigin = 'anonymous';
        fallbackImg.onload = () => {
          if (!cancelled) setMilkyWayUrl(candidates[1]);
        };
        fallbackImg.src = candidates[1];
      }
    };
    probe.src = candidates[0];

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let width = 0;
    let height = 0;
    let dpr = 1;
    let lastTs = performance.now();

    const meteor: ShootingMeteor = {
      active: false,
      startX: 0,
      startY: 0,
      vx: 0,
      vy: 0,
      length: 130,
      elapsed: 0,
      duration: 0.78,
      nextSpawnIn: 3.4,
      tint: '186, 230, 253',
    };

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      width = Math.max(1, Math.floor(rect.width));
      height = Math.max(1, Math.floor(rect.height));
      dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const spawnMeteor = () => {
      const fromRight = Math.random() > 0.35;
      meteor.active = true;
      meteor.elapsed = 0;
      meteor.duration = 0.65 + Math.random() * 0.42;
      meteor.length = 95 + Math.random() * 95;
      meteor.startX = fromRight
        ? width * (0.45 + Math.random() * 0.5)
        : width * (0.08 + Math.random() * 0.45);
      meteor.startY = height * (0.04 + Math.random() * 0.36);
      const speed = 520 + Math.random() * 340;
      const angle = fromRight
        ? Math.PI * (0.68 + Math.random() * 0.16)
        : Math.PI * (0.16 + Math.random() * 0.14);
      meteor.vx = Math.cos(angle) * speed;
      meteor.vy = Math.sin(angle) * speed;
      meteor.tint = Math.random() > 0.3 ? '186, 230, 253' : '254, 243, 199';
    };

    const drawFrame = (now: number) => {
      const dt = Math.min((now - lastTs) / 1000, 0.08);
      lastTs = now;
      const tSec = now * 0.001;

      ctx.clearRect(0, 0, width, height);

      // 1. Subtle twinkling stars
      for (let i = 0; i < stars.length; i += 1) {
        const s = stars[i];
        const sx = s.x * width;
        const sy = s.y * height;
        const twinkle = reducedMotion
          ? 0
          : Math.sin(tSec * s.speed + s.phase) * s.amp;
        const alpha = Math.max(0.05, Math.min(0.85, s.baseAlpha + twinkle));

        if (s.r > 1.25) {
          ctx.beginPath();
          ctx.arc(sx, sy, s.r * 2.4, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(${s.rgb}, ${(alpha * 0.16).toFixed(3)})`;
          ctx.fill();
        }

        ctx.beginPath();
        ctx.arc(sx, sy, s.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${s.rgb}, ${alpha.toFixed(3)})`;
        ctx.fill();
      }

      // 2. Occasional shooting meteor
      if (!reducedMotion) {
        if (!meteor.active) {
          meteor.nextSpawnIn -= dt;
          if (meteor.nextSpawnIn <= 0) {
            spawnMeteor();
          }
        } else {
          meteor.elapsed += dt;
          const progress = meteor.elapsed / meteor.duration;
          if (progress >= 1) {
            meteor.active = false;
            meteor.nextSpawnIn = 4.6 + Math.random() * 5.2;
          } else {
            const headX = meteor.startX + meteor.vx * meteor.elapsed;
            const headY = meteor.startY + meteor.vy * meteor.elapsed;
            const speedMag = Math.hypot(meteor.vx, meteor.vy) || 1;
            const ux = meteor.vx / speedMag;
            const uy = meteor.vy / speedMag;
            const tailX = headX - ux * meteor.length;
            const tailY = headY - uy * meteor.length;

            // Smooth fade-in and fade-out envelope
            const envelope =
              progress < 0.2
                ? progress / 0.2
                : 1 - (progress - 0.2) / 0.8;
            const alpha = Math.max(0, Math.min(1, envelope)) * 0.72;

            const grad = ctx.createLinearGradient(headX, headY, tailX, tailY);
            grad.addColorStop(0, `rgba(255, 255, 255, ${alpha.toFixed(3)})`);
            grad.addColorStop(0.28, `rgba(${meteor.tint}, ${(alpha * 0.58).toFixed(3)})`);
            grad.addColorStop(1, `rgba(${meteor.tint}, 0)`);

            ctx.beginPath();
            ctx.moveTo(headX, headY);
            ctx.lineTo(tailX, tailY);
            ctx.strokeStyle = grad;
            ctx.lineWidth = 1.35;
            ctx.lineCap = 'round';
            ctx.stroke();

            ctx.beginPath();
            ctx.arc(headX, headY, 1.6, 0, Math.PI * 2);
            ctx.fillStyle = `rgba(255, 255, 255, ${Math.min(0.92, alpha * 1.25).toFixed(3)})`;
            ctx.fill();
          }
        }
      }

      if (!reducedMotion) {
        rafId = window.requestAnimationFrame(drawFrame);
      }
    };

    resize();
    drawFrame(performance.now());

    const observer = new ResizeObserver(() => {
      resize();
      if (reducedMotion) {
        drawFrame(performance.now());
      }
    });
    observer.observe(canvas);

    return () => {
      window.cancelAnimationFrame(rafId);
      observer.disconnect();
    };
  }, [reducedMotion, stars]);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden bg-[#050811]"
    >
      {/* Veiled Milky Way Panorama Texture (falls back cleanly if R2 unset) */}
      {milkyWayUrl ? (
        <div
          className="absolute -inset-8 scale-105 bg-cover bg-center opacity-[0.17] blur-[1.5px] saturate-[0.72]"
          style={{
            backgroundImage: `url(${milkyWayUrl})`,
            transform: 'rotate(-14deg) scale(1.18)',
          }}
        />
      ) : null}

      {/* Deep Space Nebular Atmospheric Veil (ensures crisp foreground legibility) */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 75% 55% at 72% 24%, rgba(56, 98, 168, 0.14) 0%, rgba(15, 23, 42, 0.08) 46%, transparent 74%), radial-gradient(ellipse 68% 48% at 24% 78%, rgba(180, 125, 58, 0.09) 0%, rgba(12, 18, 32, 0.06) 44%, transparent 72%), linear-gradient(180deg, rgba(4, 7, 15, 0.72) 0%, rgba(5, 8, 17, 0.84) 52%, rgba(4, 6, 13, 0.94) 100%)',
        }}
      />

      {/* Delicate Orbital Arc Lines echoing docs/references/content_display.png */}
      <svg
        viewBox="0 0 1440 900"
        preserveAspectRatio="none"
        className="absolute inset-0 h-full w-full opacity-[0.22]"
      >
        <path
          d="M -60 720 Q 540 580 1500 120"
          fill="none"
          stroke="rgba(148, 163, 184, 0.22)"
          strokeWidth="0.9"
        />
        <path
          d="M -40 540 Q 680 710 1480 430"
          fill="none"
          stroke="rgba(148, 163, 184, 0.16)"
          strokeWidth="0.75"
        />
      </svg>

      {/* Subtle Observatory Margin Ruler Ticks (left & right edges) */}
      <div
        className="absolute top-16 bottom-12 left-2 hidden w-2 opacity-20 xl:block"
        style={{
          backgroundImage:
            'repeating-linear-gradient(to bottom, rgba(148,163,184,0.65) 0px, rgba(148,163,184,0.65) 1px, transparent 1px, transparent 14px)',
        }}
      />
      <div
        className="absolute top-16 bottom-12 right-2 hidden w-2 opacity-20 xl:block"
        style={{
          backgroundImage:
            'repeating-linear-gradient(to bottom, rgba(148,163,184,0.65) 0px, rgba(148,163,184,0.65) 1px, transparent 1px, transparent 14px)',
        }}
      />

      {/* Animated Twinkling Starfield & Occasional Shooting Meteors */}
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />
    </div>
  );
}

export default ConsoleCosmicBackdrop;
