'use client';

import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { getCelestialsByView } from '@/data/celestialCatalog';
import { getBodyPosition, sampleOrbitPath } from '@/lib/orbits';
import { useCosmicStore } from '@/store/useCosmicStore';
import { CelestialBody } from '@/components/canvas/CelestialBody';
import { AsteroidBelt } from '@/components/canvas/AsteroidBelt';
import { Comet } from '@/components/canvas/Comet';
import { PlanetaryMoons } from '@/components/canvas/PlanetaryMoons';
import type { CelestialBeaconState, CelestialNode } from '@/types/cosmic';

interface OrbitGuideProps {
  node: CelestialNode;
  highlighted: boolean;
  parentHighlighted?: boolean;
}

const ORBIT_SLATE_BASE = new THREE.Color('#64748b');
const _orbitScratchColor = new THREE.Color();
const _orbitWorldPos = new THREE.Vector3();

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Desaturate and cap orbit line luminance well below Bloom's `luminanceThreshold` (0.85)
 * so 1px star tracks remain ultra-fine, serene, and completely immune to bloom bleed.
 */
function createMutedOrbitColor(themeColor: string): THREE.Color {
  const color = new THREE.Color(themeColor);
  color.lerp(ORBIT_SLATE_BASE, 0.72);
  color.multiplyScalar(0.72);
  return color;
}

/**
 * Compensate 1px physical GL_LINES apparent thickness across DPR tiers (`high` dpr<=2,
 * `medium` dpr<=1.5, `low` dpr=1) so low tier never looks thicker or brighter.
 */
function getOrbitTierOpacityFactor(tier: 'high' | 'medium' | 'low'): number {
  if (tier === 'low') return 0.78;
  if (tier === 'medium') return 0.9;
  return 1.0;
}

