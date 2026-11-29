import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NextResponse } from 'next/server';
import {
  ADMIN_COOKIE_NAME,
  LOGIN_BASE_BACKOFF_MS,
  LOGIN_MAX_BACKOFF_MS,
  LOGIN_MAX_FREE_FAILURES,
  LOGIN_WINDOW_RESET_MS,
  attachAdminSessionCookie,
  checkLoginRateLimit,
  clearAdminSessionCookie,
  clearLoginFailures,
  extractAdminToken,
  getClientIp,
  recordLoginFailure,
  requireAdminAndCsrf,
  requireAdminAuth,
  resetAllLoginRateLimits,
  shouldUseSecureCookie,
  signAdminToken,
  verifyAdminRequest,
  verifyAdminSecret,
  verifyAdminToken,
  verifyCsrfOrigin,
} from '@/lib/auth';
import { normalizePgConnectionString } from '@/lib/prisma';
import {
  contentsQuerySchema,
  createContentSchema,
  filterContentsForPublic,
  formatZodError,
  generateSlug,
  isVisibleInPublicIndex,
  loginRequestSchema,
  sanitizeContentForPublic,
  updateContentSchema,
} from '@/lib/validation';
import type { CosmicContent } from '@/types/cosmic';

const TEST_ADMIN_SECRET = 'commander-super-secret-key-at-least-24-chars';
const TEST_JWT_SECRET = 'independent-jwt-signing-secret-at-least-32-chars!!';

