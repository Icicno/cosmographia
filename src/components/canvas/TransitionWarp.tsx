'use client';

import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import {
  LOGDEPTHBUF_FRAGMENT_MAIN,
  LOGDEPTHBUF_FRAGMENT_PARS,
  LOGDEPTHBUF_VERTEX_MAIN,
  LOGDEPTHBUF_VERTEX_PARS,
} from '@/shaders';
import { useCosmicStore } from '@/store/useCosmicStore';
import type { PerformanceTier, TransitionState } from '@/types/cosmic';

const WARP_OUT_DURATION = 0.4;
const WARP_IN_DURATION = 0.4;
const MAX_DELTA_SECONDS = 0.05;

const MAX_STREAKS = 280;
const VERTICES_PER_STREAK = 6;
const STREAK_COUNTS_BY_TIER: Record<PerformanceTier, number> = {
  high: MAX_STREAKS,
  medium: 180,
  low: 96,
};

function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function createWarpStreakGeometry(): THREE.BufferGeometry {
  const rand = createSeededRandom(0xc05a2026);
  const totalVertices = MAX_STREAKS * VERTICES_PER_STREAK;

  const positions = new Float32Array(totalVertices * 3);
  const uvs = new Float32Array(totalVertices * 2);
  const paramsA = new Float32Array(totalVertices * 4); // radius, angle, zSeed, speed
  const paramsB = new Float32Array(totalVertices * 3); // width, baseLength, colorMix

  const quadUvs: ReadonlyArray<readonly [number, number]> = [
    [-1, 0],
    [1, 0],
    [1, 1],
    [-1, 0],
    [1, 1],
    [-1, 1],
  ];

  for (let i = 0; i < MAX_STREAKS; i += 1) {
    const angle = rand() * Math.PI * 2;
    const radius = 2.0 + Math.pow(rand(), 0.72) * 14.5;
    const zSeed = rand();
    const speed = 0.85 + rand() * 1.15;
    const width = 0.03 + rand() * 0.055;
    const baseLength = 1.6 + rand() * 2.8;
    const colorMix = rand();

    for (let v = 0; v < VERTICES_PER_STREAK; v += 1) {
      const idx = i * VERTICES_PER_STREAK + v;
      const [ux, uy] = quadUvs[v];

      positions[idx * 3] = 0;
      positions[idx * 3 + 1] = 0;
      positions[idx * 3 + 2] = 0;

      uvs[idx * 2] = ux;
      uvs[idx * 2 + 1] = uy;

      paramsA[idx * 4] = radius;
      paramsA[idx * 4 + 1] = angle;
      paramsA[idx * 4 + 2] = zSeed;
      paramsA[idx * 4 + 3] = speed;

      paramsB[idx * 3] = width;
      paramsB[idx * 3 + 1] = baseLength;
      paramsB[idx * 3 + 2] = colorMix;
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('aUv', new THREE.BufferAttribute(uvs, 2));
  geometry.setAttribute('aParamsA', new THREE.BufferAttribute(paramsA, 4));
  geometry.setAttribute('aParamsB', new THREE.BufferAttribute(paramsB, 3));
  geometry.setDrawRange(0, totalVertices);
  return geometry;
}

function createWarpStreakMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uIntensity: { value: 0 },
      uTravel: { value: 0 },
      uDirection: { value: 1 },
    },
    vertexShader: /* glsl */ `
      ${LOGDEPTHBUF_VERTEX_PARS}
      attribute vec2 aUv;
      attribute vec4 aParamsA;
      attribute vec3 aParamsB;

      uniform float uIntensity;
      uniform float uTravel;
      uniform float uDirection;

      varying vec2 vUv;
      varying float vColorMix;
      varying float vDepthFade;

      void main() {
        float radius = aParamsA.x;
        float angle = aParamsA.y;
        float zSeed = aParamsA.z;
        float speed = aParamsA.w;

        float width = aParamsB.x;
        float baseLength = aParamsB.y;
        float colorMix = aParamsB.z;

        float zNorm = fract(zSeed + uTravel * speed * 1.45 * uDirection);
        float zCenter = -mix(2.8, 66.0, 1.0 - zNorm);
        float streakLength = baseLength * (1.0 + uIntensity * 6.8);

        vec2 radial = vec2(cos(angle), sin(angle));
        vec2 tangent = vec2(-radial.y, radial.x);

        float radialScale = mix(1.0, 0.86, uIntensity * 0.5);
        vec2 xy = radial * (radius * radialScale) + tangent * (aUv.x * width * (1.0 + uIntensity * 0.4));
        float z = zCenter + (aUv.y - 0.5) * streakLength;

        vUv = aUv;
        vColorMix = colorMix;
        vDepthFade = smoothstep(0.0, 0.14, zNorm) * (1.0 - smoothstep(0.82, 1.0, zNorm));

        vec4 mvPosition = modelViewMatrix * vec4(xy, z, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        ${LOGDEPTHBUF_VERTEX_MAIN}
      }
    `,
    fragmentShader: /* glsl */ `
      ${LOGDEPTHBUF_FRAGMENT_PARS}
      uniform float uIntensity;

      varying vec2 vUv;
      varying float vColorMix;
      varying float vDepthFade;

      void main() {
        float core = exp(-vUv.x * vUv.x * 5.2);
        float longitudinal = smoothstep(0.0, 0.24, vUv.y) * (1.0 - smoothstep(0.72, 1.0, vUv.y));

        vec3 iceBlue = vec3(0.49, 0.83, 0.99);
        vec3 starWhite = vec3(0.97, 0.98, 1.0);
        vec3 warmGold = vec3(0.99, 0.90, 0.54);

        vec3 tint = vColorMix < 0.72
          ? mix(iceBlue, starWhite, vColorMix / 0.72)
          : mix(starWhite, warmGold, (vColorMix - 0.72) / 0.28);

        float alpha = core * longitudinal * vDepthFade * uIntensity * 0.92;
        if (alpha <= 0.002) discard;

        gl_FragColor = vec4(tint * (1.0 + uIntensity * 0.55), alpha);
        ${LOGDEPTHBUF_FRAGMENT_MAIN}
      }
    `,
  });
}

function createWarpVeilMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uIntensity: { value: 0 },
    },
    vertexShader: /* glsl */ `
      ${LOGDEPTHBUF_VERTEX_PARS}
      varying vec2 vUv;

      void main() {
        vUv = uv;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        ${LOGDEPTHBUF_VERTEX_MAIN}
      }
    `,
    fragmentShader: /* glsl */ `
      ${LOGDEPTHBUF_FRAGMENT_PARS}
      uniform float uIntensity;
      varying vec2 vUv;

      void main() {
        vec2 centered = (vUv - 0.5) * 2.0;
        float distSq = dot(centered, centered);
        float glow = exp(-distSq * 2.1);
        float peak = pow(clamp(uIntensity, 0.0, 1.0), 2.1);
        float alpha = glow * peak * 0.26;
        if (alpha <= 0.002) discard;

        vec3 color = mix(vec3(0.45, 0.76, 0.98), vec3(0.96, 0.98, 1.0), glow);
        gl_FragColor = vec4(color, alpha);
        ${LOGDEPTHBUF_FRAGMENT_MAIN}
      }
    `,
  });
}

/**
 * 0.8s 3D starlight warp streak transition between Solar System, Milky Way, and Deep Space views.
 * Drives the `transitionState` (`'warping_out'` -> `'warping_in'` -> `'idle'`) state machine
 * inside `useFrame` with zero per-frame allocations and full `reducedMotion` support.
 */
