'use client';

import {
  Component,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import Link from 'next/link';
import { Canvas } from '@react-three/fiber';
import * as THREE from 'three';
import { usePerformanceTier } from '@/hooks/usePerformanceTier';
import { useCosmicStore } from '@/store/useCosmicStore';
import {
  LOGDEPTHBUF_FRAGMENT_MAIN,
  LOGDEPTHBUF_FRAGMENT_PARS,
  LOGDEPTHBUF_VERTEX_MAIN,
  LOGDEPTHBUF_VERTEX_PARS,
} from '@/shaders';
import { CameraRig } from '@/components/canvas/CameraRig';
import { EarthSpawnOverlay } from '@/components/canvas/EarthSpawnOverlay';
import { SceneRouter } from '@/components/canvas/SceneRouter';
import { PostEffects } from '@/components/canvas/PostEffects';
import type { PerformanceTier } from '@/types/cosmic';

export interface SceneCanvasProps {
  className?: string;
  /**
   * Optional flag to mount `<PostEffects />` directly inside `SceneCanvas`.
   * Defaults to `false` because `SceneRouter` currently mounts `<PostEffects />`.
   */
  mountPostEffects?: boolean;
}

interface DevErrorEntry {
  id: number;
  source: string;
  message: string;
}

interface CanvasErrorBoundaryProps {
  onError: (source: string, message: string) => void;
  children: ReactNode;
}

interface CanvasErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

class CanvasErrorBoundary extends Component<
  CanvasErrorBoundaryProps,
  CanvasErrorBoundaryState
> {
  constructor(props: CanvasErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): CanvasErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error.message || 'WebGL rendering error',
    };
  }

  componentDidCatch(error: Error): void {
    this.props.onError('r3f-boundary', error.message || 'Unknown R3F error');
  }

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div className="flex h-full w-full items-center justify-center bg-[#04060d] p-6">
          <div className="max-w-md rounded-2xl border border-white/10 bg-[rgba(10,14,24,0.85)] p-6 text-center backdrop-blur-md">
            <p className="font-mono text-xs tracking-[0.25em] text-amber-300/90">
              WEBGL RENDER INTERRUPTED
            </p>
            <h2 className="mt-2 text-lg font-light text-white">
              3D 星图渲染遇到异常
            </h2>
            <p className="mt-2 text-sm text-slate-300">
              可尝试重新加载 3D 视图，或直接前往零 3D 依赖的纯文本归档目录继续阅读。
            </p>
            <div className="mt-5 flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="rounded-lg border border-white/20 bg-white/10 px-4 py-2 font-mono text-xs tracking-wider text-white transition hover:bg-white/20"
              >
                RELOAD 3D
              </button>
              <Link
                href="/archive"
                className="rounded-lg border border-sky-400/40 bg-sky-500/20 px-4 py-2 font-mono text-xs tracking-wider text-sky-200 transition hover:bg-sky-500/30"
              >
                OPEN /ARCHIVE
              </Link>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

function nextSeeded(state: { seed: number }): number {
  state.seed = (Math.imul(state.seed, 1664525) + 1013904223) >>> 0;
  return state.seed / 4294967296;
}

