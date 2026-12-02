import * as THREE from 'three';

/**
 * Earth & planetary atmospheric Rayleigh/Mie scattering + day/night terminator
 * city-lights GLSL shader with explicit logarithmic depth buffer support.
 *
 * Works seamlessly both with an optional night-lights texture (`nightMap`) and
 * with zero external textures (procedural continental city-cluster fallback).
 * When `sunDirection` is omitted, automatically computes heliocentric lighting
 * relative to `sunPosition` (default world origin `(0, 0, 0)`).
 */

export interface AtmosphereMaterialOptions {
  /** Primary Rayleigh limb scattering color (defaults to Earth sky blue `#4BA3FF`). */
  glowColor?: THREE.ColorRepresentation;
  /** Overall atmospheric glow intensity (defaults to `0.65`). */
  intensity?: number;
  /** Warm twilight scattering tint along the day/night terminator. */
  sunsetColor?: THREE.ColorRepresentation;
  /** Sodium-amber color for nightside city lights. */
  cityLightColor?: THREE.ColorRepresentation;
  /** Explicit world-space direction pointing toward the Sun (overrides auto origin). */
  sunDirection?: THREE.Vector3;
  /** World-space position of the illuminating star when `sunDirection` is omitted. */
  sunPosition?: THREE.Vector3;
  /** Optional 2K/4K night-lights emissive texture (`THREE.SRGBColorSpace`). */
  nightMap?: THREE.Texture | null;
  /** Toggle nightside city-lights overlay (auto-disabled for non-Earth warm atmospheres like Venus). */
  enableCityLights?: boolean;
  /** Strength of nightside city lights when enabled (defaults to `0.42`). */
  cityLightIntensity?: number;
  /** Rim Fresnel exponent controlling atmospheric shell sharpness (defaults to `2.8`). */
  fresnelPower?: number;
}

export const ATMOSPHERE_VERTEX_SHADER = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>

varying vec2 vUv;
varying vec3 vLocalDir;
varying vec3 vWorldNormal;
varying vec3 vWorldPos;
varying vec3 vWorldCenter;

