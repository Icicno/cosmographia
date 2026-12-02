'use client';

import { useEffect, useMemo, useRef } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import * as THREE from 'three';
import { getCelestialsByView } from '@/data/celestialCatalog';
import { usePerformanceTier } from '@/hooks/usePerformanceTier';
import {
  LOGDEPTHBUF_FRAGMENT_MAIN,
  LOGDEPTHBUF_FRAGMENT_PARS,
  LOGDEPTHBUF_VERTEX_MAIN,
  LOGDEPTHBUF_VERTEX_PARS,
} from '@/shaders';
import { useCosmicStore } from '@/store/useCosmicStore';
import type { CelestialBeaconState, CelestialNode } from '@/types/cosmic';

const NO_RAYCAST: THREE.Object3D['raycast'] = () => {};

// Zero-allocation scratch vector for converting camera world position into object space
const _localCamScratch = new THREE.Vector3();

function createSeededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashId(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i += 1) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const GLSL_NOISE_2D = /* glsl */ `
float hash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.5);
  return fract(p.x * p.y);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 m = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 6; i++) {
    v += a * vnoise(p);
    p = m * p * 2.04;
    a *= 0.5;
  }
  return v;
}
`;

const GLSL_NOISE_3D = /* glsl */ `
float hash31(vec3 p) {
  p = fract(p * 0.3183099 + vec3(0.11, 0.17, 0.23));
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

float vnoise3(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(
      mix(hash31(i + vec3(0.0, 0.0, 0.0)), hash31(i + vec3(1.0, 0.0, 0.0)), f.x),
      mix(hash31(i + vec3(0.0, 1.0, 0.0)), hash31(i + vec3(1.0, 1.0, 0.0)), f.x),
      f.y
    ),
    mix(
      mix(hash31(i + vec3(0.0, 0.0, 1.0)), hash31(i + vec3(1.0, 0.0, 1.0)), f.x),
      mix(hash31(i + vec3(0.0, 1.0, 1.0)), hash31(i + vec3(1.0, 1.0, 1.0)), f.x),
      f.y
    ),
    f.z
  );
}

float fbm3(vec3 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * vnoise3(p);
    p = p * 2.05 + vec3(1.7, -2.3, 1.1);
    a *= 0.5;
  }
  return v;
}
`;

/**
 * True 3D Geodesic Raymarched Schwarzschild/Kerr Black Hole ShaderMaterial (with logdepthbuf).
 * Renders inside a unit bounding sphere (`side: THREE.BackSide`) from ANY 360° viewing angle:
 * - Pitch-black Event Horizon shadow (`r < r_s`)
 * - Gravitationally lensed primary & secondary Gargantua / EHT accretion arches
 * - Special-relativistic Doppler beaming (bright white-gold approaching plasma, deep amber receding)
 * - Optional M87* collimated bipolar relativistic synchrotron jet + streaming plasma knots
 */
