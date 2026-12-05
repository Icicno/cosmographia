'use client';

import { useSyncExternalStore } from 'react';
import { useCosmicStore } from '@/store/useCosmicStore';
import type { PerformanceTier } from '@/types/cosmic';

/**
 * Singleton hardware/GPU performance tiering, reduced-motion tracking,
 * and debounced runtime low-FPS downgrade manager.
 *
 * Shared across all 3D canvas & HUD callers via `useSyncExternalStore` so
 * WebGL2 GPU probing, `matchMedia` listeners, and frame-time monitoring run
 * at most once globally regardless of how many components call `usePerformanceTier()`.
 */

export interface ParticleBudget {
  milkyWay: number;
  asteroidBelt: number;
  kuiperBelt: number;
}

export interface PerformanceProfile {
  tier: PerformanceTier;
  particleBudget: ParticleBudget;
  enablePostProcessing: boolean;
  dpr: [number, number];
  reducedMotion: boolean;
}

export interface HardwareSignals {
  cores: number;
  deviceMemoryGb: number | null;
  devicePixelRatio: number;
  renderer: string | null;
  maxTextureSize: number | null;
  webgl2Available: boolean;
}

interface NavigatorWithDeviceMemory extends Navigator {
  readonly deviceMemory?: number;
}

const PARTICLE_BUDGETS: Readonly<Record<PerformanceTier, ParticleBudget>> = {
  high: {
    milkyWay: 100_000,
    asteroidBelt: 4_000,
    kuiperBelt: 3_000,
  },
  medium: {
    milkyWay: 50_000,
    asteroidBelt: 2_000,
    kuiperBelt: 1_500,
  },
  low: {
    milkyWay: 20_000,
    asteroidBelt: 800,
    kuiperBelt: 600,
  },
};

const TIER_RANK: Readonly<Record<PerformanceTier, number>> = {
  low: 0,
  medium: 1,
  high: 2,
};

function createProfile(
  tier: PerformanceTier,
  reducedMotion: boolean
): Readonly<PerformanceProfile> {
  const dpr: [number, number] =
    tier === 'high' ? [1, 2] : tier === 'medium' ? [1, 1.5] : [1, 1];

  return Object.freeze({
    tier,
    particleBudget: PARTICLE_BUDGETS[tier],
    enablePostProcessing: tier !== 'low',
    dpr,
    reducedMotion,
  });
}

// Pre-allocated immutable snapshot table (6 combinations) for zero-allocation,
// referentially stable `useSyncExternalStore` snapshots.
const PROFILE_TABLE: Readonly<
  Record<PerformanceTier, Readonly<{ normal: PerformanceProfile; reduced: PerformanceProfile }>>
> = {
  high: {
    normal: createProfile('high', false),
    reduced: createProfile('high', true),
  },
  medium: {
    normal: createProfile('medium', false),
    reduced: createProfile('medium', true),
  },
  low: {
    normal: createProfile('low', false),
    reduced: createProfile('low', true),
  },
};

const SERVER_PROFILE: PerformanceProfile = PROFILE_TABLE.high.normal;

export function getParticleBudget(tier: PerformanceTier): ParticleBudget {
  return PARTICLE_BUDGETS[tier];
}

export function downgradeTier(tier: PerformanceTier): PerformanceTier {
  if (tier === 'high') return 'medium';
  return 'low';
}

function capTier(current: PerformanceTier, ceiling: PerformanceTier): PerformanceTier {
  return TIER_RANK[ceiling] < TIER_RANK[current] ? ceiling : current;
}

// --- GPU Renderer Heuristics ---

const SOFTWARE_RENDERER_PATTERN =
  /swiftshader|llvmpipe|softpipe|lavapipe|mesa\s+offscreen|software\s+rasterizer|microsoft\s+basic\s+render|\bwarp\b|apple\s+software|subzero|virtualbox|vmware\s+svga|svga3d/i;

