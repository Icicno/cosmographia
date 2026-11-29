import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, verifyAdminRequest } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export async function GET(request: Request): Promise<NextResponse> {
  const auth = await verifyAdminRequest(request);

  if (!auth.authenticated) {
    return NextResponse.json(
      {
        authenticated: false,
        expires_at: null,
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }

  return NextResponse.json(
    {
      authenticated: true,
      expires_at:
        typeof auth.payload.exp === 'number'
          ? new Date(auth.payload.exp * 1_000).toISOString()
          : null,
    },
    { status: 200, headers: NO_STORE_HEADERS }
  );
}