function createRaymarchedBlackHoleMaterial(options: {
  hasJet: boolean;
  spinSpeed: number;
  warmCore: THREE.Color;
  outerAmber: THREE.Color;
}): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.BackSide,
    blending: THREE.NormalBlending,
    uniforms: {
      uTime: { value: 0 },
      uLocalCamPos: { value: new THREE.Vector3(0, 1.5, 4) },
      uHasJet: { value: options.hasJet ? 1.0 : 0.0 },
      uDetailLevel: { value: 0.0 },
      uSpinSpeed: { value: options.spinSpeed },
      uWarmCore: { value: options.warmCore },
      uOuterAmber: { value: options.outerAmber },
    },
    vertexShader: /* glsl */ `
      ${LOGDEPTHBUF_VERTEX_PARS}
      varying vec3 vLocalPos;

      void main() {
        vLocalPos = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        ${LOGDEPTHBUF_VERTEX_MAIN}
      }
    `,
    fragmentShader: /* glsl */ `
      ${LOGDEPTHBUF_FRAGMENT_PARS}
      uniform float uTime;
      uniform vec3 uLocalCamPos;
      uniform float uHasJet;
      uniform float uDetailLevel;
      uniform float uSpinSpeed;
      uniform vec3 uWarmCore;
      uniform vec3 uOuterAmber;
      varying vec3 vLocalPos;

      ${GLSL_NOISE_3D}

      void main() {
        vec3 ro = uLocalCamPos;
        vec3 rd = normalize(vLocalPos - ro);

        // Intersect ray with unit bounding sphere so camera works both outside and zoomed inside
        float b = dot(ro, rd);
        float c = dot(ro, ro) - 1.0;
        float disc = b * b - c;
        if (disc < 0.0) discard;
        float sqrtD = sqrt(disc);
        float tNear = max(0.0, -b - sqrtD);
        float tFar = -b + sqrtD;
        if (tFar <= 0.0) discard;

        vec3 p = ro + rd * tNear;
        vec3 d = rd;

        const float RS = 0.145;
        const float DISK_IN = 0.23;
        const float DISK_OUT = 0.86;

        vec3 accumCol = vec3(0.0);
        float transmittance = 1.0;
        bool hitHorizon = false;
        float minR = 10.0;

        for (int i = 0; i < 32; i++) {
          float r = length(p);
          minR = min(minR, r);

          if (r < RS) {
            hitHorizon = true;
            break;
          }
          if (r > 1.06 && dot(p, d) > 0.0) {
            break;
          }

          // Schwarzschild null geodesic deflection: a = -1.5 * |r x d|^2 * r_hat / r^4
          vec3 hVec = cross(p, d);
          float h2 = dot(hVec, hVec);
          float invR = 1.0 / max(r, RS);
          float invR2 = invR * invR;
          vec3 accel = -1.48 * h2 * p * (invR2 * invR2 * invR);

          float dt = clamp(0.088 * (r - RS * 0.72), 0.020, 0.115);
          vec3 prevP = p;
          p += d * dt;
          d = normalize(d + accel * dt);

          // 1. Equatorial Accretion Disk crossing (naturally captures primary & secondary lensed arches!)
          if (prevP.y * p.y <= 0.0) {
            float frac = clamp(abs(prevP.y) / max(abs(prevP.y) + abs(p.y), 1e-5), 0.0, 1.0);
            vec3 hit = mix(prevP, p, frac);
            float distXZ = length(hit.xz);

            if (distXZ > DISK_IN && distXZ < DISK_OUT) {
              float radialT = (distXZ - DISK_IN) / (DISK_OUT - DISK_IN);
              float keplerAng = uTime * uSpinSpeed * (0.65 / pow(max(distXZ, 0.2), 1.35));
              float ca = cos(keplerAng);
              float sa = sin(keplerAng);
              vec2 rotXZ = vec2(hit.x * ca - hit.z * sa, hit.x * sa + hit.z * ca);

              // Spiral plasma bands + turbulent eddies
              float spiralPhase = atan(hit.z, hit.x) * 2.0 + log(max(distXZ, 0.1)) * 7.5 - uTime * uSpinSpeed * 1.4;
              float band = 0.65 + 0.35 * sin(spiralPhase);
              float turb = fbm3(vec3(rotXZ * 6.5, distXZ * 8.0 + uTime * 0.15));
              float filament = smoothstep(0.24, 0.86, turb * 0.78 + band * 0.36);

              // Relativistic Doppler beaming (approaching plasma brightens & shifts hot white-gold)
              vec3 vel = normalize(vec3(-hit.z, 0.0, hit.x));
              float doppler = clamp(dot(vel, d), -0.85, 0.85);
              float beam = pow(1.0 / (1.0 - 0.48 * doppler), 2.35);

              float innerFade = smoothstep(DISK_IN, DISK_IN + 0.065, distXZ);
              float outerFade = pow(max(1.0 - smoothstep(DISK_OUT * 0.42, DISK_OUT, distXZ), 1e-4), 1.6);
              float density = filament * innerFade * outerFade;

              vec3 tempCol = mix(uWarmCore, uOuterAmber, pow(max(radialT, 1e-4), 0.62));
              // Approaching hot plasma shifts toward brilliant ivory-gold
              tempCol = mix(tempCol, vec3(1.0, 0.96, 0.88), clamp((beam - 1.0) * 0.42, 0.0, 0.72));
              vec3 emission = tempCol * density * beam * (1.55 - radialT * 0.65);

              float sampleAlpha = clamp(density * 0.62, 0.0, 0.88);
              accumCol += emission * sampleAlpha * transmittance;
              transmittance *= (1.0 - sampleAlpha);
              if (transmittance < 0.02) break;
            }
          }

          // 2. M87* Volumetric Relativistic Bipolar Synchrotron Jet (integrated directly in 3D!)
          if (uHasJet > 0.5) {
            float ay = abs(p.y);
            if (ay > RS * 1.15 && ay < 0.98) {
              float jetRadius = 0.024 + 0.075 * pow(max(ay, 1e-4), 0.78);
              float rXZ = length(p.xz);
              if (rXZ < jetRadius * 2.2) {
                float radialRatio = rXZ / max(jetRadius, 1e-4);
                float coreProfile = exp(-(radialRatio * radialRatio) * 1.85);
                float flowCoord = ay * 10.0 - uTime * 2.4;
                float knots = smoothstep(0.32, 0.88, fbm3(vec3(p.xz * 18.0, flowCoord)));
                float endFade = (1.0 - smoothstep(0.48, 0.98, ay)) * smoothstep(RS * 1.15, RS * 2.1, ay);
                // Relativistic beamed approach asymmetry (top jet brighter like real Hubble M87 jet)
                float jetAsym = p.y > 0.0 ? 1.25 : 0.68;
                vec3 jetCol = mix(vec3(0.28, 0.58, 1.0), vec3(0.86, 0.94, 1.0), coreProfile * knots);
                float jStep = coreProfile * (0.45 + 0.85 * knots) * endFade * jetAsym * dt * 4.8;
                accumCol += jetCol * jStep * transmittance;
              }
            }
          }
        }

        // Smooth distance-based overview LOD so black holes harmonize with Milky Way overview
        // and reveal full Schwarzschild lensing + relativistic jets when zoomed in / selected.
        float bDist = length(cross(ro, rd));
        if (uDetailLevel < 0.02) {
          if (uHasJet < 0.5) {
            // Sagittarius A* in overview: blends seamlessly into the warm golden Milky Way core
            float coreGlow = exp(-bDist * bDist * 8.0) * 0.45;
            if (coreGlow < 0.005) discard;
            gl_FragColor = vec4(uWarmCore * coreGlow, coreGlow * 0.45);
          } else {
            // M87* in overview: compact warm-amber extragalactic elliptic nucleus (matches milky_way.jpeg)
            float nuc = exp(-bDist * bDist * 26.0);
            float halo = exp(-bDist * bDist * 5.5) * 0.42;
            float ringHint = exp(-pow((bDist - 0.16) / 0.04, 2.0)) * 0.28;
            vec3 ovCol = mix(uOuterAmber, vec3(1.0, 0.94, 0.80), clamp(nuc * 1.1, 0.0, 1.0)) * (nuc * 1.45 + halo + ringHint);
            float ovAlpha = clamp(nuc * 0.92 + halo + ringHint * 0.7, 0.0, 0.95);
            if (ovAlpha < 0.006) discard;
            gl_FragColor = vec4(clamp(ovCol, vec3(0.0), vec3(2.2)), ovAlpha);
          }
          ${LOGDEPTHBUF_FRAGMENT_MAIN}
          return;
        }

        // Sharp gravitationally lensed Einstein Photon Ring grazing the photon sphere (~1.5 * RS)
        float photonDelta = (minR - RS * 1.38) / 0.024;
        float photonRing = exp(-(photonDelta * photonDelta)) * (hitHorizon ? 0.35 : 1.0);
        accumCol += mix(uOuterAmber, vec3(1.0, 0.94, 0.80), 0.75) * photonRing * 1.45 * transmittance;

        // Soft outer gravitational-glow halo so the black hole blends smoothly into galactic starlight
        float haloAlpha = clamp(1.0 - transmittance + photonRing * 0.75, 0.0, 1.0);
        if (hitHorizon) {
          haloAlpha = 1.0;
        }

        // Cross-fade smoothly from overview nucleus into full raymarched black hole
        vec3 safeAccum = max(accumCol, vec3(0.0));
        vec3 detailedCol = clamp(safeAccum / (vec3(1.0) + safeAccum * 0.38), vec3(0.0), vec3(2.6));
        if (uDetailLevel < 0.99) {
          float nuc = exp(-bDist * bDist * (uHasJet > 0.5 ? 24.0 : 8.0));
          float halo = exp(-bDist * bDist * 5.5) * (uHasJet > 0.5 ? 0.42 : 0.25);
          vec3 ovCol = mix(uOuterAmber, vec3(1.0, 0.94, 0.80), clamp(nuc, 0.0, 1.0)) * (nuc * 1.35 + halo);
          float ovAlpha = clamp(nuc * 0.88 + halo, 0.0, 0.92);
          detailedCol = mix(ovCol, detailedCol, uDetailLevel);
          haloAlpha = mix(ovAlpha, haloAlpha, uDetailLevel);
        }
        if (haloAlpha < 0.008) discard;

        gl_FragColor = vec4(detailedCol, haloAlpha);
        ${LOGDEPTHBUF_FRAGMENT_MAIN}
      }
    `,
  });
}

/**
 * 3D Chandra Equatorial Pulsar Wind Termination Shock Torus Shader (with logdepthbuf).
 */
function createPulsarTorusMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      ${LOGDEPTHBUF_VERTEX_PARS}
      varying vec3 vPos;
      varying vec3 vNormal;
      varying vec3 vViewDir;

      void main() {
        vPos = position;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
        ${LOGDEPTHBUF_VERTEX_MAIN}
      }
    `,
    fragmentShader: /* glsl */ `
      ${LOGDEPTHBUF_FRAGMENT_PARS}
      uniform float uTime;
      varying vec3 vPos;
      varying vec3 vNormal;
      varying vec3 vViewDir;

      ${GLSL_NOISE_3D}

      void main() {
        float r = length(vPos.xz);
        float angle = atan(vPos.z, vPos.x);
        // Outward-expanding Chandra synchrotron wisps (capped cleanly below 3 Hz)
        float wave = 0.5 + 0.5 * sin(r * 11.0 - uTime * 3.8 + sin(angle * 3.0) * 0.7);
        float wisps = fbm3(vec3(vPos * 2.8 - vec3(0.0, 0.0, uTime * 0.35)));
        float ndv = clamp(abs(dot(normalize(vNormal), normalize(vViewDir))), 0.0, 1.0);
        float fresnel = pow(max(1.0 - ndv, 1e-4), 1.4);

        vec3 col = mix(vec3(0.14, 0.54, 1.0), vec3(0.76, 0.95, 1.0), wave * wisps);
        float alpha = clamp((0.25 + 0.55 * fresnel) * (0.45 + 0.55 * wave) * (0.5 + 0.6 * wisps), 0.0, 0.85);
        gl_FragColor = vec4(clamp(col * (0.95 + wave * 0.5), vec3(0.0), vec3(2.4)), alpha);
        ${LOGDEPTHBUF_FRAGMENT_MAIN}
      }
    `,
  });
}

/**
 * 3D Volumetric Flowing Bipolar Pulsar Jet Shader (replaces flat solid cones).
 */
function createPulsarJetMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      ${LOGDEPTHBUF_VERTEX_PARS}
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewDir;

      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
        ${LOGDEPTHBUF_VERTEX_MAIN}
      }
    `,
    fragmentShader: /* glsl */ `
      ${LOGDEPTHBUF_FRAGMENT_PARS}
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewDir;

      ${GLSL_NOISE_2D}

      void main() {
        // vUv.y: 0 at neutron star base -> 1 at outer jet tip
        float along = vUv.y;
        float ndv = clamp(abs(dot(normalize(vNormal), normalize(vViewDir))), 0.0, 1.0);
        float edgeSoft = pow(max(ndv, 1e-4), 1.35);
        float stream = fbm(vec2(vUv.x * 6.0, along * 5.0 - uTime * 2.2));
        float knots = smoothstep(0.35, 0.86, stream);
        float lengthFade = smoothstep(0.0, 0.14, along) * pow(max(1.0 - smoothstep(0.28, 1.0, along), 1e-4), 1.5);
        // Gentle <= 2.2 Hz lighthouse intensity modulation
        float pulse = 0.72 + 0.28 * sin(uTime * 13.8);

        vec3 col = mix(vec3(0.24, 0.68, 1.0), vec3(0.88, 0.97, 1.0), knots * (1.0 - along * 0.6));
        float alpha = clamp(edgeSoft * lengthFade * (0.38 + 0.72 * knots) * pulse, 0.0, 0.82);
        gl_FragColor = vec4(clamp(col * 1.15, vec3(0.0), vec3(2.4)), alpha);
        ${LOGDEPTHBUF_FRAGMENT_MAIN}
      }
    `,
  });
}

/**
 * Boundary-less Feathered Supernova Filament Cloud for Crab Nebula M1 (eliminates hard sphere edges).
 * Dissolves seamlessly into the Milky Way starlight with irregular crimson-gold H-alpha ejecta
 * tendrils cradling an electric sapphire-cyan synchrotron heart.
 */
function createCrabSupernovaCloudMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      ${LOGDEPTHBUF_VERTEX_PARS}
      varying vec2 vUv;

      void main() {
        vUv = uv;
        vec4 mvCenter = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        vec3 scaleVec = vec3(
          length(modelMatrix[0].xyz),
          length(modelMatrix[1].xyz),
          length(modelMatrix[2].xyz)
        );
        mvCenter.xy += position.xy * scaleVec.xy;
        gl_Position = projectionMatrix * mvCenter;
        ${LOGDEPTHBUF_VERTEX_MAIN}
      }
    `,
    fragmentShader: /* glsl */ `
      ${LOGDEPTHBUF_FRAGMENT_PARS}
      uniform float uTime;
      varying vec2 vUv;

      ${GLSL_NOISE_2D}

      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        // Organic slightly elliptical supernova silhouette with wavy irregular outline
        vec2 pe = vec2(p.x * 1.08, p.y * 0.94);
        float angle = atan(pe.y, pe.x);
        float irregular = 0.84 + 0.16 * fbm(vec2(cos(angle) * 2.2, sin(angle) * 2.2) + vec2(1.4, -0.8));
        float r = length(pe) / max(irregular, 0.4);
        if (r > 1.0) discard;

        float feather = exp(-r * r * 3.8) * (1.0 - smoothstep(0.42, 0.98, r));
        vec2 q = p * 3.4 + vec2(uTime * 0.006, -uTime * 0.004);
        float n1 = fbm(q);
        float n2 = fbm(q * 2.3 + vec2(n1 * 1.6, -n1 * 1.1));
        float ridge1 = pow(clamp(1.0 - abs(n1 * 2.0 - 1.0), 1e-4, 1.0), 3.0);
        float ridge2 = pow(clamp(1.0 - abs(n2 * 2.0 - 1.0), 1e-4, 1.0), 3.8);
        float web = clamp(ridge1 * 0.68 + ridge2 * 0.72, 0.0, 1.0);

        // Inner electric cyan-blue synchrotron wind haze
        float synchCore = exp(-r * r * 11.5) * (0.62 + 0.45 * n1);
        vec3 colSynch = mix(vec3(0.14, 0.50, 0.98), vec3(0.64, 0.92, 1.0), synchCore) * synchCore * 1.05;

        // Outer Hubble crimson-amber H-alpha & O-III supernova ejecta tendrils
        float ejectaZone = smoothstep(0.14, 0.55, r) * feather;
        vec3 colEjecta = mix(vec3(0.90, 0.30, 0.16), vec3(0.96, 0.64, 0.28), ridge2);
        colEjecta = mix(colEjecta, vec3(0.24, 0.76, 0.86), smoothstep(0.55, 0.84, n1) * 0.30);
        vec3 colWeb = colEjecta * web * ejectaZone * 1.15;

        vec3 finalCol = clamp(colSynch + colWeb, vec3(0.0), vec3(2.1));
        float alpha = clamp(synchCore * 0.72 + web * ejectaZone * 0.82, 0.0, 0.88);
        gl_FragColor = vec4(finalCol, alpha);
        ${LOGDEPTHBUF_FRAGMENT_MAIN}
      }
    `,
  });
}

/**
 * Parametric 3D Magnetic Dipole Field Loops (`r = R_max * sin²(θ)`) for Crab Pulsar magnetosphere.
 */
function buildPulsarDipoleGeometry(maxRadius: number, loopCount = 12): THREE.BufferGeometry {
  const positions: number[] = [];
  const steps = 36;

  for (let k = 0; k < loopCount; k += 1) {
    const phi = (k / loopCount) * Math.PI * 2;
    const cPhi = Math.cos(phi);
    const sPhi = Math.sin(phi);
    const rScale = maxRadius * (k % 2 === 0 ? 1.0 : 0.72);

    for (let i = 0; i < steps; i += 1) {
      const t0 = 0.22 + (i / steps) * (Math.PI - 0.44);
      const t1 = 0.22 + ((i + 1) / steps) * (Math.PI - 0.44);
      const r0 = rScale * Math.sin(t0) * Math.sin(t0);
      const r1 = rScale * Math.sin(t1) * Math.sin(t1);

      positions.push(
        r0 * Math.sin(t0) * cPhi,
        r0 * Math.cos(t0),
        r0 * Math.sin(t0) * sPhi,
        r1 * Math.sin(t1) * cPhi,
        r1 * Math.cos(t1),
        r1 * Math.sin(t1) * sPhi
      );
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  return geo;
}

/**
 * Seamlessly Feathered Volumetric Ionized Gas Ring Shader for Ring Nebula (M57) & Helix Nebula (NGC 7293).
 * Replaces hard concentric sphere bubbles with an authentic Hubble glowing torus ring (clear dark central
 * cavity, O-III emerald/turquoise inner glow, golden transition, crimson-orange H-alpha outer halo) that
 * dissolves cleanly into surrounding Milky Way starlight (matches `milky_way.jpeg`).
 */
function createPlanetaryRingNebulaMaterial(kind: 'ring' | 'helix'): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uIsHelix: { value: kind === 'helix' ? 1.0 : 0.0 },
    },
    vertexShader: /* glsl */ `
      ${LOGDEPTHBUF_VERTEX_PARS}
      varying vec2 vUv;

      void main() {
        vUv = uv;
        vec4 mvCenter = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        vec3 scaleVec = vec3(
          length(modelMatrix[0].xyz),
          length(modelMatrix[1].xyz),
          length(modelMatrix[2].xyz)
        );
        mvCenter.xy += position.xy * scaleVec.xy;
        gl_Position = projectionMatrix * mvCenter;
        ${LOGDEPTHBUF_VERTEX_MAIN}
      }
    `,
    fragmentShader: /* glsl */ `
      ${LOGDEPTHBUF_FRAGMENT_PARS}
      uniform float uTime;
      uniform float uIsHelix;
      varying vec2 vUv;

      ${GLSL_NOISE_2D}

      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        // Authentic slight elliptical tilt of M57 Ring Nebula & NGC 7293 Helix Nebula
        float tilt = uIsHelix > 0.5 ? 0.35 : -0.45;
        float ct = cos(tilt);
        float st = sin(tilt);
        vec2 pr = vec2(p.x * ct - p.y * st, (p.x * st + p.y * ct) * (uIsHelix > 0.5 ? 1.12 : 1.24));
        float r = length(pr);
        if (r > 1.0) discard;

        float angle = atan(pr.y, pr.x);
        float nBroad = fbm(pr * 3.8 + vec2(uTime * 0.008, -uTime * 0.005));
        // Radial cometary streaks ("Eye of God" spokes on Helix, knotty ionized rim on Ring)
        vec2 radialSample = vec2(cos(angle) * (uIsHelix > 0.5 ? 6.5 : 4.2), sin(angle) * (uIsHelix > 0.5 ? 6.5 : 4.2));
        float streaks = fbm(radialSample + pr * 2.4 + vec2(nBroad * 1.2));

        // Soft glowing ionized gas torus peaking around r = 0.44 and feathering smoothly to ZERO at r = 0.96
        float ringCenter = uIsHelix > 0.5 ? 0.47 : 0.43;
        float ringWidth = uIsHelix > 0.5 ? 0.165 : 0.145;
        float ringDelta = (r - ringCenter) / ringWidth;
        float mainRing = exp(-(ringDelta * ringDelta));
        float outerHalo = exp(-pow(max(r - ringCenter, 0.0) / 0.30, 2.0)) * smoothstep(ringCenter * 0.7, ringCenter, r) * 0.45;
        float edgeFeather = 1.0 - smoothstep(0.66, 0.98, r);

        float gasDensity = (mainRing + outerHalo) * (0.58 + 0.65 * (nBroad * 0.55 + streaks * 0.55)) * edgeFeather;

        // Subtle luminous O-III turquoise/emerald mist inside the dark central cavity
        float innerCavity = (1.0 - smoothstep(0.08, ringCenter * 0.92, r)) * (0.14 + 0.12 * nBroad);
        // Pinpoint central hot white dwarf star
        float whiteDwarf = exp(-dot(p, p) * 420.0);

        // Authentic spectral ionization shells: emerald/cyan inside -> warm gold -> fiery crimson-orange outer edge
        float radialMix = clamp((r - 0.22) / 0.46, 0.0, 1.0);
        vec3 innerCol = uIsHelix > 0.5 ? vec3(0.10, 0.78, 0.94) : vec3(0.08, 0.88, 0.70);
        vec3 midCol = uIsHelix > 0.5 ? vec3(0.95, 0.62, 0.28) : vec3(0.96, 0.76, 0.26);
        vec3 outerCol = uIsHelix > 0.5 ? vec3(0.92, 0.22, 0.14) : vec3(0.95, 0.30, 0.14);

        vec3 ringCol = mix(innerCol, midCol, smoothstep(0.18, 0.52, radialMix));
        ringCol = mix(ringCol, outerCol, smoothstep(0.48, 0.86, radialMix));

        vec3 finalCol = ringCol * gasDensity * 1.25 + innerCol * innerCavity + vec3(0.94, 0.98, 1.0) * whiteDwarf * 1.1;
        float alpha = clamp(gasDensity * 0.88 + innerCavity + whiteDwarf * 0.9, 0.0, 0.92);
        gl_FragColor = vec4(clamp(finalCol, vec3(0.0), vec3(2.1)), alpha);
        ${LOGDEPTHBUF_FRAGMENT_MAIN}
      }
    `,
  });
}

/**
 * Shared pinpoint embedded star-cluster shader matching MilkyWayScene's pinpoint star dust.
 */
function createEmbeddedStarMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: {
        value: typeof window !== 'undefined' ? Math.min(window.devicePixelRatio, 2) : 1,
      },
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
        vTwinkle = 0.82 + 0.18 * sin(uTime * 1.4 + aPhase);
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        float dist = max(8.0, -mvPosition.z);
        gl_PointSize = clamp((aSize * 46.0 * uPixelRatio) / dist, 0.85, 3.0);
        ${LOGDEPTHBUF_VERTEX_MAIN}
      }
    `,
    fragmentShader: /* glsl */ `
      ${LOGDEPTHBUF_FRAGMENT_PARS}
      varying vec3 vColor;
      varying float vTwinkle;

      void main() {
        vec2 c = gl_PointCoord - vec2(0.5);
        float r = length(c);
        if (r > 0.5) discard;
        float core = exp(-r * r * 40.0);
        float halo = exp(-r * r * 10.0) * 0.3;
        float s = (core + halo) * vTwinkle;
        gl_FragColor = vec4(vColor * s, clamp(s * 0.9, 0.0, 1.0));
        ${LOGDEPTHBUF_FRAGMENT_MAIN}
      }
    `,
  });
}

