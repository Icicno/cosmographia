'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import * as THREE from 'three';
import {
  cartesianToEquatorial,
  equatorialToCartesian,
  galacticToEquatorial,
} from '@/lib/astro';
import { loadOptionalTexture } from '@/lib/assets';
import { getCelestialsByView } from '@/data/celestialCatalog';
import { CONSTELLATIONS, type SkyCoord } from '@/data/constellations';
import {
  CONSTELLATION_ART_SPECS,
  type ConstellationArtSpec,
} from '@/data/constellationArtAnchors';
import { bvToRgb, STAR_CATALOG } from '@/data/stars';
import {
  LOGDEPTHBUF_FRAGMENT_MAIN,
  LOGDEPTHBUF_FRAGMENT_PARS,
  LOGDEPTHBUF_VERTEX_MAIN,
  LOGDEPTHBUF_VERTEX_PARS,
} from '@/shaders';
import { useCosmicStore } from '@/store/useCosmicStore';
import { usePerformanceTier } from '@/hooks/usePerformanceTier';
import type { CelestialBeaconState, CelestialNode } from '@/types/cosmic';

const NO_RAYCAST: THREE.Object3D['raycast'] = () => {};

// Layered 3D spherical shells for genuine stereoscopic depth parallax when orbiting/zooming
const SKY_DOME_RADIUS = 280;
const CONSTELLATION_ART_RADIUS = 166;
const CONSTELLATION_LINE_RADIUS = 152;
const GALACTIC_CORE_RADIUS = 122;
const DEEP_SKY_MARKER_RADIUS = 126;

// Sagittarius A* J2000 coordinates (Galactic Core)
const GALACTIC_CORE_RA = 17.7611;
const GALACTIC_CORE_DEC = -29.0078;

// Throttling thresholds for `setDeepSpaceCursor`
const CURSOR_UPDATE_INTERVAL_SEC = 0.1;
const CURSOR_RA_EPS = 0.004;
const CURSOR_DEC_EPS = 0.04;
const CURSOR_FOV_EPS = 0.2;
const CURSOR_MAG_EPS = 0.05;

type AtlasSymbolKind = 'galaxy' | 'globular' | 'open_cluster' | 'nebula';

interface AtlasCatalogObject {
  id: string;
  label: string;
  raHours: number;
  decDeg: number;
  kind: AtlasSymbolKind;
  /** Radial 3D shell depth for genuine parallax (between 128 and 188) */
  shellRadius: number;
  /** Optional subtle inclination angle (radians) for galaxy ellipses */
  tilt?: number;
}

/**
 * Authentic J2000 classical deep-sky catalog reference landmarks (modeled after
 * docs/references/deep_space_sphere_v2.png — ESO/Stellarium/OpenNGC atlas symbols).
 */
const ATLAS_DEEP_SKY_OBJECTS: readonly AtlasCatalogObject[] = [
  // Galaxies (elliptical double-ring outlines)
  { id: 'm31', label: '仙女座星系 M31', raHours: 0.712, decDeg: 41.27, kind: 'galaxy', shellRadius: 174, tilt: 0.65 },
  { id: 'm33', label: '三角座星系 M33', raHours: 1.564, decDeg: 30.66, kind: 'galaxy', shellRadius: 178, tilt: 0.4 },
  { id: 'm104', label: '草帽星系 M104', raHours: 12.666, decDeg: -11.62, kind: 'galaxy', shellRadius: 182, tilt: 0.05 },
  { id: 'm83', label: '南风车星系 M83', raHours: 13.617, decDeg: -29.86, kind: 'galaxy', shellRadius: 170, tilt: 0.2 },
  { id: 'cen_a', label: '半人马座 A', raHours: 13.424, decDeg: -43.02, kind: 'galaxy', shellRadius: 168, tilt: 0.8 },
  { id: 'm51', label: '涡状星系 M51', raHours: 13.498, decDeg: 47.2, kind: 'galaxy', shellRadius: 176, tilt: 0.3 },
  { id: 'm64', label: '黑眼星系 M64', raHours: 12.945, decDeg: 21.68, kind: 'galaxy', shellRadius: 180, tilt: -0.35 },
  { id: 'm100', label: 'M100 · NGC 4321', raHours: 12.382, decDeg: 15.82, kind: 'galaxy', shellRadius: 184, tilt: 0.2 },
  { id: 'ngc4038', label: '触角星系', raHours: 12.031, decDeg: -18.87, kind: 'galaxy', shellRadius: 179, tilt: -0.5 },
  { id: 'ngc1300', label: 'NGC 1300', raHours: 3.328, decDeg: -19.41, kind: 'galaxy', shellRadius: 185, tilt: 0.1 },
  { id: 'm74', label: 'M74 · NGC 628', raHours: 1.611, decDeg: 15.78, kind: 'galaxy', shellRadius: 181, tilt: 0.0 },
  { id: 'lmc', label: '蜘蛛星云 · 大麦哲伦', raHours: 5.644, decDeg: -69.09, kind: 'nebula', shellRadius: 146 },
  { id: 'smc', label: '小麦哲伦星云', raHours: 0.878, decDeg: -72.8, kind: 'galaxy', shellRadius: 154, tilt: 0.5 },

  // Globular Clusters (amber crosshaired circles)
  { id: 'm13', label: '武仙座球状星团 M13', raHours: 16.695, decDeg: 36.46, kind: 'globular', shellRadius: 148 },
  { id: 'omega_cen', label: '半人马座 ω 星团', raHours: 13.446, decDeg: -47.48, kind: 'globular', shellRadius: 144 },
  { id: 'm22', label: 'M22', raHours: 18.606, decDeg: -23.9, kind: 'globular', shellRadius: 136 },
  { id: 'm10', label: 'M10', raHours: 16.952, decDeg: -4.1, kind: 'globular', shellRadius: 150 },
  { id: 'm14', label: 'M14', raHours: 17.626, decDeg: -3.25, kind: 'globular', shellRadius: 152 },
  { id: 'm5', label: 'M5', raHours: 15.309, decDeg: 2.08, kind: 'globular', shellRadius: 156 },
  { id: 'm19', label: 'M19', raHours: 17.043, decDeg: -26.27, kind: 'globular', shellRadius: 142 },

  // Open Clusters (amber dashed circles — keep Galactic Core clear of label collisions)
  { id: 'm11', label: '野鸭星团 M11', raHours: 18.851, decDeg: -6.27, kind: 'open_cluster', shellRadius: 138 },
  { id: 'ngc6231', label: 'NGC 6231', raHours: 16.903, decDeg: -41.82, kind: 'open_cluster', shellRadius: 140 },

  // Iconic Emission / Remnant Nebulae
  { id: 'm8', label: '礁湖星云 M8', raHours: 18.06, decDeg: -24.38, kind: 'nebula', shellRadius: 134 },
  { id: 'ngc7000', label: '北美洲—鹈鹕星云', raHours: 20.98, decDeg: 44.33, kind: 'nebula', shellRadius: 142 },
  { id: 'ngc6960', label: '面纱星云 · 广域', raHours: 20.76, decDeg: 30.71, kind: 'nebula', shellRadius: 144 },
];

function createMulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function toVec3(coord: SkyCoord, radius: number): [number, number, number] {
  return equatorialToCartesian(coord[0], coord[1], radius);
}

