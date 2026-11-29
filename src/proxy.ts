import { NextResponse, type NextRequest } from 'next/server';
import { resolveMobileArchiveRedirect } from '@/lib/deviceDetect';

const MAX_POST_SLUG_LENGTH = 160;
const SAFE_POST_SLUG_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

const LOOP_GUARD_PREFIXES = ['/archive', '/api', '/_next'];

function isExcludedPath(pathname: string): boolean {
  if (pathname !== '/') {
    return true;
  }
  return LOOP_GUARD_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}

/**
 * Guard against path traversal (e.g. `/?post=..` which `new URL('/archive/..', base)`
 * would normalize back to `/` and cause an infinite 307 redirect loop).
 */
function sanitizeArchiveRedirectTarget(
  rawTarget: string,
  requestUrl: string
): URL | null {
  try {
    const resolved = new URL(rawTarget, requestUrl);
    const { pathname } = resolved;

    if (pathname === '/archive') {
      return resolved;
    }

    if (pathname.startsWith('/archive/')) {
      const encodedSegment = pathname.slice('/archive/'.length);
      if (
        !encodedSegment ||
        encodedSegment.includes('/') ||
        encodedSegment === '.' ||
        encodedSegment === '..'
      ) {
        return new URL('/archive', requestUrl);
      }

      const decodedSegment = decodeURIComponent(encodedSegment).trim();
      if (
        !decodedSegment ||
        decodedSegment.length > MAX_POST_SLUG_LENGTH ||
        decodedSegment === '.' ||
        decodedSegment === '..' ||
        decodedSegment.includes('/') ||
        decodedSegment.includes('\\') ||
        !SAFE_POST_SLUG_PATTERN.test(decodedSegment)
      ) {
        return new URL('/archive', requestUrl);
      }

      return new URL(`/archive/${encodeURIComponent(decodedSegment)}`, requestUrl);
    }

    return new URL('/archive', requestUrl);
  } catch {
    return null;
  }
}

/**
 * Next.js 16 server-side proxy entry (Layer 1 of Cosmographia's device routing).
 * Routes mobile User-Agents hitting `/` directly to zero-3D SSR `/archive` (or `/archive/<slug>`)
 * via 307 Temporary Redirect unless `?force3d=1` (or `?force3d=true`) is provided.
 */
export function proxy(request: NextRequest) {
  const { pathname, searchParams } = request.nextUrl;

  // Never intercept non-root routes, static assets, APIs, or /archive itself.
  if (isExcludedPath(pathname)) {
    return NextResponse.next();
  }

  // Only redirect safe navigation requests (GET / HEAD).
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return NextResponse.next();
  }

  const rawRedirectTarget = resolveMobileArchiveRedirect(
    pathname,
    searchParams,
    request.headers.get('user-agent')
  );

  if (rawRedirectTarget) {
    const safeUrl = sanitizeArchiveRedirectTarget(rawRedirectTarget, request.url);
    if (safeUrl && safeUrl.pathname !== pathname) {
      const response = NextResponse.redirect(safeUrl, 307);
      response.headers.set('Vary', 'User-Agent');
      return response;
    }
  }

  const response = NextResponse.next();
  response.headers.set('Vary', 'User-Agent');
  return response;
}

export const config = {
  matcher: ['/'],
};
