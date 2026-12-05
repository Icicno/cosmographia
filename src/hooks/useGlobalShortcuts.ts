'use client';

import { useEffect, useRef, useState } from 'react';
import { useCosmicStore } from '@/store/useCosmicStore';

/** Max interval (ms) between consecutive taps for `c c` / `v v` chord triggers. */
export const CHORD_WINDOW_MS = 600;

/** Auto-dismiss duration (ms) for the top-center content mode micro-toast. */
export const MODE_TOAST_DURATION_MS = 1800;

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

export interface ContentModeToast {
  id: number;
  enabled: boolean;
  label: string;
  code: string;
}

export interface UseGlobalShortcutsOptions {
  /** Disable listeners while WebGL gate is checking or unsupported. Defaults to `true`. */
  enabled?: boolean;
  /** Optional callback fired whenever `v v` toggles content showcase mode. */
  onContentModeToggle?: (enabled: boolean) => void;
}

export interface UseGlobalShortcutsResult {
  modeToast: ContentModeToast | null;
}

interface ChordState {
  key: 'c' | 'v';
  time: number;
}

/**
 * Returns `true` when the given event target is an editable form control or
 * contentEditable surface where global shortcuts must never fire.
 */
export function isEditableElement(target: EventTarget | null): boolean {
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

  const role = target.getAttribute('role');
  return role === 'textbox' || role === 'searchbox';
}

/**
 * Checks both `event.target` and `document.activeElement` to strictly guard
 * against shortcut leakage while typing.
 */
export function isEditableFocus(eventTarget: EventTarget | null): boolean {
  if (isEditableElement(eventTarget)) {
    return true;
  }
  if (typeof document !== 'undefined') {
    return isEditableElement(document.activeElement);
  }
  return false;
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia(REDUCED_MOTION_QUERY).matches;
}

/**
 * Global keyboard shortcut dispatcher for Cosmographia desktop 3D universe:
 * - `c c` (<= 600ms, non-input): open CommanderConsole (if authenticated) or AdminAuthModal.
 * - `v v` (<= 600ms, non-input): toggle content showcase mode and emit 1.8s micro-toast state.
 * - `Space` (launched solar view, no blocking modal): pause/resume solar orbits.
 * - `M` / `Cmd+K` / `Ctrl+K` (admin closed): toggle StarMap modal (`Cmd/Ctrl+K` focuses search).
 * - `Enter` (Earth spawn intro): start or skip ascend without double-firing EarthSpawnOverlay.
 * - `Esc`: strictly respects `event.defaultPrevented`, NEVER closes CommanderConsole when
 *   `adminConsoleOpen === true`, and closes only the single topmost overlay otherwise.
 */