function appendMistedSphericalArc(
  outPos: number[],
  outFade: number[],
  from: SkyCoord,
  to: SkyCoord,
  radius: number,
  subdivisions = 8
): void {
  const [x1, y1, z1] = toVec3(from, 1);
  const [x2, y2, z2] = toVec3(to, 1);

  const smoothEnd = (t: number): number => {
    const a = Math.max(0, Math.min(1, t / 0.24));
    const b = Math.max(0, Math.min(1, (1 - t) / 0.24));
    const sa = a * a * (3 - 2 * a);
    const sb = b * b * (3 - 2 * b);
    return sa * sb;
  };

  let px = x1 * radius;
  let py = y1 * radius;
  let pz = z1 * radius;
  let prevFade = smoothEnd(0);

  for (let step = 1; step <= subdivisions; step += 1) {
    const t = step / subdivisions;
    let ix = x1 + (x2 - x1) * t;
    let iy = y1 + (y2 - y1) * t;
    let iz = z1 + (z2 - z1) * t;
    const len = Math.hypot(ix, iy, iz) || 1;
    ix = (ix / len) * radius;
    iy = (iy / len) * radius;
    iz = (iz / len) * radius;
    const curFade = smoothEnd(t);

    outPos.push(px, py, pz, ix, iy, iz);
    outFade.push(prevFade, curFade);
    px = ix;
    py = iy;
    pz = iz;
    prevFade = curFade;
  }
}

/**
 * Build a 10×10 curved spherical mesh whose UV coordinates are solved analytically
 * from Stellarium's 3 exact Hipparcos anchor stars `(u, v) <-> J2000 (ra, dec)`.
 * Eliminates tangent-plane distortion across wide 40°–55° constellations and aligns
 * every figure pixel-accurately onto its real 3D stars on the celestial sphere.
 */
function buildAnchoredSphericalArtGeometry(
  spec: ConstellationArtSpec,
  radius: number,
  segments = 10
): THREE.BufferGeometry {
  const [a0, a1, a2] = spec.anchors;
  const p0 = new THREE.Vector3(...equatorialToCartesian(a0.ra, a0.dec, 1)).normalize();
  const p1 = new THREE.Vector3(...equatorialToCartesian(a1.ra, a1.dec, 1)).normalize();
  const p2 = new THREE.Vector3(...equatorialToCartesian(a2.ra, a2.dec, 1)).normalize();

  const center = new THREE.Vector3().add(p0).add(p1).add(p2).normalize();
  const worldUp =
    Math.abs(center.y) > 0.92 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0);
  const tangentE = new THREE.Vector3().crossVectors(worldUp, center).normalize();
  const tangentN = new THREE.Vector3().crossVectors(center, tangentE).normalize();

  const gnomonic = (p: THREE.Vector3): [number, number] => {
    const denom = Math.max(0.18, p.dot(center));
    return [p.dot(tangentE) / denom, p.dot(tangentN) / denom];
  };

  const [x0, y0] = gnomonic(p0);
  const [x1, y1] = gnomonic(p1);
  const [x2, y2] = gnomonic(p2);

  const du1 = a1.u - a0.u;
  const dv1 = a1.v - a0.v;
  const du2 = a2.u - a0.u;
  const dv2 = a2.v - a0.v;
  const det = du1 * dv2 - du2 * dv1;
  const safeDet = Math.abs(det) < 1e-6 ? 1e-6 : det;

  const mA = ((x1 - x0) * dv2 - (x2 - x0) * dv1) / safeDet;
  const mB = (du1 * (x2 - x0) - du2 * (x1 - x0)) / safeDet;
  const mC = ((y1 - y0) * dv2 - (y2 - y0) * dv1) / safeDet;
  const mD = (du1 * (y2 - y0) - du2 * (y1 - y0)) / safeDet;

  const vertsPerRow = segments + 1;
  const positions = new Float32Array(vertsPerRow * vertsPerRow * 3);
  const uvs = new Float32Array(vertsPerRow * vertsPerRow * 2);
  const indices: number[] = [];

  const tmpDir = new THREE.Vector3();
  let vIdx = 0;
  for (let iy = 0; iy <= segments; iy += 1) {
    const v = iy / segments;
    for (let ix = 0; ix <= segments; ix += 1) {
      const u = ix / segments;
      const du = u - a0.u;
      const dv = v - a0.v;
      const tx = x0 + mA * du + mB * dv;
      const ty = y0 + mC * du + mD * dv;

      tmpDir
        .copy(center)
        .addScaledVector(tangentE, tx)
        .addScaledVector(tangentN, ty)
        .normalize()
        .multiplyScalar(radius);

      positions[vIdx * 3] = tmpDir.x;
      positions[vIdx * 3 + 1] = tmpDir.y;
      positions[vIdx * 3 + 2] = tmpDir.z;
      uvs[vIdx * 2] = u;
      uvs[vIdx * 2 + 1] = v;
      vIdx += 1;
    }
  }

  for (let iy = 0; iy < segments; iy += 1) {
    for (let ix = 0; ix < segments; ix += 1) {
      const i00 = iy * vertsPerRow + ix;
      const i10 = i00 + 1;
      const i01 = i00 + vertsPerRow;
      const i11 = i01 + 1;
      indices.push(i00, i10, i11, i00, i11, i01);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  return geometry;
}

let r2ConstellationProbePromise: Promise<boolean> | null = null;

function probeR2ConstellationAvailability(): Promise<boolean> {
  if (!r2ConstellationProbePromise) {
    r2ConstellationProbePromise = loadOptionalTexture('textures/constellations/ori.webp')
      .then((tex) => {
        if (tex) {
          tex.dispose();
          return true;
        }
        return false;
      })
      .catch(() => false);
  }
  return r2ConstellationProbePromise;
}

function ConstellationArtMesh({
  spec,
  focused,
}: {
  spec: ConstellationArtSpec;
  focused: boolean;
}) {
  const [texture, setTexture] = useState<THREE.Texture | null>(null);
  const matRef = useRef<THREE.ShaderMaterial | null>(null);
  const opacityRef = useRef(0.28);

  useEffect(() => {
    let cancelled = false;
    let loaded: THREE.Texture | null = null;

    void (async () => {
      const useR2 = await probeR2ConstellationAvailability();
      if (!useR2 || cancelled) return;
      const tex = await loadOptionalTexture(spec.texturePath);
      if (cancelled) {
        tex?.dispose();
        return;
      }
      if (tex) {
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.wrapS = THREE.ClampToEdgeWrapping;
        tex.wrapT = THREE.ClampToEdgeWrapping;
        loaded = tex;
        setTexture(tex);
      }
    })();

    return () => {
      cancelled = true;
      loaded?.dispose();
    };
  }, [spec.texturePath]);

  const geometry = useMemo(
    () => buildAnchoredSphericalArtGeometry(spec, CONSTELLATION_ART_RADIUS, 10),
    [spec]
  );

  const material = useMemo(() => {
    return new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.NormalBlending,
      uniforms: {
        uMap: { value: texture },
        uHasMap: { value: texture ? 1.0 : 0.0 },
        uOpacity: { value: 0.28 },
      },
      vertexShader: /* glsl */ `
        ${LOGDEPTHBUF_VERTEX_PARS}
        varying vec2 vUv;

        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          ${LOGDEPTHBUF_VERTEX_MAIN}
        }
      `,
      fragmentShader: /* glsl */ `
        ${LOGDEPTHBUF_FRAGMENT_PARS}
        uniform sampler2D uMap;
        uniform float uHasMap;
        uniform float uOpacity;
        varying vec2 vUv;

        void main() {
          if (uHasMap < 0.5) discard;
          vec4 tex = texture2D(uMap, vUv);
          if (tex.a < 0.015) discard;

          // Gentle misted edge fade near UV boundaries so figures emerge seamlessly from deep space
          float edgeX = smoothstep(0.0, 0.05, vUv.x) * (1.0 - smoothstep(0.95, 1.0, vUv.x));
          float edgeY = smoothstep(0.0, 0.05, vUv.y) * (1.0 - smoothstep(0.95, 1.0, vUv.y));
          float edgeMask = edgeX * edgeY;

          // Matte antique silver-grey classical atlas ink (non-fluorescent, sub-bloom linear HDR)
          vec3 matteSilver = clamp(tex.rgb * vec3(0.84, 0.88, 0.94) * 0.72, vec3(0.0), vec3(0.55));
          float alpha = clamp(tex.a * edgeMask * uOpacity, 0.0, 0.62);
          gl_FragColor = vec4(matteSilver, alpha);
          ${LOGDEPTHBUF_FRAGMENT_MAIN}
        }
      `,
    });
  }, [texture]);

  useEffect(() => {
    matRef.current = material;
    return () => {
      if (matRef.current === material) {
        matRef.current = null;
      }
      material.dispose();
    };
  }, [material]);

  useEffect(() => {
    return () => {
      geometry.dispose();
    };
  }, [geometry]);

  useFrame((_state, rawDelta) => {
    const mat = matRef.current;
    if (!mat) return;
    const dt = Math.min(rawDelta, 0.1);
    const target = focused ? 0.48 : 0.28;
    opacityRef.current += (target - opacityRef.current) * (1 - Math.exp(-dt * 6));
    mat.uniforms.uOpacity.value = opacityRef.current;
  });

  if (!texture) return null;

  return (
    <mesh
      name={`constellation-art-${spec.id.toLowerCase()}`}
      geometry={geometry}
      material={material}
      renderOrder={1}
      raycast={NO_RAYCAST}
    />
  );
}

