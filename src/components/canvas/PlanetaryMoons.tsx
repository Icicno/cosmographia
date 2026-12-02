'use client';

import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { getCelestialById } from '@/data/celestialCatalog';
import { degToRad } from '@/lib/astro';
import { DEFAULT_SIM_TIME_SCALE, getBodyPosition } from '@/lib/orbits';
import { usePerformanceTier } from '@/hooks/usePerformanceTier';
import { useCosmicStore } from '@/store/useCosmicStore';

type MoonStyle = 'cratered' | 'volcanic' | 'icy' | 'haze' | 'two_tone' | 'nitrogen';

interface CompanionMoonSpec {
  id: string;
  parentId: 'mars' | 'jupiter' | 'saturn' | 'uranus' | 'neptune';
  nameEn: string;
  nameZh: string;
  radius: number;
  orbitRadius: number;
  /** Real sidereal orbital period in Earth days (negative = retrograde). */
  realOrbitalPeriodDays: number;
  initialPhase: number;
  /** Orbital inclination relative to parent planet's equatorial plane (degrees). */
  inclinationDeg: number;
  /** Longitude of ascending node Ω (degrees) so inclined moons tilt in distinct 3D azimuths. */
  ascendingNodeDeg: number;
  baseColor: string;
  accentColor: string;
  style: MoonStyle;
  /** Keep visible even on `low` performance tier. */
  major: boolean;
}

const TWO_PI = Math.PI * 2;
const MOON_ANCHOR_REAL_DAYS = 27.322;
const MOON_ANCHOR_GAME_SEC = 520;
const MOON_LOG_SHIFT_DAYS = 0.85;
const MOON_LOG_DENOM = Math.log(1 + MOON_ANCHOR_REAL_DAYS / MOON_LOG_SHIFT_DAYS);

/**
 * Unified logarithmic moon period compression anchored to Earth's Moon (`27.322d -> 520s/rev`)
 * and ISS (`240s/rev`) under `DEFAULT_SIM_TIME_SCALE = 12` simDays/real-sec.
 * Guarantees realistic inner-faster / outer-slower relative orbital speeds without manic spinning.
 */
function computeMoonAngularSpeedPerSimDay(realPeriodDays: number): number {
  const sign = realPeriodDays < 0 ? -1 : 1;
  const absDays = Math.max(0.1, Math.abs(realPeriodDays));
  const gamePeriodSec = Math.max(
    145,
    (MOON_ANCHOR_GAME_SEC * Math.log(1 + absDays / MOON_LOG_SHIFT_DAYS)) / MOON_LOG_DENOM
  );
  return sign * (TWO_PI / (gamePeriodSec * DEFAULT_SIM_TIME_SCALE));
}

