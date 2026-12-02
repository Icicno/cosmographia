'use client';

import { useEffect, useMemo, useRef } from 'react';
import { Html } from '@react-three/drei';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { CELESTIAL_CATALOG, getCelestialById } from '@/data/celestialCatalog';
import { usePerformanceTier } from '@/hooks/usePerformanceTier';
import {
  computeSolarLabelVisibility,
  getBodyPosition,
  sampleOrbitPath,
} from '@/lib/orbits';
import { auToSceneDistance, clamp } from '@/lib/scale';
import {
  LOGDEPTHBUF_FRAGMENT_MAIN,
  LOGDEPTHBUF_FRAGMENT_PARS,
  LOGDEPTHBUF_VERTEX_MAIN,
  LOGDEPTHBUF_VERTEX_PARS,
} from '@/shaders';
import { useCosmicStore } from '@/store/useCosmicStore';
import type { CelestialBeaconState, CelestialNode, PerformanceTier } from '@/types/cosmic';

export interface CometProps {
  /** Full catalog node for the comet (preferred when mapping over catalog). */
  body?: CelestialNode;
  /** Alternative lookup by celestial id (e.g. 'halley_comet' | 'hale_bopp') if `body` is omitted. */
  celestialId?: string;
  /** Whether to render the comet's elliptical orbital path (default: true). */
  showOrbit?: boolean;
}

export interface CometSystemProps {
  /** Whether to render elliptical orbital paths for all solar comets (default: true). */
  showOrbits?: boolean;
}

// Reference distances from shared scale.ts for modulating tail intensity with solar proximity
const INNER_SOLAR_REF_DIST = auToSceneDistance(1.0);
const OUTER_SOLAR_REF_DIST = auToSceneDistance(30.0);

// Pre-allocated module-level scratch objects (strictly zero allocations inside useFrame)
const _tailForwardAxis = new THREE.Vector3(0, 0, 1);
const _cometPos = new THREE.Vector3();
const _nextCometPos = new THREE.Vector3();
const _antiSolarDir = new THREE.Vector3();
const _velocityDir = new THREE.Vector3();
const _dustTailDir = new THREE.Vector3();

function getTailParticleCount(tier: PerformanceTier): number {
  if (tier === 'high') return 360;
  if (tier === 'medium') return 200;
  return 90;
}

/**
 * Deterministic PRNG for reproducible comet tail particle distributions.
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
 * Build a tapered volumetric cone/tube oriented along +Z from z = 0 (nucleus) to z = length.
 */
function createTailConeGeometry(
  length: number,
  nearRadius: number,
  farRadius: number
): THREE.CylinderGeometry {
  // CylinderGeometry extends along Y from -length/2 to +length/2;
  // rotate +90° around X so top (nearRadius) starts at z = 0 and base (farRadius) ends at z = +length.
  const geom = new THREE.CylinderGeometry(farRadius, nearRadius, length, 24, 16, true);
  geom.rotateX(Math.PI / 2);
  geom.translate(0, 0, length * 0.5);
  return geom;
}

/**
 * Build GPU-animated particle stream attributes along +Z for a comet tail.
 */