function createCircleRingGeometry(
  rx: number,
  ry: number,
  segments = 36,
  tilt = 0
): THREE.BufferGeometry {
  const pts: THREE.Vector3[] = [];
  const ct = Math.cos(tilt);
  const st = Math.sin(tilt);
  for (let i = 0; i <= segments; i += 1) {
    const a = (i / segments) * Math.PI * 2;
    const lx = Math.cos(a) * rx;
    const ly = Math.sin(a) * ry;
    pts.push(new THREE.Vector3(lx * ct - ly * st, lx * st + ly * ct, 0));
  }
  return new THREE.BufferGeometry().setFromPoints(pts);
}

function createCrosshairReticleGeometry(size: number): THREE.BufferGeometry {
  const s = size;
  const t = size * 1.45;
  const positions = new Float32Array([
    0, s * 0.55, 0, 0, t, 0,
    0, -s * 0.55, 0, 0, -t, 0,
    s * 0.55, 0, 0, t, 0, 0,
    -s * 0.55, 0, 0, -t, 0, 0,
  ]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  return geo;
}

/**
 * Lightweight Stellarium/OpenNGC chart symbol rendered in 3D spherical parallax space.
 */
function AtlasCatalogLandmark({
  item,
  showLabels,
}: {
  item: AtlasCatalogObject;
  showLabels: boolean;
}) {
  const position = useMemo(
    () => equatorialToCartesian(item.raHours, item.decDeg, item.shellRadius),
    [item.raHours, item.decDeg, item.shellRadius]
  );

  const quaternion = useMemo(() => {
    const pos = new THREE.Vector3(position[0], position[1], position[2]);
    const mat = new THREE.Matrix4().lookAt(pos, new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 1, 0));
    return new THREE.Quaternion().setFromRotationMatrix(mat);
  }, [position]);

  const symbol = useMemo(() => {
    if (item.kind === 'galaxy') {
      const outerGeo = createCircleRingGeometry(2.4, 1.3, 32, item.tilt ?? 0.35);
      const innerGeo = createCircleRingGeometry(1.5, 0.8, 28, item.tilt ?? 0.35);
      const mat = new THREE.LineBasicMaterial({
        color: '#CBD5E1',
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
      });
      const outerLine = new THREE.Line(outerGeo, mat);
      const innerLine = new THREE.Line(innerGeo, mat);
      outerLine.raycast = NO_RAYCAST;
      innerLine.raycast = NO_RAYCAST;
      return { geos: [outerGeo, innerGeo], mats: [mat], lines: [outerLine, innerLine] };
    }

    if (item.kind === 'globular') {
      const ringGeo = createCircleRingGeometry(1.45, 1.45, 28, 0);
      const crossGeo = createCrosshairReticleGeometry(1.3);
      const mat = new THREE.LineBasicMaterial({
        color: '#FBBF24',
        transparent: true,
        opacity: 0.52,
        depthWrite: false,
      });
      const ringLine = new THREE.Line(ringGeo, mat);
      const crossLine = new THREE.LineSegments(crossGeo, mat);
      ringLine.raycast = NO_RAYCAST;
      crossLine.raycast = NO_RAYCAST;
      return { geos: [ringGeo, crossGeo], mats: [mat], lines: [ringLine, crossLine] };
    }

    if (item.kind === 'open_cluster') {
      const ringGeo = createCircleRingGeometry(1.55, 1.55, 24, 0);
      const mat = new THREE.LineDashedMaterial({
        color: '#FDE68A',
        dashSize: 0.55,
        gapSize: 0.45,
        transparent: true,
        opacity: 0.5,
        depthWrite: false,
      });
      const line = new THREE.Line(ringGeo, mat);
      line.computeLineDistances();
      line.raycast = NO_RAYCAST;
      return { geos: [ringGeo], mats: [mat], lines: [line] };
    }

    // Nebula: delicate rounded frame
    const ringGeo = createCircleRingGeometry(2.1, 1.75, 24, 0.2);
    const mat = new THREE.LineBasicMaterial({
      color: '#93C5FD',
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    const line = new THREE.Line(ringGeo, mat);
    line.raycast = NO_RAYCAST;
    return { geos: [ringGeo], mats: [mat], lines: [line] };
  }, [item.kind, item.tilt]);

  useEffect(() => {
    return () => {
      for (const g of symbol.geos) g.dispose();
      for (const m of symbol.mats) m.dispose();
    };
  }, [symbol]);

  return (
    <group position={position} quaternion={quaternion}>
      {symbol.lines.map((obj, idx) => (
        <primitive key={idx} object={obj} />
      ))}
      {showLabels && (
        <Html position={[0, 2.3, 0]} center zIndexRange={[10, 0]} style={{ pointerEvents: 'none' }}>
          <span
            className="pointer-events-none select-none whitespace-nowrap text-[9px] font-light tracking-wide text-stone-300/75"
            style={{ textShadow: '0 1px 4px rgba(0,0,0,0.95)' }}
          >
            {item.label}
          </span>
        </Html>
      )}
    </group>
  );
}

interface DeepSkyMarkerProps {
  node: CelestialNode;
  position: [number, number, number];
  beaconState: CelestialBeaconState;
  isSelected: boolean;
  isHovered: boolean;
  showHtmlOverlays: boolean;
  reducedMotion: boolean;
}

function DeepSkyObjectMarker({
  node,
  position,
  beaconState,
  isSelected,
  isHovered,
  showHtmlOverlays,
  reducedMotion,
}: DeepSkyMarkerProps) {
  const groupRef = useRef<THREE.Group>(null);
  const pulseRingRef = useRef<THREE.Object3D>(null);
  const elapsedRef = useRef(0);

  const quaternion = useMemo(() => {
    const pos = new THREE.Vector3(position[0], position[1], position[2]);
    const lookMatrix = new THREE.Matrix4().lookAt(
      pos,
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 1, 0)
    );
    return new THREE.Quaternion().setFromRotationMatrix(lookMatrix);
  }, [position]);

  const visuals = useMemo(() => {
    const isLit = beaconState === 'lit';
    const isDraft = beaconState === 'draft_only';
    const ringRadius = node.category === 'blackhole' ? 2.4 : 1.85;
    const ringGeo = createCircleRingGeometry(ringRadius, ringRadius, 40, 0);
    const crossGeo = createCrosshairReticleGeometry(ringRadius * 0.9);
    const hitGeo = new THREE.SphereGeometry(4.6, 12, 12);

    const ringMat = new THREE.LineBasicMaterial({
      color: isDraft ? '#F59E0B' : isLit ? '#E0F2FE' : '#94A3B8',
      transparent: true,
      opacity: isLit ? 0.8 : isDraft ? 0.72 : 0.42,
      depthWrite: false,
    });
    const crossMat = new THREE.LineBasicMaterial({
      color: isDraft ? '#FBBF24' : node.accentColor,
      transparent: true,
      opacity: isLit ? 0.68 : 0.36,
      depthWrite: false,
    });
    const hitMat = new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0,
      depthWrite: false,
      colorWrite: false,
    });

    const ringLine = new THREE.Line(ringGeo, ringMat);
    const crossLine = new THREE.LineSegments(crossGeo, crossMat);
    ringLine.raycast = NO_RAYCAST;
    crossLine.raycast = NO_RAYCAST;

    return {
      ringGeo,
      ringMat,
      ringLine,
      crossGeo,
      crossMat,
      crossLine,
      hitGeo,
      hitMat,
    };
  }, [beaconState, node.accentColor, node.category]);

  useEffect(() => {
    return () => {
      visuals.ringGeo.dispose();
      visuals.ringMat.dispose();
      visuals.crossGeo.dispose();
      visuals.crossMat.dispose();
      visuals.hitGeo.dispose();
      visuals.hitMat.dispose();
    };
  }, [visuals]);

  useFrame((_state, delta) => {
    const dt = Math.min(delta, 0.1);
    elapsedRef.current += dt;

    if (pulseRingRef.current) {
      if (reducedMotion) {
        pulseRingRef.current.scale.setScalar(isSelected || isHovered ? 1.18 : 1);
      } else {
        const freqHz =
          node.category === 'pulsar'
            ? Math.min(node.maxPulseHz ?? 2.0, 2.5)
            : 0.45;
        const wave = Math.sin(elapsedRef.current * freqHz * Math.PI * 2);
        const amp = node.category === 'pulsar' ? 0.14 : 0.06;
        const baseScale = isSelected ? 1.22 : isHovered ? 1.15 : 1.0;
        pulseRingRef.current.scale.setScalar(baseScale + wave * amp);
      }
    }
  });

  const showLabel =
    showHtmlOverlays && !isSelected && (isHovered || beaconState === 'lit');

  return (
    <group ref={groupRef} position={position} quaternion={quaternion}>
      <mesh
        geometry={visuals.hitGeo}
        material={visuals.hitMat}
        onPointerOver={(event) => {
          event.stopPropagation();
          document.body.style.cursor = 'pointer';
          useCosmicStore.getState().setHoveredBody(node.id);
        }}
        onPointerOut={(event) => {
          event.stopPropagation();
          document.body.style.cursor = 'auto';
          if (useCosmicStore.getState().hoveredBodyId === node.id) {
            useCosmicStore.getState().setHoveredBody(null);
          }
        }}
        onClick={(event) => {
          event.stopPropagation();
          if (event.delta > 4) return;
          const store = useCosmicStore.getState();
          if (store.drawerTempHidden && store.selectedBodyId === node.id) return;
          store.selectBody(node.id);
        }}
      />

      <group ref={pulseRingRef}>
        <primitive object={visuals.ringLine} />
      </group>
      <primitive object={visuals.crossLine} />

      {showLabel && (
        <Html position={[0, 2.6, 0]} center zIndexRange={[10, 0]} style={{ pointerEvents: 'none' }}>
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              useCosmicStore.getState().selectBody(node.id);
            }}
            className={`pointer-events-auto flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border px-2 py-0.5 text-left transition-colors ${
              isHovered
                ? 'border-sky-300/60 bg-[rgba(10,14,24,0.9)] text-white shadow-lg backdrop-blur-md'
                : 'border-white/15 bg-[rgba(8,10,16,0.72)] text-stone-100 backdrop-blur-sm hover:border-white/35'
            }`}
          >
            <span
              className="h-1.5 w-1.5 rounded-full"
              style={{
                backgroundColor:
                  beaconState === 'draft_only'
                    ? '#F59E0B'
                    : beaconState === 'lit'
                      ? node.accentColor
                      : '#64748B',
              }}
            />
            <span className="text-[10.5px] font-medium tracking-wide">{node.nameZh}</span>
            <span className="font-mono text-[9px] tracking-[0.1em] text-stone-400">
              {node.nameEn}
            </span>
          </button>
        </Html>
      )}
    </group>
  );
}