void main() {
  vUv = uv;
  vLocalDir = normalize(position);

  vec4 worldPosition = modelMatrix * vec4(position, 1.0);
  vWorldPos = worldPosition.xyz;
  vWorldCenter = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * normal);

  vec4 mvPosition = viewMatrix * worldPosition;
  gl_Position = projectionMatrix * mvPosition;

  #include <logdepthbuf_vertex>
}
`;

export const ATMOSPHERE_FRAGMENT_SHADER = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>

uniform vec3 uColor;
uniform vec3 uSunsetColor;
uniform vec3 uCityColor;
uniform float uOpacity;
uniform float uTime;
uniform vec3 uSunDirection;
uniform vec3 uSunPosition;
uniform float uUseSunDirection;
uniform float uFresnelPower;
uniform float uCityLightIntensity;
uniform float uHasNightMap;
uniform sampler2D uNightMap;

varying vec2 vUv;
varying vec3 vLocalDir;
varying vec3 vWorldNormal;
varying vec3 vWorldPos;
varying vec3 vWorldCenter;

float atmoHash3(vec3 p) {
  p = fract(p * 0.3183099 + vec3(0.11, 0.23, 0.37));
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

float atmoNoise3(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (vec3(3.0) - 2.0 * f);

  float n000 = atmoHash3(i + vec3(0.0, 0.0, 0.0));
  float n100 = atmoHash3(i + vec3(1.0, 0.0, 0.0));
  float n010 = atmoHash3(i + vec3(0.0, 1.0, 0.0));
  float n110 = atmoHash3(i + vec3(1.0, 1.0, 0.0));
  float n001 = atmoHash3(i + vec3(0.0, 0.0, 1.0));
  float n101 = atmoHash3(i + vec3(1.0, 0.0, 1.0));
  float n011 = atmoHash3(i + vec3(0.0, 1.0, 1.0));
  float n111 = atmoHash3(i + vec3(1.0, 1.0, 1.0));

  float nx00 = mix(n000, n100, f.x);
  float nx10 = mix(n010, n110, f.x);
  float nx01 = mix(n001, n101, f.x);
  float nx11 = mix(n011, n111, f.x);

  float nxy0 = mix(nx00, nx10, f.y);
  float nxy1 = mix(nx01, nx11, f.y);
  return mix(nxy0, nxy1, f.z);
}

float atmoFbm3(vec3 p) {
  float value = 0.0;
  float amplitude = 0.5;
  for (int i = 0; i < 4; i++) {
    value += amplitude * atmoNoise3(p);
    p = p * 2.06 + vec3(13.7, -7.3, 5.1);
    amplitude *= 0.5;
  }
  return value;
}

/**
 * Procedural urban-corridor & coastal metropolitan night-lights fallback.
 * Anchored in local sphere coordinates so city clusters rotate naturally with Earth.
 */
float computeProceduralCityLights(vec3 dir, float time) {
  // Suppress polar ice caps and bias toward habitable mid-latitude belts
  float latitudeMask = 1.0 - smoothstep(0.62, 0.86, abs(dir.y));

  // Broad continental land silhouettes
  float continent = atmoFbm3(dir * 2.75 + vec3(1.8, -0.6, 2.4));
  float landMask = smoothstep(0.47, 0.64, continent);

  // Coastal & inland metropolitan basins
  float metroRegions = atmoFbm3(dir * 9.5 + vec3(-3.2, 4.1, 1.7));
  float metroClusters = smoothstep(0.54, 0.78, metroRegions);

  // Fine high-frequency arterial urban pinpoints
  float fineGrid = atmoNoise3(dir * 42.0);
  float pinpoint = pow(max(fineGrid, 1e-4), 4.2);

  // Subtle orbital atmospheric scintillation
  float twinkle = 0.92 + 0.08 * sin(time * 1.4 + fineGrid * 18.0 + dir.x * 12.0);

  return latitudeMask * landMask * metroClusters * (0.28 + 1.35 * pinpoint) * twinkle;
}

void main() {
  vec3 N = normalize(vWorldNormal);
  vec3 viewVec = cameraPosition - vWorldPos;
  vec3 V = length(viewVec) > 1e-4 ? normalize(viewVec) : vec3(0.0, 0.0, 1.0);
  vec3 localDir = normalize(vLocalDir);

  // Resolve Sun direction: explicit uniform or automatic heliocentric vector
  vec3 sunDir;
  if (uUseSunDirection > 0.5) {
    sunDir = length(uSunDirection) > 1e-4
      ? normalize(uSunDirection)
      : normalize(vec3(0.85, 0.25, 0.45));
  } else {
    vec3 toSun = uSunPosition - vWorldCenter;
    sunDir = length(toSun) > 0.001
      ? normalize(toSun)
      : normalize(vec3(0.85, 0.25, 0.45));
  }

  float ndotv = clamp(dot(N, V), 0.0, 1.0);
  float ndotl = dot(N, sunDir);

  // Multi-tier Rayleigh Fresnel rim + horizon-peaked exosphere fade
  // On Earth's 1.075x outer shell, the planet horizon projects near ndotv ~= 0.367.
  float rimBase = 1.0 - ndotv;
  float outerFresnel = pow(max(rimBase, 1e-4), uFresnelPower);
  float horizonGlow = exp(-pow2((ndotv - 0.36) / 0.22));
  float softLimb = pow(max(rimBase, 1e-4), 1.45);
  float edgeFeather = smoothstep(0.0, 0.22, ndotv);

  // Dayside Rayleigh scatter + forward Mie sun-grazing halo
  float dayScatter = smoothstep(-0.32, 0.48, ndotl);
  float mieForward = pow(max(dot(-V, sunDir), 1e-4), 6.0) * 0.34;
  float subtleWave = 0.96 + 0.04 * atmoNoise3(localDir * 5.0 + vec3(uTime * 0.06, 0.0, -uTime * 0.04));

  // Warm sunset / twilight scattering belt along the day-night terminator
  float terminatorBand = exp(-pow2((ndotl + 0.05) / 0.21));
  float twilightWeight = terminatorBand * (0.28 + 0.72 * max(outerFresnel, horizonGlow * 0.85));

  // Blend deep zenith sky blue toward bright pale horizon cyan at grazing angles
  vec3 horizonTint = mix(uColor, vec3(0.76, 0.92, 1.0), 0.42 * max(outerFresnel, horizonGlow * 0.75));
  float limbProfile = (outerFresnel * 0.75 + horizonGlow * 0.78 + softLimb * 0.16) * edgeFeather;
  vec3 dayAtmosphere =
    horizonTint * (0.14 + 0.86 * dayScatter + mieForward) *
    limbProfile *
    subtleWave;

  // Sunset band shifts the twilight limb from sky blue into warm coral-amber
  vec3 twilightGlow = uSunsetColor * twilightWeight * edgeFeather * 0.48;

  // Nightside city lights (sampled texture if provided, else procedural fallback)
  vec3 cityGlow = vec3(0.0);
  if (uCityLightIntensity > 0.001) {
    float nightMask = 1.0 - smoothstep(-0.26, 0.06, ndotl);
    // Keep lights strictly inside the solid planet silhouette (ndotv > 0.367 on 1.075x shell)
    float interiorMask = smoothstep(0.36, 0.56, ndotv);

    if (uHasNightMap > 0.5) {
      vec3 sampledNight = texture2D(uNightMap, vUv).rgb;
      cityGlow = sampledNight * uCityColor * nightMask * interiorMask * uCityLightIntensity * 1.6;
    } else {
      float proceduralLights = computeProceduralCityLights(localDir, uTime);
      vec3 hotUrbanColor = mix(uCityColor, vec3(1.0, 0.95, 0.82), clamp(proceduralLights * 0.7, 0.0, 1.0));
      cityGlow = hotUrbanColor * proceduralLights * nightMask * interiorMask * uCityLightIntensity;
    }
  }

  vec3 totalColor = (dayAtmosphere + twilightGlow) * uOpacity + cityGlow;

  // Keep output calibrated so only the brightest sun-grazing horizon gently kisses Bloom
  float totalAlpha = clamp(
    (limbProfile * (0.28 + 0.72 * dayScatter) + twilightWeight * edgeFeather * 0.35) * uOpacity +
      max(cityGlow.r, max(cityGlow.g, cityGlow.b)),
    0.0,
    1.0
  );

  gl_FragColor = vec4(totalColor, totalAlpha);

  #include <logdepthbuf_fragment>
}
`;

