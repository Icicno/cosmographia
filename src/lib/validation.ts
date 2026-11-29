import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { isValidCelestialId } from '@/data/celestialCatalog';
import type {
  ContentLanguage,
  ContentStatus,
  ContentType,
  ContentVisibility,
  CosmicContent,
  CosmicIndexItem,
} from '@/types/cosmic';

export const CONTENT_TYPES = ['article', 'external', 'repo', 'tool'] as const;
export const CONTENT_STATUSES = ['draft', 'published'] as const;
export const CONTENT_VISIBILITIES = [
  'public_full',
  'public_summary',
  'admin_only',
] as const;
export const CONTENT_LANGUAGES = ['zh', 'en'] as const;

export const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const contentTypeSchema = z.enum(CONTENT_TYPES);
export const contentStatusSchema = z.enum(CONTENT_STATUSES);
export const contentVisibilitySchema = z.enum(CONTENT_VISIBILITIES);
export const contentLanguageSchema = z.enum(CONTENT_LANGUAGES);

export const celestialIdSchema = z
  .string()
  .trim()
  .min(1, 'celestial_id is required')
  .max(64)
  .refine((val) => isValidCelestialId(val), {
    message: 'celestial_id must be one of the 23 registered celestial bodies',
  });

export const slugSchema = z
  .string()
  .trim()
  .min(1, 'slug is required')
  .max(160, 'slug must be at most 160 characters')
  .regex(
    SLUG_REGEX,
    'slug must contain only lowercase ASCII letters, digits, and single hyphens'
  );

export const uuidSchema = z
  .string()
  .trim()
  .regex(UUID_REGEX, 'Must be a valid UUID');

function isSafeHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

const optionalNullableString = (maxLength: number) =>
  z
    .string()
    .trim()
    .max(maxLength)
    .nullable()
    .optional()
    .transform((val) => {
      if (val === undefined) return undefined;
      if (val === null || val === '') return null;
      return val;
    });

const optionalNullableHttpUrl = z
  .string()
  .trim()
  .max(2048)
  .nullable()
  .optional()
  .transform((val) => {
    if (val === undefined) return undefined;
    if (val === null || val === '') return null;
    return val;
  })
  .refine((val) => val === undefined || val === null || isSafeHttpUrl(val), {
    message: 'URL must be a valid http:// or https:// address',
  });

const optionalNullableIsoDate = z
  .union([z.string().trim(), z.null()])
  .optional()
  .transform((val) => {
    if (val === undefined) return undefined;
    if (val === null || val === '') return null;
    return val;
  })
  .refine(
    (val) => {
      if (val === undefined || val === null) return true;
      const ms = Date.parse(val);
      return Number.isFinite(ms);
    },
    { message: 'fetched_at must be a valid ISO-8601 timestamp' }
  );

const tagsSchema = z
  .array(z.string().trim().min(1).max(64))
  .max(32)
  .transform((items) => Array.from(new Set(items)));

export const loginRequestSchema = z
  .object({
    key: z.string().min(1, 'Commander key is required').max(512).optional(),
    secret: z.string().min(1, 'Commander key is required').max(512).optional(),
  })
  .refine((data) => Boolean(data.key || data.secret), {
    message: 'Commander key is required',
    path: ['key'],
  })
  .transform((data) => ({
    key: data.key ?? data.secret ?? '',
  }));

export const createContentSchema = z.object({
  slug: slugSchema.optional(),
  celestial_id: celestialIdSchema,
  parent_id: uuidSchema.nullable().optional(),
  type: contentTypeSchema,
  subtype: optionalNullableString(32),
  status: contentStatusSchema.default('draft'),
  visibility: contentVisibilitySchema.default('public_full'),
  language: contentLanguageSchema.default('zh'),
  title: z.string().trim().min(1, 'title is required').max(255),
  summary: optionalNullableString(10_000),
  content_zh: z.string().max(500_000).nullable().optional(),
  content_en: z.string().max(500_000).nullable().optional(),
  source_url: optionalNullableHttpUrl,
  source_name: optionalNullableString(128),
  favicon_url: optionalNullableHttpUrl,
  tags: tagsSchema.default([]),
  pinned: z.boolean().default(false),
  sort_order: z.number().int().min(-100_000).max(100_000).default(0),
  fetched_at: optionalNullableIsoDate,
});

