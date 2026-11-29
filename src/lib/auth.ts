import { createHash, timingSafeEqual } from 'node:crypto';
import { SignJWT, jwtVerify } from 'jose';
import { NextResponse } from 'next/server';

export const ADMIN_COOKIE_NAME = 'cosmographia_admin_session';
export const ADMIN_TOKEN_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days
export const ADMIN_JWT_ISSUER = 'cosmographia';
export const ADMIN_JWT_AUDIENCE = 'cosmographia-admin';

export const NO_STORE_HEADERS: Readonly<Record<string, string>> = {
  'Cache-Control': 'private, no-store, max-age=0',
};

/** Number of consecutive failed login attempts before exponential lockout kicks in. */
export const LOGIN_MAX_FREE_FAILURES = 2;
/** Base lockout duration in milliseconds when threshold is reached (2s, 4s, 8s, ...). */
export const LOGIN_BASE_BACKOFF_MS = 2_000;
/** Maximum lockout duration in milliseconds (15 minutes). */
export const LOGIN_MAX_BACKOFF_MS = 15 * 60 * 1_000;
/** Inactivity window in milliseconds after which an IP's failure counter resets (30 minutes). */
export const LOGIN_WINDOW_RESET_MS = 30 * 60 * 1_000;

export interface AdminSessionPayload {
  role: 'admin';
  iat?: number;
  exp?: number;
}

export type AuthCheckResult =
  | { authenticated: true; payload: AdminSessionPayload }
  | {
      authenticated: false;
      reason: 'missing_token' | 'invalid_token' | 'misconfigured';
    };

export type CsrfCheckResult =
  | { ok: true }
  | { ok: false; reason: string };

export type RateLimitCheckResult =
  | { allowed: true; remainingAttempts: number }
  | { allowed: false; retryAfterSeconds: number; failures: number };

export interface LoginFailureRecord {
  failures: number;
  lockedUntil: number;
  retryAfterSeconds: number;
}

export type GuardResult =
  | { ok: true; payload: AdminSessionPayload }
  | { ok: false; response: NextResponse };

interface RateLimitEntry {
  failures: number;
  lockedUntil: number;
  lastAttemptAt: number;
}

const loginRateLimitStore = new Map<string, RateLimitEntry>();
const MAX_RATE_LIMIT_ENTRIES = 2_000;

function pruneRateLimitStore(nowMs: number): void {
  if (loginRateLimitStore.size < MAX_RATE_LIMIT_ENTRIES) {
    return;
  }
  for (const [key, entry] of loginRateLimitStore.entries()) {
    if (nowMs - entry.lastAttemptAt > LOGIN_WINDOW_RESET_MS && nowMs >= entry.lockedUntil) {
      loginRateLimitStore.delete(key);
    }
  }
}

export function getClientIp(request: Request): string {
  const cfIp = request.headers.get('cf-connecting-ip')?.trim();
  if (cfIp) {
    return cfIp;
  }

  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    const firstIp = forwarded.split(',')[0]?.trim();
    if (firstIp) {
      return firstIp;
    }
  }

  const realIp = request.headers.get('x-real-ip')?.trim();
  if (realIp) {
    return realIp;
  }

  return 'unknown';
}

export function checkLoginRateLimit(
  ip: string,
  nowMs: number = Date.now()
): RateLimitCheckResult {
  const entry = loginRateLimitStore.get(ip);
  if (!entry) {
    return { allowed: true, remainingAttempts: LOGIN_MAX_FREE_FAILURES + 1 };
  }

  if (nowMs >= entry.lockedUntil && nowMs - entry.lastAttemptAt > LOGIN_WINDOW_RESET_MS) {
    loginRateLimitStore.delete(ip);
    return { allowed: true, remainingAttempts: LOGIN_MAX_FREE_FAILURES + 1 };
  }

  if (nowMs < entry.lockedUntil) {
    const retryAfterSeconds = Math.max(1, Math.ceil((entry.lockedUntil - nowMs) / 1_000));
    return {
      allowed: false,
      retryAfterSeconds,
      failures: entry.failures,
    };
  }

  const remaining = Math.max(0, LOGIN_MAX_FREE_FAILURES + 1 - entry.failures);
  return { allowed: true, remainingAttempts: remaining };
}

export function recordLoginFailure(
  ip: string,
  nowMs: number = Date.now()
): LoginFailureRecord {
  pruneRateLimitStore(nowMs);

  const existing = loginRateLimitStore.get(ip);
  const isExpired =
    existing !== undefined &&
    nowMs >= existing.lockedUntil &&
    nowMs - existing.lastAttemptAt > LOGIN_WINDOW_RESET_MS;

  const failures = !existing || isExpired ? 1 : existing.failures + 1;

  let lockedUntil = 0;
  let retryAfterSeconds = 0;

  if (failures > LOGIN_MAX_FREE_FAILURES) {
    const exponent = failures - LOGIN_MAX_FREE_FAILURES - 1;
    const backoffMs = Math.min(
      LOGIN_MAX_BACKOFF_MS,
      LOGIN_BASE_BACKOFF_MS * Math.pow(2, exponent)
    );
    lockedUntil = nowMs + backoffMs;
    retryAfterSeconds = Math.ceil(backoffMs / 1_000);
  }

  loginRateLimitStore.set(ip, {
    failures,
    lockedUntil,
    lastAttemptAt: nowMs,
  });

  return { failures, lockedUntil, retryAfterSeconds };
}

