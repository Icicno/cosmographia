'use client';

import dynamic from 'next/dynamic';
import { useEffect, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import { AnimatePresence, motion } from 'framer-motion';
import { getCelestialById } from '@/data/celestialCatalog';
import { detectWebGL2Support, shouldForce3D } from '@/lib/deviceDetect';
import { useGlobalShortcuts } from '@/hooks/useGlobalShortcuts';
import { useCosmicStore } from '@/store/useCosmicStore';
import type { CelestialNode } from '@/types/cosmic';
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

interface ParsedDeepLink {
  validBody: CelestialNode | null;
  postSlug: string | null;
}

function parseDeepLinkParams(search: string): ParsedDeepLink {
  const params = new URLSearchParams(search);
  const rawBody = params.get('body')?.trim() ?? '';
  const rawPost = params.get('post')?.trim() ?? '';

  return {
    validBody: rawBody ? (getCelestialById(rawBody) ?? null) : null,
    postSlug: rawPost.length > 0 ? rawPost : null,
  };
}

/**
 * Synchronizes `body` and `post` query parameters via `window.history.replaceState`
 * while preserving unrelated query parameters (e.g. `force3d=1`) and avoiding trailing `?`.
 */
function syncUrlWithCosmicState(
  selectedBodyId: string | null,
  activePostSlug: string | null
): void {
  if (typeof window === 'undefined') {
    return;
  }

  const params = new URLSearchParams(window.location.search);

  if (selectedBodyId) {
    params.set('body', selectedBodyId);
  } else {
    params.delete('body');
  }

  if (selectedBodyId && activePostSlug) {
    params.set('post', activePostSlug);
  } else {
    params.delete('post');
  }

  const query = params.toString();
  const nextUrl = `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`;
  const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;

  if (nextUrl !== currentUrl) {
    window.history.replaceState(window.history.state, '', nextUrl);
  }
}

/**
 * Root desktop 3D universe shell (Layer 2 of Cosmographia's device routing).
 * Probes WebGL2 support BEFORE dynamically loading any Three.js / R3F bundle.
 */
export default function HomePage() {
  const router = useRouter();
  const webglState = useSyncExternalStore(
    subscribeWebGLGate,
    getClientWebGLGateSnapshot,
    getServerWebGLGateSnapshot
  );
  const reducedMotion = useCosmicStore((state) => state.reducedMotion);
  const { modeToast } = useGlobalShortcuts({
    enabled: webglState === 'supported',
  });

  useEffect(() => {
    if (webglState !== 'unsupported') return;

    const timer = window.setTimeout(() => {
      router.replace('/archive?reason=webgl2');
    }, 1200);

    return () => window.clearTimeout(timer);
  }, [router, webglState]);

  useEffect(() => {
    if (webglState !== 'supported') return;

    let cancelled = false;
    const controller = new AbortController();

    // 1. Initial URL deep-link hydration (`/?body=<id>&post=<slug>`)
    const { validBody, postSlug } = parseDeepLinkParams(window.location.search);
    let pendingPostResolution = false;

    if (validBody) {
      const store = useCosmicStore.getState();
      store.setIsLaunching(false);
      store.setHasLaunched(true);
      if (postSlug) {
        store.setContentModeEnabled(true);
      }
      store.setViewMode(validBody.viewMode);
      store.selectBody(validBody.id, postSlug);
    } else if (postSlug) {
      const store = useCosmicStore.getState();
      store.setIsLaunching(false);
      store.setHasLaunched(true);
      store.setContentModeEnabled(true);
      pendingPostResolution = true;
    }

    // 2. Reverse sync (Zustand selection -> URL via `window.history.replaceState`)
    const unsubscribeUrlSync = useCosmicStore.subscribe((state, prevState) => {
      if (
        state.selectedBodyId === prevState.selectedBodyId &&
        state.activePostSlug === prevState.activePostSlug
      ) {
        return;
      }

      if (pendingPostResolution && state.selectedBodyId === null) {
        return;
      }

      syncUrlWithCosmicState(state.selectedBodyId, state.activePostSlug);
    });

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

      // Resolve `/?post=<slug>` deep-links that omitted a valid `body` parameter
      if (!cancelled && pendingPostResolution && postSlug) {
        let resolvedBody: CelestialNode | undefined;

        const indexedMatch = useCosmicStore
          .getState()
          .indexItems.find((item) => item.slug === postSlug);
        if (indexedMatch) {
          resolvedBody = getCelestialById(indexedMatch.celestial_id);
        }

        if (!resolvedBody) {
          try {
            const detailRes = await fetch(
              `/api/contents/${encodeURIComponent(postSlug)}`,
              {
                credentials: 'same-origin',
                signal: controller.signal,
              }
            );
            if (!cancelled && detailRes.ok) {
              const payload = (await detailRes.json()) as {
                item?: { celestial_id?: string };
              };
              if (payload.item?.celestial_id) {
                resolvedBody = getCelestialById(payload.item.celestial_id);
              }
            }
          } catch {
            // Ignore abort / network errors for unresolved post slugs
          }
        }

        pendingPostResolution = false;

        if (!cancelled && resolvedBody) {
          const latest = useCosmicStore.getState();
          if (latest.selectedBodyId === null) {
            latest.setViewMode(resolvedBody.viewMode);
            latest.selectBody(resolvedBody.id, postSlug);
            syncUrlWithCosmicState(resolvedBody.id, postSlug);
          }
        }
      }
    }

    void bootstrapSessionAndIndex();

    return () => {
      cancelled = true;
      controller.abort();
      unsubscribeUrlSync();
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
            onClick={() => router.replace('/archive?reason=webgl2')}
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
          <div
            aria-live="polite"
            aria-atomic="true"
            className="pointer-events-none fixed top-16 left-1/2 z-[60] -translate-x-1/2 sm:top-[72px]"
          >
            <AnimatePresence mode="wait">
              {modeToast ? (
                <motion.div
                  key={modeToast.id}
                  role="status"
                  data-testid="content-mode-toast"
                  initial={reducedMotion ? { opacity: 1 } : { opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -4 }}
                  transition={{
                    duration: reducedMotion ? 0.05 : 0.22,
                    ease: 'easeOut',
                  }}
                  className={`flex items-center gap-2.5 rounded-sm border bg-[rgba(10,14,24,0.75)] px-3.5 py-2 shadow-[0_12px_32px_rgba(0,0,0,0.55)] backdrop-blur-md ${
                    modeToast.enabled
                      ? 'border-amber-200/35 text-amber-100'
                      : 'border-white/10 text-slate-200'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`h-1.5 w-1.5 rounded-full ${
                      modeToast.enabled
                        ? 'bg-amber-300 shadow-[0_0_8px_rgba(252,211,77,0.75)]'
                        : 'bg-sky-300/80 shadow-[0_0_8px_rgba(125,211,252,0.65)]'
                    }`}
                  />
                  <span className="text-xs font-medium tracking-wide whitespace-nowrap">
                    {modeToast.label}
                  </span>
                  <span className="hidden font-mono text-[10px] tracking-[0.18em] text-slate-400 uppercase sm:inline">
                    {modeToast.code}
                  </span>
                </motion.div>
              ) : null}
            </AnimatePresence>
          </div>
        </>
      ) : null}
    </main>
  );
}
