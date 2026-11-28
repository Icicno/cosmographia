import { NextResponse, type NextRequest } from 'next/server';
import { resolveMobileArchiveRedirect } from '@/lib/deviceDetect';

/**
 * Next.js 16 server-side proxy entry (Layer 1 of Cosmographia's device routing).
 * Routes mobile User-Agents hitting `/` directly to zero-3D SSR `/archive` (or `/archive/<slug>`)
 * unless `?force3d=1` is explicitly provided.
 *
 * Phase 0 skeleton — Worker 2E extends and verifies full edge cases in Phase 2.
 */
export function proxy(request: NextRequest) {
  const redirectTarget = resolveMobileArchiveRedirect(
    request.nextUrl.pathname,
    request.nextUrl.searchParams,
    request.headers.get('user-agent')
  );

  if (redirectTarget) {
    return NextResponse.redirect(new URL(redirectTarget, request.url), 307);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/'],
};
