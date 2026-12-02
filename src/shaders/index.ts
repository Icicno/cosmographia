/**
 * Cosmographia custom GLSL shader registry & logarithmic depth buffer snippets.
 *
 * Every custom `THREE.ShaderMaterial` in Cosmographia MUST include these `logdepthbuf`
 * snippets to prevent depth-buffer artifacts when `<Canvas gl={{ logarithmicDepthBuffer: true }}>`
 * is active.
 */

export const LOGDEPTHBUF_VERTEX_PARS = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
`;

export const LOGDEPTHBUF_VERTEX_MAIN = /* glsl */ `
#include <logdepthbuf_vertex>
`;

export const LOGDEPTHBUF_FRAGMENT_PARS = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
`;

export const LOGDEPTHBUF_FRAGMENT_MAIN = /* glsl */ `
#include <logdepthbuf_fragment>
`;

export {
  ATMOSPHERE_VERTEX_SHADER,
  ATMOSPHERE_FRAGMENT_SHADER,
  createEarthAtmosphereMaterial,
  type AtmosphereMaterialOptions,
} from './atmosphere.glsl';

export {
  SUN_CORONA_VERTEX_SHADER,
  SUN_CORONA_FRAGMENT_SHADER,
  createSunCoronaMaterial,
  type SunCoronaMaterialOptions,
} from './sunCorona.glsl';

export {
  BLACKHOLE_VERTEX_SHADER,
  BLACKHOLE_FRAGMENT_SHADER,
  BLACKHOLE_LENSING_VERTEX_SHADER,
  BLACKHOLE_LENSING_FRAGMENT_SHADER,
  createBlackHoleMaterial,
  createBlackHoleAccretionMaterial,
  createBlackHoleLensingMaterial,
  type BlackHoleMaterialOptions,
  type BlackHoleShaderMode,
} from './blackhole.glsl';
