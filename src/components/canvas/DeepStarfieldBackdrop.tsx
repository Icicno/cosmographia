'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { usePerformanceTier } from '@/hooks/usePerformanceTier';
import { loadOptionalTexture } from '@/lib/assets';
import {
  LOGDEPTHBUF_FRAGMENT_MAIN,
  LOGDEPTHBUF_FRAGMENT_PARS,
  LOGDEPTHBUF_VERTEX_MAIN,
  LOGDEPTHBUF_VERTEX_PARS,
} from '@/shaders';
import { useCosmicStore } from '@/store/useCosmicStore';

const NO_RAYCAST: THREE.Object3D['raycast'] = () => {};

export interface DeepStarfieldBackdropProps {
  /**
   * - `solar`: Inside the Orion Arm looking out — tilted cool blue-grey Milky Way cloud band
   *   with a rich power-law twinkling starfield concentrated naturally along the galactic plane.
   * - `milky_way`: Extragalactic vantage overlooking our galaxy — ultra-faint cool cosmic mist
   *   and an isotropic 360° deep-extragalactic twinkling starfield with distinct seed & palette.
   */
  variant: 'solar' | 'milky_way';
}

function createMulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Build a power-law magnitude starfield with three visual tiers (faint dust stars,
 * mid-magnitude field stars, and sparse crisp bright stars) plus per-star asynchronous
 * twinkling parameters for natural "明灭不定" sky breathing.
 */
