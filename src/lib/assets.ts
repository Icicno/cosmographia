import * as THREE from 'three';

/**
 * 2K / 4K WebP texture asset URL resolution & silent procedural fallback stub.
 * Phase 0 stub — Worker 3D completes full caching, proxy fallback, and loader progress in Phase 3.
 */

export type PlanetTextureMapType = 'albedo' | 'normal' | 'clouds' | 'night' | 'ring';
export type TextureResolution = '2k' | '4k';

function trimTrailingSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

/**
 * Resolve the configured asset base URL.
 * Prefers `NEXT_PUBLIC_ASSETS_PROXY_URL` when configured, falling back to `NEXT_PUBLIC_R2_BASE_URL`.
 * Returns `null` when neither is configured (triggers silent procedural material fallback).
 */
export function getAssetBaseUrl(): string | null {
  const proxyBase = process.env.NEXT_PUBLIC_ASSETS_PROXY_URL?.trim();
  if (proxyBase) return trimTrailingSlash(proxyBase);

  const r2Base = process.env.NEXT_PUBLIC_R2_BASE_URL?.trim();
  if (r2Base) return trimTrailingSlash(r2Base);

  return null;
}

/**
 * Build an absolute asset URL for a relative path under the R2 bucket.
 */
export function resolveAssetUrl(relativePath: string): string | null {
  const base = getAssetBaseUrl();
  if (!base) return null;

  const cleanPath = relativePath.replace(/^\/+/, '');
  return `${base}/${cleanPath}`;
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

/**
 * Attempt to load a remote WebP texture with `crossOrigin = 'anonymous'`.
 * Never rejects: returns `null` when R2 is unconfigured or loading fails,
 * allowing callers to fall back silently to procedural materials.
 */
export async function loadOptionalTexture(
  relativePath: string
): Promise<THREE.Texture | null> {
  const url = resolveAssetUrl(relativePath);
  if (!url || typeof window === 'undefined') {
    return null;
  }

  return new Promise((resolve) => {
    const loader = new THREE.TextureLoader();
    loader.setCrossOrigin('anonymous');
    loader.load(
      url,
      (texture) => {
        texture.colorSpace = THREE.SRGBColorSpace;
        resolve(texture);
      },
      undefined,
      () => {
        resolve(null);
      }
    );
  });
}