export function useGlobalShortcuts(
  options: UseGlobalShortcutsOptions = {}
): UseGlobalShortcutsResult {
  const { enabled = true, onContentModeToggle } = options;

  const [modeToast, setModeToast] = useState<ContentModeToast | null>(null);

  const lastChordRef = useRef<ChordState | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const toastSeqRef = useRef(0);
  const focusRafRef = useRef<number | null>(null);
  const focusRetryRafRef = useRef<number | null>(null);
  const onContentModeToggleRef = useRef(onContentModeToggle);

  useEffect(() => {
    onContentModeToggleRef.current = onContentModeToggle;
  }, [onContentModeToggle]);

  useEffect(() => {
    if (!enabled) {
      return;
    }

    const cancelScheduledFocus = () => {
      if (focusRafRef.current !== null) {
        window.cancelAnimationFrame(focusRafRef.current);
        focusRafRef.current = null;
      }
      if (focusRetryRafRef.current !== null) {
        window.cancelAnimationFrame(focusRetryRafRef.current);
        focusRetryRafRef.current = null;
      }
    };

    const scheduleStarMapSearchFocus = () => {
      cancelScheduledFocus();
      focusRafRef.current = window.requestAnimationFrame(() => {
        focusRafRef.current = null;
        const searchInput = document.querySelector<HTMLInputElement>(
          '[data-testid="starmap-search-input"]'
        );
        if (searchInput) {
          searchInput.focus();
          searchInput.select();
          return;
        }
        // Retry once on the next frame in case Framer Motion / AnimatePresence mounts on frame 2
        focusRetryRafRef.current = window.requestAnimationFrame(() => {
          focusRetryRafRef.current = null;
          const retryInput = document.querySelector<HTMLInputElement>(
            '[data-testid="starmap-search-input"]'
          );
          if (retryInput) {
            retryInput.focus();
            retryInput.select();
          }
        });
      });
    };

    const showContentModeToast = (nextEnabled: boolean) => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }

      toastSeqRef.current += 1;
      setModeToast({
        id: toastSeqRef.current,
        enabled: nextEnabled,
        label: nextEnabled ? '内容展示模式已开启' : '纯净天文模式',
        code: nextEnabled ? 'ARCHIVE MODE' : 'ASTRONOMY MODE',
      });

      toastTimerRef.current = window.setTimeout(() => {
        toastTimerRef.current = null;
        setModeToast(null);
      }, MODE_TOAST_DURATION_MS);
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      // Never intercept active IME composition
      if (event.isComposing || event.keyCode === 229) {
        return;
      }

      // 1. Escape handling (strict boundary & layering rules)
      if (event.key === 'Escape') {
        lastChordRef.current = null;

        if (event.defaultPrevented) {
          return;
        }

        const state = useCosmicStore.getState();

        // Iron rule: when CommanderConsole is open, global listener NEVER closes it.
        // Tiered Esc behavior belongs exclusively to CommanderConsole & ContentEditor.
        if (state.adminConsoleOpen) {
          return;
        }

        // Per cosmographia-ui-system §4, non-composing Esc may close active modals
        // even when a modal input (e.g. AdminAuthModal key input or StarMap search) has focus.
        if (state.adminAuthModalOpen) {
          event.preventDefault();
          event.stopImmediatePropagation();
          state.setAdminAuthModalOpen(false);
          return;
        }

        if (state.creditsOpen) {
          event.preventDefault();
          event.stopImmediatePropagation();
          state.setCreditsOpen(false);
          return;
        }

        if (state.starMapOpen) {
          event.preventDefault();
          event.stopImmediatePropagation();
          state.setStarMapOpen(false);
          return;
        }

        if (isEditableFocus(event.target)) {
          return;
        }

        if (state.drawerOpen) {
          event.preventDefault();
          event.stopImmediatePropagation();
          state.closeDrawer();
          return;
        }

        return;
      }

      // Strictly ignore all non-Esc shortcuts inside inputs, textareas, selects, or contentEditable
      if (isEditableFocus(event.target)) {
        lastChordRef.current = null;
        return;
      }

      // Ignore bare modifier presses so holding Shift does not clobber state prematurely
      if (
        event.key === 'Shift' ||
        event.key === 'Control' ||
        event.key === 'Alt' ||
        event.key === 'Meta'
      ) {
        return;
      }

      if (event.repeat) {
        return;
      }

      const state = useCosmicStore.getState();
      const lowerKey = event.key.toLowerCase();

      // 2. Cmd/Ctrl + K: toggle StarMap modal & focus search input when opening
      if ((event.metaKey || event.ctrlKey) && !event.altKey && lowerKey === 'k') {
        lastChordRef.current = null;
        if (state.adminConsoleOpen || state.adminAuthModalOpen) {
          return;
        }
        event.preventDefault();
        const nextOpen = !state.starMapOpen;
        if (nextOpen && state.creditsOpen) {
          state.setCreditsOpen(false);
        }
        state.setStarMapOpen(nextOpen);
        if (nextOpen) {
          scheduleStarMapSearchFocus();
        }
        return;
      }

      // All remaining shortcuts require no Ctrl/Cmd/Alt modifiers
      if (event.metaKey || event.ctrlKey || event.altKey) {
        lastChordRef.current = null;
        return;
      }

      // 3. `c c` within 600ms: open CommanderConsole (if authed) or AdminAuthModal
      if (lowerKey === 'c') {
        if (state.adminConsoleOpen || state.adminAuthModalOpen) {
          lastChordRef.current = null;
          return;
        }
        const now = Date.now();
        if (
          lastChordRef.current?.key === 'c' &&
          now - lastChordRef.current.time <= CHORD_WINDOW_MS
        ) {
          lastChordRef.current = null;
          event.preventDefault();
          if (state.starMapOpen) {
            state.setStarMapOpen(false);
          }
          if (state.creditsOpen) {
            state.setCreditsOpen(false);
          }
          if (state.isAdminAuthenticated) {
            state.setAdminConsoleOpen(true);
          } else {
            state.setAdminAuthModalOpen(true);
          }
          return;
        }
        lastChordRef.current = { key: 'c', time: now };
        return;
      }

      // 4. `v v` within 600ms: toggle pure astronomy mode <-> content showcase mode
      if (lowerKey === 'v') {
        const now = Date.now();
        if (
          lastChordRef.current?.key === 'v' &&
          now - lastChordRef.current.time <= CHORD_WINDOW_MS
        ) {
          lastChordRef.current = null;
          event.preventDefault();
          state.toggleContentMode();
          const nextEnabled = useCosmicStore.getState().contentModeEnabled;
          showContentModeToast(nextEnabled);
          onContentModeToggleRef.current?.(nextEnabled);
          return;
        }
        lastChordRef.current = { key: 'v', time: now };
        return;
      }

      // Any other key breaks an in-progress chord sequence
      lastChordRef.current = null;

      // 5. `M`: toggle StarMap modal when admin console / auth modal is closed
      if (lowerKey === 'm') {
        if (state.adminConsoleOpen || state.adminAuthModalOpen) {
          return;
        }
        event.preventDefault();
        const nextOpen = !state.starMapOpen;
        if (nextOpen && state.creditsOpen) {
          state.setCreditsOpen(false);
        }
        state.setStarMapOpen(nextOpen);
        return;
      }

      // 6. `Space`: toggle solar orbital pause/resume ONLY after ascend & with no modal open
      if (event.key === ' ' || event.code === 'Space') {
        if (
          event.defaultPrevented ||
          !state.hasLaunched ||
          state.isLaunching ||
          state.viewMode !== 'solar' ||
          state.starMapOpen ||
          state.creditsOpen ||
          state.adminAuthModalOpen ||
          state.adminConsoleOpen
        ) {
          return;
        }
        event.preventDefault();
        state.setTimePaused(!state.isTimePaused);
        return;
      }

      // 7. `Enter`: trigger (or skip) ascend ONLY during Earth spawn intro;
      //    stopImmediatePropagation prevents EarthSpawnOverlay from double-firing on the same event.
      if (event.key === 'Enter') {
        if (event.defaultPrevented) {
          return;
        }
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

        event.preventDefault();
        event.stopImmediatePropagation();

        if (!state.isLaunching) {
          if (prefersReducedMotion() && !state.reducedMotion) {
            state.setReducedMotion(true);
          }
          state.setIsLaunching(true);
          return;
        }

        state.setIsLaunching(false);
        state.setHasLaunched(true);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      lastChordRef.current = null;
      cancelScheduledFocus();
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }
    };
  }, [enabled]);

  return { modeToast };
}
