import { afterEach, describe, expect, it, vi } from 'vitest';
import { ADMIN_COOKIE_NAME, signAdminToken } from '@/lib/auth';
import {
  ScraperError,
  assertSafeTargetUrl,
  calculateChineseRatio,
  detectContentLanguage,
  fetchWithSsrfProtection,
  isBlockedIpAddress,
  parseAndValidateUrl,
  scrapeUrl,
  stripCodeAndUrls,
  type DnsLookupFn,
  type FetchLike,
} from '@/lib/scraper';
import {
  MAX_UPLOAD_BYTES,
  UploadError,
  detectImageMagicBytes,
  isR2UploadConfigured,
  uploadImageToR2,
  validateImageUpload,
} from '@/lib/upload';
import { POST as scrapePost } from '@/app/api/scrape/route';
import { POST as uploadPost } from '@/app/api/upload/route';

// Minimal valid image header fixtures
const PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
]);
const JPEG_BYTES = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
]);
const GIF87A_BYTES = new Uint8Array([
  0x47, 0x49, 0x46, 0x38, 0x37, 0x61, 0x01, 0x00, 0x01, 0x00,
]);
const GIF89A_BYTES = new Uint8Array([
  0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x01, 0x00, 0x01, 0x00,
]);
const WEBP_BYTES = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56,
  0x50, 0x38, 0x20,
]);

const TEST_JWT_SECRET = 'unit-test-jwt-secret-at-least-32-chars-long!!';

const originalEnvSnapshot = {
  JWT_SECRET: process.env.JWT_SECRET,
  R2_ENDPOINT: process.env.R2_ENDPOINT,
  R2_ACCESS_KEY_ID: process.env.R2_ACCESS_KEY_ID,
  R2_SECRET_ACCESS_KEY: process.env.R2_SECRET_ACCESS_KEY,
  R2_BUCKET_NAME: process.env.R2_BUCKET_NAME,
  NEXT_PUBLIC_R2_BASE_URL: process.env.NEXT_PUBLIC_R2_BASE_URL,
};