export function clearLoginFailures(ip: string): void {
  loginRateLimitStore.delete(ip);
}

export function resetAllLoginRateLimits(): void {
  loginRateLimitStore.clear();
}

/**
 * Constant-time verification of the admin passphrase against `ADMIN_SECRET_KEY`.
 * Hashing both inputs with SHA-256 ensures fixed 32-byte buffers for `timingSafeEqual`
 * so secret length is never leaked via timing or exceptions.
 */
export function verifyAdminSecret(
  candidate: string,
  expectedSecretOverride?: string
): boolean {
  const expected = expectedSecretOverride ?? process.env.ADMIN_SECRET_KEY;
  if (!expected || !candidate) {
    return false;
  }

  const candidateDigest = createHash('sha256').update(candidate, 'utf8').digest();
  const expectedDigest = createHash('sha256').update(expected, 'utf8').digest();
  return timingSafeEqual(candidateDigest, expectedDigest);
}

function getJwtSecretBytes(secretOverride?: string): Uint8Array | null {
  const secret = (secretOverride ?? process.env.JWT_SECRET)?.trim();
  if (!secret) {
    return null;
  }
  return new TextEncoder().encode(secret);
}

export async function signAdminToken(options?: {
  secret?: string;
  ttlSeconds?: number;
}): Promise<string> {
  const secretBytes = getJwtSecretBytes(options?.secret);
  if (!secretBytes) {
    throw new Error('JWT_SECRET environment variable is not configured.');
  }

  const ttlSeconds = options?.ttlSeconds ?? ADMIN_TOKEN_TTL_SECONDS;

  return new SignJWT({ role: 'admin' })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setIssuer(ADMIN_JWT_ISSUER)
    .setAudience(ADMIN_JWT_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(`${ttlSeconds}s`)
    .sign(secretBytes);
}

export async function verifyAdminToken(
  token: string,
  options?: { secret?: string }
): Promise<AdminSessionPayload | null> {
  const secretBytes = getJwtSecretBytes(options?.secret);
  if (!secretBytes || !token) {
    return null;
  }

  try {
    const { payload } = await jwtVerify(token, secretBytes, {
      algorithms: ['HS256'],
      issuer: ADMIN_JWT_ISSUER,
      audience: ADMIN_JWT_AUDIENCE,
    });

    if (payload.role !== 'admin') {
      return null;
    }

    return {
      role: 'admin',
      iat: typeof payload.iat === 'number' ? payload.iat : undefined,
      exp: typeof payload.exp === 'number' ? payload.exp : undefined,
    };
  } catch {
    return null;
  }
}

export function extractAdminToken(request: Request): string | null {
  const cookieHeader = request.headers.get('cookie');
  if (!cookieHeader) {
    return null;
  }

  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const eqIndex = part.indexOf('=');
    if (eqIndex <= 0) {
      continue;
    }
    const name = part.slice(0, eqIndex).trim();
    if (name === ADMIN_COOKIE_NAME) {
      const rawValue = part.slice(eqIndex + 1).trim();
      if (!rawValue) {
        return null;
      }
      try {
        return decodeURIComponent(rawValue);
      } catch {
        return rawValue;
      }
    }
  }

  return null;
}

export function shouldUseSecureCookie(request?: Request): boolean {
  if (request) {
    const forwardedProto = request.headers
      .get('x-forwarded-proto')
      ?.split(',')[0]
      ?.trim()
      .toLowerCase();
    if (forwardedProto === 'https') {
      return true;
    }

    try {
      const parsed = new URL(request.url);
      if (parsed.protocol === 'https:') {
        return true;
      }
      const hostHeader = request.headers.get('x-forwarded-host') ?? request.headers.get('host');
      const hostname = (hostHeader ?? parsed.hostname).split(':')[0]?.toLowerCase();
      if (hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]') {
        return false;
      }
    } catch {
      // Fall through to NODE_ENV check
    }
  }

  return process.env.NODE_ENV === 'production';
}

export function attachAdminSessionCookie(
  response: NextResponse,
  token: string,
  request?: Request
): NextResponse {
  response.cookies.set({
    name: ADMIN_COOKIE_NAME,
    value: token,
    httpOnly: true,
    secure: shouldUseSecureCookie(request),
    sameSite: 'lax',
    path: '/',
    maxAge: ADMIN_TOKEN_TTL_SECONDS,
  });
  return response;
}

export function clearAdminSessionCookie(
  response: NextResponse,
  request?: Request
): NextResponse {
  response.cookies.set({
    name: ADMIN_COOKIE_NAME,
    value: '',
    httpOnly: true,
    secure: shouldUseSecureCookie(request),
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  });
  return response;
}

