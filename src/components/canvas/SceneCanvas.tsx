'use client';

import {
  Component,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import Link from 'next/link';
import { Canvas, useFrame } from '@react-three/fiber';
import { usePerformanceTier } from '@/hooks/usePerformanceTier';
import { useCosmicStore } from '@/store/useCosmicStore';
import { CameraRig } from '@/components/canvas/CameraRig';
import { DeepStarfieldBackdrop } from '@/components/canvas/DeepStarfieldBackdrop';
import { EarthSpawnOverlay } from '@/components/canvas/EarthSpawnOverlay';
import { SceneRouter } from '@/components/canvas/SceneRouter';
import { PostEffects } from '@/components/canvas/PostEffects';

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

/**
 * Advances the global orbital clock FIRST in R3F's useFrame pipeline (before CameraRig,
 * SolarSystem, CelestialBody, and <Html>), guaranteeing zero 1-frame phase lag or label jitter.
 */
function SimulationClock() {
  useFrame((_state, rawDelta) => {
    const store = useCosmicStore.getState();
    if (store.viewMode !== 'solar') return;
    if (store.isTimePaused || store.reducedMotion) return;
    const dt = Math.min(rawDelta, 0.1);
    store.advanceSimulationTime(dt * store.timeScale);
  });
  return null;
}

function SolarBackdrop() {
  const viewMode = useCosmicStore((s) => s.viewMode);
  return (
    <group visible={viewMode === 'solar'}>
      <DeepStarfieldBackdrop variant="solar" />
    </group>
  );
}

export function SceneCanvas({
  className = '',
  mountPostEffects = false,
}: SceneCanvasProps) {
  const { dpr } = usePerformanceTier();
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
          dpr={[dpr[0], Math.min(dpr[1], 1.5)]}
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
          <color attach="background" args={['#020307']} />
          <SimulationClock />
          <SolarBackdrop />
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