function buildEmbeddedClusterGeometry(
  nodeId: string,
  radius: number,
  count: number
): THREE.BufferGeometry {
  const rng = createSeededRng(hashId(nodeId) ^ 0x51a7c1);
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const phases = new Float32Array(count);

  const cWhite = new THREE.Color('#FFFBF2');
  const cBlue = new THREE.Color('#93C5FD');
  const cCyan = new THREE.Color('#67E8F9');
  const cGold = new THREE.Color('#FCD34D');
  const cRose = new THREE.Color('#F0ABFC');
  const tmp = new THREE.Color();

  for (let i = 0; i < count; i += 1) {
    const u1 = Math.max(1e-5, rng());
    const u2 = rng();
    const mag = Math.sqrt(-2 * Math.log(u1)) * 0.36 * radius;
    const theta = u2 * Math.PI * 2;
    const phi = Math.acos(2 * rng() - 1);

    let x = mag * Math.sin(phi) * Math.cos(theta);
    let y = mag * Math.cos(phi) * (nodeId === 'pillars_of_creation' ? 0.85 : 0.52);
    let z = mag * Math.sin(phi) * Math.sin(theta);

    if (nodeId === 'pillars_of_creation' && i < count * 0.35) {
      const colIdx = i % 3;
      const tipX = colIdx === 0 ? -1.4 : colIdx === 1 ? 0.1 : 1.3;
      const tipY = colIdx === 0 ? 1.5 : colIdx === 1 ? 0.7 : -0.1;
      x = tipX + (rng() - 0.5) * 1.4;
      y = tipY + (rng() - 0.5) * 1.6;
      z = (rng() - 0.5) * 1.2;
    }

    positions[i * 3] = x;
    positions[i * 3 + 1] = y;
    positions[i * 3 + 2] = z;

    if (nodeId === 'pleiades') {
      tmp.copy(cBlue).lerp(cWhite, rng() < 0.25 ? 0.8 : 0.35);
      sizes[i] = i < 7 ? 2.3 + rng() * 1.1 : 0.7 + rng() * 1.0;
    } else if (nodeId === 'orion_nebula') {
      tmp.copy(rng() < 0.45 ? cRose : rng() < 0.75 ? cCyan : cWhite);
      sizes[i] = i < 4 ? 2.0 + rng() * 0.7 : 0.65 + rng() * 0.95;
    } else if (nodeId === 'carina_nebula' || nodeId === 'pillars_of_creation') {
      tmp.copy(rng() < 0.55 ? cGold : rng() < 0.8 ? cWhite : cBlue);
      sizes[i] = i < 6 ? 1.75 + rng() * 0.65 : 0.6 + rng() * 0.9;
    } else if (nodeId === 'm87_blackhole') {
      // M87 giant elliptical galaxy globular cluster halo
      tmp.copy(cGold).lerp(cWhite, rng() * 0.7);
      sizes[i] = 0.65 + Math.pow(rng(), 2.4) * 1.35;
    } else {
      tmp.copy(cWhite).lerp(cCyan, rng() * 0.5);
      sizes[i] = 0.6 + rng() * 0.9;
    }

    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
    phases[i] = rng() * Math.PI * 2;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
  return geo;
}

/**
 * Normal-blended semi-opaque cosmic dust shader for Pillars of Creation (JWST/Hubble silhouette).
 */
function createPillarsDustMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.NormalBlending,
    uniforms: {
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      ${LOGDEPTHBUF_VERTEX_PARS}
      varying vec2 vUv;

      void main() {
        vUv = uv;
        vec4 mvCenter = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        vec3 scaleVec = vec3(
          length(modelMatrix[0].xyz),
          length(modelMatrix[1].xyz),
          length(modelMatrix[2].xyz)
        );
        mvCenter.xy += position.xy * scaleVec.xy;
        gl_Position = projectionMatrix * mvCenter;
        ${LOGDEPTHBUF_VERTEX_MAIN}
      }
    `,
    fragmentShader: /* glsl */ `
      ${LOGDEPTHBUF_FRAGMENT_PARS}
      uniform float uTime;
      varying vec2 vUv;

      ${GLSL_NOISE_2D}

      float pillarColumn(vec2 p, vec2 basePos, float height, float widthBottom, float widthTop, float lean) {
        float t = clamp((p.y - basePos.y) / height, 0.0, 1.0);
        float centerX = basePos.x + t * lean + sin(t * 5.2 + basePos.x * 4.0) * 0.035;
        float halfW = mix(widthBottom, widthTop, pow(max(t, 1e-4), 0.72));
        float headDelta = (t - 0.88) / 0.14;
        float head = exp(-(headDelta * headDelta)) * 0.045;
        float dx = abs(p.x - centerX) / max(0.02, halfW + head);
        float yNorm = (p.y - basePos.y) / height;
        float yMask = smoothstep(-0.08, 0.12, yNorm)
                    * (1.0 - smoothstep(0.86, 1.06, yNorm));
        return exp(-dx * dx * 2.15) * yMask;
      }

      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        if (r > 1.0) discard;

        float softFade = exp(-r * r * 3.4) * (1.0 - smoothstep(0.45, 1.0, r));
        float nLarge = fbm(p * 2.8 + vec2(1.4, -0.9));
        vec2 warp = vec2(
          fbm(p * 4.4 + vec2(2.1, -1.7)) - 0.5,
          fbm(p * 4.4 + vec2(-1.6, 3.2)) - 0.5
        ) * 0.18;
        vec2 pw = p + warp;
        float nFine = fbm(pw * 9.5 + vec2(nLarge * 1.6, -nLarge * 1.2));
        float ridge = 1.0 - abs(fbm(pw * 12.0 + vec2(0.5, 2.1)) * 2.0 - 1.0);

        float col1 = pillarColumn(pw, vec2(-0.26, -0.72), 1.38, 0.30, 0.145, -0.14);
        float col2 = pillarColumn(pw, vec2(0.12, -0.70), 1.10, 0.24, 0.12, -0.08);
        float col3 = pillarColumn(pw, vec2(0.45, -0.66), 0.80, 0.20, 0.095, -0.04);
        float pedestal = exp(-dot((pw - vec2(0.06, -0.68)) * vec2(1.05, 1.9), (pw - vec2(0.06, -0.68)) * vec2(1.05, 1.9)) * 2.2) * 0.85;

        float rawDensity = clamp((col1 + col2 + col3 + pedestal) * (0.64 + 0.62 * nFine), 0.0, 1.45);
        float dustBody = smoothstep(0.16, 0.58, rawDensity);

        // Warm golden UV photoionization rim along column crowns & edges (matches milky_way.jpeg)
        float edgeBand = smoothstep(0.14, 0.40, rawDensity) * (1.0 - smoothstep(0.44, 0.84, rawDensity));
        float topLight = smoothstep(-0.32, 0.55, pw.y) * 0.80 + 0.20;
        float rimGlow = edgeBand * topLight * (0.62 + 0.55 * ridge);

        vec3 darkUmber = vec3(0.075, 0.036, 0.022);
        vec3 warmRust = vec3(0.38, 0.17, 0.075);
        vec3 goldIon = vec3(1.0, 0.76, 0.40);
        vec3 bgTeal = vec3(0.18, 0.44, 0.66) * smoothstep(0.26, 0.82, nLarge) * softFade;

        vec3 pillarCol = mix(warmRust, darkUmber, smoothstep(0.34, 0.84, rawDensity) * (0.62 + 0.38 * nFine));
        pillarCol += goldIon * rimGlow * 1.18;
        vec3 mistCol = bgTeal * 0.58 + vec3(0.84, 0.54, 0.26) * smoothstep(0.06, 0.30, rawDensity) * (1.0 - dustBody) * 0.48;

        vec3 finalCol = clamp(mix(mistCol, pillarCol, dustBody), vec3(0.0), vec3(2.2));
        float alpha = clamp((dustBody * 0.94 + rimGlow * 0.68 + smoothstep(0.30, 0.82, nLarge) * 0.26) * softFade, 0.0, 0.96);

        gl_FragColor = vec4(finalCol, alpha);
        ${LOGDEPTHBUF_FRAGMENT_MAIN}
      }
    `,
  });
}

/**
 * Seamlessly feathered volumetric emission/reflection nebula billboard for Orion, Carina, Pleiades.
 */
function createNebulaBillboardMaterial(mode: 'orion' | 'carina' | 'pleiades'): THREE.ShaderMaterial {
  const modeCode = mode === 'orion' ? 0 : mode === 'carina' ? 1 : 2;

  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uMode: { value: modeCode },
    },
    vertexShader: /* glsl */ `
      ${LOGDEPTHBUF_VERTEX_PARS}
      varying vec2 vUv;

      void main() {
        vUv = uv;
        vec4 mvCenter = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        vec3 scaleVec = vec3(
          length(modelMatrix[0].xyz),
          length(modelMatrix[1].xyz),
          length(modelMatrix[2].xyz)
        );
        mvCenter.xy += position.xy * scaleVec.xy;
        gl_Position = projectionMatrix * mvCenter;
        ${LOGDEPTHBUF_VERTEX_MAIN}
      }
    `,
    fragmentShader: /* glsl */ `
      ${LOGDEPTHBUF_FRAGMENT_PARS}
      uniform float uTime;
      uniform int uMode;
      varying vec2 vUv;

      ${GLSL_NOISE_2D}

      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        if (r > 1.0) discard;

        float feather = exp(-r * r * 4.4) * (1.0 - smoothstep(0.35, 1.0, r));
        vec3 col = vec3(0.0);
        float alpha = 0.0;

        if (uMode == 0) {
          // M42 Orion Nebula
          vec2 q = p * 2.3;
          float n1 = fbm(q + vec2(0.7, -0.5));
          float n2 = fbm(q * 2.1 + vec2(n1 * 1.4, -n1 * 0.9) + uTime * 0.015);
          float wisp = smoothstep(0.24, 0.88, n1 * 0.5 + n2 * 0.6) * feather;
          float core = exp(-r * r * 12.0) * (0.65 + 0.45 * n2);
          col = mix(vec3(0.46, 0.10, 0.48), vec3(0.84, 0.34, 0.72), n2) * wisp * 1.15;
          col += vec3(0.32, 0.70, 0.96) * core * 0.92;
          col += vec3(1.0, 0.94, 0.98) * exp(-r * r * 70.0) * 1.1;
          alpha = clamp(wisp * 0.78 + core * 0.72, 0.0, 0.95);
        } else if (uMode == 1) {
          // NGC 3372 Carina Nebula
          vec2 q = p * 2.4;
          float n1 = fbm(q + vec2(-1.1, 0.8));
          float n2 = fbm(q * 2.3 + vec2(n1 * 1.7, n1 * 0.7));
          float dust = smoothstep(0.22, 0.84, n1 * 0.55 + n2 * 0.55) * feather;
          float cavity = exp(-dot(p - vec2(-0.06, 0.06), p - vec2(-0.06, 0.06)) * 7.5);
          float goldRim = smoothstep(0.42, 0.78, n2) * feather;
          col = vec3(0.22, 0.54, 0.92) * cavity * (0.58 + 0.52 * n1);
          col += vec3(0.88, 0.58, 0.22) * goldRim * (1.0 - cavity * 0.45) * 1.15;
          col += vec3(0.54, 0.30, 0.14) * dust * (1.0 - cavity) * 0.62;
          alpha = clamp(dust * 0.78 + cavity * 0.65, 0.0, 0.92);
        } else {
          // M45 Pleiades
          float wisp = fbm(vec2(p.x * 3.0, p.y * 5.2) + vec2(0.8, 1.2));
          float veil = exp(-r * r * 4.2) * (0.35 + 0.65 * wisp) * feather;
          col = vec3(0.22, 0.52, 0.98) * veil * 0.95;

          vec2 s[7];
          s[0] = vec2(0.02, 0.04);
          s[1] = vec2(-0.22, 0.12);
          s[2] = vec2(0.21, -0.09);
          s[3] = vec2(-0.12, -0.20);
          s[4] = vec2(0.14, 0.21);
          s[5] = vec2(-0.30, -0.06);
          s[6] = vec2(0.29, 0.10);
          for (int i = 0; i < 7; i++) {
            vec2 d = p - s[i];
            float dist2 = dot(d, d);
            float starCore = exp(-dist2 * 360.0);
            float starGlow = exp(-dist2 * 38.0) * 0.32;
            float spikeH = exp(-abs(d.y) * 72.0) * exp(-abs(d.x) * 11.0) * 0.45;
            float spikeV = exp(-abs(d.x) * 72.0) * exp(-abs(d.y) * 11.0) * 0.45;
            col += vec3(0.88, 0.95, 1.0) * (starCore * 1.35 + spikeH + spikeV) + vec3(0.36, 0.66, 1.0) * starGlow;
          }
          alpha = clamp(veil * 0.65 + length(col) * 0.5, 0.0, 0.95);
        }

        gl_FragColor = vec4(col, alpha);
        ${LOGDEPTHBUF_FRAGMENT_MAIN}
      }
    `,
  });
}

interface WonderItemProps {
  node: CelestialNode;
  beaconState: CelestialBeaconState;
  starMultiplier: number;
}

function DeepSkyWonderItem({ node, beaconState, starMultiplier }: WonderItemProps) {
  const selectedBodyId = useCosmicStore((s) => s.selectedBodyId);
  const hoveredBodyId = useCosmicStore((s) => s.hoveredBodyId);
  const isOverlayModalOpen = useCosmicStore(
    (s) =>
      s.starMapOpen ||
      s.creditsOpen ||
      s.adminAuthModalOpen ||
      s.adminConsoleOpen
  );
  const transitionState = useCosmicStore((s) => s.transitionState);
  const selectBody = useCosmicStore((s) => s.selectBody);
  const setHoveredBody = useCosmicStore((s) => s.setHoveredBody);

  const isSelected = selectedBodyId === node.id;
  const isHovered = hoveredBodyId === node.id;

  const bhMeshRef = useRef<THREE.Mesh>(null);
  const pulsarSpinRef = useRef<THREE.Group>(null);
  const pulsarCoreRef = useRef<THREE.Mesh>(null);

  const bhMatRef = useRef<THREE.ShaderMaterial | null>(null);
  const nebulaMatRef = useRef<THREE.ShaderMaterial | null>(null);
  const clusterMatRef = useRef<THREE.ShaderMaterial | null>(null);
  const torusMatRef = useRef<THREE.ShaderMaterial | null>(null);
  const jetMatRef = useRef<THREE.ShaderMaterial | null>(null);
  const crabCloudMatRef = useRef<THREE.ShaderMaterial | null>(null);
  const detailSmoothRef = useRef(0);
  const elapsedRef = useRef(0);

  const position = useMemo<[number, number, number]>(
    () => node.galactic?.position ?? [0, 0, 0],
    [node.galactic]
  );

  const billboardScale =
    node.id === 'carina_nebula'
      ? 11.2
      : node.id === 'pillars_of_creation'
        ? 11.4
        : node.id === 'orion_nebula'
          ? 8.8
          : node.id === 'pleiades'
            ? 8.0
            : node.id === 'ring_nebula'
              ? 5.2
              : node.id === 'helix_nebula'
                ? 5.8
                : node.id === 'crab_pulsar'
                  ? 7.2
                  : 8.0;

  // Build dedicated 3D scientific geometries & shaders per wonder
  const resources = useMemo(() => {
    const planeGeo = new THREE.PlaneGeometry(1, 1);

    const baseStarCount =
      node.id === 'carina_nebula'
        ? 120
        : node.id === 'pillars_of_creation'
          ? 110
          : node.id === 'orion_nebula'
            ? 95
            : node.id === 'pleiades'
              ? 85
              : node.id === 'm87_blackhole'
                ? 110
                : node.id === 'crab_pulsar'
                  ? 55
                  : node.id === 'sagittarius_a' || node.id === 'milky_way'
                    ? 0
                    : 40;

    const scaledStars = Math.round(baseStarCount * starMultiplier);
    const clusterGeo =
      scaledStars > 0
        ? buildEmbeddedClusterGeometry(
            node.id,
            node.id === 'm87_blackhole' ? 5.6 : billboardScale * 0.42,
            scaledStars
          )
        : null;
    const clusterMat = scaledStars > 0 ? createEmbeddedStarMaterial() : null;

    if (node.id === 'sagittarius_a' || node.id === 'm87_blackhole') {
      const bhGeo = new THREE.SphereGeometry(1, 36, 28);
      const bhMat = createRaymarchedBlackHoleMaterial({
        hasJet: node.id === 'm87_blackhole',
        spinSpeed: node.id === 'm87_blackhole' ? 1.1 : 1.45,
        warmCore: new THREE.Color(node.id === 'm87_blackhole' ? '#FFF2D2' : '#FFEBB8'),
        outerAmber: new THREE.Color(node.id === 'm87_blackhole' ? '#D9531E' : '#E06818'),
      });
      return {
        planeGeo,
        bhGeo,
        bhMat,
        nebulaMat: null,
        clusterGeo,
        clusterMat,
        crab: null,
      };
    }

    if (node.id === 'crab_pulsar') {
      const torusGeo = new THREE.TorusGeometry(0.88, 0.2, 20, 48);
      torusGeo.rotateX(Math.PI / 2);
      const torusMat = createPulsarTorusMaterial();

      const jetGeo = new THREE.CylinderGeometry(0.24, 0.035, 2.5, 16, 1, true);
      jetGeo.translate(0, 1.25, 0);
      const jetMat = createPulsarJetMaterial();

      const dipoleGeo = buildPulsarDipoleGeometry(1.18, 10);
      const dipoleMat = new THREE.LineBasicMaterial({
        color: '#38BDF8',
        transparent: true,
        opacity: 0.38,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const dipoleLines = new THREE.LineSegments(dipoleGeo, dipoleMat);
      dipoleLines.raycast = NO_RAYCAST;

      const cloudMat = createCrabSupernovaCloudMaterial();

      return {
        planeGeo,
        bhGeo: null,
        bhMat: null,
        nebulaMat: null,
        clusterGeo,
        clusterMat,
        crab: {
          torusGeo,
          torusMat,
          jetGeo,
          jetMat,
          dipoleGeo,
          dipoleMat,
          dipoleLines,
          cloudMat,
        },
      };
    }

    if (node.id === 'ring_nebula' || node.id === 'helix_nebula') {
      return {
        planeGeo,
        bhGeo: null,
        bhMat: null,
        nebulaMat: createPlanetaryRingNebulaMaterial(
          node.id === 'helix_nebula' ? 'helix' : 'ring'
        ),
        clusterGeo,
        clusterMat,
        crab: null,
      };
    }

    if (node.id === 'pillars_of_creation') {
      return {
        planeGeo,
        bhGeo: null,
        bhMat: null,
        nebulaMat: createPillarsDustMaterial(),
        clusterGeo,
        clusterMat,
        crab: null,
      };
    }

    if (node.id === 'orion_nebula' || node.id === 'carina_nebula' || node.id === 'pleiades') {
      const mode =
        node.id === 'orion_nebula'
          ? 'orion'
          : node.id === 'carina_nebula'
            ? 'carina'
            : 'pleiades';
      return {
        planeGeo,
        bhGeo: null,
        bhMat: null,
        nebulaMat: createNebulaBillboardMaterial(mode),
        clusterGeo,
        clusterMat,
        crab: null,
      };
    }

    return {
      planeGeo,
      bhGeo: null,
      bhMat: null,
      nebulaMat: null,
      clusterGeo,
      clusterMat,
      crab: null,
    };
  }, [node.id, billboardScale, starMultiplier]);

  useEffect(() => {
    bhMatRef.current = resources.bhMat;
    nebulaMatRef.current = resources.nebulaMat;
    clusterMatRef.current = resources.clusterMat;
    torusMatRef.current = resources.crab?.torusMat ?? null;
    jetMatRef.current = resources.crab?.jetMat ?? null;
    crabCloudMatRef.current = resources.crab?.cloudMat ?? null;

    return () => {
      bhMatRef.current = null;
      nebulaMatRef.current = null;
      clusterMatRef.current = null;
      torusMatRef.current = null;
      jetMatRef.current = null;
      crabCloudMatRef.current = null;

      resources.planeGeo.dispose();
      resources.bhGeo?.dispose();
      resources.bhMat?.dispose();
      resources.nebulaMat?.dispose();
      resources.clusterGeo?.dispose();
      resources.clusterMat?.dispose();
      if (resources.crab) {
        resources.crab.torusGeo.dispose();
        resources.crab.torusMat.dispose();
        resources.crab.jetGeo.dispose();
        resources.crab.jetMat.dispose();
        resources.crab.dipoleGeo.dispose();
        resources.crab.dipoleMat.dispose();
        resources.crab.cloudMat.dispose();
      }
    };
  }, [resources]);

  useFrame(({ camera }, rawDelta) => {
    const store = useCosmicStore.getState();
    const dt = Math.min(rawDelta, 0.1);

    // Sync local object-space camera position & smooth overview-to-closeup LOD for black holes
    if (bhMeshRef.current && bhMatRef.current) {
      _localCamScratch.copy(camera.position);
      bhMeshRef.current.worldToLocal(_localCamScratch);
      bhMatRef.current.uniforms.uLocalCamPos.value.copy(_localCamScratch);

      const dx = camera.position.x - position[0];
      const dy = camera.position.y - position[1];
      const dz = camera.position.z - position[2];
      const camDist = Math.sqrt(dx * dx + dy * dy + dz * dz);
      const isFocused = store.selectedBodyId === node.id;
      const distDetail = Math.max(0, Math.min(1, (32 - camDist) / 14));
      const targetDetail = isFocused ? Math.max(distDetail, 0.92) : distDetail;
      detailSmoothRef.current += (targetDetail - detailSmoothRef.current) * (1 - Math.exp(-dt * 6));
      bhMatRef.current.uniforms.uDetailLevel.value = detailSmoothRef.current;

      if (node.id === 'm87_blackhole') {
        bhMeshRef.current.scale.setScalar(3.6 + detailSmoothRef.current * 2.8);
      } else {
        bhMeshRef.current.scale.setScalar(3.2 + detailSmoothRef.current * 1.4);
      }
    }

    if (store.reducedMotion) return;
    elapsedRef.current += dt;
    const t = elapsedRef.current;

    if (bhMatRef.current) {
      bhMatRef.current.uniforms.uTime.value = t;
    }
    if (nebulaMatRef.current?.uniforms.uTime) {
      nebulaMatRef.current.uniforms.uTime.value = t;
    }
    if (clusterMatRef.current?.uniforms.uTime) {
      clusterMatRef.current.uniforms.uTime.value = t;
    }

    // Crab Pulsar 3D magnetosphere & Chandra shock waves (strictly <= 2.2 Hz redline)
    if (node.id === 'crab_pulsar') {
      if (torusMatRef.current) torusMatRef.current.uniforms.uTime.value = t;
      if (jetMatRef.current) jetMatRef.current.uniforms.uTime.value = t;
      if (crabCloudMatRef.current) crabCloudMatRef.current.uniforms.uTime.value = t;

      if (pulsarSpinRef.current) {
        pulsarSpinRef.current.rotation.y += dt * Math.PI * 2 * 0.34;
      }
      if (pulsarCoreRef.current) {
        const pulse = 1.0 + 0.20 * Math.sin(t * Math.PI * 2 * 2.2);
        pulsarCoreRef.current.scale.setScalar(pulse);
      }
    }
  });

  const handlePointerOver = (event: ThreeEvent<PointerEvent>) => {
    event.stopPropagation();
    setHoveredBody(node.id);
    if (typeof document !== 'undefined') {
      document.body.style.cursor = 'pointer';
    }
  };

  const handlePointerOut = (event: ThreeEvent<PointerEvent>) => {
    event.stopPropagation();
    if (useCosmicStore.getState().hoveredBodyId === node.id) {
      setHoveredBody(null);
    }
    if (typeof document !== 'undefined') {
      document.body.style.cursor = 'auto';
    }
  };

  const handleClick = (event: ThreeEvent<MouseEvent>) => {
    event.stopPropagation();
    if (event.delta > 4) return;
    const state = useCosmicStore.getState();
    if (state.drawerTempHidden && state.selectedBodyId === node.id) return;
    selectBody(node.id);
  };

  const isDraftOnly = beaconState === 'draft_only';
  const isUncharted = beaconState === 'uncharted';
  const showLabel =
    !isOverlayModalOpen &&
    transitionState === 'idle' &&
    !isSelected &&
    node.id !== 'milky_way';

  return (
    <group position={position} name={`wonder-${node.id}`}>
      {/* Invisible click hitbox scaled by catalog hitboxRadius */}
      <mesh
        name={`hitbox-${node.id}`}
        onPointerOver={handlePointerOver}
        onPointerOut={handlePointerOut}
        onClick={handleClick}
      >
        <sphereGeometry args={[Math.max(node.hitboxRadius, 2.4), 16, 16]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
      </mesh>

      {/* Embedded pinpoint star cluster matching MilkyWayScene star-dust language */}
      {resources.clusterGeo && resources.clusterMat && (
        <points
          geometry={resources.clusterGeo}
          material={resources.clusterMat}
          raycast={NO_RAYCAST}
        />
      )}

      {/* 1. Distance-Adaptive 3D Geodesic Raymarched Black Holes (M87* + Sagittarius A*) */}
      {(node.id === 'sagittarius_a' || node.id === 'm87_blackhole') &&
        resources.bhGeo &&
        resources.bhMat && (
          <mesh
            ref={bhMeshRef}
            geometry={resources.bhGeo}
            material={resources.bhMat}
            scale={node.id === 'm87_blackhole' ? 3.6 : 3.2}
            rotation={node.id === 'm87_blackhole' ? [0.28, 0.15, 0.42] : [0.18, 0, 0.12]}
            raycast={NO_RAYCAST}
          />
        )}

      {/* 2. Seamlessly Feathered Crab Nebula Supernova Cloud + 3D Chandra Pulsar Core */}
      {node.id === 'crab_pulsar' && resources.crab && (
        <group name="crab-pulsar-3d">
          {/* Boundary-less feathered Hubble ejecta & cyan synchrotron nebula cloud */}
          <mesh
            geometry={resources.planeGeo}
            material={resources.crab.cloudMat}
            scale={[billboardScale, billboardScale, 1]}
            raycast={NO_RAYCAST}
          />
          <group rotation={[0.32, 0.2, 0.46]}>
            {/* Central high-energy neutron star core (pulse <= 2.2 Hz) */}
            <mesh ref={pulsarCoreRef} raycast={NO_RAYCAST}>
              <sphereGeometry args={[0.14, 16, 16]} />
              <meshBasicMaterial color="#F0F9FF" toneMapped={false} />
            </mesh>
            {/* Compact Chandra equatorial pulsar wind shock torus */}
            <mesh
              geometry={resources.crab.torusGeo}
              material={resources.crab.torusMat}
              raycast={NO_RAYCAST}
            />
            {/* Rotating tilted magnetic dipole loops + slender bipolar synchrotron jets */}
            <group ref={pulsarSpinRef} rotation={[0.28, 0, 0.24]}>
              <primitive object={resources.crab.dipoleLines} />
              <mesh
                geometry={resources.crab.jetGeo}
                material={resources.crab.jetMat}
                raycast={NO_RAYCAST}
              />
              <mesh
                geometry={resources.crab.jetGeo}
                material={resources.crab.jetMat}
                rotation={[Math.PI, 0, 0]}
                raycast={NO_RAYCAST}
              />
            </group>
          </group>
        </group>
      )}

      {/* 3. Subtle Galactic Core Overview Anchor */}
      {node.id === 'milky_way' && (
        <mesh raycast={NO_RAYCAST}>
          <sphereGeometry args={[0.45, 16, 16]} />
          <meshBasicMaterial
            color="#FFFBEB"
            transparent
            opacity={0.22}
            depthWrite={false}
            blending={THREE.AdditiveBlending}
          />
        </mesh>
      )}

      {/* 4. Seamlessly Feathered Volumetric Nebulae, Planetary Gas Rings & Open Cluster */}
      {(node.id === 'pillars_of_creation' ||
        node.id === 'orion_nebula' ||
        node.id === 'carina_nebula' ||
        node.id === 'pleiades' ||
        node.id === 'ring_nebula' ||
        node.id === 'helix_nebula') &&
        resources.nebulaMat && (
          <mesh
            geometry={resources.planeGeo}
            material={resources.nebulaMat}
            scale={[billboardScale, billboardScale, 1]}
            raycast={NO_RAYCAST}
          />
        )}

      {/* Sleek minimal Milky Way Callout */}
      {showLabel && (
        <Html
          position={[0, 0, 0]}
          zIndexRange={[10, 0]}
          style={{ pointerEvents: 'none' }}
        >
          <div className="pointer-events-none relative h-0 w-0">
            <div
              className={`pointer-events-none absolute left-0 top-0 h-px w-6 origin-left transition-colors ${
                isHovered
                  ? 'bg-gradient-to-r from-amber-200/80 to-white/70'
                  : 'bg-gradient-to-r from-slate-300/50 to-slate-200/15'
              }`}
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
                  selectBody(node.id);
                }}
                onMouseEnter={() => setHoveredBody(node.id)}
                onMouseLeave={() => {
                  if (useCosmicStore.getState().hoveredBodyId === node.id) {
                    setHoveredBody(null);
                  }
                }}
                className={`flex cursor-pointer flex-col items-start whitespace-nowrap rounded border px-2 py-0.5 text-left transition-all ${
                  isHovered
                    ? 'border-white/30 bg-[rgba(10,14,22,0.88)] shadow-lg backdrop-blur-md'
                    : 'border-white/[0.08] bg-[rgba(8,10,16,0.52)] backdrop-blur-sm hover:border-white/25 hover:bg-[rgba(10,14,22,0.84)]'
                }`}
              >
                <div className="flex items-center gap-1.5">
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      isDraftOnly
                        ? 'bg-amber-400'
                        : isUncharted
                          ? 'bg-slate-500/70'
                          : 'bg-white/95'
                    }`}
                  />
                  <span className="font-mono text-[9.5px] tracking-[0.14em] text-slate-100">
                    {node.nameEn}
                  </span>
                  {node.id === 'm87_blackhole' && (
                    <span className="rounded bg-amber-300/15 px-1 font-mono text-[8px] tracking-widest text-amber-200">
                      EXTRAGALACTIC
                    </span>
                  )}
                </div>
                <span className="pl-3 text-[10.5px] font-light text-slate-300/90">
                  {node.nameZh}
                </span>
              </button>
            </div>
          </div>
        </Html>
      )}
    </group>
  );
}

