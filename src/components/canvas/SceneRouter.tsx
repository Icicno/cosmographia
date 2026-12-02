'use client';

import { useCosmicStore } from '@/store/useCosmicStore';
import { PostEffects } from '@/components/canvas/PostEffects';
import { SolarSystem } from '@/components/canvas/SolarSystem';
import { MilkyWayScene } from '@/components/canvas/MilkyWayScene';
import { DeepSkyWonders } from '@/components/canvas/DeepSkyWonders';
import { DeepSpaceSphere } from '@/components/canvas/DeepSpaceSphere';
import { TransitionWarp } from '@/components/canvas/TransitionWarp';

/**
 * Three-scale scene slot router (`solar` | `milky_way` | `deep_space`).
 * Wave 1 Gate wires `SolarSystem`; Wave 3 Gate wires `MilkyWayScene`,
 * `DeepSkyWonders`, `DeepSpaceSphere`, and `TransitionWarp`.
 */
export function SceneRouter() {
  const viewMode = useCosmicStore((state) => state.viewMode);

  return (
    <>
      {/* Keep SolarSystem mounted (visibility-toggled internally) so warping back to Solar
          never triggers 13x 2K/4K texture re-uploads or PBR shader recompilation stalls. */}
      <SolarSystem />

      {viewMode === 'milky_way' && (
        <group name="milky-way-view">
          <MilkyWayScene />
          <DeepSkyWonders />
        </group>
      )}

      {viewMode === 'deep_space' && <DeepSpaceSphere />}

      <TransitionWarp />
      <PostEffects />
    </>
  );
}