function createTailParticlesGeometry(
  count: number,
  length: number,
  spreadRadius: number,
  seed: number
): THREE.BufferGeometry {
  const safeCount = Math.max(16, Math.floor(count));
  const positions = new Float32Array(safeCount * 3);
  const phases = new Float32Array(safeCount);
  const speeds = new Float32Array(safeCount);
  const spreads = new Float32Array(safeCount * 2);
  const sizes = new Float32Array(safeCount);

  const rng = createSeededRng(seed);

  for (let i = 0; i < safeCount; i += 1) {
    const i3 = i * 3;
    const i2 = i * 2;
    const angle = rng() * Math.PI * 2;
    const radialFactor = Math.pow(rng(), 0.72) * spreadRadius;

    // Base position is overridden dynamically in vertex shader along +Z
    positions[i3] = 0;
    positions[i3 + 1] = 0;
    positions[i3 + 2] = rng() * length;

    phases[i] = rng();
    speeds[i] = 0.22 + rng() * 0.32;
    spreads[i2] = Math.cos(angle) * radialFactor;
    spreads[i2 + 1] = Math.sin(angle) * radialFactor;
    sizes[i] = 1.6 + Math.pow(rng(), 1.6) * 3.4;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
  geometry.setAttribute('aSpeed', new THREE.BufferAttribute(speeds, 1));
  geometry.setAttribute('aSpread', new THREE.BufferAttribute(spreads, 2));
  geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  return geometry;
}

/**
 * Soft glowing coma ShaderMaterial with explicit Three.js logdepthbuf chunks.
 */
function createComaMaterial(coreColor: string, haloColor: string): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uCoreColor: { value: new THREE.Color(coreColor) },
      uHaloColor: { value: new THREE.Color(haloColor) },
      uIntensity: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      ${LOGDEPTHBUF_VERTEX_PARS}
      varying vec3 vNormalDir;
      varying vec3 vViewDir;

      void main() {
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        vNormalDir = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPosition.xyz);
        gl_Position = projectionMatrix * mvPosition;
        ${LOGDEPTHBUF_VERTEX_MAIN}
      }
    `,
    fragmentShader: /* glsl */ `
      ${LOGDEPTHBUF_FRAGMENT_PARS}
      uniform vec3 uCoreColor;
      uniform vec3 uHaloColor;
      uniform float uIntensity;
      varying vec3 vNormalDir;
      varying vec3 vViewDir;

      void main() {
        float ndotv = clamp(dot(vNormalDir, vViewDir), 0.0, 1.0);
        float core = pow(ndotv, 2.2);
        float rim = pow(ndotv, 0.85) * 0.55;
        vec3 color = mix(uHaloColor, uCoreColor, core);
        float alpha = clamp((core * 0.85 + rim * 0.45) * uIntensity, 0.0, 1.0);
        gl_FragColor = vec4(color, alpha);
        ${LOGDEPTHBUF_FRAGMENT_MAIN}
      }
    `,
  });
}

/**
 * Volumetric additive comet tail ShaderMaterial with animated solar-wind streaks
 * and explicit Three.js logdepthbuf chunks.
 */
function createTailConeMaterial(
  headColor: string,
  tipColor: string,
  baseOpacity: number
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uHeadColor: { value: new THREE.Color(headColor) },
      uTipColor: { value: new THREE.Color(tipColor) },
      uOpacity: { value: baseOpacity },
      uTime: { value: 0 },
      uIntensity: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      ${LOGDEPTHBUF_VERTEX_PARS}
      varying vec2 vUv;
      varying vec3 vNormalDir;
      varying vec3 vViewDir;

      void main() {
        vUv = uv;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        vNormalDir = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPosition.xyz);
        gl_Position = projectionMatrix * mvPosition;
        ${LOGDEPTHBUF_VERTEX_MAIN}
      }
    `,
    fragmentShader: /* glsl */ `
      ${LOGDEPTHBUF_FRAGMENT_PARS}
      uniform vec3 uHeadColor;
      uniform vec3 uTipColor;
      uniform float uOpacity;
      uniform float uTime;
      uniform float uIntensity;
      varying vec2 vUv;
      varying vec3 vNormalDir;
      varying vec3 vViewDir;

      void main() {
        // vUv.y = 0 at nucleus head, 1 at far tail tip
        float along = clamp(vUv.y, 0.0, 1.0);
        float longitudinalFade = smoothstep(0.0, 0.08, along) * pow(1.0 - along, 1.65);

        // Soft cylindrical edge falloff so cone silhouette never looks harsh
        float edgeSoftness = pow(abs(dot(vNormalDir, vViewDir)), 1.35);

        // Subtle solar-wind plasma filament streaks flowing away from Sun
        float streak1 = sin(vUv.x * 37.699 + along * 8.0 - uTime * 2.8) * 0.5 + 0.5;
        float streak2 = sin(vUv.x * 18.849 - along * 5.0 - uTime * 1.9) * 0.5 + 0.5;
        float filaments = 0.72 + 0.28 * (streak1 * 0.65 + streak2 * 0.35);

        vec3 color = mix(uHeadColor, uTipColor, pow(along, 0.75));
        float alpha = longitudinalFade * edgeSoftness * filaments * uOpacity * uIntensity;
        gl_FragColor = vec4(color, clamp(alpha, 0.0, 0.95));
        ${LOGDEPTHBUF_FRAGMENT_MAIN}
      }
    `,
  });
}

/**
 * GPU-driven streaming particle ShaderMaterial for comet tails with explicit logdepthbuf chunks.
 */
