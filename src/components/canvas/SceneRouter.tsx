'use client';

import { Canvas } from '@react-three/fiber';
import { useCosmicStore } from '@/store/useCosmicStore';
import { PostEffects } from '@/components/canvas/PostEffects';

/**
 * Three-scale scene slot router (`solar` | `milky_way` | `deep_space`).
 * Phase 0 skeleton — Gate Agent wires Wave 1 (SolarSystem/CameraRig) and
 * Wave 3 (MilkyWayScene/DeepSkyWonders/DeepSpaceSphere/TransitionWarp) here.
 */
export function SceneRouter() {
  const viewMode = useCosmicStore((state) => state.viewMode);

  return (
    <>
      <color attach="background" args={['#04060d']} />
      <ambientLight intensity={0.25} />
      <pointLight position={[0, 0, 0]} intensity={2.2} color="#ffdfb0" />

      {viewMode === 'solar' && (
        <mesh name="phase0-solar-anchor">
          <sphereGeometry args={[1.2, 32, 32]} />
          <meshStandardMaterial
            color="#ffb347"
            emissive="#ff9f2e"
            emissiveIntensity={1.4}
            toneMapped={false}
          />
        </mesh>
      )}

      {viewMode === 'milky_way' && (
        <mesh name="phase0-milkyway-anchor">
          <sphereGeometry args={[1.0, 24, 24]} />
          <meshStandardMaterial
            color="#fde68a"
            emissive="#f59e0b"
            emissiveIntensity={1.2}
            toneMapped={false}
          />
        </mesh>
      )}

      {viewMode === 'deep_space' && (
        <mesh name="phase0-deepspace-anchor">
          <icosahedronGeometry args={[1.1, 1]} />
          <meshStandardMaterial
            color="#93c5fd"
            wireframe
            emissive="#60a5fa"
            emissiveIntensity={0.8}
          />
        </mesh>
      )}

      <PostEffects />
    </>
  );
}

/**
 * Lightweight Phase 0 R3F Canvas host for verifying logarithmicDepthBuffer
 * and `@react-three/postprocessing` compatibility in `next build`.
 * Replaced by `SceneCanvas` in Wave 1 Gate integration.
 */
export function Phase0CanvasHost() {
  return (
    <Canvas
      dpr={[1, 2]}
      camera={{ position: [0, 3.5, 9], fov: 45, near: 0.05, far: 20_000 }}
      gl={{
        antialias: true,
        logarithmicDepthBuffer: true,
        powerPreference: 'high-performance',
      }}
    >
      <SceneRouter />
    </Canvas>
  );
}