export async function verifyAdminRequest(
  request: Request,
  options?: { secret?: string }
): Promise<AuthCheckResult> {
  if (!getJwtSecretBytes(options?.secret)) {
    return { authenticated: false, reason: 'misconfigured' };
  }

  const token = extractAdminToken(request);
  if (!token) {
    return { authenticated: false, reason: 'missing_token' };
  }

  const payload = await verifyAdminToken(token, options);
  if (!payload) {
    return { authenticated: false, reason: 'invalid_token' };
  }

  return { authenticated: true, payload };
}

function getExpectedOrigins(request: Request): Set<string> {
  const allowed = new Set<string>();

  const forwardedHost = request.headers
    .get('x-forwarded-host')
    ?.split(',')[0]
    ?.trim();
  const hostHeader = request.headers.get('host')?.trim();
  const forwardedProto = request.headers
    .get('x-forwarded-proto')
    ?.split(',')[0]
    ?.trim()
    .toLowerCase();

  let urlOrigin: string | null = null;
  let urlProto = 'http';
  let urlHost = '';

  try {
    const parsed = new URL(request.url);
    urlOrigin = parsed.origin.toLowerCase();
    urlProto = parsed.protocol.replace(':', '').toLowerCase();
    urlHost = parsed.host.toLowerCase();
  } catch {
    // Ignore malformed request.url and rely on headers
  }

  const effectiveProto =
    forwardedProto === 'https' || forwardedProto === 'http' ? forwardedProto : urlProto;
  const effectiveHost = (forwardedHost || hostHeader || urlHost).toLowerCase();

  if (effectiveHost && (effectiveProto === 'http' || effectiveProto === 'https')) {
    allowed.add(`${effectiveProto}://${effectiveHost}`);
  }

  if (urlOrigin && !forwardedHost && !forwardedProto) {
    allowed.add(urlOrigin);
  }

  const configuredSiteUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (configuredSiteUrl) {
    try {
      const parsedSite = new URL(configuredSiteUrl);
      if (parsedSite.protocol === 'http:' || parsedSite.protocol === 'https:') {
        allowed.add(parsedSite.origin.toLowerCase());
      }
    } catch {
      // Ignore invalid NEXT_PUBLIC_SITE_URL
    }
  }

  return allowed;
}

/**
 * Validates that mutating requests originate from the same origin (CSRF protection).
 * Checks the `Origin` header first, falling back to `Referer` if `Origin` is absent.
 */
export function verifyCsrfOrigin(request: Request): CsrfCheckResult {
  const expectedOrigins = getExpectedOrigins(request);
  if (expectedOrigins.size === 0) {
    return { ok: false, reason: 'Unable to determine expected request origin.' };
  }

  const originHeader = request.headers.get('origin')?.trim();
  if (originHeader) {
    if (originHeader.toLowerCase() === 'null') {
      return { ok: false, reason: 'Null Origin header is not permitted.' };
    }

    try {
      const parsedOrigin = new URL(originHeader);
      if (parsedOrigin.protocol !== 'http:' && parsedOrigin.protocol !== 'https:') {
        return { ok: false, reason: 'Unsupported Origin protocol.' };
      }
      if (expectedOrigins.has(parsedOrigin.origin.toLowerCase())) {
        return { ok: true };
      }
      return { ok: false, reason: 'Origin header does not match target host.' };
    } catch {
      return { ok: false, reason: 'Malformed Origin header.' };
    }
  }

  const refererHeader = request.headers.get('referer')?.trim();
  if (refererHeader) {
    try {
      const parsedReferer = new URL(refererHeader);
      if (parsedReferer.protocol !== 'http:' && parsedReferer.protocol !== 'https:') {
        return { ok: false, reason: 'Unsupported Referer protocol.' };
      }
      if (expectedOrigins.has(parsedReferer.origin.toLowerCase())) {
        return { ok: true };
      }
      return { ok: false, reason: 'Referer origin does not match target host.' };
    } catch {
      return { ok: false, reason: 'Malformed Referer header.' };
    }
  }

  return { ok: false, reason: 'Missing Origin or Referer header.' };
}

/**
 * Route guard for read-only admin endpoints (e.g. `GET /api/admin/index`).
 */
export async function requireAdminAuth(request: Request): Promise<GuardResult> {
  const auth = await verifyAdminRequest(request);
  if (!auth.authenticated) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Unauthorized' },
        { status: 401, headers: NO_STORE_HEADERS }
      ),
    };
  }

  return { ok: true, payload: auth.payload };
}

/**
 * Route guard for all mutating admin endpoints (`POST`/`PUT`/`PATCH`/`DELETE`).
 * Checks JWT authentication first (returns 401), then enforces CSRF Origin check (returns 403).
 */
export async function requireAdminAndCsrf(request: Request): Promise<GuardResult> {
  const auth = await requireAdminAuth(request);
  if (!auth.ok) {
    return auth;
  }

  const csrf = verifyCsrfOrigin(request);
  if (!csrf.ok) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Forbidden: CSRF origin check failed', reason: csrf.reason },
        { status: 403, headers: NO_STORE_HEADERS }
      ),
    };
  }

  return auth;
}