function CosmicBackdrop({ tier }: { tier: PerformanceTier }) {
  const starCount = tier === 'high' ? 4500 : tier === 'medium' ? 2400 : 1100;

  // Deep-space multi-spectral starfield geometry & material
  const starfield = useMemo(() => {
    const positions = new Float32Array(starCount * 3);
    const colors = new Float32Array(starCount * 3);
    const rng = { seed: 4219837 };

    const palette = [
      new THREE.Color('#dbeafe'),
      new THREE.Color('#fef3c7'),
      new THREE.Color('#fde68a'),
      new THREE.Color('#e2e8f0'),
      new THREE.Color('#bfdbfe'),
    ];

    for (let i = 0; i < starCount; i += 1) {
      // Distribute stars on a deep celestial sphere with slight concentration near galactic plane
      const u = nextSeeded(rng);
      const v = nextSeeded(rng);
      const theta = u * Math.PI * 2;
      const bandBias = nextSeeded(rng) < 0.35 ? 0.25 : 1.0;
      const cosPhi = (2 * v - 1) * bandBias;
      const sinPhi = Math.sqrt(Math.max(0, 1 - cosPhi * cosPhi));
      const radius = 1600 + nextSeeded(rng) * 2200;

      positions[i * 3] = radius * sinPhi * Math.cos(theta);
      positions[i * 3 + 1] = radius * cosPhi;
      positions[i * 3 + 2] = radius * sinPhi * Math.sin(theta);

      const base = palette[Math.floor(nextSeeded(rng) * palette.length)];
      const brightness = 0.45 + nextSeeded(rng) * 0.55;
      colors[i * 3] = base.r * brightness;
      colors[i * 3 + 1] = base.g * brightness;
      colors[i * 3 + 2] = base.b * brightness;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const material = new THREE.PointsMaterial({
      size: 2.4,
      sizeAttenuation: false,
      vertexColors: true,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });

    return { geometry, material };
  }, [starCount]);

  useEffect(() => {
    return () => {
      starfield.geometry.dispose();
      starfield.material.dispose();
    };
  }, [starfield]);

  // Tilted warm-gold/amber galactic Milky Way dust band sky dome (with logdepthbuf)
  const galacticBandMaterial = useMemo(() => {
    return new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      transparent: true,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uCoreColor: { value: new THREE.Color('#c89d54') },
        uDustColor: { value: new THREE.Color('#3b2c4a') },
      },
      vertexShader: /* glsl */ `
        ${LOGDEPTHBUF_VERTEX_PARS}
        varying vec3 vDir;

        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          ${LOGDEPTHBUF_VERTEX_MAIN}
        }
      `,
      fragmentShader: /* glsl */ `
        ${LOGDEPTHBUF_FRAGMENT_PARS}
        uniform vec3 uCoreColor;
        uniform vec3 uDustColor;
        varying vec3 vDir;

        float hash(vec3 p) {
          p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3));
          p *= 17.0;
          return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
        }

        float noise(vec3 x) {
          vec3 i = floor(x);
          vec3 f = fract(x);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(
              mix(hash(i + vec3(0, 0, 0)), hash(i + vec3(1, 0, 0)), f.x),
              mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x),
              f.y
            ),
            mix(
              mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x),
              mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x),
              f.y
            ),
            f.z
          );
        }

        void main() {
          float planeDist = abs(vDir.y);
          float band = exp(-planeDist * 7.5);
          float wideHalo = exp(-planeDist * 2.6);

          float n1 = noise(vDir * 6.0);
          float n2 = noise(vDir * 14.0) * 0.5;
          float dustLane = smoothstep(0.32, 0.72, n1 + n2 * 0.45);
          float rift = 1.0 - smoothstep(0.0, 0.08, planeDist) * (1.0 - dustLane) * 0.65;

          vec3 col = mix(uDustColor * wideHalo * 0.35, uCoreColor * band * 0.24, dustLane);
          col *= rift;
          float alpha = clamp((band * 0.26 + wideHalo * 0.08) * dustLane * rift, 0.0, 0.42);
          gl_FragColor = vec4(col, alpha);
          ${LOGDEPTHBUF_FRAGMENT_MAIN}
        }
      `,
    });
  }, []);

  useEffect(() => {
    return () => {
      galacticBandMaterial.dispose();
    };
  }, [galacticBandMaterial]);

  return (
    <group rotation={[0.48, 0.25, -0.62]} name="cosmic-galactic-backdrop">
      <points geometry={starfield.geometry} material={starfield.material} />
      <mesh material={galacticBandMaterial}>
        <sphereGeometry args={[4200, 32, 24]} />
      </mesh>
    </group>
  );
}

