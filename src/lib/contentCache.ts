import type { CosmicContent } from '@/types/cosmic';

/**
 * Lightweight client-side in-memory cache for celestial content lists and single-record details.
 * Scoped by `indexVersion` and auth scope (`admin` | `public`) so any save, delete,
 * login/logout, or index refresh invalidates stale entries automatically.
 */

interface CachedBodyEntry {
  items: CosmicContent[];
  total: number;
  cachedAt: number;
}

interface CachedDetailEntry {
  item: CosmicContent;
  cachedAt: number;
}

const MAX_BODY_ENTRIES = 32;
const MAX_DETAIL_ENTRIES = 120;

const bodyCache = new Map<string, CachedBodyEntry>();
const detailCache = new Map<string, CachedDetailEntry>();
const inFlightBody = new Map<string, Promise<CachedBodyEntry | null>>();
const inFlightDetail = new Map<string, Promise<CosmicContent | null>>();

export function makeBodyCacheKey(
  celestialId: string,
  indexVersion: number,
  isAdmin: boolean
): string {
  return `${celestialId}:${indexVersion}:${isAdmin ? 'admin' : 'public'}`;
}

export function makeDetailCacheKey(
  slugOrId: string,
  indexVersion: number,
  isAdmin: boolean
): string {
  return `${slugOrId}:${indexVersion}:${isAdmin ? 'admin' : 'public'}`;
}

export function getCachedBodyContents(key: string): CachedBodyEntry | null {
  return bodyCache.get(key) ?? null;
}

export function setCachedBodyContents(
  key: string,
  items: CosmicContent[],
  total: number,
  indexVersion: number,
  isAdmin: boolean
): void {
  if (bodyCache.size >= MAX_BODY_ENTRIES) {
    const oldestKey = bodyCache.keys().next().value;
    if (oldestKey) bodyCache.delete(oldestKey);
  }
  bodyCache.set(key, { items, total, cachedAt: Date.now() });

  // Hydrate per-slug detail cache immediately so opening any item on this body is 0ms
  for (const item of items) {
    setCachedDetailContent(item, indexVersion, isAdmin);
  }
}

export function getCachedDetailContent(
  slugOrId: string,
  indexVersion: number,
  isAdmin: boolean
): CosmicContent | null {
  const key = makeDetailCacheKey(slugOrId, indexVersion, isAdmin);
  return detailCache.get(key)?.item ?? null;
}

export function setCachedDetailContent(
  item: CosmicContent,
  indexVersion: number,
  isAdmin: boolean
): void {
  if (detailCache.size >= MAX_DETAIL_ENTRIES) {
    const oldestKey = detailCache.keys().next().value;
    if (oldestKey) detailCache.delete(oldestKey);
  }
  const entry: CachedDetailEntry = { item, cachedAt: Date.now() };
  detailCache.set(makeDetailCacheKey(item.slug, indexVersion, isAdmin), entry);
  detailCache.set(makeDetailCacheKey(item.id, indexVersion, isAdmin), entry);
}

export function clearContentCaches(): void {
  bodyCache.clear();
  detailCache.clear();
  inFlightBody.clear();
  inFlightDetail.clear();
}

/**
 * Fetch or reuse an in-flight celestial body content list request, hydrating both
 * `bodyCache` and `detailCache`. Ideal for PlanetRail hover prefetching and deduplicated
 * InspectDrawer loads.
 */
export function prefetchBodyContents(
  celestialId: string,
  indexVersion: number,
  isAdmin: boolean
): Promise<CachedBodyEntry | null> {
  const key = makeBodyCacheKey(celestialId, indexVersion, isAdmin);
  const cached = getCachedBodyContents(key);
  if (cached) {
    return Promise.resolve(cached);
  }

  const existing = inFlightBody.get(key);
  if (existing) {
    return existing;
  }

  const url = `/api/contents?celestial_id=${encodeURIComponent(celestialId)}&limit=100`;
  const promise = fetch(url, {
    method: 'GET',
    credentials: 'same-origin',
    cache: isAdmin ? 'no-store' : 'default',
  })
    .then(async (res) => {
      if (!res.ok) return null;
      const payload = (await res.json().catch(() => ({}))) as {
        items?: CosmicContent[];
        total?: number;
      };
      const items = Array.isArray(payload.items) ? payload.items : [];
      const total =
        typeof payload.total === 'number' ? payload.total : items.length;
      setCachedBodyContents(key, items, total, indexVersion, isAdmin);
      return getCachedBodyContents(key);
    })
    .catch(() => null)
    .finally(() => {
      inFlightBody.delete(key);
    });

  inFlightBody.set(key, promise);
  return promise;
}

/**
 * Fetch or reuse an in-flight detail request, storing successful payloads in `detailCache`.
 * Ideal for hover prefetching in Commander Console and instant detail opening.
 */
export function prefetchContentDetail(
  slugOrId: string,
  indexVersion: number,
  isAdmin: boolean
): Promise<CosmicContent | null> {
  const cached = getCachedDetailContent(slugOrId, indexVersion, isAdmin);
  if (cached) {
    return Promise.resolve(cached);
  }

  const key = makeDetailCacheKey(slugOrId, indexVersion, isAdmin);
  const existing = inFlightDetail.get(key);
  if (existing) {
    return existing;
  }

  const promise = fetch(`/api/contents/${encodeURIComponent(slugOrId)}`, {
    method: 'GET',
    credentials: 'same-origin',
    cache: isAdmin ? 'no-store' : 'default',
  })
    .then(async (res) => {
      if (!res.ok) return null;
      const payload = (await res.json().catch(() => ({}))) as {
        item?: CosmicContent;
      };
      if (payload.item) {
        setCachedDetailContent(payload.item, indexVersion, isAdmin);
        return payload.item;
      }
      return null;
    })
    .catch(() => null)
    .finally(() => {
      inFlightDetail.delete(key);
    });

  inFlightDetail.set(key, promise);
  return promise;
}
