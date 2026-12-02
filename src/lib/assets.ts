import * as THREE from 'three';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

/**
 * 2K / 4K WebP texture asset pipeline for Cosmographia.
 *
 * - Primary CDN: `NEXT_PUBLIC_R2_BASE_URL` (Cloudflare R2 custom domain)
 * - Automatic fallback: `NEXT_PUBLIC_ASSETS_PROXY_URL` when primary is unset or fails
 * - Promise + base-texture caching (returns isolated clones so consumer `.dispose()` never poisons cache)
 * - Silent procedural fallback: resolves `null` on unconfigured env, timeout, CORS, or network failure
 * - Lightweight pub/sub progress tracker compatible with React `useSyncExternalStore`
 */

export type PlanetTextureMapType = 'albedo' | 'normal' | 'clouds' | 'night' | 'ring';
export type TextureResolution = '2k' | '4k';

export interface LoadTextureOptions {
  /** Override automatic color space detection (sRGB for color/albedo/emissive, linear for data maps). */
  colorSpace?: THREE.ColorSpace;
  /** Per-URL network timeout in milliseconds (default: 12000). */
  timeoutMs?: number;
}

export interface AssetLoadingSnapshot {
  /** Whether an R2 or proxy base URL is configured. */
  configured: boolean;
  /** Whether at least one texture request is currently in flight. */
  active: boolean;
  /** Monotonic batch identifier incremented whenever a new loading batch begins. */
  batchId: number;
  /** Number of currently active texture loads. */
  inFlight: number;
  /** Total texture loads tracked in the current batch. */
  total: number;
  /** Completed loads (succeeded + failed) in the current batch. */
  completed: number;
  /** Succeeded loads in the current batch. */
  succeeded: number;
  /** Failed loads in the current batch. */
  failed: number;
  /** Progress ratio in [0, 1]. Returns 1 when idle or unconfigured. */
  progress: number;
  /** Most recently requested relative asset path (for HUD telemetry). */
  currentPath: string | null;
}

const DEFAULT_LOAD_TIMEOUT_MS = 12_000;
const LINEAR_MAP_PATTERN =
  /_(normal|roughness|bump|specular|metalness|ao|height|displacement)(_|\.)/i;

const textureCache = new Map<string, THREE.Texture>();
const inFlightCache = new Map<string, Promise<THREE.Texture | null>>();
const failedCache = new Set<string>();

const gltfCache = new Map<string, THREE.Group>();
const inFlightGltfCache = new Map<string, Promise<THREE.Group | null>>();
const failedGltfCache = new Set<string>();
const listeners = new Set<() => void>();

let batchId = 0;
let inFlightCount = 0;
let batchTotal = 0;
let batchCompleted = 0;
let batchSucceeded = 0;
let batchFailed = 0;
let lastRequestedPath: string | null = null;

const SERVER_SNAPSHOT: AssetLoadingSnapshot = Object.freeze({
  configured: false,
  active: false,
  batchId: 0,
  inFlight: 0,
  total: 0,
  completed: 0,
  succeeded: 0,
  failed: 0,
  progress: 1,
  currentPath: null,
});

function trimTrailingSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

function normalizeRelativePath(relativePath: string): string {
  return relativePath.replace(/^\/+/, '');
}

function getPrimaryR2BaseUrl(): string | null {
  const r2Base = process.env.NEXT_PUBLIC_R2_BASE_URL?.trim();
  return r2Base ? trimTrailingSlash(r2Base) : null;
}

function getFallbackProxyBaseUrl(): string | null {
  const proxyBase = process.env.NEXT_PUBLIC_ASSETS_PROXY_URL?.trim();
  return proxyBase ? trimTrailingSlash(proxyBase) : null;
}

/**
 * Resolve the configured asset base URL.
 * Prefers `NEXT_PUBLIC_R2_BASE_URL`, falling back to `NEXT_PUBLIC_ASSETS_PROXY_URL` when unset.
 * Returns `null` when neither is configured (triggers silent procedural material fallback).
 */
export function getAssetBaseUrl(): string | null {
  return getPrimaryR2BaseUrl() ?? getFallbackProxyBaseUrl();
}

