'use client';

import { EffectComposer, Bloom } from '@react-three/postprocessing';
import { usePerformanceTier } from '@/hooks/usePerformanceTier';
import { useCosmicStore } from '@/store/useCosmicStore';
import type { ViewMode } from '@/types/cosmic';

/**
 * Post-processing selective bloom pipeline built on `@react-three/postprocessing`
 * (`<EffectComposer multisampling={0}>` + `<Bloom mipmapBlur />`, never `UnrealBloomPass`).
 *
 * Automatically adapts intensity and threshold across the three cosmic scales so
 * stars, solar corona, galactic core, and black hole photon rings bloom richly
 * while 1px orbital tracks, planetary surfaces, and HUD overlays remain razor-sharp.
 * Completely unmounted when `performanceTier === 'low'`.
 */

export interface PostEffectsProps {
  intensity?: number;
  luminanceThreshold?: number;
  luminanceSmoothing?: number;
  radius?: number;
  levels?: number;
}

interface ViewBloomPreset {
  intensity: number;
  luminanceThreshold: number;
  luminanceSmoothing: number;
  radius: number;
}

const VIEW_BLOOM_PRESETS: Readonly<Record<ViewMode, ViewBloomPreset>> = {
  solar: {
    intensity: 0.68,
    luminanceThreshold: 0.85,
    luminanceSmoothing: 0.22,
    radius: 0.68,
  },
  milky_way: {
    intensity: 0.78,
    luminanceThreshold: 0.85,
    luminanceSmoothing: 0.2,
    radius: 0.74,
  },
  deep_space: {
    intensity: 0.52,
    luminanceThreshold: 0.88,
    luminanceSmoothing: 0.18,
    radius: 0.58,
  },
};

export function PostEffects({
  intensity,
  luminanceThreshold,
  luminanceSmoothing,
  radius,
  levels,
}: PostEffectsProps) {
  const { tier, enablePostProcessing } = usePerformanceTier();
  const viewMode = useCosmicStore((state) => state.viewMode);

  if (tier === 'low' || !enablePostProcessing) {
    return null;
  }

  const preset = VIEW_BLOOM_PRESETS[viewMode];
  const tierIntensityScale = tier === 'medium' ? 0.9 : 1.0;

  const resolvedIntensity = intensity ?? preset.intensity * tierIntensityScale;
  const resolvedThreshold = luminanceThreshold ?? preset.luminanceThreshold;
  const resolvedSmoothing = luminanceSmoothing ?? preset.luminanceSmoothing;
  const resolvedRadius = radius ?? preset.radius;
  const resolvedLevels = levels ?? (tier === 'high' ? 7 : 5);

  return (
    // CRITICAL: Keep multisampling={0} with `logarithmicDepthBuffer: true` to prevent
    // WebGL2 MSAA depth-resolve black frames in postprocessing FBOs.
    <EffectComposer multisampling={0} enableNormalPass={false}>
      <Bloom
        mipmapBlur
        luminanceThreshold={resolvedThreshold}
        luminanceSmoothing={resolvedSmoothing}
        intensity={resolvedIntensity}
        radius={resolvedRadius}
        levels={resolvedLevels}
      />
    </EffectComposer>
  );
}
