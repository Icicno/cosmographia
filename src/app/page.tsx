'use client';

import dynamic from 'next/dynamic';
import { useEffect, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import { detectWebGL2Support, shouldForce3D } from '@/lib/deviceDetect';

const DynamicPhase0CanvasHost = dynamic(
  () =>
    import('@/components/canvas/SceneRouter').then(
      (mod) => mod.Phase0CanvasHost
    ),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-full w-full items-center justify-center bg-[#04060d] font-mono text-xs tracking-[0.25em] text-slate-400">
        INITIALIZING COSMIC ENGINE...
      </div>
    ),
  }
);

type WebGLGateState = 'checking' | 'supported' | 'unsupported';

let cachedClientGateState: Exclude<WebGLGateState, 'checking'> | null = null;

function subscribeWebGLGate(): () => void {
  return () => {};
}

function getClientWebGLGateSnapshot(): WebGLGateState {
  if (cachedClientGateState === null) {
    const force3d = shouldForce3D(window.location.search);
    cachedClientGateState =
      force3d || detectWebGL2Support() ? 'supported' : 'unsupported';
  }
  return cachedClientGateState;
}

function getServerWebGLGateSnapshot(): WebGLGateState {
  return 'checking';
}

/**
 * Root desktop 3D universe shell (Layer 2 of Cosmographia's device routing).
 * Probes WebGL2 support BEFORE dynamically loading any Three.js / R3F bundle.
 *
 * Phase 0 shell — Gate Agent integrates Wave 1–4 Canvas/HUD/Drawer/Modals here.
 */
export default function HomePage() {
  const router = useRouter();
  const webglState = useSyncExternalStore(
    subscribeWebGLGate,
    getClientWebGLGateSnapshot,
    getServerWebGLGateSnapshot
  );

  useEffect(() => {
    if (webglState !== 'unsupported') return;

    const timer = window.setTimeout(() => {
      router.replace('/archive?reason=no-webgl2');
    }, 1200);

    return () => window.clearTimeout(timer);
  }, [router, webglState]);

  if (webglState === 'unsupported') {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center bg-[#04060d] px-6 text-center">
        <div className="cosmos-glass max-w-md rounded-sm px-6 py-5">
          <p className="cosmos-title-display text-sm text-slate-100">
            C O S M O G R A P H I A
          </p>
          <p className="mt-1 text-xs font-extralight tracking-[0.4em] text-slate-400">
            宇 宙 纪 实 录
          </p>
          <p className="mt-4 text-sm text-slate-300">
            当前浏览器未开启 WebGL2 硬件加速，正在切换至 2D 星图归档…
          </p>
          <button
            type="button"
            onClick={() => router.replace('/archive?reason=no-webgl2')}
            className="mt-4 rounded-sm border border-sky-300/40 px-4 py-1.5 font-mono text-xs tracking-widest text-sky-200 transition hover:bg-sky-400/10"
          >
            ENTER /ARCHIVE
          </button>
        </div>
      </main>
    );
  }

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-[#04060d]">
      <div className="absolute inset-0">
        {webglState === 'supported' ? <DynamicPhase0CanvasHost /> : null}
      </div>

      <div className="pointer-events-none relative z-10 flex h-full w-full flex-col items-center justify-between py-12 text-center">
        <div className="font-mono text-[11px] tracking-[0.25em] text-slate-400/80">
          PHASE 0 // ENGINE FOUNDATION READY
        </div>

        <div>
          <h1 className="cosmos-title-display text-2xl text-slate-100 sm:text-4xl">
            C O S M O G R A P H I A
          </h1>
          <p className="mt-3 text-sm font-extralight tracking-[0.55em] text-slate-300/90">
            宇 宙 纪 实 录
          </p>
        </div>

        <p className="font-mono text-xs tracking-[0.3em] text-amber-200/80">
          PRESS ENTER TO ASCEND
        </p>
      </div>
    </main>
  );
}