function OrbitGuide({
  node,
  highlighted,
  parentHighlighted = false,
}: OrbitGuideProps) {
  const lineRef = useRef<THREE.LineLoop>(null);
  const parentBodyId = node.orbital?.parentBodyId;
  const nodeId = node.id;
  const themeColor = node.themeColor;

  const lineLoop = useMemo(() => {
    // Sample relative to parent at t=0; for satellites, subtract parent position so
    // the ring sits in parent-local coordinates.
    const rawPoints = sampleOrbitPath(nodeId, 160, 0);
    const parentOrigin = parentBodyId
      ? getBodyPosition(parentBodyId, 0)
      : ([0, 0, 0] as const);

    const positions = new Float32Array(rawPoints.length * 3);
    for (let i = 0; i < rawPoints.length; i += 1) {
      positions[i * 3] = rawPoints[i][0] - parentOrigin[0];
      positions[i * 3 + 1] = rawPoints[i][1] - parentOrigin[1];
      positions[i * 3 + 2] = rawPoints[i][2] - parentOrigin[2];
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));

    const material = new THREE.LineBasicMaterial({
      color: createMutedOrbitColor(themeColor),
      linewidth: 1,
      transparent: true,
      opacity: parentBodyId ? 0.0 : 0.015,
      depthWrite: false,
      toneMapped: true,
    });

    return new THREE.LineLoop(geometry, material);
  }, [nodeId, themeColor, parentBodyId]);

  // Distance-, launch-, focus-, and performance-tier-aware opacity modulation (zero allocations)
  useFrame(({ camera }, delta) => {
    const state = useCosmicStore.getState();
    if (state.viewMode !== 'solar') return;

    const lineObj = lineRef.current;
    if (!lineObj) return;
    const mat = lineObj.material;
    if (!(mat instanceof THREE.LineBasicMaterial)) return;

    const tierFactor = getOrbitTierOpacityFactor(state.performanceTier);

    let targetOpacity: number;
    if (!state.hasLaunched) {
      // Keep Earth spawn hero vista serene: hide foreground satellite loops, whisper-dim heliocentric rings
      targetOpacity = parentBodyId ? 0.0 : 0.012;
    } else if (parentBodyId) {
      // Near-Earth satellite orbits (Moon, ISS): attenuate both at ultra-close hero framing and far panoramic view
      lineObj.getWorldPosition(_orbitWorldPos);
      const distToParent = camera.position.distanceTo(_orbitWorldPos);
      const nearFade = smoothstep(0.32, 0.65, distToParent);
      const farFade = 1 - 0.68 * smoothstep(14, 55, distToParent);

      if (highlighted) {
        targetOpacity = 0.26 * Math.max(0.45, nearFade);
      } else if (parentHighlighted) {
        targetOpacity = 0.12 * nearFade * Math.max(0.5, farFade);
      } else {
        targetOpacity = 0.075 * nearFade * farFade;
      }
    } else {
      // Heliocentric planetary orbits: ultra-fine low-opacity star tracks with gentle far/focus attenuation
      const camDistFromOrigin = camera.position.length();
      const farFade = 1 - 0.32 * smoothstep(260, 540, camDistFromOrigin);
      const focusDim =
        state.selectedBodyId && !highlighted ? 0.62 : 1.0;

      targetOpacity = highlighted
        ? 0.25 * Math.max(0.75, farFade)
        : 0.062 * farFade * focusDim;
    }

    targetOpacity *= tierFactor;

    const blend = 1 - Math.exp(-Math.min(delta, 0.1) * 7.5);
    mat.opacity += (targetOpacity - mat.opacity) * blend;
    lineObj.visible = mat.opacity > 0.0025;

    // Gently lift highlight tint while keeping linear luminance strictly below Bloom's 0.85 threshold
    _orbitScratchColor.copy(ORBIT_SLATE_BASE);
    if (highlighted) {
      _orbitScratchColor.set(themeColor).lerp(ORBIT_SLATE_BASE, 0.48).multiplyScalar(0.82);
    } else {
      _orbitScratchColor.set(themeColor).lerp(ORBIT_SLATE_BASE, 0.72).multiplyScalar(0.72);
    }
    mat.color.lerp(_orbitScratchColor, blend);
  });

  useEffect(() => {
    return () => {
      lineLoop.geometry.dispose();
      const mat = lineLoop.material;
      if (Array.isArray(mat)) {
        mat.forEach((m) => m.dispose());
      } else {
        mat.dispose();
      }
    };
  }, [lineLoop]);

  return <primitive ref={lineRef} object={lineLoop} />;
}

