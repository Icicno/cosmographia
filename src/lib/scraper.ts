import dns from 'node:dns/promises';
import net from 'node:net';
import { Readability } from '@mozilla/readability';
import { JSDOM } from 'jsdom';
import TurndownService from 'turndown';
import type { ContentLanguage, ScraperResult } from '@/types/cosmic';

export const MAX_REDIRECTS = 3;
export const MAX_RESPONSE_BYTES = 5 * 1024 * 1024; // 5 MB
export const FETCH_TIMEOUT_MS = 10_000; // 10 seconds
export const JINA_READER_BASE = 'https://r.jina.ai/';

const DEFAULT_USER_AGENT =
  'Mozilla/5.0 (compatible; CosmographiaBot/1.0; +https://cosmographia.space)';

export type ScraperErrorCode =
  | 'INVALID_URL'
  | 'SSRF_BLOCKED'
  | 'TOO_MANY_REDIRECTS'
  | 'RESPONSE_TOO_LARGE'
  | 'TIMEOUT'
  | 'UPSTREAM_ERROR'
  | 'PARSE_ERROR';

export class ScraperError extends Error {
  readonly code: ScraperErrorCode;
  readonly statusCode: number;

  constructor(code: ScraperErrorCode, message: string, statusCode = 400) {
    super(message);
    this.name = 'ScraperError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

export interface DnsAddressRecord {
  address: string;
  family: number;
}

export type DnsLookupFn = (
  hostname: string,
  options: { all: true; verbatim?: boolean }
) => Promise<DnsAddressRecord[]>;

export type FetchLike = (
  input: string | URL,
  init?: RequestInit
) => Promise<Response>;

export interface SafeFetchOptions {
  fetchFn?: FetchLike;
  lookupFn?: DnsLookupFn;
  maxRedirects?: number;
  maxBytes?: number;
  timeoutMs?: number;
}

export interface ScrapeOptions extends SafeFetchOptions {
  jinaApiKey?: string;
  skipJina?: boolean;
}

interface SafeFetchResult {
  text: string;
  finalUrl: string;
  contentType: string;
}

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata.google.internal',
  'metadata.goog',
]);

const BLOCKED_HOSTNAME_SUFFIXES = [
  '.localhost',
  '.local',
  '.internal',
  '.home.arpa',
];

const IPV4_BLOCKED_CIDRS: ReadonlyArray<readonly [number, number]> = [
  [0x00000000, 8], // 0.0.0.0/8 - "this network"
  [0x0a000000, 8], // 10.0.0.0/8 - RFC 1918 private
  [0x64400000, 10], // 100.64.0.0/10 - RFC 6598 Carrier-Grade NAT
  [0x7f000000, 8], // 127.0.0.0/8 - loopback
  [0xa9fe0000, 16], // 169.254.0.0/16 - link-local / cloud metadata
  [0xac100000, 12], // 172.16.0.0/12 - RFC 1918 private
  [0xc0000000, 24], // 192.0.0.0/24 - IETF protocol assignments
  [0xc0000200, 24], // 192.0.2.0/24 - TEST-NET-1
  [0xc0586300, 24], // 192.88.99.0/24 - 6to4 relay anycast
  [0xc0a80000, 16], // 192.168.0.0/16 - RFC 1918 private
  [0xc6120000, 15], // 198.18.0.0/15 - benchmarking
  [0xc6336400, 24], // 198.51.100.0/24 - TEST-NET-2
  [0xcb007100, 24], // 203.0.113.0/24 - TEST-NET-3
  [0xe0000000, 4], // 224.0.0.0/4 - multicast
  [0xf0000000, 4], // 240.0.0.0/4 - reserved & broadcast
];

function parseIpv4ToUint32(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;

  let result = 0;
  for (const part of parts) {
    if (!/^(?:0|[1-9]\d{0,2})$/.test(part)) return null;
    const octet = Number(part);
    if (octet < 0 || octet > 255) return null;
    result = ((result << 8) | octet) >>> 0;
  }
  return result;
}

function isBlockedIpv4Number(ipNum: number): boolean {
  for (const [base, prefixLen] of IPV4_BLOCKED_CIDRS) {
    const mask = prefixLen === 0 ? 0 : (~0 << (32 - prefixLen)) >>> 0;
    if (((ipNum & mask) >>> 0) === ((base & mask) >>> 0)) {
      return true;
    }
  }
  return false;
}

