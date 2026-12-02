'use client';

import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { usePerformanceTier } from '@/hooks/usePerformanceTier';
import {
  DEFAULT_SIM_TIME_SCALE,
  HELIOCENTRIC_EARTH_PERIOD_DAYS,
  computeHeliocentricGamePeriodSeconds,
} from '@/lib/orbits';
import { auToSceneDistance } from '@/lib/scale';
import {
  LOGDEPTHBUF_FRAGMENT_MAIN,
  LOGDEPTHBUF_FRAGMENT_PARS,
  LOGDEPTHBUF_VERTEX_MAIN,
  LOGDEPTHBUF_VERTEX_PARS,
} from '@/shaders';
import { useCosmicStore } from '@/store/useCosmicStore';

export interface AsteroidBeltProps {
  /** Override Main Asteroid Belt particle/instance total (defaults to usePerformanceTier budget). */
  asteroidCount?: number;
  /** Override Outer Kuiper Belt particle/instance total (defaults to usePerformanceTier budget). */
  kuiperCount?: number;
  /** Toggle rendering of the Main Asteroid Belt between Mars and Jupiter (default: true). */
  showMainBelt?: boolean;
  /** Toggle rendering of the outer Kuiper Belt beyond Neptune (default: true). */
  showKuiperBelt?: boolean;
}

// Radii strictly derived from shared logarithmic scale.ts:
// Mars = 1.524 AU, Jupiter = 5.203 AU -> Main Asteroid Belt spans 2.15 AU – 3.35 AU
const MAIN_BELT_INNER_RADIUS = auToSceneDistance(2.15);
const MAIN_BELT_OUTER_RADIUS = auToSceneDistance(3.35);
const MAIN_BELT_VERTICAL_SPREAD = 0.65;

// Derive belt orbital angular speeds from the exact same heliocentric log compression curve
// used by planets and comets (Kepler's 3rd law: P_days = a^1.5 * 365.256):
// - Main Asteroid Belt (~2.7 AU, ~1620.5 d -> ~5167 s/rev, strictly between Mars & Jupiter)
// - Kuiper Belt (~43.0 AU, ~102991 d -> ~11696 s/rev, slightly slower than Neptune)
const MAIN_BELT_GAME_PERIOD_SEC = computeHeliocentricGamePeriodSeconds(
  Math.pow(2.7, 1.5) * HELIOCENTRIC_EARTH_PERIOD_DAYS
);
const KUIPER_BELT_GAME_PERIOD_SEC = computeHeliocentricGamePeriodSeconds(
  Math.pow(43.0, 1.5) * HELIOCENTRIC_EARTH_PERIOD_DAYS
);
const MAIN_BELT_RAD_PER_SEC = (Math.PI * 2) / MAIN_BELT_GAME_PERIOD_SEC;
const KUIPER_BELT_RAD_PER_SEC = (Math.PI * 2) / KUIPER_BELT_GAME_PERIOD_SEC;

// Neptune = 30.069 AU -> Kuiper Belt spans 34.5 AU – 52.0 AU
const KUIPER_BELT_INNER_RADIUS = auToSceneDistance(34.5);
const KUIPER_BELT_OUTER_RADIUS = auToSceneDistance(52.0);
const KUIPER_BELT_VERTICAL_SPREAD = 1.85;

const MAIN_ROCK_PALETTE = ['#968D81', '#827A70', '#A3988A', '#706961', '#8E8477'] as const;
const KUIPER_ICE_PALETTE = ['#8B98A8', '#A6B5C6', '#94A3B8', '#7B8B9E', '#64748B'] as const;

// Pre-allocated scratch objects for deterministic instance initialization (never allocated in useFrame)
const _dummyMatrix = new THREE.Matrix4();
const _dummyPosition = new THREE.Vector3();
const _dummyQuaternion = new THREE.Quaternion();
const _dummyEuler = new THREE.Euler();
const _dummyScale = new THREE.Vector3();
const _dummyColor = new THREE.Color();