const COMPANION_MOONS: readonly CompanionMoonSpec[] = [
  // Mars (renderRadius 0.068)
  {
    id: 'phobos',
    parentId: 'mars',
    nameEn: 'PHOBOS',
    nameZh: '火卫一',
    radius: 0.0085,
    orbitRadius: 0.165,
    realOrbitalPeriodDays: 0.319,
    initialPhase: 0.8,
    inclinationDeg: 1.1,
    ascendingNodeDeg: 42,
    baseColor: '#8B7D72',
    accentColor: '#5B514A',
    style: 'cratered',
    major: true,
  },
  {
    id: 'deimos',
    parentId: 'mars',
    nameEn: 'DEIMOS',
    nameZh: '火卫二',
    radius: 0.006,
    orbitRadius: 0.255,
    realOrbitalPeriodDays: 1.263,
    initialPhase: 3.7,
    inclinationDeg: 1.8,
    ascendingNodeDeg: 195,
    baseColor: '#9C8F82',
    accentColor: '#695F56',
    style: 'cratered',
    major: false,
  },

  // Jupiter Galilean Moons + Outer Irregular Himalia (renderRadius 1.406)
  {
    id: 'io',
    parentId: 'jupiter',
    nameEn: 'IO',
    nameZh: '木卫一',
    radius: 0.044,
    orbitRadius: 2.18,
    realOrbitalPeriodDays: 1.769,
    initialPhase: 0.5,
    inclinationDeg: 0.05,
    ascendingNodeDeg: 15,
    baseColor: '#E8C55A',
    accentColor: '#A85426',
    style: 'volcanic',
    major: true,
  },
  {
    id: 'europa',
    parentId: 'jupiter',
    nameEn: 'EUROPA',
    nameZh: '木卫二',
    radius: 0.038,
    orbitRadius: 2.82,
    realOrbitalPeriodDays: 3.551,
    initialPhase: 2.1,
    inclinationDeg: 0.47,
    ascendingNodeDeg: 128,
    baseColor: '#DFD9CE',
    accentColor: '#9C7B5E',
    style: 'icy',
    major: true,
  },
  {
    id: 'ganymede',
    parentId: 'jupiter',
    nameEn: 'GANYMEDE',
    nameZh: '木卫三',
    radius: 0.062,
    orbitRadius: 3.65,
    realOrbitalPeriodDays: 7.155,
    initialPhase: 4.3,
    inclinationDeg: 0.2,
    ascendingNodeDeg: 244,
    baseColor: '#B5ABA0',
    accentColor: '#756C63',
    style: 'cratered',
    major: true,
  },
  {
    id: 'callisto',
    parentId: 'jupiter',
    nameEn: 'CALLISTO',
    nameZh: '木卫四',
    radius: 0.055,
    orbitRadius: 4.65,
    realOrbitalPeriodDays: 16.689,
    initialPhase: 5.5,
    inclinationDeg: 0.28,
    ascendingNodeDeg: 312,
    baseColor: '#7D746B',
    accentColor: '#C5BBB0',
    style: 'cratered',
    major: false,
  },
  {
    id: 'himalia',
    parentId: 'jupiter',
    nameEn: 'HIMALIA',
    nameZh: '木卫六',
    radius: 0.024,
    orbitRadius: 5.55,
    realOrbitalPeriodDays: 250.56,
    initialPhase: 1.2,
    inclinationDeg: 27.5,
    ascendingNodeDeg: 58,
    baseColor: '#968B7E',
    accentColor: '#5D544B',
    style: 'cratered',
    major: false,
  },

  // Saturn Major Moons + Inclined Iapetus + Retrograde Outer Irregular Phoebe
  {
    id: 'enceladus',
    parentId: 'saturn',
    nameEn: 'ENCELADUS',
    nameZh: '土卫二',
    radius: 0.028,
    orbitRadius: 3.18,
    realOrbitalPeriodDays: 1.37,
    initialPhase: 1.4,
    inclinationDeg: 0.02,
    ascendingNodeDeg: 22,
    baseColor: '#EFF6FF',
    accentColor: '#BAE6FD',
    style: 'icy',
    major: false,
  },
  {
    id: 'rhea',
    parentId: 'saturn',
    nameEn: 'RHEA',
    nameZh: '土卫五',
    radius: 0.038,
    orbitRadius: 3.85,
    realOrbitalPeriodDays: 4.518,
    initialPhase: 3.2,
    inclinationDeg: 0.35,
    ascendingNodeDeg: 145,
    baseColor: '#CBD5E1',
    accentColor: '#94A3B8',
    style: 'cratered',
    major: false,
  },
  {
    id: 'titan',
    parentId: 'saturn',
    nameEn: 'TITAN',
    nameZh: '土卫六',
    radius: 0.068,
    orbitRadius: 4.85,
    realOrbitalPeriodDays: 15.945,
    initialPhase: 0.2,
    inclinationDeg: 0.35,
    ascendingNodeDeg: 260,
    baseColor: '#DDA152',
    accentColor: '#B46927',
    style: 'haze',
    major: true,
  },
  {
    id: 'iapetus',
    parentId: 'saturn',
    nameEn: 'IAPETUS',
    nameZh: '土卫八',
    radius: 0.035,
    orbitRadius: 5.95,
    realOrbitalPeriodDays: 79.321,
    initialPhase: 4.9,
    inclinationDeg: 15.5,
    ascendingNodeDeg: 139,
    baseColor: '#D6CFC4',
    accentColor: '#4A3F35',
    style: 'two_tone',
    major: false,
  },
  {
    id: 'phoebe',
    parentId: 'saturn',
    nameEn: 'PHOEBE',
    nameZh: '土卫九',
    radius: 0.022,
    orbitRadius: 6.85,
    realOrbitalPeriodDays: -550.31,
    initialPhase: 2.4,
    inclinationDeg: 24.8,
    ascendingNodeDeg: 315,
    baseColor: '#766E67',
    accentColor: '#3E3935',
    style: 'cratered',
    major: false,
  },

  // Uranus Major Moons (renderRadius 0.508, tilted with Uranus's 97.77° axial plane)
  {
    id: 'miranda',
    parentId: 'uranus',
    nameEn: 'MIRANDA',
    nameZh: '天卫五',
    radius: 0.017,
    orbitRadius: 1.08,
    realOrbitalPeriodDays: 1.413,
    initialPhase: 0.7,
    inclinationDeg: 4.2,
    ascendingNodeDeg: 85,
    baseColor: '#B8C4CE',
    accentColor: '#7C8B99',
    style: 'cratered',
    major: false,
  },
  {
    id: 'titania',
    parentId: 'uranus',
    nameEn: 'TITANIA',
    nameZh: '天卫三',
    radius: 0.028,
    orbitRadius: 1.48,
    realOrbitalPeriodDays: 8.706,
    initialPhase: 2.8,
    inclinationDeg: 0.34,
    ascendingNodeDeg: 210,
    baseColor: '#C5CED6',
    accentColor: '#8B96A1',
    style: 'cratered',
    major: true,
  },
  {
    id: 'oberon',
    parentId: 'uranus',
    nameEn: 'OBERON',
    nameZh: '天卫四',
    radius: 0.026,
    orbitRadius: 1.92,
    realOrbitalPeriodDays: 13.463,
    initialPhase: 5.1,
    inclinationDeg: 0.06,
    ascendingNodeDeg: 330,
    baseColor: '#A9B2BC',
    accentColor: '#6D7680',
    style: 'cratered',
    major: false,
  },

  // Neptune Major Moon (renderRadius 0.493; Triton is famously retrograde at 23° inclination)
  {
    id: 'triton',
    parentId: 'neptune',
    nameEn: 'TRITON',
    nameZh: '海卫一',
    radius: 0.034,
    orbitRadius: 1.38,
    realOrbitalPeriodDays: -5.877,
    initialPhase: 1.9,
    inclinationDeg: 23.0,
    ascendingNodeDeg: 112,
    baseColor: '#DFD2CC',
    accentColor: '#B89E96',
    style: 'nitrogen',
    major: true,
  },
];