function parseIpv6ToGroups(ip: string): number[] | null {
  let clean = ip.trim();
  if (clean.startsWith('[') && clean.endsWith(']')) {
    clean = clean.slice(1, -1);
  }
  const zoneIndex = clean.indexOf('%');
  if (zoneIndex !== -1) {
    clean = clean.slice(0, zoneIndex);
  }

  if (!net.isIPv6(clean)) {
    return null;
  }

  // Normalize trailing embedded IPv4 (e.g. ::ffff:127.0.0.1) into two 16-bit hex groups.
  let expandedSource = clean;
  const lastColon = clean.lastIndexOf(':');
  if (lastColon !== -1 && clean.slice(lastColon + 1).includes('.')) {
    const ipv4Part = clean.slice(lastColon + 1);
    const v4Num = parseIpv4ToUint32(ipv4Part);
    if (v4Num === null) return null;
    const hi = ((v4Num >>> 16) & 0xffff).toString(16);
    const lo = (v4Num & 0xffff).toString(16);
    expandedSource = `${clean.slice(0, lastColon + 1)}${hi}:${lo}`;
  }

  const doubleColonParts = expandedSource.split('::');
  if (doubleColonParts.length > 2) return null;

  const parseSegment = (segment: string): number[] | null => {
    if (segment === '') return [];
    const tokens = segment.split(':');
    const nums: number[] = [];
    for (const token of tokens) {
      if (!/^[0-9a-fA-F]{1,4}$/.test(token)) return null;
      nums.push(Number.parseInt(token, 16));
    }
    return nums;
  };

  if (doubleColonParts.length === 1) {
    const groups = parseSegment(doubleColonParts[0]);
    return groups && groups.length === 8 ? groups : null;
  }

  const left = parseSegment(doubleColonParts[0]);
  const right = parseSegment(doubleColonParts[1]);
  if (!left || !right) return null;

  const missing = 8 - (left.length + right.length);
  if (missing < 1) return null;

  return [...left, ...new Array<number>(missing).fill(0), ...right];
}

function isBlockedIpv6Groups(g: number[]): boolean {
  const isAllZero = g.every((part) => part === 0);
  if (isAllZero) return true; // ::/128 unspecified

  const firstFiveZero =
    g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0;

  // ::/96 (includes ::1 loopback and deprecated IPv4-compatible addresses)
  if (firstFiveZero && g[5] === 0) return true;

  // ::ffff:0:0/96 (IPv4-mapped IPv6) -> inspect embedded IPv4
  if (firstFiveZero && g[5] === 0xffff) {
    const embeddedV4 = ((g[6] << 16) | g[7]) >>> 0;
    return isBlockedIpv4Number(embeddedV4);
  }

  // ::ffff:0:0:0/96 (IPv4-translated IPv6) -> inspect embedded IPv4
  if (
    g[0] === 0 &&
    g[1] === 0 &&
    g[2] === 0 &&
    g[3] === 0 &&
    g[4] === 0xffff &&
    g[5] === 0
  ) {
    const embeddedV4 = ((g[6] << 16) | g[7]) >>> 0;
    return isBlockedIpv4Number(embeddedV4);
  }

  // 64:ff9b::/96 and 64:ff9b:1::/48 (NAT64 prefixes)
  if (g[0] === 0x0064 && g[1] === 0xff9b) return true;

  // 100::/64 (RFC 6666 discard-only)
  if (g[0] === 0x0100 && g[1] === 0 && g[2] === 0 && g[3] === 0) return true;

  // 2001:0000::/32 (Teredo)
  if (g[0] === 0x2001 && g[1] === 0x0000) return true;

  // 2001:10::/28 and 2001:20::/28 (ORCHID / ORCHIDv2)
  if (
    g[0] === 0x2001 &&
    ((g[1] & 0xfff0) === 0x0010 || (g[1] & 0xfff0) === 0x0020)
  ) {
    return true;
  }

  // 2001:db8::/32 (RFC 3849 documentation)
  if (g[0] === 0x2001 && g[1] === 0x0db8) return true;

  // 2002::/16 (6to4 tunneling)
  if (g[0] === 0x2002) return true;

  // fc00::/7 (Unique Local Address: fc00:: - fdff::)
  if ((g[0] & 0xfe00) === 0xfc00) return true;

  // fe80::/10 (Link-local) and fec0::/10 (deprecated site-local)
  if ((g[0] & 0xffc0) === 0xfe80 || (g[0] & 0xffc0) === 0xfec0) return true;

  // ff00::/8 (Multicast)
  if ((g[0] & 0xff00) === 0xff00) return true;

  return false;
}