/**
 * Renders all 10 layered Milky Way & Extragalactic deep-sky wonders with true 3D raymarched
 * black holes, 3D Chandra/Hubble pulsar magnetosphere, 3D planetary nebula shells, and
 * embedded pinpoint star clusters.
 */
export function DeepSkyWonders() {
  const { tier } = usePerformanceTier();
  const indexItems = useCosmicStore((s) => s.indexItems);
  const indexLoaded = useCosmicStore((s) => s.indexLoaded);
  const isAdminAuthenticated = useCosmicStore((s) => s.isAdminAuthenticated);

  const contentModeEnabled = useCosmicStore((s) => s.contentModeEnabled);
  const starMultiplier = tier === 'high' ? 1.0 : tier === 'medium' ? 0.65 : 0.35;
  const milkyWayNodes = useMemo(() => getCelestialsByView('milky_way'), []);

  const beaconStates = useMemo<Record<string, CelestialBeaconState>>(() => {
    const map: Record<string, CelestialBeaconState> = {};
    if (!contentModeEnabled) {
      for (const node of milkyWayNodes) {
        map[node.id] = 'lit';
      }
      return map;
    }
    for (const node of milkyWayNodes) {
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
  }, [milkyWayNodes, contentModeEnabled, indexItems, indexLoaded, isAdminAuthenticated]);

  return (
    <group name="deep-sky-wonders">
      {milkyWayNodes.map((node) => (
        <DeepSkyWonderItem
          key={node.id}
          node={node}
          beaconState={beaconStates[node.id] ?? 'uncharted'}
          starMultiplier={starMultiplier}
        />
      ))}
    </group>
  );
}

export default DeepSkyWonders;
