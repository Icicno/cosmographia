import * as THREE from 'three';

/**
 * Relativistic Black Hole shaders with explicit logarithmic depth buffer support:
 * 1. Swirling Keplerian accretion disk with relativistic Doppler beaming, domain-warped
 *    plasma turbulence, and physical blackbody temperature color ramp.
 * 2. Gravitational lensing photon ring / Einstein distortion halo wrapping around the
 *    event horizon shadow.
 *
 * `createBlackHoleMaterial` preserves 100% backward compatibility with Phase 0/1/3 callers
 * and defaults to `'auto'` geometry detection so it renders an authentic Doppler-beamed
 * accretion disk on planar/ring meshes and a gravitational-lensing photon ring + lensed
 * disk halo on spherical meshes.
 */

export type BlackHoleShaderMode = 'auto' | 'disk' | 'lensing';

export interface BlackHoleMaterialOptions {
  /** Primary mid-temperature accretion disk plasma color (defaults to `#F97316`). */
  diskColor?: THREE.ColorRepresentation;
  /** High-energy inner photon ring / Doppler-approaching accent tint (defaults to `#FDBA74`). */
  accentColor?: THREE.ColorRepresentation;
  /** Deep red-shifted outer disk plasma tint (defaults to `#7C1D0C`). */
  outerColor?: THREE.ColorRepresentation;
  /** Overall emissive radiance multiplier (defaults to `1.0`). */
  intensity?: number;
  /** Differential Keplerian orbital rotation rate (defaults to `0.85`). */
  spinSpeed?: number;
  /** Relativistic Doppler beaming brightness & color shift strength (defaults to `0.62`). */
  dopplerStrength?: number;
  /** Normalized inner ISCO / photon ring radius on planar disk meshes (defaults to `0.34`). */
  innerRadius?: number;
  /** Geometry shader mode: `'auto'` adapts seamlessly to disk or sphere geometry. */
  mode?: BlackHoleShaderMode;
}

const BLACKHOLE_NOISE_GLSL = /* glsl */ `
vec4 bhPermute(vec4 x) {
  return mod(((x * 34.0) + 1.0) * x, 289.0);
}

vec4 bhTaylorInvSqrt(vec4 r) {
  return 1.79284291400159 - 0.85373472095314 * r;
}

float bhSnoise3D(vec3 v) {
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
  vec4 p = bhPermute(
    bhPermute(
      bhPermute(i.z + vec4(0.0, i1.z, i2.z, 1.0)) +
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

  vec4 norm = bhTaylorInvSqrt(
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

float bhFbm(vec3 p) {
  float value = 0.0;
  float amplitude = 0.5;
  for (int i = 0; i < 4; i++) {
    value += amplitude * (bhSnoise3D(p) * 0.5 + 0.5);
    p = p * 2.04 + vec3(5.3, -3.9, 8.1);
    amplitude *= 0.5;
  }
  return value;
}
`;

export const BLACKHOLE_VERTEX_SHADER = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>

varying vec2 vUv;
varying vec3 vLocalPos;
varying vec3 vLocalNormal;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying vec3 vWorldTangent;