const LOW_END_GPU_PATTERN =
  /\bintel(\(r\))?\s+(gma|hd\s+graphics(\s+[2-5]\d{3}|\s+[45]\d{2})?)\b|\bmali-(4\d\d|t[6-8]\d\d|g3\d|g5[12])\b|\badreno\s*(\(tm\)\s*)?[3-5]\d\d\b|\bpowervr\s+(sgx|ge8)/i;

const INTEGRATED_MID_GPU_PATTERN =
  /\bintel(\(r\))?\s+(uhd|iris|hd\s+graphics|graphics)\b|\bamd\s+radeon(\(tm\))?\s+(vega\s+[3-9]|vega\s+1[01]|graphics)\b|\bgeforce\s+(mx\d{3}|gt\s*[1-7]\d{2})\b/i;

const INTEL_DISCRETE_ARC_PATTERN = /\bintel(\(r\))?\s+arc\b/i;

/**
 * Classify a WebGL2 renderer string into a performance tier cap,
 * or `null` when the renderer is high-end / discrete / unknown.
 */
export function classifyGpuRenderer(
  renderer: string | null | undefined
): PerformanceTier | null {
  if (!renderer) return null;
  const normalized = renderer.trim();
  if (!normalized) return null;

  if (SOFTWARE_RENDERER_PATTERN.test(normalized)) {
    return 'low';
  }
  if (INTEL_DISCRETE_ARC_PATTERN.test(normalized)) {
    return null;
  }
  if (LOW_END_GPU_PATTERN.test(normalized)) {
    return 'low';
  }
  if (INTEGRATED_MID_GPU_PATTERN.test(normalized)) {
    return 'medium';
  }

  return null;
}

/**
 * Combine GPU renderer, texture limits, CPU concurrency, device memory, and DPR
 * into an initial hardware performance tier.
 */
export function evaluateHardwareTier(signals: HardwareSignals): PerformanceTier {
  let tier: PerformanceTier = 'high';

  if (!signals.webgl2Available) {
    return 'low';
  }

  if (signals.maxTextureSize !== null && signals.maxTextureSize < 4096) {
    tier = capTier(tier, 'low');
  }

  const gpuCap = classifyGpuRenderer(signals.renderer);
  if (gpuCap !== null) {
    tier = capTier(tier, gpuCap);
  }

  if (signals.cores <= 2) {
    tier = capTier(tier, 'low');
  } else if (signals.cores <= 4) {
    tier = capTier(tier, 'medium');
  }

  if (signals.deviceMemoryGb !== null) {
    if (signals.deviceMemoryGb <= 2) {
      tier = capTier(tier, 'low');
    } else if (signals.deviceMemoryGb <= 4) {
      tier = capTier(tier, 'medium');
    }
  }

  // High-DPR displays paired with modest hardware incur heavy fill-rate cost
  if (signals.devicePixelRatio >= 2.5) {
    const isConstrained =
      signals.cores <= 6 ||
      (signals.deviceMemoryGb !== null && signals.deviceMemoryGb <= 6) ||
      gpuCap === 'medium';

    if (isConstrained) {
      tier = capTier(tier, 'medium');
    }
    if (
      signals.devicePixelRatio >= 3 &&
      signals.cores <= 4 &&
      (signals.deviceMemoryGb === null || signals.deviceMemoryGb <= 4)
    ) {
      tier = capTier(tier, 'low');
    }
  }

  return tier;
}