export const updateContentSchema = z
  .object({
    slug: slugSchema.optional(),
    celestial_id: celestialIdSchema.optional(),
    parent_id: uuidSchema.nullable().optional(),
    type: contentTypeSchema.optional(),
    subtype: optionalNullableString(32),
    status: contentStatusSchema.optional(),
    visibility: contentVisibilitySchema.optional(),
    language: contentLanguageSchema.optional(),
    title: z.string().trim().min(1, 'title cannot be empty').max(255).optional(),
    summary: optionalNullableString(10_000),
    content_zh: z.string().max(500_000).nullable().optional(),
    content_en: z.string().max(500_000).nullable().optional(),
    source_url: optionalNullableHttpUrl,
    source_name: optionalNullableString(128),
    favicon_url: optionalNullableHttpUrl,
    tags: tagsSchema.optional(),
    pinned: z.boolean().optional(),
    sort_order: z.number().int().min(-100_000).max(100_000).optional(),
    fetched_at: optionalNullableIsoDate,
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided for update',
  });

export const updateContentByIdentifierSchema = updateContentSchema.and(
  z
    .object({
      id: uuidSchema.optional(),
      target_slug: slugSchema.optional(),
    })
    .refine((data) => Boolean(data.id || data.target_slug), {
      message: 'Either id or target_slug is required to identify the record',
      path: ['id'],
    })
);

const booleanQueryParam = z
  .enum(['true', 'false', '1', '0'])
  .optional()
  .transform((val) => val === 'true' || val === '1');

export const contentsQuerySchema = z.object({
  celestial_id: celestialIdSchema.optional(),
  type: contentTypeSchema.optional(),
  subtype: z.string().trim().min(1).max(32).optional(),
  status: contentStatusSchema.optional(),
  visibility: contentVisibilitySchema.optional(),
  language: contentLanguageSchema.optional(),
  tag: z.string().trim().min(1).max(64).optional(),
  slug: slugSchema.optional(),
  q: z.string().trim().min(1).max(200).optional(),
  include_deleted: booleanQueryParam,
  limit: z.coerce.number().int().min(1).max(200).default(100),
  offset: z.coerce.number().int().min(0).default(0),
});

export const adminIndexQuerySchema = z.object({
  include_deleted: booleanQueryParam,
});

export type CreateContentInput = z.infer<typeof createContentSchema>;
export type UpdateContentInput = z.infer<typeof updateContentSchema>;
export type ContentsQueryInput = z.infer<typeof contentsQuerySchema>;

export interface ValidationIssueDetail {
  path: string;
  message: string;
  code: string;
}

export interface FormattedValidationError {
  error: string;
  details: ValidationIssueDetail[];
}

/**
 * Formats a Zod v4 validation error using `error.issues`.
 */
export function formatZodError(error: z.ZodError): FormattedValidationError {
  return {
    error: 'Validation failed',
    details: error.issues.map((issue) => ({
      path: issue.path.map((segment) => String(segment)).join('.'),
      message: issue.message,
      code: issue.code,
    })),
  };
}

/**
 * Generates a URL-safe lowercase ASCII slug from an arbitrary title.
 */
export function generateSlug(title: string): string {
  const asciiBase = title
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120);

  if (asciiBase && SLUG_REGEX.test(asciiBase)) {
    return asciiBase;
  }

  const timestamp = Date.now().toString(36);
  const suffix = randomBytes(3).toString('hex');
  return `entry-${timestamp}-${suffix}`;
}

