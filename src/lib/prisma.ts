import { Pool } from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@/generated/prisma/client';

/**
 * Align node-pg v8 `sslmode=require` with standard libpq/Prisma semantics
 * so Supabase's TLS certificate chain succeeds without warning or P1011 errors.
 */
export function normalizePgConnectionString(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    const sslmode = parsed.searchParams.get('sslmode');
    const hasCompat = parsed.searchParams.has('uselibpqcompat');
    const hasRootCert = parsed.searchParams.has('sslrootcert');

    if (sslmode === 'require' && !hasCompat && !hasRootCert) {
      parsed.searchParams.set('uselibpqcompat', 'true');
      return parsed.toString();
    }
    return rawUrl;
  } catch {
    return rawUrl;
  }
}

const globalForPrisma = globalThis as typeof globalThis & {
  __cosmographiaPrisma?: PrismaClient;
  __cosmographiaPgPool?: Pool;
};

/**
 * Returns the lazily-initialized Prisma 7 singleton backed by `@prisma/adapter-pg`.
 * Lazy initialization ensures importing this module during `next build` never fails
 * when `DATABASE_URL` is absent at build time.
 */
export function getPrisma(): PrismaClient {
  if (globalForPrisma.__cosmographiaPrisma) {
    return globalForPrisma.__cosmographiaPrisma;
  }

  const rawConnectionString = process.env.DATABASE_URL?.trim();
  if (!rawConnectionString) {
    throw new Error('DATABASE_URL environment variable is not configured.');
  }

  const connectionString = normalizePgConnectionString(rawConnectionString);
  const pool = new Pool({
    connectionString,
    // Keep remote pooled connections warm across browsing pauses to avoid repeated cross-region TLS handshakes
    max: 8,
    idleTimeoutMillis: 120_000,
    connectionTimeoutMillis: 10_000,
    keepAlive: true,
    keepAliveInitialDelayMillis: 10_000,
  });
  const adapter = new PrismaPg(pool);
  const client = new PrismaClient({ adapter });

  globalForPrisma.__cosmographiaPgPool = pool;
  globalForPrisma.__cosmographiaPrisma = client;

  return client;
}

export async function disconnectPrisma(): Promise<void> {
  const client = globalForPrisma.__cosmographiaPrisma;
  const pool = globalForPrisma.__cosmographiaPgPool;
  globalForPrisma.__cosmographiaPrisma = undefined;
  globalForPrisma.__cosmographiaPgPool = undefined;

  if (client) {
    await client.$disconnect();
  }
  if (pool) {
    await pool.end();
  }
}
