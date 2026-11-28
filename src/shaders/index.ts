import * as THREE from 'three';

/**
 * Custom GLSL shader factory interface & logarithmic depth buffer snippets.
 * Every custom ShaderMaterial in Cosmographia MUST include these logdepthbuf snippets
 * to prevent depth-buffer artifacts when `<Canvas gl={{ logarithmicDepthBuffer: true }}>` is active.
 *
 * Phase 0 stub — Worker 3C replaces procedural stubs with full GLSL shaders in Phase 3.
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

export interface AtmosphereMaterialOptions {
  glowColor?: THREE.ColorRepresentation;
  intensity?: number;
}

export interface SunCoronaMaterialOptions {
  coreColor?: THREE.ColorRepresentation;
  edgeColor?: THREE.ColorRepresentation;
}

export interface BlackHoleMaterialOptions {
  diskColor?: THREE.ColorRepresentation;
  accentColor?: THREE.ColorRepresentation;
}

function createLogDepthGlowMaterial(
  color: THREE.ColorRepresentation,
  opacity: number
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uColor: { value: new THREE.Color(color) },
      uTime: { value: 0 },
      uOpacity: { value: opacity },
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
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec3 vNormalDir;
      varying vec3 vViewDir;

      void main() {
        float fresnel = pow(1.0 - max(dot(vNormalDir, vViewDir), 0.0), 2.6);
        gl_FragColor = vec4(uColor, fresnel * uOpacity);
        ${LOGDEPTHBUF_FRAGMENT_MAIN}
      }
    `,
  });
}

export function createEarthAtmosphereMaterial(
  options: AtmosphereMaterialOptions = {}
): THREE.ShaderMaterial {
  return createLogDepthGlowMaterial(
    options.glowColor ?? '#4BA3FF',
    options.intensity ?? 0.65
  );
}

export function createSunCoronaMaterial(
  options: SunCoronaMaterialOptions = {}
): THREE.ShaderMaterial {
  return createLogDepthGlowMaterial(options.coreColor ?? '#FFB347', 0.85);
}

export function createBlackHoleMaterial(
  options: BlackHoleMaterialOptions = {}
): THREE.ShaderMaterial {
  return createLogDepthGlowMaterial(options.diskColor ?? '#F97316', 0.9);
}
