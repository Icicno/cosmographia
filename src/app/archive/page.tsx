import type { Metadata } from 'next';
import Link from 'next/link';
import {
  CELESTIAL_BY_ID,
  CELESTIAL_CATALOG,
  getCelestialsByView,
} from '@/data/celestialCatalog';
import { getPrisma } from '@/lib/prisma';
import { serializeIndexItem } from '@/lib/validation';
import type { ContentType, CosmicIndexItem } from '@/types/cosmic';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: '星图归档 · Cosmographia · 宇宙纪实录',
  description:
    'Cosmographia（宇宙纪实录）2D 深空只读归档目录：按太阳系与银河深空星域浏览全部公开知识库、精选外链、代码仓库与工具记录。',
  openGraph: {
    title: '星图归档 · Cosmographia · 宇宙纪实录',
    description:
      'Cosmographia（宇宙纪实录）2D 深空只读归档目录：按太阳系与银河深空星域浏览全部公开星海记录。',
    siteName: 'Cosmographia · 宇宙纪实录',
    type: 'website',
    locale: 'zh_CN',
  },
};

const CONTENT_TYPE_LABELS: Record<ContentType, string> = {
  article: '知识库',
  external: '精选外链',
  repo: '仓库',
  tool: '常用工具',
};

const CONTENT_TYPE_CODES: Record<ContentType, string> = {
  article: 'LOG',
  external: 'EXT',
  repo: 'REPO',
  tool: 'TOOL',
};

const VALID_TYPES = new Set<ContentType>(['article', 'external', 'repo', 'tool']);

interface ArchivePageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function readSingleParam(
  params: Record<string, string | string[] | undefined>,
  key: string
): string {
  const raw = params[key];
  if (Array.isArray(raw)) {
    return (raw[0] ?? '').trim();
  }
  return (raw ?? '').trim();
}

function formatDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat('zh-CN', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso.slice(0, 10);
  }
}

interface ArchiveLoadResult {
  items: CosmicIndexItem[];
  dbUnavailable: boolean;
}

const ARCHIVE_LIST_SELECT = {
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

async function loadPublicArchiveItems(): Promise<ArchiveLoadResult> {
  if (!process.env.DATABASE_URL?.trim()) {
    return { items: [], dbUnavailable: true };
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
      // Exclude heavy Markdown body columns (`content_zh` / `content_en`) on the archive listing route
      select: ARCHIVE_LIST_SELECT,
      orderBy: [
        { pinned: 'desc' },
        { sort_order: 'asc' },
        { updated_at: 'desc' },
      ],
    });

    const items = rows.map(serializeIndexItem);
    return { items, dbUnavailable: false };
  } catch {
    return { items: [], dbUnavailable: true };
  }
}

function buildFilterHref(current: {
  q?: string;
  view?: string;
  type?: string;
  body?: string;
}): string {
  const params = new URLSearchParams();
  if (current.q) params.set('q', current.q);
  if (current.view && current.view !== 'all') params.set('view', current.view);
  if (current.type && current.type !== 'all') params.set('type', current.type);
  if (current.body) params.set('body', current.body);
  const qs = params.toString();
  return qs ? `/archive?${qs}` : '/archive';
}