/**
 * Returns `true` if the IP address is private, loopback, link-local,
 * carrier-grade NAT, multicast, reserved, or unparseable (fail-closed).
 */
export function isBlockedIpAddress(ip: string): boolean {
  const trimmed = ip.trim();
  if (!trimmed) return true;

  const unwrapped =
    trimmed.startsWith('[') && trimmed.endsWith(']')
      ? trimmed.slice(1, -1)
      : trimmed;

  const v4 = parseIpv4ToUint32(unwrapped);
  if (v4 !== null) {
    return isBlockedIpv4Number(v4);
  }

  const v6 = parseIpv6ToGroups(unwrapped);
  if (v6 !== null) {
    return isBlockedIpv6Groups(v6);
  }

  // Fail closed on any malformed IP string.
  return true;
}

function stripIpv6Brackets(hostname: string): string {
  if (hostname.startsWith('[') && hostname.endsWith(']')) {
    return hostname.slice(1, -1);
  }
  return hostname;
}

function isBlockedHostname(hostname: string): boolean {
  const normalized = hostname.toLowerCase().replace(/\.+$/, '');
  if (!normalized) return true;
  if (BLOCKED_HOSTNAMES.has(normalized)) return true;
  for (const suffix of BLOCKED_HOSTNAME_SUFFIXES) {
    if (normalized.endsWith(suffix)) return true;
  }
  return false;
}

/**
 * Validate URL syntax, enforce http/https protocol only, reject embedded credentials,
 * localhost/internal hostnames, and literal private/reserved IP addresses.
 */
export function parseAndValidateUrl(rawUrl: string): URL {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new ScraperError('INVALID_URL', 'Target URL is required', 400);
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new ScraperError('INVALID_URL', 'Malformed URL', 400);
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new ScraperError(
      'SSRF_BLOCKED',
      `Disallowed URL protocol: ${parsed.protocol}`,
      400
    );
  }

  if (parsed.username || parsed.password) {
    throw new ScraperError(
      'INVALID_URL',
      'URLs with embedded credentials are not allowed',
      400
    );
  }

  const rawHost = stripIpv6Brackets(parsed.hostname);
  if (!rawHost) {
    throw new ScraperError('INVALID_URL', 'URL hostname is missing', 400);
  }

  if (isBlockedHostname(rawHost)) {
    throw new ScraperError(
      'SSRF_BLOCKED',
      `Blocked target hostname: ${rawHost}`,
      400
    );
  }

  if (net.isIP(rawHost) !== 0) {
    if (isBlockedIpAddress(rawHost)) {
      throw new ScraperError(
        'SSRF_BLOCKED',
        `Blocked private or reserved IP address: ${rawHost}`,
        400
      );
    }
  }

  return parsed;
}

const defaultDnsLookup: DnsLookupFn = async (hostname, options) => {
  const records = await dns.lookup(hostname, {
    all: options.all,
    verbatim: options.verbatim ?? true,
  });
  return records.map((record) => ({
    address: record.address,
    family: record.family,
  }));
};

/**
 * Enforce protocol, hostname, and full DNS resolution SSRF checks before fetching.
 * Every resolved A/AAAA record must be a public routable IP.
 */
export async function assertSafeTargetUrl(
  rawUrl: string,
  lookupFn: DnsLookupFn = defaultDnsLookup
): Promise<URL> {
  const parsed = parseAndValidateUrl(rawUrl);
  const rawHost = stripIpv6Brackets(parsed.hostname);

  if (net.isIP(rawHost) !== 0) {
    // Already validated by parseAndValidateUrl above.
    return parsed;
  }

  let records: DnsAddressRecord[];
  try {
    records = await lookupFn(rawHost, { all: true, verbatim: true });
  } catch {
    throw new ScraperError(
      'UPSTREAM_ERROR',
      `Failed to resolve target hostname: ${rawHost}`,
      502
    );
  }

  if (!Array.isArray(records) || records.length === 0) {
    throw new ScraperError(
      'UPSTREAM_ERROR',
      `DNS returned no addresses for hostname: ${rawHost}`,
      502
    );
  }

  for (const record of records) {
    if (isBlockedIpAddress(record.address)) {
      throw new ScraperError(
        'SSRF_BLOCKED',
        `Resolved IP address is blocked: ${record.address}`,
        400
      );
    }
  }

  return parsed;
}

function isAbortError(err: unknown): boolean {
  return (
    err instanceof Error &&
    (err.name === 'AbortError' || err.name === 'TimeoutError')
  );
}

