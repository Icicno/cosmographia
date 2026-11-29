import { NextResponse } from 'next/server';
import { GET as getAuthStatus } from '../status/route';

export const dynamic = 'force-dynamic';

export async function GET(request: Request): Promise<NextResponse> {
  return getAuthStatus(request);
}