export interface DbCosmicContentRow {
  id: string;
  slug: string;
  celestial_id: string;
  parent_id: string | null;
  type: ContentType;
  subtype: string | null;
  status: ContentStatus;
  visibility: ContentVisibility;
  language: ContentLanguage;
  title: string;
  summary: string | null;
  content_zh: string | null;
  content_en: string | null;
  source_url: string | null;
  source_name: string | null;
  favicon_url: string | null;
  tags: string[];
  pinned: boolean;
  sort_order: number;
  fetched_at: Date | null;
  deleted_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

export interface DbCosmicIndexRow {
  id: string;
  slug: string;
  celestial_id: string;
  type: ContentType;
  subtype: string | null;
  status: ContentStatus;
  visibility: ContentVisibility;
  language: ContentLanguage;
  title: string;
  summary: string | null;
  tags: string[];
  pinned: boolean;
  sort_order: number;
  source_url: string | null;
  source_name: string | null;
  favicon_url: string | null;
  fetched_at: Date | null;
  updated_at: Date;
}

export function serializeContent(row: DbCosmicContentRow): CosmicContent {
  return {
    id: row.id,
    slug: row.slug,
    celestial_id: row.celestial_id,
    parent_id: row.parent_id,
    type: row.type,
    subtype: row.subtype,
    status: row.status,
    visibility: row.visibility,
    language: row.language,
    title: row.title,
    summary: row.summary,
    content_zh: row.content_zh,
    content_en: row.content_en,
    source_url: row.source_url,
    source_name: row.source_name,
    favicon_url: row.favicon_url,
    tags: [...row.tags],
    pinned: row.pinned,
    sort_order: row.sort_order,
    fetched_at: row.fetched_at ? row.fetched_at.toISOString() : null,
    deleted_at: row.deleted_at ? row.deleted_at.toISOString() : null,
    created_at: row.created_at.toISOString(),
    updated_at: row.updated_at.toISOString(),
  };
}

export function serializeIndexItem(row: DbCosmicIndexRow): CosmicIndexItem {
  return {
    id: row.id,
    slug: row.slug,
    celestial_id: row.celestial_id,
    type: row.type,
    subtype: row.subtype,
    status: row.status,
    visibility: row.visibility,
    language: row.language,
    title: row.title,
    summary: row.summary,
    tags: [...row.tags],
    pinned: row.pinned,
    sort_order: row.sort_order,
    source_url: row.source_url,
    source_name: row.source_name,
    favicon_url: row.favicon_url,
    fetched_at: row.fetched_at ? row.fetched_at.toISOString() : null,
    updated_at: row.updated_at.toISOString(),
  };
}

/**
 * Checks whether a record is allowed in public unauthenticated responses.
 */
export function isVisibleInPublicIndex(
  item: Pick<CosmicContent, 'deleted_at' | 'status' | 'visibility'>
): boolean {
  return (
    item.deleted_at === null &&
    item.status === 'published' &&
    item.visibility !== 'admin_only'
  );
}

/**
 * Strips full Markdown body (`content_zh` / `content_en`) from `public_summary`
 * entries for anonymous visitors, and returns `null` for drafts, `admin_only`,
 * or soft-deleted entries.
 */
export function sanitizeContentForPublic(
  content: CosmicContent
): CosmicContent | null {
  if (!isVisibleInPublicIndex(content)) {
    return null;
  }

  if (content.visibility === 'public_summary') {
    return {
      ...content,
      content_zh: null,
      content_en: null,
    };
  }

  return content;
}

export function filterContentsForPublic(
  items: readonly CosmicContent[]
): CosmicContent[] {
  const result: CosmicContent[] = [];
  for (const item of items) {
    const sanitized = sanitizeContentForPublic(item);
    if (sanitized !== null) {
      result.push(sanitized);
    }
  }
  return result;
}