/**
 * Return ordered, deduplicated candidate URLs for a relative asset path:
 * primary R2 URL first, followed by proxy URL fallback if configured.
 */
export function getAssetCandidateUrls(relativePath: string): string[] {
  const cleanPath = normalizeRelativePath(relativePath);
  const candidates: string[] = [];

  const primary = getPrimaryR2BaseUrl();
  if (primary) {
    candidates.push(`${primary}/${cleanPath}`);
  }

  const fallback = getFallbackProxyBaseUrl();
  if (fallback) {
    const fallbackUrl = `${fallback}/${cleanPath}`;
    if (!candidates.includes(fallbackUrl)) {
      candidates.push(fallbackUrl);
    }
  }

  return candidates;
}

/**
 * Build an absolute asset URL for a relative path under the configured asset base.
 */
export function resolveAssetUrl(relativePath: string): string | null {
  const base = getAssetBaseUrl();
  if (!base) return null;

  return `${base}/${normalizeRelativePath(relativePath)}`;
}

/**
 * Build the standardized 2K/4K WebP texture path for a celestial body.
 */
export function getPlanetTexturePath(
  textureKey: string,
  mapType: PlanetTextureMapType = 'albedo',
  resolution: TextureResolution = '2k'
): string {
  return `textures/${textureKey}_${mapType}_${resolution}.webp`;
}

function inferTextureColorSpace(relativePath: string): THREE.ColorSpace {
  if (LINEAR_MAP_PATTERN.test(relativePath)) {
    return THREE.NoColorSpace;
  }
  return THREE.SRGBColorSpace;
}

function createConsumerTextureClone(
  baseTexture: THREE.Texture,
  colorSpace: THREE.ColorSpace
): THREE.Texture {
  const cloned = baseTexture.clone();
  cloned.colorSpace = colorSpace;
  cloned.needsUpdate = true;
  return cloned;
}

function buildSnapshot(): AssetLoadingSnapshot {
  const configured = getAssetBaseUrl() !== null;
  const active = inFlightCount > 0;
  const progress =
    !configured || batchTotal === 0
      ? 1
      : Math.min(1, Math.max(0, batchCompleted / batchTotal));

  return Object.freeze({
    configured,
    active,
    batchId,
    inFlight: inFlightCount,
    total: batchTotal,
    completed: batchCompleted,
    succeeded: batchSucceeded,
    failed: batchFailed,
    progress,
    currentPath: active ? lastRequestedPath : null,
  });
}

let cachedSnapshot: AssetLoadingSnapshot = buildSnapshot();

function notifyLoadingListeners(): void {
  cachedSnapshot = buildSnapshot();
  for (const listener of listeners) {
    listener();
  }
}

function beginTrackedLoad(relativePath: string): void {
  if (inFlightCount === 0) {
    batchId += 1;
    batchTotal = 0;
    batchCompleted = 0;
    batchSucceeded = 0;
    batchFailed = 0;
  }
  inFlightCount += 1;
  batchTotal += 1;
  lastRequestedPath = relativePath;
  notifyLoadingListeners();
}

function finishTrackedLoad(succeeded: boolean): void {
  inFlightCount = Math.max(0, inFlightCount - 1);
  batchCompleted += 1;
  if (succeeded) {
    batchSucceeded += 1;
  } else {
    batchFailed += 1;
  }
  notifyLoadingListeners();
}

/**
 * Subscribe to live asset loading progress updates (for React `useSyncExternalStore`).
 */
