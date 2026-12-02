'use client';

import dynamic from 'next/dynamic';
import { useEffect, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import { detectWebGL2Support, shouldForce3D } from '@/lib/deviceDetect';
import { useCosmicStore } from '@/store/useCosmicStore';
import { MainHud } from '@/components/hud/MainHud';
import { DeepSpaceHud } from '@/components/hud/DeepSpaceHud';
import { CosmicLoader } from '@/components/hud/CosmicLoader';
import { InspectDrawer } from '@/components/drawer/InspectDrawer';
import { StarMapModal } from '@/components/starmap/StarMapModal';
import { AdminAuthModal } from '@/components/admin/AdminAuthModal';
import { CommanderConsole } from '@/components/admin/CommanderConsole';

const DynamicSceneCanvas = dynamic(
  () =>
    import('@/components/canvas/SceneCanvas').then((mod) => mod.SceneCanvas),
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

  useEffect(() => {
    if (webglState !== 'supported') return;

    let cancelled = false;
    const controller = new AbortController();

    async function bootstrapSessionAndIndex() {
      try {
        const authRes = await fetch('/api/auth/status', {
          credentials: 'same-origin',
          cache: 'no-store',
          signal: controller.signal,
        });

        if (!cancelled && authRes.ok) {
          const authData = (await authRes.json()) as {
            authenticated?: boolean;
          };
          useCosmicStore
            .getState()
            .setAdminAuthenticated(Boolean(authData.authenticated));
        }
      } catch {
        // Ignore abort / network errors and degrade gracefully to public index
      }

      if (!cancelled) {
        await useCosmicStore.getState().refreshIndex();
      }
    }

    void bootstrapSessionAndIndex();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [webglState]);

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
      {webglState === 'supported' ? (
        <>
          <DynamicSceneCanvas className="h-full w-full" />
          <MainHud />
          <DeepSpaceHud />
          <CosmicLoader />
          <InspectDrawer />
          <StarMapModal />
          <AdminAuthModal />
          <CommanderConsole />
        </>
      ) : null}
    </main>
  );
}
