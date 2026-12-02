import { randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server';
import { Prisma } from '@/generated/prisma/client';
import {
  NO_STORE_HEADERS,
  requireAdminAndCsrf,
  verifyAdminRequest,
} from '@/lib/auth';
import { getPrisma } from '@/lib/prisma';
import {
  contentsQuerySchema,
  createContentSchema,
  filterContentsForPublic,
  formatZodError,
  generateSlug,
  serializeContent,
  slugSchema,
  updateContentByIdentifierSchema,
  uuidSchema,
} from '@/lib/validation';

export const dynamic = 'force-dynamic';

const PUBLIC_CONTENTS_HEADERS = {
  'Cache-Control': 'public, max-age=15, stale-while-revalidate=60',
  Vary: 'Cookie',
};

const ADMIN_CONTENTS_HEADERS = {
  ...NO_STORE_HEADERS,
  Vary: 'Cookie',
};

function isPrismaErrorCode(error: unknown, code: string): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === code;
}

export async function GET(request: Request): Promise<NextResponse> {
  const auth = await verifyAdminRequest(request);
  const isAdmin = auth.authenticated;
  const responseHeaders = isAdmin ? ADMIN_CONTENTS_HEADERS : PUBLIC_CONTENTS_HEADERS;

  const url = new URL(request.url);
  const rawParams: Record<string, string | undefined> = {
    celestial_id: url.searchParams.get('celestial_id') ?? undefined,
    type: url.searchParams.get('type') ?? undefined,
    subtype: url.searchParams.get('subtype') ?? undefined,
    status: url.searchParams.get('status') ?? undefined,
    visibility: url.searchParams.get('visibility') ?? undefined,
    language: url.searchParams.get('language') ?? undefined,
    tag: url.searchParams.get('tag') ?? undefined,
    slug: url.searchParams.get('slug') ?? undefined,
    q: url.searchParams.get('q') ?? undefined,
    include_deleted: url.searchParams.get('include_deleted') ?? undefined,
    limit: url.searchParams.get('limit') ?? undefined,
    offset: url.searchParams.get('offset') ?? undefined,
  };

  const parsed = contentsQuerySchema.safeParse(rawParams);
  if (!parsed.success) {
    return NextResponse.json(formatZodError(parsed.error), {
      status: 400,
      headers: NO_STORE_HEADERS,
    });
  }

  const query = parsed.data;

  // Anonymous callers requesting private or draft filters receive an empty result
  // without leaking record existence.
  if (!isAdmin && (query.status === 'draft' || query.visibility === 'admin_only')) {
    return NextResponse.json(
      {
        items: [],
        total: 0,
        limit: query.limit,
        offset: query.offset,
      },
      { status: 200, headers: responseHeaders }
    );
  }

  const where: Prisma.CosmicContentWhereInput = {};

  if (isAdmin) {
    if (!query.include_deleted) {
      where.deleted_at = null;
    }
    if (query.status) {
      where.status = query.status;
    }
    if (query.visibility) {
      where.visibility = query.visibility;
    }
  } else {
    where.deleted_at = null;
    where.status = 'published';
    where.visibility = query.visibility
      ? query.visibility
      : { not: 'admin_only' };
  }

  if (query.celestial_id) {
    where.celestial_id = query.celestial_id;
  }
  if (query.type) {
    where.type = query.type;
  }
  if (query.subtype) {
    where.subtype = query.subtype;
  }
  if (query.language) {
    where.language = query.language;
  }
  if (query.slug) {
    where.slug = query.slug;
  }
  if (query.tag) {
    where.tags = { has: query.tag };
  }
  if (query.q) {
    where.OR = [
      { title: { contains: query.q, mode: 'insensitive' } },
      { summary: { contains: query.q, mode: 'insensitive' } },
      { slug: { contains: query.q, mode: 'insensitive' } },
    ];
  }

  try {
    const prisma = getPrisma();
    const rows = await prisma.cosmicContent.findMany({
      where,
      orderBy: [
        { pinned: 'desc' },
        { sort_order: 'asc' },
        { updated_at: 'desc' },
      ],
      take: query.limit,
      skip: query.offset,
    });

    // Skip the redundant second `count(*)` DB round-trip whenever all matching rows fit in page 1
    const total =
      query.offset === 0 && rows.length < query.limit
        ? rows.length
        : await prisma.cosmicContent.count({ where });

    const serialized = rows.map(serializeContent);
    const items = isAdmin ? serialized : filterContentsForPublic(serialized);

    return NextResponse.json(
      {
        items,
        total,
        limit: query.limit,
        offset: query.offset,
      },
      { status: 200, headers: responseHeaders }
    );
  } catch {
    return NextResponse.json(
      { error: 'Failed to query contents' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function POST(request: Request): Promise<NextResponse> {
  const guard = await requireAdminAndCsrf(request);
  if (!guard.ok) {
    return guard.response;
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

  const parsed = createContentSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(formatZodError(parsed.error), {
      status: 400,
      headers: NO_STORE_HEADERS,
    });
  }

  const data = parsed.data;

  try {
    const prisma = getPrisma();

    let finalSlug = data.slug ?? generateSlug(data.title);

    // Run independent pre-insert checks in parallel to halve remote DB round-trip latency
    const [existingSlug, duplicateSourceCount] = await Promise.all([
      data.slug
        ? Promise.resolve(null)
        : prisma.cosmicContent.findUnique({
            where: { slug: finalSlug },
            select: { id: true },
          }),
      data.source_url
        ? prisma.cosmicContent.count({
            where: {
              source_url: data.source_url,
              deleted_at: null,
            },
          })
        : Promise.resolve(0),
    ]);

    if (existingSlug) {
      const suffix = randomBytes(3).toString('hex');
      finalSlug = `${finalSlug.slice(0, 150)}-${suffix}`;
    }

    const created = await prisma.cosmicContent.create({
      data: {
        slug: finalSlug,
        celestial_id: data.celestial_id,
        parent_id: data.parent_id ?? null,
        type: data.type,
        subtype: data.subtype ?? null,
        status: data.status,
        visibility: data.visibility,
        language: data.language,
        title: data.title,
        summary: data.summary ?? null,
        content_zh: data.content_zh ?? null,
        content_en: data.content_en ?? null,
        source_url: data.source_url ?? null,
        source_name: data.source_name ?? null,
        favicon_url: data.favicon_url ?? null,
        tags: data.tags,
        pinned: data.pinned,
        sort_order: data.sort_order,
        fetched_at: data.fetched_at ? new Date(data.fetched_at) : null,
      },
    });

    return NextResponse.json(
      {
        item: serializeContent(created),
        duplicate_source_count: duplicateSourceCount,
      },
      { status: 201, headers: NO_STORE_HEADERS }
    );
  } catch (error) {
    if (isPrismaErrorCode(error, 'P2002')) {
      return NextResponse.json(
        { error: 'A content record with this slug already exists' },
        { status: 409, headers: NO_STORE_HEADERS }
      );
    }
    if (isPrismaErrorCode(error, 'P2003')) {
      return NextResponse.json(
        { error: 'Referenced parent_id does not exist' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(
      { error: 'Failed to create content' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function PUT(request: Request): Promise<NextResponse> {
  const guard = await requireAdminAndCsrf(request);
  if (!guard.ok) {
    return guard.response;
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

  const parsed = updateContentByIdentifierSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(formatZodError(parsed.error), {
      status: 400,
      headers: NO_STORE_HEADERS,
    });
  }

  const { id, target_slug, fetched_at, ...rest } = parsed.data;

  try {
    const prisma = getPrisma();
    const existing = await prisma.cosmicContent.findFirst({
      where: id
        ? { id, deleted_at: null }
        : { slug: target_slug, deleted_at: null },
      select: { id: true },
    });

    if (!existing) {
      return NextResponse.json(
        { error: 'Content not found' },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    const updateData: Prisma.CosmicContentUncheckedUpdateInput = {
      ...rest,
      ...(fetched_at !== undefined
        ? { fetched_at: fetched_at ? new Date(fetched_at) : null }
        : {}),
    };

    const updated = await prisma.cosmicContent.update({
      where: { id: existing.id },
      data: updateData,
    });

    return NextResponse.json(
      { item: serializeContent(updated) },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (error) {
    if (isPrismaErrorCode(error, 'P2002')) {
      return NextResponse.json(
        { error: 'A content record with this slug already exists' },
        { status: 409, headers: NO_STORE_HEADERS }
      );
    }
    if (isPrismaErrorCode(error, 'P2003')) {
      return NextResponse.json(
        { error: 'Referenced parent_id does not exist' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(
      { error: 'Failed to update content' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function DELETE(request: Request): Promise<NextResponse> {
  const guard = await requireAdminAndCsrf(request);
  if (!guard.ok) {
    return guard.response;
  }

  const url = new URL(request.url);
  let rawId = url.searchParams.get('id') ?? undefined;
  let rawSlug = url.searchParams.get('slug') ?? undefined;

  if (!rawId && !rawSlug) {
    try {
      const body = (await request.json()) as Record<string, unknown>;
      if (typeof body.id === 'string') rawId = body.id;
      if (typeof body.slug === 'string') rawSlug = body.slug;
    } catch {
      // No JSON body provided
    }
  }

  if (!rawId && !rawSlug) {
    return NextResponse.json(
      { error: 'Either id or slug must be provided for deletion' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  let validatedId: string | undefined;
  let validatedSlug: string | undefined;

  if (rawId) {
    const idResult = uuidSchema.safeParse(rawId);
    if (!idResult.success) {
      return NextResponse.json(formatZodError(idResult.error), {
        status: 400,
        headers: NO_STORE_HEADERS,
      });
    }
    validatedId = idResult.data;
  } else if (rawSlug) {
    const slugResult = slugSchema.safeParse(rawSlug);
    if (!slugResult.success) {
      return NextResponse.json(formatZodError(slugResult.error), {
        status: 400,
        headers: NO_STORE_HEADERS,
      });
    }
    validatedSlug = slugResult.data;
  }

  try {
    const prisma = getPrisma();
    const existing = await prisma.cosmicContent.findFirst({
      where: validatedId
        ? { id: validatedId, deleted_at: null }
        : { slug: validatedSlug, deleted_at: null },
      select: { id: true, slug: true },
    });

    if (!existing) {
      return NextResponse.json(
        { error: 'Content not found' },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    const deletedAt = new Date();
    await prisma.cosmicContent.update({
      where: { id: existing.id },
      data: { deleted_at: deletedAt },
    });

    return NextResponse.json(
      {
        deleted: true,
        id: existing.id,
        slug: existing.slug,
        deleted_at: deletedAt.toISOString(),
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch {
    return NextResponse.json(
      { error: 'Failed to delete content' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
