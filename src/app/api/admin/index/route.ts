import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, requireAdminAuth } from '@/lib/auth';
import { getPrisma } from '@/lib/prisma';
import {
  adminIndexQuerySchema,
  formatZodError,
  serializeIndexItem,
} from '@/lib/validation';

export const dynamic = 'force-dynamic';

const ADMIN_INDEX_SELECT = {
  id: true,
  slug: true,
  celestial_id: true,
  type: true,
  subtype: true,
  status: true,
  visibility: true,
  language: true,
  title: true,
  summary: true,
  tags: true,
  pinned: true,
  sort_order: true,
  source_url: true,
  source_name: true,
  favicon_url: true,
  fetched_at: true,
  updated_at: true,
} as const;

export async function GET(request: Request): Promise<NextResponse> {
  const guard = await requireAdminAuth(request);
  if (!guard.ok) {
    return guard.response;
  }

  const url = new URL(request.url);
  const queryParsed = adminIndexQuerySchema.safeParse({
    include_deleted: url.searchParams.get('include_deleted') ?? undefined,
  });

  if (!queryParsed.success) {
    return NextResponse.json(formatZodError(queryParsed.error), {
      status: 400,
      headers: NO_STORE_HEADERS,
    });
  }

  try {
    const prisma = getPrisma();
    const rows = await prisma.cosmicContent.findMany({
      where: queryParsed.data.include_deleted ? {} : { deleted_at: null },
      select: ADMIN_INDEX_SELECT,
      orderBy: [
        { pinned: 'desc' },
        { sort_order: 'asc' },
        { updated_at: 'desc' },
      ],
    });

    const items = rows.map(serializeIndexItem);

    return NextResponse.json(
      {
        items,
        total: items.length,
        generated_at: new Date().toISOString(),
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch {
    return NextResponse.json(
      { error: 'Failed to load admin cosmic index' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
