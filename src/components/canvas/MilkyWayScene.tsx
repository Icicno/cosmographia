'use client';

import { useEffect, useMemo, useRef } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import * as THREE from 'three';
import { DeepStarfieldBackdrop } from '@/components/canvas/DeepStarfieldBackdrop';
import { SOLAR_SYSTEM_GALACTIC_ANCHOR } from '@/data/celestialCatalog';
import { usePerformanceTier } from '@/hooks/usePerformanceTier';
import {
  LOGDEPTHBUF_FRAGMENT_MAIN,
  LOGDEPTHBUF_FRAGMENT_PARS,
  LOGDEPTHBUF_VERTEX_MAIN,
  LOGDEPTHBUF_VERTEX_PARS,
} from '@/shaders';
import { useCosmicStore } from '@/store/useCosmicStore';

const NO_RAYCAST: THREE.Object3D['raycast'] = () => {};

const GALAXY_RADIUS = 56;
const BAR_ANGLE = 0.48; // ~27.5 deg realistic Milky Way bar orientation
const SPIRAL_PITCH = 0.295;
const SPIRAL_ARMS = 4;

const SOLAR_POS: readonly [number, number, number] = SOLAR_SYSTEM_GALACTIC_ANCHOR;

function createMulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gaussianRand(rng: () => number): number {
  const u1 = Math.max(1e-6, rng());
  const u2 = rng();
  return Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
}

function galacticWarpY(r: number, theta: number): number {
  const t = Math.max(0, Math.min(1, (r - 22) / (GALAXY_RADIUS - 22)));
  const smooth = t * t * (3 - 2 * t);
  return Math.sin(theta - 0.55) * smooth * 1.9;
}

/**
 * Generate 3D-structured, pinpoint starlight particles along the barred 4-arm Milky Way:
 * tall 3D oblate bulge, triaxial bar, thick + thin warped spiral arms, H-II knots, and
 * 3D spherical halo globular clusters for unmistakable orbital parallax.
 */
