import { NextResponse } from 'next/server';
import { Prisma } from '@/generated/prisma/client';
import {
  NO_STORE_HEADERS,
  requireAdminAndCsrf,
  verifyAdminRequest,
} from '@/lib/auth';
import { getPrisma } from '@/lib/prisma';
import {
  UUID_REGEX,
  formatZodError,
  sanitizeContentForPublic,
  serializeContent,
  slugSchema,
  updateContentSchema,
} from '@/lib/validation';

export const dynamic = 'force-dynamic';

const PUBLIC_DETAIL_HEADERS = {
  'Cache-Control': 'public, max-age=15, stale-while-revalidate=60',
  Vary: 'Cookie',
};

const ADMIN_DETAIL_HEADERS = {
  ...NO_STORE_HEADERS,
  Vary: 'Cookie',
};

interface RouteContext {
  params: Promise<{ slug: string }>;
}

function isPrismaErrorCode(error: unknown, code: string): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === code;
}

function buildLookupWhere(
  identifier: string,
  includeDeleted: boolean
): Prisma.CosmicContentWhereInput | null {
  const trimmed = identifier.trim();
  if (!trimmed) {
    return null;
  }

  const deletedFilter = includeDeleted ? {} : { deleted_at: null };

  if (UUID_REGEX.test(trimmed)) {
    return {
      ...deletedFilter,
      OR: [{ id: trimmed }, { slug: trimmed }],
    };
  }

  const slugResult = slugSchema.safeParse(trimmed);
  if (!slugResult.success) {
    return null;
  }

  return {
    ...deletedFilter,
    slug: slugResult.data,
  };
}

export async function GET(
  request: Request,
  context: RouteContext
): Promise<NextResponse> {
  const { slug } = await context.params;
  const auth = await verifyAdminRequest(request);
  const isAdmin = auth.authenticated;
  const responseHeaders = isAdmin ? ADMIN_DETAIL_HEADERS : PUBLIC_DETAIL_HEADERS;

  const url = new URL(request.url);
  const includeDeleted =
    isAdmin &&
    (url.searchParams.get('include_deleted') === 'true' ||
      url.searchParams.get('include_deleted') === '1');

  const where = buildLookupWhere(slug, includeDeleted);
  if (!where) {
    return NextResponse.json(
      { error: 'Invalid content identifier' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const prisma = getPrisma();
    const row = await prisma.cosmicContent.findFirst({ where });

    if (!row) {
      return NextResponse.json(
        { error: 'Content not found' },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    const serialized = serializeContent(row);

    if (!isAdmin) {
      const sanitized = sanitizeContentForPublic(serialized);
      if (!sanitized) {
        return NextResponse.json(
          { error: 'Content not found' },
          { status: 404, headers: NO_STORE_HEADERS }
        );
      }

      return NextResponse.json(
        { item: sanitized },
        { status: 200, headers: responseHeaders }
      );
    }

    return NextResponse.json(
      { item: serialized },
      { status: 200, headers: responseHeaders }
    );
  } catch {
    return NextResponse.json(
      { error: 'Failed to load content' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

async function handleUpdate(
  request: Request,
  context: RouteContext
): Promise<NextResponse> {
  const guard = await requireAdminAndCsrf(request);
  if (!guard.ok) {
    return guard.response;
  }

  const { slug } = await context.params;
  const where = buildLookupWhere(slug, false);
  if (!where) {
    return NextResponse.json(
      { error: 'Invalid content identifier' },
      { status: 400, headers: NO_STORE_HEADERS }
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

  const parsed = updateContentSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(formatZodError(parsed.error), {
      status: 400,
      headers: NO_STORE_HEADERS,
    });
  }

  const { fetched_at, ...rest } = parsed.data;

  try {
    const prisma = getPrisma();
    const updateData: Prisma.CosmicContentUncheckedUpdateInput = {
      ...rest,
      ...(fetched_at !== undefined
        ? { fetched_at: fetched_at ? new Date(fetched_at) : null }
        : {}),
    };

    // Fast path: when addressed by slug (the standard editor path), perform a single atomic
    // UPDATE round-trip using Prisma's unique-key + filter `where` instead of SELECT then UPDATE.
    const trimmedIdentifier = slug.trim();
    const isDirectSlug = !UUID_REGEX.test(trimmedIdentifier);

    let updated;
    if (isDirectSlug) {
      updated = await prisma.cosmicContent.update({
        where: { slug: trimmedIdentifier, deleted_at: null },
        data: updateData,
      });
    } else {
      const existing = await prisma.cosmicContent.findFirst({
        where,
        select: { id: true },
      });

      if (!existing) {
        return NextResponse.json(
          { error: 'Content not found' },
          { status: 404, headers: NO_STORE_HEADERS }
        );
      }

      updated = await prisma.cosmicContent.update({
        where: { id: existing.id },
        data: updateData,
      });
    }

    return NextResponse.json(
      { item: serializeContent(updated) },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (error) {
    if (isPrismaErrorCode(error, 'P2025')) {
      return NextResponse.json(
        { error: 'Content not found' },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }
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

export async function PUT(
  request: Request,
  context: RouteContext
): Promise<NextResponse> {
  return handleUpdate(request, context);
}

export async function PATCH(
  request: Request,
  context: RouteContext
): Promise<NextResponse> {
  return handleUpdate(request, context);
}

export async function DELETE(
  request: Request,
  context: RouteContext
): Promise<NextResponse> {
  const guard = await requireAdminAndCsrf(request);
  if (!guard.ok) {
    return guard.response;
  }

  const { slug } = await context.params;
  const where = buildLookupWhere(slug, false);
  if (!where) {
    return NextResponse.json(
      { error: 'Invalid content identifier' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const prisma = getPrisma();
    const deletedAt = new Date();
    const trimmedIdentifier = slug.trim();
    const isDirectSlug = !UUID_REGEX.test(trimmedIdentifier);

    let target: { id: string; slug: string };
    if (isDirectSlug) {
      target = await prisma.cosmicContent.update({
        where: { slug: trimmedIdentifier, deleted_at: null },
        data: { deleted_at: deletedAt },
        select: { id: true, slug: true },
      });
    } else {
      const existing = await prisma.cosmicContent.findFirst({
        where,
        select: { id: true, slug: true },
      });

      if (!existing) {
        return NextResponse.json(
          { error: 'Content not found' },
          { status: 404, headers: NO_STORE_HEADERS }
        );
      }

      await prisma.cosmicContent.update({
        where: { id: existing.id },
        data: { deleted_at: deletedAt },
      });
      target = existing;
    }

    return NextResponse.json(
      {
        deleted: true,
        id: target.id,
        slug: target.slug,
        deleted_at: deletedAt.toISOString(),
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (error) {
    if (isPrismaErrorCode(error, 'P2025')) {
      return NextResponse.json(
        { error: 'Content not found' },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }
    return NextResponse.json(
      { error: 'Failed to delete content' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
