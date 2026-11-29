'use client';

import { useMemo } from 'react';
import { Orbit, Sparkles, Telescope } from 'lucide-react';
import {
  SOLAR_SYSTEM_GALACTIC_ANCHOR,
  getCelestialById,
  getCelestialsByView,
} from '@/data/celestialCatalog';
import {
  degToRad,
  formatDEC,
  formatRA,
  galacticToEquatorial,
} from '@/lib/astro';
import type { CelestialNode, ViewMode } from '@/types/cosmic';

const SVG_WIDTH = 800;
const SVG_HEIGHT = 560;
const CENTER_X = SVG_WIDTH / 2;
const CENTER_Y = SVG_HEIGHT / 2;

const VIEW_TABS: ReadonlyArray<{
  mode: ViewMode;
  label: string;
  code: string;
}> = [
  { mode: 'solar', label: '太阳系星轨', code: 'SOLAR' },
  { mode: 'milky_way', label: '银河系旋臂', code: 'GALAXY' },
  { mode: 'deep_space', label: '深空星云图', code: 'ALL-SKY' },
];

const SOLAR_ORBIT_RX: Readonly<Record<string, number>> = {
  mercury: 46,
  venus: 74,
  earth: 108,
  mars: 142,
  jupiter: 184,
  saturn: 218,
  uranus: 248,
  neptune: 274,
};

const SOLAR_ELLIPSE_RATIO = 0.72;

const ALL_SKY_RX = 345;
const ALL_SKY_RY = 198;

interface StarDot {
  id: number;
  x: number;
  y: number;
  r: number;
  opacity: number;
}

interface ProjectedBody {
  body: CelestialNode;
  x: number;
  y: number;
  labelDx: number;
  labelDy: number;
  labelAnchor: 'start' | 'middle' | 'end';
  connectorTo?: { x: number; y: number };
}

/** Deterministic background starfield so renders remain 100% pure across SSR/CSR. */
const BACKGROUND_STARS: readonly StarDot[] = Array.from({ length: 84 }, (_, i) => {
  const hashA = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
  const hashB = Math.sin(i * 39.346 + 11.135) * 24634.6345;
  const hashC = Math.sin(i * 73.156 + 52.719) * 19384.2917;
  const fx = hashA - Math.floor(hashA);
  const fy = hashB - Math.floor(hashB);
  const fr = hashC - Math.floor(hashC);

  return {
    id: i,
    x: Math.round((24 + fx * (SVG_WIDTH - 48)) * 10) / 10,
    y: Math.round((24 + fy * (SVG_HEIGHT - 48)) * 10) / 10,
    r: Math.round((0.55 + fr * 1.15) * 100) / 100,
    opacity: Math.round((0.16 + fr * 0.48) * 100) / 100,
  };
});

/** Deterministic 4-arm barred logarithmic spiral SVG paths for the Milky Way backdrop. */
const SPIRAL_ARM_PATHS: readonly string[] = [0, 1, 2, 3].map((armIndex) => {
  const baseAngle = armIndex * (Math.PI / 2) + 0.35;
  const segments: string[] = [];
  for (let step = 0; step <= 44; step++) {
    const t = step / 44;
    const radius = 24 + Math.pow(t, 1.15) * 235;
    const theta = baseAngle + t * 2.55;
    const x = CENTER_X + radius * Math.cos(theta) * 1.16;
    const y = CENTER_Y + radius * Math.sin(theta) * 0.86;
    segments.push(
      `${step === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`
    );
  }
  return segments.join(' ');
});

function projectEquatorial(raHours: number, decDeg: number): { x: number; y: number } {
  const decRad = degToRad(decDeg);
  const x = CENTER_X + ((12 - raHours) / 12) * ALL_SKY_RX * Math.cos(decRad);
  const y = CENTER_Y - (decDeg / 90) * ALL_SKY_RY;
  return { x, y };
}

/** Split the galactic plane curve whenever RA wraps across the 0h/24h all-sky seam. */
const GALACTIC_PLANE_PATHS: readonly string[] = (() => {
  const paths: string[] = [];
  let currentPoints: Array<{ x: number; y: number }> = [];

  for (let l = 0; l <= 360; l += 4) {
    const eq = galacticToEquatorial(l, 0);
    const pt = projectEquatorial(eq.raHours, eq.decDeg);
    const prev = currentPoints[currentPoints.length - 1];

    if (prev && Math.abs(pt.x - prev.x) > 120) {
      if (currentPoints.length > 1) {
        paths.push(
          currentPoints
            .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
            .join(' ')
        );
      }
      currentPoints = [pt];
    } else {
      currentPoints.push(pt);
    }
  }

  if (currentPoints.length > 1) {
    paths.push(
      currentPoints
        .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
        .join(' ')
    );
  }

  return paths;
})();