function restoreEnv(): void {
  for (const [key, value] of Object.entries(originalEnvSnapshot)) {
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
}

afterEach(() => {
  restoreEnv();
  vi.restoreAllMocks();
});

describe('SSRF IP & URL defenses', () => {
  it('blocks private, loopback, link-local, CGNAT, multicast, and reserved IPv4 addresses', () => {
    const blockedIpv4 = [
      '0.0.0.0',
      '0.255.255.255',
      '10.0.0.1',
      '10.255.255.254',
      '100.64.0.1',
      '100.127.255.254',
      '127.0.0.1',
      '127.255.255.254',
      '169.254.169.254',
      '172.16.0.1',
      '172.31.255.254',
      '192.0.0.1',
      '192.0.2.10',
      '192.168.0.1',
      '192.168.255.254',
      '198.18.0.1',
      '198.51.100.5',
      '203.0.113.9',
      '224.0.0.1',
      '239.255.255.255',
      '240.0.0.1',
      '255.255.255.255',
    ];

    for (const ip of blockedIpv4) {
      expect(isBlockedIpAddress(ip), `expected ${ip} to be blocked`).toBe(true);
    }
  });

  it('allows public routable IPv4 addresses', () => {
    const publicIpv4 = [
      '1.1.1.1',
      '8.8.8.8',
      '93.184.216.34',
      '100.63.255.255',
      '100.128.0.1',
      '172.15.255.255',
      '172.32.0.1',
      '192.167.1.1',
    ];

    for (const ip of publicIpv4) {
      expect(isBlockedIpAddress(ip), `expected ${ip} to be allowed`).toBe(
        false
      );
    }
  });

  it('blocks private, loopback, ULA, link-local, multicast, and IPv4-mapped private IPv6 addresses', () => {
    const blockedIpv6 = [
      '::',
      '::1',
      '[::1]',
      'fc00::1',
      'fd12:3456:789a::1',
      'fe80::1',
      'fe80::1%en0',
      'fec0::1',
      'ff02::1',
      '::ffff:127.0.0.1',
      '::ffff:7f00:1',
      '0:0:0:0:0:ffff:7f00:0001',
      '::ffff:10.0.0.5',
      '::ffff:169.254.169.254',
      '::ffff:192.168.1.10',
      '::127.0.0.1',
      '64:ff9b::127.0.0.1',
      '2001:db8::1',
      '2002:7f00:0001::1',
      'not-an-ip',
      '',
    ];

    for (const ip of blockedIpv6) {
      expect(isBlockedIpAddress(ip), `expected ${ip} to be blocked`).toBe(true);
    }
  });

  it('allows public routable IPv6 and IPv4-mapped public IPv6 addresses', () => {
    expect(isBlockedIpAddress('2606:4700:4700::1111')).toBe(false);
    expect(isBlockedIpAddress('2001:4860:4860::8888')).toBe(false);
    expect(isBlockedIpAddress('::ffff:93.184.216.34')).toBe(false);
  });

  it('enforces http/https protocol only and rejects localhost / obfuscated local IPs', () => {
    const disallowed = [
      'file:///etc/passwd',
      'ftp://example.com/file.txt',
      'javascript:alert(1)',
      'gopher://127.0.0.1:6379/_INFO',
      'http://localhost:3000/api/health',
      'http://sub.localhost/secret',
      'http://metadata.google.internal/computeMetadata/v1/',
      'http://127.0.0.1/admin',
      'http://2130706433/', // decimal 127.0.0.1
      'http://0177.0.0.1/', // octal 127.0.0.1
      'http://[::1]/',
      'http://[::ffff:127.0.0.1]/',
      'https://user:pass@example.com/article',
    ];

    for (const badUrl of disallowed) {
      expect(() => parseAndValidateUrl(badUrl), `should reject ${badUrl}`).toThrow(
        ScraperError
      );
    }
  });

  it('blocks DNS responses containing any private or IPv4-mapped loopback record', async () => {
    const evilLookup: DnsLookupFn = async () => [
      { address: '93.184.216.34', family: 4 },
      { address: '::ffff:127.0.0.1', family: 6 },
    ];

    await expect(
      assertSafeTargetUrl('https://rebind.example.com/post', evilLookup)
    ).rejects.toMatchObject({ code: 'SSRF_BLOCKED' });

    const safeLookup: DnsLookupFn = async () => [
      { address: '93.184.216.34', family: 4 },
      { address: '2606:4700:4700::1111', family: 6 },
    ];

    const validated = await assertSafeTargetUrl(
      'https://example.com/post',
      safeLookup
    );
    expect(validated.hostname).toBe('example.com');
  });
});

describe('SSRF-safe fetch: redirects, size cap, and timeout', () => {
  const publicLookup: DnsLookupFn = async (hostname) => {
    if (hostname === 'evil-internal.example') {
      return [{ address: '10.0.0.42', family: 4 }];
    }
    return [{ address: '93.184.216.34', family: 4 }];
  };

  it('validates every redirect hop target against SSRF rules before fetching it', async () => {
    const calledUrls: string[] = [];
    const mockFetch: FetchLike = async (input) => {
      const url = String(input);
      calledUrls.push(url);
      if (url === 'https://public.example/start') {
        return new Response(null, {
          status: 302,
          headers: { location: 'http://169.254.169.254/latest/meta-data/' },
        });
      }
      return new Response('should never be reached', { status: 200 });
    };

    await expect(
      fetchWithSsrfProtection('https://public.example/start', {
        fetchFn: mockFetch,
        lookupFn: publicLookup,
      })
    ).rejects.toMatchObject({ code: 'SSRF_BLOCKED' });

    expect(calledUrls).toEqual(['https://public.example/start']);

    // Also verify redirect to a hostname whose DNS resolves to a private IP is blocked.
    const dnsRedirectFetch: FetchLike = async (input) => {
      const url = String(input);
      if (url === 'https://public.example/jump') {
        return new Response(null, {
          status: 301,
          headers: { location: 'https://evil-internal.example/secret' },
        });
      }
      throw new Error('Should not have fetched private redirect target');
    };

    await expect(
      fetchWithSsrfProtection('https://public.example/jump', {
        fetchFn: dnsRedirectFetch,
        lookupFn: publicLookup,
      })
    ).rejects.toMatchObject({ code: 'SSRF_BLOCKED' });
  });

  it('allows up to 3 redirects and rejects a 4th redirect hop', async () => {
    const makeRedirectFetch = (hops: number): FetchLike => {
      return async (input) => {
        const url = new URL(String(input));
        const step = Number(url.searchParams.get('step') ?? '0');
        if (step < hops) {
          return new Response(null, {
            status: 302,
            headers: { location: `/page?step=${step + 1}` },
          });
        }
        return new Response('Final OK', {
          status: 200,
          headers: { 'content-type': 'text/plain' },
        });
      };
    };

    const okResult = await fetchWithSsrfProtection(
      'https://example.com/page?step=0',
      {
        fetchFn: makeRedirectFetch(3),
        lookupFn: publicLookup,
      }
    );
    expect(okResult.text).toBe('Final OK');
    expect(okResult.finalUrl).toBe('https://example.com/page?step=3');

    await expect(
      fetchWithSsrfProtection('https://example.com/page?step=0', {
        fetchFn: makeRedirectFetch(4),
        lookupFn: publicLookup,
      })
    ).rejects.toMatchObject({ code: 'TOO_MANY_REDIRECTS' });
  });

  it('aborts streaming when response exceeds max byte limit', async () => {
    let chunksPulled = 0;
    const streamingFetch: FetchLike = async () => {
      const stream = new ReadableStream<Uint8Array>({
        pull(controller) {
          chunksPulled += 1;
          controller.enqueue(new Uint8Array(64 * 1024)); // 64 KB per chunk
        },
      });
      return new Response(stream, {
        status: 200,
        headers: { 'content-type': 'text/html' },
      });
    };

    await expect(
      fetchWithSsrfProtection('https://example.com/huge', {
        fetchFn: streamingFetch,
        lookupFn: publicLookup,
        maxBytes: 128 * 1024, // 128 KB test cap
      })
    ).rejects.toMatchObject({ code: 'RESPONSE_TOO_LARGE', statusCode: 413 });

    // Stream must abort immediately once exceeding 128 KB (at 3 chunks = 192 KB)
    expect(chunksPulled).toBeLessThanOrEqual(4);
  });

  it('enforces timeout via AbortController', async () => {
    const hangingFetch: FetchLike = async (_input, init) => {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const abortErr = new Error('The operation was aborted');
          abortErr.name = 'AbortError';
          reject(abortErr);
        });
      });
    };

    await expect(
      fetchWithSsrfProtection('https://example.com/slow', {
        fetchFn: hangingFetch,
        lookupFn: publicLookup,
        timeoutMs: 40,
      })
    ).rejects.toMatchObject({ code: 'TIMEOUT', statusCode: 504 });
  });
});