void main() {
  vUv = uv;
  vLocalPos = position;
  vLocalNormal = normalize(normal);

  vec4 worldPosition = modelMatrix * vec4(position, 1.0);
  vWorldPos = worldPosition.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * normal);

  // Orbital swirl tangent: in-plane cross product for flat disks, spin-axis cross for spheres
  vec3 radial = length(position) > 0.0001 ? normalize(position) : vec3(1.0, 0.0, 0.0);
  float radialAlign = abs(dot(radial, vLocalNormal));
  vec3 diskTangent = cross(vLocalNormal, radial);
  vec3 sphereTangent = cross(vec3(0.0, 1.0, 0.0), radial);
  vec3 rawTangent = mix(diskTangent, sphereTangent, smoothstep(0.3, 0.7, radialAlign));
  vec3 localTangent = length(rawTangent) > 0.0001 ? normalize(rawTangent) : vec3(1.0, 0.0, 0.0);
  vWorldTangent = normalize(mat3(modelMatrix) * localTangent);

  vec4 mvPosition = viewMatrix * worldPosition;
  gl_Position = projectionMatrix * mvPosition;

  #include <logdepthbuf_vertex>
}
`;

export const BLACKHOLE_FRAGMENT_SHADER = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>

uniform vec3 uDiskColor;
uniform vec3 uAccentColor;
uniform vec3 uOuterColor;
uniform float uTime;
uniform float uOpacity;
uniform float uSpinSpeed;
uniform float uDopplerStrength;
uniform float uInnerRadius;
uniform float uMode;

varying vec2 vUv;
varying vec3 vLocalPos;
varying vec3 vLocalNormal;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying vec3 vWorldTangent;

${BLACKHOLE_NOISE_GLSL}

/**
 * Physical relativistic blackbody color ramp modulated by Doppler shift.
 * Cool outer plasma -> fiery disk core -> incandescent inner photon edge.
 */
vec3 sampleBlackHoleTemperature(float temp, float doppler) {
  float shifted = clamp(temp + doppler * 0.22, 0.0, 1.0);
  vec3 coolToMid = mix(uOuterColor, uDiskColor, smoothstep(0.05, 0.48, shifted));
  vec3 midToHot = mix(coolToMid, uAccentColor, smoothstep(0.45, 0.84, shifted));
  vec3 whiteHot = mix(midToHot, vec3(1.0, 0.97, 0.92), smoothstep(0.76, 1.0, shifted) * 0.72);
  return whiteHot;
}

/**
 * Swirling Keplerian accretion disk with seamless polar plasma filaments & Doppler beaming.
 */
vec4 evaluateAccretionDisk(vec3 viewDir, float doppler) {
  vec2 centered = (vUv - vec2(0.5)) * 2.0;
  float r = length(centered);
  float angle = r > 1e-4 ? atan(centered.y, centered.x) : 0.0;

  // Keplerian differential angular velocity (inner orbits whirl much faster)
  float safeR = max(r, 0.20);
  float omega = uSpinSpeed / pow(safeR, 1.28);
  float twist = angle + omega * uTime + 5.2 * log(safeR);

  // Sample 3D simplex fBM on periodic (cos, sin) coordinates for zero seam at +/-PI
  vec3 spiralCoord = vec3(
    cos(twist) * (1.8 + r * 3.4),
    sin(twist) * (1.8 + r * 3.4),
    r * 5.2 - uTime * uSpinSpeed * 0.45
  );
  float swirlPrimary = bhFbm(spiralCoord);
  float swirlFine = bhFbm(spiralCoord * 2.35 + vec3(swirlPrimary * 1.4, -swirlPrimary * 0.9, uTime * 0.3));

  // Fine concentric magnetic shear lanes
  float shearLanes = 0.5 + 0.5 * sin(r * 34.0 - uTime * uSpinSpeed * 2.2 + swirlPrimary * 5.0);

  // Radial density profile: pitch-dark inside event horizon, razor-hot ISCO photon edge, wispy outer decay
  float innerCut = smoothstep(uInnerRadius - 0.06, uInnerRadius + 0.05, r);
  float outerFade = 1.0 - smoothstep(0.58, 0.99, r);
  float photonRing = exp(-pow2((r - (uInnerRadius + 0.04)) / 0.055));

  float filamentDensity = mix(0.42, 1.38, swirlPrimary * 0.65 + swirlFine * 0.35) * (0.72 + 0.28 * shearLanes);
  float radialProfile = innerCut * outerFade * (0.35 + 0.95 * pow(max(1.0 - r, 1e-4), 0.75));

  // Relativistic Doppler beaming: approaching plasma brightens & blue/white-shifts, receding side dims & reddens
  float beaming = clamp(1.0 + doppler * uDopplerStrength, 0.38, 1.85);
  beaming = beaming * beaming * 0.65 + beaming * 0.35;

  float temperature = clamp(
    pow(max(1.0 - r, 1e-4), 1.15) * 0.78 + photonRing * 0.55 + swirlFine * 0.24,
    0.0,
    1.0
  );

  vec3 plasmaColor = sampleBlackHoleTemperature(temperature, doppler);
  float radiance = (radialProfile * filamentDensity + photonRing * 1.25) * beaming;

  // Gentle viewing-angle optical depth boost when seen near edge-on
  float ndotv = abs(dot(normalize(vWorldNormal), viewDir));
  float grazingBoost = 1.0 + 0.28 * (1.0 - ndotv);

  vec3 finalRgb = plasmaColor * radiance * grazingBoost * uOpacity * 1.15;
  float alpha = clamp((radialProfile * filamentDensity * 0.92 + photonRing * 0.95) * uOpacity, 0.0, 1.0);
  return vec4(finalRgb, alpha);
}

/**
 * Gravitational lensing photon ring, Einstein distortion halo, and bent equatorial plasma wrap.
 */
vec4 evaluateGravitationalLensing(vec3 viewDir, float doppler) {
  vec3 N = normalize(vWorldNormal);
  if (!gl_FrontFacing) {
    N = -N;
  }

  vec3 localDir = normalize(vLocalPos + vec3(1e-5));
  float ndotv = clamp(dot(N, viewDir), 0.0, 1.0);

  // Primary relativistic photon ring hugging the event horizon shadow silhouette
  float photonRing = exp(-pow2((ndotv - 0.36) / 0.068));

  // Secondary gravitationally lensed Einstein halo + outer soft distortion feather
  float einsteinHalo = exp(-pow2((ndotv - 0.21) / 0.15)) * 0.62;
  float outerFeather = smoothstep(0.0, 0.13, ndotv);

  // Swirling plasma turbulence along the lensed light paths
  float azimuth = (abs(localDir.x) + abs(localDir.z)) > 1e-4
    ? atan(localDir.z, localDir.x)
    : 0.0;
  float spinAngle = azimuth + uTime * uSpinSpeed * 1.15 + 3.2 * (1.0 - ndotv);
  vec3 noiseCoord = vec3(
    cos(spinAngle) * 2.4,
    localDir.y * 3.8 + sin(spinAngle * 2.0) * 0.25,
    sin(spinAngle) * 2.4 - uTime * uSpinSpeed * 0.35
  );
  float plasma = bhFbm(noiseCoord);
  float fineStreaks = bhFbm(noiseCoord * 2.2 + vec3(plasma * 1.3));

  // Equatorial accretion band warped over the poles by gravitational light bending
  float equatorialBand = exp(-pow2(localDir.y / 0.26)) * smoothstep(0.10, 0.55, ndotv);
  float lensedArch = (photonRing * (1.15 + 0.65 * fineStreaks) + einsteinHalo * (0.55 + 0.75 * plasma)) * outerFeather;

  // Relativistic Doppler crescent asymmetry (iconic EHT bright side)
  float beaming = clamp(1.0 + doppler * uDopplerStrength * 0.85, 0.45, 1.72);
  float backAttenuation = gl_FrontFacing ? 1.0 : 0.28;

  float temperature = clamp(photonRing * 0.82 + equatorialBand * 0.42 + fineStreaks * 0.28, 0.0, 1.0);
  vec3 lensedColor = sampleBlackHoleTemperature(temperature, doppler);

  float radiance = (lensedArch + equatorialBand * (0.38 + 0.62 * plasma) * 0.72) * beaming * backAttenuation;
  vec3 finalRgb = lensedColor * radiance * uOpacity * 1.18;
  float alpha = clamp(radiance * uOpacity, 0.0, 1.0);
  return vec4(finalRgb, alpha);
}

void main() {
  vec3 viewVec = cameraPosition - vWorldPos;
  vec3 V = length(viewVec) > 1e-4 ? normalize(viewVec) : vec3(0.0, 0.0, 1.0);
  vec3 T = length(vWorldTangent) > 1e-4 ? normalize(vWorldTangent) : vec3(1.0, 0.0, 0.0);
  float doppler = clamp(dot(T, V), -1.0, 1.0);

  vec4 result;
  if (uMode > 1.5) {
    // Forced gravitational lensing mode
    result = evaluateGravitationalLensing(V, doppler);
  } else if (uMode > 0.5) {
    // Forced accretion disk mode
    result = evaluateAccretionDisk(V, doppler);
  } else {
    // Auto mode: detect planar disk/ring (normal perpendicular to position) vs sphere (normal parallel)
    vec3 radial = length(vLocalPos) > 0.0001 ? normalize(vLocalPos) : vec3(1.0, 0.0, 0.0);
    float radialAlign = abs(dot(radial, normalize(vLocalNormal)));
    float sphereWeight = smoothstep(0.25, 0.75, radialAlign);

    if (sphereWeight < 0.01) {
      result = evaluateAccretionDisk(V, doppler);
    } else if (sphereWeight > 0.99) {
      result = evaluateGravitationalLensing(V, doppler);
    } else {
      vec4 diskSample = evaluateAccretionDisk(V, doppler);
      vec4 lensSample = evaluateGravitationalLensing(V, doppler);
      result = mix(diskSample, lensSample, sphereWeight);
    }
  }

  gl_FragColor = result;

  #include <logdepthbuf_fragment>
}
`;

