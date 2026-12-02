import { cache } from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { CELESTIAL_BY_ID } from '@/data/celestialCatalog';
import { getPrisma } from '@/lib/prisma';
import {
  sanitizeContentForPublic,
  serializeContent,
} from '@/lib/validation';
import type { ContentType, CosmicContent } from '@/types/cosmic';

export const dynamic = 'force-dynamic';

const CONTENT_TYPE_LABELS: Record<ContentType, string> = {
  article: '知识库',
  external: '精选外链',
  repo: '仓库',
  tool: '常用工具',
};

type LangViewMode = 'zh' | 'en' | 'bilingual';

interface ArchiveDetailPageProps {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

interface DetailLoadResult {
  content: CosmicContent | null;
  dbUnavailable: boolean;
}

function normalizeSlugParam(rawSlug: string): string {
  try {
    return decodeURIComponent(rawSlug).trim();
  } catch {
    return rawSlug.trim();
  }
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

function formatDateTime(iso: string): string {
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

function isSafeImageSrc(src: unknown): src is string {
  if (typeof src !== 'string') return false;
  const trimmed = src.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function isSafeLinkHref(href: unknown): href is string {
  if (typeof href !== 'string') return false;
  const trimmed = href.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/') || trimmed.startsWith('#')) return true;
  try {
    const parsed = new URL(trimmed);
    return (
      parsed.protocol === 'https:' ||
      parsed.protocol === 'http:' ||
      parsed.protocol === 'mailto:'
    );
  } catch {
    return false;
  }
}

const MARKDOWN_COMPONENTS: Components = {
  h1: ({ children }) => (
    <h1 className="mt-8 mb-4 border-b border-white/10 pb-2 text-xl font-semibold text-slate-50 sm:text-2xl">
      {children}
    </h1>
  ),
  h2: ({ children }) => (
    <h2 className="mt-7 mb-3 border-b border-white/10 pb-1.5 text-lg font-semibold text-slate-100 sm:text-xl">
      {children}
    </h2>
  ),
  h3: ({ children }) => (
    <h3 className="mt-6 mb-2.5 text-base font-semibold text-sky-100 sm:text-lg">
      {children}
    </h3>
  ),
  h4: ({ children }) => (
    <h4 className="mt-5 mb-2 text-sm font-semibold text-slate-200">{children}</h4>
  ),
  p: ({ children }) => (
    <p className="my-4 text-[15px] leading-7 text-slate-200/95">{children}</p>
  ),
  ul: ({ children }) => (
    <ul className="my-4 list-disc space-y-1.5 pl-6 text-[15px] leading-7 text-slate-200/95">
      {children}
    </ul>
  ),
  ol: ({ children }) => (
    <ol className="my-4 list-decimal space-y-1.5 pl-6 text-[15px] leading-7 text-slate-200/95">
      {children}
    </ol>
  ),
  li: ({ children }) => <li className="pl-1">{children}</li>,
  blockquote: ({ children }) => (
    <blockquote className="my-4 border-l-2 border-sky-300/45 bg-sky-950/20 px-4 py-2 text-slate-300">
      {children}
    </blockquote>
  ),
  hr: () => <hr className="my-7 border-white/10" />,
  a: ({ href, children }) => {
    if (!isSafeLinkHref(href)) {
      return <span className="text-slate-300">{children}</span>;
    }
    const isExternal = href.startsWith('http://') || href.startsWith('https://');
    return (
      <a
        href={href}
        target={isExternal ? '_blank' : undefined}
        rel={isExternal ? 'noopener noreferrer' : undefined}
        className="text-sky-300 underline decoration-sky-300/40 underline-offset-4 transition hover:text-sky-200 hover:decoration-sky-200"
      >
        {children}
      </a>
    );
  },
  img: ({ src, alt }) => {
    if (!isSafeImageSrc(src)) {
      return null;
    }
    return (
      <img
        src={src}
        alt={typeof alt === 'string' ? alt : ''}
        referrerPolicy="no-referrer"
        loading="lazy"
        className="my-5 max-h-[560px] w-auto max-w-full rounded-sm border border-white/10 bg-black/30"
      />
    );
  },
  pre: ({ children }) => (
    <pre className="my-4 overflow-x-auto rounded-sm border border-white/10 bg-black/55 p-4 font-mono text-xs leading-6 text-slate-100">
      {children}
    </pre>
  ),
  code: ({ className, children }) => {
    const isBlock = Boolean(className?.includes('language-'));
    if (isBlock) {
      return <code className="font-mono text-xs text-slate-100">{children}</code>;
    }
    return (
      <code className="rounded-sm border border-white/10 bg-white/[0.06] px-1.5 py-0.5 font-mono text-[0.85em] text-amber-200/95">
        {children}
      </code>
    );
  },
  table: ({ children }) => (
    <div className="my-5 overflow-x-auto rounded-sm border border-white/10">
      <table className="min-w-full divide-y divide-white/10 text-left text-sm">
        {children}
      </table>
    </div>
  ),
  thead: ({ children }) => (
    <thead className="bg-white/[0.04] font-mono text-xs uppercase tracking-[0.12em] text-slate-300">
      {children}
    </thead>
  ),
  tbody: ({ children }) => (
    <tbody className="divide-y divide-white/10 text-slate-200">{children}</tbody>
  ),
  th: ({ children }) => <th className="px-3.5 py-2.5 font-medium">{children}</th>,
  td: ({ children }) => <td className="px-3.5 py-2.5 align-top">{children}</td>,
};

// Deduplicate the identical query made by `generateMetadata` and `ArchiveDetailPage` within one SSR request
const loadPublicContentBySlug = cache(
  async (rawSlug: string): Promise<DetailLoadResult> => {
    const slug = normalizeSlugParam(rawSlug);
    if (!slug || slug.length > 160) {
      return { content: null, dbUnavailable: false };
    }

    if (!process.env.DATABASE_URL?.trim()) {
      return { content: null, dbUnavailable: true };
    }

    try {
      const prisma = getPrisma();
      const row = await prisma.cosmicContent.findFirst({
        where: {
          slug,
          deleted_at: null,
          status: 'published',
          visibility: {
            not: 'admin_only',
          },
        },
      });

      if (!row) {
        return { content: null, dbUnavailable: false };
      }

      const serialized = serializeContent(row);
      const sanitized = sanitizeContentForPublic(serialized);
      return { content: sanitized, dbUnavailable: false };
    } catch {
      return { content: null, dbUnavailable: true };
    }
  }
);

export async function generateMetadata({
  params,
}: ArchiveDetailPageProps): Promise<Metadata> {
  const { slug } = await params;
  const { content, dbUnavailable } = await loadPublicContentBySlug(slug);

  if (dbUnavailable) {
    return {
      title: '档案库暂时离线 · Cosmographia · 宇宙纪实录',
      description: 'Cosmographia（宇宙纪实录）2D 深空只读归档页。',
    };
  }

  if (!content) {
    return {
      title: '未找到星海记录 · Cosmographia · 宇宙纪实录',
      description: '该记录不存在或未公开。',
    };
  }

  const celestial = CELESTIAL_BY_ID[content.celestial_id];
  const title = `${content.title} · Cosmographia · 宇宙纪实录`;
  const description =
    content.summary?.trim() ||
    `${celestial ? `${celestial.nameZh}（${celestial.nameEn}）` : '深空'} · Cosmographia 宇宙纪实录公开档案。`;

  return {
    title,
    description,
    openGraph: {
      title,
      description,
      type: 'article',
      siteName: 'Cosmographia · 宇宙纪实录',
      locale: 'zh_CN',
      publishedTime: content.created_at,
      modifiedTime: content.updated_at,
      tags: content.tags,
    },
    twitter: {
      card: 'summary',
      title,
      description,
    },
  };
}

function resolveLangView(
  requested: string,
  hasZh: boolean,
  hasEn: boolean,
  defaultLanguage: 'zh' | 'en'
): LangViewMode {
  if (hasZh && hasEn) {
    if (requested === 'en' || requested === 'zh' || requested === 'bilingual') {
      return requested;
    }
    return defaultLanguage === 'en' ? 'bilingual' : 'zh';
  }
  if (hasZh) return 'zh';
  return 'en';
}

export default async function ArchiveDetailPage({
  params,
  searchParams,
}: ArchiveDetailPageProps) {
  const [{ slug }, resolvedSearchParams] = await Promise.all([params, searchParams]);
  const { content, dbUnavailable } = await loadPublicContentBySlug(slug);

  if (dbUnavailable) {
    return (
      <div className="min-h-screen bg-[#04060d] px-4 py-12 text-slate-100">
        <div className="mx-auto max-w-3xl">
          <div className="cosmos-glass rounded-sm p-6 sm:p-8">
            <p className="font-mono text-xs uppercase tracking-[0.22em] text-sky-300/80">
              ARCHIVE LINK TEMPORARILY OFFLINE
            </p>
            <h1 className="mt-3 text-xl font-medium text-slate-100">
              深空档案库暂时离线
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-slate-300">
              当前无法连接档案数据库以读取该星海记录，请稍后刷新重试或返回星图归档目录。
            </p>
            <div className="mt-6">
              <Link
                href="/archive"
                className="inline-flex items-center gap-2 rounded-sm border border-sky-300/40 bg-sky-400/15 px-4 py-2 font-mono text-xs uppercase tracking-[0.16em] text-sky-100 transition hover:bg-sky-400/25"
              >
                ← 返回星图归档
              </Link>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!content) {
    notFound();
  }

  const celestial = CELESTIAL_BY_ID[content.celestial_id];
  const hasZh = Boolean(content.content_zh?.trim());
  const hasEn = Boolean(content.content_en?.trim());
  const hasBothLanguages =
    content.visibility === 'public_full' && hasZh && hasEn;
  const requestedLang = readSingleParam(resolvedSearchParams, 'lang');
  const activeLang = resolveLangView(
    requestedLang,
    hasZh,
    hasEn,
    content.language
  );

  const locateIn3DHref = `/?body=${encodeURIComponent(
    content.celestial_id
  )}&post=${encodeURIComponent(content.slug)}&force3d=1`;

  return (
    <div className="min-h-screen bg-[#04060d] text-slate-100">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_at_top,rgba(56,189,248,0.08),transparent_55%),radial-gradient(ellipse_at_bottom_left,rgba(251,191,36,0.04),transparent_50%)]"
      />

      <div className="relative mx-auto max-w-4xl px-4 py-8 sm:px-6 lg:px-8">
        {/* Top Bar */}
        <nav
          aria-label="归档导航"
          className="mb-6 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-center gap-3">
            <Link
              href="/archive"
              className="inline-flex items-center gap-1.5 rounded-sm border border-white/15 bg-white/[0.04] px-3 py-1.5 font-mono text-xs tracking-[0.14em] text-slate-200 transition hover:border-sky-300/40 hover:text-sky-100"
            >
              <span aria-hidden="true">←</span>
              <span>返回星图归档</span>
            </Link>
            <span className="hidden font-mono text-[11px] uppercase tracking-[0.26em] text-slate-500 sm:inline">
              COSMOGRAPHIA
            </span>
          </div>

          {/* Desktop-only 3D Deep Link */}
          <Link
            href={locateIn3DHref}
            className="hidden items-center gap-2 rounded-sm border border-amber-200/35 bg-amber-200/10 px-3.5 py-1.5 font-mono text-xs tracking-[0.14em] text-amber-100 transition hover:border-amber-200/60 hover:bg-amber-200/20 md:inline-flex"
          >
            <span>在 3D 宇宙中定位</span>
            <span aria-hidden="true">↗</span>
          </Link>
        </nav>

        {/* Article / Record Header */}
        <article className="cosmos-glass rounded-sm p-5 sm:p-8">
          <header className="border-b border-white/10 pb-6">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {celestial ? (
                <Link
                  href={`/archive?body=${encodeURIComponent(celestial.id)}`}
                  className="inline-flex items-center gap-2 rounded-sm border border-white/15 bg-white/[0.04] px-2.5 py-1 text-slate-200 transition hover:border-sky-300/40"
                >
                  <span
                    className="inline-block h-2 w-2 rounded-full"
                    style={{ backgroundColor: celestial.themeColor }}
                  />
                  <span>{celestial.nameZh}</span>
                  <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-slate-400">
                    {celestial.nameEn}
                  </span>
                </Link>
              ) : null}

              <span className="rounded-sm border border-sky-300/25 bg-sky-400/10 px-2 py-1 font-mono text-[11px] text-sky-200">
                {CONTENT_TYPE_LABELS[content.type]}
              </span>

              {content.subtype ? (
                <span className="rounded-sm border border-white/10 px-2 py-1 font-mono text-[11px] uppercase text-slate-400">
                  {content.subtype}
                </span>
              ) : null}

              <span className="rounded-sm border border-white/10 px-2 py-1 font-mono text-[11px] uppercase text-slate-400">
                {content.language}
              </span>
            </div>

            <h1 className="mt-4 text-2xl font-semibold leading-tight text-slate-50 sm:text-3xl">
              {content.title}
            </h1>

            {content.summary ? (
              <p className="mt-3 text-sm leading-relaxed text-slate-300 sm:text-base">
                {content.summary}
              </p>
            ) : null}

            <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 font-mono text-[11px] text-slate-400">
              <span>
                UPDATED{' '}
                <time dateTime={content.updated_at}>
                  {formatDateTime(content.updated_at)}
                </time>
              </span>
              {content.fetched_at ? (
                <span>
                  FETCHED{' '}
                  <time dateTime={content.fetched_at}>
                    {formatDateTime(content.fetched_at)}
                  </time>
                </span>
              ) : null}
              {content.source_url ? (
                <a
                  href={content.source_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-sky-300 transition hover:text-sky-200"
                >
                  SOURCE: {content.source_name || content.source_url} ↗
                </a>
              ) : null}
            </div>

            {content.tags.length > 0 ? (
              <div className="mt-4 flex flex-wrap gap-1.5">
                {content.tags.map((tag) => (
                  <Link
                    key={tag}
                    href={`/archive?q=${encodeURIComponent(tag)}`}
                    className="rounded-sm border border-white/10 bg-black/30 px-2 py-0.5 font-mono text-[11px] text-slate-400 transition hover:border-sky-300/35 hover:text-sky-200"
                  >
                    #{tag}
                  </Link>
                ))}
              </div>
            ) : null}
          </header>

          {/* Bilingual Language Switcher (Shown ONLY when both ZH and EN bodies exist) */}
          {hasBothLanguages ? (
            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-sm border border-white/10 bg-black/30 px-3.5 py-2.5">
              <span className="font-mono text-[11px] uppercase tracking-[0.16em] text-slate-400">
                LANGUAGE VIEW
              </span>
              <div className="flex items-center gap-1.5">
                {(
                  [
                    { key: 'en', label: '原文' },
                    { key: 'zh', label: '中文' },
                    { key: 'bilingual', label: '双语对照' },
                  ] as const
                ).map((option) => {
                  const isActive = activeLang === option.key;
                  return (
                    <Link
                      key={option.key}
                      href={`/archive/${encodeURIComponent(content.slug)}?lang=${option.key}`}
                      className={`rounded-sm border px-2.5 py-1 text-xs transition ${
                        isActive
                          ? 'border-sky-300/45 bg-sky-400/15 text-sky-100'
                          : 'border-white/10 bg-white/[0.03] text-slate-300 hover:border-white/25 hover:text-white'
                      }`}
                    >
                      {option.label}
                    </Link>
                  );
                })}
              </div>
            </div>
          ) : null}

          {/* Main Content Body */}
          <div className="mt-6">
            {content.visibility === 'public_summary' ? (
              <div className="rounded-sm border border-amber-200/25 bg-amber-200/[0.06] p-5">
                <p className="font-mono text-xs uppercase tracking-[0.18em] text-amber-200">
                  SUMMARY ONLY · 仅公开摘要
                </p>
                <p className="mt-2 text-sm leading-relaxed text-slate-200">
                  本条精选外链以「仅公开摘要」模式收录，遵循原出处版权规范，完整正文请直接前往原站点阅读。
                </p>
                {content.source_url ? (
                  <a
                    href={content.source_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-4 inline-flex items-center gap-2 rounded-sm border border-sky-300/45 bg-sky-400/15 px-4 py-2 font-mono text-xs tracking-[0.14em] text-sky-100 transition hover:bg-sky-400/25"
                  >
                    <span>前往原文 ({content.source_name || '外部链接'})</span>
                    <span aria-hidden="true">↗</span>
                  </a>
                ) : null}
              </div>
            ) : activeLang === 'bilingual' && hasZh && hasEn ? (
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                <section className="rounded-sm border border-white/10 bg-black/25 p-4">
                  <div className="mb-3 border-b border-white/10 pb-2 font-mono text-[11px] uppercase tracking-[0.18em] text-slate-400">
                    ORIGINAL · EN
                  </div>
                  <ReactMarkdown
                    remarkPlugins={[remarkGfm]}
                    components={MARKDOWN_COMPONENTS}
                  >
                    {content.content_en ?? ''}
                  </ReactMarkdown>
                </section>
                <section className="rounded-sm border border-white/10 bg-black/25 p-4">
                  <div className="mb-3 border-b border-white/10 pb-2 font-mono text-[11px] uppercase tracking-[0.18em] text-sky-300/90">
                    TRANSLATION · 中文
                  </div>
                  <ReactMarkdown
                    remarkPlugins={[remarkGfm]}
                    components={MARKDOWN_COMPONENTS}
                  >
                    {content.content_zh ?? ''}
                  </ReactMarkdown>
                </section>
              </div>
            ) : activeLang === 'en' && hasEn ? (
              <ReactMarkdown
                remarkPlugins={[remarkGfm]}
                components={MARKDOWN_COMPONENTS}
              >
                {content.content_en ?? ''}
              </ReactMarkdown>
            ) : hasZh ? (
              <ReactMarkdown
                remarkPlugins={[remarkGfm]}
                components={MARKDOWN_COMPONENTS}
              >
                {content.content_zh ?? ''}
              </ReactMarkdown>
            ) : hasEn ? (
              <ReactMarkdown
                remarkPlugins={[remarkGfm]}
                components={MARKDOWN_COMPONENTS}
              >
                {content.content_en ?? ''}
              </ReactMarkdown>
            ) : (
              <div className="rounded-sm border border-white/10 bg-black/25 p-5 text-sm text-slate-300">
                <p>本条记录仅包含元数据与摘要。</p>
                {content.source_url ? (
                  <a
                    href={content.source_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-3 inline-flex items-center gap-2 rounded-sm border border-sky-300/40 bg-sky-400/15 px-4 py-2 font-mono text-xs text-sky-100 transition hover:bg-sky-400/25"
                  >
                    <span>访问目标站点</span>
                    <span aria-hidden="true">↗</span>
                  </a>
                ) : null}
              </div>
            )}
          </div>
        </article>

        {/* Associated Celestial Dossier */}
        {celestial ? (
          <aside
            aria-label="关联天体档案"
            className="cosmos-glass mt-6 rounded-sm p-5 sm:p-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
              <div className="flex items-center gap-2.5">
                <span
                  className="inline-block h-2.5 w-2.5 rounded-full"
                  style={{ backgroundColor: celestial.themeColor }}
                />
                <h2 className="text-sm font-medium text-slate-100">
                  关联天体：{celestial.nameZh}
                </h2>
                <span className="font-mono text-xs uppercase tracking-[0.16em] text-slate-400">
                  {celestial.nameEn}
                </span>
              </div>
              <Link
                href={`/archive?body=${encodeURIComponent(celestial.id)}`}
                className="font-mono text-xs text-sky-300 hover:text-sky-200"
              >
                查看该天体全部归档 →
              </Link>
            </div>

            <p className="mt-3 text-sm leading-relaxed text-slate-300">
              {celestial.descriptionZh}
            </p>

            <dl className="mt-4 grid grid-cols-1 gap-3 font-mono text-xs sm:grid-cols-3">
              <div className="rounded-sm border border-white/10 bg-black/25 p-3">
                <dt className="text-[10px] uppercase tracking-[0.16em] text-slate-500">
                  CLASS
                </dt>
                <dd className="mt-1 text-slate-200">
                  {celestial.physical.spectralOrClass}
                </dd>
              </div>
              <div className="rounded-sm border border-white/10 bg-black/25 p-3">
                <dt className="text-[10px] uppercase tracking-[0.16em] text-slate-500">
                  DISTANCE
                </dt>
                <dd className="mt-1 text-slate-200">
                  {celestial.physical.distanceDisplay}
                </dd>
              </div>
              <div className="rounded-sm border border-white/10 bg-black/25 p-3">
                <dt className="text-[10px] uppercase tracking-[0.16em] text-slate-500">
                  MASS
                </dt>
                <dd className="mt-1 text-slate-200">
                  {celestial.physical.massDisplay}
                </dd>
              </div>
            </dl>
          </aside>
        ) : null}

        <footer className="mt-10 border-t border-white/10 pt-5 text-center font-mono text-[11px] text-slate-500">
          COSMOGRAPHIA · 宇宙纪实录 · 2D DEEP-SPACE ARCHIVE
        </footer>
      </div>
    </div>
  );
}