function buildTwinklingStarGeometry(
  variant: 'solar' | 'milky_way',
  count: number
): THREE.BufferGeometry {
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  // x = phase, y = angular frequency (rad/s), z = modulation depth [0..1]
  const twinkleParams = new Float32Array(count * 3);
  const haloWeights = new Float32Array(count);

  const isSolar = variant === 'solar';
  const rng = createMulberry32(isSolar ? 0x2f6e91b3 : 0x7a91c3e5);

  const palette = isSolar
    ? [
        new THREE.Color('#dbeafe'), // cool blue-white (B/A)
        new THREE.Color('#f8fafc'), // crisp pure white (F)
        new THREE.Color('#e2e8f0'), // silver-white
        new THREE.Color('#cbd5e1'), // cool slate-white
        new THREE.Color('#fef3c7'), // subtle warm pearl (G/K)
      ]
    : [
        new THREE.Color('#e2e8f0'), // deep silver-white
        new THREE.Color('#bfdbfe'), // cold sapphire-white
        new THREE.Color('#f1f5f9'), // ice white
        new THREE.Color('#ddd6fe'), // faint cold lavender-white
        new THREE.Color('#93c5fd'), // distant blue-grey star
      ];

  const minR = isSolar ? 2700 : 310;
  const maxR = isSolar ? 4450 : 445;

  for (let i = 0; i < count; i += 1) {
    const u = rng();
    const v = rng();
    const theta = u * Math.PI * 2;

    // Solar System sits inside the galactic plane (~44% stars concentrate near the Milky Way band);
    // Milky Way 3D sits in extragalactic space (100% isotropic 360° sphere distribution).
    let cosPhi: number;
    if (isSolar && rng() < 0.44) {
      // Smooth Gaussian-like concentration near galactic equator (y ≈ 0 in local dome space)
      const g = (rng() + rng() + rng() - 1.5) * 0.42;
      cosPhi = Math.max(-0.98, Math.min(0.98, g));
    } else {
      cosPhi = 2 * v - 1;
    }

    const sinPhi = Math.sqrt(Math.max(0, 1 - cosPhi * cosPhi));
    const radius = minR + rng() * (maxR - minR);

    positions[i * 3] = radius * sinPhi * Math.cos(theta);
    positions[i * 3 + 1] = radius * cosPhi;
    positions[i * 3 + 2] = radius * sinPhi * Math.sin(theta);

    const base = palette[Math.floor(rng() * palette.length)];
    const tierRoll = rng();

    let brightness: number;
    let sizeCssPx: number;
    let halo: number;
    let freq: number;
    let depth: number;

    if (tierRoll < 0.72) {
      // Tier 1 (~72%): faint pinpoint star dust, many gently fading in & out ("明灭不定")
      const t = rng();
      brightness = isSolar ? 0.16 + t * 0.26 : 0.12 + t * 0.22;
      sizeCssPx = isSolar ? 0.9 + t * 0.55 : 0.8 + t * 0.48;
      halo = 0.0;
      freq = 0.45 + rng() * 1.45;
      depth = rng() < 0.45 ? 0.60 + rng() * 0.34 : 0.24 + rng() * 0.28;
    } else if (tierRoll < 0.935) {
      // Tier 2 (~21.5%): medium field stars with natural shimmer
      const t = rng();
      brightness = isSolar ? 0.44 + t * 0.30 : 0.34 + t * 0.26;
      sizeCssPx = isSolar ? 1.5 + t * 0.85 : 1.3 + t * 0.68;
      halo = 0.32 + t * 0.34;
      freq = 0.38 + rng() * 1.15;
      depth = rng() < 0.35 ? 0.46 + rng() * 0.32 : 0.18 + rng() * 0.24;
    } else {
      // Tier 3 (~6.5%): sparse crisp first-magnitude anchor stars (sub-bloom ceiling so zero fat blobs)
      const t = rng();
      brightness = isSolar ? 0.72 + t * 0.14 : 0.58 + t * 0.16;
      sizeCssPx = isSolar ? 2.4 + t * 1.1 : 2.0 + t * 0.85;
      halo = 0.76 + t * 0.24;
      freq = 0.28 + rng() * 0.75;
      depth = 0.18 + rng() * 0.24;
    }

    colors[i * 3] = base.r * brightness;
    colors[i * 3 + 1] = base.g * brightness;
    colors[i * 3 + 2] = base.b * brightness;

    sizes[i] = sizeCssPx;
    haloWeights[i] = halo;
    twinkleParams[i * 3] = rng() * Math.PI * 2;
    twinkleParams[i * 3 + 1] = freq;
    twinkleParams[i * 3 + 2] = depth;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
  geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  geometry.setAttribute('aHalo', new THREE.BufferAttribute(haloWeights, 1));
  geometry.setAttribute('aTwinkle', new THREE.BufferAttribute(twinkleParams, 3));
  return geometry;
}

/**
 * One-time CPU preprocessing on a 512×256 offscreen canvas that strips 100% of
 * 1–2px baked stars from `milky_way_albedo_2k.webp` (via 3×3 percentile/min filter
 * + smooth box blur), leaving a velvety, square-free cool blue-grey photographic
 * Milky Way cloud map sampled with a SINGLE GPU texture2D lookup per pixel.
 */
let cachedStarFreeCanvas: HTMLCanvasElement | null = null;

function createTextureFromStarFreeCanvas(
  canvas: HTMLCanvasElement
): THREE.CanvasTexture {
  const cloudTex = new THREE.CanvasTexture(canvas);
  cloudTex.colorSpace = THREE.SRGBColorSpace;
  cloudTex.wrapS = THREE.RepeatWrapping;
  cloudTex.wrapT = THREE.ClampToEdgeWrapping;
  cloudTex.magFilter = THREE.LinearFilter;
  cloudTex.minFilter = THREE.LinearMipmapLinearFilter;
  cloudTex.needsUpdate = true;
  return cloudTex;
}

function extractStarFreeCloudTexture(sourceTex: THREE.Texture): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  if (cachedStarFreeCanvas) {
    return createTextureFromStarFreeCanvas(cachedStarFreeCanvas);
  }
  const img = sourceTex.image as CanvasImageSource | undefined;
  if (!img) return null;

  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  ctx.drawImage(img, 0, 0, w, h);
  const srcData = ctx.getImageData(0, 0, w, h).data;
  const eroded = new Uint8ClampedArray(w * h * 4);

  // Step 1: 5-tap cross pairwise-minimum erosion (completely erases isolated baked stars)
  const rad = 2;
  for (let y = 0; y < h; y += 1) {
    const yUp = Math.max(0, y - rad);
    const yDn = Math.min(h - 1, y + rad);
    for (let x = 0; x < w; x += 1) {
      const xLt = (x - rad + w) % w;
      const xRt = (x + rad) % w;
      const idx = (y * w + x) * 4;
      const iU = (yUp * w + x) * 4;
      const iD = (yDn * w + x) * 4;
      const iL = (y * w + xLt) * 4;
      const iR = (y * w + xRt) * 4;

      for (let c = 0; c < 3; c += 1) {
        const pairV = Math.min(srcData[iU + c], srcData[iD + c]);
        const pairH = Math.min(srcData[iL + c], srcData[iR + c]);
        eroded[idx + c] = Math.min(srcData[idx + c], Math.max(pairV, pairH));
      }
      eroded[idx + 3] = 255;
    }
  }

  // Step 2: Light 3×3 smoothing pass to yield silky photographic dust clouds with zero texel blocks
  const outImage = ctx.createImageData(w, h);
  const out = outImage.data;
  for (let y = 0; y < h; y += 1) {
    const y0 = Math.max(0, y - 1);
    const y2 = Math.min(h - 1, y + 1);
    for (let x = 0; x < w; x += 1) {
      const x0 = (x - 1 + w) % w;
      const x2 = (x + 1) % w;
      const idx = (y * w + x) * 4;
      for (let c = 0; c < 3; c += 1) {
        const sum =
          eroded[(y0 * w + x0) * 4 + c] +
          eroded[(y0 * w + x) * 4 + c] * 2 +
          eroded[(y0 * w + x2) * 4 + c] +
          eroded[(y * w + x0) * 4 + c] * 2 +
          eroded[idx + c] * 4 +
          eroded[(y * w + x2) * 4 + c] * 2 +
          eroded[(y2 * w + x0) * 4 + c] +
          eroded[(y2 * w + x) * 4 + c] * 2 +
          eroded[(y2 * w + x2) * 4 + c];
        out[idx + c] = Math.round(sum / 16);
      }
      out[idx + 3] = 255;
    }
  }

  ctx.putImageData(outImage, 0, 0);
  cachedStarFreeCanvas = canvas;
  return createTextureFromStarFreeCanvas(canvas);
}