interface BeltInstanceData {
  positions: Float32Array;
  rotations: Float32Array;
  scales: Float32Array;
  colorIndices: Uint8Array;
  count: number;
}

/**
 * Deterministic Mulberry32 PRNG so asteroid & Kuiper distributions are reproducible
 * and pure across renders without calling Math.random().
 */
function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Approximate centered bell-curve sample in [-1, 1] using 3 uniform draws.
 */
function sampleCenteredSpread(rng: () => number): number {
  return (rng() + rng() + rng()) / 1.5 - 1.0;
}

function buildBeltInstances(
  count: number,
  innerRadius: number,
  outerRadius: number,
  verticalSpread: number,
  minScale: number,
  maxScale: number,
  paletteLength: number,
  seed: number
): BeltInstanceData {
  const safeCount = Math.max(0, Math.floor(count));
  const positions = new Float32Array(safeCount * 3);
  const rotations = new Float32Array(safeCount * 3);
  const scales = new Float32Array(safeCount * 3);
  const colorIndices = new Uint8Array(safeCount);
  const rng = createSeededRng(seed);
  const radialSpan = outerRadius - innerRadius;

  for (let i = 0; i < safeCount; i += 1) {
    // Slightly denser toward the middle of the belt
    const radialT = Math.min(1, Math.max(0, 0.5 + sampleCenteredSpread(rng) * 0.52));
    const radius = innerRadius + radialT * radialSpan;
    const angle = rng() * Math.PI * 2;

    // Taper vertical thickness slightly near the inner and outer edges
    const edgeTaper = 0.55 + 0.45 * Math.sin(radialT * Math.PI);
    const y = sampleCenteredSpread(rng) * verticalSpread * edgeTaper;

    const i3 = i * 3;
    positions[i3] = Math.cos(angle) * radius;
    positions[i3 + 1] = y;
    positions[i3 + 2] = Math.sin(angle) * radius;

    rotations[i3] = rng() * Math.PI * 2;
    rotations[i3 + 1] = rng() * Math.PI * 2;
    rotations[i3 + 2] = rng() * Math.PI * 2;

    // Power-law-like size distribution: mostly small rocks, occasional larger bodies
    const baseSize = minScale + Math.pow(rng(), 2.4) * (maxScale - minScale);
    scales[i3] = baseSize * (0.7 + rng() * 0.65);
    scales[i3 + 1] = baseSize * (0.6 + rng() * 0.55);
    scales[i3 + 2] = baseSize * (0.7 + rng() * 0.65);

    colorIndices[i] = Math.floor(rng() * paletteLength);
  }

  return { positions, rotations, scales, colorIndices, count: safeCount };
}