export default async function ArchivePage({ searchParams }: ArchivePageProps) {
  const resolvedSearchParams = await searchParams;
  const query = readSingleParam(resolvedSearchParams, 'q');
  const viewFilter = readSingleParam(resolvedSearchParams, 'view');
  const rawType = readSingleParam(resolvedSearchParams, 'type');
  const typeFilter: ContentType | '' = VALID_TYPES.has(rawType as ContentType)
    ? (rawType as ContentType)
    : '';
  const bodyFilter = readSingleParam(resolvedSearchParams, 'body');
  const reason = readSingleParam(resolvedSearchParams, 'reason');
  const fallback = readSingleParam(resolvedSearchParams, 'fallback');

  const isWebGLFallback =
    reason === 'webgl' ||
    reason === 'webgl2' ||
    fallback === 'webgl' ||
    fallback === 'webgl2';

  const { items: allItems, dbUnavailable } = await loadPublicArchiveItems();

  const countByCelestial = new Map<string, number>();
  for (const item of allItems) {
    countByCelestial.set(
      item.celestial_id,
      (countByCelestial.get(item.celestial_id) ?? 0) + 1
    );
  }

  const normalizedQuery = query.toLowerCase();
  const filteredItems = allItems.filter((item) => {
    const celestial = CELESTIAL_BY_ID[item.celestial_id];

    if (viewFilter === 'solar' && celestial?.viewMode !== 'solar') {
      return false;
    }
    if (viewFilter === 'milky_way' && celestial?.viewMode !== 'milky_way') {
      return false;
    }
    if (typeFilter && item.type !== typeFilter) {
      return false;
    }
    if (bodyFilter && item.celestial_id !== bodyFilter) {
      return false;
    }

    if (normalizedQuery) {
      const haystack = [
        item.title,
        item.summary ?? '',
        item.tags.join(' '),
        celestial?.nameZh ?? '',
        celestial?.nameEn ?? '',
        celestial?.subtitleZh ?? '',
        item.source_name ?? '',
      ]
        .join(' ')
        .toLowerCase();

      if (!haystack.includes(normalizedQuery)) {
        return false;
      }
    }

    return true;
  });

  const solarBodies = getCelestialsByView('solar');
  const milkyWayBodies = getCelestialsByView('milky_way');
  const activeBody = bodyFilter ? CELESTIAL_BY_ID[bodyFilter] : undefined;
  const hasActiveFilters = Boolean(query || viewFilter || typeFilter || bodyFilter);

  return (
    <div className="min-h-screen bg-[#04060d] text-slate-100">
      {/* Subtle deep-space observatory starfield backdrop (pure CSS, zero WebGL) */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_at_top,rgba(56,189,248,0.08),transparent_55%),radial-gradient(ellipse_at_bottom_right,rgba(251,191,36,0.05),transparent_50%)]"
      />

      <div className="relative mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
        {/* Top Observatory Masthead */}
        <header className="cosmos-glass rounded-sm px-5 py-6 sm:px-7">
          <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
            <div>
              <div className="flex flex-wrap items-center gap-3">
                <span className="font-mono text-[11px] uppercase tracking-[0.22em] text-sky-300/80">
                  2D DEEP-SPACE ARCHIVE
                </span>
                <span className="h-3 w-px bg-white/15" aria-hidden="true" />
                <span className="font-mono text-[11px] tracking-[0.16em] text-slate-400">
                  {CELESTIAL_CATALOG.length} CELESTIAL BODIES · {allItems.length} RECORDS
                </span>
              </div>
              <h1 className="mt-2 font-mono text-xl font-medium uppercase tracking-[0.35em] text-slate-50 sm:text-2xl">
                C O S M O G R A P H I A
              </h1>
              <p className="mt-1.5 text-sm font-extralight tracking-[0.3em] text-slate-300">
                宇 宙 纪 实 录
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <Link
                href="/?force3d=1"
                className="hidden items-center gap-2 rounded-sm border border-sky-300/35 bg-sky-400/10 px-3.5 py-2 font-mono text-xs uppercase tracking-[0.16em] text-sky-200 transition hover:border-sky-300/60 hover:bg-sky-400/20 md:inline-flex"
              >
                <span>进入 3D 宇宙探索</span>
                <span aria-hidden="true">↗</span>
              </Link>
            </div>
          </div>

          {isWebGLFallback ? (
            <div
              role="status"
              className="mt-5 rounded-sm border border-amber-200/30 bg-amber-200/10 px-4 py-2.5 text-xs leading-relaxed text-amber-100"
            >
              当前浏览器未开启 WebGL2 硬件加速，已切换至 2D 星图归档模式。您仍可完整检索与阅读所有公开记录。
            </div>
          ) : null}

          {dbUnavailable ? (
            <div
              role="status"
              className="mt-5 rounded-sm border border-sky-300/25 bg-sky-950/40 px-4 py-2.5 text-xs leading-relaxed text-sky-200"
            >
              深空档案库当前处于离线或初始化状态，暂无法加载文章记录；下方仍可浏览全部 23 颗天体星表目录。
            </div>
          ) : null}
        </header>

        {/* Search & Filter Controls (Pure SSR GET Form) */}
        <section
          aria-label="星图归档检索与筛选"
          className="cosmos-glass mt-6 rounded-sm p-4 sm:p-5"
        >
          <form method="GET" action="/archive" className="flex flex-col gap-3 sm:flex-row">
            {viewFilter ? <input type="hidden" name="view" value={viewFilter} /> : null}
            {typeFilter ? <input type="hidden" name="type" value={typeFilter} /> : null}
            {bodyFilter ? <input type="hidden" name="body" value={bodyFilter} /> : null}

            <div className="relative flex-1">
              <label htmlFor="archive-search" className="sr-only">
                搜索星图归档
              </label>
              <input
                id="archive-search"
                type="search"
                name="q"
                defaultValue={query}
                placeholder="检索标题、摘要、标签或天体名称（如：地球、黑洞、Next.js）..."
                className="w-full rounded-sm border border-white/15 bg-black/40 px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-300/50 focus:outline-none"
              />
            </div>

            <div className="flex items-center gap-2">
              <button
                type="submit"
                className="rounded-sm border border-sky-300/40 bg-sky-400/15 px-4 py-2.5 font-mono text-xs uppercase tracking-[0.18em] text-sky-100 transition hover:bg-sky-400/25"
              >
                SEARCH
              </button>
              {hasActiveFilters ? (
                <Link
                  href="/archive"
                  className="rounded-sm border border-white/15 bg-white/5 px-3.5 py-2.5 font-mono text-xs uppercase tracking-[0.16em] text-slate-300 transition hover:border-white/30 hover:text-white"
                >
                  RESET
                </Link>
              ) : null}
            </div>
          </form>

          {/* Domain & Content Type Filter Pills */}
          <div className="mt-4 flex flex-col gap-3 border-t border-white/10 pt-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 font-mono text-[11px] uppercase tracking-[0.16em] text-slate-500">
                DOMAIN
              </span>
              {[
                { key: 'all', label: '全星域' },
                { key: 'solar', label: '太阳系' },
                { key: 'milky_way', label: '银河与深空' },
              ].map((domain) => {
                const active =
                  (domain.key === 'all' && !viewFilter) || viewFilter === domain.key;
                return (
                  <Link
                    key={domain.key}
                    href={buildFilterHref({
                      q: query,
                      view: domain.key === 'all' ? '' : domain.key,
                      type: typeFilter,
                      body: '',
                    })}
                    className={`rounded-sm border px-2.5 py-1 text-xs transition ${
                      active
                        ? 'border-amber-200/40 bg-amber-200/15 text-amber-100'
                        : 'border-white/10 bg-white/[0.03] text-slate-300 hover:border-white/25 hover:text-white'
                    }`}
                  >
                    {domain.label}
                  </Link>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 font-mono text-[11px] uppercase tracking-[0.16em] text-slate-500">
                TYPE
              </span>
              <Link
                href={buildFilterHref({
                  q: query,
                  view: viewFilter,
                  type: '',
                  body: bodyFilter,
                })}
                className={`rounded-sm border px-2.5 py-1 text-xs transition ${
                  !typeFilter
                    ? 'border-sky-300/45 bg-sky-400/15 text-sky-100'
                    : 'border-white/10 bg-white/[0.03] text-slate-300 hover:border-white/25 hover:text-white'
                }`}
              >
                全部
              </Link>
              {(['article', 'external', 'repo', 'tool'] as const).map((t) => {
                const active = typeFilter === t;
                return (
                  <Link
                    key={t}
                    href={buildFilterHref({
                      q: query,
                      view: viewFilter,
                      type: t,
                      body: bodyFilter,
                    })}
                    className={`rounded-sm border px-2.5 py-1 text-xs transition ${
                      active
                        ? 'border-sky-300/45 bg-sky-400/15 text-sky-100'
                        : 'border-white/10 bg-white/[0.03] text-slate-300 hover:border-white/25 hover:text-white'
                    }`}
                  >
                    {CONTENT_TYPE_LABELS[t]}
                  </Link>
                );
              })}
            </div>
          </div>

          {activeBody ? (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-sm border border-white/10 bg-white/[0.03] px-3.5 py-2 text-xs">
              <div className="flex items-center gap-2.5">
                <span
                  className="inline-block h-2.5 w-2.5 rounded-full"
                  style={{ backgroundColor: activeBody.themeColor }}
                />
                <span className="font-medium text-slate-100">{activeBody.nameZh}</span>
                <span className="font-mono text-[11px] uppercase tracking-[0.16em] text-slate-400">
                  {activeBody.nameEn}
                </span>
                <span className="hidden text-slate-400 sm:inline">
                  — {activeBody.subtitleZh}
                </span>
              </div>
              <Link
                href={buildFilterHref({ q: query, view: viewFilter, type: typeFilter })}
                className="font-mono text-[11px] text-sky-300 hover:text-sky-200"
              >
                清除天体筛选 ×
              </Link>
            </div>
          ) : null}
        </section>

        {/* Main Content Grid + Celestial Sidebar */}
        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Records List */}
          <main className="lg:col-span-8">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-mono text-xs uppercase tracking-[0.2em] text-slate-400">
                CATALOG ENTRIES ({filteredItems.length})
              </h2>
              {hasActiveFilters ? (
                <span className="font-mono text-[11px] text-slate-500">
                  FILTERED VIEW
                </span>
              ) : null}
            </div>

            {filteredItems.length === 0 ? (
              <div className="cosmos-glass rounded-sm px-6 py-12 text-center">
                <p className="font-mono text-xs uppercase tracking-[0.22em] text-slate-400">
                  NO SIGNAL DETECTED
                </p>
                <p className="mt-2 text-sm text-slate-300">
                  {dbUnavailable
                    ? '档案库暂时无法连接，请稍后再试。'
                    : hasActiveFilters
                      ? '当前筛选条件下暂无公开星海记录，尝试清空关键词或切换星域。'
                      : '星海档案库尚无公开记录。'}
                </p>
                {hasActiveFilters ? (
                  <Link
                    href="/archive"
                    className="mt-4 inline-flex rounded-sm border border-sky-300/35 bg-sky-400/10 px-4 py-2 font-mono text-xs uppercase tracking-[0.16em] text-sky-200 transition hover:bg-sky-400/20"
                  >
                    查看全部记录
                  </Link>
                ) : null}
              </div>
            ) : (
              <ul className="space-y-3">
                {filteredItems.map((item) => {
                  const celestial = CELESTIAL_BY_ID[item.celestial_id];
                  return (
                    <li
                      key={item.id}
                      className="cosmos-glass group rounded-sm p-4 transition hover:border-sky-300/35 sm:p-5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className="inline-block h-2 w-2 rounded-full"
                            style={{
                              backgroundColor: celestial?.themeColor ?? '#7dd3fc',
                            }}
                          />
                          <Link
                            href={buildFilterHref({ body: item.celestial_id })}
                            className="font-medium text-slate-200 hover:text-sky-200"
                          >
                            {celestial?.nameZh ?? item.celestial_id}
                          </Link>
                          <span className="font-mono uppercase tracking-[0.14em] text-slate-500">
                            {celestial?.nameEn ?? ''}
                          </span>
                          <span className="rounded-sm border border-white/10 bg-white/[0.04] px-1.5 py-0.5 font-mono text-[10px] tracking-[0.14em] text-sky-200/90">
                            {CONTENT_TYPE_CODES[item.type]} · {CONTENT_TYPE_LABELS[item.type]}
                          </span>
                          {item.subtype ? (
                            <span className="rounded-sm border border-white/10 px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-[0.12em] text-slate-400">
                              {item.subtype}
                            </span>
                          ) : null}
                          {item.pinned ? (
                            <span className="rounded-sm border border-amber-200/35 bg-amber-200/10 px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-[0.12em] text-amber-200">
                              PINNED
                            </span>
                          ) : null}
                          {item.visibility === 'public_summary' ? (
                            <span className="rounded-sm border border-white/15 px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
                              摘要模式
                            </span>
                          ) : null}
                        </div>

                        <time
                          dateTime={item.updated_at}
                          className="font-mono text-[11px] text-slate-500"
                        >
                          {formatDate(item.updated_at)}
                        </time>
                      </div>

                      <h3 className="mt-2.5 text-base font-medium leading-snug text-slate-100 group-hover:text-sky-100 sm:text-lg">
                        <Link
                          href={`/archive/${encodeURIComponent(item.slug)}`}
                          className="block focus:outline-none focus:underline"
                        >
                          {item.title}
                        </Link>
                      </h3>

                      {item.summary ? (
                        <p className="mt-2 line-clamp-3 text-sm leading-relaxed text-slate-300/90">
                          {item.summary}
                        </p>
                      ) : null}

                      <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 pt-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {item.tags.slice(0, 6).map((tag) => (
                            <Link
                              key={tag}
                              href={buildFilterHref({ q: tag })}
                              className="rounded-sm border border-white/10 bg-black/30 px-2 py-0.5 font-mono text-[11px] text-slate-400 transition hover:border-sky-300/30 hover:text-sky-200"
                            >
                              #{tag}
                            </Link>
                          ))}
                        </div>

                        <div className="flex items-center gap-3">
                          {item.source_url ? (
                            <a
                              href={item.source_url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="font-mono text-[11px] text-slate-400 transition hover:text-amber-200"
                            >
                              {item.source_name || '原出处'} ↗
                            </a>
                          ) : null}
                          <Link
                            href={`/archive/${encodeURIComponent(item.slug)}`}
                            className="font-mono text-xs tracking-[0.12em] text-sky-300 transition hover:text-sky-100"
                          >
                            阅读详情 →
                          </Link>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </main>

          {/* Celestial Directory Sidebar */}
          <aside className="space-y-5 lg:col-span-4" aria-label="天体星表目录">
            {/* Solar System 13 */}
            <section className="cosmos-glass rounded-sm p-4">
              <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
                <h2 className="font-mono text-xs uppercase tracking-[0.2em] text-amber-200/90">
                  SOLAR SYSTEM · 太阳系
                </h2>
                <span className="font-mono text-[11px] text-slate-500">
                  {solarBodies.length}
                </span>
              </div>
              <ul className="mt-3 grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-1">
                {solarBodies.map((body) => {
                  const count = countByCelestial.get(body.id) ?? 0;
                  const active = bodyFilter === body.id;
                  return (
                    <li key={body.id}>
                      <Link
                        href={buildFilterHref({ body: body.id })}
                        className={`flex items-center justify-between rounded-sm border px-2.5 py-1.5 text-xs transition ${
                          active
                            ? 'border-sky-300/45 bg-sky-400/15 text-sky-100'
                            : 'border-transparent bg-white/[0.02] text-slate-300 hover:border-white/15 hover:bg-white/[0.05] hover:text-white'
                        }`}
                      >
                        <span className="flex items-center gap-2 truncate">
                          <span
                            className="inline-block h-2 w-2 shrink-0 rounded-full"
                            style={{ backgroundColor: body.themeColor }}
                          />
                          <span className="truncate">{body.nameZh}</span>
                          <span className="font-mono text-[10px] text-slate-500">
                            {body.nameEn}
                          </span>
                        </span>
                        <span
                          className={`font-mono text-[11px] ${
                            count > 0 ? 'text-sky-300' : 'text-slate-600'
                          }`}
                        >
                          {count}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </section>

            {/* Milky Way & Deep Sky 10 */}
            <section className="cosmos-glass rounded-sm p-4">
              <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
                <h2 className="font-mono text-xs uppercase tracking-[0.2em] text-sky-300/90">
                  MILKY WAY &amp; DEEP SKY
                </h2>
                <span className="font-mono text-[11px] text-slate-500">
                  {milkyWayBodies.length}
                </span>
              </div>
              <ul className="mt-3 grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-1">
                {milkyWayBodies.map((body) => {
                  const count = countByCelestial.get(body.id) ?? 0;
                  const active = bodyFilter === body.id;
                  return (
                    <li key={body.id}>
                      <Link
                        href={buildFilterHref({ body: body.id })}
                        className={`flex items-center justify-between rounded-sm border px-2.5 py-1.5 text-xs transition ${
                          active
                            ? 'border-sky-300/45 bg-sky-400/15 text-sky-100'
                            : 'border-transparent bg-white/[0.02] text-slate-300 hover:border-white/15 hover:bg-white/[0.05] hover:text-white'
                        }`}
                      >
                        <span className="flex items-center gap-2 truncate">
                          <span
                            className="inline-block h-2 w-2 shrink-0 rounded-full"
                            style={{ backgroundColor: body.themeColor }}
                          />
                          <span className="truncate">{body.nameZh}</span>
                        </span>
                        <span
                          className={`font-mono text-[11px] ${
                            count > 0 ? 'text-sky-300' : 'text-slate-600'
                          }`}
                        >
                          {count}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </section>
          </aside>
        </div>

        {/* Footer Credits (Read-Only, Zero Admin Entry) */}
        <footer className="mt-10 border-t border-white/10 pt-5 text-center font-mono text-[11px] leading-relaxed text-slate-500">
          <p>
            COSMOGRAPHIA · 宇宙纪实录 · 2D DEEP-SPACE ARCHIVE
          </p>
          <p className="mt-1 text-[10px] text-slate-600">
            Data &amp; Imagery Credits: Solar System Scope (CC BY 4.0) · NASA · ESA / Hubble &amp; JWST · HYG Star Database
          </p>
        </footer>
      </div>
    </div>
  );
}
