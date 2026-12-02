import * as THREE from 'three';

/**
 * Procedural 3D Simplex / domain-warped fBM solar corona & limb prominence GLSL shader
 * with `uTime` convective plasma flow and explicit logarithmic depth buffer support.
 */

export interface SunCoronaMaterialOptions {
  /** Primary solar plasma core color (defaults to `#FFB347`). */
  coreColor?: THREE.ColorRepresentation;
  /** Incandescent high-temperature prominence/edge highlight color (defaults to `#FFE08A`). */
  edgeColor?: THREE.ColorRepresentation;
  /** Outer deep coronal filament tint (defaults to `#E84D0E`). */
  flareColor?: THREE.ColorRepresentation;
  /** Overall additive coronal emission intensity (defaults to `0.95`). */
  intensity?: number;
  /** Temporal animation speed multiplier for plasma flow (defaults to `0.28`). */
  flowSpeed?: number;
  /** Spatial frequency of convective plasma cells (defaults to `3.2`). */
  noiseScale?: number;
  /** Subtle radial vertex breathing displacement ratio (defaults to `0.022`). */
  displacement?: number;
}

const SIMPLEX_NOISE_3D_GLSL = /* glsl */ `
vec4 coronaPermute(vec4 x) {
  return mod(((x * 34.0) + 1.0) * x, 289.0);
}

vec4 coronaTaylorInvSqrt(vec4 r) {
  return 1.79284291400159 - 0.85373472095314 * r;
}

float coronaSnoise3D(vec3 v) {
  const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
  const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);

  vec3 i = floor(v + dot(v, C.yyy));
  vec3 x0 = v - i + dot(i, C.xxx);

  vec3 g = step(x0.yzx, x0.xyz);
  vec3 l = vec3(1.0) - g;
  vec3 i1 = min(g.xyz, l.zxy);
  vec3 i2 = max(g.xyz, l.zxy);

  vec3 x1 = x0 - i1 + C.xxx;
  vec3 x2 = x0 - i2 + C.yyy;
  vec3 x3 = x0 - D.yyy;

  i = mod(i, 289.0);
  vec4 p = coronaPermute(
    coronaPermute(
      coronaPermute(i.z + vec4(0.0, i1.z, i2.z, 1.0)) +
      i.y + vec4(0.0, i1.y, i2.y, 1.0)
    ) +
    i.x + vec4(0.0, i1.x, i2.x, 1.0)
  );

  float n_ = 1.0 / 7.0;
  vec3 ns = n_ * D.wyz - D.xzx;

  vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
  vec4 x_ = floor(j * ns.z);
  vec4 y_ = floor(j - 7.0 * x_);

  vec4 x = x_ * ns.x + ns.yyyy;
  vec4 y = y_ * ns.x + ns.yyyy;
  vec4 h = vec4(1.0) - abs(x) - abs(y);

  vec4 b0 = vec4(x.xy, y.xy);
  vec4 b1 = vec4(x.zw, y.zw);

  vec4 s0 = floor(b0) * 2.0 + 1.0;
  vec4 s1 = floor(b1) * 2.0 + 1.0;
  vec4 sh = -step(h, vec4(0.0));

  vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
  vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;

  vec3 p0 = vec3(a0.xy, h.x);
  vec3 p1 = vec3(a0.zw, h.y);
  vec3 p2 = vec3(a1.xy, h.z);
  vec3 p3 = vec3(a1.zw, h.w);

  vec4 norm = coronaTaylorInvSqrt(
    vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3))
  );
  p0 *= norm.x;
  p1 *= norm.y;
  p2 *= norm.z;
  p3 *= norm.w;

  vec4 m = max(
    vec4(0.6) - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)),
    vec4(0.0)
  );
  m = m * m;
  return 42.0 * dot(
    m * m,
    vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3))
  );
}
`;

export const SUN_CORONA_VERTEX_SHADER = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>

uniform float uTime;
uniform float uFlowSpeed;
uniform float uDisplacement;

varying vec3 vLocalDir;
varying vec3 vNormalDir;
varying vec3 vViewDir;
varying float vPulseNoise;

${SIMPLEX_NOISE_3D_GLSL}