function createTailParticlesMaterial(
  headColor: string,
  tipColor: string,
  tailLength: number,
  opacity: number
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uHeadColor: { value: new THREE.Color(headColor) },
      uTipColor: { value: new THREE.Color(tipColor) },
      uTailLength: { value: tailLength },
      uTime: { value: 0 },
      uOpacity: { value: opacity },
      uIntensity: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      ${LOGDEPTHBUF_VERTEX_PARS}
      attribute float aPhase;
      attribute float aSpeed;
      attribute vec2 aSpread;
      attribute float aSize;

      uniform float uTailLength;
      uniform float uTime;

      varying float vProgress;

      void main() {
        float progress = fract(aPhase + uTime * aSpeed);
        vProgress = progress;

        // Expand slightly as particles stream outward from the coma along +Z
        float coneSpread = 0.14 + pow(progress, 0.85) * 1.15;
        vec3 displaced = vec3(
          aSpread.x * coneSpread,
          aSpread.y * coneSpread,
          progress * uTailLength
        );

        vec4 mvPosition = modelViewMatrix * vec4(displaced, 1.0);
        float dist = max(1.0, -mvPosition.z);
        float sizeFade = 1.0 - progress * 0.45;
        gl_PointSize = clamp(aSize * sizeFade * (260.0 / dist), 1.2, 14.0);
        gl_Position = projectionMatrix * mvPosition;
        ${LOGDEPTHBUF_VERTEX_MAIN}
      }
    `,
    fragmentShader: /* glsl */ `
      ${LOGDEPTHBUF_FRAGMENT_PARS}
      uniform vec3 uHeadColor;
      uniform vec3 uTipColor;
      uniform float uOpacity;
      uniform float uIntensity;
      varying float vProgress;

      void main() {
        vec2 centered = gl_PointCoord - vec2(0.5);
        float r = length(centered);
        if (r > 0.5) discard;

        float radial = 1.0 - smoothstep(0.05, 0.5, r);
        float lifeFade = smoothstep(0.0, 0.08, vProgress) * pow(max(1.0 - vProgress, 1e-4), 1.45);
        vec3 color = mix(uHeadColor, uTipColor, vProgress);
        float alpha = radial * lifeFade * uOpacity * uIntensity;
        gl_FragColor = vec4(clamp(color, vec3(0.0), vec3(2.2)), clamp(alpha, 0.0, 1.0));
        ${LOGDEPTHBUF_FRAGMENT_MAIN}
      }
    `,
  });
}

function createCircleRingGeometry(radius: number, segments = 48): THREE.BufferGeometry {
  const points: THREE.Vector3[] = [];
  for (let i = 0; i <= segments; i += 1) {
    const theta = (i / segments) * Math.PI * 2;
    points.push(new THREE.Vector3(Math.cos(theta) * radius, 0, Math.sin(theta) * radius));
  }
  return new THREE.BufferGeometry().setFromPoints(points);
}

export function Comet({ body, celestialId, showOrbit = true }: CometProps) {
  const node = useMemo<CelestialNode | undefined>(() => {
    if (body) return body;
    if (celestialId) return getCelestialById(celestialId);
    return undefined;
  }, [body, celestialId]);

  const { tier } = usePerformanceTier();

  // Low-frequency store subscriptions (UI interaction & beacon state only)
  const viewMode = useCosmicStore((state) => state.viewMode);
  const transitionState = useCosmicStore((state) => state.transitionState);
  const contentModeEnabled = useCosmicStore((state) => state.contentModeEnabled);
  const selectedBodyId = useCosmicStore((state) => state.selectedBodyId);
  const hoveredBodyId = useCosmicStore((state) => state.hoveredBodyId);
  const hasLaunched = useCosmicStore((state) => state.hasLaunched);
  const isOverlayModalOpen = useCosmicStore(
    (state) =>
      state.starMapOpen ||
      state.creditsOpen ||
      state.adminAuthModalOpen ||
      state.adminConsoleOpen
  );
  const indexItems = useCosmicStore((state) => state.indexItems);
  const isAdminAuthenticated = useCosmicStore((state) => state.isAdminAuthenticated);
  const selectBody = useCosmicStore((state) => state.selectBody);
  const setHoveredBody = useCosmicStore((state) => state.setHoveredBody);

  const cometId = node?.id ?? '';
  const isHaleBopp = cometId === 'hale_bopp';
  const isSelected = cometId !== '' && selectedBodyId === cometId;
  const isHovered = cometId !== '' && hoveredBodyId === cometId;

  // 3-state content beacon calculation (uniform 'lit' in pure astronomy mode)
  const { beaconState, itemCount } = useMemo<{
    beaconState: CelestialBeaconState;
    itemCount: number;
  }>(() => {
    if (!cometId) return { beaconState: 'uncharted', itemCount: 0 };
    if (!contentModeEnabled) return { beaconState: 'lit', itemCount: 0 };
    const matching = indexItems.filter((item) => item.celestial_id === cometId);
    const publicPublished = matching.filter(
      (item) => item.status === 'published' && item.visibility !== 'admin_only'
    );

    if (publicPublished.length > 0) {
      return { beaconState: 'lit', itemCount: publicPublished.length };
    }
    if (isAdminAuthenticated && matching.length > 0) {
      return { beaconState: 'draft_only', itemCount: matching.length };
    }
    return { beaconState: 'uncharted', itemCount: 0 };
  }, [cometId, contentModeEnabled, indexItems, isAdminAuthenticated]);

  const cometGroupRef = useRef<THREE.Group>(null);
  const nucleusRef = useRef<THREE.Mesh>(null);
  const comaMeshRef = useRef<THREE.Mesh>(null);
  const ionTailGroupRef = useRef<THREE.Group>(null);
  const ionConeMeshRef = useRef<THREE.Mesh>(null);
  const ionPointsRef = useRef<THREE.Points>(null);
  const dustTailGroupRef = useRef<THREE.Group>(null);
  const dustConeMeshRef = useRef<THREE.Mesh>(null);
  const dustPointsRef = useRef<THREE.Points>(null);
  const beaconGroupRef = useRef<THREE.Group>(null);
  const orbitLineRef = useRef<THREE.Line>(null);
  const labelWrapperRef = useRef<HTMLDivElement>(null);
  const labelAnchorRef = useRef<HTMLDivElement>(null);
  const labelStemRef = useRef<HTMLDivElement>(null);
  const labelOcclusionVisRef = useRef<number>(1);
  const shaderTimeRef = useRef<number>(0);

  const tailParticleCount = getTailParticleCount(tier);
  const ionTailLength = isHaleBopp ? 12.5 : 10.5;
  const dustTailLength = 10.0;

  // Build muted anti-Bloom orbit line object (THREE.Line) with proper disposal
  const orbitLine = useMemo(() => {
    if (!node || !showOrbit) return null;
    const sampled = sampleOrbitPath(node.id, 180, 0);
    if (sampled.length < 2) return null;

    const vertices = new Float32Array(sampled.length * 3);
    for (let i = 0; i < sampled.length; i += 1) {
      const i3 = i * 3;
      vertices[i3] = sampled[i][0];
      vertices[i3 + 1] = sampled[i][1];
      vertices[i3 + 2] = sampled[i][2];
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(vertices, 3));
    const mutedColor = new THREE.Color(node.themeColor)
      .lerp(new THREE.Color('#64748b'), 0.72)
      .multiplyScalar(0.7);
    const material = new THREE.LineBasicMaterial({
      color: mutedColor,
      linewidth: 1,
      transparent: true,
      opacity: 0.01,
      depthWrite: false,
      toneMapped: true,
    });
    return new THREE.Line(geometry, material);
  }, [node, showOrbit]);

  useEffect(() => {
    if (!orbitLine) return;
    return () => {
      orbitLine.geometry.dispose();
      (orbitLine.material as THREE.Material).dispose();
    };
  }, [orbitLine]);

  // Core comet geometries & custom logdepthbuf ShaderMaterials
  const resources = useMemo(() => {
    const radius = node?.renderRadius ?? 0.3;
    const hitboxRadius = node?.hitboxRadius ?? 0.9;

    const nucleusGeometry = new THREE.DodecahedronGeometry(radius, 1);
    const nucleusMaterial = new THREE.MeshStandardMaterial({
      color: isHaleBopp ? '#E2E8F0' : '#CFFAFE',
      emissive: isHaleBopp ? '#93C5FD' : '#38BDF8',
      emissiveIntensity: 0.9,
      roughness: 0.65,
      metalness: 0.15,
      flatShading: true,
    });

    const comaGeometry = new THREE.SphereGeometry(radius * 2.9, 24, 24);
    const comaMaterial = createComaMaterial(
      isHaleBopp ? '#FEF3C7' : '#ECFEFF',
      isHaleBopp ? '#60A5FA' : '#22D3EE'
    );

    const hitSphereGeometry = new THREE.SphereGeometry(hitboxRadius, 16, 16);
    const hitSphereMaterial = new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });

    // Ion tail (straight blue/icy-cyan plasma tail pointing strictly away from the Sun)
    const ionConeGeometry = createTailConeGeometry(ionTailLength, radius * 0.95, radius * 3.8);
    const ionConeMaterial = createTailConeMaterial(
      isHaleBopp ? '#93C5FD' : '#A5F3FC',
      isHaleBopp ? '#2563EB' : '#0284C7',
      0.56
    );
    const ionParticlesMaterial = createTailParticlesMaterial(
      isHaleBopp ? '#DBEAFE' : '#ECFEFF',
      isHaleBopp ? '#3B82F6' : '#06B6D4',
      ionTailLength,
      0.85
    );

    // Dual tail (blue ion + warm golden dust tail fanning subtly along -velocity for both comets)
    const dustScale = isHaleBopp ? 1.0 : 0.72;
    const dustConeGeometry = createTailConeGeometry(
      dustTailLength * dustScale,
      radius * 1.15,
      radius * (isHaleBopp ? 5.6 : 4.2)
    );
    const dustConeMaterial = createTailConeMaterial('#FEF3C7', '#F59E0B', isHaleBopp ? 0.52 : 0.36);
    const dustParticlesMaterial = createTailParticlesMaterial(
      '#FFFBEB',
      '#FBBF24',
      dustTailLength * dustScale,
      isHaleBopp ? 0.82 : 0.62
    );

    // 3-state content beacon indicator ring (lit: bright white/cyan, draft_only: amber dashed, uncharted: dim slate)
    const beaconRingGeometry = createCircleRingGeometry(Math.max(radius * 4.5, 0.14), 48);
    const beaconLitMaterial = new THREE.LineBasicMaterial({
      color: '#F8FAFC',
      transparent: true,
      opacity: 0.75,
      depthWrite: false,
    });
    const beaconDraftMaterial = new THREE.LineDashedMaterial({
      color: '#F59E0B',
      dashSize: 0.35,
      gapSize: 0.22,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });
    const beaconUnchartedMaterial = new THREE.LineBasicMaterial({
      color: '#475569',
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
    });

    const beaconLineLit = new THREE.Line(beaconRingGeometry, beaconLitMaterial);
    const beaconLineDraft = new THREE.Line(beaconRingGeometry, beaconDraftMaterial);
    beaconLineDraft.computeLineDistances();
    const beaconLineUncharted = new THREE.Line(beaconRingGeometry, beaconUnchartedMaterial);

    return {
      nucleusGeometry,
      nucleusMaterial,
      comaGeometry,
      comaMaterial,
      hitSphereGeometry,
      hitSphereMaterial,
      ionConeGeometry,
      ionConeMaterial,
      ionParticlesMaterial,
      dustConeGeometry,
      dustConeMaterial,
      dustParticlesMaterial,
      beaconRingGeometry,
      beaconLitMaterial,
      beaconDraftMaterial,
      beaconUnchartedMaterial,
      beaconLineLit,
      beaconLineDraft,
      beaconLineUncharted,
    };
  }, [node, isHaleBopp, ionTailLength, dustTailLength]);

  useEffect(() => {
    return () => {
      resources.nucleusGeometry.dispose();
      resources.nucleusMaterial.dispose();
      resources.comaGeometry.dispose();
      resources.comaMaterial.dispose();
      resources.hitSphereGeometry.dispose();
      resources.hitSphereMaterial.dispose();
      resources.ionConeGeometry.dispose();
      resources.ionConeMaterial.dispose();
      resources.ionParticlesMaterial.dispose();
      resources.dustConeGeometry?.dispose();
      resources.dustConeMaterial?.dispose();
      resources.dustParticlesMaterial?.dispose();
      resources.beaconRingGeometry.dispose();
      resources.beaconLitMaterial.dispose();
      resources.beaconDraftMaterial.dispose();
      resources.beaconUnchartedMaterial.dispose();
    };
  }, [resources]);

  // Performance-tier scaled particle stream geometries with explicit disposal
  const tailParticles = useMemo(() => {
    const ionSeed = isHaleBopp ? 0x4a1eb099 : 0x1a11e701;
    const ionGeometry = createTailParticlesGeometry(
      tailParticleCount,
      ionTailLength,
      isHaleBopp ? 1.0 : 0.85,
      ionSeed
    );
    const dustGeometry = createTailParticlesGeometry(
      Math.floor(tailParticleCount * (isHaleBopp ? 0.85 : 0.62)),
      dustTailLength * (isHaleBopp ? 1.0 : 0.72),
      isHaleBopp ? 1.45 : 1.15,
      isHaleBopp ? 0xd057b099 : 0x5a11e7d5
    );

    return { ionGeometry, dustGeometry };
  }, [tailParticleCount, isHaleBopp, ionTailLength, dustTailLength]);

  useEffect(() => {
    return () => {
      tailParticles.ionGeometry.dispose();
      tailParticles.dustGeometry?.dispose();
    };
  }, [tailParticles]);

  // Reset pointer cursor if unmounted while hovered
  useEffect(() => {
    return () => {
      if (typeof document !== 'undefined' && useCosmicStore.getState().hoveredBodyId === cometId) {
        document.body.style.cursor = 'auto';
      }
    };
  }, [cometId]);

  // Per-frame orbital placement & anti-solar tail orientation (strictly zero allocations)
  useFrame(({ camera, size }, delta) => {
    if (!node || !cometGroupRef.current) return;

    const {
      simulationTime,
      reducedMotion,
      hasLaunched,
      selectedBodyId,
      hoveredBodyId,
      performanceTier,
      viewMode: currentViewMode,
    } = useCosmicStore.getState();
    if (currentViewMode !== 'solar') return;
    const clampedDelta = Math.min(delta, 0.1);

    // 0. Distance-, launch-, focus-, and performance-tier-aware comet orbit line attenuation
    const line = orbitLineRef.current;
    if (line && line.material instanceof THREE.LineBasicMaterial) {
      const isLineSelected = selectedBodyId === node.id;
      const isLineHovered = hoveredBodyId === node.id;
      const tierFactor =
        performanceTier === 'low' ? 0.78 : performanceTier === 'medium' ? 0.9 : 1.0;
      const camDist = camera.position.length();
      const farT = clamp((camDist - 220) / 240, 0, 1);
      const farFade = 1 - 0.32 * (farT * farT * (3 - 2 * farT));
      const focusDim = selectedBodyId && !isLineSelected && !isLineHovered ? 0.58 : 1.0;

      const baseTarget = !hasLaunched
        ? 0.008
        : isLineSelected
          ? 0.26 * Math.max(0.75, farFade)
          : isLineHovered
            ? 0.18 * Math.max(0.75, farFade)
            : 0.048 * farFade * focusDim;
      const targetOpacity = baseTarget * tierFactor;
      const blend = 1 - Math.exp(-clampedDelta * 7.5);
      line.material.opacity += (targetOpacity - line.material.opacity) * blend;
      line.visible = line.material.opacity > 0.0025;
    }

    // 1. Deterministic heliocentric position from orbits.ts
    const [x, y, z] = getBodyPosition(node.id, simulationTime);
    _cometPos.set(x, y, z);
    cometGroupRef.current.position.copy(_cometPos);

    // 1b. Smooth 3D spherical occlusion & screen-space diagonal callout offset for comet label
    const labelWrapper = labelWrapperRef.current;
    if (labelWrapper) {
      const targetVis = computeSolarLabelVisibility(
        node.id,
        camera.position.x,
        camera.position.y,
        camera.position.z,
        x,
        y,
        z,
        node.renderRadius * 2.5,
        simulationTime
      );
      const blend = 1 - Math.exp(-clampedDelta * 14);
      const nextVis =
        labelOcclusionVisRef.current +
        (targetVis - labelOcclusionVisRef.current) * blend;
      labelOcclusionVisRef.current = nextVis;

      if (nextVis < 0.01) {
        labelWrapper.style.opacity = '0';
        labelWrapper.style.visibility = 'hidden';
      } else {
        labelWrapper.style.opacity = nextVis.toFixed(3);
        labelWrapper.style.visibility = 'visible';
      }

      const dx = x - camera.position.x;
      const dy = y - camera.position.y;
      const dz = z - camera.position.z;
      const camDist = Math.sqrt(dx * dx + dy * dy + dz * dz);
      const fovDeg =
        camera instanceof THREE.PerspectiveCamera ? camera.fov : 45;
      const halfFovTan = Math.tan((fovDeg * Math.PI) / 360);
      const comaRadius = node.renderRadius * 2.9;
      const screenRadiusPx =
        camDist > 1e-4 && halfFovTan > 1e-4
          ? (comaRadius / (camDist * halfFovTan)) * (size.height * 0.5)
          : 0;

      const offsetPx = Math.min(
        Math.max(screenRadiusPx * 0.8 + 14, 18),
        Math.max(24, size.height * 0.34)
      );
      if (labelAnchorRef.current) {
        labelAnchorRef.current.style.transform = `translate3d(${offsetPx.toFixed(1)}px, ${(-offsetPx).toFixed(1)}px, 0) translateY(-100%)`;
      }
      if (labelStemRef.current) {
        const gapPx = Math.max(screenRadiusPx * 0.78 + 4, 5);
        const stemLen = Math.max(0, (offsetPx - 1 - gapPx) * Math.SQRT2);
        const stemAlpha = Math.max(0, Math.min(1, 1 - (screenRadiusPx - 8) / 16));
        labelStemRef.current.style.transform = `translate3d(${gapPx.toFixed(1)}px, ${(-gapPx).toFixed(1)}px, 0) rotate(-45deg)`;
        labelStemRef.current.style.width = `${stemLen.toFixed(1)}px`;
        labelStemRef.current.style.opacity =
          stemAlpha < 0.02 || stemLen < 2 ? '0' : stemAlpha.toFixed(2);
      }
    }

    // 2. Anti-solar vector pointing away from Sun at origin (0, 0, 0)
    const distFromSun = _cometPos.length();
    if (distFromSun > 1e-5) {
      _antiSolarDir.copy(_cometPos).divideScalar(distFromSun);
    } else {
      _antiSolarDir.set(0, 0, 1);
    }

    // Modulate tail brightness & length gently by proximity to the Sun
    const proximityNorm = clamp(
      1 - (distFromSun - INNER_SOLAR_REF_DIST) / (OUTER_SOLAR_REF_DIST - INNER_SOLAR_REF_DIST),
      0,
      1
    );
    const tailScaleZ = 0.78 + proximityNorm * 0.55;
    const solarIntensity = 0.72 + proximityNorm * 0.52;

    if (ionTailGroupRef.current) {
      ionTailGroupRef.current.quaternion.setFromUnitVectors(_tailForwardAxis, _antiSolarDir);
      ionTailGroupRef.current.scale.set(1, 1, tailScaleZ);
    }

    // 3. Secondary golden-white dust tail lags slightly behind anti-solar vector along -velocity
    if (dustTailGroupRef.current) {
      const [nx, ny, nz] = getBodyPosition(node.id, simulationTime + 2.0);
      _nextCometPos.set(nx, ny, nz);
      _velocityDir.subVectors(_nextCometPos, _cometPos);

      if (_velocityDir.lengthSq() > 1e-8) {
        _velocityDir.normalize();
        _dustTailDir.copy(_antiSolarDir).addScaledVector(_velocityDir, -0.28).normalize();
      } else {
        _dustTailDir.copy(_antiSolarDir);
      }

      dustTailGroupRef.current.quaternion.setFromUnitVectors(_tailForwardAxis, _dustTailDir);
      dustTailGroupRef.current.scale.set(1, 1, tailScaleZ * 0.94);
    }

    // 4. Advance GPU tail flow & subtle nucleus tumble (respecting prefers-reduced-motion)
    if (!reducedMotion) {
      shaderTimeRef.current += clampedDelta;
      if (nucleusRef.current) {
        nucleusRef.current.rotation.y += clampedDelta * 0.45;
        nucleusRef.current.rotation.x += clampedDelta * 0.2;
      }
      if (beaconGroupRef.current) {
        beaconGroupRef.current.rotation.y += clampedDelta * 0.35;
      }
    }

    const t = shaderTimeRef.current;
    if (comaMeshRef.current?.material instanceof THREE.ShaderMaterial) {
      comaMeshRef.current.material.uniforms.uIntensity.value = solarIntensity;
    }
    if (ionConeMeshRef.current?.material instanceof THREE.ShaderMaterial) {
      ionConeMeshRef.current.material.uniforms.uTime.value = t;
      ionConeMeshRef.current.material.uniforms.uIntensity.value = solarIntensity;
    }
    if (ionPointsRef.current?.material instanceof THREE.ShaderMaterial) {
      ionPointsRef.current.material.uniforms.uTime.value = t;
      ionPointsRef.current.material.uniforms.uIntensity.value = solarIntensity;
    }
    if (dustConeMeshRef.current?.material instanceof THREE.ShaderMaterial) {
      dustConeMeshRef.current.material.uniforms.uTime.value = t * 0.72;
      dustConeMeshRef.current.material.uniforms.uIntensity.value = solarIntensity;
    }
    if (dustPointsRef.current?.material instanceof THREE.ShaderMaterial) {
      dustPointsRef.current.material.uniforms.uTime.value = t * 0.65;
      dustPointsRef.current.material.uniforms.uIntensity.value = solarIntensity;
    }
  });

  if (!node) return null;

  const handleClick = (event: ThreeEvent<MouseEvent>) => {
    const state = useCosmicStore.getState();
    if (state.viewMode !== 'solar') return;
    event.stopPropagation();
    if (event.delta > 4) return;
    if (state.drawerTempHidden && state.selectedBodyId === node.id) return;
    selectBody(node.id);
  };

  const handlePointerOver = (event: ThreeEvent<PointerEvent>) => {
    if (useCosmicStore.getState().viewMode !== 'solar') return;
    event.stopPropagation();
    setHoveredBody(node.id);
    if (typeof document !== 'undefined') {
      document.body.style.cursor = 'pointer';
    }
  };

  const handlePointerOut = (event: ThreeEvent<PointerEvent>) => {
    if (useCosmicStore.getState().viewMode !== 'solar') return;
    event.stopPropagation();
    if (useCosmicStore.getState().hoveredBodyId === node.id) {
      setHoveredBody(null);
    }
    if (typeof document !== 'undefined') {
      document.body.style.cursor = 'auto';
    }
  };

  const activeBeaconLine =
    beaconState === 'lit'
      ? resources.beaconLineLit
      : beaconState === 'draft_only'
        ? resources.beaconLineDraft
        : resources.beaconLineUncharted;

  return (
    <group name={`comet-orbit-system-${node.id}`}>
      {orbitLine && <primitive ref={orbitLineRef} object={orbitLine} />}

      <group ref={cometGroupRef} name={`comet-${node.id}`}>
        {/* Faceted icy nucleus */}
        <mesh
          ref={nucleusRef}
          geometry={resources.nucleusGeometry}
          material={resources.nucleusMaterial}
        />

        {/* Glowing additive coma halo */}
        <mesh
          ref={comaMeshRef}
          geometry={resources.comaGeometry}
          material={resources.comaMaterial}
        />

        {/* Straight icy-blue ion tail oriented strictly away from the Sun */}
        <group ref={ionTailGroupRef} name={`${node.id}-ion-tail`}>
          <mesh
            ref={ionConeMeshRef}
            geometry={resources.ionConeGeometry}
            material={resources.ionConeMaterial}
            frustumCulled={false}
          />
          <points
            ref={ionPointsRef}
            geometry={tailParticles.ionGeometry}
            material={resources.ionParticlesMaterial}
            frustumCulled={false}
          />
        </group>

        {/* Secondary warm golden dust tail fanning gently along -velocity */}
        {resources.dustConeGeometry &&
          resources.dustConeMaterial &&
          resources.dustParticlesMaterial &&
          tailParticles.dustGeometry && (
            <group ref={dustTailGroupRef} name={`${node.id}-dust-tail`}>
              <mesh
                ref={dustConeMeshRef}
                geometry={resources.dustConeGeometry}
                material={resources.dustConeMaterial}
                frustumCulled={false}
              />
              <points
                ref={dustPointsRef}
                geometry={tailParticles.dustGeometry}
                material={resources.dustParticlesMaterial}
                frustumCulled={false}
              />
            </group>
          )}

        {/* 3-state content beacon ring (lit / draft_only amber dashed / uncharted dim) */}
        <group ref={beaconGroupRef} rotation={[Math.PI * 0.12, 0, 0]}>
          <primitive object={activeBeaconLine} />
        </group>

        {/* Invisible enlarged raycast collision sphere matching catalog hitboxRadius */}
        <mesh
          geometry={resources.hitSphereGeometry}
          material={resources.hitSphereMaterial}
          onClick={handleClick}
          onPointerOver={handlePointerOver}
          onPointerOut={handlePointerOut}
        />

        {/* Bilingual hover / selection callout strictly outside comet coma via screen-space diagonal offset */}
        {viewMode === 'solar' &&
          transitionState === 'idle' &&
          !isOverlayModalOpen &&
          hasLaunched &&
          (isHovered || isSelected) && (
          <Html
            position={[0, 0, 0]}
            zIndexRange={[10, 0]}
            style={{ pointerEvents: 'none' }}
          >
            <div
              ref={labelWrapperRef}
              className="pointer-events-none relative h-0 w-0"
            >
              <div
                ref={labelStemRef}
                className="pointer-events-none absolute left-0 top-0 h-px origin-left bg-gradient-to-r from-cyan-300/25 via-cyan-200/60 to-white/75"
                style={{
                  width: '14px',
                  transform: 'translate3d(5px, -5px, 0) rotate(-45deg)',
                }}
              />
              <div
                ref={labelAnchorRef}
                className="pointer-events-none absolute left-0 top-0"
                style={{
                  transform: 'translate3d(18px, -18px, 0) translateY(-100%)',
                }}
              >
                <div className="pointer-events-none select-none whitespace-nowrap rounded-lg border border-white/15 bg-[#0A0E18]/80 px-3 py-1.5 shadow-lg backdrop-blur-md">
                  <div className="flex items-center gap-2">
                    <span
                      className={
                        beaconState === 'lit'
                          ? 'h-2 w-2 rounded-full bg-white shadow-[0_0_8px_rgba(103,232,249,0.95)]'
                          : beaconState === 'draft_only'
                            ? 'h-2 w-2 rounded-full border border-dashed border-amber-400 bg-amber-400/30'
                            : 'h-2 w-2 rounded-full bg-slate-500/70'
                      }
                    />
                    <span className="font-mono text-[10px] tracking-[0.18em] text-cyan-200/90 uppercase">
                      {node.nameEn}
                    </span>
                    {contentModeEnabled && itemCount > 0 && (
                      <span
                        className={
                          beaconState === 'draft_only'
                            ? 'rounded border border-dashed border-amber-400/60 px-1 font-mono text-[9px] text-amber-300'
                            : 'rounded bg-white/10 px-1 font-mono text-[9px] text-white/90'
                        }
                      >
                        {beaconState === 'draft_only' ? `DRAFT ${itemCount}` : itemCount}
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 flex items-baseline gap-1.5">
                    <span className="text-xs font-medium text-white">{node.nameZh}</span>
                    {contentModeEnabled ? (
                      <span className="text-[10px] text-slate-300/80">{node.subtitleZh}</span>
                    ) : null}
                  </div>
                </div>
              </div>
            </div>
          </Html>
        )}
      </group>
    </group>
  );
}

const SOLAR_COMETS: readonly CelestialNode[] = CELESTIAL_CATALOG.filter(
  (item) => item.viewMode === 'solar' && item.category === 'comet'
);

export function CometSystem({ showOrbits = true }: CometSystemProps) {
  return (
    <group name="solar-comets">
      {SOLAR_COMETS.map((comet) => (
        <Comet key={comet.id} body={comet} showOrbit={showOrbits} />
      ))}
    </group>
  );
}
