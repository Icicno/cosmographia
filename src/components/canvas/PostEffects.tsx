'use client';

import { EffectComposer, Bloom } from '@react-three/postprocessing';
import { usePerformanceTier } from '@/hooks/usePerformanceTier';

/**
 * Post-processing bloom pipeline using `@react-three/postprocessing`.
 * Phase 0 compatibility verification stub: genuinely imports and mounts
 * `<EffectComposer>` + `<Bloom>` with R3F v9 / React 19 (never `UnrealBloomPass`).
 * Automatically disables on `performanceTier === 'low'`.
 *
 * Worker 3C tunes bloom parameters and selective emissive thresholds in Phase 3.
 */

export interface PostEffectsProps {
  intensity?: number;
  luminanceThreshold?: number;
}

export function PostEffects({
  intensity = 0.75,
  luminanceThreshold = 0.85,
}: PostEffectsProps) {
  const { enablePostProcessing } = usePerformanceTier();

  if (!enablePostProcessing) {
    return null;
  }

  return (
    // Keep multisampling={0} with `logarithmicDepthBuffer: true` to prevent WebGL2
    // MSAA depth-resolve black frames in postprocessing FBOs.
    <EffectComposer multisampling={0}>
      <Bloom
        mipmapBlur
        luminanceThreshold={luminanceThreshold}
        intensity={intensity}
      />
    </EffectComposer>
  );
}
