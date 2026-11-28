/**
 * Single source of truth for mobile UA routing, `force3d` debug override,
 * and client-side WebGL2 pre-mount capability probing.
 */

const MOBILE_UA_PATTERN =
  /Android.*Mobile|webOS|iPhone|iPod|BlackBerry|IEMobile|Opera Mini|Mobile Safari|Windows Phone|Mobi/i;

/**
 * Determine whether an HTTP User-Agent string belongs to a mobile phone viewport
 * that should be routed to the zero-3D SSR `/archive` experience.
 */
export function isMobileUserAgent(userAgent: string | null | undefined): boolean {
  if (!userAgent) return false;
  return MOBILE_UA_PATTERN.test(userAgent);
}

/**
 * Parse `force3d=1` (or `force3d=true`) debug override from query string or URLSearchParams.
 */
export function shouldForce3D(
  input:
    | URLSearchParams
    | string
    | Record<string, string | string[] | undefined>
    | null
    | undefined
): boolean {
  if (!input) return false;

  let raw: string | null | undefined;
  if (typeof input === 'string') {
    const query = input.startsWith('?') ? input.slice(1) : input;
    raw = new URLSearchParams(query).get('force3d');
  } else if (input instanceof URLSearchParams) {
    raw = input.get('force3d');
  } else {
    const val = input.force3d;
    raw = Array.isArray(val) ? val[0] : val;
  }

  return raw === '1' || raw === 'true';
}

/**
 * Resolve the server-side redirect target for mobile visitors hitting `/`.
 * Returns `null` when the request should proceed to the 3D desktop experience.
 */
export function resolveMobileArchiveRedirect(
  pathname: string,
  searchParams: URLSearchParams,
  userAgent: string | null | undefined
): string | null {
  if (pathname !== '/') return null;
  if (shouldForce3D(searchParams)) return null;
  if (!isMobileUserAgent(userAgent)) return null;

  const postSlug = searchParams.get('post')?.trim();
  if (postSlug) {
    return `/archive/${encodeURIComponent(postSlug)}`;
  }

  return '/archive';
}

/**
 * Probe WebGL2 support via an offscreen canvas BEFORE dynamically importing Three.js / R3F.
 * Releases the temporary context immediately to avoid exhausting browser WebGL context limits.
 * SSR-safe: returns `false` when executed outside a browser DOM.
 */
export function detectWebGL2Support(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return false;
  }

  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2', {
      failIfMajorPerformanceCaveat: false,
    });
    if (!gl) {
      return false;
    }

    const loseExt = gl.getExtension('WEBGL_lose_context');
    if (loseExt) {
      loseExt.loseContext();
    }
    return true;
  } catch {
    return false;
  }
}