export function DeepStarfieldBackdrop({ variant }: DeepStarfieldBackdropProps) {
  const { tier, reducedMotion } = usePerformanceTier();
  const [milkyWayTex, setMilkyWayTex] = useState<THREE.Texture | null>(null);
  const starMatRef = useRef<THREE.ShaderMaterial | null>(null);
  const elapsedRef = useRef(0);

  const isSolar = variant === 'solar';
  const domeRadius = isSolar ? 4800 : 460;
  const starCount = isSolar
    ? tier === 'high'
      ? 5600
      : tier === 'medium'
        ? 3600
        : 1800
    : tier === 'high'
      ? 3800
      : tier === 'medium'
        ? 2500
        : 1300;

  useEffect(() => {
    let cancelled = false;
    let processed: THREE.Texture | null = null;

    void loadOptionalTexture('textures/milky_way_albedo_2k.webp').then((tex) => {
      if (cancelled) {
        tex?.dispose();
        return;
      }
      if (tex) {
        const starFree = extractStarFreeCloudTexture(tex);
        tex.dispose();
        if (starFree) {
          processed = starFree;
          setMilkyWayTex(starFree);
        }
      }
    });

    return () => {
      cancelled = true;
      processed?.dispose();
    };
  }, []);

  // Layer 1: Single-tap cool blue-grey photographic Milky Way cloud dome (zero mipmap bloat, zero GPU overhead)
  const cloudDome = useMemo(() => {
    const geometry = new THREE.SphereGeometry(domeRadius, 48, 32);
    const material = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uMap: { value: milkyWayTex },
        uHasMap: { value: milkyWayTex ? 1.0 : 0.0 },
        uIsSolar: { value: isSolar ? 1.0 : 0.0 },
      },
      vertexShader: /* glsl */ `
        ${LOGDEPTHBUF_VERTEX_PARS}
        varying vec2 vUv;
        varying vec3 vDir;

        void main() {
          vUv = uv;
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          ${LOGDEPTHBUF_VERTEX_MAIN}
        }
      `,
      fragmentShader: /* glsl */ `
        ${LOGDEPTHBUF_FRAGMENT_PARS}
        uniform sampler2D uMap;
        uniform float uHasMap;
        uniform float uIsSolar;
        varying vec2 vUv;
        varying vec3 vDir;

        float hash31(vec3 p) {
          p = fract(p * 0.1031);
          p += dot(p, p.yzx + 33.33);
          return fract((p.x + p.y) * p.z);
        }

        float noise3(vec3 x) {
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

        void main() {
          vec3 baseVoid = uIsSolar > 0.5
            ? vec3(0.0014, 0.0020, 0.0038)
            : vec3(0.0011, 0.0016, 0.0034);
          float planeDist = abs(vDir.y);

          if (uHasMap > 0.5) {
            // Single texture2D lookup on our pre-cleaned star-free photographic Milky Way cloud texture:
            // zero 2K star squares, zero per-frame multi-tap filter overhead.
            vec3 cloudRgb = texture2D(uMap, vUv).rgb;
            float cloudLuma = dot(cloudRgb, vec3(0.2126, 0.7152, 0.0722));
            float floorMask = smoothstep(0.0018, 0.015, cloudLuma);

            if (uIsSolar > 0.5) {
              // Solar System: pure deep-black space with tilted warm-golden Milky Way dust band
              float bandMask = exp(-planeDist * planeDist * 5.6);
              float coreWarmth = exp(-planeDist * planeDist * 14.0);
              vec3 warmDust = mix(vec3(cloudLuma), cloudRgb, 0.55) * mix(vec3(1.12, 0.86, 0.56), vec3(1.36, 1.02, 0.58), coreWarmth);
              vec3 bandCol = warmDust * (0.20 + 4.15 * bandMask) * floorMask;
              gl_FragColor = vec4(vec3(0.0010, 0.0012, 0.0022) + clamp(bandCol, vec3(0.0), vec3(0.165)), 1.0);
            } else {
              // Milky Way 3D (extragalactic vantage): ultra-faint cool blue-grey isotropic cosmic mist
              vec3 coolCloud = mix(vec3(cloudLuma), cloudRgb, 0.85) * vec3(0.86, 0.96, 1.15);
              float wideMist = 0.22 + 0.48 * exp(-planeDist * planeDist * 2.4);
              vec3 mistCol = coolCloud * (0.85 * wideMist) * floorMask;
              gl_FragColor = vec4(baseVoid + clamp(mistCol, vec3(0.0), vec3(0.032)), 1.0);
            }
            ${LOGDEPTHBUF_FRAGMENT_MAIN}
            return;
          }

          // Procedural fallback when R2 texture is unconfigured
          float n1 = noise3(vDir * 6.0);
          float n2 = noise3(vDir * 14.0) * 0.5;
          float cloud = smoothstep(0.32, 0.85, n1 * 0.72 + n2 * 0.42);
          float band = exp(-planeDist * planeDist * (uIsSolar > 0.5 ? 9.0 : 3.2));
          float rift = 1.0 - exp(-planeDist * planeDist * 90.0) * smoothstep(0.42, 0.76, n2 * 2.0) * 0.65;
          vec3 fallbackTint = uIsSolar > 0.5 ? vec3(0.072, 0.052, 0.028) : vec3(0.038, 0.048, 0.072);
          vec3 fallbackCol = fallbackTint * band * cloud * rift * (uIsSolar > 0.5 ? 1.0 : 0.32);
          gl_FragColor = vec4(baseVoid + fallbackCol, 1.0);
          ${LOGDEPTHBUF_FRAGMENT_MAIN}
        }
      `,
    });
    return { geometry, material };
  }, [domeRadius, isSolar, milkyWayTex]);

  // Layer 2: Power-law magnitude GPU twinkling starfield (single DrawCall)
  const starfield = useMemo(() => {
    const geometry = buildTwinklingStarGeometry(variant, starCount);
    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uAnimate: { value: 1 },
        uPixelRatio: {
          value: typeof window !== 'undefined' ? Math.min(window.devicePixelRatio, 2) : 1,
        },
      },
      vertexShader: /* glsl */ `
        ${LOGDEPTHBUF_VERTEX_PARS}
        attribute vec3 aColor;
        attribute float aSize;
        attribute float aHalo;
        attribute vec3 aTwinkle;

        uniform float uTime;
        uniform float uAnimate;
        uniform float uPixelRatio;

        varying vec3 vColor;
        varying float vHalo;

        void main() {
          // Asynchronous dual-frequency breathing ("明灭不定") — organic, non-periodic shimmer
          float w1 = sin(uTime * aTwinkle.y + aTwinkle.x);
          float w2 = sin(uTime * (aTwinkle.y * 1.618 + 0.37) + aTwinkle.x * 2.13);
          float wave = 0.5 + 0.5 * (w1 * 0.62 + w2 * 0.38);
          // Slightly sharper trough so faint stars genuinely wink out and re-emerge
          float shaped = wave * wave * (3.0 - 2.0 * wave);
          float twinkle = mix(1.0, (1.0 - aTwinkle.z) + aTwinkle.z * shaped, uAnimate);

          vColor = aColor * twinkle;
          vHalo = aHalo;

          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          // Crisp CSS-pixel-consistent sizing across 1x & 2x Retina screens
          float sizeScale = 0.88 + 0.18 * twinkle;
          gl_PointSize = clamp(aSize * uPixelRatio * sizeScale, 1.0, 6.4);
          ${LOGDEPTHBUF_VERTEX_MAIN}
        }
      `,
      fragmentShader: /* glsl */ `
        ${LOGDEPTHBUF_FRAGMENT_PARS}
        varying vec3 vColor;
        varying float vHalo;

        void main() {
          vec2 c = gl_PointCoord - vec2(0.5);
          float r = length(c);
          if (r > 0.5) discard;

          // Razor-crisp needle core + delicate halo reserved strictly for brighter magnitude stars
          float core = exp(-r * r * 42.0);
          float halo = exp(-r * r * 11.0) * 0.24 * vHalo;
          float strength = core + halo;
          vec3 outCol = clamp(vColor * strength, vec3(0.0), vec3(0.84));
          gl_FragColor = vec4(outCol, clamp(strength * 0.92, 0.0, 0.96));
          ${LOGDEPTHBUF_FRAGMENT_MAIN}
        }
      `,
    });
    return { geometry, material };
  }, [variant, starCount]);

  useEffect(() => {
    return () => {
      cloudDome.geometry.dispose();
      cloudDome.material.dispose();
    };
  }, [cloudDome]);

  useEffect(() => {
    starMatRef.current = starfield.material;
    return () => {
      starMatRef.current = null;
      starfield.geometry.dispose();
      starfield.material.dispose();
    };
  }, [starfield]);

  useFrame((_state, rawDelta) => {
    const mat = starMatRef.current;
    if (!mat) return;
    const store = useCosmicStore.getState();
    if ((isSolar && store.viewMode !== 'solar') || (!isSolar && store.viewMode !== 'milky_way')) {
      return;
    }
    const isReduced = reducedMotion || store.reducedMotion;
    mat.uniforms.uAnimate.value = isReduced ? 0.0 : 1.0;
    if (!isReduced) {
      elapsedRef.current += Math.min(rawDelta, 0.1);
      mat.uniforms.uTime.value = elapsedRef.current;
    }
  });

  // Distinct sky orientations so Solar System (tilted ~60° galactic belt) and Milky Way
  // (extragalactic vista) feel unmistakably situated in different regions of space.
  const domeRotation: [number, number, number] = isSolar
    ? [0.54, 0.32, -0.82]
    : [-0.88, 1.95, 0.46];

  return (
    <group rotation={domeRotation} name={`deep-starfield-backdrop-${variant}`}>
      <mesh
        geometry={cloudDome.geometry}
        material={cloudDome.material}
        raycast={NO_RAYCAST}
      />
      <points
        geometry={starfield.geometry}
        material={starfield.material}
        raycast={NO_RAYCAST}
      />
    </group>
  );
}

export default DeepStarfieldBackdrop;