function shouldAutoEnableCityLights(color: THREE.Color): boolean {
  // Earth-like cool blue atmospheres default to city lights on; warm amber/gold
  // atmospheres (e.g. Venus `#F59E0B`) default to city lights off unless explicitly enabled.
  return color.b >= color.r * 0.85;
}

export function createEarthAtmosphereMaterial(
  options: AtmosphereMaterialOptions = {}
): THREE.ShaderMaterial {
  const glowColor = new THREE.Color(options.glowColor ?? '#4BA3FF');
  const sunsetColor = new THREE.Color(options.sunsetColor ?? '#FF7E47');
  const cityLightColor = new THREE.Color(options.cityLightColor ?? '#FFBE6B');

  const hasNightMap = Boolean(options.nightMap);
  const enableCityLights =
    options.enableCityLights ?? (hasNightMap || shouldAutoEnableCityLights(glowColor));
  const cityLightIntensity = enableCityLights ? (options.cityLightIntensity ?? 0.42) : 0.0;

  const hasExplicitSunDir = Boolean(options.sunDirection);
  const sunDirection = options.sunDirection
    ? options.sunDirection.clone().normalize()
    : new THREE.Vector3(1, 0.25, 0.45).normalize();
  const sunPosition = options.sunPosition
    ? options.sunPosition.clone()
    : new THREE.Vector3(0, 0, 0);

  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide,
    uniforms: {
      uColor: { value: glowColor },
      uSunsetColor: { value: sunsetColor },
      uCityColor: { value: cityLightColor },
      uOpacity: { value: options.intensity ?? 0.65 },
      uTime: { value: 0 },
      uSunDirection: { value: sunDirection },
      uSunPosition: { value: sunPosition },
      uUseSunDirection: { value: hasExplicitSunDir ? 1.0 : 0.0 },
      uFresnelPower: { value: options.fresnelPower ?? 2.8 },
      uCityLightIntensity: { value: cityLightIntensity },
      uHasNightMap: { value: hasNightMap ? 1.0 : 0.0 },
      uNightMap: { value: options.nightMap ?? null },
    },
    vertexShader: ATMOSPHERE_VERTEX_SHADER,
    fragmentShader: ATMOSPHERE_FRAGMENT_SHADER,
  });
}