export function SceneCanvas({
  className = '',
  mountPostEffects = false,
}: SceneCanvasProps) {
  const { dpr, tier } = usePerformanceTier();
  const webglContextLost = useCosmicStore((s) => s.webglContextLost);
  const [devErrors, setDevErrors] = useState<DevErrorEntry[]>([]);
  const nextErrIdRef = useRef(1);
  const contextCleanupRef = useRef<(() => void) | null>(null);

  const pushDevError = useCallback((source: string, message: string) => {
    if (process.env.NODE_ENV !== 'development') return;
    const id = nextErrIdRef.current;
    nextErrIdRef.current += 1;
    setDevErrors((prev) => [...prev.slice(-9), { id, source, message }]);
  }, []);

  // Development-only global error listeners for Playwright MCP inspection
  useEffect(() => {
    if (process.env.NODE_ENV !== 'development' || typeof window === 'undefined') {
      return;
    }

    const onError = (event: ErrorEvent) => {
      pushDevError('window.onerror', event.message || 'Unhandled script error');
    };

    const onRejection = (event: PromiseRejectionEvent) => {
      const reason =
        event.reason instanceof Error
          ? event.reason.message
          : String(event.reason ?? 'Unhandled promise rejection');
      pushDevError('unhandledrejection', reason);
    };

    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onRejection);

    return () => {
      window.removeEventListener('error', onError);
      window.removeEventListener('unhandledrejection', onRejection);
    };
  }, [pushDevError]);

  // Clean up WebGL context listeners on unmount
  useEffect(() => {
    return () => {
      contextCleanupRef.current?.();
      contextCleanupRef.current = null;
    };
  }, []);

  return (
    <div
      className={`relative h-screen w-screen overflow-hidden bg-[#04060d] ${className}`}
    >
      <div className="relative z-0 isolate h-full w-full">
        <CanvasErrorBoundary onError={pushDevError}>
          <Canvas
          dpr={dpr}
          camera={{ position: [0, 3.5, 9], fov: 45, near: 0.002, far: 30_000 }}
          gl={{
            antialias: true,
            logarithmicDepthBuffer: true,
            powerPreference: 'high-performance',
          }}
          onCreated={({ gl }) => {
            contextCleanupRef.current?.();

            const canvasEl = gl.domElement;
            const handleContextLost = (event: Event) => {
              event.preventDefault();
              useCosmicStore.getState().setWebglContextLost(true);
              pushDevError('webglcontextlost', 'WebGL rendering context lost');
            };
            const handleContextRestored = () => {
              useCosmicStore.getState().setWebglContextLost(false);
            };

            canvasEl.addEventListener('webglcontextlost', handleContextLost, false);
            canvasEl.addEventListener(
              'webglcontextrestored',
              handleContextRestored,
              false
            );

            contextCleanupRef.current = () => {
              canvasEl.removeEventListener(
                'webglcontextlost',
                handleContextLost,
                false
              );
              canvasEl.removeEventListener(
                'webglcontextrestored',
                handleContextRestored,
                false
              );
            };
          }}
        >
          <color attach="background" args={['#04060d']} />
          <CosmicBackdrop tier={tier} />
          <CameraRig />
          <SceneRouter />
          {mountPostEffects ? <PostEffects /> : null}
          </Canvas>
        </CanvasErrorBoundary>
      </div>

      {/* Earth Spawn Intro DOM Overlay */}
      <EarthSpawnOverlay />

      {/* Runtime WebGL Context Lost 2D Fallback Overlay */}
      {webglContextLost && (
        <div
          role="alert"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#04060d]/90 p-6 backdrop-blur-md"
        >
          <div className="max-w-md rounded-2xl border border-white/10 bg-[rgba(10,14,24,0.85)] p-6 text-center shadow-2xl">
            <p className="font-mono text-xs tracking-[0.24em] text-amber-300">
              WEBGL CONTEXT LOST
            </p>
            <h2 className="mt-2 text-lg font-light text-white">
              图形上下文已暂时中断
            </h2>
            <p className="mt-2 text-sm text-slate-300">
              浏览器释放了 WebGL 图形资源。你可以重新初始化 3D 宇宙，或切换至零 3D 依赖的 2D 归档阅读视图。
            </p>
            <div className="mt-5 flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="rounded-lg border border-white/20 bg-white/10 px-4 py-2 font-mono text-xs tracking-wider text-white transition hover:bg-white/20"
              >
                RELOAD 3D
              </button>
              <Link
                href="/archive"
                className="rounded-lg border border-sky-400/40 bg-sky-500/20 px-4 py-2 font-mono text-xs tracking-wider text-sky-200 transition hover:bg-sky-500/30"
              >
                VIEW /ARCHIVE
              </Link>
            </div>
          </div>
        </div>
      )}

      {/* Development-only WebGL/GLSL Error Corner Overlay (Playwright MCP inspection) */}
      {process.env.NODE_ENV === 'development' && devErrors.length > 0 && (
        <aside
          data-testid="dev-webgl-error-overlay"
          className="fixed bottom-3 left-3 z-[60] max-w-md rounded-lg border border-red-500/50 bg-[rgba(20,8,12,0.92)] p-3 font-mono text-[11px] text-red-200 shadow-xl backdrop-blur-md"
        >
          <div className="mb-1.5 flex items-center justify-between gap-4">
            <span className="font-semibold tracking-wider text-red-400">
              DEV WEBGL / RUNTIME ERRORS ({devErrors.length})
            </span>
            <button
              type="button"
              onClick={() => setDevErrors([])}
              className="rounded border border-red-400/30 px-1.5 py-0.5 text-[10px] text-red-300 hover:bg-red-500/20"
            >
              CLEAR
            </button>
          </div>
          <ul className="max-h-40 space-y-1 overflow-y-auto">
            {devErrors.map((err) => (
              <li key={err.id} className="break-words text-red-100/90">
                <span className="text-red-400">[{err.source}]</span> {err.message}
              </li>
            ))}
          </ul>
        </aside>
      )}
    </div>
  );
}