describe('scrapeUrl primary Jina channel and Readability fallback', () => {
  const publicLookup: DnsLookupFn = async () => [
    { address: '93.184.216.34', family: 4 },
  ];

  it('uses Jina Reader first and forwards optional JINA_API_KEY', async () => {
    let receivedAuthHeader: string | null = null;
    let requestedUrl = '';

    const mockFetch: FetchLike = async (input, init) => {
      requestedUrl = String(input);
      const headers = new Headers(init?.headers);
      receivedAuthHeader = headers.get('authorization');

      return new Response(
        JSON.stringify({
          data: {
            title: 'Voyager Golden Record',
            description: 'A message to interstellar space.',
            url: 'https://www.nasa.gov/voyager',
            content:
              'Voyager 1 is now operating in interstellar space beyond the heliopause.',
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    };

    const result = await scrapeUrl('https://www.nasa.gov/voyager', {
      fetchFn: mockFetch,
      lookupFn: publicLookup,
      jinaApiKey: 'test-jina-token',
    });

    expect(requestedUrl).toBe('https://r.jina.ai/https://www.nasa.gov/voyager');
    expect(receivedAuthHeader).toBe('Bearer test-jina-token');
    expect(result.method).toBe('jina');
    expect(result.language).toBe('en');
    expect(result.title).toBe('Voyager Golden Record');
    expect(result.source_name).toBe('nasa.gov');
  });

  it('falls back to SSRF-protected direct fetch + Readability + Turndown when Jina fails', async () => {
    const mockFetch: FetchLike = async (input) => {
      const url = String(input);
      if (url.startsWith('https://r.jina.ai/')) {
        return new Response('Rate limited', { status: 429 });
      }
      return new Response(
        `<!doctype html>
        <html lang="zh">
          <head><title>深空观测日志</title></head>
          <body>
            <article>
              <h1>深空观测日志</h1>
              <p>今晚大气视宁度极佳，通过折射望远镜清晰记录了猎户座大星云核心区域的气体尘埃结构与四合星群。</p>
              <p>在长时间曝光堆栈后，暗弱的发射星云外围细节也得以完整呈现，适合归档至宇宙纪实录。</p>
            </article>
          </body>
        </html>`,
        { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } }
      );
    };

    const result = await scrapeUrl('https://astro.example.org/m42', {
      fetchFn: mockFetch,
      lookupFn: publicLookup,
    });

    expect(result.method).toBe('readability');
    expect(result.language).toBe('zh');
    expect(result.title).toContain('深空观测日志');
    expect(result.content).toContain('猎户座大星云');
    expect(result.source_name).toBe('astro.example.org');
  });
});

describe('Language detection (code & URL stripping + <10% threshold)', () => {
  it('strips fenced code blocks, inline code, and URLs before calculating ratio', () => {
    const sample = [
      '```ts',
      'const comment = "这是一大段在代码块里面的中文注释不应该被计入语种判断比例";',
      '```',
      '~~~python',
      '# 另一段中文代码注释',
      '~~~',
      'Read `中文内联代码` at https://example.com/中文路径/article and [English Link](https://zh.wikipedia.org/wiki/银河系).',
      'This article explains orbital mechanics and logarithmic depth buffers in WebGL.',
    ].join('\n');

    const stripped = stripCodeAndUrls(sample);
    expect(stripped).not.toContain('代码块里面');
    expect(stripped).not.toContain('中文内联代码');
    expect(stripped).not.toContain('https://');
    expect(detectContentLanguage(sample)).toBe('en');
  });

  it('classifies Chinese prose with large English code blocks as zh', () => {
    const chineseTechPost = [
      '# 着色器深度缓冲说明',
      '本文介绍如何在自定义着色器中启用对数深度缓冲。',
      '```glsl',
      'uniform mat4 modelViewMatrix;',
      'uniform mat4 projectionMatrix;',
      'varying vec3 vWorldPosition;',
      'void main() {',
      '  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);',
      '  gl_Position = projectionMatrix * mvPosition;',
      '}',
      '```',
    ].join('\n');

    expect(detectContentLanguage(chineseTechPost)).toBe('zh');
  });

  it('enforces the exact < 10% Chinese character ratio boundary', () => {
    const ninePercent = `${'中'.repeat(9)}${'a'.repeat(91)}`;
    const tenPercent = `${'中'.repeat(10)}${'a'.repeat(90)}`;

    expect(calculateChineseRatio(ninePercent)).toBeCloseTo(0.09, 5);
    expect(detectContentLanguage(ninePercent)).toBe('en');

    expect(calculateChineseRatio(tenPercent)).toBeCloseTo(0.1, 5);
    expect(detectContentLanguage(tenPercent)).toBe('zh');
  });

  it('defaults to zh when no letters remain after stripping code and URLs', () => {
    expect(detectContentLanguage('```js\nconsole.log(1)\n```\nhttps://a.com')).toBe(
      'zh'
    );
  });
});

describe('Magic Bytes image validation and R2 upload', () => {
  it('accepts valid PNG, JPEG, WebP, GIF87a, and GIF89a headers', () => {
    expect(detectImageMagicBytes(PNG_BYTES)).toEqual({
      mimeType: 'image/png',
      extension: 'png',
    });
    expect(detectImageMagicBytes(JPEG_BYTES)).toEqual({
      mimeType: 'image/jpeg',
      extension: 'jpg',
    });
    expect(detectImageMagicBytes(WEBP_BYTES)).toEqual({
      mimeType: 'image/webp',
      extension: 'webp',
    });
    expect(detectImageMagicBytes(GIF87A_BYTES)).toEqual({
      mimeType: 'image/gif',
      extension: 'gif',
    });
    expect(detectImageMagicBytes(GIF89A_BYTES)).toEqual({
      mimeType: 'image/gif',
      extension: 'gif',
    });

    expect(
      validateImageUpload(PNG_BYTES, {
        filename: 'nebula.png',
        claimedMimeType: 'image/png',
      })
    ).toEqual({ mimeType: 'image/png', extension: 'png' });
  });

  it('strictly rejects SVG, HTML, plain text, polyglots, spoofed metadata, and oversized files', () => {
    const svgBytes = new TextEncoder().encode(
      '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'
    );
    const xmlSvgBytes = new TextEncoder().encode(
      '<?xml version="1.0"?><svg></svg>'
    );
    const htmlBytes = new TextEncoder().encode(
      '<!DOCTYPE html><html><body>hi</body></html>'
    );
    const textBytes = new TextEncoder().encode('just plain text');

    expect(detectImageMagicBytes(svgBytes)).toBeNull();
    expect(detectImageMagicBytes(xmlSvgBytes)).toBeNull();
    expect(detectImageMagicBytes(htmlBytes)).toBeNull();
    expect(detectImageMagicBytes(textBytes)).toBeNull();

    expect(() =>
      validateImageUpload(svgBytes, {
        filename: 'icon.svg',
        claimedMimeType: 'image/svg+xml',
      })
    ).toThrowError(UploadError);

    // GIF/HTML XSS polyglot
    const polyglotGif = new TextEncoder().encode(
      'GIF89a<script>alert(1)</script>'
    );
    expect(() => validateImageUpload(polyglotGif)).toThrowError(
      expect.objectContaining({ code: 'POLYGLOT_DETECTED', statusCode: 400 })
    );

    // Mismatched MIME / extension spoofing
    expect(() =>
      validateImageUpload(PNG_BYTES, {
        filename: 'fake.jpg',
        claimedMimeType: 'image/png',
      })
    ).toThrowError(
      expect.objectContaining({ code: 'MISMATCHED_METADATA', statusCode: 400 })
    );

    expect(() =>
      validateImageUpload(PNG_BYTES, {
        filename: 'payload.svg.png',
        claimedMimeType: 'image/png',
      })
    ).toThrowError(
      expect.objectContaining({ code: 'MISMATCHED_METADATA', statusCode: 400 })
    );

    expect(() =>
      validateImageUpload(JPEG_BYTES, {
        filename: 'photo.jpg',
        claimedMimeType: 'image/svg+xml',
      })
    ).toThrowError(
      expect.objectContaining({ code: 'MISMATCHED_METADATA', statusCode: 400 })
    );

    // Empty and oversized (> 5 MB)
    expect(() => validateImageUpload(new Uint8Array(0))).toThrowError(
      expect.objectContaining({ code: 'EMPTY_FILE', statusCode: 400 })
    );

    const oversized = new Uint8Array(MAX_UPLOAD_BYTES + 1);
    oversized.set(PNG_BYTES, 0);
    expect(() => validateImageUpload(oversized)).toThrowError(
      expect.objectContaining({ code: 'FILE_TOO_LARGE', statusCode: 413 })
    );
  });

  it('throws 501 NOT_CONFIGURED when R2 env vars are absent and uploads cleanly when configured', async () => {
    expect(isR2UploadConfigured({})).toBe(false);

    await expect(
      uploadImageToR2(PNG_BYTES, { env: {} })
    ).rejects.toMatchObject({ code: 'NOT_CONFIGURED', statusCode: 501 });

    const uploaded: Array<{ key: string; contentType: string; bucket: string }> =
      [];

    const result = await uploadImageToR2(WEBP_BYTES, {
      filename: 'galaxy.webp',
      claimedMimeType: 'image/webp',
      now: new Date('2026-05-12T00:00:00Z'),
      objectId: 'fixed-uuid-1234',
      env: {
        R2_ENDPOINT: 'https://account-id.r2.cloudflarestorage.com',
        R2_ACCESS_KEY_ID: 'key-id',
        R2_SECRET_ACCESS_KEY: 'secret-key',
        R2_BUCKET_NAME: 'cosmographia-assets',
        NEXT_PUBLIC_R2_BASE_URL: 'https://assets.cosmographia.space/',
      },
      putObjectFn: async (_config, params) => {
        uploaded.push({
          key: params.key,
          contentType: params.contentType,
          bucket: params.bucket,
        });
      },
    });

    expect(uploaded).toEqual([
      {
        key: 'uploads/2026/05/fixed-uuid-1234.webp',
        contentType: 'image/webp',
        bucket: 'cosmographia-assets',
      },
    ]);
    expect(result).toEqual({
      url: 'https://assets.cosmographia.space/uploads/2026/05/fixed-uuid-1234.webp',
      key: 'uploads/2026/05/fixed-uuid-1234.webp',
      mime_type: 'image/webp',
      size_bytes: WEBP_BYTES.byteLength,
    });
  });
});

describe('API route guards (/api/scrape and /api/upload)', () => {
  it('enforces JWT auth and CSRF Origin on both routes and returns 501 on /api/upload when R2 is unconfigured', async () => {
    process.env.JWT_SECRET = TEST_JWT_SECRET;
    delete process.env.R2_ENDPOINT;
    delete process.env.R2_ACCESS_KEY_ID;
    delete process.env.R2_SECRET_ACCESS_KEY;
    delete process.env.R2_BUCKET_NAME;

    // 1. Unauthenticated requests -> 401
    const unauthScrape = await scrapePost(
      new Request('http://localhost:3000/api/scrape', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:3000',
        },
        body: JSON.stringify({ url: 'https://example.com' }),
      })
    );
    expect(unauthScrape.status).toBe(401);

    const unauthUpload = await uploadPost(
      new Request('http://localhost:3000/api/upload', {
        method: 'POST',
        headers: { origin: 'http://localhost:3000' },
      })
    );
    expect(unauthUpload.status).toBe(401);

    // Sign valid admin cookie
    const token = await signAdminToken({ secret: TEST_JWT_SECRET });
    const cookieHeader = `${ADMIN_COOKIE_NAME}=${token}`;

    // 2. Cross-origin CSRF attempt -> 403
    const csrfBlocked = await scrapePost(
      new Request('http://localhost:3000/api/scrape', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'https://evil.attacker.example',
          cookie: cookieHeader,
        },
        body: JSON.stringify({ url: 'https://example.com' }),
      })
    );
    expect(csrfBlocked.status).toBe(403);

    // 3. Authenticated + valid Origin on /api/scrape with invalid protocol -> 400 with Zod v4 issues
    const badProtocolRes = await scrapePost(
      new Request('http://localhost:3000/api/scrape', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:3000',
          cookie: cookieHeader,
        },
        body: JSON.stringify({ url: 'file:///etc/passwd' }),
      })
    );
    expect(badProtocolRes.status).toBe(400);
    const badProtocolBody = (await badProtocolRes.json()) as {
      code: string;
      issues: Array<{ path: string; message: string }>;
    };
    expect(badProtocolBody.code).toBe('VALIDATION_ERROR');
    expect(badProtocolBody.issues.length).toBeGreaterThan(0);

    // 4. Authenticated + valid Origin on /api/upload with unset R2 env -> 501
    const unconfiguredUploadRes = await uploadPost(
      new Request('http://localhost:3000/api/upload', {
        method: 'POST',
        headers: {
          origin: 'http://localhost:3000',
          cookie: cookieHeader,
        },
      })
    );
    expect(unconfiguredUploadRes.status).toBe(501);
    const unconfiguredBody = (await unconfiguredUploadRes.json()) as {
      code: string;
    };
    expect(unconfiguredBody.code).toBe('NOT_CONFIGURED');
  });
});