export function subscribeAssetLoadingProgress(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Read the current immutable asset loading snapshot (for React `useSyncExternalStore`).
 */
export function getAssetLoadingSnapshot(): AssetLoadingSnapshot {
  const configured = getAssetBaseUrl() !== null;
  if (cachedSnapshot.configured !== configured) {
    cachedSnapshot = buildSnapshot();
  }
  return cachedSnapshot;
}

/**
 * Stable server-side snapshot for React `useSyncExternalStore` SSR hydration.
 */
export function getAssetLoadingServerSnapshot(): AssetLoadingSnapshot {
  return SERVER_SNAPSHOT;
}

function loadSingleTextureUrl(
  url: string,
  colorSpace: THREE.ColorSpace,
  timeoutMs: number
): Promise<THREE.Texture | null> {
  return new Promise((resolve) => {
    let settled = false;
    const loader = new THREE.TextureLoader();
    loader.setCrossOrigin('anonymous');

    const timer =
      timeoutMs > 0
        ? window.setTimeout(() => {
            if (!settled) {
              settled = true;
              resolve(null);
            }
          }, timeoutMs)
        : null;

    const finish = (texture: THREE.Texture | null) => {
      if (settled) {
        texture?.dispose();
        return;
      }
      settled = true;
      if (timer !== null) {
        window.clearTimeout(timer);
      }
      resolve(texture);
    };

    try {
      loader.load(
        url,
        (texture) => {
          texture.colorSpace = colorSpace;
          texture.needsUpdate = true;
          finish(texture);
        },
        undefined,
        () => {
          finish(null);
        }
      );
    } catch {
      finish(null);
    }
  });
}

async function fetchWithFallback(
  candidateUrls: readonly string[],
  colorSpace: THREE.ColorSpace,
  timeoutMs: number
): Promise<THREE.Texture | null> {
  for (const url of candidateUrls) {
    const texture = await loadSingleTextureUrl(url, colorSpace, timeoutMs);
    if (texture) {
      return texture;
    }
  }
  return null;
}

/**
 * Attempt to load a remote WebP texture with `crossOrigin = 'anonymous'`,
 * automatic proxy fallback, promise deduplication, and base-texture caching.
 *
 * Never rejects: returns `null` when R2/proxy is unconfigured or all candidates fail,
 * allowing callers to fall back silently to procedural materials.
 *
 * Returns a lightweight clone sharing the cached image `Source` so caller `.dispose()`
 * on unmount or React StrictMode double-invocation never invalidates the shared cache.
 */
export async function loadOptionalTexture(
  relativePath: string,
  options: LoadTextureOptions = {}
): Promise<THREE.Texture | null> {
  if (typeof window === 'undefined') {
    return null;
  }

  const normalizedPath = normalizeRelativePath(relativePath);
  const candidateUrls = getAssetCandidateUrls(normalizedPath);
  if (candidateUrls.length === 0) {
    return null;
  }

  const colorSpace = options.colorSpace ?? inferTextureColorSpace(normalizedPath);
  const timeoutMs = options.timeoutMs ?? DEFAULT_LOAD_TIMEOUT_MS;

  const cachedBase = textureCache.get(normalizedPath);
  if (cachedBase) {
    return createConsumerTextureClone(cachedBase, colorSpace);
  }

  if (failedCache.has(normalizedPath)) {
    return null;
  }

  let sharedPromise = inFlightCache.get(normalizedPath);
  if (!sharedPromise) {
    beginTrackedLoad(normalizedPath);

    sharedPromise = fetchWithFallback(candidateUrls, colorSpace, timeoutMs)
      .then((texture) => {
        inFlightCache.delete(normalizedPath);
        if (texture) {
          textureCache.set(normalizedPath, texture);
          finishTrackedLoad(true);
          return texture;
        }
        failedCache.add(normalizedPath);
        finishTrackedLoad(false);
        return null;
      })
      .catch(() => {
        inFlightCache.delete(normalizedPath);
        failedCache.add(normalizedPath);
        finishTrackedLoad(false);
        return null;
      });

    inFlightCache.set(normalizedPath, sharedPromise);
  }

  const baseTexture = await sharedPromise;
  if (!baseTexture) {
    return null;
  }

  return createConsumerTextureClone(baseTexture, colorSpace);
}

export interface LoadGltfOptions {
  /** Override per-URL timeout in milliseconds (default: 15000). */
  timeoutMs?: number;
}

const DEFAULT_GLTF_TIMEOUT_MS = 15_000;
const DRACO_DECODER_PATH = '/draco/';

let sharedDracoLoader: DRACOLoader | null = null;

function getSharedDracoLoader(): DRACOLoader {
  if (!sharedDracoLoader) {
    sharedDracoLoader = new DRACOLoader();
    sharedDracoLoader.setDecoderPath(DRACO_DECODER_PATH);
  }
  return sharedDracoLoader;
}

function loadSingleGltfUrl(
  url: string,
  timeoutMs: number
): Promise<THREE.Group | null> {
  return new Promise((resolve) => {
    let settled = false;
    const loader = new GLTFLoader();
    loader.setCrossOrigin('anonymous');
    loader.setDRACOLoader(getSharedDracoLoader());

    const timer = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(null);
      }
    }, timeoutMs);

    const finish = (scene: THREE.Group | null) => {
      if (settled) {
        return;
      }
      settled = true;
      window.clearTimeout(timer);
      resolve(scene);
    };

    try {
      loader.load(
        url,
        (gltf) => {
          finish(gltf.scene ?? null);
        },
        undefined,
        () => {
          finish(null);
        }
      );
    } catch {
      finish(null);
    }
  });
}