/**
 * Read a Fetch Response body as UTF-8 text while strictly enforcing a byte limit.
 * Aborts streaming immediately if Content-Length or streamed bytes exceed `maxBytes`.
 */
export async function readResponseTextWithLimit(
  response: Response,
  maxBytes: number,
  controller?: AbortController
): Promise<string> {
  const contentLengthHeader = response.headers.get('content-length');
  if (contentLengthHeader) {
    const declaredBytes = Number.parseInt(contentLengthHeader, 10);
    if (Number.isFinite(declaredBytes) && declaredBytes > maxBytes) {
      await response.body?.cancel().catch(() => {});
      controller?.abort();
      throw new ScraperError(
        'RESPONSE_TOO_LARGE',
        `Response exceeds maximum allowed size of ${maxBytes} bytes`,
        413
      );
    }
  }

  if (!response.body) {
    const buffer = await response.arrayBuffer();
    if (buffer.byteLength > maxBytes) {
      controller?.abort();
      throw new ScraperError(
        'RESPONSE_TOO_LARGE',
        `Response exceeds maximum allowed size of ${maxBytes} bytes`,
        413
      );
    }
    return new TextDecoder('utf-8').decode(buffer);
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;

      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => {});
        controller?.abort();
        throw new ScraperError(
          'RESPONSE_TOO_LARGE',
          `Response stream exceeded maximum allowed size of ${maxBytes} bytes`,
          413
        );
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const merged = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return new TextDecoder('utf-8').decode(merged);
}

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

/**
 * Direct HTTP fetch with full SSRF validation on the initial URL and every redirect hop,
 * manual redirect tracking (<= 3 hops), response streaming size cap (<= 5 MB),
 * and overall timeout (<= 10 s).
 */