function makeSampleContent(overrides: Partial<CosmicContent> = {}): CosmicContent {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    slug: 'sample-entry',
    celestial_id: 'earth',
    parent_id: null,
    type: 'article',
    subtype: null,
    status: 'published',
    visibility: 'public_full',
    language: 'zh',
    title: 'Sample Cosmic Entry',
    summary: 'Concise public summary.',
    content_zh: '# Full Chinese Body\n\nSecret full markdown content.',
    content_en: '# Full English Body\n\nFull English original text.',
    source_url: 'https://example.com/post',
    source_name: 'Example',
    favicon_url: 'https://example.com/favicon.ico',
    tags: ['space', 'astro'],
    pinned: false,
    sort_order: 10,
    fetched_at: null,
    deleted_at: null,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('Prisma PostgreSQL URL normalization', () => {
  it('adds uselibpqcompat=true when sslmode=require is bare', () => {
    const raw =
      'postgresql://user:pass@aws-0-us-west-1.pooler.supabase.com:6543/postgres?pgbouncer=true&sslmode=require';
    const normalized = normalizePgConnectionString(raw);
    const parsed = new URL(normalized);
    expect(parsed.searchParams.get('sslmode')).toBe('require');
    expect(parsed.searchParams.get('uselibpqcompat')).toBe('true');
  });

  it('preserves URLs that already set uselibpqcompat or sslrootcert or disable ssl', () => {
    const alreadyCompat =
      'postgresql://user:pass@host:5432/db?uselibpqcompat=false&sslmode=require';
    expect(normalizePgConnectionString(alreadyCompat)).toBe(alreadyCompat);

    const withRootCert =
      'postgresql://user:pass@host:5432/db?sslmode=require&sslrootcert=/certs/ca.crt';
    expect(normalizePgConnectionString(withRootCert)).toBe(withRootCert);

    const localNoSsl = 'postgresql://postgres:postgres@localhost:5432/cosmographia_db';
    expect(normalizePgConnectionString(localNoSsl)).toBe(localNoSsl);
  });
});

describe('Admin authentication & rate limiting', () => {
  const originalJwtSecret = process.env.JWT_SECRET;
  const originalAdminSecret = process.env.ADMIN_SECRET_KEY;

  beforeEach(() => {
    resetAllLoginRateLimits();
    process.env.ADMIN_SECRET_KEY = TEST_ADMIN_SECRET;
    process.env.JWT_SECRET = TEST_JWT_SECRET;
  });

  afterEach(() => {
    resetAllLoginRateLimits();
    if (originalJwtSecret === undefined) {
      delete process.env.JWT_SECRET;
    } else {
      process.env.JWT_SECRET = originalJwtSecret;
    }
    if (originalAdminSecret === undefined) {
      delete process.env.ADMIN_SECRET_KEY;
    } else {
      process.env.ADMIN_SECRET_KEY = originalAdminSecret;
    }
  });

  it('verifies admin secret in constant time and handles mismatched lengths safely', () => {
    expect(verifyAdminSecret(TEST_ADMIN_SECRET, TEST_ADMIN_SECRET)).toBe(true);
    expect(verifyAdminSecret('wrong', TEST_ADMIN_SECRET)).toBe(false);
    expect(verifyAdminSecret(TEST_ADMIN_SECRET + 'x', TEST_ADMIN_SECRET)).toBe(false);
    expect(verifyAdminSecret('', TEST_ADMIN_SECRET)).toBe(false);
    expect(verifyAdminSecret(TEST_ADMIN_SECRET, '')).toBe(false);
  });

  it('enforces per-IP rate limiting with exponential backoff and reset', () => {
    const ip = '203.0.113.42';
    const otherIp = '198.51.100.7';
    let now = 1_700_000_000_000;

    expect(checkLoginRateLimit(ip, now).allowed).toBe(true);

    // First LOGIN_MAX_FREE_FAILURES attempts do not trigger lockout
    for (let i = 0; i < LOGIN_MAX_FREE_FAILURES; i += 1) {
      const rec = recordLoginFailure(ip, now);
      expect(rec.retryAfterSeconds).toBe(0);
      expect(checkLoginRateLimit(ip, now).allowed).toBe(true);
    }

    // 3rd failure triggers base backoff (2s)
    const third = recordLoginFailure(ip, now);
    expect(third.retryAfterSeconds).toBe(LOGIN_BASE_BACKOFF_MS / 1_000);
    const blocked = checkLoginRateLimit(ip, now + 500);
    expect(blocked.allowed).toBe(false);
    if (!blocked.allowed) {
      expect(blocked.retryAfterSeconds).toBeGreaterThanOrEqual(1);
    }

    // Other IP remains unaffected
    expect(checkLoginRateLimit(otherIp, now).allowed).toBe(true);

    // After backoff expires, next failure doubles the lock duration (4s, 8s, ...)
    now += LOGIN_BASE_BACKOFF_MS + 100;
    expect(checkLoginRateLimit(ip, now).allowed).toBe(true);

    const fourth = recordLoginFailure(ip, now);
    expect(fourth.retryAfterSeconds).toBe((LOGIN_BASE_BACKOFF_MS * 2) / 1_000);

    const fifth = recordLoginFailure(ip, now);
    expect(fifth.retryAfterSeconds).toBe((LOGIN_BASE_BACKOFF_MS * 4) / 1_000);

    // Many consecutive failures cap at LOGIN_MAX_BACKOFF_MS
    let capped = fifth;
    for (let i = 0; i < 15; i += 1) {
      capped = recordLoginFailure(ip, now);
    }
    expect(capped.retryAfterSeconds).toBe(LOGIN_MAX_BACKOFF_MS / 1_000);

    // Inactivity past LOGIN_WINDOW_RESET_MS clears old lock
    const afterWindow = capped.lockedUntil + LOGIN_WINDOW_RESET_MS + 1_000;
    expect(checkLoginRateLimit(ip, afterWindow).allowed).toBe(true);

    // Explicit clearLoginFailures resets immediately
    recordLoginFailure(ip, afterWindow);
    recordLoginFailure(ip, afterWindow);
    recordLoginFailure(ip, afterWindow);
    expect(checkLoginRateLimit(ip, afterWindow).allowed).toBe(false);
    clearLoginFailures(ip);
    expect(checkLoginRateLimit(ip, afterWindow).allowed).toBe(true);
  });

  it('extracts client IP from proxy headers accurately', () => {
    const cfReq = new Request('https://cosmographia.app/api/auth/login', {
      headers: {
        'cf-connecting-ip': '198.51.100.10',
        'x-forwarded-for': '203.0.113.1, 10.0.0.1',
      },
    });
    expect(getClientIp(cfReq)).toBe('198.51.100.10');

    const xffReq = new Request('https://cosmographia.app/api/auth/login', {
      headers: {
        'x-forwarded-for': '203.0.113.99, 10.0.0.1',
      },
    });
    expect(getClientIp(xffReq)).toBe('203.0.113.99');
  });

  it('signs and verifies JWT with independent JWT_SECRET and rejects invalid tokens', async () => {
    const token = await signAdminToken({ secret: TEST_JWT_SECRET, ttlSeconds: 3600 });
    expect(token.split('.')).toHaveLength(3);

    const payload = await verifyAdminToken(token, { secret: TEST_JWT_SECRET });
    expect(payload).not.toBeNull();
    expect(payload?.role).toBe('admin');

    // Token must NOT verify against ADMIN_SECRET_KEY or another secret
    expect(await verifyAdminToken(token, { secret: TEST_ADMIN_SECRET })).toBeNull();
    expect(await verifyAdminToken(`${token}tampered`, { secret: TEST_JWT_SECRET })).toBeNull();
    expect(await verifyAdminToken('not.a.jwt', { secret: TEST_JWT_SECRET })).toBeNull();
  });

  it('sets HttpOnly SameSite=Lax cookie with Secure on HTTPS requests', async () => {
    const token = await signAdminToken();
    const httpsReq = new Request('https://cosmographia.app/api/auth/login', {
      method: 'POST',
    });
    expect(shouldUseSecureCookie(httpsReq)).toBe(true);

    const response = attachAdminSessionCookie(
      NextResponse.json({ authenticated: true }),
      token,
      httpsReq
    );
    const setCookie = response.headers.get('set-cookie') ?? '';
    expect(setCookie).toContain(`${ADMIN_COOKIE_NAME}=`);
    expect(setCookie.toLowerCase()).toContain('httponly');
    expect(setCookie.toLowerCase()).toContain('samesite=lax');
    expect(setCookie.toLowerCase()).toContain('secure');

    const cleared = clearAdminSessionCookie(
      NextResponse.json({ authenticated: false }),
      httpsReq
    );
    const clearHeader = cleared.headers.get('set-cookie') ?? '';
    expect(clearHeader).toContain(`${ADMIN_COOKIE_NAME}=;`);
    expect(clearHeader).toContain('Max-Age=0');
  });

  it('extracts and authenticates admin JWT from request Cookie header', async () => {
    const token = await signAdminToken();
    const req = new Request('https://cosmographia.app/api/admin/index', {
      headers: {
        cookie: `foo=bar; ${ADMIN_COOKIE_NAME}=${encodeURIComponent(token)}; theme=dark`,
      },
    });

    expect(extractAdminToken(req)).toBe(token);
    const result = await verifyAdminRequest(req);
    expect(result.authenticated).toBe(true);

    const unauthReq = new Request('https://cosmographia.app/api/admin/index');
    const unauth = await verifyAdminRequest(unauthReq);
    expect(unauth.authenticated).toBe(false);
    if (!unauth.authenticated) {
      expect(unauth.reason).toBe('missing_token');
    }
  });

  it('validates CSRF Origin and Referer headers strictly', () => {
    const sameOriginReq = new Request('https://cosmographia.app/api/contents', {
      method: 'POST',
      headers: {
        host: 'cosmographia.app',
        origin: 'https://cosmographia.app',
      },
    });
    expect(verifyCsrfOrigin(sameOriginReq)).toEqual({ ok: true });

    const proxyOriginReq = new Request('http://127.0.0.1:3000/api/contents', {
      method: 'POST',
      headers: {
        'x-forwarded-host': 'astro.example.com',
        'x-forwarded-proto': 'https',
        origin: 'https://astro.example.com',
      },
    });
    expect(verifyCsrfOrigin(proxyOriginReq)).toEqual({ ok: true });

    const refererFallbackReq = new Request('http://localhost:3000/api/contents', {
      method: 'POST',
      headers: {
        host: 'localhost:3000',
        referer: 'http://localhost:3000/admin?tab=editor',
      },
    });
    expect(verifyCsrfOrigin(refererFallbackReq)).toEqual({ ok: true });

    const crossOriginReq = new Request('https://cosmographia.app/api/contents', {
      method: 'POST',
      headers: {
        host: 'cosmographia.app',
        origin: 'https://evil.example.net',
      },
    });
    expect(verifyCsrfOrigin(crossOriginReq).ok).toBe(false);

    const nullOriginReq = new Request('https://cosmographia.app/api/contents', {
      method: 'POST',
      headers: {
        host: 'cosmographia.app',
        origin: 'null',
      },
    });
    expect(verifyCsrfOrigin(nullOriginReq).ok).toBe(false);

    const missingOriginReq = new Request('https://cosmographia.app/api/contents', {
      method: 'POST',
      headers: {
        host: 'cosmographia.app',
      },
    });
    expect(verifyCsrfOrigin(missingOriginReq).ok).toBe(false);
  });

  it('enforces 401 before 403 in requireAdminAndCsrf', async () => {
    const unauthNoOrigin = new Request('https://cosmographia.app/api/contents', {
      method: 'POST',
      headers: { host: 'cosmographia.app' },
    });
    const unauthGuard = await requireAdminAndCsrf(unauthNoOrigin);
    expect(unauthGuard.ok).toBe(false);
    if (!unauthGuard.ok) {
      expect(unauthGuard.response.status).toBe(401);
    }

    const token = await signAdminToken();

    const authBadOrigin = new Request('https://cosmographia.app/api/contents', {
      method: 'POST',
      headers: {
        host: 'cosmographia.app',
        cookie: `${ADMIN_COOKIE_NAME}=${token}`,
        origin: 'https://attacker.example',
      },
    });
    const csrfGuard = await requireAdminAndCsrf(authBadOrigin);
    expect(csrfGuard.ok).toBe(false);
    if (!csrfGuard.ok) {
      expect(csrfGuard.response.status).toBe(403);
    }

    const authGoodOrigin = new Request('https://cosmographia.app/api/contents', {
      method: 'POST',
      headers: {
        host: 'cosmographia.app',
        cookie: `${ADMIN_COOKIE_NAME}=${token}`,
        origin: 'https://cosmographia.app',
      },
    });
    const okGuard = await requireAdminAndCsrf(authGoodOrigin);
    expect(okGuard.ok).toBe(true);

    const readGuard = await requireAdminAuth(authBadOrigin);
    expect(readGuard.ok).toBe(true);
  });
});

describe('Zod v4 validation schemas & public sanitization', () => {
  it('parses valid snake_case createContentSchema with defaults', () => {
    const parsed = createContentSchema.safeParse({
      slug: 'mars-rover-notes',
      celestial_id: 'mars',
      type: 'article',
      title: 'Mars Rover Field Notes',
      summary: 'Notes on Perseverance.',
      content_zh: '# 火星漫游笔记',
      tags: ['mars', 'mars', 'nasa'],
    });

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.status).toBe('draft');
      expect(parsed.data.visibility).toBe('public_full');
      expect(parsed.data.language).toBe('zh');
      expect(parsed.data.pinned).toBe(false);
      expect(parsed.data.sort_order).toBe(0);
      expect(parsed.data.tags).toEqual(['mars', 'nasa']);
    }
  });

  it('rejects invalid celestial_id, bad slug, javascript: URL, and formats error.issues', () => {
    const parsed = createContentSchema.safeParse({
      slug: 'Invalid Slug!',
      celestial_id: 'pluto_not_in_catalog',
      type: 'external',
      title: '',
      source_url: 'javascript:alert(1)',
    });

    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues.length).toBeGreaterThanOrEqual(4);
      const formatted = formatZodError(parsed.error);
      expect(formatted.error).toBe('Validation failed');
      const paths = formatted.details.map((d) => d.path);
      expect(paths).toContain('slug');
      expect(paths).toContain('celestial_id');
      expect(paths).toContain('title');
      expect(paths).toContain('source_url');
    }
  });

  it('rejects empty updateContentSchema payloads and validates query/login schemas', () => {
    expect(updateContentSchema.safeParse({}).success).toBe(false);
    expect(
      updateContentSchema.safeParse({
        status: 'published',
        visibility: 'public_summary',
      }).success
    ).toBe(true);

    const loginByKey = loginRequestSchema.safeParse({ key: 'abc' });
    expect(loginByKey.success).toBe(true);
    if (loginByKey.success) {
      expect(loginByKey.data.key).toBe('abc');
    }

    const loginEmpty = loginRequestSchema.safeParse({});
    expect(loginEmpty.success).toBe(false);

    const queryOk = contentsQuerySchema.safeParse({
      celestial_id: 'sagittarius_a',
      limit: '25',
      offset: '5',
      include_deleted: 'true',
    });
    expect(queryOk.success).toBe(true);
    if (queryOk.success) {
      expect(queryOk.data.limit).toBe(25);
      expect(queryOk.data.offset).toBe(5);
      expect(queryOk.data.include_deleted).toBe(true);
    }

    expect(
      contentsQuerySchema.safeParse({ celestial_id: 'unknown_star' }).success
    ).toBe(false);
  });

  it('generates valid slugs for both ASCII and Chinese titles', () => {
    expect(generateSlug('Hello, Cosmographia 2026!')).toBe(
      'hello-cosmographia-2026'
    );
    const zhSlug = generateSlug('宇宙纪实录：太阳系笔记');
    expect(zhSlug).toMatch(/^entry-[a-z0-9]+-[a-f0-9]{6}$/);
  });

  it('strips full body for public_summary and hides draft, admin_only, and soft-deleted items', () => {
    const publicFull = makeSampleContent({
      slug: 'full-article',
      status: 'published',
      visibility: 'public_full',
    });
    const publicSummary = makeSampleContent({
      slug: 'summary-only',
      status: 'published',
      visibility: 'public_summary',
    });
    const draftItem = makeSampleContent({
      slug: 'hidden-draft',
      status: 'draft',
      visibility: 'public_full',
    });
    const adminOnlyItem = makeSampleContent({
      slug: 'private-note',
      status: 'published',
      visibility: 'admin_only',
    });
    const deletedItem = makeSampleContent({
      slug: 'deleted-entry',
      status: 'published',
      visibility: 'public_full',
      deleted_at: '2026-01-02T00:00:00.000Z',
    });

    expect(isVisibleInPublicIndex(publicFull)).toBe(true);
    expect(isVisibleInPublicIndex(publicSummary)).toBe(true);
    expect(isVisibleInPublicIndex(draftItem)).toBe(false);
    expect(isVisibleInPublicIndex(adminOnlyItem)).toBe(false);
    expect(isVisibleInPublicIndex(deletedItem)).toBe(false);

    const sanitizedSummary = sanitizeContentForPublic(publicSummary);
    expect(sanitizedSummary).not.toBeNull();
    expect(sanitizedSummary?.summary).toBe('Concise public summary.');
    expect(sanitizedSummary?.content_zh).toBeNull();
    expect(sanitizedSummary?.content_en).toBeNull();

    const filtered = filterContentsForPublic([
      publicFull,
      publicSummary,
      draftItem,
      adminOnlyItem,
      deletedItem,
    ]);

    expect(filtered).toHaveLength(2);
    expect(filtered[0]?.slug).toBe('full-article');
    expect(filtered[0]?.content_zh).toContain('Secret full markdown');
    expect(filtered[0]?.content_en).toContain('Full English original');

    expect(filtered[1]?.slug).toBe('summary-only');
    expect(filtered[1]?.summary).toBe('Concise public summary.');
    expect(filtered[1]?.content_zh).toBeNull();
    expect(filtered[1]?.content_en).toBeNull();
  });
});