function buildBeltDustGeometry(
  count: number,
  innerRadius: number,
  outerRadius: number,
  verticalSpread: number,
  minPointSize: number,
  maxPointSize: number,
  palette: readonly string[],
  seed: number
): THREE.BufferGeometry {
  const safeCount = Math.max(0, Math.floor(count));
  const positions = new Float32Array(safeCount * 3);
  const colors = new Float32Array(safeCount * 3);
  const sizes = new Float32Array(safeCount);
  const rng = createSeededRng(seed);
  const radialSpan = outerRadius - innerRadius;
  const paletteColors = palette.map((hex) => new THREE.Color(hex));

  for (let i = 0; i < safeCount; i += 1) {
    const radialT = Math.min(1, Math.max(0, 0.5 + sampleCenteredSpread(rng) * 0.56));
    const radius = innerRadius + radialT * radialSpan;
    const angle = rng() * Math.PI * 2;
    const edgeTaper = 0.5 + 0.5 * Math.sin(radialT * Math.PI);
    const y = sampleCenteredSpread(rng) * verticalSpread * edgeTaper;

    const i3 = i * 3;
    positions[i3] = Math.cos(angle) * radius;
    positions[i3 + 1] = y;
    positions[i3 + 2] = Math.sin(angle) * radius;

    const c = paletteColors[Math.floor(rng() * paletteColors.length)];
    const brightness = 0.72 + rng() * 0.42;
    colors[i3] = Math.min(1, c.r * brightness);
    colors[i3 + 1] = Math.min(1, c.g * brightness);
    colors[i3 + 2] = Math.min(1, c.b * brightness);

    sizes[i] = minPointSize + Math.pow(rng(), 1.8) * (maxPointSize - minPointSize);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
  geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  return geometry;
}

function createBeltDustMaterial(opacity: number, pointScale: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uOpacity: { value: opacity },
      uPointScale: { value: pointScale },
    },
    vertexShader: /* glsl */ `
      ${LOGDEPTHBUF_VERTEX_PARS}
      attribute vec3 aColor;
      attribute float aSize;
      uniform float uPointScale;
      varying vec3 vColor;

      void main() {
        vColor = aColor;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        float dist = max(1.0, -mvPosition.z);
        gl_PointSize = clamp(aSize * (uPointScale / dist), 0.9, 2.8);
        gl_Position = projectionMatrix * mvPosition;
        ${LOGDEPTHBUF_VERTEX_MAIN}
      }
    `,
    fragmentShader: /* glsl */ `
      ${LOGDEPTHBUF_FRAGMENT_PARS}
      uniform float uOpacity;
      varying vec3 vColor;

      void main() {
        vec2 centered = gl_PointCoord - vec2(0.5);
        float r = length(centered);
        if (r > 0.5) discard;
        float alpha = (1.0 - smoothstep(0.08, 0.5, r)) * uOpacity;
        gl_FragColor = vec4(vColor, alpha);
        ${LOGDEPTHBUF_FRAGMENT_MAIN}
      }
    `,
  });
}

function populateInstancedMesh(
  mesh: THREE.InstancedMesh,
  data: BeltInstanceData,
  palette: readonly string[]
): void {
  const paletteColors = palette.map((hex) => new THREE.Color(hex));

  for (let i = 0; i < data.count; i += 1) {
    const i3 = i * 3;
    _dummyPosition.set(data.positions[i3], data.positions[i3 + 1], data.positions[i3 + 2]);
    _dummyEuler.set(data.rotations[i3], data.rotations[i3 + 1], data.rotations[i3 + 2]);
    _dummyQuaternion.setFromEuler(_dummyEuler);
    _dummyScale.set(data.scales[i3], data.scales[i3 + 1], data.scales[i3 + 2]);
    _dummyMatrix.compose(_dummyPosition, _dummyQuaternion, _dummyScale);
    mesh.setMatrixAt(i, _dummyMatrix);

    const baseColor = paletteColors[data.colorIndices[i] % paletteColors.length];
    _dummyColor.copy(baseColor);
    mesh.setColorAt(i, _dummyColor);
  }

  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) {
    mesh.instanceColor.needsUpdate = true;
  }
}