export function TransitionWarp() {
  const groupRef = useRef<THREE.Group>(null);
  const streakMeshRef = useRef<THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>>(null);
  const veilMeshRef = useRef<THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>>(null);
  const elapsedRef = useRef<number>(0);
  const travelRef = useRef<number>(0);
  const lastPhaseRef = useRef<TransitionState>('idle');

  const { streakGeometry, streakMaterial, veilGeometry, veilMaterial } = useMemo(
    () => ({
      streakGeometry: createWarpStreakGeometry(),
      streakMaterial: createWarpStreakMaterial(),
      veilGeometry: new THREE.PlaneGeometry(14, 14),
      veilMaterial: createWarpVeilMaterial(),
    }),
    []
  );

  useEffect(() => {
    return () => {
      streakGeometry.dispose();
      streakMaterial.dispose();
      veilGeometry.dispose();
      veilMaterial.dispose();
    };
  }, [streakGeometry, streakMaterial, veilGeometry, veilMaterial]);

  useFrame((state, delta) => {
    const group = groupRef.current;
    const streakMesh = streakMeshRef.current;
    const veilMesh = veilMeshRef.current;
    if (!group || !streakMesh || !veilMesh) return;

    const store = useCosmicStore.getState();
    const { transitionState, pendingFlyTo, reducedMotion, performanceTier } = store;

    if (transitionState === 'idle') {
      if (group.visible) {
        group.visible = false;
      }
      elapsedRef.current = 0;
      travelRef.current = 0;
      lastPhaseRef.current = 'idle';
      return;
    }

    if (reducedMotion) {
      group.visible = false;
      elapsedRef.current = 0;
      travelRef.current = 0;
      lastPhaseRef.current = 'idle';
      store.completeViewTransition();
      return;
    }

    if (lastPhaseRef.current !== transitionState) {
      elapsedRef.current = 0;
      lastPhaseRef.current = transitionState;
    }

    const clampedDelta = Math.min(delta, MAX_DELTA_SECONDS);
    elapsedRef.current += clampedDelta;
    travelRef.current += clampedDelta;

    const activeStreakGeometry = streakMesh.geometry;
    const activeStreakMaterial = streakMesh.material;
    const activeVeilMaterial = veilMesh.material;

    const targetDrawCount = STREAK_COUNTS_BY_TIER[performanceTier] * VERTICES_PER_STREAK;
    if (activeStreakGeometry.drawRange.count !== targetDrawCount) {
      activeStreakGeometry.setDrawRange(0, targetDrawCount);
    }

    group.position.copy(state.camera.position);
    group.quaternion.copy(state.camera.quaternion);
    group.visible = true;

    if (transitionState === 'warping_out') {
      const progress = Math.min(elapsedRef.current / WARP_OUT_DURATION, 1);
      const intensity = progress * progress;

      activeStreakMaterial.uniforms.uIntensity.value = intensity;
      activeStreakMaterial.uniforms.uTravel.value = travelRef.current;
      activeStreakMaterial.uniforms.uDirection.value = 1;
      activeVeilMaterial.uniforms.uIntensity.value = intensity;

      if (elapsedRef.current >= WARP_OUT_DURATION) {
        if (pendingFlyTo) {
          store.setViewMode(pendingFlyTo.viewMode);
        }
        elapsedRef.current = 0;
        lastPhaseRef.current = 'warping_in';
        store.setTransitionState('warping_in');
      }
      return;
    }

    // transitionState === 'warping_in'
    const progress = Math.min(elapsedRef.current / WARP_IN_DURATION, 1);
    const inv = 1 - progress;
    const intensity = inv * inv;

    activeStreakMaterial.uniforms.uIntensity.value = intensity;
    activeStreakMaterial.uniforms.uTravel.value = travelRef.current;
    activeStreakMaterial.uniforms.uDirection.value = -1;
    activeVeilMaterial.uniforms.uIntensity.value = intensity;

    if (elapsedRef.current >= WARP_IN_DURATION) {
      elapsedRef.current = 0;
      travelRef.current = 0;
      lastPhaseRef.current = 'idle';
      group.visible = false;
      store.completeViewTransition();
    }
  });

  return (
    <group ref={groupRef} name="transition-warp-effect" visible={false}>
      <mesh
        ref={streakMeshRef}
        name="transition-warp-streaks"
        geometry={streakGeometry}
        material={streakMaterial}
        frustumCulled={false}
        renderOrder={999}
      />
      <mesh
        ref={veilMeshRef}
        name="transition-warp-veil"
        position={[0, 0, -2.6]}
        geometry={veilGeometry}
        material={veilMaterial}
        frustumCulled={false}
        renderOrder={998}
      />
    </group>
  );
}

export default TransitionWarp;