async function fetchGltfWithFallback(
  candidateUrls: readonly string[],
  timeoutMs: number
): Promise<THREE.Group | null> {
  for (const url of candidateUrls) {
    const scene = await loadSingleGltfUrl(url, timeoutMs);
    if (scene) {
      return scene;
    }
  }
  return null;
}

function disposeObject3DTree(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry?.dispose();
      const mat = obj.material;
      if (Array.isArray(mat)) {
        for (const m of mat) {
          m.dispose();
        }
      } else if (mat) {
        mat.dispose();
      }
    }
  });
}

/**
 * Attempt to load a remote GLTF / GLB model (e.g. `models/iss_station.glb`) with
 * `crossOrigin = 'anonymous'`, automatic proxy fallback, promise deduplication,
 * and scene caching.
 *
 * Returns a fresh cloned `THREE.Group` per caller so consumers can transform it
 * independently without mutating the cached base hierarchy, or `null` when R2 is
 * unconfigured or loading fails (silent procedural fallback).
 */
export async function loadOptionalGltf(
  relativePath: string,
  options: LoadGltfOptions = {}
): Promise<THREE.Group | null> {
  if (typeof window === 'undefined') {
    return null;
  }

  const normalizedPath = normalizeRelativePath(relativePath);
  const candidateUrls = getAssetCandidateUrls(normalizedPath);
  if (candidateUrls.length === 0) {
    return null;
  }

  const timeoutMs = options.timeoutMs ?? DEFAULT_GLTF_TIMEOUT_MS;

  const cachedBase = gltfCache.get(normalizedPath);
  if (cachedBase) {
    return cachedBase.clone(true);
  }

  if (failedGltfCache.has(normalizedPath)) {
    return null;
  }

  let sharedPromise = inFlightGltfCache.get(normalizedPath);
  if (!sharedPromise) {
    beginTrackedLoad(normalizedPath);

    sharedPromise = fetchGltfWithFallback(candidateUrls, timeoutMs)
      .then((scene) => {
        inFlightGltfCache.delete(normalizedPath);
        if (scene) {
          gltfCache.set(normalizedPath, scene);
          finishTrackedLoad(true);
          return scene;
        }
        failedGltfCache.add(normalizedPath);
        finishTrackedLoad(false);
        return null;
      })
      .catch(() => {
        inFlightGltfCache.delete(normalizedPath);
        failedGltfCache.add(normalizedPath);
        finishTrackedLoad(false);
        return null;
      });

    inFlightGltfCache.set(normalizedPath, sharedPromise);
  }

  const baseScene = await sharedPromise;
  if (!baseScene) {
    return null;
  }

  return baseScene.clone(true);
}

/**
 * Dispose all cached base textures & GLTF models, clear failure memory, and reset loader progress.
 */
export function disposeAssetCache(): void {
  for (const texture of textureCache.values()) {
    texture.dispose();
  }
  textureCache.clear();
  inFlightCache.clear();
  failedCache.clear();
  for (const group of gltfCache.values()) {
    disposeObject3DTree(group);
  }
  gltfCache.clear();
  inFlightGltfCache.clear();
  failedGltfCache.clear();
  if (sharedDracoLoader) {
    sharedDracoLoader.dispose();
    sharedDracoLoader = null;
  }
  inFlightCount = 0;
  batchTotal = 0;
  batchCompleted = 0;
  batchSucceeded = 0;
  batchFailed = 0;
  lastRequestedPath = null;
  notifyLoadingListeners();
}
