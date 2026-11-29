'use client';

import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { useCosmicStore } from '@/store/useCosmicStore';

export interface EarthSpawnOverlayProps {
  /** Optional extra utility classes merged onto the root overlay container. */
  className?: string;
}

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

function subscribeReducedMotion(onStoreChange: () => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return () => {};
  }
  const mediaQuery = window.matchMedia(REDUCED_MOTION_QUERY);
  mediaQuery.addEventListener('change', onStoreChange);
  return () => {
    mediaQuery.removeEventListener('change', onStoreChange);
  };
}

function getReducedMotionSnapshot(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia(REDUCED_MOTION_QUERY).matches;
}

function getReducedMotionServerSnapshot(): boolean {
  return false;
}

/**
 * Guard global shortcuts whenever the user is typing in any form input,
 * textarea, select, or contentEditable surface.
 */
function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const tagName = target.tagName;
  if (tagName === 'INPUT' || tagName === 'TEXTAREA' || tagName === 'SELECT') {
    return true;
  }
  if (target.isContentEditable) {
    return true;
  }
  if (target.closest('[contenteditable="true"]') !== null) {
    return true;
  }
  return target.getAttribute('role') === 'textbox';
}

function isFocusInsideEditable(eventTarget: EventTarget | null): boolean {
  if (isEditableElement(eventTarget)) {
    return true;
  }
  if (typeof document !== 'undefined') {
    return isEditableElement(document.activeElement);
  }
  return false;
}

/**
 * Full-screen minimalist Earth Stratosphere spawn HUD mounted outside `<Canvas>`.
 *
 * State transitions driven by `useCosmicStore`:
 * - Idle (`!hasLaunched && !isLaunching`): displays brand lockup + `PRESS ENTER TO ASCEND`.
 * - Ascending (`!hasLaunched && isLaunching`): fades title smoothly and allows `Enter` / `Space`
 *   to skip straight to Solar System overview (or runs a 0.5s gentle fade under reduced motion).
 * - Launched (`hasLaunched` or non-solar / deep-linked body): unmounts cleanly.
 */