export function SolarSystem() {
  const earthOrbitGroupRef = useRef<THREE.Group>(null);

  const viewMode = useCosmicStore((s) => s.viewMode);
  const contentModeEnabled = useCosmicStore((s) => s.contentModeEnabled);
  const indexItems = useCosmicStore((s) => s.indexItems);
  const indexLoaded = useCosmicStore((s) => s.indexLoaded);
  const isAdminAuthenticated = useCosmicStore((s) => s.isAdminAuthenticated);
  const hoveredBodyId = useCosmicStore((s) => s.hoveredBodyId);
  const selectedBodyId = useCosmicStore((s) => s.selectedBodyId);

  const isSolar = viewMode === 'solar';

  const solarBodies = useMemo(() => getCelestialsByView('solar'), []);

  const primaryBodies = useMemo(
    () => solarBodies.filter((body) => body.category !== 'comet'),
    [solarBodies]
  );

  const cometBodies = useMemo(
    () => solarBodies.filter((body) => body.category === 'comet'),
    [solarBodies]
  );

  const heliocentricOrbitBodies = useMemo(
    () =>
      primaryBodies.filter(
        (body) => body.id !== 'sun' && body.orbital && !body.orbital.parentBodyId
      ),
    [primaryBodies]
  );

  const earthSatelliteBodies = useMemo(
    () =>
      primaryBodies.filter((body) => body.orbital?.parentBodyId === 'earth'),
    [primaryBodies]
  );

  // Derive 3-state content beacon map from store indexItems (uniform 'lit' in pure astronomy mode)
  const beaconStates = useMemo<Record<string, CelestialBeaconState>>(() => {
    const map: Record<string, CelestialBeaconState> = {};

    if (!contentModeEnabled) {
      for (const body of solarBodies) {
        map[body.id] = 'lit';
      }
      return map;
    }

    if (!indexLoaded) {
      for (const body of solarBodies) {
        map[body.id] = body.defaultUncharted ? 'uncharted' : 'lit';
      }
      return map;
    }

    const hasPublishedPublic = new Set<string>();
    const hasDraftOrAdmin = new Set<string>();

    for (const item of indexItems) {
      if (item.status === 'published' && item.visibility !== 'admin_only') {
        hasPublishedPublic.add(item.celestial_id);
      } else {
        hasDraftOrAdmin.add(item.celestial_id);
      }
    }

    for (const body of solarBodies) {
      if (hasPublishedPublic.has(body.id)) {
        map[body.id] = 'lit';
      } else if (isAdminAuthenticated && hasDraftOrAdmin.has(body.id)) {
        map[body.id] = 'draft_only';
      } else {
        map[body.id] = 'uncharted';
      }
    }

    return map;
  }, [solarBodies, contentModeEnabled, indexItems, indexLoaded, isAdminAuthenticated]);

  const initialEarthPos = useMemo(() => getBodyPosition('earth', 0), []);

  // Keep Earth satellite orbit guides synced to Earth's live position
  // (global `simulationTime` is advanced first by `<SimulationClock />` in SceneCanvas)
  useFrame(() => {
    const store = useCosmicStore.getState();
    if (store.viewMode !== 'solar') return;
    if (earthOrbitGroupRef.current) {
      const earthPos = getBodyPosition('earth', store.simulationTime);
      earthOrbitGroupRef.current.position.set(
        earthPos[0],
        earthPos[1],
        earthPos[2]
      );
    }
  });

  return (
    <group name="solar-system-root" visible={isSolar}>
      {/* Solar System Illumination (unmounted outside solar view so lights never bleed into Milky Way / Deep Space) */}
      {isSolar && (
        <>
          <ambientLight intensity={0.22} color="#9fb4d9" />
          <hemisphereLight args={['#c7d9ff', '#0a0e1a', 0.16]} />
          <pointLight
            position={[0, 0, 0]}
            intensity={3.2}
            distance={0}
            decay={0}
            color="#fff2d6"
          />
        </>
      )}

      {/* Heliocentric Planetary Orbital Guide Rings */}
      <group name="heliocentric-orbits">
        {heliocentricOrbitBodies.map((body) => (
          <OrbitGuide
            key={`orbit-${body.id}`}
            node={body}
            highlighted={
              hoveredBodyId === body.id || selectedBodyId === body.id
            }
          />
        ))}
      </group>

      {/* Earth-centered Satellite Orbital Guide Rings (Moon & ISS) */}
      <group
        ref={earthOrbitGroupRef}
        position={initialEarthPos}
        name="earth-satellite-orbits"
      >
        {earthSatelliteBodies.map((body) => (
          <OrbitGuide
            key={`orbit-${body.id}`}
            node={body}
            highlighted={
              hoveredBodyId === body.id || selectedBodyId === body.id
            }
            parentHighlighted={
              hoveredBodyId === 'earth' || selectedBodyId === 'earth'
            }
          />
        ))}
      </group>

      {/* Sun + 8 Planets + Moon + ISS */}
      {primaryBodies.map((body) => (
        <CelestialBody
          key={body.id}
          node={body}
          beaconState={beaconStates[body.id]}
        />
      ))}

      {/* Companion Natural Moons (Mars, Jupiter, Saturn, Uranus, Neptune) */}
      <PlanetaryMoons />

      {/* Main Asteroid Belt & Kuiper Belt */}
      <AsteroidBelt />

      {/* Famous Comets (Halley & Hale-Bopp) */}
      {cometBodies.map((comet) => (
        <Comet key={comet.id} body={comet} />
      ))}
    </group>
  );
}
