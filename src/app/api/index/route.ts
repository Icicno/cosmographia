import { NextResponse } from 'next/server';
import { getPrisma } from '@/lib/prisma';
import { serializeIndexItem } from '@/lib/validation';

export const dynamic = 'force-dynamic';

const PUBLIC_INDEX_HEADERS = {
  'Cache-Control': 'public, max-age=15, stale-while-revalidate=60',
};

const INDEX_SELECT = {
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

export async function GET(): Promise<NextResponse> {
  try {
    const prisma = getPrisma();
    const rows = await prisma.cosmicContent.findMany({
      where: {
        deleted_at: null,
        status: 'published',
        visibility: {
          not: 'admin_only',
        },
      },
      select: INDEX_SELECT,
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
      { status: 200, headers: PUBLIC_INDEX_HEADERS }
    );
  } catch {
    return NextResponse.json(
      { error: 'Failed to load public cosmic index' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}