void main() {
  vec3 dir = normalize(position);
  vLocalDir = dir;

  float t = uTime * uFlowSpeed;
  float swell = coronaSnoise3D(dir * 2.35 + vec3(t * 0.65, -t * 0.45, t * 0.35));
  vPulseNoise = swell;

  // Subtle organic prominence breathing (never clips inner photosphere at 1.0 vs 1.18)
  vec3 displacedPos = position + normal * (swell * length(position) * uDisplacement);

  vec4 mvPosition = modelViewMatrix * vec4(displacedPos, 1.0);
  vNormalDir = normalize(normalMatrix * normal);
  vViewDir = normalize(-mvPosition.xyz);

  gl_Position = projectionMatrix * mvPosition;

  #include <logdepthbuf_vertex>
}
`;

export const SUN_CORONA_FRAGMENT_SHADER = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>

uniform vec3 uCoreColor;
uniform vec3 uEdgeColor;
uniform vec3 uFlareColor;
uniform float uTime;
uniform float uOpacity;
uniform float uFlowSpeed;
uniform float uNoiseScale;

varying vec3 vLocalDir;
varying vec3 vNormalDir;
varying vec3 vViewDir;
varying float vPulseNoise;

${SIMPLEX_NOISE_3D_GLSL}

float coronaFbm(vec3 p) {
  float value = 0.0;
  float amplitude = 0.5;
  for (int i = 0; i < 4; i++) {
    value += amplitude * (coronaSnoise3D(p) * 0.5 + 0.5);
    p = p * 2.08 + vec3(7.1, -5.3, 3.7);
    amplitude *= 0.5;
  }
  return value;
}

float coronaRidgedFbm(vec3 p) {
  float value = 0.0;
  float amplitude = 0.55;
  for (int i = 0; i < 3; i++) {
    float ridge = 1.0 - abs(coronaSnoise3D(p));
    value += amplitude * ridge * ridge;
    p = p * 2.15 + vec3(-4.7, 6.2, -2.9);
    amplitude *= 0.48;
  }
  return value;
}

void main() {
  vec3 N = normalize(vNormalDir);
  vec3 V = normalize(vViewDir);
  vec3 dir = normalize(vLocalDir);

  float ndotv = clamp(dot(N, V), 0.0, 1.0);
  float t = uTime * uFlowSpeed;

  // Domain-warped convective plasma turbulence in seamless 3D spherical coordinates
  vec3 q = dir * uNoiseScale;
  vec3 warp = vec3(
    coronaSnoise3D(q + vec3(t * 0.72, -t * 0.35, 0.0)),
    coronaSnoise3D(q + vec3(4.3, t * 0.58, -t * 0.42)),
    coronaSnoise3D(q + vec3(-2.8, 1.9, t * 0.64))
  );

  float plasmaCells = coronaFbm(q * 1.15 + warp * 0.55 + vec3(0.0, t * 0.25, -t * 0.2));
  float filaments = coronaRidgedFbm(q * 1.65 + warp * 0.72 - vec3(t * 0.4, -t * 0.3, t * 0.25));

  // On the 1.18x outer corona shell, rays tangent to the inner photosphere hit around ndotv ~= 0.52.
  // Peak coronal brightness right at the chromosphere horizon and feather outer tendrils to zero.
  float chromospherePeak = exp(-pow2((ndotv - 0.50) / 0.23));
  float outerHalo = pow(max(1.0 - ndotv, 1e-4), 1.9) * smoothstep(0.02, 0.34, ndotv + filaments * 0.14);
  float outerFeather = smoothstep(0.0, 0.26 + filaments * 0.16, ndotv);
  float surfaceVeil = smoothstep(0.42, 1.0, ndotv) * (0.14 + 0.32 * plasmaCells);

  float prominenceBoost = 0.65 + 0.95 * filaments + 0.15 * vPulseNoise;
  float radiance =
    (chromospherePeak * prominenceBoost + outerHalo * (0.55 + 0.75 * plasmaCells) + surfaceVeil) *
    outerFeather;

  // Physical solar temperature gradient: deep crimson outer flares -> golden plasma -> white-gold hot core
  float heat = clamp(chromospherePeak * 0.68 + filaments * 0.48 + plasmaCells * 0.24 - (1.0 - ndotv) * 0.38, 0.0, 1.0);
  vec3 lowToMid = mix(uFlareColor, uCoreColor, smoothstep(0.08, 0.52, heat));
  vec3 hotColor = mix(lowToMid, uEdgeColor, smoothstep(0.46, 0.88, heat));
  vec3 incandescent = mix(hotColor, vec3(1.0, 0.97, 0.88), smoothstep(0.78, 1.0, heat) * 0.55);

  // Calibrated HDR intensity so active flares trigger selective Bloom cleanly without whiteout
  vec3 finalColor = incandescent * radiance * uOpacity * 1.18;
  float alpha = clamp(radiance * uOpacity, 0.0, 1.0);

  gl_FragColor = vec4(finalColor, alpha);

  #include <logdepthbuf_fragment>
}
`;

export function createSunCoronaMaterial(
  options: SunCoronaMaterialOptions = {}
): THREE.ShaderMaterial {
  const coreColor = new THREE.Color(options.coreColor ?? '#FFB347');
  const edgeColor = new THREE.Color(options.edgeColor ?? '#FFE08A');
  const flareColor = new THREE.Color(options.flareColor ?? '#E84D0E');

  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide,
    toneMapped: false,
    uniforms: {
      uCoreColor: { value: coreColor },
      uEdgeColor: { value: edgeColor },
      uFlareColor: { value: flareColor },
      uTime: { value: 0 },
      uOpacity: { value: options.intensity ?? 0.92 },
      uFlowSpeed: { value: options.flowSpeed ?? 0.28 },
      uNoiseScale: { value: options.noiseScale ?? 3.2 },
      uDisplacement: { value: options.displacement ?? 0.022 },
    },
    vertexShader: SUN_CORONA_VERTEX_SHADER,
    fragmentShader: SUN_CORONA_FRAGMENT_SHADER,
  });
}