export function EarthSpawnOverlay({ className }: EarthSpawnOverlayProps = {}) {
  const viewMode = useCosmicStore((state) => state.viewMode);
  const hasLaunched = useCosmicStore((state) => state.hasLaunched);
  const isLaunching = useCosmicStore((state) => state.isLaunching);
  const selectedBodyId = useCosmicStore((state) => state.selectedBodyId);
  const storeReducedMotion = useCosmicStore((state) => state.reducedMotion);

  const systemReducedMotion = useSyncExternalStore(
    subscribeReducedMotion,
    getReducedMotionSnapshot,
    getReducedMotionServerSnapshot
  );
  const reducedMotion = storeReducedMotion || systemReducedMotion;

  const startAscend = useCallback(() => {
    const state = useCosmicStore.getState();
    if (state.hasLaunched || state.isLaunching || state.viewMode !== 'solar') {
      return;
    }
    if (reducedMotion && !state.reducedMotion) {
      state.setReducedMotion(true);
    }
    state.setIsLaunching(true);
  }, [reducedMotion]);

  const skipAscend = useCallback(() => {
    const state = useCosmicStore.getState();
    if (state.hasLaunched || !state.isLaunching) {
      return;
    }
    state.setIsLaunching(false);
    state.setHasLaunched(true);
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || event.repeat) {
        return;
      }
      if (isFocusInsideEditable(event.target)) {
        return;
      }

      const state = useCosmicStore.getState();
      if (
        state.viewMode !== 'solar' ||
        state.hasLaunched ||
        state.selectedBodyId !== null ||
        state.adminAuthModalOpen ||
        state.adminConsoleOpen ||
        state.starMapOpen ||
        state.creditsOpen
      ) {
        return;
      }

      if (!state.isLaunching) {
        if (event.key === 'Enter') {
          event.preventDefault();
          startAscend();
        }
        return;
      }

      if (event.key === 'Enter' || event.key === ' ' || event.code === 'Space') {
        event.preventDefault();
        skipAscend();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [startAscend, skipAscend]);

  if (viewMode !== 'solar' || hasLaunched || selectedBodyId !== null) {
    return null;
  }

  const transitionDurationClass = reducedMotion ? 'duration-500' : 'duration-700';

  return (
    <div
      aria-label="Cosmographia Earth Launch Overlay"
      className={[
        'pointer-events-none fixed inset-0 z-20 flex flex-col items-center justify-between overflow-hidden px-6 py-10 select-none sm:py-14',
        className ?? '',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {/* Subtle atmospheric top/bottom scrim for typography contrast without obscuring Earth */}
      <div
        aria-hidden="true"
        className={[
          'pointer-events-none absolute inset-0 transition-opacity ease-out',
          transitionDurationClass,
          isLaunching ? 'opacity-0' : 'opacity-100',
        ].join(' ')}
        style={{
          background:
            'radial-gradient(ellipse 75% 48% at 50% 42%, rgba(4, 6, 13, 0) 0%, rgba(4, 6, 13, 0.32) 65%, rgba(4, 6, 13, 0.72) 100%)',
        }}
      />

      {/* Top instrument telemetry bar */}
      <div
        className={[
          'relative z-10 flex w-full max-w-4xl items-center justify-between font-mono text-[10px] tracking-[0.26em] text-slate-300/65 uppercase transition-all ease-out sm:text-[11px]',
          transitionDurationClass,
          isLaunching
            ? reducedMotion
              ? 'opacity-0'
              : '-translate-y-4 opacity-0'
            : 'translate-y-0 opacity-100',
        ].join(' ')}
      >
        <span>SOL-III // 1.000 AU</span>
        <span className="hidden sm:inline">STRATOSPHERIC VECTOR · 408 KM</span>
        <span>ECLIPTIC 0.00°</span>
      </div>

      {/* Center hero title lockup */}
      <header
        className={[
          'relative z-10 -mt-12 flex flex-col items-center text-center transition-all ease-out sm:-mt-16',
          transitionDurationClass,
          isLaunching
            ? reducedMotion
              ? 'opacity-0'
              : '-translate-y-6 scale-105 opacity-0'
            : 'translate-y-0 scale-100 opacity-100',
        ].join(' ')}
      >
        <div
          aria-hidden="true"
          className="mb-5 h-px w-24 bg-gradient-to-r from-transparent via-sky-300/45 to-transparent"
        />

        <h1 className="font-mono text-2xl font-light tracking-[0.36em] text-slate-50 uppercase drop-shadow-[0_0_28px_rgba(125,211,252,0.32)] sm:text-4xl md:text-5xl">
          C O S M O G R A P H I A
        </h1>

        <p className="mt-4 text-sm font-extralight tracking-[0.55em] text-slate-200/80 sm:text-base md:text-lg">
          宇 宙 纪 实 录
        </p>

        <div
          aria-hidden="true"
          className="mt-5 h-px w-16 bg-gradient-to-r from-transparent via-white/25 to-transparent"
        />
      </header>

      {/* Bottom launch prompt / skip control */}
      <div className="relative z-10 flex min-h-16 flex-col items-center justify-end gap-3">
        {!isLaunching ? (
          <button
            type="button"
            onClick={startAscend}
            className="cosmos-glass group pointer-events-auto relative inline-flex cursor-pointer items-center gap-3 rounded-full px-7 py-3 font-mono text-xs tracking-[0.28em] text-slate-100 uppercase shadow-[0_0_32px_rgba(56,189,248,0.16)] transition-all duration-300 hover:border-sky-300/45 hover:bg-[rgba(14,22,38,0.86)] hover:text-white hover:shadow-[0_0_40px_rgba(125,211,252,0.28)] focus-visible:ring-2 focus-visible:ring-sky-300/60 focus-visible:outline-none sm:px-8 sm:py-3.5 sm:text-[13px]"
          >
            <span
              aria-hidden="true"
              className={[
                'h-2 w-2 rounded-full bg-sky-300 shadow-[0_0_10px_rgba(125,211,252,0.9)]',
                reducedMotion ? '' : 'animate-pulse',
              ]
                .filter(Boolean)
                .join(' ')}
            />
            <span>PRESS ENTER TO ASCEND</span>
          </button>
        ) : !reducedMotion ? (
          <button
            type="button"
            onClick={skipAscend}
            className="cosmos-glass pointer-events-auto cursor-pointer rounded-full px-5 py-2 font-mono text-[11px] tracking-[0.24em] text-slate-300/80 uppercase transition-colors duration-200 hover:border-white/25 hover:text-slate-100 focus-visible:ring-2 focus-visible:ring-sky-300/50 focus-visible:outline-none"
          >
            ENTER / SPACE · SKIP ASCEND
          </button>
        ) : null}

        {!isLaunching && (
          <p className="font-mono text-[10px] tracking-[0.22em] text-slate-400/70 uppercase">
            {reducedMotion
              ? 'REDUCED MOTION · DIRECT OVERVIEW TRANSITION'
              : 'ORBITAL TRAJECTORY STANDBY'}
          </p>
        )}
      </div>
    </div>
  );
}