const PARENT_PLANET_IDS = ['mars', 'jupiter', 'saturn', 'uranus', 'neptune'] as const;
type ParentPlanetId = (typeof PARENT_PLANET_IDS)[number];

const _parentWorldPos = new THREE.Vector3();

function hashString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function nextSeeded(state: { s: number }): number {
  state.s = (Math.imul(state.s, 1664525) + 1013904223) >>> 0;
  return state.s / 4294967296;
}

function createMoonSurfaceTexture(spec: CompanionMoonSpec): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;

  const width = 128;
  const height = 64;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const rng = { s: hashString(spec.id) };
  ctx.fillStyle = spec.baseColor;
  ctx.fillRect(0, 0, width, height);

  if (spec.style === 'two_tone') {
    // Iapetus classic dark/bright dichotomy
    ctx.fillStyle = spec.accentColor;
    ctx.fillRect(0, 0, width * 0.48, height);
  } else if (spec.style === 'haze') {
    // Titan warm golden atmospheric banding
    const grad = ctx.createLinearGradient(0, 0, 0, height);
    grad.addColorStop(0, '#c68232');
    grad.addColorStop(0.25, '#e8b364');
    grad.addColorStop(0.5, '#d69745');
    grad.addColorStop(0.75, '#e6b162');
    grad.addColorStop(1, '#b57029');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
  } else if (spec.style === 'icy') {
    // Europa / Enceladus icy crust with subtle fracture lineae
    ctx.strokeStyle = spec.accentColor;
    ctx.globalAlpha = 0.42;
    ctx.lineWidth = 1;
    for (let i = 0; i < 22; i += 1) {
      ctx.beginPath();
      const x0 = nextSeeded(rng) * width;
      const y0 = nextSeeded(rng) * height;
      const x1 = x0 + (nextSeeded(rng) - 0.5) * 65;
      const y1 = y0 + (nextSeeded(rng) - 0.5) * 32;
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  } else if (spec.style === 'volcanic') {
    // Io mottled sulfur plains & dark calderas
    for (let i = 0; i < 42; i += 1) {
      const x = nextSeeded(rng) * width;
      const y = nextSeeded(rng) * height;
      const r = 2 + nextSeeded(rng) * 7;
      ctx.fillStyle =
        i % 4 === 0
          ? 'rgba(72, 34, 18, 0.72)'
          : i % 2 === 0
            ? 'rgba(248, 226, 118, 0.52)'
            : 'rgba(196, 112, 38, 0.45)';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    // Cratered rocky / nitrogen ice moons
    for (let i = 0; i < 55; i += 1) {
      const x = nextSeeded(rng) * width;
      const y = nextSeeded(rng) * height;
      const r = 1.2 + nextSeeded(rng) * 5.2;
      ctx.fillStyle =
        i % 3 === 0 ? 'rgba(255, 255, 255, 0.14)' : 'rgba(15, 20, 30, 0.24)';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

function buildMoonOrbitLine(
  radius: number,
  inclinationDeg: number,
  ascendingNodeDeg: number
): THREE.LineLoop {
  const segments = 72;
  const positions = new Float32Array(segments * 3);
  const inc = degToRad(inclinationDeg);
  const omega = degToRad(ascendingNodeDeg);
  const cosInc = Math.cos(inc);
  const sinInc = Math.sin(inc);
  const cosO = Math.cos(omega);
  const sinO = Math.sin(omega);

  for (let i = 0; i < segments; i += 1) {
    const a = (i / segments) * Math.PI * 2;
    const x0 = Math.cos(a) * radius;
    const z0 = Math.sin(a) * radius;
    const yInc = z0 * sinInc;
    const zInc = z0 * cosInc;
    positions[i * 3] = x0 * cosO - zInc * sinO;
    positions[i * 3 + 1] = yInc;
    positions[i * 3 + 2] = x0 * sinO + zInc * cosO;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const material = new THREE.LineBasicMaterial({
    color: '#94A3B8',
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });

  return new THREE.LineLoop(geometry, material);
}

interface PlanetMoonSystemProps {
  parentId: ParentPlanetId;
  moons: readonly CompanionMoonSpec[];
}

function PlanetMoonSystem({ parentId, moons }: PlanetMoonSystemProps) {
  const rootRef = useRef<THREE.Group>(null);
  const moonRefs = useRef<(THREE.Mesh | null)[]>([]);
  const orbitLinesRef = useRef<THREE.LineLoop[]>([]);

  const parentNode = useMemo(() => getCelestialById(parentId), [parentId]);
  const axialTiltRad = degToRad(parentNode?.orbital?.axialTiltDeg ?? 0);
  const maxOrbitRadius = useMemo(
    () => moons.reduce((acc, m) => Math.max(acc, m.orbitRadius), 1),
    [moons]
  );

  // Build shared textures, geometries, materials, and local orbit loops
  const assets = useMemo(() => {
    const sphereGeo = new THREE.SphereGeometry(1, 20, 16);
    const items = moons.map((spec) => {
      const texture = createMoonSurfaceTexture(spec);
      const material = new THREE.MeshStandardMaterial({
        map: texture ?? undefined,
        color: texture ? '#ffffff' : spec.baseColor,
        roughness: spec.style === 'icy' ? 0.55 : spec.style === 'haze' ? 0.72 : 0.88,
        metalness: 0.04,
      });
      const orbitLine = buildMoonOrbitLine(
        spec.orbitRadius,
        spec.inclinationDeg,
        spec.ascendingNodeDeg
      );
      const angularSpeed = computeMoonAngularSpeedPerSimDay(spec.realOrbitalPeriodDays);
      const inc = degToRad(spec.inclinationDeg);
      const omega = degToRad(spec.ascendingNodeDeg);
      return {
        spec,
        texture,
        material,
        orbitLine,
        angularSpeed,
        cosInc: Math.cos(inc),
        sinInc: Math.sin(inc),
        cosO: Math.cos(omega),
        sinO: Math.sin(omega),
      };
    });
    return { sphereGeo, items };
  }, [moons]);

  useEffect(() => {
    orbitLinesRef.current = assets.items.map((item) => item.orbitLine);
    return () => {
      orbitLinesRef.current = [];
      assets.sphereGeo.dispose();
      for (const item of assets.items) {
        item.texture?.dispose();
        item.material.dispose();
        item.orbitLine.geometry.dispose();
        const mat = item.orbitLine.material;
        if (Array.isArray(mat)) {
          mat.forEach((m) => m.dispose());
        } else {
          mat.dispose();
        }
      }
    };
  }, [assets]);

  const initialPos = useMemo(() => getBodyPosition(parentId, 0), [parentId]);

  useFrame(({ camera }, rawDelta) => {
    const state = useCosmicStore.getState();
    if (state.viewMode !== 'solar') return;
    const root = rootRef.current;
    if (!root) return;

    const dt = Math.min(rawDelta, 0.1);
    const pos = getBodyPosition(parentId, state.simulationTime);
    root.position.set(pos[0], pos[1], pos[2]);

    // Show delicate local moon orbits ONLY when camera is zoomed near the parent planet
    _parentWorldPos.set(pos[0], pos[1], pos[2]);
    const dist = camera.position.distanceTo(_parentWorldPos);
    const isParentSelected = state.selectedBodyId === parentId;
    const nearCutoff = maxOrbitRadius * (isParentSelected ? 8.0 : 5.2);
    const farCutoff = nearCutoff * 1.9;
    const proximity =
      dist <= nearCutoff
        ? 1
        : dist >= farCutoff
          ? 0
          : 1 - (dist - nearCutoff) / (farCutoff - nearCutoff);
    const targetOpacity = proximity * (isParentSelected ? 0.24 : 0.14);
    const blend = 1 - Math.exp(-dt * 8);

    const orbitLines = orbitLinesRef.current;
    const items = assets.items;
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      const spec = item.spec;
      const angle = spec.initialPhase + state.simulationTime * item.angularSpeed;
      const x0 = Math.cos(angle) * spec.orbitRadius;
      const z0 = Math.sin(angle) * spec.orbitRadius;
      const yInc = z0 * item.sinInc;
      const zInc = z0 * item.cosInc;
      const x = x0 * item.cosO - zInc * item.sinO;
      const z = x0 * item.sinO + zInc * item.cosO;

      const mesh = moonRefs.current[i];
      if (mesh) {
        mesh.position.set(x, yInc, z);
        // Tidally locked orientation facing parent planet
        mesh.rotation.y = -(angle + degToRad(spec.ascendingNodeDeg));
      }

      const orbitLine = orbitLines[i];
      if (orbitLine) {
        const lineMat = orbitLine.material as THREE.LineBasicMaterial;
        lineMat.opacity += (targetOpacity - lineMat.opacity) * blend;
        orbitLine.visible = lineMat.opacity > 0.004;
      }
    }
  });

  return (
    <group ref={rootRef} position={initialPos} name={`moons-${parentId}`}>
      {/* Align planetary moon system with parent planet's equatorial tilt (e.g. Uranus 97.77°) */}
      <group rotation={[0, 0, axialTiltRad]}>
        {assets.items.map((item, idx) => (
          <group key={item.spec.id}>
            <primitive object={item.orbitLine} />
            <mesh
              ref={(el) => {
                moonRefs.current[idx] = el;
              }}
              name={`moon-${item.spec.id}`}
              geometry={assets.sphereGeo}
              material={item.material}
              scale={item.spec.radius}
            />
          </group>
        ))}
      </group>
    </group>
  );
}

/**
 * Realistic companion natural satellites for Mars, Jupiter, Saturn, Uranus, and Neptune.
 * Purely visual astronomical enrichment that preserves the canonical 23-body catalog contract.
 */
export function PlanetaryMoons() {
  const { tier } = usePerformanceTier();

  const grouped = useMemo(() => {
    const map: Record<ParentPlanetId, CompanionMoonSpec[]> = {
      mars: [],
      jupiter: [],
      saturn: [],
      uranus: [],
      neptune: [],
    };
    for (const moon of COMPANION_MOONS) {
      if (tier === 'low' && !moon.major) continue;
      map[moon.parentId].push(moon);
    }
    return map;
  }, [tier]);

  return (
    <group name="planetary-companion-moons">
      {PARENT_PLANET_IDS.map((parentId) =>
        grouped[parentId].length > 0 ? (
          <PlanetMoonSystem
            key={parentId}
            parentId={parentId}
            moons={grouped[parentId]}
          />
        ) : null
      )}
    </group>
  );
}

export default PlanetaryMoons;
