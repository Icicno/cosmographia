import { NextResponse } from 'next/server';
import {
  NO_STORE_HEADERS,
  attachAdminSessionCookie,
  checkLoginRateLimit,
  clearLoginFailures,
  getClientIp,
  recordLoginFailure,
  signAdminToken,
  verifyAdminSecret,
} from '@/lib/auth';
import { formatZodError, loginRequestSchema } from '@/lib/validation';

export const dynamic = 'force-dynamic';

export async function POST(request: Request): Promise<NextResponse> {
  const ip = getClientIp(request);
  const rateLimit = checkLoginRateLimit(ip);

  if (!rateLimit.allowed) {
    return NextResponse.json(
      {
        error: 'Too many failed login attempts. Please wait before retrying.',
        retry_after_seconds: rateLimit.retryAfterSeconds,
      },
      {
        status: 429,
        headers: {
          ...NO_STORE_HEADERS,
          'Retry-After': String(rateLimit.retryAfterSeconds),
        },
      }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: 'Invalid JSON request body' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const parsed = loginRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(formatZodError(parsed.error), {
      status: 400,
      headers: NO_STORE_HEADERS,
    });
  }

  if (!process.env.ADMIN_SECRET_KEY?.trim() || !process.env.JWT_SECRET?.trim()) {
    return NextResponse.json(
      { error: 'Authentication service is not configured' },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }

  const valid = verifyAdminSecret(parsed.data.key);
  if (!valid) {
    const failure = recordLoginFailure(ip);
    const headers: Record<string, string> = { ...NO_STORE_HEADERS };
    if (failure.retryAfterSeconds > 0) {
      headers['Retry-After'] = String(failure.retryAfterSeconds);
    }

    return NextResponse.json(
      {
        error: 'Invalid commander key',
        retry_after_seconds: failure.retryAfterSeconds,
      },
      { status: 401, headers }
    );
  }

  clearLoginFailures(ip);
  const token = await signAdminToken();
  const response = NextResponse.json(
    { authenticated: true },
    { status: 200, headers: NO_STORE_HEADERS }
  );

  return attachAdminSessionCookie(response, token, request);
}