export async function fetchWithSsrfProtection(
  rawUrl: string,
  options: SafeFetchOptions = {}
): Promise<SafeFetchResult> {
  const fetchFn: FetchLike = options.fetchFn ?? fetch;
  const lookupFn: DnsLookupFn = options.lookupFn ?? defaultDnsLookup;
  const maxRedirects = options.maxRedirects ?? MAX_REDIRECTS;
  const maxBytes = options.maxBytes ?? MAX_RESPONSE_BYTES;
  const timeoutMs = options.timeoutMs ?? FETCH_TIMEOUT_MS;

  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    let currentUrl = rawUrl;
    let redirectCount = 0;

    while (true) {
      const validatedUrl = await assertSafeTargetUrl(currentUrl, lookupFn);

      let response: Response;
      try {
        response = await fetchFn(validatedUrl.toString(), {
          method: 'GET',
          redirect: 'manual',
          signal: controller.signal,
          headers: {
            'User-Agent': DEFAULT_USER_AGENT,
            Accept:
              'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.8',
          },
        });
      } catch (err) {
        if (timedOut || isAbortError(err)) {
          throw new ScraperError(
            'TIMEOUT',
            `Request timed out after ${timeoutMs}ms`,
            504
          );
        }
        throw new ScraperError(
          'UPSTREAM_ERROR',
          err instanceof Error ? err.message : 'Failed to fetch target URL',
          502
        );
      }

      if (REDIRECT_STATUSES.has(response.status)) {
        await response.body?.cancel().catch(() => {});
        const location = response.headers.get('location');
        if (!location) {
          throw new ScraperError(
            'UPSTREAM_ERROR',
            'Redirect response missing Location header',
            502
          );
        }

        if (redirectCount >= maxRedirects) {
          throw new ScraperError(
            'TOO_MANY_REDIRECTS',
            `Exceeded maximum redirect count (${maxRedirects})`,
            502
          );
        }

        let nextUrl: URL;
        try {
          nextUrl = new URL(location, validatedUrl);
        } catch {
          throw new ScraperError(
            'INVALID_URL',
            'Invalid redirect target URL',
            502
          );
        }

        currentUrl = nextUrl.toString();
        redirectCount += 1;
        continue;
      }

      if (!response.ok) {
        await response.body?.cancel().catch(() => {});
        throw new ScraperError(
          'UPSTREAM_ERROR',
          `Upstream returned HTTP ${response.status}`,
          502
        );
      }

      let text: string;
      try {
        text = await readResponseTextWithLimit(response, maxBytes, controller);
      } catch (err) {
        if (err instanceof ScraperError) throw err;
        if (timedOut || isAbortError(err)) {
          throw new ScraperError(
            'TIMEOUT',
            `Reading response timed out after ${timeoutMs}ms`,
            504
          );
        }
        throw new ScraperError(
          'UPSTREAM_ERROR',
          err instanceof Error ? err.message : 'Failed to read response body',
          502
        );
      }

      return {
        text,
        finalUrl: validatedUrl.toString(),
        contentType: response.headers.get('content-type') ?? '',
      };
    }
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Strip Markdown fenced/inline code blocks and URLs before language analysis.
 */
export function stripCodeAndUrls(markdown: string): string {
  return (
    markdown
      // Remove fenced code blocks (```...``` and ~~~...~~~)
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/~~~[\s\S]*?~~~/g, ' ')
      // Remove inline code spans (`...`)
      .replace(/`[^`\n]*`/g, ' ')
      // Preserve alt/link text while stripping image and link URLs
      .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1 ')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1 ')
      // Remove reference-style link definitions: [ref]: https://...
      .replace(/^\s*\[[^\]]+\]:\s*\S+.*$/gm, ' ')
      // Remove autolinks <https://...> and bare URLs
      .replace(/<https?:\/\/[^>\s]+>/gi, ' ')
      .replace(/https?:\/\/[^\s)\]>]+/gi, ' ')
      .replace(/\bwww\.[^\s)\]>]+/gi, ' ')
  );
}

/**
 * Compute the ratio of Chinese characters to total Unicode letter characters
 * after stripping Markdown code blocks and URLs.
 */
export function calculateChineseRatio(markdown: string): number {
  const cleaned = stripCodeAndUrls(markdown);
  const allLetters = cleaned.match(/\p{L}/gu);
  if (!allLetters || allLetters.length === 0) {
    return 0;
  }

  const chineseChars = cleaned.match(/[\u3400-\u4dbf\u4e00-\u9fff]/g);
  const chineseCount = chineseChars ? chineseChars.length : 0;
  return chineseCount / allLetters.length;
}

/**
 * Classify content language by stripping Markdown code blocks and URLs first,
 * then evaluating Chinese character ratio (< 10% => 'en', otherwise 'zh').
 * If no letters remain after stripping, defaults to 'zh'.
 */
export function detectContentLanguage(markdown: string): ContentLanguage {
  const cleaned = stripCodeAndUrls(markdown);
  const allLetters = cleaned.match(/\p{L}/gu);
  if (!allLetters || allLetters.length === 0) {
    return 'zh';
  }

  const chineseChars = cleaned.match(/[\u3400-\u4dbf\u4e00-\u9fff]/g);
  const chineseCount = chineseChars ? chineseChars.length : 0;
  const ratio = chineseCount / allLetters.length;
  return ratio < 0.1 ? 'en' : 'zh';
}

function extractSourceName(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./i, '');
  } catch {
    return '';
  }
}

function buildSummary(markdown: string, fallbackDescription?: string): string {
  const candidate = fallbackDescription?.trim();
  if (candidate) {
    return candidate.slice(0, 240);
  }

  const plain = stripCodeAndUrls(markdown)
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/[*_~>-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (plain.length <= 220) return plain;
  return `${plain.slice(0, 217).trimEnd()}...`;
}

interface JinaJsonResponse {
  data?: {
    title?: unknown;
    description?: unknown;
    url?: unknown;
    content?: unknown;
  };
}

function parseJinaPayload(
  rawText: string,
  targetUrl: string
): { title: string; content: string; description: string; finalUrl: string } | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as JinaJsonResponse;
      const content =
        typeof parsed.data?.content === 'string'
          ? parsed.data.content.trim()
          : '';
      if (!content) return null;
      const title =
        typeof parsed.data?.title === 'string' && parsed.data.title.trim()
          ? parsed.data.title.trim()
          : extractSourceName(targetUrl);
      const description =
        typeof parsed.data?.description === 'string'
          ? parsed.data.description.trim()
          : '';
      const finalUrl =
        typeof parsed.data?.url === 'string' && parsed.data.url.trim()
          ? parsed.data.url.trim()
          : targetUrl;
      return { title, content, description, finalUrl };
    } catch {
      // Fall through to plain markdown parser if JSON parsing fails.
    }
  }

  const titleMatch = trimmed.match(/^Title:\s*(.+)$/m);
  const markerIndex = trimmed.indexOf('Markdown Content:');
  const content =
    markerIndex !== -1
      ? trimmed.slice(markerIndex + 'Markdown Content:'.length).trim()
      : trimmed;

  if (!content) return null;

  return {
    title: titleMatch?.[1]?.trim() || extractSourceName(targetUrl),
    content,
    description: '',
    finalUrl: targetUrl,
  };
}

async function scrapeViaJina(
  targetUrl: URL,
  options: ScrapeOptions
): Promise<ScraperResult | null> {
  const fetchFn: FetchLike = options.fetchFn ?? fetch;
  const timeoutMs = options.timeoutMs ?? FETCH_TIMEOUT_MS;
  const maxBytes = options.maxBytes ?? MAX_RESPONSE_BYTES;
  const apiKey = (options.jinaApiKey ?? process.env.JINA_API_KEY)?.trim();

  const headers: Record<string, string> = {
    Accept: 'application/json',
    'User-Agent': DEFAULT_USER_AGENT,
  };
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchFn(
      `${JINA_READER_BASE}${targetUrl.toString()}`,
      {
        method: 'GET',
        signal: controller.signal,
        headers,
      }
    );

    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      return null;
    }

    const rawText = await readResponseTextWithLimit(
      response,
      maxBytes,
      controller
    );
    const parsed = parseJinaPayload(rawText, targetUrl.toString());
    if (!parsed) return null;

    return {
      title: parsed.title,
      summary: buildSummary(parsed.content, parsed.description),
      content: parsed.content,
      language: detectContentLanguage(parsed.content),
      source_url: targetUrl.toString(),
      source_name: extractSourceName(parsed.finalUrl),
      fetched_at: new Date().toISOString(),
      method: 'jina',
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function parseHtmlWithReadability(
  html: string,
  finalUrl: string
): { title: string; content: string; excerpt: string } {
  const dom = new JSDOM(html, { url: finalUrl });
  try {
    const document = dom.window.document;
    const reader = new Readability(document);
    const article = reader.parse();

    const turndown = new TurndownService({
      headingStyle: 'atx',
      codeBlockStyle: 'fenced',
    });

    const contentHtml = article?.content ?? '';
    const markdown = contentHtml
      ? turndown.turndown(contentHtml).trim()
      : (article?.textContent ?? document.body?.textContent ?? '').trim();

    if (!markdown) {
      throw new ScraperError(
        'PARSE_ERROR',
        'Could not extract readable content from page',
        502
      );
    }

    const title =
      article?.title?.trim() ||
      document.title?.trim() ||
      extractSourceName(finalUrl);

    return {
      title,
      content: markdown,
      excerpt: article?.excerpt?.trim() ?? '',
    };
  } finally {
    dom.window.close();
  }
}

/**
 * Scrape a remote webpage into Markdown + metadata + language classification.
 * Uses Jina Reader as primary channel, falling back to SSRF-protected direct fetch
 * + Mozilla Readability + Turndown.
 */
export async function scrapeUrl(
  rawUrl: string,
  options: ScrapeOptions = {}
): Promise<ScraperResult> {
  // Always reject invalid protocols, localhost, and literal private IPs upfront.
  const validatedUrl = parseAndValidateUrl(rawUrl);

  if (!options.skipJina) {
    const jinaResult = await scrapeViaJina(validatedUrl, options);
    if (jinaResult) {
      return jinaResult;
    }
  }

  // Fallback direct fetch enforces full DNS SSRF checks + redirect/size/timeout limits.
  const fetched = await fetchWithSsrfProtection(
    validatedUrl.toString(),
    options
  );

  const isPlainText = /^text\/(?:plain|markdown)\b/i.test(fetched.contentType);
  if (isPlainText) {
    const content = fetched.text.trim();
    if (!content) {
      throw new ScraperError(
        'PARSE_ERROR',
        'Fetched document is empty',
        502
      );
    }
    return {
      title: extractSourceName(fetched.finalUrl),
      summary: buildSummary(content),
      content,
      language: detectContentLanguage(content),
      source_url: fetched.finalUrl,
      source_name: extractSourceName(fetched.finalUrl),
      fetched_at: new Date().toISOString(),
      method: 'readability',
    };
  }

  const parsed = parseHtmlWithReadability(fetched.text, fetched.finalUrl);

  return {
    title: parsed.title,
    summary: buildSummary(parsed.content, parsed.excerpt),
    content: parsed.content,
    language: detectContentLanguage(parsed.content),
    source_url: fetched.finalUrl,
    source_name: extractSourceName(fetched.finalUrl),
    fetched_at: new Date().toISOString(),
    method: 'readability',
  };
}
