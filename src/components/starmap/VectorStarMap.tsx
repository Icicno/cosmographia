'use client';

import { useMemo, useState } from 'react';
import { Orbit, Sparkles, Telescope } from 'lucide-react';
import {
  SOLAR_SYSTEM_GALACTIC_ANCHOR,
  getCelestialById,
  getCelestialsByView,
} from '@/data/celestialCatalog';
import { getCelestialAstronomyProfile } from '@/data/celestialProfiles';
import { CONSTELLATIONS, type ConstellationDef } from '@/data/constellations';
import { STAR_CATALOG, bvToRgb } from '@/data/stars';
import {
  degToRad,
  formatDEC,
  formatRA,
  galacticToEquatorial,
} from '@/lib/astro';
import { getBodyPosition } from '@/lib/orbits';
import { useCosmicStore } from '@/store/useCosmicStore';
import type { CelestialNode, ViewMode } from '@/types/cosmic';

const SVG_WIDTH = 860;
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
  { mode: 'deep_space', label: '深空星空图', code: 'ALL-SKY' },
];

const SOLAR_ORBIT_RX: Readonly<Record<string, number>> = {
  mercury: 46,
  venus: 72,
  earth: 106,
  mars: 140,
  jupiter: 184,
  saturn: 218,
  uranus: 248,
  neptune: 274,
};

const SOLAR_ELLIPSE_RATIO = 0.72;

const ALL_SKY_RX = 374;
const ALL_SKY_RY = 206;

const COMPANION_MOON_COUNTS: Readonly<Record<string, number>> = {
  mars: 2,
  jupiter: 4,
  saturn: 4,
  uranus: 2,
  neptune: 2,
};