const RA_MERIDIAN_PATHS: ReadonlyArray<{ hours: number; d: string; labelX: number }> = [
  0, 4, 8, 12, 16, 20, 24,
].map((hours) => {
  const pts: string[] = [];
  for (let dec = -85; dec <= 85; dec += 5) {
    const p = projectEquatorial(hours, dec);
    pts.push(`${dec === -85 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`);
  }
  const equatorPt = projectEquatorial(hours, 0);
  return {
    hours,
    d: pts.join(' '),
    labelX: equatorPt.x,
  };
});

const DEC_PARALLEL_LINES: ReadonlyArray<{
  dec: number;
  x1: number;
  x2: number;
  y: number;
}> = [-60, -30, 0, 30, 60].map((dec) => {
  const right = projectEquatorial(0, dec);
  const left = projectEquatorial(24, dec);
  return {
    dec,
    x1: left.x,
    x2: right.x,
    y: right.y,
  };
});

function projectSolarBodies(bodies: readonly CelestialNode[]): {
  nodes: ProjectedBody[];
  earthPos: { x: number; y: number };
} {
  const earthNode = bodies.find((b) => b.id === 'earth');
  const earthAngle = earthNode?.orbital?.initialPhaseRad ?? 0.65;
  const earthRx = SOLAR_ORBIT_RX.earth;
  const earthRy = earthRx * SOLAR_ELLIPSE_RATIO;
  const earthPos = {
    x: CENTER_X + earthRx * Math.cos(earthAngle),
    y: CENTER_Y - earthRy * Math.sin(earthAngle),
  };

  const nodes: ProjectedBody[] = bodies.map((body) => {
    if (body.id === 'sun') {
      return {
        body,
        x: CENTER_X,
        y: CENTER_Y,
        labelDx: 0,
        labelDy: 24,
        labelAnchor: 'middle',
      };
    }

    if (body.id === 'iss_station') {
      const x = earthPos.x + 15 * Math.cos(1.25);
      const y = earthPos.y - 15 * Math.sin(1.25);
      return {
        body,
        x,
        y,
        labelDx: 10,
        labelDy: -8,
        labelAnchor: 'start',
      };
    }

    if (body.id === 'moon') {
      const x = earthPos.x + 27 * Math.cos(2.75);
      const y = earthPos.y - 27 * Math.sin(2.75);
      return {
        body,
        x,
        y,
        labelDx: -10,
        labelDy: -10,
        labelAnchor: 'end',
      };
    }

    if (body.id === 'halley_comet') {
      return {
        body,
        x: 184,
        y: 152,
        labelDx: -12,
        labelDy: -10,
        labelAnchor: 'end',
      };
    }

    if (body.id === 'hale_bopp') {
      return {
        body,
        x: 632,
        y: 414,
        labelDx: 12,
        labelDy: 14,
        labelAnchor: 'start',
      };
    }

    const rx = SOLAR_ORBIT_RX[body.id] ?? 160;
    const ry = rx * SOLAR_ELLIPSE_RATIO;
    const angle = body.orbital?.initialPhaseRad ?? 0;
    const x = CENTER_X + rx * Math.cos(angle);
    const y = CENTER_Y - ry * Math.sin(angle);

    return {
      body,
      x,
      y,
      labelDx: body.id === 'earth' ? 14 : 0,
      labelDy: body.id === 'earth' ? 18 : 17,
      labelAnchor: body.id === 'earth' ? 'start' : 'middle',
    };
  });

  return { nodes, earthPos };
}

function projectMilkyWayBodies(bodies: readonly CelestialNode[]): ProjectedBody[] {
  return bodies.map((body) => {
    if (body.id === 'm87_blackhole') {
      return {
        body,
        x: 690,
        y: 94,
        labelDx: -12,
        labelDy: -12,
        labelAnchor: 'end',
      };
    }

    if (body.id === 'milky_way') {
      return {
        body,
        x: 348,
        y: 222,
        labelDx: -10,
        labelDy: -12,
        labelAnchor: 'end',
        connectorTo: { x: CENTER_X, y: CENTER_Y },
      };
    }

    const [gx, , gz] = body.galactic?.position ?? [0, 0, 0];
    const x = CENTER_X + gx * 4.4;
    const y = CENTER_Y + gz * 3.9;

    return {
      body,
      x,
      y,
      labelDx: 0,
      labelDy: body.id === 'sagittarius_a' ? 22 : 18,
      labelAnchor: 'middle',
    };
  });
}

