import type { MetadataRoute } from 'next';
import { getPrisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

function resolveSiteBaseUrl(): string {
  const configured =
    process.env.NEXT_PUBLIC_SITE_URL?.trim() ||
    process.env.SITE_URL?.trim() ||
    'https://cosmographia.space';

  return configured.replace(/\/+$/, '');
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = resolveSiteBaseUrl();
  const now = new Date();

  const baseEntries: MetadataRoute.Sitemap = [
    {
      url: `${baseUrl}/`,
      lastModified: now,
      changeFrequency: 'weekly',
      priority: 1.0,
    },
    {
      url: `${baseUrl}/archive`,
      lastModified: now,
      changeFrequency: 'daily',
      priority: 0.9,
    },
  ];

  if (!process.env.DATABASE_URL?.trim()) {
    return baseEntries;
  }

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
      select: {
        slug: true,
        updated_at: true,
      },
      orderBy: [{ updated_at: 'desc' }],
    });

    const archiveEntries: MetadataRoute.Sitemap = rows.map((row) => ({
      url: `${baseUrl}/archive/${encodeURIComponent(row.slug)}`,
      lastModified: row.updated_at,
      changeFrequency: 'weekly',
      priority: 0.7,
    }));

    return [...baseEntries, ...archiveEntries];
  } catch {
    return baseEntries;
  }
}