function probeWebGL2GpuInfo(): {
  renderer: string | null;
  maxTextureSize: number | null;
  webgl2Available: boolean;
} {
  if (typeof document === 'undefined') {
    return { renderer: null, maxTextureSize: null, webgl2Available: false };
  }

  let canvas: HTMLCanvasElement | null = null;
  let gl: WebGL2RenderingContext | null = null;

  try {
    canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;

    gl = canvas.getContext('webgl2', {
      antialias: false,
      alpha: false,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance',
      failIfMajorPerformanceCaveat: false,
    });

    if (!gl) {
      return { renderer: null, maxTextureSize: null, webgl2Available: false };
    }

    let renderer: string | null = null;
    const debugExt = gl.getExtension('WEBGL_debug_renderer_info');
    if (debugExt) {
      const unmasked = gl.getParameter(debugExt.UNMASKED_RENDERER_WEBGL);
      if (typeof unmasked === 'string' && unmasked.trim().length > 0) {
        renderer = unmasked.trim();
      }
    }

    if (!renderer) {
      const fallback = gl.getParameter(gl.RENDERER);
      if (typeof fallback === 'string' && fallback.trim().length > 0) {
        renderer = fallback.trim();
      }
    }

    const rawMaxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    const maxTextureSize =
      typeof rawMaxTex === 'number' && Number.isFinite(rawMaxTex) ? rawMaxTex : null;

    return { renderer, maxTextureSize, webgl2Available: true };
  } catch {
    return { renderer: null, maxTextureSize: null, webgl2Available: false };
  } finally {
    if (gl) {
      try {
        gl.getExtension('WEBGL_lose_context')?.loseContext();
      } catch {
        // Ignore context loss errors on restricted or mocked contexts
      }
    }
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }
  }
}

function probeHardwareTier(): PerformanceTier {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return 'high';
  }

  const nav = navigator as NavigatorWithDeviceMemory;
  const cores =
    typeof nav.hardwareConcurrency === 'number' && nav.hardwareConcurrency > 0
      ? nav.hardwareConcurrency
      : 4;
  const deviceMemoryGb =
    typeof nav.deviceMemory === 'number' && Number.isFinite(nav.deviceMemory)
      ? nav.deviceMemory
      : null;
  const devicePixelRatio =
    typeof window.devicePixelRatio === 'number' && window.devicePixelRatio > 0
      ? window.devicePixelRatio
      : 1;

  const { renderer, maxTextureSize, webgl2Available } = probeWebGL2GpuInfo();

  return evaluateHardwareTier({
    cores,
    deviceMemoryGb,
    devicePixelRatio,
    renderer,
    maxTextureSize,
    webgl2Available,
  });
}

// --- Runtime Low-FPS Monitor (Debounced One-Way Downgrade with Hysteresis) ---

const INITIAL_WARMUP_MS = 4_000;
const RESUME_WARMUP_MS = 2_000;
const POST_DOWNGRADE_COOLDOWN_MS = 5_000;
const SAMPLE_WINDOW_MS = 1_500;
const MIN_WINDOW_FRAMES = 3;
const MAX_VALID_FRAME_DT_MS = 1_500;
const REQUIRED_CONSECUTIVE_LOW_WINDOWS = 3;
const HYSTERESIS_RECOVERY_MARGIN_FPS = 6;

const LOW_FPS_THRESHOLDS: Readonly<Record<Exclude<PerformanceTier, 'low'>, number>> = {
  high: 26,
  medium: 22,
};

// --- Module-Level Singleton State ---

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

const listeners = new Set<() => void>();

let hasProbedHardware = false;
let currentTier: PerformanceTier = 'high';
let currentReducedMotion = false;
let isSingletonActive = false;

let motionMediaQuery: MediaQueryList | null = null;
let motionChangeHandler: ((event: MediaQueryListEvent) => void) | null = null;
let visibilityChangeHandler: (() => void) | null = null;
let storeUnsubscribe: (() => void) | null = null;

// Shared rAF FPS monitor primitive state (zero per-frame allocations)
let fpsRafId: number | null = null;
let fpsPendingWarmupMs = 0;
let fpsWarmupUntil: number | null = null;
let fpsLastTimestamp: number | null = null;
let fpsWindowElapsedMs = 0;
let fpsWindowFrames = 0;
let fpsConsecutiveLowWindows = 0;

function notifyListeners(): void {
  for (const listener of listeners) {
    listener();
  }
}

function syncStoreState(): void {
  const store = useCosmicStore.getState();
  if (store.performanceTier !== currentTier) {
    store.setPerformanceTier(currentTier);
  }
  if (store.reducedMotion !== currentReducedMotion) {
    store.setReducedMotion(currentReducedMotion);
  }
}

