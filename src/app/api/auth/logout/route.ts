import { NextResponse } from 'next/server';
import {
  NO_STORE_HEADERS,
  clearAdminSessionCookie,
  verifyCsrfOrigin,
} from '@/lib/auth';

export const dynamic = 'force-dynamic';

export async function POST(request: Request): Promise<NextResponse> {
  const csrf = verifyCsrfOrigin(request);
  if (!csrf.ok) {
    return NextResponse.json(
      { error: 'Forbidden: CSRF origin check failed', reason: csrf.reason },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  const response = NextResponse.json(
    { authenticated: false },
    { status: 200, headers: NO_STORE_HEADERS }
  );

  return clearAdminSessionCookie(response, request);
}