export function AsteroidBelt({
  asteroidCount,
  kuiperCount,
  showMainBelt = true,
  showKuiperBelt = true,
}: AsteroidBeltProps) {
  const { particleBudget } = usePerformanceTier();

  const resolvedMainTotal = Math.max(0, asteroidCount ?? particleBudget.asteroidBelt);
  const resolvedKuiperTotal = Math.max(0, kuiperCount ?? particleBudget.kuiperBelt);

  const mainRockCount = showMainBelt ? Math.floor(resolvedMainTotal * 0.42) : 0;
  const mainDustCount = showMainBelt ? Math.max(0, resolvedMainTotal - mainRockCount) : 0;

  const kuiperIceCount = showKuiperBelt ? Math.floor(resolvedKuiperTotal * 0.25) : 0;
  const kuiperDustCount = showKuiperBelt ? Math.max(0, resolvedKuiperTotal - kuiperIceCount) : 0;

  const mainRockGroupRef = useRef<THREE.Group>(null);
  const mainDustGroupRef = useRef<THREE.Group>(null);
  const kuiperIceGroupRef = useRef<THREE.Group>(null);
  const kuiperDustGroupRef = useRef<THREE.Group>(null);

  const mainInstancedRef = useRef<THREE.InstancedMesh>(null);
  const kuiperInstancedRef = useRef<THREE.InstancedMesh>(null);

  // Shared geometries & materials with explicit disposal
  const resources = useMemo(() => {
    const mainRockGeometry = new THREE.DodecahedronGeometry(0.035, 0);
    const mainRockMaterial = new THREE.MeshStandardMaterial({
      color: '#D6CEC4',
      roughness: 0.9,
      metalness: 0.12,
      flatShading: true,
    });

    const kuiperIceGeometry = new THREE.IcosahedronGeometry(0.05, 0);
    const kuiperIceMaterial = new THREE.MeshStandardMaterial({
      color: '#DCEBF7',
      roughness: 0.65,
      metalness: 0.08,
      emissive: '#1E3A5F',
      emissiveIntensity: 0.28,
      flatShading: true,
    });

    const mainDustMaterial = createBeltDustMaterial(0.36, 150);
    const kuiperDustMaterial = createBeltDustMaterial(0.28, 185);

    return {
      mainRockGeometry,
      mainRockMaterial,
      kuiperIceGeometry,
      kuiperIceMaterial,
      mainDustMaterial,
      kuiperDustMaterial,
    };
  }, []);

  useEffect(() => {
    return () => {
      resources.mainRockGeometry.dispose();
      resources.mainRockMaterial.dispose();
      resources.kuiperIceGeometry.dispose();
      resources.kuiperIceMaterial.dispose();
      resources.mainDustMaterial.dispose();
      resources.kuiperDustMaterial.dispose();
    };
  }, [resources]);

  // Deterministic Main Belt instance transforms & dust geometry
  const mainInstances = useMemo(
    () =>
      buildBeltInstances(
        mainRockCount,
        MAIN_BELT_INNER_RADIUS,
        MAIN_BELT_OUTER_RADIUS,
        MAIN_BELT_VERTICAL_SPREAD,
        0.55,
        2.15,
        MAIN_ROCK_PALETTE.length,
        0xa57e01d
      ),
    [mainRockCount]
  );

  const mainDustGeometry = useMemo(
    () =>
      buildBeltDustGeometry(
        mainDustCount,
        MAIN_BELT_INNER_RADIUS * 0.97,
        MAIN_BELT_OUTER_RADIUS * 1.03,
        MAIN_BELT_VERTICAL_SPREAD * 1.3,
        1.1,
        2.9,
        MAIN_ROCK_PALETTE,
        0x51a701d
      ),
    [mainDustCount]
  );

  useEffect(() => {
    return () => {
      mainDustGeometry.dispose();
    };
  }, [mainDustGeometry]);

  // Deterministic Kuiper Belt instance transforms & dust geometry
  const kuiperInstances = useMemo(
    () =>
      buildBeltInstances(
        kuiperIceCount,
        KUIPER_BELT_INNER_RADIUS,
        KUIPER_BELT_OUTER_RADIUS,
        KUIPER_BELT_VERTICAL_SPREAD,
        0.65,
        2.5,
        KUIPER_ICE_PALETTE.length,
        0xc019e4b
      ),
    [kuiperIceCount]
  );

  const kuiperDustGeometry = useMemo(
    () =>
      buildBeltDustGeometry(
        kuiperDustCount,
        KUIPER_BELT_INNER_RADIUS * 0.98,
        KUIPER_BELT_OUTER_RADIUS * 1.06,
        KUIPER_BELT_VERTICAL_SPREAD * 1.25,
        1.2,
        3.3,
        KUIPER_ICE_PALETTE,
        0x7019e4b
      ),
    [kuiperDustCount]
  );

  useEffect(() => {
    return () => {
      kuiperDustGeometry.dispose();
    };
  }, [kuiperDustGeometry]);

  // Upload matrices & per-instance colors to InstancedMesh refs
  useEffect(() => {
    if (mainInstancedRef.current && mainInstances.count > 0) {
      populateInstancedMesh(mainInstancedRef.current, mainInstances, MAIN_ROCK_PALETTE);
    }
  }, [mainInstances]);

  useEffect(() => {
    if (kuiperInstancedRef.current && kuiperInstances.count > 0) {
      populateInstancedMesh(kuiperInstancedRef.current, kuiperInstances, KUIPER_ICE_PALETTE);
    }
  }, [kuiperInstances]);

  // Gentle orbital drift in useFrame (zero allocations, respects prefers-reduced-motion & time pause)
  useFrame((_state, delta) => {
    const { viewMode, isTimePaused, timeScale, reducedMotion } =
      useCosmicStore.getState();
    if (viewMode !== 'solar' || reducedMotion || isTimePaused) return;

    const clampedDelta = Math.min(delta, 0.1);
    // Scale proportionally to default timeScale (12 simDays/s) using the shared heliocentric curve
    const rateFactor = Math.max(0, Math.min(20, timeScale / DEFAULT_SIM_TIME_SCALE));
    const mainDrift = clampedDelta * MAIN_BELT_RAD_PER_SEC * rateFactor;
    const kuiperDrift = clampedDelta * KUIPER_BELT_RAD_PER_SEC * rateFactor;

    // Negative rotation around +Y matches orbits.ts prograde direction (+X -> +Z)
    if (mainRockGroupRef.current) {
      mainRockGroupRef.current.rotation.y -= mainDrift;
    }
    if (mainDustGroupRef.current) {
      mainDustGroupRef.current.rotation.y -= mainDrift * 0.82;
    }
    if (kuiperIceGroupRef.current) {
      kuiperIceGroupRef.current.rotation.y -= kuiperDrift;
    }
    if (kuiperDustGroupRef.current) {
      kuiperDustGroupRef.current.rotation.y -= kuiperDrift * 0.78;
    }
  });

  return (
    <group name="cosmic-belts">
      {showMainBelt && (
        <group name="main-asteroid-belt">
          {mainInstances.count > 0 && (
            <group ref={mainRockGroupRef}>
              <instancedMesh
                key={`main-rocks-${mainInstances.count}`}
                ref={mainInstancedRef}
                args={[resources.mainRockGeometry, resources.mainRockMaterial, mainInstances.count]}
                frustumCulled={false}
              />
            </group>
          )}
          {mainDustCount > 0 && (
            <group ref={mainDustGroupRef}>
              <points
                geometry={mainDustGeometry}
                material={resources.mainDustMaterial}
                frustumCulled={false}
              />
            </group>
          )}
        </group>
      )}

      {showKuiperBelt && (
        <group name="kuiper-belt">
          {kuiperInstances.count > 0 && (
            <group ref={kuiperIceGroupRef}>
              <instancedMesh
                key={`kuiper-ice-${kuiperInstances.count}`}
                ref={kuiperInstancedRef}
                args={[
                  resources.kuiperIceGeometry,
                  resources.kuiperIceMaterial,
                  kuiperInstances.count,
                ]}
                frustumCulled={false}
              />
            </group>
          )}
          {kuiperDustCount > 0 && (
            <group ref={kuiperDustGroupRef}>
              <points
                geometry={kuiperDustGeometry}
                material={resources.kuiperDustMaterial}
                frustumCulled={false}
              />
            </group>
          )}
        </group>
      )}
    </group>
  );
}