function setSingletonTier(nextTier: PerformanceTier, notify: boolean): void {
  if (nextTier === currentTier) return;
  currentTier = nextTier;

  const store = useCosmicStore.getState();
  if (store.performanceTier !== nextTier) {
    store.setPerformanceTier(nextTier);
  }

  if (currentTier === 'low') {
    stopFpsMonitor();
  } else if (isSingletonActive && listeners.size > 0 && fpsRafId === null) {
    startFpsMonitor(POST_DOWNGRADE_COOLDOWN_MS);
  }

  if (notify) {
    notifyListeners();
  }
}

function setSingletonReducedMotion(nextReduced: boolean, notify: boolean): void {
  if (nextReduced === currentReducedMotion) return;
  currentReducedMotion = nextReduced;

  const store = useCosmicStore.getState();
  if (store.reducedMotion !== nextReduced) {
    store.setReducedMotion(nextReduced);
  }

  if (notify) {
    notifyListeners();
  }
}

function resetFpsWindow(warmupMs: number): void {
  fpsPendingWarmupMs = warmupMs;
  fpsWarmupUntil = null;
  fpsLastTimestamp = null;
  fpsWindowElapsedMs = 0;
  fpsWindowFrames = 0;
  fpsConsecutiveLowWindows = 0;
}

function stopFpsMonitor(): void {
  if (fpsRafId !== null && typeof window !== 'undefined' && typeof window.cancelAnimationFrame === 'function') {
    window.cancelAnimationFrame(fpsRafId);
  }
  fpsRafId = null;
  fpsPendingWarmupMs = 0;
  fpsWarmupUntil = null;
  fpsLastTimestamp = null;
  fpsWindowElapsedMs = 0;
  fpsWindowFrames = 0;
  fpsConsecutiveLowWindows = 0;
}

function onFpsFrame(timestamp: number): void {
  fpsRafId = null;

  if (!isSingletonActive || listeners.size === 0 || currentTier === 'low') {
    return;
  }
  if (typeof document !== 'undefined' && document.hidden) {
    fpsWarmupUntil = null;
    fpsLastTimestamp = null;
    fpsWindowElapsedMs = 0;
    fpsWindowFrames = 0;
    return;
  }

  if (fpsWarmupUntil === null) {
    fpsWarmupUntil = timestamp + fpsPendingWarmupMs;
    fpsLastTimestamp = timestamp;
    fpsRafId = window.requestAnimationFrame(onFpsFrame);
    return;
  }

  if (timestamp < fpsWarmupUntil) {
    fpsLastTimestamp = timestamp;
    fpsRafId = window.requestAnimationFrame(onFpsFrame);
    return;
  }

  if (fpsLastTimestamp !== null) {
    const dt = timestamp - fpsLastTimestamp;
    // Ignore stalled frames (tab switch / sleep / debugger) and duplicate timestamps
    if (dt > 0 && dt <= MAX_VALID_FRAME_DT_MS) {
      fpsWindowElapsedMs += dt;
      fpsWindowFrames += 1;

      if (fpsWindowElapsedMs >= SAMPLE_WINDOW_MS && fpsWindowFrames >= MIN_WINDOW_FRAMES) {
        const avgFps = (fpsWindowFrames * 1000) / fpsWindowElapsedMs;
        const threshold = LOW_FPS_THRESHOLDS[currentTier];

        if (avgFps < threshold) {
          fpsConsecutiveLowWindows += 1;
        } else if (avgFps >= threshold + HYSTERESIS_RECOVERY_MARGIN_FPS) {
          fpsConsecutiveLowWindows = 0;
        } else {
          // Inside hysteresis deadband: gently decay streak without oscillating
          fpsConsecutiveLowWindows = Math.max(0, fpsConsecutiveLowWindows - 1);
        }

        fpsWindowElapsedMs = 0;
        fpsWindowFrames = 0;

        if (fpsConsecutiveLowWindows >= REQUIRED_CONSECUTIVE_LOW_WINDOWS) {
          const nextTier = downgradeTier(currentTier);
          fpsConsecutiveLowWindows = 0;
          fpsWarmupUntil = timestamp + POST_DOWNGRADE_COOLDOWN_MS;
          fpsLastTimestamp = timestamp;
          setSingletonTier(nextTier, true);

          if (nextTier === 'low') {
            return;
          }
        }
      }
    }
  }

  fpsLastTimestamp = timestamp;
  fpsRafId = window.requestAnimationFrame(onFpsFrame);
}