function projectDeepSpaceBodies(bodies: readonly CelestialNode[]): ProjectedBody[] {
  return bodies.map((body) => {
    const raHours = body.equatorial?.raHours ?? 12;
    const decDeg = body.equatorial?.decDeg ?? 0;
    const exact = projectEquatorial(raHours, decDeg);

    // Offset Milky Way macro anchor slightly from Sgr A* since both share Galactic Center RA/DEC
    if (body.id === 'milky_way') {
      return {
        body,
        x: exact.x + 34,
        y: exact.y + 28,
        labelDx: 10,
        labelDy: 14,
        labelAnchor: 'start',
        connectorTo: exact,
      };
    }

    return {
      body,
      x: exact.x,
      y: exact.y,
      labelDx: body.id === 'pleiades' ? 10 : body.id === 'crab_pulsar' ? -10 : 0,
      labelDy: body.id === 'pillars_of_creation' ? -13 : 17,
      labelAnchor:
        body.id === 'pleiades'
          ? 'start'
          : body.id === 'crab_pulsar'
            ? 'end'
            : 'middle',
    };
  });
}

function getTabIcon(mode: ViewMode) {
  switch (mode) {
    case 'solar':
      return <Orbit className="h-3.5 w-3.5" aria-hidden="true" />;
    case 'milky_way':
      return <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />;
    case 'deep_space':
      return <Telescope className="h-3.5 w-3.5" aria-hidden="true" />;
  }
}

export interface VectorStarMapProps {
  activeView: ViewMode;
  currentSceneView: ViewMode;
  onChangeView: (view: ViewMode) => void;
  hoveredBodyId: string | null;
  selectedBodyId: string | null;
  matchedBodyIds: ReadonlySet<string>;
  bodyCountMap: ReadonlyMap<string, { published: number; draft: number }>;
  reducedMotion: boolean;
  onHoverBody: (bodyId: string | null) => void;
  onSelectBody: (body: CelestialNode, targetView: ViewMode) => void;
}

