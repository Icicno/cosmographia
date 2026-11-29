import { NextResponse } from 'next/server';
import { getPrisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

const HEALTH_HEADERS = {
  'Cache-Control': 'no-store, max-age=0',
};

export async function GET(): Promise<NextResponse> {
  const startedAt = Date.now();
  const timestamp = new Date().toISOString();

  try {
    const prisma = getPrisma();
    await prisma.$queryRaw`SELECT 1`;
    const latencyMs = Date.now() - startedAt;

    return NextResponse.json(
      {
        status: 'ok',
        database: 'connected',
        latency_ms: latencyMs,
        timestamp,
      },
      { status: 200, headers: HEALTH_HEADERS }
    );
  } catch {
    const latencyMs = Date.now() - startedAt;

    return NextResponse.json(
      {
        status: 'degraded',
        database: 'disconnected',
        latency_ms: latencyMs,
        timestamp,
      },
      { status: 503, headers: HEALTH_HEADERS }
    );
  }
}