/**
 * 3D Stereoscopic Deep Space All-Sky Observatory (strictly modeled after
 * `docs/references/deep_space_sphere_v2.png`):
 * - Real photographic R2 `milky_way_albedo_2k.webp` sky dome properly linear-decoded & J2000-aligned
 * - Multi-depth 3D parallax star shell (J2000 catalog + dense Galactic-band micro-star clouds)
 * - Stellarium/OpenNGC 3D deep-sky catalog symbols & ultra-fine constellation web
 * - Sagittarius Galactic Core warp portal & interactive Cosmographia DSO nodes
 */
export function DeepSpaceSphere() {
  const { gl } = useThree();
  const { tier, reducedMotion } = usePerformanceTier();

  const deepSpaceLayers = useCosmicStore((s) => s.deepSpaceLayers);
  const selectedBodyId = useCosmicStore((s) => s.selectedBodyId);
  const hoveredBodyId = useCosmicStore((s) => s.hoveredBodyId);
  const indexItems = useCosmicStore((s) => s.indexItems);
  const indexLoaded = useCosmicStore((s) => s.indexLoaded);
  const isAdminAuthenticated = useCosmicStore((s) => s.isAdminAuthenticated);
  const starMapOpen = useCosmicStore((s) => s.starMapOpen);
  const creditsOpen = useCosmicStore((s) => s.creditsOpen);
  const adminAuthModalOpen = useCosmicStore((s) => s.adminAuthModalOpen);
  const adminConsoleOpen = useCosmicStore((s) => s.adminConsoleOpen);
  const transitionState = useCosmicStore((s) => s.transitionState);

  const hideHtmlOverlays =
    starMapOpen ||
    creditsOpen ||
    adminAuthModalOpen ||
    adminConsoleOpen ||
    transitionState !== 'idle';

  const elapsedRef = useRef(0);
  const lastCursorUpdateRef = useRef(-1);
  const lookDirRef = useRef(new THREE.Vector3());
  const prevCursorRef = useRef({
    raHours: Number.NaN,
    decDeg: Number.NaN,
    fovDeg: Number.NaN,
    limitingMag: Number.NaN,
  });

  const galacticCoreOuterRingRef = useRef<THREE.Object3D>(null);
  const starMaterialRef = useRef<THREE.ShaderMaterial | null>(null);

  const [milkyWayTex, setMilkyWayTex] = useState<THREE.Texture | null>(null);
  const [focusedConstellationId, setFocusedConstellationId] = useState<string | null>('Sgr');

  // Track active constellation focus dispatched by PlanetRail so its engraving gently highlights
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onFocusConstellation = (event: Event) => {
      const detail = (event as CustomEvent<{ id?: string }>).detail;
      if (detail?.id) {
        setFocusedConstellationId(detail.id);
      }
    };
    window.addEventListener('cosmographia:focus-constellation', onFocusConstellation);
    return () => {
      window.removeEventListener('cosmographia:focus-constellation', onFocusConstellation);
    };
  }, []);

  // Load real R2 2K Milky Way all-sky panorama aligned to exact J2000 Galactic coordinates
  useEffect(() => {
    let cancelled = false;
    let loaded: THREE.Texture | null = null;

    void loadOptionalTexture('textures/milky_way_albedo_2k.webp').then((tex) => {
      if (cancelled) {
        tex?.dispose();
        return;
      }
      if (tex) {
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.ClampToEdgeWrapping;
        loaded = tex;
        setMilkyWayTex(tex);
      }
    });

    return () => {
      cancelled = true;
      loaded?.dispose();
    };
  }, []);

  // --- 1. Photographic J2000-Aligned Milky Way Panorama Sky Dome (with linear->sRGB colorspace fix) ---
  const skyDome = useMemo(() => {
    const ngpEq = galacticToEquatorial(0, 90);
    const gcEq = galacticToEquatorial(0, 0);
    const ngpTuple = equatorialToCartesian(ngpEq.raHours, ngpEq.decDeg, 1);
    const gcTuple = equatorialToCartesian(gcEq.raHours, gcEq.decDeg, 1);

    const ngpVec = new THREE.Vector3(ngpTuple[0], ngpTuple[1], ngpTuple[2]).normalize();
    const gcVec = new THREE.Vector3(gcTuple[0], gcTuple[1], gcTuple[2]).normalize();
    const eastVec = new THREE.Vector3().crossVectors(ngpVec, gcVec).normalize();

    const geometry = new THREE.SphereGeometry(SKY_DOME_RADIUS, 72, 48);
    const material = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uMap: { value: milkyWayTex },
        uHasMap: { value: milkyWayTex ? 1.0 : 0.0 },
        uNorthGalacticPole: { value: ngpVec },
        uGalacticCoreDir: { value: gcVec },
        uGalacticEastDir: { value: eastVec },
      },
      vertexShader: /* glsl */ `
        ${LOGDEPTHBUF_VERTEX_PARS}
        varying vec3 vWorldDir;

        void main() {
          vWorldDir = normalize(position);
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          ${LOGDEPTHBUF_VERTEX_MAIN}
        }
      `,
      fragmentShader: /* glsl */ `
        ${LOGDEPTHBUF_FRAGMENT_PARS}
        uniform sampler2D uMap;
        uniform float uHasMap;
        uniform vec3 uNorthGalacticPole;
        uniform vec3 uGalacticCoreDir;
        uniform vec3 uGalacticEastDir;
        varying vec3 vWorldDir;

        const float PI_VAL = 3.14159265359;

        float hash31(vec3 p) {
          p = fract(p * 0.3183099 + 0.1);
          p *= 17.0;
          return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
        }

        float noise3(vec3 x) {
          vec3 i = floor(x);
          vec3 f = fract(x);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(
              mix(hash31(i + vec3(0,0,0)), hash31(i + vec3(1,0,0)), f.x),
              mix(hash31(i + vec3(0,1,0)), hash31(i + vec3(1,1,0)), f.x),
              f.y
            ),
            mix(
              mix(hash31(i + vec3(0,0,1)), hash31(i + vec3(1,0,1)), f.x),
              mix(hash31(i + vec3(0,1,1)), hash31(i + vec3(1,1,1)), f.x),
              f.y
            ),
            f.z
          );
        }

        float fbm(vec3 p) {
          float v = 0.0;
          float amp = 0.5;
          for (int i = 0; i < 4; i++) {
            v += amp * noise3(p);
            p *= 2.06;
            amp *= 0.5;
          }
          return v;
        }

        void main() {
          vec3 dir = normalize(vWorldDir);
          float sinB = clamp(dot(dir, uNorthGalacticPole), -1.0, 1.0);
          float galLat = asin(sinB);
          float coreProj = dot(dir, uGalacticCoreDir);
          float eastProj = dot(dir, uGalacticEastDir);

          // Deep charcoal-black observatory sky floor matching deep_space_sphere_v2.png
          vec3 baseSky = vec3(0.0022, 0.0026, 0.0042);

          if (uHasMap > 0.5) {
            // uMap is SRGBColorSpace -> WebGL2 decodes to linear RGB automatically.
            // Stay in LINEAR HDR (< 0.68) so EffectComposer encodes sRGB once with zero double-gamma or Bloom bloat.
            float galLon = atan(eastProj, coreProj);
            float u = fract(0.5 - galLon / (2.0 * PI_VAL));
            float v = clamp(galLat / PI_VAL + 0.5, 0.002, 0.998);
            vec3 texCol = texture2D(uMap, vec2(u, v)).rgb;

            float luma = dot(texCol, vec3(0.2126, 0.7152, 0.0722));
            float bandFocus = exp(-galLat * galLat * 10.5);
            float coreWarmth = pow(max(coreProj, 0.0), 3.2) * bandFocus;
            float lift = smoothstep(0.003, 0.032, luma);
            // Warm bronze-gold Milky Way galactic center contrasting softly with cool silver-grey constellation art
            vec3 warmCoreGrade = texCol * mix(vec3(1.18, 0.96, 0.76), vec3(1.52, 1.06, 0.62), coreWarmth);
            vec3 naturalGrade = mix(texCol, warmCoreGrade, 0.56);
            vec3 col = baseSky + clamp(naturalGrade * (0.48 + 1.55 * bandFocus + 1.15 * coreWarmth) * lift, vec3(0.0), vec3(0.62));

            gl_FragColor = vec4(col, 1.0);
            ${LOGDEPTHBUF_FRAGMENT_MAIN}
            return;
          }

          // High-contrast procedural Milky Way dust rift fallback (linear RGB)
          float bandProfile = exp(-galLat * galLat * 26.0);
          float coreBulge = pow(max(coreProj, 0.0), 4.5);
          float clouds = fbm(dir * 6.5);
          float fineDust = fbm(dir * 16.5 + vec3(3.1, 1.7, 4.9));
          float darkRift = smoothstep(0.36, 0.72, fineDust) * exp(-galLat * galLat * 100.0);

          vec3 milkGold = vec3(0.24, 0.16, 0.10) * bandProfile * (0.35 + 1.25 * coreBulge) * smoothstep(0.24, 0.82, clouds);
          vec3 col = baseSky + milkGold * (1.0 - darkRift * 0.78);
          gl_FragColor = vec4(col, 1.0);
          ${LOGDEPTHBUF_FRAGMENT_MAIN}
        }
      `,
    });

    return { geometry, material };
  }, [milkyWayTex]);

  useEffect(() => {
    return () => {
      skyDome.geometry.dispose();
      skyDome.material.dispose();
    };
  }, [skyDome]);

  // --- 2. 3D Multi-Depth Stereoscopic Star Shell (J2000 Catalog + Dense Galactic Field) ---
  const starField = useMemo(() => {
    const extraDeepStars = tier === 'high' ? 8000 : tier === 'medium' ? 4500 : 1400;
    const catalogCount = STAR_CATALOG.length;
    const totalCount = catalogCount + extraDeepStars;

    const positions = new Float32Array(totalCount * 3);
    const colors = new Float32Array(totalCount * 3);
    const mags = new Float32Array(totalCount);
    const phases = new Float32Array(totalCount);

    const rng = createMulberry32(0x6a1a2026);

    // 2a. Authentic J2000 catalog stars distributed across genuine 3D radial depth
    // Brightest foreground stars sit closer (r ~ 132..165), fainter catalog stars deeper (r ~ 170..225)
    for (let i = 0; i < catalogCount; i += 1) {
      const star = STAR_CATALOG[i];
      const magNorm = THREE.MathUtils.clamp((star.mag + 1.5) / 8.0, 0, 1);
      const radialDepth = 132 + magNorm * 88 + (rng() - 0.5) * 14;
      const [x, y, z] = equatorialToCartesian(star.ra, star.dec, radialDepth);
      positions[i * 3] = x;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = z;

      const [r, g, b] = bvToRgb(star.bv);
      colors[i * 3] = r;
      colors[i * 3 + 1] = g;
      colors[i * 3 + 2] = b;

      mags[i] = star.mag;
      phases[i] = ((star.id * 0.6180339887) % 1) * Math.PI * 2;
    }

    // 2b. Dense Gaia/ESO-style deep-field micro-stars concentrated along the Galactic Plane
    for (let j = 0; j < extraDeepStars; j += 1) {
      const idx = catalogCount + j;
      const inBand = rng() < 0.72;
      const lDeg = rng() * 360;
      // Gaussian-like concentration near b = 0° (Milky Way plane)
      const u1 = Math.max(1e-5, rng());
      const gauss = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * rng());
      const bDeg = inBand
        ? THREE.MathUtils.clamp(gauss * 11.5, -88, 88)
        : Math.asin(2 * rng() - 1) * (180 / Math.PI);

      const eq = galacticToEquatorial(lDeg, bDeg);
      const radialDepth = 165 + rng() * 92;
      const [x, y, z] = equatorialToCartesian(eq.raHours, eq.decDeg, radialDepth);

      positions[idx * 3] = x;
      positions[idx * 3 + 1] = y;
      positions[idx * 3 + 2] = z;

      // Realistic faint stellar color temperature mix (warm K/G in bulge, blue-white in spiral arms)
      const nearCore = Math.min(lDeg, 360 - lDeg) < 42 && Math.abs(bDeg) < 16;
      const bv = nearCore ? 0.5 + rng() * 0.9 : -0.15 + rng() * 1.15;
      const [r, g, b] = bvToRgb(bv);
      colors[idx * 3] = r;
      colors[idx * 3 + 1] = g;
      colors[idx * 3 + 2] = b;

      mags[idx] = 4.8 + Math.pow(rng(), 0.7) * 3.8;
      phases[idx] = rng() * Math.PI * 2;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    geometry.setAttribute('aMag', new THREE.BufferAttribute(mags, 1));
    geometry.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));

    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: Math.min(gl.getPixelRatio(), 2) },
        uTwinkle: { value: reducedMotion ? 0 : 1 },
      },
      vertexShader: /* glsl */ `
        ${LOGDEPTHBUF_VERTEX_PARS}
        attribute vec3 aColor;
        attribute float aMag;
        attribute float aPhase;

        uniform float uTime;
        uniform float uPixelRatio;
        uniform float uTwinkle;

        varying vec3 vColor;
        varying float vBrightness;

        void main() {
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mvPosition;

          // Perspective-aware 3D star sizing enhances true stereoscopic depth when zooming/orbiting
          float distScale = clamp(185.0 / max(40.0, -mvPosition.z), 0.7, 1.65);
          float normMag = clamp((8.6 - aMag) / 10.0, 0.0, 1.0);
          float twinkle = 1.0 + uTwinkle * 0.06 * sin(uTime * 1.5 + aPhase);
          float baseSize = mix(1.0, 8.8, pow(normMag, 2.35)) * distScale;

          gl_PointSize = clamp(baseSize * uPixelRatio * twinkle, 0.9, 16.0);
          vColor = aColor;
          vBrightness = mix(0.24, 1.18, pow(normMag, 1.45)) * twinkle;

          ${LOGDEPTHBUF_VERTEX_MAIN}
        }
      `,
      fragmentShader: /* glsl */ `
        ${LOGDEPTHBUF_FRAGMENT_PARS}
        varying vec3 vColor;
        varying float vBrightness;

        void main() {
          vec2 uv = gl_PointCoord - vec2(0.5);
          float dist = length(uv);
          if (dist > 0.5) discard;

          float core = exp(-dist * dist * 58.0);
          float halo = exp(-dist * dist * 14.0) * 0.36;
          float brightGate = smoothstep(0.78, 1.12, vBrightness);
          float spikeH = exp(-abs(uv.y) * 48.0) * exp(-abs(uv.x) * 8.5) * brightGate * 0.5;
          float spikeV = exp(-abs(uv.x) * 48.0) * exp(-abs(uv.y) * 8.5) * brightGate * 0.5;
          float alpha = clamp((core + halo + spikeH + spikeV) * vBrightness, 0.0, 1.0);

          vec3 finalColor = mix(vColor, vec3(1.0), core * 0.65);
          gl_FragColor = vec4(finalColor * (1.0 + core * 0.3), alpha);

          ${LOGDEPTHBUF_FRAGMENT_MAIN}
        }
      `,
    });

    return { geometry, material };
  }, [gl, reducedMotion, tier]);

  useEffect(() => {
    starMaterialRef.current = starField.material;
    return () => {
      if (starMaterialRef.current === starField.material) {
        starMaterialRef.current = null;
      }
      starField.geometry.dispose();
      starField.material.dispose();
    };
  }, [starField]);

  // --- 3. Misted, Endpoint-Faded Ultra-Fine Constellation Stick Lines & Classical Engraving Patches ---
  const constellationGeometry = useMemo(() => {
    const stickPositions: number[] = [];
    const stickFades: number[] = [];

    for (const constellation of CONSTELLATIONS) {
      for (const [from, to] of constellation.lines) {
        appendMistedSphericalArc(
          stickPositions,
          stickFades,
          from,
          to,
          CONSTELLATION_LINE_RADIUS,
          8
        );
      }
    }

    const stickGeo = new THREE.BufferGeometry();
    stickGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array(stickPositions), 3)
    );
    stickGeo.setAttribute(
      'aEdgeFade',
      new THREE.BufferAttribute(new Float32Array(stickFades), 1)
    );
    const stickMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uColor: { value: new THREE.Color('#B8C4D4') },
        uOpacity: { value: 0.145 },
      },
      vertexShader: /* glsl */ `
        ${LOGDEPTHBUF_VERTEX_PARS}
        attribute float aEdgeFade;
        varying float vEdgeFade;

        void main() {
          vEdgeFade = aEdgeFade;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          ${LOGDEPTHBUF_VERTEX_MAIN}
        }
      `,
      fragmentShader: /* glsl */ `
        ${LOGDEPTHBUF_FRAGMENT_PARS}
        uniform vec3 uColor;
        uniform float uOpacity;
        varying float vEdgeFade;

        void main() {
          float alpha = vEdgeFade * uOpacity;
          if (alpha < 0.004) discard;
          gl_FragColor = vec4(uColor, alpha);
          ${LOGDEPTHBUF_FRAGMENT_MAIN}
        }
      `,
    });
    const stickLines = new THREE.LineSegments(stickGeo, stickMat);
    stickLines.raycast = NO_RAYCAST;

    const labelAnchors = CONSTELLATIONS.map((c) => ({
      id: c.id,
      nameEn: c.nameEn,
      nameZh: c.nameZh,
      position: toVec3(c.center, CONSTELLATION_LINE_RADIUS),
    }));

    return { stickGeo, stickMat, stickLines, labelAnchors };
  }, []);

  useEffect(() => {
    return () => {
      constellationGeometry.stickGeo.dispose();
      constellationGeometry.stickMat.dispose();
    };
  }, [constellationGeometry]);

  // --- 4. Galactic Core Target Reticle & Warp Portal (Sagittarius A*) ---
  const galacticCoreVisuals = useMemo(() => {
    const pos = equatorialToCartesian(
      GALACTIC_CORE_RA,
      GALACTIC_CORE_DEC,
      GALACTIC_CORE_RADIUS
    );
    const posVec = new THREE.Vector3(pos[0], pos[1], pos[2]);
    const lookMatrix = new THREE.Matrix4().lookAt(
      posVec,
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 1, 0)
    );
    const quaternion = new THREE.Quaternion().setFromRotationMatrix(lookMatrix);

    const outerRingGeo = createCircleRingGeometry(3.2, 3.2, 56, 0);
    const outerRingMat = new THREE.LineBasicMaterial({
      color: '#FBBF24',
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    const outerRingLine = new THREE.Line(outerRingGeo, outerRingMat);
    outerRingLine.raycast = NO_RAYCAST;

    const innerRingGeo = createCircleRingGeometry(1.75, 1.75, 44, 0);
    const innerRingMat = new THREE.LineBasicMaterial({
      color: '#FDE68A',
      transparent: true,
      opacity: 0.82,
      depthWrite: false,
    });
    const innerRingLine = new THREE.Line(innerRingGeo, innerRingMat);
    innerRingLine.raycast = NO_RAYCAST;

    const crossGeo = createCrosshairReticleGeometry(3.2);
    const crossLine = new THREE.LineSegments(crossGeo, outerRingMat);
    crossLine.raycast = NO_RAYCAST;

    return {
      position: pos,
      quaternion,
      outerRingGeo,
      outerRingMat,
      outerRingLine,
      innerRingGeo,
      innerRingMat,
      innerRingLine,
      crossGeo,
      crossLine,
    };
  }, []);

  useEffect(() => {
    return () => {
      galacticCoreVisuals.outerRingGeo.dispose();
      galacticCoreVisuals.outerRingMat.dispose();
      galacticCoreVisuals.innerRingGeo.dispose();
      galacticCoreVisuals.innerRingMat.dispose();
      galacticCoreVisuals.crossGeo.dispose();
    };
  }, [galacticCoreVisuals]);

  // --- 5. Cosmographia Interactive Deep-Sky Markers ---
  const deepSkyNodes = useMemo(
    () =>
      getCelestialsByView('milky_way').filter(
        (node) => Boolean(node.equatorial) && node.id !== 'sagittarius_a' && node.id !== 'milky_way'
      ),
    []
  );

  const contentModeEnabled = useCosmicStore((s) => s.contentModeEnabled);

  const beaconStates = useMemo<Record<string, CelestialBeaconState>>(() => {
    const map: Record<string, CelestialBeaconState> = {};
    if (!contentModeEnabled) {
      for (const node of deepSkyNodes) {
        map[node.id] = 'lit';
      }
      return map;
    }
    for (const node of deepSkyNodes) {
      map[node.id] = 'uncharted';
    }
    if (!indexLoaded) return map;

    for (const item of indexItems) {
      if (!(item.celestial_id in map)) continue;
      if (item.status === 'published' && item.visibility !== 'admin_only') {
        map[item.celestial_id] = 'lit';
      } else if (isAdminAuthenticated && map[item.celestial_id] !== 'lit') {
        map[item.celestial_id] = 'draft_only';
      }
    }
    return map;
  }, [deepSkyNodes, contentModeEnabled, indexItems, indexLoaded, isAdminAuthenticated]);

  const visibleDeepSkyMarkers = useMemo(() => {
    if (!deepSpaceLayers.deepSkyMarkers) return [];

    return deepSkyNodes
      .filter((node) => {
        if (!contentModeEnabled || !deepSpaceLayers.onlyRecorded) return true;
        return (beaconStates[node.id] ?? 'uncharted') !== 'uncharted';
      })
      .map((node, i) => {
        const eq = node.equatorial!;
        // Slight radial depth stagger (120..144) for genuine 3D parallax
        const shellR = DEEP_SKY_MARKER_RADIUS + (i % 4) * 5.5;
        return {
          node,
          beaconState: beaconStates[node.id] ?? 'uncharted',
          position: equatorialToCartesian(eq.raHours, eq.decDeg, shellR),
        };
      });
  }, [
    beaconStates,
    contentModeEnabled,
    deepSkyNodes,
    deepSpaceLayers.deepSkyMarkers,
    deepSpaceLayers.onlyRecorded,
  ]);

  // --- 6. Render Loop: Twinkle, Reticle Pulse & Throttled J2000 Telemetry ---
  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.1);
    elapsedRef.current += dt;
    const t = elapsedRef.current;

    const starMat = starMaterialRef.current;
    if (starMat) {
      starMat.uniforms.uTime.value = reducedMotion ? 0 : t;
      starMat.uniforms.uTwinkle.value = reducedMotion ? 0 : 1;
      starMat.uniforms.uPixelRatio.value = Math.min(state.gl.getPixelRatio(), 2);
    }

    if (galacticCoreOuterRingRef.current) {
      if (reducedMotion) {
        galacticCoreOuterRingRef.current.scale.setScalar(1);
      } else {
        const pulse = 1 + Math.sin(t * 1.8) * 0.06;
        galacticCoreOuterRingRef.current.scale.setScalar(pulse);
      }
    }

    if (
      lastCursorUpdateRef.current < 0 ||
      t - lastCursorUpdateRef.current >= CURSOR_UPDATE_INTERVAL_SEC
    ) {
      state.camera.getWorldDirection(lookDirRef.current);
      const { raHours, decDeg } = cartesianToEquatorial(
        lookDirRef.current.x,
        lookDirRef.current.y,
        lookDirRef.current.z
      );

      const baseFov =
        state.camera instanceof THREE.PerspectiveCamera ? state.camera.fov : 82;
      const camDist = state.camera.position.length();
      const zoomFactor = THREE.MathUtils.clamp((camDist - 0.5) / 57.5, 0, 1);
      const fovDeg = Number(
        THREE.MathUtils.lerp(baseFov * 0.48, baseFov * 1.45, zoomFactor).toFixed(1)
      );
      const limitingMag = Number(
        THREE.MathUtils.lerp(10.6, 8.2, zoomFactor).toFixed(1)
      );

      const prev = prevCursorRef.current;
      const raDiff = Math.abs(raHours - prev.raHours);
      const wrappedRaDiff = Math.min(raDiff, 24 - raDiff);
      const decDiff = Math.abs(decDeg - prev.decDeg);
      const fovDiff = Math.abs(fovDeg - prev.fovDeg);
      const magDiff = Math.abs(limitingMag - prev.limitingMag);

      if (
        Number.isNaN(prev.raHours) ||
        wrappedRaDiff >= CURSOR_RA_EPS ||
        decDiff >= CURSOR_DEC_EPS ||
        fovDiff >= CURSOR_FOV_EPS ||
        magDiff >= CURSOR_MAG_EPS
      ) {
        prev.raHours = raHours;
        prev.decDeg = decDeg;
        prev.fovDeg = fovDeg;
        prev.limitingMag = limitingMag;
        lastCursorUpdateRef.current = t;

        useCosmicStore.getState().setDeepSpaceCursor({
          raHours,
          decDeg,
          fovDeg,
          limitingMag,
        });
      }
    }
  });

  return (
    <group name="deep-space-sphere">
      {/* Layer 0: Photographic J2000-Aligned R2 Milky Way All-Sky Panorama */}
      <mesh
        name="deep-space-sky-dome"
        geometry={skyDome.geometry}
        material={skyDome.material}
        raycast={NO_RAYCAST}
      />

      {/* Layer 1: 3D Multi-Depth Stereoscopic Star Shell (J2000 Catalog + Galactic Starfield) */}
      <points
        name="deep-space-star-catalog"
        geometry={starField.geometry}
        material={starField.material}
        raycast={NO_RAYCAST}
      />

      {/* Layer 2A: Planetarium-Precision 3-Star-Anchored Classical Constellation Art (Stellarium / Johan Meuris FAL 1.3) */}
      {deepSpaceLayers.constellationArt && (
        <group name="deep-space-constellation-engravings">
          {CONSTELLATION_ART_SPECS.map((spec) => (
            <ConstellationArtMesh
              key={spec.id}
              spec={spec}
              focused={focusedConstellationId === spec.id}
            />
          ))}
        </group>
      )}

      {/* Layer 2B: Subtle Stellarium/OpenNGC 3D Deep-Sky Catalog Symbols (toggleable via `deepSkyMarkers`) */}
      {deepSpaceLayers.deepSkyMarkers && (
        <group name="deep-space-atlas-symbols">
          {ATLAS_DEEP_SKY_OBJECTS.map((item) => (
            <AtlasCatalogLandmark
              key={item.id}
              item={item}
              showLabels={!hideHtmlOverlays}
            />
          ))}
        </group>
      )}

      {/* Layer 3: Ultra-Fine Stellarium-style Constellation Stick-Figure Web & Chinese Names */}
      {deepSpaceLayers.constellationLines && (
        <group name="deep-space-constellations">
          <primitive object={constellationGeometry.stickLines} />
          {!hideHtmlOverlays &&
            constellationGeometry.labelAnchors.map((anchor) => (
              <Html
                key={anchor.id}
                position={anchor.position}
                center
                zIndexRange={[10, 0]}
                style={{ pointerEvents: 'none' }}
              >
                <span
                  className="pointer-events-none select-none whitespace-nowrap text-[10px] font-light tracking-[0.16em] text-stone-400/75"
                  style={{ textShadow: '0 1px 4px rgba(0,0,0,0.95)' }}
                >
                  {anchor.nameZh}
                </span>
              </Html>
            ))}
        </group>
      )}

      {/* Layer 4: Sagittarius A* Galactic Core Target Reticle & Warp Portal */}
      <group
        name="deep-space-galactic-core"
        position={galacticCoreVisuals.position}
        quaternion={galacticCoreVisuals.quaternion}
      >
        <group ref={galacticCoreOuterRingRef}>
          <primitive object={galacticCoreVisuals.outerRingLine} />
        </group>
        <primitive object={galacticCoreVisuals.innerRingLine} />
        <primitive object={galacticCoreVisuals.crossLine} />

        {!hideHtmlOverlays && (
          <Html
            position={[0, 0, 0]}
            center
            zIndexRange={[10, 0]}
            style={{ pointerEvents: 'none' }}
          >
            <div className="pointer-events-none relative flex items-center justify-center">
              <div
                className="pointer-events-none absolute top-7 left-1/2 -translate-x-1/2 text-center whitespace-nowrap select-none"
                style={{ textShadow: '0 2px 10px rgba(0,0,0,0.95)' }}
              >
                <div className="font-mono text-[9.5px] tracking-[0.22em] text-amber-200/95 uppercase">
                  GALACTIC CORE
                </div>
                <div className="text-[10.5px] font-light tracking-[0.16em] text-amber-100/90">
                  银河系中心
                </div>
              </div>

              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  useCosmicStore.getState().requestViewTransition({
                    viewMode: 'milky_way',
                    celestialId: 'sagittarius_a',
                  });
                }}
                className="pointer-events-auto absolute top-1/2 left-9 -translate-y-1/2 cursor-pointer whitespace-nowrap rounded-full border border-amber-200/35 bg-[rgba(10,11,16,0.82)] px-3.5 py-1 text-[11px] font-light tracking-[0.1em] text-stone-100 shadow-[0_8px_24px_rgba(0,0,0,0.75)] backdrop-blur-md transition hover:border-amber-200/75 hover:bg-[rgba(22,19,14,0.92)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-amber-200/70"
              >
                进入银河系 3D 视角
              </button>
            </div>
          </Html>
        )}
      </group>

      {/* Interactive Cosmographia Deep-Sky Object Nodes */}
      {visibleDeepSkyMarkers.map(({ node, beaconState, position }) => (
        <DeepSkyObjectMarker
          key={node.id}
          node={node}
          position={position}
          beaconState={beaconState}
          isSelected={selectedBodyId === node.id}
          isHovered={hoveredBodyId === node.id}
          showHtmlOverlays={!hideHtmlOverlays}
          reducedMotion={reducedMotion}
        />
      ))}
    </group>
  );
}

export default DeepSpaceSphere;
