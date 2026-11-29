'use client';

import { useCosmicStore } from '@/store/useCosmicStore';
import { PostEffects } from '@/components/canvas/PostEffects';
import { SolarSystem } from '@/components/canvas/SolarSystem';

/**
 * Three-scale scene slot router (`solar` | `milky_way` | `deep_space`).
 * Wave 1 Gate wires `SolarSystem` here; Wave 3 Gate wires
 * `MilkyWayScene`, `DeepSkyWonders`, `DeepSpaceSphere`, and `TransitionWarp`.
 */
export function SceneRouter() {
  const viewMode = useCosmicStore((state) => state.viewMode);

  return (
    <>
      {viewMode === 'solar' && <SolarSystem />}

      {viewMode === 'milky_way' && (
        <group name="phase0-milkyway-placeholder">
          <ambientLight intensity={0.25} />
          <pointLight position={[0, 0, 0]} intensity={2.2} color="#ffdfb0" />
          <mesh name="phase0-milkyway-anchor">
            <sphereGeometry args={[1.0, 24, 24]} />
            <meshStandardMaterial
              color="#fde68a"
              emissive="#f59e0b"
              emissiveIntensity={1.2}
              toneMapped={false}
            />
          </mesh>
        </group>
      )}

      {viewMode === 'deep_space' && (
        <group name="phase0-deepspace-placeholder">
          <ambientLight intensity={0.25} />
          <pointLight position={[0, 0, 0]} intensity={2.2} color="#ffdfb0" />
          <mesh name="phase0-deepspace-anchor">
            <icosahedronGeometry args={[1.1, 1]} />
            <meshStandardMaterial
              color="#93c5fd"
              wireframe
              emissive="#60a5fa"
              emissiveIntensity={0.8}
            />
          </mesh>
        </group>
      )}

      <PostEffects />
    </>
  );
}