/**
 * Dedicated lightweight gravitational lensing photon ring & Einstein halo shader
 * for callers layering a separate lensing sphere over a dark event horizon core.
 */
export const BLACKHOLE_LENSING_VERTEX_SHADER = BLACKHOLE_VERTEX_SHADER;

export const BLACKHOLE_LENSING_FRAGMENT_SHADER = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>

uniform vec3 uDiskColor;
uniform vec3 uAccentColor;
uniform vec3 uOuterColor;
uniform float uTime;
uniform float uOpacity;
uniform float uSpinSpeed;
uniform float uDopplerStrength;

varying vec2 vUv;
varying vec3 vLocalPos;
varying vec3 vLocalNormal;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying vec3 vWorldTangent;

${BLACKHOLE_NOISE_GLSL}

void main() {
  vec3 N = normalize(vWorldNormal);
  if (!gl_FrontFacing) {
    N = -N;
  }
  vec3 viewVec = cameraPosition - vWorldPos;
  vec3 V = length(viewVec) > 1e-4 ? normalize(viewVec) : vec3(0.0, 0.0, 1.0);
  vec3 T = length(vWorldTangent) > 1e-4 ? normalize(vWorldTangent) : vec3(1.0, 0.0, 0.0);
  vec3 localDir = normalize(vLocalPos + vec3(1e-5));

  float ndotv = clamp(dot(N, V), 0.0, 1.0);
  float doppler = clamp(dot(T, V), -1.0, 1.0);

  // Sharp Einstein photon ring + gravitationally warped outer shimmer
  float photonRing = exp(-pow2((ndotv - 0.35) / 0.058));
  float outerDistortion = exp(-pow2((ndotv - 0.19) / 0.14)) * 0.58;
  float edgeFeather = smoothstep(0.0, 0.12, ndotv);

  float rawAzimuth = (abs(localDir.x) + abs(localDir.z)) > 1e-4
    ? atan(localDir.z, localDir.x)
    : 0.0;
  float azimuth = rawAzimuth + uTime * uSpinSpeed * 0.9;
  float shimmer = bhFbm(vec3(cos(azimuth) * 2.6, localDir.y * 3.2, sin(azimuth) * 2.6 - uTime * 0.25));

  float beaming = clamp(1.0 + doppler * uDopplerStrength * 0.8, 0.48, 1.65);
  float backAtten = gl_FrontFacing ? 1.0 : 0.24;

  float heat = clamp(photonRing * 0.85 + shimmer * 0.3 + doppler * 0.18, 0.0, 1.0);
  vec3 color = mix(uOuterColor, uDiskColor, smoothstep(0.08, 0.48, heat));
  color = mix(color, uAccentColor, smoothstep(0.45, 0.82, heat));
  color = mix(color, vec3(1.0, 0.97, 0.93), smoothstep(0.78, 1.0, heat) * 0.65);

  float radiance = (photonRing * (1.2 + 0.5 * shimmer) + outerDistortion * (0.55 + 0.65 * shimmer)) * edgeFeather * beaming * backAtten;
  gl_FragColor = vec4(color * radiance * uOpacity * 1.15, clamp(radiance * uOpacity, 0.0, 1.0));

  #include <logdepthbuf_fragment>
}
`;

function modeToFloat(mode: BlackHoleShaderMode): number {
  if (mode === 'disk') return 1.0;
  if (mode === 'lensing') return 2.0;
  return 0.0;
}

export function createBlackHoleMaterial(
  options: BlackHoleMaterialOptions = {}
): THREE.ShaderMaterial {
  const mode = options.mode ?? 'auto';
  const diskColor = new THREE.Color(options.diskColor ?? '#F97316');
  const accentColor = new THREE.Color(options.accentColor ?? '#FDBA74');
  const outerColor = new THREE.Color(options.outerColor ?? '#7C1D0C');

  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    toneMapped: false,
    uniforms: {
      uDiskColor: { value: diskColor },
      uAccentColor: { value: accentColor },
      uOuterColor: { value: outerColor },
      uTime: { value: 0 },
      uOpacity: { value: options.intensity ?? 0.95 },
      uSpinSpeed: { value: options.spinSpeed ?? 0.85 },
      uDopplerStrength: { value: options.dopplerStrength ?? 0.62 },
      uInnerRadius: { value: options.innerRadius ?? 0.34 },
      uMode: { value: modeToFloat(mode) },
    },
    vertexShader: BLACKHOLE_VERTEX_SHADER,
    fragmentShader: BLACKHOLE_FRAGMENT_SHADER,
  });
}

export function createBlackHoleAccretionMaterial(
  options: Omit<BlackHoleMaterialOptions, 'mode'> = {}
): THREE.ShaderMaterial {
  return createBlackHoleMaterial({ ...options, mode: 'disk' });
}

export function createBlackHoleLensingMaterial(
  options: Omit<BlackHoleMaterialOptions, 'mode' | 'innerRadius'> = {}
): THREE.ShaderMaterial {
  const diskColor = new THREE.Color(options.diskColor ?? '#F97316');
  const accentColor = new THREE.Color(options.accentColor ?? '#FDBA74');
  const outerColor = new THREE.Color(options.outerColor ?? '#7C1D0C');

  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    toneMapped: false,
    uniforms: {
      uDiskColor: { value: diskColor },
      uAccentColor: { value: accentColor },
      uOuterColor: { value: outerColor },
      uTime: { value: 0 },
      uOpacity: { value: options.intensity ?? 0.92 },
      uSpinSpeed: { value: options.spinSpeed ?? 0.85 },
      uDopplerStrength: { value: options.dopplerStrength ?? 0.62 },
    },
    vertexShader: BLACKHOLE_LENSING_VERTEX_SHADER,
    fragmentShader: BLACKHOLE_LENSING_FRAGMENT_SHADER,
  });
}