interface StarDot {
  id: number;
  x: number;
  y: number;
  r: number;
  opacity: number;
  color: string;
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

interface LabelBox {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

function seededRand(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Solar System background: power-law starfield with gentle concentration along the warm diagonal Milky Way band. */
const SOLAR_BG_STARS: readonly StarDot[] = (() => {
  const rand = seededRand(0x501a2026);
  const palette = ['#FEF3C7', '#F8FAFC', '#E2E8F0', '#DBEAFE', '#FDE68A'];
  const stars: StarDot[] = [];
  for (let i = 0; i < 150; i += 1) {
    const alongBand = i < 66;
    let x: number;
    let y: number;
    if (alongBand) {
      const t = rand();
      const spread = (rand() + rand() - 1) * 76;
      x = 40 + t * (SVG_WIDTH - 80) + spread * 0.42;
      y = SVG_HEIGHT - 40 - t * (SVG_HEIGHT - 80) + spread * 0.9;
    } else {
      x = 22 + rand() * (SVG_WIDTH - 44);
      y = 22 + rand() * (SVG_HEIGHT - 44);
    }
    if (x < 12 || x > SVG_WIDTH - 12 || y < 12 || y > SVG_HEIGHT - 12) continue;
    const magRoll = Math.pow(rand(), 2.1);
    stars.push({
      id: i,
      x: Math.round(x * 10) / 10,
      y: Math.round(y * 10) / 10,
      r: Math.round((0.45 + magRoll * 1.25) * 100) / 100,
      opacity: Math.round((0.18 + magRoll * 0.68) * 100) / 100,
      color: palette[Math.floor(rand() * palette.length)],
    });
  }
  return stars;
})();

/** Milky Way extragalactic background: cooler, sparser isotropic field distinct from Solar System. */
const MILKY_WAY_BG_STARS: readonly StarDot[] = (() => {
  const rand = seededRand(0x6a1a4026);
  const palette = ['#DBEAFE', '#E2E8F0', '#BFDBFE', '#F1F5F9', '#CBD5E1'];
  const stars: StarDot[] = [];
  for (let i = 0; i < 110; i += 1) {
    const magRoll = Math.pow(rand(), 2.2);
    stars.push({
      id: i,
      x: Math.round((20 + rand() * (SVG_WIDTH - 40)) * 10) / 10,
      y: Math.round((20 + rand() * (SVG_HEIGHT - 40)) * 10) / 10,
      r: Math.round((0.45 + magRoll * 1.1) * 100) / 100,
      opacity: Math.round((0.15 + magRoll * 0.55) * 100) / 100,
      color: palette[Math.floor(rand() * palette.length)],
    });
  }
  return stars;
})();

/** Deterministic asteroid & Kuiper belt particle dots for Solar System overview. */
const SOLAR_BELT_DOTS: Readonly<{
  main: readonly { x: number; y: number; r: number; o: number }[];
  kuiper: readonly { x: number; y: number; r: number; o: number }[];
}> = (() => {
  const rand = seededRand(0xbe172026);
  const main: Array<{ x: number; y: number; r: number; o: number }> = [];
  for (let i = 0; i < 130; i += 1) {
    const angle = rand() * Math.PI * 2;
    const rx = 156 + rand() * 14;
    const ry = rx * SOLAR_ELLIPSE_RATIO;
    main.push({
      x: Math.round((CENTER_X + rx * Math.cos(angle)) * 10) / 10,
      y: Math.round((CENTER_Y - ry * Math.sin(angle)) * 10) / 10,
      r: Math.round((0.55 + rand() * 0.75) * 100) / 100,
      o: Math.round((0.18 + rand() * 0.34) * 100) / 100,
    });
  }
  const kuiper: Array<{ x: number; y: number; r: number; o: number }> = [];
  for (let i = 0; i < 140; i += 1) {
    const angle = rand() * Math.PI * 2;
    const rx = 290 + rand() * 26;
    const ry = rx * SOLAR_ELLIPSE_RATIO;
    kuiper.push({
      x: Math.round((CENTER_X + rx * Math.cos(angle)) * 10) / 10,
      y: Math.round((CENTER_Y - ry * Math.sin(angle)) * 10) / 10,
      r: Math.round((0.5 + rand() * 0.7) * 100) / 100,
      o: Math.round((0.14 + rand() * 0.28) * 100) / 100,
    });
  }
  return { main, kuiper };
})();

/** 4-arm barred logarithmic spiral curves + sparkling star rivers & globular halo for Milky Way view. */
const GALAXY_STRUCTURE = (() => {
  const armMeta = [
    { nameZh: '盾牌-半人马臂', baseAngle: 0.32, labelT: 0.66 },
    { nameZh: '英仙臂', baseAngle: 0.32 + Math.PI * 0.5, labelT: 0.7 },
    { nameZh: '船底-人马臂', baseAngle: 0.32 + Math.PI, labelT: 0.68 },
    { nameZh: '矩尺-外臂', baseAngle: 0.32 + Math.PI * 1.5, labelT: 0.72 },
  ] as const;

  const armPaths: Array<{
    nameZh: string;
    d: string;
    labelX: number;
    labelY: number;
  }> = [];

  for (const arm of armMeta) {
    const segments: string[] = [];
    let labelX = CENTER_X;
    let labelY = CENTER_Y;
    for (let step = 0; step <= 48; step += 1) {
      const t = step / 48;
      const radius = 22 + Math.pow(t, 1.12) * 244;
      const theta = arm.baseAngle + t * 2.55;
      const x = CENTER_X + radius * Math.cos(theta) * 1.18;
      const y = CENTER_Y + radius * Math.sin(theta) * 0.85;
      segments.push(`${step === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`);
      if (Math.abs(t - arm.labelT) < 0.015) {
        labelX = x;
        labelY = y;
      }
    }
    armPaths.push({
      nameZh: arm.nameZh,
      d: segments.join(' '),
      labelX: Math.round(labelX * 10) / 10,
      labelY: Math.round(labelY * 10) / 10,
    });
  }

  const rand = seededRand(0x4a1a2026);
  const particles: StarDot[] = [];
  for (let i = 0; i < 360; i += 1) {
    const arm = armMeta[i % 4];
    const t = Math.pow(rand(), 0.78);
    const radius = 20 + Math.pow(t, 1.12) * 246;
    const spreadAngle = (rand() + rand() - 1) * (0.34 - t * 0.08);
    const spreadRad = (rand() + rand() - 1) * (18 + t * 24);
    const theta = arm.baseAngle + t * 2.55 + spreadAngle;
    const x = CENTER_X + (radius + spreadRad) * Math.cos(theta) * 1.18;
    const y = CENTER_Y + (radius + spreadRad) * Math.sin(theta) * 0.85;
    const isHII = rand() < 0.08 && t > 0.18;
    const isWarmCore = t < 0.22;
    const color = isHII
      ? '#F472B6'
      : isWarmCore
        ? '#FDE68A'
        : rand() < 0.55
          ? '#93C5FD'
          : '#F8FAFC';

    particles.push({
      id: i,
      x: Math.round(x * 10) / 10,
      y: Math.round(y * 10) / 10,
      r: Math.round((isHII ? 1.35 : 0.45 + Math.pow(rand(), 1.8) * 1.15) * 100) / 100,
      opacity: Math.round((isHII ? 0.55 : 0.22 + (1 - t * 0.45) * 0.52 * rand()) * 100) / 100,
      color,
    });
  }

  // Outer halo globular clusters (matching 3D MilkyWayScene)
  const globulars: Array<{ id: number; x: number; y: number; r: number }> = [];
  for (let i = 0; i < 24; i += 1) {
    const angle = rand() * Math.PI * 2;
    const dist = 120 + rand() * 170;
    globulars.push({
      id: i,
      x: Math.round((CENTER_X + Math.cos(angle) * dist * 1.16) * 10) / 10,
      y: Math.round((CENTER_Y + Math.sin(angle) * dist * 0.84) * 10) / 10,
      r: Math.round((1.2 + rand() * 1.1) * 100) / 100,
    });
  }

  return { armPaths, particles, globulars };
})();

function projectEquatorial(raHours: number, decDeg: number): { x: number; y: number } {
  const decRad = degToRad(decDeg);
  const x = CENTER_X + ((12 - raHours) / 12) * ALL_SKY_RX * Math.cos(decRad);
  const y = CENTER_Y - (decDeg / 90) * ALL_SKY_RY;
  return { x, y };
}

/** Real J2000 bright stars projected inside the all-sky equatorial oval. */
const ALL_SKY_CATALOG_STARS: readonly StarDot[] = (() => {
  const dots: StarDot[] = [];
  for (let i = 0; i < STAR_CATALOG.length; i += 1) {
    const s = STAR_CATALOG[i];
    if (s.mag > 4.55) continue;
    const pt = projectEquatorial(s.ra, s.dec);
    const [r, g, b] = bvToRgb(s.bv);
    const brightNorm = Math.max(0, Math.min(1, (4.8 - s.mag) / 5.8));
    dots.push({
      id: s.id,
      x: Math.round(pt.x * 10) / 10,
      y: Math.round(pt.y * 10) / 10,
      r: Math.round((0.55 + Math.pow(brightNorm, 1.35) * 1.95) * 100) / 100,
      opacity: Math.round((0.26 + brightNorm * 0.68) * 100) / 100,
      color: `rgb(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)})`,
    });
  }
  return dots;
})();

/** Projected J2000 constellation stick lines & soft mist centroids (seam-safe across 0h/24h). */
const ALL_SKY_CONSTELLATIONS = CONSTELLATIONS.map((c) => {
  const segments: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
  for (const [from, to] of c.lines) {
    const p1 = projectEquatorial(from[0], from[1]);
    const p2 = projectEquatorial(to[0], to[1]);
    if (Math.abs(p1.x - p2.x) > 170) continue;
    segments.push({
      x1: Math.round(p1.x * 10) / 10,
      y1: Math.round(p1.y * 10) / 10,
      x2: Math.round(p2.x * 10) / 10,
      y2: Math.round(p2.y * 10) / 10,
    });
  }
  const center = projectEquatorial(c.center[0], c.center[1]);
  return {
    def: c,
    segments,
    cx: Math.round(center.x * 10) / 10,
    cy: Math.round(center.y * 10) / 10,
  };
});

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

const GALACTIC_CORE_EQ = galacticToEquatorial(0, 0);
const GALACTIC_CORE_PT = projectEquatorial(
  GALACTIC_CORE_EQ.raHours,
  GALACTIC_CORE_EQ.decDeg
);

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

function boxesOverlap(a: LabelBox, b: LabelBox): boolean {
  return a.x1 < b.x2 && a.x2 > b.x1 && a.y1 < b.y2 && a.y2 > b.y1;
}

function makeLabelBox(
  x: number,
  y: number,
  dx: number,
  dy: number,
  anchor: 'start' | 'middle' | 'end',
  textLen: number
): LabelBox {
  const width = Math.max(26, textLen * 11 + 6);
  const height = 14;
  const cx = x + dx;
  const cy = y + dy - 4;
  if (anchor === 'start') {
    return { x1: cx - 2, y1: cy - height / 2, x2: cx + width, y2: cy + height / 2 };
  }
  if (anchor === 'end') {
    return { x1: cx - width, y1: cy - height / 2, x2: cx + 2, y2: cy + height / 2 };
  }
  return {
    x1: cx - width / 2,
    y1: cy - height / 2,
    x2: cx + width / 2,
    y2: cy + height / 2,
  };
}

/**
 * Deterministic label de-collision pass so live-synced Solar System planet,
 * satellite, and comet labels never overlap each other or nearby planet dots.
 */
function resolveLabelCollisions(nodes: ProjectedBody[]): ProjectedBody[] {
  const placedBoxes: LabelBox[] = [];
  const candidates: ReadonlyArray<{
    dx: number;
    dy: number;
    anchor: 'start' | 'middle' | 'end';
  }> = [
    { dx: 0, dy: 18, anchor: 'middle' },
    { dx: 0, dy: -13, anchor: 'middle' },
    { dx: 13, dy: 4, anchor: 'start' },
    { dx: -13, dy: 4, anchor: 'end' },
    { dx: 12, dy: -10, anchor: 'start' },
    { dx: -12, dy: -10, anchor: 'end' },
    { dx: 12, dy: 16, anchor: 'start' },
    { dx: -12, dy: 16, anchor: 'end' },
  ];

  return nodes.map((node) => {
    const orderedCandidates = [
      { dx: node.labelDx, dy: node.labelDy, anchor: node.labelAnchor },
      ...candidates,
    ];

    let chosen = orderedCandidates[0];
    let bestScore = Infinity;

    for (const cand of orderedCandidates) {
      const box = makeLabelBox(
        node.x,
        node.y,
        cand.dx,
        cand.dy,
        cand.anchor,
        node.body.nameZh.length
      );

      let penalty = 0;
      if (box.x1 < 10 || box.x2 > SVG_WIDTH - 10 || box.y1 < 18 || box.y2 > SVG_HEIGHT - 12) {
        penalty += 50;
      }
      for (const prev of placedBoxes) {
        if (boxesOverlap(box, prev)) {
          penalty += 20;
        }
      }
      for (const other of nodes) {
        if (other.body.id === node.body.id) continue;
        const dotBox: LabelBox = {
          x1: other.x - 10,
          y1: other.y - 10,
          x2: other.x + 10,
          y2: other.y + 10,
        };
        if (boxesOverlap(box, dotBox)) {
          penalty += 15;
        }
      }

      if (penalty < bestScore) {
        bestScore = penalty;
        chosen = cand;
        if (penalty === 0) break;
      }
    }

    placedBoxes.push(
      makeLabelBox(
        node.x,
        node.y,
        chosen.dx,
        chosen.dy,
        chosen.anchor,
        node.body.nameZh.length
      )
    );

    return {
      ...node,
      labelDx: chosen.dx,
      labelDy: chosen.dy,
      labelAnchor: chosen.anchor,
    };
  });
}

function projectSolarBodies(
  bodies: readonly CelestialNode[],
  simTimeDays: number
): {
  nodes: ProjectedBody[];
  earthPos: { x: number; y: number };
  halleyPos: { x: number; y: number };
  haleBoppPos: { x: number; y: number };
} {
  const earthPos3D = getBodyPosition('earth', simTimeDays);
  const earthAngle = Math.atan2(-earthPos3D[2], earthPos3D[0]);
  const earthRx = SOLAR_ORBIT_RX.earth;
  const earthRy = earthRx * SOLAR_ELLIPSE_RATIO;
  const earthPos = {
    x: CENTER_X + earthRx * Math.cos(earthAngle),
    y: CENTER_Y - earthRy * Math.sin(earthAngle),
  };

  const halleyPos = { x: 196, y: 156 };
  const haleBoppPos = { x: 668, y: 410 };

  const rawNodes: ProjectedBody[] = bodies.map((body) => {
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
      const p3 = getBodyPosition('iss_station', simTimeDays);
      const localAngle = Math.atan2(-(p3[2] - earthPos3D[2]), p3[0] - earthPos3D[0]);
      const x = earthPos.x + 16 * Math.cos(localAngle);
      const y = earthPos.y - 16 * Math.sin(localAngle);
      return {
        body,
        x,
        y,
        labelDx: Math.cos(localAngle) >= 0 ? 10 : -10,
        labelDy: -8,
        labelAnchor: Math.cos(localAngle) >= 0 ? 'start' : 'end',
      };
    }

    if (body.id === 'moon') {
      const p3 = getBodyPosition('moon', simTimeDays);
      const localAngle = Math.atan2(-(p3[2] - earthPos3D[2]), p3[0] - earthPos3D[0]);
      const x = earthPos.x + 28 * Math.cos(localAngle);
      const y = earthPos.y - 28 * Math.sin(localAngle);
      return {
        body,
        x,
        y,
        labelDx: Math.cos(localAngle) >= 0 ? 10 : -10,
        labelDy: Math.sin(localAngle) >= 0 ? -10 : 14,
        labelAnchor: Math.cos(localAngle) >= 0 ? 'start' : 'end',
      };
    }

    if (body.id === 'halley_comet') {
      return {
        body,
        x: halleyPos.x,
        y: halleyPos.y,
        labelDx: -12,
        labelDy: -10,
        labelAnchor: 'end',
      };
    }

    if (body.id === 'hale_bopp') {
      return {
        body,
        x: haleBoppPos.x,
        y: haleBoppPos.y,
        labelDx: 12,
        labelDy: 15,
        labelAnchor: 'start',
      };
    }

    const rx = SOLAR_ORBIT_RX[body.id] ?? 160;
    const ry = rx * SOLAR_ELLIPSE_RATIO;
    const p3 = getBodyPosition(body.id, simTimeDays);
    const angle =
      p3[0] === 0 && p3[2] === 0
        ? (body.orbital?.initialPhaseRad ?? 0)
        : Math.atan2(-p3[2], p3[0]);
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

  return {
    nodes: resolveLabelCollisions(rawNodes),
    earthPos,
    halleyPos,
    haleBoppPos,
  };
}

function projectMilkyWayBodies(bodies: readonly CelestialNode[]): ProjectedBody[] {
  // Omit the macro `milky_way` node itself inside the Milky Way spiral overview to avoid
  // ambiguity with the Solar System anchor and the surrounding galaxy map.
  const rawNodes: ProjectedBody[] = bodies
    .filter((body) => body.id !== 'milky_way')
    .map((body) => {
      if (body.id === 'm87_blackhole') {
        return {
          body,
          x: 742,
          y: 96,
          labelDx: -14,
          labelDy: -12,
          labelAnchor: 'end',
        };
      }

      const [gx, , gz] = body.galactic?.position ?? [0, 0, 0];
      const x = CENTER_X + gx * 4.65;
      const y = CENTER_Y + gz * 3.85;

      return {
        body,
        x,
        y,
        labelDx: 0,
        labelDy: body.id === 'sagittarius_a' ? 23 : 19,
        labelAnchor: 'middle',
      };
    });
  return resolveLabelCollisions(rawNodes);
}

function projectDeepSpaceBodies(bodies: readonly CelestialNode[]): ProjectedBody[] {
  const rawNodes: ProjectedBody[] = bodies.map((body) => {
    const raHours = body.equatorial?.raHours ?? 12;
    const decDeg = body.equatorial?.decDeg ?? 0;
    const exact = projectEquatorial(raHours, decDeg);

    if (body.id === 'milky_way') {
      return {
        body,
        x: exact.x + 36,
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
      labelDx: body.id === 'pleiades' ? 11 : body.id === 'crab_pulsar' ? -11 : 0,
      labelDy: body.id === 'pillars_of_creation' ? -13 : 18,
      labelAnchor:
        body.id === 'pleiades'
          ? 'start'
          : body.id === 'crab_pulsar'
            ? 'end'
            : 'middle',
    };
  });
  return resolveLabelCollisions(rawNodes);
}

function buildCometDualTailPaths(
  comet: { x: number; y: number },
  ionLen: number,
  dustLen: number
): { ionPath: string; dustPath: string } {
  const dx = comet.x - CENTER_X;
  const dy = comet.y - CENTER_Y;
  const mag = Math.hypot(dx, dy) || 1;
  const ux = dx / mag;
  const uy = dy / mag;
  const px = -uy;
  const py = ux;

  // Straight narrow icy-blue ion tail directly anti-solar
  const ionTipX = comet.x + ux * ionLen;
  const ionTipY = comet.y + uy * ionLen;
  const ionPath = `M ${comet.x.toFixed(1)} ${comet.y.toFixed(1)} L ${(ionTipX + px * 4.5).toFixed(1)} ${(ionTipY + py * 4.5).toFixed(1)} L ${(ionTipX - px * 4.5).toFixed(1)} ${(ionTipY - py * 4.5).toFixed(1)} Z`;

  // Broader gently-swept warm-gold dust tail angled ~18° away from ion tail
  const sweepAngle = 0.3;
  const cosA = Math.cos(sweepAngle);
  const sinA = Math.sin(sweepAngle);
  const dux = ux * cosA - uy * sinA;
  const duy = ux * sinA + uy * cosA;
  const dpx = -duy;
  const dpy = dux;
  const dustTipX = comet.x + dux * dustLen;
  const dustTipY = comet.y + duy * dustLen;
  const dustPath = `M ${comet.x.toFixed(1)} ${comet.y.toFixed(1)} L ${(dustTipX + dpx * 8.5).toFixed(1)} ${(dustTipY + dpy * 8.5).toFixed(1)} L ${(dustTipX - dpx * 7.5).toFixed(1)} ${(dustTipY - dpy * 7.5).toFixed(1)} Z`;

  return { ionPath, dustPath };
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

/** Render specialized astronomical vector glyphs for Milky Way & Deep Space wonders. */
function renderCelestialGlyph(
  body: CelestialNode,
  x: number,
  y: number,
  baseRadius: number,
  isLitVisual: boolean,
  isDraftOnly: boolean,
  isHighlighted: boolean
) {
  const strokeColor = isHighlighted
    ? '#FEF3C7'
    : isDraftOnly
      ? '#FDE68A'
      : body.accentColor;

  if (body.category === 'blackhole') {
    return (
      <g>
        {body.id === 'm87_blackhole' ? (
          <g opacity={0.85}>
            <line
              x1={x - 16}
              y1={y - 12}
              x2={x + 16}
              y2={y + 12}
              stroke="#93C5FD"
              strokeWidth={1.6}
              strokeLinecap="round"
            />
            <line
              x1={x - 22}
              y1={y - 16.5}
              x2={x + 22}
              y2={y + 16.5}
              stroke="rgba(147,197,253,0.35)"
              strokeWidth={3.5}
              strokeLinecap="round"
            />
          </g>
        ) : null}
        <ellipse
          cx={x}
          cy={y}
          rx={baseRadius + 5.5}
          ry={baseRadius * 0.56}
          transform={`rotate(-18 ${x} ${y})`}
          fill="none"
          stroke="#FDBA74"
          strokeWidth={1.35}
          opacity={0.82}
        />
        <circle
          cx={x}
          cy={y}
          r={baseRadius + 1.6}
          fill="none"
          stroke="#FDE68A"
          strokeWidth={1.4}
          opacity={0.92}
        />
        <circle
          cx={x}
          cy={y}
          r={baseRadius * 0.72}
          fill="#030408"
          stroke={strokeColor}
          strokeWidth={0.9}
        />
      </g>
    );
  }

  if (body.category === 'pulsar') {
    return (
      <g>
        <circle cx={x} cy={y} r={baseRadius + 4.5} fill={body.themeColor} opacity={0.18} />
        <line
          x1={x - 12}
          y1={y - 8}
          x2={x + 12}
          y2={y + 8}
          stroke="#67E8F9"
          strokeWidth={1.3}
          opacity={0.85}
        />
        <line
          x1={x - 7}
          y1={y + 7}
          x2={x + 7}
          y2={y - 7}
          stroke="#F97316"
          strokeWidth={0.9}
          opacity={0.55}
        />
        <circle
          cx={x}
          cy={y}
          r={3.2}
          fill={isLitVisual ? '#ECFEFF' : 'rgba(10,14,24,0.9)'}
          stroke={strokeColor}
          strokeWidth={1.2}
        />
      </g>
    );
  }

  if (body.category === 'cluster') {
    const clusterPts = [
      [-4, -2.5],
      [0, -4.2],
      [4.2, -1.6],
      [-2.2, 2.5],
      [2.6, 2.8],
      [0.4, -0.4],
      [-5.4, 1.1],
    ];
    return (
      <g>
        <circle
          cx={x}
          cy={y}
          r={baseRadius + 4}
          fill={body.themeColor}
          opacity={isLitVisual ? 0.2 : 0.1}
        />
        <circle
          cx={x}
          cy={y}
          r={baseRadius + 1.5}
          fill="none"
          stroke={strokeColor}
          strokeWidth={0.95}
          strokeDasharray="2 2.5"
          opacity={0.75}
        />
        {clusterPts.map(([ox, oy], idx) => (
          <circle
            key={idx}
            cx={x + ox}
            cy={y + oy}
            r={idx === 5 ? 1.5 : 1.05}
            fill={idx % 2 === 0 ? '#E0F2FE' : '#93C5FD'}
          />
        ))}
      </g>
    );
  }

  if (body.id === 'ring_nebula' || body.id === 'helix_nebula') {
    return (
      <g>
        <ellipse
          cx={x}
          cy={y}
          rx={baseRadius + 3.2}
          ry={baseRadius + 1.6}
          transform={`rotate(-22 ${x} ${y})`}
          fill="none"
          stroke="#FB7185"
          strokeWidth={2.0}
          opacity={isLitVisual ? 0.72 : 0.45}
        />
        <ellipse
          cx={x}
          cy={y}
          rx={baseRadius + 0.6}
          ry={baseRadius - 0.5}
          transform={`rotate(-22 ${x} ${y})`}
          fill="rgba(56,189,248,0.16)"
          stroke="#67E8F9"
          strokeWidth={1.2}
          opacity={0.9}
        />
        <circle cx={x} cy={y} r={1.3} fill="#F8FAFC" />
      </g>
    );
  }

  if (body.category === 'nebula') {
    return (
      <g>
        <ellipse
          cx={x}
          cy={y}
          rx={baseRadius + 6}
          ry={baseRadius + 2.5}
          transform={`rotate(-26 ${x} ${y})`}
          fill={body.themeColor}
          opacity={isLitVisual ? 0.28 : 0.14}
        />
        <circle
          cx={x}
          cy={y}
          r={baseRadius + 1.8}
          fill={body.accentColor}
          opacity={isLitVisual ? 0.22 : 0.1}
        />
        <circle
          cx={x}
          cy={y}
          r={baseRadius * 0.78}
          fill={isLitVisual ? body.themeColor : 'rgba(10,14,24,0.85)'}
          stroke={strokeColor}
          strokeWidth={isHighlighted ? 1.7 : 1.25}
          strokeDasharray={isDraftOnly ? '2 2' : undefined}
        />
      </g>
    );
  }

  // Standard planets, stars, satellites, comets
  return (
    <g>
      {body.id === 'saturn' ? (
        <ellipse
          cx={x}
          cy={y}
          rx={14.5}
          ry={4.4}
          transform={`rotate(-22 ${x} ${y})`}
          fill="none"
          stroke={body.accentColor}
          strokeWidth={1.45}
          opacity={0.88}
        />
      ) : null}

      {body.id === 'uranus' ? (
        <ellipse
          cx={x}
          cy={y}
          rx={10.5}
          ry={3.1}
          transform={`rotate(62 ${x} ${y})`}
          fill="none"
          stroke="#BAE6FD"
          strokeWidth={0.95}
          opacity={0.7}
        />
      ) : null}

      {isLitVisual ? (
        <circle
          cx={x}
          cy={y}
          r={baseRadius + 3.2}
          fill={body.themeColor}
          opacity={0.22}
        />
      ) : null}

      <circle
        cx={x}
        cy={y}
        r={baseRadius}
        fill={
          isLitVisual || body.id === 'sun'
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
        strokeWidth={isHighlighted ? 1.75 : isLitVisual ? 1.2 : 1.35}
        strokeDasharray={isDraftOnly ? '2 2' : undefined}
      />
    </g>
  );
}

export interface VectorStarMapProps {
  activeView: ViewMode;
  currentSceneView: ViewMode;
  onChangeView: (view: ViewMode) => void;
  hoveredBodyId: string | null;
  selectedBodyId: string | null;
  matchedBodyIds: ReadonlySet<string>;
  bodyCountMap: ReadonlyMap<string, { published: number; draft: number }>;
  contentModeEnabled?: boolean;
  reducedMotion: boolean;
  onHoverBody: (bodyId: string | null) => void;
  onSelectBody: (body: CelestialNode, targetView: ViewMode) => void;
  onWarpToScale?: (targetView: ViewMode) => void;
  onSelectConstellation?: (constellation: ConstellationDef) => void;
}

export function VectorStarMap({
  activeView,
  currentSceneView,
  onChangeView,
  hoveredBodyId,
  selectedBodyId,
  matchedBodyIds,
  bodyCountMap,
  contentModeEnabled = false,
  reducedMotion,
  onHoverBody,
  onSelectBody,
  onWarpToScale,
  onSelectConstellation,
}: VectorStarMapProps) {
  // Quantize simulationTime to ~1s buckets (12 simDays/s default) so live solar phases stay synced without 60fps SVG thrash
  const simTimeBucket = useCosmicStore(
    (s) => Math.floor(s.simulationTime / 12) * 12
  );
  const [hoveredConstellation, setHoveredConstellation] =
    useState<ConstellationDef | null>(null);

  const viewBodies = useMemo(() => getCelestialsByView(activeView), [activeView]);

  const solarProjection = useMemo(
    () =>
      activeView === 'solar'
        ? projectSolarBodies(viewBodies, simTimeBucket)
        : {
            nodes: [] as ProjectedBody[],
            earthPos: { x: CENTER_X, y: CENTER_Y },
            halleyPos: { x: 196, y: 156 },
            haleBoppPos: { x: 668, y: 410 },
          },
    [activeView, viewBodies, simTimeBucket]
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

  const focusedProfile = useMemo(
    () => (focusedBody ? getCelestialAstronomyProfile(focusedBody) : null),
    [focusedBody]
  );

  const focusedCounts = focusedBody ? bodyCountMap.get(focusedBody.id) : undefined;
  const focusedInOtherView =
    focusedBody !== undefined &&
    focusedBody.viewMode !== activeView &&
    !(focusedBody.secondaryViews?.includes(activeView) ?? false);

  const solarAnchorX = CENTER_X + SOLAR_SYSTEM_GALACTIC_ANCHOR[0] * 4.65;
  const solarAnchorY = CENTER_Y + SOLAR_SYSTEM_GALACTIC_ANCHOR[2] * 3.85;

  const halleyTails = useMemo(
    () => buildCometDualTailPaths(solarProjection.halleyPos, 54, 42),
    [solarProjection.halleyPos]
  );
  const haleBoppTails = useMemo(
    () => buildCometDualTailPaths(solarProjection.haleBoppPos, 60, 48),
    [solarProjection.haleBoppPos]
  );

  const sectionBgClass =
    activeView === 'solar'
      ? 'bg-[radial-gradient(ellipse_at_center,rgba(26,20,14,0.42)_0%,rgba(4,6,12,0.92)_74%)]'
      : activeView === 'milky_way'
        ? 'bg-[radial-gradient(ellipse_at_center,rgba(18,28,48,0.42)_0%,rgba(4,7,14,0.92)_74%)]'
        : 'bg-[radial-gradient(ellipse_at_center,rgba(16,20,34,0.48)_0%,rgba(4,6,12,0.94)_74%)]';

  return (
    <section
      aria-label="2D 矢量交互星图"
      className={`relative flex h-full min-h-0 flex-col ${sectionBgClass}`}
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

        {/* Context-Aware Legend */}
        {contentModeEnabled ? (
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
        ) : (
          <div className="hidden items-center gap-3 font-mono text-[10px] tracking-[0.12em] text-slate-400 sm:flex">
            {activeView === 'solar' ? (
              <>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-amber-300/90" />
                  实时黄道相位
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-1.5 w-3 rounded-full bg-gradient-to-r from-cyan-300 to-amber-300" />
                  双色彗尾
                </span>
              </>
            ) : activeView === 'milky_way' ? (
              <>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full border border-cyan-300 bg-cyan-300/30" />
                  太阳系锚点
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-amber-300 shadow-[0_0_6px_rgba(251,191,36,0.8)]" />
                  银心人马座 A*
                </span>
              </>
            ) : (
              <>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full border border-amber-300 bg-amber-300/30" />
                  银河系中心
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-0.5 w-3 bg-slate-300/60" />
                  20 古典星座
                </span>
              </>
            )}
          </div>
        )}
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
            {/* Soft Gaussian blur filters for velvety nebular bands & spiral arms */}
            <filter id="starmap-soft-blur" x="-30%" y="-30%" width="160%" height="160%">
              <feGaussianBlur stdDeviation="10" />
            </filter>
            <filter id="starmap-band-blur" x="-30%" y="-30%" width="160%" height="160%">
              <feGaussianBlur stdDeviation="22" />
            </filter>

            {/* Solar System warm-golden diagonal Milky Way dust band (subtle, restrained glow) */}
            <linearGradient
              id="starmap-solar-mw-band"
              x1="0%"
              y1="0%"
              x2="100%"
              y2="100%"
            >
              <stop offset="0%" stopColor="#78350F" stopOpacity="0" />
              <stop offset="30%" stopColor="#B45309" stopOpacity="0.028" />
              <stop offset="50%" stopColor="#FDE68A" stopOpacity="0.068" />
              <stop offset="70%" stopColor="#B45309" stopOpacity="0.028" />
              <stop offset="100%" stopColor="#78350F" stopOpacity="0" />
            </linearGradient>

            {/* Restrained Solar Corona Glow */}
            <radialGradient id="starmap-sun-glow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#FFF7D6" stopOpacity="0.96" />
              <stop offset="28%" stopColor="#FDBA74" stopOpacity="0.52" />
              <stop offset="62%" stopColor="#F59E0B" stopOpacity="0.16" />
              <stop offset="100%" stopColor="#F59E0B" stopOpacity="0" />
            </radialGradient>

            {/* Dual-color Comet Tail Gradients */}
            <linearGradient id="starmap-comet-ion" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#67E8F9" stopOpacity="0.72" />
              <stop offset="100%" stopColor="#38BDF8" stopOpacity="0" />
            </linearGradient>
            <linearGradient id="starmap-comet-dust" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#FDE68A" stopOpacity="0.58" />
              <stop offset="100%" stopColor="#F59E0B" stopOpacity="0" />
            </linearGradient>

            {/* Milky Way Warm-Gold Nuclear Bulge */}
            <radialGradient id="starmap-galaxy-core" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#FEF3C7" stopOpacity="0.72" />
              <stop offset="26%" stopColor="#F59E0B" stopOpacity="0.34" />
              <stop offset="58%" stopColor="#60A5FA" stopOpacity="0.12" />
              <stop offset="100%" stopColor="#0F172A" stopOpacity="0" />
            </radialGradient>

            {/* Deep Space Soft Silver-Grey Constellation Mist */}
            <radialGradient id="starmap-constellation-mist" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#CBD5E1" stopOpacity="0.12" />
              <stop offset="60%" stopColor="#94A3B8" stopOpacity="0.04" />
              <stop offset="100%" stopColor="#94A3B8" stopOpacity="0" />
            </radialGradient>

            {/* Deep Space Warm Bronze-Gold Galactic Core Glow */}
            <radialGradient id="starmap-allsky-core" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#FDE68A" stopOpacity="0.38" />
              <stop offset="45%" stopColor="#D97706" stopOpacity="0.14" />
              <stop offset="100%" stopColor="#D97706" stopOpacity="0" />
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

          {/* VIEW 1: SOLAR SYSTEM ORBITS */}
          {activeView === 'solar' ? (
            <g pointerEvents="none">
              {/* Feathered Diagonal Warm-Golden Milky Way Dust Band */}
              <g filter="url(#starmap-band-blur)">
                <line
                  x1={-40}
                  y1={SVG_HEIGHT + 10}
                  x2={SVG_WIDTH + 40}
                  y2={-10}
                  stroke="url(#starmap-solar-mw-band)"
                  strokeWidth={170}
                  strokeLinecap="round"
                />
                <line
                  x1={-20}
                  y1={SVG_HEIGHT - 10}
                  x2={SVG_WIDTH + 20}
                  y2={10}
                  stroke="rgba(253,230,138,0.03)"
                  strokeWidth={56}
                  strokeLinecap="round"
                />
              </g>

              {/* Power-law Solar Starfield */}
              {SOLAR_BG_STARS.map((star) => (
                <circle
                  key={star.id}
                  cx={star.x}
                  cy={star.y}
                  r={star.r}
                  fill={star.color}
                  opacity={star.opacity}
                />
              ))}

              {/* Ecliptic Crosshair Reticle */}
              <line
                x1={CENTER_X - 332}
                y1={CENTER_Y}
                x2={CENTER_X + 332}
                y2={CENTER_Y}
                stroke="rgba(148,163,184,0.1)"
                strokeDasharray="3 6"
              />
              <line
                x1={CENTER_X}
                y1={CENTER_Y - 236}
                x2={CENTER_X}
                y2={CENTER_Y + 236}
                stroke="rgba(148,163,184,0.1)"
                strokeDasharray="3 6"
              />

              {/* Outer Kuiper Belt Stippled Band */}
              <ellipse
                cx={CENTER_X}
                cy={CENTER_Y}
                rx={303}
                ry={303 * SOLAR_ELLIPSE_RATIO}
                fill="none"
                stroke="rgba(148,197,255,0.06)"
                strokeWidth={22}
              />
              {SOLAR_BELT_DOTS.kuiper.map((d, idx) => (
                <circle
                  key={`k-${idx}`}
                  cx={d.x}
                  cy={d.y}
                  r={d.r}
                  fill="#93C5FD"
                  opacity={d.o}
                />
              ))}

              {/* Main Asteroid Belt between Mars & Jupiter */}
              <ellipse
                cx={CENTER_X}
                cy={CENTER_Y}
                rx={163}
                ry={163 * SOLAR_ELLIPSE_RATIO}
                fill="none"
                stroke="rgba(226,232,240,0.05)"
                strokeWidth={13}
              />
              {SOLAR_BELT_DOTS.main.map((d, idx) => (
                <circle
                  key={`m-${idx}`}
                  cx={d.x}
                  cy={d.y}
                  r={d.r}
                  fill="#CBD5E1"
                  opacity={d.o}
                />
              ))}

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
                      ? 'rgba(125,211,252,0.34)'
                      : 'rgba(148,163,184,0.17)'
                  }
                  strokeWidth={planetId === 'earth' ? 1.15 : 0.85}
                />
              ))}

              {/* Local Earth Satellite Rings (ISS & Moon) */}
              <circle
                cx={solarProjection.earthPos.x}
                cy={solarProjection.earthPos.y}
                r={16}
                fill="none"
                stroke="rgba(52,211,153,0.28)"
                strokeWidth={0.75}
                strokeDasharray="1.5 2.5"
              />
              <circle
                cx={solarProjection.earthPos.x}
                cy={solarProjection.earthPos.y}
                r={28}
                fill="none"
                stroke="rgba(148,163,184,0.3)"
                strokeWidth={0.8}
                strokeDasharray="2 3"
              />

              {/* Companion Natural Moon Micro-Dots on Mars, Jupiter, Saturn, Uranus, Neptune */}
              {solarProjection.nodes.map((node) => {
                const moonCount = COMPANION_MOON_COUNTS[node.body.id];
                if (!moonCount) return null;
                return (
                  <g key={`moons-${node.body.id}`} opacity={0.68}>
                    {Array.from({ length: moonCount }, (_, mIdx) => {
                      const angle =
                        (mIdx / moonCount) * Math.PI * 2 +
                        simTimeBucket * 0.04 * (mIdx + 1) +
                        0.45;
                      const orbitR =
                        (node.body.id === 'jupiter' || node.body.id === 'saturn'
                          ? 12.5
                          : 9.5) +
                        mIdx * 2.1;
                      const mx = node.x + Math.cos(angle) * orbitR;
                      const my = node.y + Math.sin(angle) * orbitR * 0.72;
                      return (
                        <circle
                          key={mIdx}
                          cx={mx}
                          cy={my}
                          r={1.05}
                          fill="#CBD5E1"
                        />
                      );
                    })}
                  </g>
                );
              })}

              {/* High-Eccentricity Comet Trajectories */}
              <ellipse
                cx={318}
                cy={224}
                rx={178}
                ry={64}
                transform="rotate(-24 318 224)"
                fill="none"
                stroke="rgba(103,232,249,0.22)"
                strokeWidth={0.9}
                strokeDasharray="4 4"
              />
              <ellipse
                cx={534}
                cy={338}
                rx={208}
                ry={74}
                transform="rotate(24 534 338)"
                fill="none"
                stroke="rgba(252,211,77,0.2)"
                strokeWidth={0.9}
                strokeDasharray="4 4"
              />

              {/* Dual-Color Anti-Solar Comet Tails (Blue Ion + Gold Dust) */}
              <path d={halleyTails.dustPath} fill="#FDE68A" opacity={0.3} />
              <path d={halleyTails.ionPath} fill="#67E8F9" opacity={0.48} />
              <path d={haleBoppTails.dustPath} fill="#FDE68A" opacity={0.34} />
              <path d={haleBoppTails.ionPath} fill="#67E8F9" opacity={0.44} />

              {/* Restrained Solar Corona Glow */}
              <circle
                cx={CENTER_X}
                cy={CENTER_Y}
                r={40}
                fill="url(#starmap-sun-glow)"
              />

              {/* Ecliptic & Belt Labels */}
              <text
                x={34}
                y={32}
                textAnchor="start"
                className="fill-slate-400/80 font-mono text-[9px] tracking-[0.2em]"
              >
                SOLAR SYSTEM ECLIPTIC // LIVE ORBITAL PHASE SCHEMATIC
              </text>
              <text
                x={CENTER_X + 240}
                y={CENTER_Y + 188}
                textAnchor="middle"
                className="fill-sky-300/45 font-mono text-[8px] tracking-[0.18em]"
              >
                KUIPER BELT (30–50 AU)
              </text>
              <text
                x={CENTER_X - 138}
                y={CENTER_Y + 96}
                textAnchor="middle"
                className="fill-slate-400/50 font-mono text-[7.5px] tracking-[0.16em]"
              >
                MAIN BELT
              </text>
            </g>
          ) : null}

          {/* VIEW 2: MILKY WAY SPIRAL ARMS */}
          {activeView === 'milky_way' ? (
            <g>
              <g pointerEvents="none">
                {/* Cool Extragalactic Starfield */}
                {MILKY_WAY_BG_STARS.map((star) => (
                  <circle
                    key={star.id}
                    cx={star.x}
                    cy={star.y}
                    r={star.r}
                    fill={star.color}
                    opacity={star.opacity}
                  />
                ))}

                {/* Concentric Galactocentric Distance Rings */}
                {[88, 168, 248].map((r, idx) => (
                  <g key={r}>
                    <ellipse
                      cx={CENTER_X}
                      cy={CENTER_Y}
                      rx={r * 1.16}
                      ry={r * 0.84}
                      fill="none"
                      stroke="rgba(148,163,184,0.13)"
                      strokeDasharray="3 5"
                    />
                    <text
                      x={CENTER_X + r * 1.16 - 6}
                      y={CENTER_Y - 6}
                      textAnchor="end"
                      className="fill-slate-500/85 font-mono text-[8px]"
                    >
                      {idx === 0 ? '15 kly' : idx === 1 ? '30 kly' : '50 kly'}
                    </text>
                  </g>
                ))}

                {/* Halo Globular Clusters */}
                {GALAXY_STRUCTURE.globulars.map((g) => (
                  <g key={`gc-${g.id}`} opacity={0.42}>
                    <circle cx={g.x} cy={g.y} r={g.r * 2.2} fill="#FDE68A" opacity={0.18} />
                    <circle cx={g.x} cy={g.y} r={g.r * 0.65} fill="#FEF3C7" />
                  </g>
                ))}

                {/* Warm-Gold Galactic Core Glow & Bar */}
                <ellipse
                  cx={CENTER_X}
                  cy={CENTER_Y}
                  rx={144}
                  ry={98}
                  fill="url(#starmap-galaxy-core)"
                />
                <ellipse
                  cx={CENTER_X}
                  cy={CENTER_Y}
                  rx={54}
                  ry={18}
                  transform={`rotate(-26 ${CENTER_X} ${CENTER_Y})`}
                  fill="rgba(253,230,138,0.22)"
                />

                {/* 4 Barred Logarithmic Spiral Arms + Star River Particles */}
                <g filter="url(#starmap-soft-blur)">
                  {GALAXY_STRUCTURE.armPaths.map((arm, idx) => (
                    <path
                      key={`glow-${idx}`}
                      d={arm.d}
                      fill="none"
                      stroke="rgba(147,197,253,0.22)"
                      strokeWidth={28}
                      strokeLinecap="round"
                    />
                  ))}
                </g>
                {GALAXY_STRUCTURE.armPaths.map((arm, idx) => (
                  <g key={idx}>
                    <path
                      d={arm.d}
                      fill="none"
                      stroke="rgba(226,232,240,0.14)"
                      strokeWidth={1.0}
                      strokeDasharray="3 6"
                    />
                    <text
                      x={arm.labelX}
                      y={arm.labelY}
                      textAnchor="middle"
                      className="fill-sky-200/45 font-mono text-[8.5px] tracking-[0.14em]"
                    >
                      {arm.nameZh}
                    </text>
                  </g>
                ))}

                {GALAXY_STRUCTURE.particles.map((pt) => (
                  <circle
                    key={`gp-${pt.id}`}
                    cx={pt.x}
                    cy={pt.y}
                    r={pt.r}
                    fill={pt.color}
                    opacity={pt.opacity}
                  />
                ))}

                {/* Extragalactic Sector Callout for M87* */}
                <path
                  d="M 672 52 L 818 52 L 818 148"
                  fill="none"
                  stroke="rgba(251,146,60,0.34)"
                  strokeDasharray="3 4"
                />
                <text
                  x={812}
                  y={45}
                  textAnchor="end"
                  className="fill-orange-300/75 font-mono text-[8px] tracking-[0.16em]"
                >
                  EXTRAGALACTIC // VIRGO CLUSTER (53.5 Mly)
                </text>

                <text
                  x={34}
                  y={32}
                  textAnchor="start"
                  className="fill-slate-400/80 font-mono text-[9px] tracking-[0.2em]"
                >
                  MILKY WAY BARRED SPIRAL // LOG-LAYERED GALACTIC MAP
                </text>
              </g>

              {/* Interactive Cyan Pulsing Reticle: Solar System Anchor on Orion Spur */}
              <g
                role="button"
                tabIndex={0}
                aria-label="太阳系锚点 (26.7 kly) — 点击跃迁进入太阳系 3D"
                onClick={() => onWarpToScale?.('solar')}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onWarpToScale?.('solar');
                  }
                }}
                className="cursor-pointer outline-none"
              >
                <circle cx={solarAnchorX} cy={solarAnchorY} r={18} fill="transparent" />
                {!reducedMotion ? (
                  <circle
                    cx={solarAnchorX}
                    cy={solarAnchorY}
                    r={6}
                    fill="none"
                    stroke="#22D3EE"
                    strokeWidth={1.3}
                  >
                    <animate
                      attributeName="r"
                      from="5"
                      to="17"
                      dur="2.2s"
                      repeatCount="indefinite"
                    />
                    <animate
                      attributeName="opacity"
                      from="0.85"
                      to="0"
                      dur="2.2s"
                      repeatCount="indefinite"
                    />
                  </circle>
                ) : null}
                <circle
                  cx={solarAnchorX}
                  cy={solarAnchorY}
                  r={6.5}
                  fill="none"
                  stroke="#67E8F9"
                  strokeWidth={1.2}
                />
                <line
                  x1={solarAnchorX - 10}
                  y1={solarAnchorY}
                  x2={solarAnchorX - 5}
                  y2={solarAnchorY}
                  stroke="#67E8F9"
                  strokeWidth={1.1}
                />
                <line
                  x1={solarAnchorX + 5}
                  y1={solarAnchorY}
                  x2={solarAnchorX + 10}
                  y2={solarAnchorY}
                  stroke="#67E8F9"
                  strokeWidth={1.1}
                />
                <line
                  x1={solarAnchorX}
                  y1={solarAnchorY - 10}
                  x2={solarAnchorX}
                  y2={solarAnchorY - 5}
                  stroke="#67E8F9"
                  strokeWidth={1.1}
                />
                <line
                  x1={solarAnchorX}
                  y1={solarAnchorY + 5}
                  x2={solarAnchorX}
                  y2={solarAnchorY + 10}
                  stroke="#67E8F9"
                  strokeWidth={1.1}
                />
                <circle cx={solarAnchorX} cy={solarAnchorY} r={2.2} fill="#A5F3FC" />
                <text
                  x={solarAnchorX - 13}
                  y={solarAnchorY + 3}
                  textAnchor="end"
                  className="fill-cyan-200 font-mono text-[9px] tracking-[0.12em]"
                >
                  太阳系 · SOL (26.7 kly)
                </text>
              </g>
            </g>
          ) : null}

          {/* VIEW 3: DEEP SPACE ALL-SKY EQUATORIAL PROJECTION */}
          {activeView === 'deep_space' ? (
            <g>
              <g pointerEvents="none">
                {/* All-Sky Oval Boundary */}
                <ellipse
                  cx={CENTER_X}
                  cy={CENTER_Y}
                  rx={ALL_SKY_RX}
                  ry={ALL_SKY_RY}
                  fill="rgba(6,10,20,0.68)"
                  stroke="rgba(148,163,184,0.34)"
                  strokeWidth={1.1}
                />

                {/* Warm Golden-Bronze Luminous Milky Way Band & Galactic Core Glow */}
                <g clipPath="url(#starmap-allsky-clip)">
                  <g filter="url(#starmap-soft-blur)">
                    {GALACTIC_PLANE_PATHS.map((d, idx) => (
                      <g key={`mw-glow-${idx}`}>
                        <path
                          d={d}
                          fill="none"
                          stroke="rgba(217,119,6,0.22)"
                          strokeWidth={42}
                          strokeLinecap="round"
                        />
                        <path
                          d={d}
                          fill="none"
                          stroke="rgba(253,230,138,0.18)"
                          strokeWidth={16}
                          strokeLinecap="round"
                        />
                      </g>
                    ))}
                  </g>
                  {GALACTIC_PLANE_PATHS.map((d, idx) => (
                    <path
                      key={`mw-axis-${idx}`}
                      d={d}
                      fill="none"
                      stroke="rgba(253,230,138,0.24)"
                      strokeWidth={0.85}
                      strokeDasharray="4 5"
                    />
                  ))}
                  <circle
                    cx={GALACTIC_CORE_PT.x}
                    cy={GALACTIC_CORE_PT.y}
                    r={62}
                    fill="url(#starmap-allsky-core)"
                  />

                  {/* DEC Parallels */}
                  {DEC_PARALLEL_LINES.map((line) => (
                    <line
                      key={line.dec}
                      x1={line.x1}
                      y1={line.y}
                      x2={line.x2}
                      y2={line.y}
                      stroke={
                        line.dec === 0
                          ? 'rgba(125,211,252,0.24)'
                          : 'rgba(148,163,184,0.12)'
                      }
                      strokeDasharray={line.dec === 0 ? undefined : '3 5'}
                    />
                  ))}

                  {/* RA Meridians */}
                  {RA_MERIDIAN_PATHS.map((meridian) => (
                    <path
                      key={meridian.hours}
                      d={meridian.d}
                      fill="none"
                      stroke="rgba(148,163,184,0.12)"
                      strokeDasharray="2 5"
                    />
                  ))}

                  {/* Authentic J2000 Bright Starfield (B-V spectral colors) */}
                  {ALL_SKY_CATALOG_STARS.map((star) => (
                    <circle
                      key={star.id}
                      cx={star.x}
                      cy={star.y}
                      r={star.r}
                      fill={star.color}
                      opacity={star.opacity}
                    />
                  ))}

                  {/* 20 Classical Constellations: Subtle Silver-Grey Mist + Ultra-Fine Stick Lines */}
                  {ALL_SKY_CONSTELLATIONS.map((c) => {
                    const isConHover = hoveredConstellation?.id === c.def.id;
                    return (
                      <g key={c.def.id}>
                        <circle
                          cx={c.cx}
                          cy={c.cy}
                          r={isConHover ? 34 : 26}
                          fill="url(#starmap-constellation-mist)"
                          opacity={isConHover ? 1.5 : 0.85}
                        />
                        {c.segments.map((seg, sIdx) => (
                          <line
                            key={sIdx}
                            x1={seg.x1}
                            y1={seg.y1}
                            x2={seg.x2}
                            y2={seg.y2}
                            stroke={
                              isConHover
                                ? 'rgba(226,232,240,0.68)'
                                : 'rgba(203,213,225,0.28)'
                            }
                            strokeWidth={isConHover ? 1.15 : 0.72}
                          />
                        ))}
                      </g>
                    );
                  })}
                </g>

                {/* DEC & RA Axis Labels */}
                {DEC_PARALLEL_LINES.map((line) => (
                  <text
                    key={`dec-lbl-${line.dec}`}
                    x={line.x1 - 8}
                    y={line.y + 3}
                    textAnchor="end"
                    className="fill-slate-500 font-mono text-[8px]"
                  >
                    {line.dec > 0 ? `+${line.dec}°` : `${line.dec}°`}
                  </text>
                ))}
                {RA_MERIDIAN_PATHS.map((meridian) =>
                  meridian.hours > 0 && meridian.hours < 24 ? (
                    <text
                      key={`ra-lbl-${meridian.hours}`}
                      x={meridian.labelX}
                      y={CENTER_Y + ALL_SKY_RY + 16}
                      textAnchor="middle"
                      className="fill-slate-500 font-mono text-[8px]"
                    >
                      {meridian.hours}h
                    </text>
                  ) : null
                )}

                <text
                  x={34}
                  y={32}
                  textAnchor="start"
                  className="fill-slate-400/85 font-mono text-[9px] tracking-[0.2em]"
                >
                  J2000 ALL-SKY EQUATORIAL ATLAS // 20 CONSTELLATIONS &amp; GALACTIC BAND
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

              {/* Clickable Classical Constellation Labels */}
              <g>
                {ALL_SKY_CONSTELLATIONS.map((c) => {
                  const isConHover = hoveredConstellation?.id === c.def.id;
                  return (
                    <g
                      key={`clbl-${c.def.id}`}
                      role="button"
                      tabIndex={0}
                      aria-label={`转向 ${c.def.nameZh} (${c.def.nameEn})`}
                      onClick={() => onSelectConstellation?.(c.def)}
                      onMouseEnter={() => setHoveredConstellation(c.def)}
                      onMouseLeave={() => setHoveredConstellation(null)}
                      onFocus={() => setHoveredConstellation(c.def)}
                      onBlur={() => setHoveredConstellation(null)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onSelectConstellation?.(c.def);
                        }
                      }}
                      className="cursor-pointer outline-none"
                    >
                      <circle cx={c.cx} cy={c.cy} r={14} fill="transparent" />
                      <text
                        x={c.cx}
                        y={c.cy + 3}
                        textAnchor="middle"
                        className={`transition-colors ${
                          isConHover
                            ? 'fill-stone-100 text-[9.5px] font-medium'
                            : 'fill-slate-400/65 text-[8px]'
                        }`}
                      >
                        {c.def.nameZh}
                      </text>
                    </g>
                  );
                })}
              </g>

              {/* Interactive Amber Pulsing Reticle: Galactic Core along the Galactic Plane */}
              <g
                role="button"
                tabIndex={0}
                aria-label="银河系中心 — 点击跃迁至银河系 3D"
                onClick={() => onWarpToScale?.('milky_way')}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onWarpToScale?.('milky_way');
                  }
                }}
                className="cursor-pointer outline-none"
              >
                <circle
                  cx={GALACTIC_CORE_PT.x}
                  cy={GALACTIC_CORE_PT.y}
                  r={18}
                  fill="transparent"
                />
                {!reducedMotion ? (
                  <circle
                    cx={GALACTIC_CORE_PT.x}
                    cy={GALACTIC_CORE_PT.y}
                    r={6}
                    fill="none"
                    stroke="#FBBF24"
                    strokeWidth={1.3}
                  >
                    <animate
                      attributeName="r"
                      from="6"
                      to="20"
                      dur="2.4s"
                      repeatCount="indefinite"
                    />
                    <animate
                      attributeName="opacity"
                      from="0.85"
                      to="0"
                      dur="2.4s"
                      repeatCount="indefinite"
                    />
                  </circle>
                ) : null}
                <circle
                  cx={GALACTIC_CORE_PT.x}
                  cy={GALACTIC_CORE_PT.y}
                  r={7.5}
                  fill="none"
                  stroke="#FCD34D"
                  strokeWidth={1.25}
                />
                <line
                  x1={GALACTIC_CORE_PT.x - 11}
                  y1={GALACTIC_CORE_PT.y}
                  x2={GALACTIC_CORE_PT.x - 5.5}
                  y2={GALACTIC_CORE_PT.y}
                  stroke="#FCD34D"
                  strokeWidth={1.15}
                />
                <line
                  x1={GALACTIC_CORE_PT.x + 5.5}
                  y1={GALACTIC_CORE_PT.y}
                  x2={GALACTIC_CORE_PT.x + 11}
                  y2={GALACTIC_CORE_PT.y}
                  stroke="#FCD34D"
                  strokeWidth={1.15}
                />
                <line
                  x1={GALACTIC_CORE_PT.x}
                  y1={GALACTIC_CORE_PT.y - 11}
                  x2={GALACTIC_CORE_PT.x}
                  y2={GALACTIC_CORE_PT.y - 5.5}
                  stroke="#FCD34D"
                  strokeWidth={1.15}
                />
                <line
                  x1={GALACTIC_CORE_PT.x}
                  y1={GALACTIC_CORE_PT.y + 5.5}
                  x2={GALACTIC_CORE_PT.x}
                  y2={GALACTIC_CORE_PT.y + 11}
                  stroke="#FCD34D"
                  strokeWidth={1.15}
                />
                <text
                  x={GALACTIC_CORE_PT.x - 16}
                  y={GALACTIC_CORE_PT.y + 4}
                  textAnchor="end"
                  className="fill-amber-200 font-mono text-[8.5px] tracking-[0.12em]"
                >
                  银河系中心
                </text>
              </g>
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
              const isDraftOnly = contentModeEnabled && !isLit && draftCount > 0;
              const isLitVisual = !contentModeEnabled || isLit;
              const isHovered = hoveredBodyId === body.id;
              const isSelected = selectedBodyId === body.id;
              const isMatched = contentModeEnabled && matchedBodyIds.has(body.id);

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

                  {/* Specialized Astronomical Glyph */}
                  {renderCelestialGlyph(
                    body,
                    x,
                    y,
                    baseRadius,
                    isLitVisual,
                    isDraftOnly,
                    isHighlighted
                  )}

                  {/* Crisp Label */}
                  <text
                    x={x + labelDx}
                    y={y + labelDy}
                    textAnchor={labelAnchor}
                    className={`pointer-events-none transition-colors ${
                      isHighlighted
                        ? 'fill-amber-100 text-[11px] font-medium'
                        : isLitVisual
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
              ·{' '}
              {contentModeEnabled
                ? focusedBody.subtitleZh
                : (focusedProfile?.astronomySubtitleZh ??
                  focusedBody.physical.spectralOrClass)}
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
        ) : hoveredConstellation ? (
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-medium text-slate-100">
              {hoveredConstellation.nameZh}
            </span>
            <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-slate-400">
              {hoveredConstellation.nameEn} ({hoveredConstellation.id.toUpperCase()})
            </span>
            <span className="font-mono text-[10px] text-sky-300/80">
              RA {formatRA(hoveredConstellation.center[0])} · DEC{' '}
              {formatDEC(hoveredConstellation.center[1])}
            </span>
          </div>
        ) : (
          <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-slate-400">
            HOVER NODE TO INSPECT TELEMETRY · CLICK TO ENGAGE WARP
          </div>
        )}

        <div className="shrink-0 font-mono text-[10px] tracking-[0.14em] text-slate-400">
          {focusedBody ? (
            contentModeEnabled ? (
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
              <span className="text-sky-200/85">
                {focusedBody.physical.spectralOrClass}
              </span>
            )
          ) : hoveredConstellation ? (
            <span className="text-amber-200/85">CLICK TO SLEW TELESCOPE</span>
          ) : (
            <span>
              {activeView === 'deep_space'
                ? `${CONSTELLATIONS.length} CONSTELLATIONS · ${projectedNodes.length} DSO`
                : `${projectedNodes.length} BODIES IN SECTOR`}
            </span>
          )}
        </div>
      </div>
    </section>
  );
}

export default VectorStarMap;