function buildMilkyWayParticleGeometry(count: number): THREE.BufferGeometry {
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const phases = new Float32Array(count);

  const rng = createMulberry32(0x4d494c4b);

  const cCoreWhite = new THREE.Color('#FFFBF0');
  const cCoreGold = new THREE.Color('#F5C874');
  const cWarmArm = new THREE.Color('#E8C38C');
  const cIvoryArm = new THREE.Color('#EAF2FF');
  const cBlueOB = new THREE.Color('#8CBDFC');
  const cHiiRose = new THREE.Color('#F088A8');
  const cDustAmber = new THREE.Color('#9E6B3E');
  const tmpColor = new THREE.Color();

  const cosBar = Math.cos(BAR_ANGLE);
  const sinBar = Math.sin(BAR_ANGLE);

  // Pre-generate 28 3D spherical halo globular cluster centers above & below the galactic plane
  const globularCount = 28;
  const globularCenters: Array<{ x: number; y: number; z: number; spread: number }> = [];
  for (let g = 0; g < globularCount; g += 1) {
    const gr = 10 + Math.pow(rng(), 0.72) * 34;
    const gTheta = rng() * Math.PI * 2;
    const elevSign = g % 2 === 0 ? 1 : -1;
    const gy = elevSign * (4.2 + Math.pow(rng(), 0.85) * 16.5);
    globularCenters.push({
      x: Math.cos(gTheta) * gr,
      y: gy,
      z: Math.sin(gTheta) * gr,
      spread: 0.45 + rng() * 0.55,
    });
  }

  for (let i = 0; i < count; i += 1) {
    const p = rng();
    let x = 0;
    let y = 0;
    let z = 0;
    let size = 1.0;

    if (p < 0.16) {
      // Compact 3D oblate warm-golden galactic bulge rising above & below the equatorial dust lane
      const r = Math.pow(rng(), 1.9) * 10.6;
      const theta = rng() * Math.PI * 2;
      const phi = Math.acos(2 * rng() - 1);
      x = r * Math.sin(phi) * Math.cos(theta);
      y = r * Math.cos(phi) * 0.48;
      z = r * Math.sin(phi) * Math.sin(theta);

      const coreRatio = 1 - Math.min(1, r / 10.6);
      tmpColor.copy(cCoreGold).lerp(cCoreWhite, Math.pow(coreRatio, 0.82));
      size = 0.72 + Math.pow(rng(), 2.2) * 1.55;
    } else if (p < 0.27) {
      // Triaxial 3D golden galactic bar feeding directly into the 4 spiral arms
      const bx = gaussianRand(rng) * 7.6;
      const bz = gaussianRand(rng) * 2.2;
      const by = gaussianRand(rng) * 1.65;
      x = bx * cosBar - bz * sinBar;
      z = bx * sinBar + bz * cosBar;
      y = by;

      const barFade = Math.max(0, 1 - Math.hypot(bx, bz) / 13.5);
      tmpColor.copy(cWarmArm).lerp(cCoreWhite, barFade * 0.85);
      size = 0.70 + Math.pow(rng(), 2.3) * 1.45;
    } else if (p < 0.92) {
      // Crisp, high-contrast 4-arm logarithmic spiral rivers + local Orion spur (with dark inter-arm voids)
      const isOrionSpur = rng() < 0.09;
      let r: number;
      let theta: number;
      let isLeadingGoldEdge = false;

      if (isOrionSpur) {
        const t = rng();
        r = 21 + t * 14;
        const baseAngle = Math.atan2(SOLAR_POS[2], SOLAR_POS[0]);
        theta = baseAngle + (t - 0.5) * 0.85 + gaussianRand(rng) * 0.068;
      } else {
        const armIndex = i % SPIRAL_ARMS;
        const isMajorArm = armIndex === 0 || armIndex === 2;
        const t = Math.pow(rng(), isMajorArm ? 0.76 : 0.90);
        r = 7.2 + t * (GALAXY_RADIUS - 7.2);
        const armOffset = (armIndex / SPIRAL_ARMS) * Math.PI * 2 + BAR_ANGLE;
        const spiralAngle = Math.log(r / 6.5) / SPIRAL_PITCH;
        const scatter =
          gaussianRand(rng) * (isMajorArm ? 0.115 : 0.155) * (0.60 + (r / GALAXY_RADIUS) * 0.58);
        isLeadingGoldEdge = scatter < -0.045;
        theta = armOffset + spiralAngle + scatter;
      }

      const radialJitter = gaussianRand(rng) * (0.55 + r * 0.024);
      const finalR = Math.max(4.5, r + radialJitter);
      x = Math.cos(theta) * finalR;
      z = Math.sin(theta) * finalR;

      const radNorm = Math.min(1, finalR / GALAXY_RADIUS);
      const isThickDisk = rng() < 0.28;
      const diskScaleH = isThickDisk
        ? 1.45 + (1 - radNorm) * 1.25
        : 0.58 + (1 - radNorm) * 0.85 + radNorm * 0.30;
      y = galacticWarpY(finalR, theta) + gaussianRand(rng) * diskScaleH;

      const ridgePick = rng();
      if (isLeadingGoldEdge && ridgePick < 0.58) {
        // Golden star-forming dust-rim filigree weaving along the inner edge of each arm (like milky_way.jpeg)
        tmpColor.copy(cCoreGold).lerp(cDustAmber, rng() * 0.45);
        size = 0.78 + Math.pow(rng(), 2.2) * 1.55;
      } else if (ridgePick < 0.34 && radNorm > 0.16) {
        // Sparkling electric sapphire-white OB supergiant clusters along outer arm crests
        tmpColor.copy(cIvoryArm).lerp(cBlueOB, 0.50 + rng() * 0.50);
        size = 0.95 + Math.pow(rng(), 2.1) * 2.15;
      } else if (ridgePick < 0.37 && radNorm > 0.24 && radNorm < 0.76 && !isThickDisk) {
        // Rare subtle H-II pink-rose knots
        tmpColor.copy(cHiiRose).lerp(cCoreWhite, 0.35);
        size = 0.85 + Math.pow(rng(), 2.4) * 1.35;
      } else {
        tmpColor.copy(cCoreGold).lerp(cIvoryArm, Math.min(1, radNorm * 1.35));
        size = 0.65 + Math.pow(rng(), 2.4) * 1.45;
      }

      const edgeDim = 1 - Math.pow(radNorm, 3.0) * 0.48;
      tmpColor.multiplyScalar(edgeDim);
    } else if (p < 0.96) {
      // 3D Spherical Halo Globular Clusters (Omega Centauri / M13 style) for strong 3D orbital parallax
      const cluster = globularCenters[i % globularCount];
      const cr = Math.pow(rng(), 1.9) * cluster.spread * 2.2;
      const cTheta = rng() * Math.PI * 2;
      const cPhi = Math.acos(2 * rng() - 1);
      x = cluster.x + cr * Math.sin(cPhi) * Math.cos(cTheta);
      y = cluster.y + cr * Math.cos(cPhi);
      z = cluster.z + cr * Math.sin(cPhi) * Math.sin(cTheta);
      const coreBright = 0.55 + (1 - Math.min(1, cr / (cluster.spread * 2.2))) * 0.45;
      tmpColor.copy(cCoreGold).lerp(cCoreWhite, 0.45 + rng() * 0.35).multiplyScalar(coreBright);
      size = 0.58 + Math.pow(rng(), 2.4) * 1.05;
    } else {
      // Sparse faint spherical halo stars spanning full 3D volume around the disk
      const r = 14 + Math.pow(rng(), 0.72) * (GALAXY_RADIUS * 1.08 - 14);
      const theta = rng() * Math.PI * 2;
      const phi = Math.acos(2 * rng() - 1);
      x = r * Math.sin(phi) * Math.cos(theta);
      y = r * Math.cos(phi) * 0.46;
      z = r * Math.sin(phi) * Math.sin(theta);
      tmpColor.copy(cIvoryArm).lerp(cBlueOB, 0.3).multiplyScalar(0.38);
      size = 0.5 + rng() * 0.72;
    }

    positions[i * 3] = x;
    positions[i * 3 + 1] = y;
    positions[i * 3 + 2] = z;

    colors[i * 3] = tmpColor.r;
    colors[i * 3 + 1] = tmpColor.g;
    colors[i * 3 + 2] = tmpColor.b;

    sizes[i] = size;
    phases[i] = rng() * Math.PI * 2;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
  geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  geometry.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
  return geometry;
}

function periodicHash2(ix: number, iy: number, period: number, seed: number): number {
  const x = ((ix % period) + period) % period;
  const y = ((iy % period) + period) % period;
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function tileableValueNoise2D(u: number, v: number, period: number, seed: number): number {
  const fx = u * period;
  const fy = v * period;
  const ix = Math.floor(fx);
  const iy = Math.floor(fy);
  const tx = fx - ix;
  const ty = fy - iy;
  const sx = tx * tx * (3 - 2 * tx);
  const sy = ty * ty * (3 - 2 * ty);

  const a = periodicHash2(ix, iy, period, seed);
  const b = periodicHash2(ix + 1, iy, period, seed);
  const c = periodicHash2(ix, iy + 1, period, seed);
  const d = periodicHash2(ix + 1, iy + 1, period, seed);

  return (a + (b - a) * sx) * (1 - sy) + (c + (d - c) * sx) * sy;
}

function tileableFbm2D(
  u: number,
  v: number,
  basePeriod: number,
  octaves: number,
  seed: number
): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let p = basePeriod;
  for (let o = 0; o < octaves; o += 1) {
    sum += amp * tileableValueNoise2D(u, v, p, seed + o * 97);
    norm += amp;
    p *= 2;
    amp *= 0.5;
  }
  return sum / norm;
}

/**
 * Pre-bake the ENTIRE planar galaxy density & structure `(x, z) ∈ [-66, +66]²` into a
 * single 512×512 RGBA DataTexture ONCE on mount (~6ms CPU) so the 3D volumetric
 * raymarch loop executes ZERO atan/log/sin/cos/pow/fbm per step (~15× faster than
 * per-step spiral math, >600× faster than per-step 3D FBM).
 * - R: 3D nuclear bulge + triaxial golden bar planar density
 * - G: 4-arm logarithmic spiral luminous star clouds & wispy filaments
 * - B: carved inner-edge dark interstellar dust lanes
 * - A: H-II rose star-forming emission knots along spiral ridges
 */
function buildPrebakedGalaxyMap(size = 512): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  const extent = 132;
  const half = extent * 0.5;
  const invSize = 1 / size;
  const cosBar = Math.cos(-BAR_ANGLE);
  const sinBar = Math.sin(-BAR_ANGLE);

  const smooth = (e0: number, e1: number, x: number): number => {
    const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
    return t * t * (3 - 2 * t);
  };

  for (let py = 0; py < size; py += 1) {
    const wz = (py + 0.5) * invSize * extent - half;
    for (let px = 0; px < size; px += 1) {
      const wx = (px + 0.5) * invSize * extent - half;
      const idx = (py * size + px) * 4;

      const r2 = wx * wx + wz * wz;
      const r = Math.sqrt(r2);
      const rNorm = r / GALAXY_RADIUS;

      if (rNorm > 1.15) {
        data[idx] = 0;
        data[idx + 1] = 0;
        data[idx + 2] = 0;
        data[idx + 3] = 0;
        continue;
      }

      const theta = Math.atan2(wz, wx);
      const relTheta = theta - BAR_ANGLE;
      const logR = Math.log(Math.max(r, 2.0) / 6.5) / SPIRAL_PITCH;
      const phase2 = (relTheta - logR) * 2.0;
      const phase4 = (relTheta - logR) * 4.0;

      // 1. Compact warm-golden nuclear bulge + triaxial bar planar intensity
      const bulge = Math.exp(-r2 / 54.0);
      const barX = wx * cosBar - wz * sinBar;
      const barZ = wx * sinBar + wz * cosBar;
      const barGlow = Math.exp(-(barX * barX) / 86.0 - (barZ * barZ) / 13.0) * 0.68;
      const coreVal = Math.min(1, bulge * 0.82 + barGlow * 0.52);

      // 2. Crisp high-contrast 4-arm logarithmic spiral luminous rivers (dark inter-arm gaps!)
      const majorArms = Math.pow(Math.max(0.5 + 0.5 * Math.cos(phase2), 1e-4), 4.6);
      const minorArms = Math.pow(Math.max(0.5 + 0.5 * Math.cos(phase4), 1e-4), 6.2);
      const radialEnv =
        smooth(4.2, 12.0, r) *
        Math.exp(-rNorm * 1.65) *
        (1.0 - smooth(0.76, 1.12, rNorm));

      const warpAngle = relTheta - logR * 0.35;
      const nu = Math.cos(warpAngle) * rNorm * 1.55 + 0.5;
      const nv = Math.sin(warpAngle) * rNorm * 1.55 + 0.5;
      const clouds = tileableFbm2D(nu, nv, 4, 3, 11);
      const wisps = smooth(0.32, 0.84, tileableFbm2D(nu, nv, 8, 3, 37));
      const cloudStructure = 0.22 + 0.72 * clouds + 0.58 * wisps;
      const armVal = Math.min(
        1,
        (majorArms * 0.88 + minorArms * 0.52) * radialEnv * cloudStructure * 0.90
      );

      // 3. Dark equatorial interstellar dust lanes along inner concave arm ridges
      const dustSpiral =
        Math.pow(Math.max(0.5 + 0.5 * Math.cos(phase2 + 0.58), 1e-4), 2.2) * 0.82 + 0.18;
      const dustClump = smooth(0.24, 0.72, tileableFbm2D(nu + 0.23, nv - 0.17, 6, 3, 73));
      const dustRadial = smooth(2.8, 10.0, r) * (1.0 - smooth(0.74, 1.08, rNorm));
      const dustVal = Math.min(1, dustSpiral * dustClump * dustRadial);

      // 4. Subtle warm amber-gold inner ridge filigree (replaces heavy purple fog)
      const goldRidge =
        Math.pow(Math.max(0.5 + 0.5 * Math.cos(phase2 + 0.26), 1e-4), 5.0) *
        radialEnv *
        smooth(0.28, 0.78, tileableFbm2D(nu - 0.31, nv + 0.19, 8, 2, 131));
      const hiiVal = Math.min(1, goldRidge * 1.2);

      data[idx] = Math.round(coreVal * 255);
      data[idx + 1] = Math.round(armVal * 255);
      data[idx + 2] = Math.round(dustVal * 255);
      data[idx + 3] = Math.round(hiiVal * 255);
    }
  }

  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.colorSpace = THREE.NoColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Ultra-fast 3D Volumetric Raymarched Barred-Spiral Galaxy Shader (Plan A):
 * Samples the 512×512 pre-baked galaxy structure map ONCE per ray step (zero atan/log/pow/fbm
 * inside the loop!) and applies analytical 3D vertical profiles for nuclear bulge elevation,
 * flared spiral arms, and silhouetted equatorial dark interstellar dust lanes.
 */
function createGalacticVolumeMaterial(
  raySteps: number,
  galaxyMap: THREE.DataTexture
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.BackSide,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: {
      uTime: { value: 0 },
      uGalaxyMap: { value: galaxyMap },
    },
    vertexShader: /* glsl */ `
      ${LOGDEPTHBUF_VERTEX_PARS}
      varying vec3 vLocalPos;
      varying vec3 vCamObj;

      void main() {
        vLocalPos = position;
        // Rigidly transform world cameraPosition into local galaxy coordinates (pure rotation/translation)
        vec3 relCam = cameraPosition - modelMatrix[3].xyz;
        vCamObj = vec3(
          dot(relCam, modelMatrix[0].xyz),
          dot(relCam, modelMatrix[1].xyz),
          dot(relCam, modelMatrix[2].xyz)
        );
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        ${LOGDEPTHBUF_VERTEX_MAIN}
      }
    `,
    fragmentShader: /* glsl */ `
      ${LOGDEPTHBUF_FRAGMENT_PARS}
      uniform float uTime;
      uniform sampler2D uGalaxyMap;
      varying vec3 vLocalPos;
      varying vec3 vCamObj;

      const int RAY_STEPS = ${raySteps};
      const vec3 HALF_BOX = vec3(66.0, 9.5, 66.0);
      const float INV_EXTENT = 1.0 / 132.0;
      const float INV_RADIUS = 1.0 / ${GALAXY_RADIUS.toFixed(1)};

      // Fast rational Gaussian approximation (3x faster than exp() on Apple Metal TBDR)
      float fastGauss(float x) {
        float t = 1.0 + x + 0.48 * x * x;
        return 1.0 / (t * t);
      }

      void main() {
        vec3 ro = vCamObj;
        vec3 rayVec = vLocalPos - vCamObj;
        float rayLen = length(rayVec);
        if (rayLen < 1e-4) discard;
        vec3 rd = rayVec / rayLen;

        vec3 safeRd = vec3(
          abs(rd.x) < 1e-5 ? (rd.x >= 0.0 ? 1e-5 : -1e-5) : rd.x,
          abs(rd.y) < 1e-5 ? (rd.y >= 0.0 ? 1e-5 : -1e-5) : rd.y,
          abs(rd.z) < 1e-5 ? (rd.z >= 0.0 ? 1e-5 : -1e-5) : rd.z
        );
        vec3 invRd = 1.0 / safeRd;
        vec3 t0 = (-HALF_BOX - ro) * invRd;
        vec3 t1 = (HALF_BOX - ro) * invRd;
        vec3 tminV = min(t0, t1);
        vec3 tmaxV = max(t0, t1);
        float tNear = max(max(tminV.x, tminV.y), tminV.z);
        float tFar = min(min(tmaxV.x, tmaxV.y), tmaxV.z);
        if (tFar <= max(tNear, 0.0)) discard;

        float tStart = max(tNear, 0.0);
        float dt = (tFar - tStart) / float(RAY_STEPS);

        // Interleaved gradient noise jitter removes low-step slice banding cleanly
        float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));

        vec3 accumCol = vec3(0.0);
        float transmittance = 1.0;

        for (int i = 0; i < RAY_STEPS; i++) {
          float t = tStart + (float(i) + jitter) * dt;
          vec3 p = ro + rd * t;
          vec2 mapUv = p.xz * INV_EXTENT + 0.5;
          vec4 g = texture2D(uGalaxyMap, mapUv);
          if (g.r + g.g + g.b < 0.005) continue;

          float rNorm = length(p.xz) * INV_RADIUS;
          float py2 = p.y * p.y;

          // Fast rational 3D vertical profiles (zero trig/log/pow/exp inside loop!)
          float coreV = fastGauss(py2 * 0.026);
          float armH = 1.35 + 1.45 * (1.0 - min(rNorm, 1.0));
          float armV = fastGauss(py2 / (armH * armH * 2.6));
          float dustV = fastGauss(py2 * 0.52);

          float core = g.r * coreV;
          float arm = g.g * armV;
          float dust = g.b * dustV;
          float hii = g.a * armV;

          vec3 colCore = mix(vec3(0.95, 0.68, 0.30), vec3(1.0, 0.94, 0.78), clamp(core * 1.15, 0.0, 1.0)) * (core * 0.105);
          vec3 armTint = mix(vec3(0.96, 0.78, 0.48), vec3(0.52, 0.78, 1.0) * 1.24, smoothstep(0.16, 0.74, rNorm));
          vec3 colArms = armTint * (arm * 0.118) + vec3(0.95, 0.66, 0.30) * (hii * 0.095);
          vec3 colDustRim = vec3(0.24, 0.11, 0.04) * (dust * (0.20 + core) * 0.09);

          accumCol += (colCore + colArms + colDustRim) * (transmittance * dt);
          float ext = (dust * 0.44 + core * 0.016 + arm * 0.018) * dt;
          transmittance *= 1.0 / (1.0 + ext + 0.5 * ext * ext);
          if (transmittance < 0.04) break;
        }

        float opacity = clamp(1.0 - transmittance, 0.0, 0.92);
        vec3 finalCol = clamp(accumCol, vec3(0.0), vec3(2.2));
        if (opacity < 0.002 && dot(finalCol, finalCol) < 1e-6) discard;

        gl_FragColor = vec4(finalCol, opacity);
        ${LOGDEPTHBUF_FRAGMENT_MAIN}
      }
    `,
  });
}

function createStarParticleMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: typeof window !== 'undefined' ? Math.min(window.devicePixelRatio, 2) : 1 },
    },
    vertexShader: /* glsl */ `
      ${LOGDEPTHBUF_VERTEX_PARS}
      attribute vec3 aColor;
      attribute float aSize;
      attribute float aPhase;

      uniform float uTime;
      uniform float uPixelRatio;

      varying vec3 vColor;
      varying float vTwinkle;

      void main() {
        vColor = aColor;
        vTwinkle = 0.84 + 0.16 * sin(uTime * 1.1 + aPhase);
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        float dist = max(14.0, -mvPosition.z);
        gl_PointSize = clamp((aSize * 50.0 * uPixelRatio) / dist, 0.9, 2.85);
        ${LOGDEPTHBUF_VERTEX_MAIN}
      }
    `,
    fragmentShader: /* glsl */ `
      ${LOGDEPTHBUF_FRAGMENT_PARS}
      varying vec3 vColor;
      varying float vTwinkle;

      void main() {
        vec2 c = gl_PointCoord - vec2(0.5);
        float d2 = dot(c, c);
        if (d2 > 0.25) discard;
        // Crisp high-sparkle diamond starlight core (zero sqrt/exp across 100k star points)
        float inv = 1.0 - d2 * 4.0;
        float strength = (inv * inv * inv * 1.08 + inv * 0.20) * vTwinkle;
        gl_FragColor = vec4(vColor * strength, clamp(strength * 0.92, 0.0, 1.0));
        ${LOGDEPTHBUF_FRAGMENT_MAIN}
      }
    `,
  });
}