function startFpsMonitor(warmupMs: number): void {
  if (
    typeof window === 'undefined' ||
    typeof window.requestAnimationFrame !== 'function' ||
    currentTier === 'low' ||
    fpsRafId !== null
  ) {
    return;
  }
  if (typeof document !== 'undefined' && document.hidden) {
    return;
  }

  resetFpsWindow(warmupMs);
  fpsRafId = window.requestAnimationFrame(onFpsFrame);
}

function startSingleton(): void {
  if (isSingletonActive || typeof window === 'undefined') return;
  isSingletonActive = true;

  if (!hasProbedHardware) {
    currentTier = probeHardwareTier();
    hasProbedHardware = true;
  }

  if (typeof window.matchMedia === 'function') {
    motionMediaQuery = window.matchMedia(REDUCED_MOTION_QUERY);
    currentReducedMotion = motionMediaQuery.matches;
    motionChangeHandler = (event: MediaQueryListEvent) => {
      setSingletonReducedMotion(event.matches, true);
    };
    if (typeof motionMediaQuery.addEventListener === 'function') {
      motionMediaQuery.addEventListener('change', motionChangeHandler);
    }
  }

  syncStoreState();

  // Keep singleton aligned if another module updates Zustand directly
  storeUnsubscribe = useCosmicStore.subscribe((state) => {
    let changed = false;

    if (state.performanceTier !== currentTier) {
      currentTier = state.performanceTier;
      changed = true;
      if (currentTier === 'low') {
        stopFpsMonitor();
      } else if (isSingletonActive && listeners.size > 0 && fpsRafId === null) {
        startFpsMonitor(POST_DOWNGRADE_COOLDOWN_MS);
      }
    }

    if (state.reducedMotion !== currentReducedMotion) {
      currentReducedMotion = state.reducedMotion;
      changed = true;
    }

    if (changed) {
      notifyListeners();
    }
  });

  if (typeof document !== 'undefined') {
    visibilityChangeHandler = () => {
      if (document.hidden) {
        stopFpsMonitor();
      } else if (isSingletonActive && listeners.size > 0 && currentTier !== 'low') {
        startFpsMonitor(RESUME_WARMUP_MS);
      }
    };
    document.addEventListener('visibilitychange', visibilityChangeHandler);
  }

  if (currentTier !== 'low') {
    startFpsMonitor(INITIAL_WARMUP_MS);
  }
}

function stopSingleton(): void {
  if (!isSingletonActive) return;
  isSingletonActive = false;

  stopFpsMonitor();

  if (motionMediaQuery && motionChangeHandler && typeof motionMediaQuery.removeEventListener === 'function') {
    motionMediaQuery.removeEventListener('change', motionChangeHandler);
  }
  motionMediaQuery = null;
  motionChangeHandler = null;

  if (typeof document !== 'undefined' && visibilityChangeHandler) {
    document.removeEventListener('visibilitychange', visibilityChangeHandler);
  }
  visibilityChangeHandler = null;

  if (storeUnsubscribe) {
    storeUnsubscribe();
    storeUnsubscribe = null;
  }
}

function subscribe(listener: () => void): () => void {
  const isFirstSubscriber = listeners.size === 0;
  listeners.add(listener);

  if (isFirstSubscriber) {
    startSingleton();
  }

  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      stopSingleton();
    }
  };
}

function getClientSnapshot(): PerformanceProfile {
  return currentReducedMotion
    ? PROFILE_TABLE[currentTier].reduced
    : PROFILE_TABLE[currentTier].normal;
}

function getServerSnapshot(): PerformanceProfile {
  return SERVER_PROFILE;
}

export function usePerformanceTier(): PerformanceProfile {
  return useSyncExternalStore(subscribe, getClientSnapshot, getServerSnapshot);
}