export function VectorStarMap({
  activeView,
  currentSceneView,
  onChangeView,
  hoveredBodyId,
  selectedBodyId,
  matchedBodyIds,
  bodyCountMap,
  reducedMotion,
  onHoverBody,
  onSelectBody,
}: VectorStarMapProps) {
  const viewBodies = useMemo(() => getCelestialsByView(activeView), [activeView]);

  const solarProjection = useMemo(
    () =>
      activeView === 'solar'
        ? projectSolarBodies(viewBodies)
        : { nodes: [] as ProjectedBody[], earthPos: { x: CENTER_X, y: CENTER_Y } },
    [activeView, viewBodies]
  );

  const projectedNodes = useMemo<ProjectedBody[]>(() => {
    if (activeView === 'solar') {
      return solarProjection.nodes;
    }
    if (activeView === 'milky_way') {
      return projectMilkyWayBodies(viewBodies);
    }
    return projectDeepSpaceBodies(viewBodies);
  }, [activeView, solarProjection.nodes, viewBodies]);

  const focusedBody = useMemo(() => {
    if (hoveredBodyId) return getCelestialById(hoveredBodyId);
    if (selectedBodyId) return getCelestialById(selectedBodyId);
    return undefined;
  }, [hoveredBodyId, selectedBodyId]);

  const focusedCounts = focusedBody ? bodyCountMap.get(focusedBody.id) : undefined;
  const focusedInOtherView =
    focusedBody !== undefined &&
    focusedBody.viewMode !== activeView &&
    !(focusedBody.secondaryViews?.includes(activeView) ?? false);

  const solarAnchorX = CENTER_X + SOLAR_SYSTEM_GALACTIC_ANCHOR[0] * 4.4;
  const solarAnchorY = CENTER_Y + SOLAR_SYSTEM_GALACTIC_ANCHOR[2] * 3.9;

  return (
    <section
      aria-label="2D 矢量交互星图"
      className="relative flex h-full min-h-0 flex-col bg-[radial-gradient(ellipse_at_center,rgba(22,33,58,0.42)_0%,rgba(6,10,20,0.82)_72%)]"
    >
      {/* Top Scale Switcher & Legend */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-white/10 px-4 py-3">
        <div
          className="inline-flex items-center gap-1 rounded-sm border border-white/10 bg-slate-950/70 p-1"
          role="tablist"
          aria-label="星图尺度切换"
        >
          {VIEW_TABS.map((tab) => {
            const isActive = activeView === tab.mode;
            const isCurrent3D = currentSceneView === tab.mode;
            return (
              <button
                key={tab.mode}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => onChangeView(tab.mode)}
                className={`inline-flex items-center gap-1.5 rounded-sm px-2.5 py-1.5 text-xs transition-colors ${
                  isActive
                    ? 'border border-amber-200/40 bg-amber-200/12 text-amber-100'
                    : 'border border-transparent text-slate-400 hover:bg-white/[0.04] hover:text-slate-200'
                }`}
              >
                {getTabIcon(tab.mode)}
                <span>{tab.label}</span>
                {isCurrent3D ? (
                  <span
                    className="ml-0.5 h-1.5 w-1.5 rounded-full bg-sky-300"
                    title="当前 3D 所在星域"
                    aria-label="当前 3D 视角"
                  />
                ) : null}
              </button>
            );
          })}
        </div>

        {/* Beacon State Legend */}
        <div className="hidden items-center gap-3 font-mono text-[10px] tracking-[0.12em] text-slate-400 sm:flex">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-amber-300 shadow-[0_0_6px_rgba(252,211,77,0.8)]" />
            已点亮
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full border border-dashed border-amber-200/80" />
            仅草稿
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full border border-slate-400/70" />
            未探索
          </span>
        </div>
      </div>

      {/* Main 2D Astronomical SVG Chart */}
      <div className="relative min-h-0 flex-1 overflow-hidden p-2 sm:p-4">
        <svg
          viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
          className="h-full w-full select-none"
          role="img"
          aria-label={`Cosmographia ${activeView} 2D 矢量星图`}
        >
          <defs>
            <radialGradient id="starmap-sun-glow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#FFE08A" stopOpacity="0.95" />
              <stop offset="38%" stopColor="#FFB347" stopOpacity="0.45" />
              <stop offset="100%" stopColor="#FFB347" stopOpacity="0" />
            </radialGradient>
            <radialGradient id="starmap-galaxy-core" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#FDE68A" stopOpacity="0.42" />
              <stop offset="45%" stopColor="#93C5FD" stopOpacity="0.14" />
              <stop offset="100%" stopColor="#0F172A" stopOpacity="0" />
            </radialGradient>
            <clipPath id="starmap-allsky-clip">
              <ellipse
                cx={CENTER_X}
                cy={CENTER_Y}
                rx={ALL_SKY_RX}
                ry={ALL_SKY_RY}
              />
            </clipPath>
          </defs>

          {/* Subtle Deterministic Starfield */}
          <g
            clipPath={activeView === 'deep_space' ? 'url(#starmap-allsky-clip)' : undefined}
            pointerEvents="none"
          >
            {BACKGROUND_STARS.map((star) => (
              <circle
                key={star.id}
                cx={star.x}
                cy={star.y}
                r={star.r}
                fill="#E2E8F0"
                opacity={star.opacity}
              />
            ))}
          </g>

          {/* VIEW 1: SOLAR SYSTEM ORBITS */}
          {activeView === 'solar' ? (
            <g pointerEvents="none">
              {/* Ecliptic Crosshair Reticle */}
              <line
                x1={CENTER_X - 310}
                y1={CENTER_Y}
                x2={CENTER_X + 310}
                y2={CENTER_Y}
                stroke="rgba(148,163,184,0.12)"
                strokeDasharray="3 6"
              />
              <line
                x1={CENTER_X}
                y1={CENTER_Y - 225}
                x2={CENTER_X}
                y2={CENTER_Y + 225}
                stroke="rgba(148,163,184,0.12)"
                strokeDasharray="3 6"
              />

              {/* Planetary Orbits */}
              {Object.entries(SOLAR_ORBIT_RX).map(([planetId, rx]) => (
                <ellipse
                  key={planetId}
                  cx={CENTER_X}
                  cy={CENTER_Y}
                  rx={rx}
                  ry={rx * SOLAR_ELLIPSE_RATIO}
                  fill="none"
                  stroke={
                    planetId === 'earth'
                      ? 'rgba(125,211,252,0.28)'
                      : 'rgba(148,163,184,0.16)'
                  }
                  strokeWidth={planetId === 'earth' ? 1.15 : 0.85}
                />
              ))}

              {/* Main Asteroid Belt Dotted Band between Mars & Jupiter */}
              <ellipse
                cx={CENTER_X}
                cy={CENTER_Y}
                rx={163}
                ry={163 * SOLAR_ELLIPSE_RATIO}
                fill="none"
                stroke="rgba(226,232,240,0.16)"
                strokeWidth={3.5}
                strokeDasharray="1.5 6.5"
              />

              {/* Local Earth Satellite Ring (Moon & ISS) */}
              <circle
                cx={solarProjection.earthPos.x}
                cy={solarProjection.earthPos.y}
                r={27}
                fill="none"
                stroke="rgba(148,163,184,0.26)"
                strokeWidth={0.8}
                strokeDasharray="2 3"
              />

              {/* High-Eccentricity Comet Trajectories */}
              <ellipse
                cx={296}
                cy={226}
                rx={172}
                ry={62}
                transform="rotate(-24 296 226)"
                fill="none"
                stroke="rgba(103,232,249,0.22)"
                strokeWidth={0.9}
                strokeDasharray="4 4"
              />
              <ellipse
                cx={502}
                cy={342}
                rx={204}
                ry={74}
                transform="rotate(26 502 342)"
                fill="none"
                stroke="rgba(252,211,77,0.2)"
                strokeWidth={0.9}
                strokeDasharray="4 4"
              />

              {/* Subtle Anti-Solar Comet Tails */}
              <line
                x1={184}
                y1={152}
                x2={148}
                y2={130}
                stroke="rgba(103,232,249,0.55)"
                strokeWidth={2}
                strokeLinecap="round"
              />
              <line
                x1={632}
                y1={414}
                x2={672}
                y2={436}
                stroke="rgba(252,211,77,0.55)"
                strokeWidth={2}
                strokeLinecap="round"
              />

              {/* Solar Core Radial Glow */}
              <circle
                cx={CENTER_X}
                cy={CENTER_Y}
                r={36}
                fill="url(#starmap-sun-glow)"
              />

              {/* Cardinal Ecliptic Labels */}
              <text
                x={CENTER_X}
                y={46}
                textAnchor="middle"
                className="fill-slate-500 font-mono text-[9px] tracking-[0.2em]"
              >
                ECLIPTIC NORTH // 1:1 LOG SCALE SCHEMATIC
              </text>
            </g>
          ) : null}

          {/* VIEW 2: MILKY WAY SPIRAL ARMS */}
          {activeView === 'milky_way' ? (
            <g pointerEvents="none">
              {/* Concentric Galactocentric Distance Rings */}
              {[84, 164, 244].map((r, idx) => (
                <g key={r}>
                  <ellipse
                    cx={CENTER_X}
                    cy={CENTER_Y}
                    rx={r * 1.15}
                    ry={r * 0.85}
                    fill="none"
                    stroke="rgba(148,163,184,0.13)"
                    strokeDasharray="3 5"
                  />
                  <text
                    x={CENTER_X + r * 1.15 - 6}
                    y={CENTER_Y - 6}
                    textAnchor="end"
                    className="fill-slate-500/80 font-mono text-[8px]"
                  >
                    {idx === 0 ? '15 kly' : idx === 1 ? '30 kly' : '50 kly'}
                  </text>
                </g>
              ))}

              {/* Galactic Core Glow & Bar */}
              <ellipse
                cx={CENTER_X}
                cy={CENTER_Y}
                rx={128}
                ry={90}
                fill="url(#starmap-galaxy-core)"
              />
              <ellipse
                cx={CENTER_X}
                cy={CENTER_Y}
                rx={42}
                ry={16}
                transform={`rotate(-26 ${CENTER_X} ${CENTER_Y})`}
                fill="rgba(253,230,138,0.16)"
              />

              {/* 4 Logarithmic Spiral Arms */}
              {SPIRAL_ARM_PATHS.map((d, idx) => (
                <g key={idx}>
                  <path
                    d={d}
                    fill="none"
                    stroke="rgba(147,197,253,0.12)"
                    strokeWidth={14}
                    strokeLinecap="round"
                  />
                  <path
                    d={d}
                    fill="none"
                    stroke="rgba(226,232,240,0.22)"
                    strokeWidth={1.2}
                    strokeDasharray="3 6"
                  />
                </g>
              ))}

              {/* Solar System Reference Anchor on Orion Spur */}
              <g>
                <circle
                  cx={solarAnchorX}
                  cy={solarAnchorY}
                  r={4.5}
                  fill="none"
                  stroke="rgba(125,211,252,0.55)"
                  strokeWidth={1}
                />
                <circle
                  cx={solarAnchorX}
                  cy={solarAnchorY}
                  r={1.6}
                  fill="#7DD3FC"
                />
                <text
                  x={solarAnchorX + 8}
                  y={solarAnchorY + 3}
                  className="fill-sky-300/75 font-mono text-[8px] tracking-[0.14em]"
                >
                  SOL (26.7 kly)
                </text>
              </g>

              {/* Extragalactic Sector Callout for M87* */}
              <path
                d="M 628 48 L 758 48 L 758 140"
                fill="none"
                stroke="rgba(251,146,60,0.3)"
                strokeDasharray="3 4"
              />
              <text
                x={752}
                y={42}
                textAnchor="end"
                className="fill-orange-300/70 font-mono text-[8px] tracking-[0.18em]"
              >
                EXTRAGALACTIC // VIRGO CLUSTER (53.5 Mly)
              </text>
            </g>
          ) : null}

          {/* VIEW 3: DEEP SKY ALL-SKY EQUATORIAL PROJECTION */}
          {activeView === 'deep_space' ? (
            <g pointerEvents="none">
              {/* All-Sky Oval Boundary */}
              <ellipse
                cx={CENTER_X}
                cy={CENTER_Y}
                rx={ALL_SKY_RX}
                ry={ALL_SKY_RY}
                fill="rgba(8,14,28,0.45)"
                stroke="rgba(148,163,184,0.32)"
                strokeWidth={1.1}
              />

              {/* DEC Parallels */}
              {DEC_PARALLEL_LINES.map((line) => (
                <g key={line.dec}>
                  <line
                    x1={line.x1}
                    y1={line.y}
                    x2={line.x2}
                    y2={line.y}
                    stroke={
                      line.dec === 0
                        ? 'rgba(125,211,252,0.28)'
                        : 'rgba(148,163,184,0.14)'
                    }
                    strokeDasharray={line.dec === 0 ? undefined : '3 5'}
                  />
                  <text
                    x={line.x1 - 8}
                    y={line.y + 3}
                    textAnchor="end"
                    className="fill-slate-500 font-mono text-[8px]"
                  >
                    {line.dec > 0 ? `+${line.dec}°` : `${line.dec}°`}
                  </text>
                </g>
              ))}

              {/* RA Meridians */}
              {RA_MERIDIAN_PATHS.map((meridian) => (
                <g key={meridian.hours}>
                  <path
                    d={meridian.d}
                    fill="none"
                    stroke="rgba(148,163,184,0.14)"
                    strokeDasharray="2 5"
                  />
                  {meridian.hours > 0 && meridian.hours < 24 ? (
                    <text
                      x={meridian.labelX}
                      y={CENTER_Y + ALL_SKY_RY + 16}
                      textAnchor="middle"
                      className="fill-slate-500 font-mono text-[8px]"
                    >
                      {meridian.hours}h
                    </text>
                  ) : null}
                </g>
              ))}

              {/* Authentic Galactic Equator Band */}
              <g clipPath="url(#starmap-allsky-clip)">
                {GALACTIC_PLANE_PATHS.map((d, idx) => (
                  <g key={idx}>
                    <path
                      d={d}
                      fill="none"
                      stroke="rgba(147,197,253,0.11)"
                      strokeWidth={18}
                      strokeLinecap="round"
                    />
                    <path
                      d={d}
                      fill="none"
                      stroke="rgba(253,230,138,0.22)"
                      strokeWidth={1}
                      strokeDasharray="4 4"
                    />
                  </g>
                ))}
              </g>

              <text
                x={CENTER_X}
                y={56}
                textAnchor="middle"
                className="fill-slate-400/80 font-mono text-[9px] tracking-[0.2em]"
              >
                J2000 EQUATORIAL ALL-SKY PROJECTION (RA / DEC)
              </text>
              <text
                x={CENTER_X - ALL_SKY_RX - 8}
                y={CENTER_Y - ALL_SKY_RY + 12}
                textAnchor="end"
                className="fill-slate-500 font-mono text-[8px]"
              >
                24h W
              </text>
              <text
                x={CENTER_X + ALL_SKY_RX + 8}
                y={CENTER_Y - ALL_SKY_RY + 12}
                textAnchor="start"
                className="fill-slate-500 font-mono text-[8px]"
              >
                0h E
              </text>
            </g>
          ) : null}

          {/* CELESTIAL NODES LAYER */}
          <g>
            {projectedNodes.map((node) => {
              const { body, x, y, labelDx, labelDy, labelAnchor, connectorTo } = node;
              const counts = bodyCountMap.get(body.id);
              const publishedCount = counts?.published ?? 0;
              const draftCount = counts?.draft ?? 0;
              const isLit = publishedCount > 0;
              const isDraftOnly = !isLit && draftCount > 0;
              const isHovered = hoveredBodyId === body.id;
              const isSelected = selectedBodyId === body.id;
              const isMatched = matchedBodyIds.has(body.id);

              const baseRadius =
                body.id === 'sun'
                  ? 11
                  : body.category === 'planet'
                    ? body.id === 'jupiter' || body.id === 'saturn'
                      ? 7.2
                      : 5.2
                    : body.category === 'blackhole' || body.category === 'galaxy'
                      ? 7
                      : body.category === 'station' || body.category === 'moon'
                        ? 3.8
                        : 5.5;

              const isHighlighted = isHovered || isMatched || isSelected;

              return (
                <g
                  key={body.id}
                  role="button"
                  tabIndex={0}
                  aria-label={`${body.nameZh} (${body.nameEn}) — 点击跃迁`}
                  onClick={() => onSelectBody(body, activeView)}
                  onMouseEnter={() => onHoverBody(body.id)}
                  onMouseLeave={() => onHoverBody(null)}
                  onFocus={() => onHoverBody(body.id)}
                  onBlur={() => onHoverBody(null)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      onSelectBody(body, activeView);
                    }
                  }}
                  className="cursor-pointer outline-none"
                >
                  {/* Optional leader line for co-located Galactic Center anchor */}
                  {connectorTo ? (
                    <line
                      x1={connectorTo.x}
                      y1={connectorTo.y}
                      x2={x}
                      y2={y}
                      stroke="rgba(226,232,240,0.3)"
                      strokeWidth={0.9}
                      strokeDasharray="2 3"
                    />
                  ) : null}

                  {/* Generous Invisible Hit Target */}
                  <circle cx={x} cy={y} r={18} fill="transparent" />

                  {/* Search-Result / Hover Pulse Ring */}
                  {isHovered || isMatched ? (
                    reducedMotion ? (
                      <circle
                        cx={x}
                        cy={y}
                        r={baseRadius + 8}
                        fill="none"
                        stroke={isHovered ? '#FDE68A' : body.accentColor}
                        strokeWidth={1.4}
                        opacity={0.85}
                      />
                    ) : (
                      <circle
                        cx={x}
                        cy={y}
                        r={baseRadius + 4}
                        fill="none"
                        stroke={isHovered ? '#FDE68A' : body.accentColor}
                        strokeWidth={1.5}
                      >
                        <animate
                          attributeName="r"
                          from={String(baseRadius + 3)}
                          to={String(baseRadius + 19)}
                          dur={isHovered ? '1.2s' : '1.8s'}
                          repeatCount="indefinite"
                        />
                        <animate
                          attributeName="opacity"
                          from="0.85"
                          to="0"
                          dur={isHovered ? '1.2s' : '1.8s'}
                          repeatCount="indefinite"
                        />
                      </circle>
                    )
                  ) : null}

                  {/* Selected / Hovered Precision Reticle Crosshair */}
                  {isHovered || isSelected ? (
                    <g
                      stroke={isHovered ? '#FDE68A' : '#7DD3FC'}
                      strokeWidth={1}
                      opacity={0.9}
                    >
                      <circle
                        cx={x}
                        cy={y}
                        r={baseRadius + 5.5}
                        fill="none"
                        strokeDasharray="3 3"
                      />
                      <line x1={x - baseRadius - 11} y1={y} x2={x - baseRadius - 5} y2={y} />
                      <line x1={x + baseRadius + 5} y1={y} x2={x + baseRadius + 11} y2={y} />
                      <line x1={x} y1={y - baseRadius - 11} x2={x} y2={y - baseRadius - 5} />
                      <line x1={x} y1={y + baseRadius + 5} x2={x} y2={y + baseRadius + 11} />
                    </g>
                  ) : null}

                  {/* Saturn Iconic Miniature Ring */}
                  {body.id === 'saturn' ? (
                    <ellipse
                      cx={x}
                      cy={y}
                      rx={13}
                      ry={4.2}
                      transform={`rotate(-22 ${x} ${y})`}
                      fill="none"
                      stroke={body.accentColor}
                      strokeWidth={1.3}
                      opacity={0.85}
                    />
                  ) : null}

                  {/* Soft Lit Halo */}
                  {isLit ? (
                    <circle
                      cx={x}
                      cy={y}
                      r={baseRadius + 3}
                      fill={body.themeColor}
                      opacity={0.22}
                    />
                  ) : null}

                  {/* Main Celestial Beacon */}
                  <circle
                    cx={x}
                    cy={y}
                    r={baseRadius}
                    fill={
                      isLit || body.id === 'sun'
                        ? body.themeColor
                        : isDraftOnly
                          ? 'rgba(251,191,36,0.28)'
                          : 'rgba(10,14,24,0.85)'
                    }
                    stroke={
                      isHighlighted
                        ? '#FEF3C7'
                        : isDraftOnly
                          ? '#FDE68A'
                          : body.themeColor
                    }
                    strokeWidth={isHighlighted ? 1.75 : isLit ? 1.2 : 1.35}
                    strokeDasharray={isDraftOnly ? '2 2' : undefined}
                  />

                  {/* Crisp Label */}
                  <text
                    x={x + labelDx}
                    y={y + labelDy}
                    textAnchor={labelAnchor}
                    className={`pointer-events-none transition-colors ${
                      isHighlighted
                        ? 'fill-amber-100 text-[11px] font-medium'
                        : isLit
                          ? 'fill-slate-200 text-[10px]'
                          : 'fill-slate-400/90 text-[10px]'
                    }`}
                  >
                    {body.nameZh}
                  </text>
                </g>
              );
            })}
          </g>
        </svg>

        {/* Cross-View Target Indicator when hovering a result from another sector */}
        {focusedBody && focusedInOtherView ? (
          <div className="pointer-events-none absolute right-4 top-4 rounded-sm border border-amber-200/35 bg-[rgba(10,14,24,0.88)] px-3 py-1.5 font-mono text-[10px] tracking-[0.14em] text-amber-100">
            {`TARGET IN ${focusedBody.viewMode.toUpperCase()} // ${focusedBody.nameZh}`}
          </div>
        ) : null}
      </div>

      {/* Bottom Telemetry Bar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-white/10 bg-[rgba(6,9,16,0.55)] px-4 py-2.5 text-xs">
        {focusedBody ? (
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
            <span className="inline-flex items-center gap-2 font-medium text-slate-100">
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-full"
                style={{
                  backgroundColor: focusedBody.themeColor,
                  boxShadow: `0 0 8px ${focusedBody.themeColor}`,
                }}
              />
              {focusedBody.nameZh}
            </span>
            <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-slate-400">
              {focusedBody.nameEn}
            </span>
            <span className="hidden text-[11px] text-slate-400 sm:inline">
              · {focusedBody.subtitleZh}
            </span>
            {focusedBody.equatorial ? (
              <span className="hidden font-mono text-[10px] text-sky-300/80 xl:inline">
                RA {formatRA(focusedBody.equatorial.raHours)} · DEC{' '}
                {formatDEC(focusedBody.equatorial.decDeg)}
              </span>
            ) : (
              <span className="hidden font-mono text-[10px] text-sky-300/80 xl:inline">
                {focusedBody.physical.distanceDisplay}
              </span>
            )}
          </div>
        ) : (
          <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-slate-400">
            HOVER NODE TO INSPECT TELEMETRY · CLICK TO ENGAGE WARP
          </div>
        )}

        <div className="shrink-0 font-mono text-[10px] tracking-[0.14em] text-slate-400">
          {focusedBody ? (
            <span className="text-amber-200/90">
              {(focusedCounts?.published ?? 0) + (focusedCounts?.draft ?? 0) > 0
                ? `${focusedCounts?.published ?? 0} PUBLISHED${
                    (focusedCounts?.draft ?? 0) > 0
                      ? ` · ${focusedCounts?.draft ?? 0} DRAFT`
                      : ''
                  }`
                : 'UNCHARTED COORDINATE'}
            </span>
          ) : (
            <span>{viewBodies.length} BODIES IN SECTOR</span>
          )}
        </div>
      </div>
    </section>
  );
}

export default VectorStarMap;