export function MilkyWayScene() {
  const { tier, particleBudget, reducedMotion } = usePerformanceTier();
  const particleCount = particleBudget.milkyWay;
  const volumeRaySteps = tier === 'high' ? 8 : tier === 'medium' ? 6 : 5;

  const isOverlayModalOpen = useCosmicStore(
    (s) =>
      s.starMapOpen ||
      s.creditsOpen ||
      s.adminAuthModalOpen ||
      s.adminConsoleOpen
  );
  const transitionState = useCosmicStore((s) => s.transitionState);
  const requestViewTransition = useCosmicStore((s) => s.requestViewTransition);

  const galaxyGroupRef = useRef<THREE.Group>(null);
  const pulseRingRef = useRef<THREE.Mesh>(null);
  const starMatRef = useRef<THREE.ShaderMaterial | null>(null);
  const diskMatRef = useRef<THREE.ShaderMaterial | null>(null);
  const pulseMatRef = useRef<THREE.MeshBasicMaterial | null>(null);
  const elapsedRef = useRef(0);

  const particleGeometry = useMemo(
    () => buildMilkyWayParticleGeometry(particleCount),
    [particleCount]
  );

  const resources = useMemo(() => {
    const noiseTexture = buildPrebakedGalaxyMap(256);
    const starMaterial = createStarParticleMaterial();
    // Ultra-fast 3D volumetric bounding box powered by pre-baked 256×256 galaxy density map
    const diskGeometry = new THREE.BoxGeometry(132, 19, 132);
    const diskMaterial = createGalacticVolumeMaterial(volumeRaySteps, noiseTexture);

    // Subtle 3D oblate core glow halo reinforcing nuclear elevation
    const coreGlowGeo = new THREE.SphereGeometry(1, 32, 24);
    const coreGlowMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {},
      vertexShader: /* glsl */ `
        ${LOGDEPTHBUF_VERTEX_PARS}
        varying vec3 vNormalDir;
        varying vec3 vViewDir;
        void main() {
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vNormalDir = normalize(normalMatrix * normal);
          vViewDir = normalize(-mvPos.xyz);
          gl_Position = projectionMatrix * mvPos;
          ${LOGDEPTHBUF_VERTEX_MAIN}
        }
      `,
      fragmentShader: /* glsl */ `
        ${LOGDEPTHBUF_FRAGMENT_PARS}
        varying vec3 vNormalDir;
        varying vec3 vViewDir;
        void main() {
          float ndv = clamp(dot(normalize(vNormalDir), normalize(vViewDir)), 0.0, 1.0);
          float glow = pow(max(ndv, 1e-4), 3.2);
          vec3 col = mix(vec3(0.95, 0.72, 0.36), vec3(1.0, 0.95, 0.84), pow(max(ndv, 1e-4), 1.6));
          gl_FragColor = vec4(col * glow * 0.16, glow * 0.14);
          ${LOGDEPTHBUF_FRAGMENT_MAIN}
        }
      `,
    });

    // Compact cyan concentric location marker strictly for Solar System on the Orion Arm
    const solarReticleOuterGeo = new THREE.RingGeometry(1.75, 1.9, 56);
    solarReticleOuterGeo.rotateX(-Math.PI / 2);
    const solarReticleInnerGeo = new THREE.RingGeometry(0.92, 1.04, 48);
    solarReticleInnerGeo.rotateX(-Math.PI / 2);
    const solarReticleMat = new THREE.MeshBasicMaterial({
      color: '#67E8F9',
      transparent: true,
      opacity: 0.68,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const solarPulseGeo = new THREE.RingGeometry(1.9, 2.08, 48);
    solarPulseGeo.rotateX(-Math.PI / 2);
    const solarPulseMat = new THREE.MeshBasicMaterial({
      color: '#22D3EE',
      transparent: true,
      opacity: 0.35,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    return {
      noiseTexture,
      starMaterial,
      diskGeometry,
      diskMaterial,
      coreGlowGeo,
      coreGlowMat,
      solarReticleOuterGeo,
      solarReticleInnerGeo,
      solarReticleMat,
      solarPulseGeo,
      solarPulseMat,
    };
  }, [volumeRaySteps]);

  useEffect(() => {
    return () => {
      particleGeometry.dispose();
    };
  }, [particleGeometry]);

  useEffect(() => {
    starMatRef.current = resources.starMaterial;
    diskMatRef.current = resources.diskMaterial;
    pulseMatRef.current = resources.solarPulseMat;
    return () => {
      starMatRef.current = null;
      diskMatRef.current = null;
      pulseMatRef.current = null;
      resources.noiseTexture.dispose();
      resources.starMaterial.dispose();
      resources.diskGeometry.dispose();
      resources.diskMaterial.dispose();
      resources.coreGlowGeo.dispose();
      resources.coreGlowMat.dispose();
      resources.solarReticleOuterGeo.dispose();
      resources.solarReticleInnerGeo.dispose();
      resources.solarReticleMat.dispose();
      resources.solarPulseGeo.dispose();
      resources.solarPulseMat.dispose();
    };
  }, [resources]);

  useFrame((_state, rawDelta) => {
    const store = useCosmicStore.getState();
    const dt = Math.min(rawDelta, 0.1);
    const isReduced = reducedMotion || store.reducedMotion;

    if (!isReduced) {
      elapsedRef.current += dt;
      if (starMatRef.current) {
        starMatRef.current.uniforms.uTime.value = elapsedRef.current;
      }
      if (diskMatRef.current) {
        diskMatRef.current.uniforms.uTime.value = elapsedRef.current;
      }

      if (galaxyGroupRef.current && !store.isTimePaused) {
        galaxyGroupRef.current.rotation.y += dt * 0.008;
      }

      if (pulseRingRef.current && pulseMatRef.current) {
        const cycle = (elapsedRef.current * 0.42) % 1;
        pulseRingRef.current.scale.setScalar(1 + cycle * 1.1);
        pulseMatRef.current.opacity = (1 - cycle) * 0.36;
      }
    }
  });

  const handleReturnSolarClick = (event: ThreeEvent<MouseEvent>) => {
    event.stopPropagation();
    if (event.delta > 4) return;
    requestViewTransition({ viewMode: 'solar', celestialId: null });
  };

  const showHtml = !isOverlayModalOpen && transitionState === 'idle';

  return (
    <group name="milky-way-scene">
      {/* Subtle scene lighting */}
      <ambientLight intensity={0.28} color="#d8e4ff" />
      <pointLight position={[0, 4, 0]} intensity={2.2} distance={140} decay={1.2} color="#ffe4b5" />

      {/* Extragalactic cool deep-space backdrop with isotropic twinkling starfield */}
      <DeepStarfieldBackdrop variant="milky_way" />

      {/* Rotating barred spiral galaxy body (3D raymarched volumetric nebula + dust lanes + pinpoint 3D star clusters) */}
      <group ref={galaxyGroupRef} name="milky-way-spiral-body">
        <mesh
          geometry={resources.diskGeometry}
          material={resources.diskMaterial}
          renderOrder={1}
          raycast={NO_RAYCAST}
        />
        <mesh
          geometry={resources.coreGlowGeo}
          material={resources.coreGlowMat}
          scale={[12.5, 5.8, 9.2]}
          rotation={[0, -BAR_ANGLE, 0]}
          renderOrder={1}
          raycast={NO_RAYCAST}
        />
        <points
          geometry={particleGeometry}
          material={resources.starMaterial}
          renderOrder={2}
          raycast={NO_RAYCAST}
        />
      </group>

      {/* Orion Arm Solar System Location Marker + Quick Return Button */}
      <group position={[SOLAR_POS[0], SOLAR_POS[1], SOLAR_POS[2]]} name="solar-system-marker">
        <mesh onClick={handleReturnSolarClick}>
          <sphereGeometry args={[2.4, 16, 16]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
        </mesh>

        <mesh raycast={NO_RAYCAST}>
          <sphereGeometry args={[0.32, 16, 16]} />
          <meshBasicMaterial color="#A5F3FC" toneMapped={false} />
        </mesh>

        <mesh
          geometry={resources.solarReticleInnerGeo}
          material={resources.solarReticleMat}
          raycast={NO_RAYCAST}
        />
        <mesh
          geometry={resources.solarReticleOuterGeo}
          material={resources.solarReticleMat}
          raycast={NO_RAYCAST}
        />
        <mesh
          ref={pulseRingRef}
          geometry={resources.solarPulseGeo}
          material={resources.solarPulseMat}
          raycast={NO_RAYCAST}
        />

        {showHtml && (
          <Html
            position={[0, 0.35, 0]}
            zIndexRange={[10, 0]}
            style={{ pointerEvents: 'none' }}
          >
            <div className="pointer-events-none relative h-0 w-0">
              <div
                className="pointer-events-none absolute left-0 top-0 h-px w-6 origin-left bg-gradient-to-r from-cyan-300/80 to-cyan-200/25"
                style={{ transform: 'translate3d(4px, -4px, 0) rotate(-45deg)' }}
              />
              <div
                className="pointer-events-auto absolute left-0 top-0"
                style={{ transform: 'translate3d(20px, -20px, 0) translateY(-100%)' }}
              >
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    requestViewTransition({ viewMode: 'solar', celestialId: null });
                  }}
                  aria-label="太阳系所在位置，点击返回太阳系 3D 视角"
                  className="group flex cursor-pointer items-center gap-2 whitespace-nowrap rounded-md border border-cyan-300/35 bg-[rgba(8,14,24,0.82)] px-2.5 py-1 text-left shadow-[0_8px_24px_rgba(0,0,0,0.65)] backdrop-blur-md transition-colors hover:border-cyan-200/70 hover:bg-[rgba(12,24,38,0.92)]"
                >
                  <div>
                    <div className="font-mono text-[9.5px] tracking-[0.16em] text-cyan-200/95">
                      SOLAR SYSTEM
                    </div>
                    <div className="text-[11px] font-light text-slate-200">
                      太阳系 · 猎户臂
                    </div>
                  </div>
                  <span className="rounded border border-cyan-300/35 bg-cyan-400/15 px-1.5 py-0.5 font-mono text-[9.5px] text-cyan-100 transition-colors group-hover:bg-cyan-400/25">
                    返回太阳系 ↗
                  </span>
                </button>
              </div>
            </div>
          </Html>
        )}
      </group>
    </group>
  );
}

export default MilkyWayScene;
