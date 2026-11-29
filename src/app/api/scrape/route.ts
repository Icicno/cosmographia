import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, requireAdminAndCsrf } from '@/lib/auth';
import { ScraperError, scrapeUrl } from '@/lib/scraper';

export const runtime = 'nodejs';

const scrapeRequestSchema = z.object({
  url: z
    .string()
    .trim()
    .min(1, 'URL is required')
    .max(2048, 'URL exceeds maximum length of 2048 characters')
    .refine(
      (value) => {
        try {
          const parsed = new URL(value);
          return parsed.protocol === 'http:' || parsed.protocol === 'https:';
        } catch {
          return false;
        }
      },
      { message: 'URL must use http or https protocol' }
    ),
});

export async function POST(request: Request): Promise<NextResponse> {
  const guard = await requireAdminAndCsrf(request);
  if (!guard.ok) {
    return guard.response;
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: 'Request body must be valid JSON', code: 'INVALID_JSON' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const parsed = scrapeRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: 'Validation failed',
        code: 'VALIDATION_ERROR',
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const result = await scrapeUrl(parsed.data.url);
    return NextResponse.json(result, {
      status: 200,
      headers: NO_STORE_HEADERS,
    });
  } catch (err) {
    if (err instanceof ScraperError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.statusCode, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(
      { error: 'Unexpected error while scraping URL', code: 'INTERNAL_ERROR' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
