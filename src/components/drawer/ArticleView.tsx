'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Image from 'next/image';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  ArrowLeft,
  BookOpen,
  Calendar,
  Check,
  Copy,
  ExternalLink,
  List,
  Pin,
  Share2,
  X,
  ZoomIn,
} from 'lucide-react';
import type { CosmicContent } from '@/types/cosmic';

export interface ArticleViewProps {
  items: readonly CosmicContent[];
  activeItem: CosmicContent | null;
  activeSlug: string | null;
  isLoadingDetail?: boolean;
  isAdmin: boolean;
  accentColor: string;
  reducedMotion?: boolean;
  onSelectSlug: (slug: string | null) => void;
}

interface TocHeading {
  id: string;
  level: number;
  text: string;
}

interface LightboxImage {
  src: string;
  alt: string;
}

function stripInlineMarkdown(raw: string): string {
  return raw
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/(\*\*|__|\*|_)(.*?)\1/g, '$2')
    .trim();
}

function slugifyHeading(text: string): string {
  const normalized = text
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-');
  return normalized ? `toc-${normalized}` : 'toc-section';
}

function extractHeadings(markdown: string): TocHeading[] {
  const lines = markdown.split(/\r?\n/);
  const headings: TocHeading[] = [];
  let inFence = false;
  let fenceChar = '';

  for (const line of lines) {
    const fenceMatch = line.match(/^\s*(`{3,}|~{3,})/);
    if (fenceMatch && fenceMatch[1]) {
      const ch = fenceMatch[1][0] ?? '`';
      if (!inFence) {
        inFence = true;
        fenceChar = ch;
      } else if (ch === fenceChar) {
        inFence = false;
        fenceChar = '';
      }
      continue;
    }

    if (inFence) {
      continue;
    }

    const match = line.match(/^(#{1,4})\s+(.+?)\s*#*$/);
    if (match && match[1] && match[2]) {
      const level = match[1].length;
      const text = stripInlineMarkdown(match[2]);
      if (text) {
        headings.push({
          id: slugifyHeading(text),
          level,
          text,
        });
      }
    }
  }

  return headings;
}

function extractNodeText(node: React.ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') {
    return String(node);
  }
  if (Array.isArray(node)) {
    return node.map(extractNodeText).join('');
  }
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
    return extractNodeText(node.props.children);
  }
  return '';
}

function getSafeHref(rawHref: string | undefined): string | null {
  if (!rawHref) return null;
  const trimmed = rawHref.trim();
  if (trimmed.startsWith('/') || trimmed.startsWith('#')) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (
      parsed.protocol === 'http:' ||
      parsed.protocol === 'https:' ||
      parsed.protocol === 'mailto:'
    ) {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function getSafeImgSrc(rawSrc: unknown): string | null {
  if (typeof rawSrc !== 'string') return null;
  const trimmed = rawSrc.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/')) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const tagName = target.tagName;
  if (
    tagName === 'INPUT' ||
    tagName === 'TEXTAREA' ||
    tagName === 'SELECT' ||
    target.isContentEditable
  ) {
    return true;
  }
  return Boolean(target.closest('[contenteditable="true"]'));
}

function formatDate(iso: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toISOString().slice(0, 10);
}

async function copyTextSafe(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }

  if (typeof document === 'undefined') {
    return false;
  }
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.select();
  const ok = document.execCommand('copy');
  document.body.removeChild(textarea);
  return ok;
}

function MarkdownCodeBlock({
  children,
}: {
  children?: React.ReactNode;
}): React.ReactElement {
  const [copied, setCopied] = useState(false);

  let language = 'text';
  let codeText = '';

  const childArray = React.Children.toArray(children);
  const firstChild = childArray[0];
  if (
    React.isValidElement<{ className?: string; children?: React.ReactNode }>(
      firstChild
    )
  ) {
    const className = firstChild.props.className ?? '';
    const langMatch = className.match(/language-([\w-]+)/);
    if (langMatch && langMatch[1]) {
      language = langMatch[1];
    }
    codeText = extractNodeText(firstChild.props.children).replace(/\n$/, '');
  } else {
    codeText = extractNodeText(children).replace(/\n$/, '');
  }

  const handleCopyCode = async () => {
    const ok = await copyTextSafe(codeText);
    if (!ok) return;
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="my-4 overflow-hidden rounded-sm border border-white/10 bg-[#050811]/90">
      <div className="flex items-center justify-between border-b border-white/10 bg-white/[0.03] px-3 py-1.5">
        <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-slate-400">
          {language}
        </span>
        <button
          type="button"
          onClick={() => void handleCopyCode()}
          className="inline-flex items-center gap-1 rounded-sm border border-white/10 bg-white/[0.04] px-2 py-0.5 font-mono text-[10px] text-slate-300 transition-colors hover:border-sky-300/40 hover:text-sky-100"
        >
          {copied ? (
            <>
              <Check className="h-3 w-3 text-emerald-300" />
              <span className="text-emerald-200">已复制</span>
            </>
          ) : (
            <>
              <Copy className="h-3 w-3" />
              <span>复制代码</span>
            </>
          )}
        </button>
      </div>
      <pre className="overflow-x-auto p-3.5 font-mono text-xs leading-relaxed text-slate-200">
        {children}
      </pre>
    </div>
  );
}

export function ArticleView({
  items,
  activeItem,
  activeSlug,
  isLoadingDetail = false,
  isAdmin,
  accentColor,
  reducedMotion = false,
  onSelectSlug,
}: ArticleViewProps): React.ReactElement {
  const [tocOpen, setTocOpen] = useState(true);
  const [shareCopiedSlug, setShareCopiedSlug] = useState<string | null>(null);
  const [lightboxImage, setLightboxImage] = useState<LightboxImage | null>(null);

  const displayedArticle = useMemo(() => {
    if (activeItem) return activeItem;
    if (!activeSlug && items.length === 1) {
      return items[0] ?? null;
    }
    return null;
  }, [activeItem, activeSlug, items]);

  const markdownSource = useMemo(() => {
    if (!displayedArticle) return '';
    return (
      displayedArticle.content_zh ??
      displayedArticle.content_en ??
      displayedArticle.summary ??
      ''
    );
  }, [displayedArticle]);

  const headings = useMemo(
    () => extractHeadings(markdownSource),
    [markdownSource]
  );

  // Capture-phase Escape handler so lightbox closes without closing InspectDrawer
  useEffect(() => {
    if (!lightboxImage) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (isEditableElement(event.target)) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        setLightboxImage(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [lightboxImage]);

  const markdownComponents = useMemo<Components>(
    () => ({
      h1: ({ children }) => {
        const id = slugifyHeading(extractNodeText(children));
        return (
          <h1
            id={id}
            className="mt-6 mb-3 scroll-mt-4 border-b border-white/10 pb-2 text-xl font-semibold tracking-wide text-slate-100"
          >
            {children}
          </h1>
        );
      },
      h2: ({ children }) => {
        const id = slugifyHeading(extractNodeText(children));
        return (
          <h2
            id={id}
            className="mt-6 mb-2.5 scroll-mt-4 text-lg font-semibold text-slate-100"
          >
            {children}
          </h2>
        );
      },
      h3: ({ children }) => {
        const id = slugifyHeading(extractNodeText(children));
        return (
          <h3
            id={id}
            className="mt-5 mb-2 scroll-mt-4 text-base font-medium text-slate-100"
          >
            {children}
          </h3>
        );
      },
      h4: ({ children }) => {
        const id = slugifyHeading(extractNodeText(children));
        return (
          <h4
            id={id}
            className="mt-4 mb-1.5 scroll-mt-4 font-mono text-sm font-medium text-slate-200"
          >
            {children}
          </h4>
        );
      },
      p: ({ children }) => (
        <p className="my-3 text-sm leading-7 text-slate-300">{children}</p>
      ),
      ul: ({ children }) => (
        <ul className="my-3 list-disc space-y-1.5 pl-5 text-sm leading-7 text-slate-300">
          {children}
        </ul>
      ),
      ol: ({ children }) => (
        <ol className="my-3 list-decimal space-y-1.5 pl-5 text-sm leading-7 text-slate-300">
          {children}
        </ol>
      ),
      li: ({ children }) => <li className="pl-1">{children}</li>,
      blockquote: ({ children }) => (
        <blockquote className="my-4 border-l-2 border-sky-300/45 bg-white/[0.025] py-2 pr-3 pl-4 text-sm italic text-slate-300">
          {children}
        </blockquote>
      ),
      hr: () => <hr className="my-5 border-white/10" />,
      a: ({ href, children }) => {
        const safe = getSafeHref(href);
        if (!safe) {
          return <span className="text-slate-300 underline">{children}</span>;
        }
        const isExternal = safe.startsWith('http://') || safe.startsWith('https://');
        return (
          <a
            href={safe}
            target={isExternal ? '_blank' : undefined}
            rel={isExternal ? 'noopener noreferrer' : undefined}
            className="text-sky-300 underline decoration-sky-300/40 underline-offset-4 transition-colors hover:text-sky-200"
          >
            {children}
          </a>
        );
      },
      pre: ({ children }) => <MarkdownCodeBlock>{children}</MarkdownCodeBlock>,
      code: ({ className, children }) => {
        const isFenced = Boolean(className?.includes('language-'));
        if (isFenced) {
          return <code className={className}>{children}</code>;
        }
        return (
          <code className="rounded-sm bg-white/10 px-1.5 py-0.5 font-mono text-[12px] text-amber-200">
            {children}
          </code>
        );
      },
      img: ({ src, alt }) => {
        const safeSrc = getSafeImgSrc(src);
        if (!safeSrc) return null;
        const altText = alt ?? '';
        return (
          <span className="my-4 block">
            <button
              type="button"
              onClick={() => setLightboxImage({ src: safeSrc, alt: altText })}
              className="group relative block w-full overflow-hidden rounded-sm border border-white/10 bg-black/40 text-left focus:outline-none focus:ring-1 focus:ring-sky-300/60"
            >
              <Image
                src={safeSrc}
                alt={altText}
                width={1200}
                height={800}
                unoptimized
                referrerPolicy="no-referrer"
                className="mx-auto max-h-[380px] h-auto w-auto object-contain transition-transform duration-300 group-hover:scale-[1.01]"
              />
              <span className="absolute right-2.5 bottom-2.5 inline-flex items-center gap-1 rounded-sm border border-white/15 bg-[rgba(10,14,24,0.85)] px-2 py-1 font-mono text-[10px] text-slate-200 opacity-0 transition-opacity group-hover:opacity-100">
                <ZoomIn className="h-3 w-3" />
                点击放大
              </span>
            </button>
            {altText && (
              <span className="mt-1.5 block text-center font-mono text-[11px] text-slate-500">
                {altText}
              </span>
            )}
          </span>
        );
      },
      table: ({ children }) => (
        <div className="my-4 overflow-x-auto rounded-sm border border-white/10">
          <table className="w-full border-collapse text-left text-xs">
            {children}
          </table>
        </div>
      ),
      thead: ({ children }) => (
        <thead className="border-b border-white/15 bg-white/[0.04] font-mono text-[11px] uppercase tracking-wider text-slate-300">
          {children}
        </thead>
      ),
      th: ({ children }) => <th className="px-3 py-2 font-medium">{children}</th>,
      td: ({ children }) => (
        <td className="border-t border-white/[0.07] px-3 py-2 text-slate-300">
          {children}
        </td>
      ),
    }),
    []
  );

  const handleCopyShareLink = async (slug: string) => {
    const shareUrl =
      typeof window !== 'undefined'
        ? `${window.location.origin}/archive/${slug}`
        : `/archive/${slug}`;
    const ok = await copyTextSafe(shareUrl);
    if (!ok) return;
    setShareCopiedSlug(slug);
    window.setTimeout(() => {
      setShareCopiedSlug((current) => (current === slug ? null : current));
    }, 2000);
  };

  const scrollToHeading = (id: string) => {
    if (typeof document === 'undefined') return;
    const target = document.getElementById(id);
    if (!target) return;
    target.scrollIntoView({
      behavior: reducedMotion ? 'auto' : 'smooth',
      block: 'start',
    });
  };

  // Loading detail state for deep-linked slug not yet present in list
  if (!displayedArticle && activeSlug && isLoadingDetail) {
    return (
      <div className="space-y-3 py-4">
        <div className="h-5 w-2/3 animate-pulse rounded-sm bg-white/10" />
        <div className="h-3 w-full animate-pulse rounded-sm bg-white/5" />
        <div className="h-3 w-5/6 animate-pulse rounded-sm bg-white/5" />
        <div className="h-32 w-full animate-pulse rounded-sm bg-white/5" />
      </div>
    );
  }

  // Directory List Mode
  if (!displayedArticle) {
    return (
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <span className="font-mono text-[11px] uppercase tracking-[0.2em] text-slate-400">
            KNOWLEDGE ARCHIVE // 知识库目录
          </span>
          <span className="font-mono text-[11px] text-slate-500">
            {items.length} 篇
          </span>
        </div>

        <div className="space-y-2.5">
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectSlug(item.slug)}
              className="group block w-full rounded-sm border border-white/10 bg-white/[0.03] p-4 text-left transition-colors hover:border-sky-300/40 hover:bg-white/[0.06]"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <BookOpen
                    className="h-3.5 w-3.5 opacity-80"
                    style={{ color: accentColor }}
                  />
                  {item.pinned && (
                    <span className="inline-flex items-center gap-1 rounded-sm border border-amber-200/35 bg-amber-200/10 px-1.5 py-0.5 font-mono text-[10px] text-amber-200">
                      <Pin className="h-2.5 w-2.5" />
                      PINNED
                    </span>
                  )}
                  {isAdmin &&
                    (item.status === 'draft' ||
                      item.visibility !== 'public_full') && (
                      <span className="rounded-sm border border-amber-200/35 bg-amber-200/10 px-1.5 py-0.5 font-mono text-[10px] uppercase text-amber-200">
                        {item.status === 'draft' ? 'DRAFT' : item.visibility}
                      </span>
                    )}
                </div>
                <span className="font-mono text-[11px] text-slate-500">
                  {formatDate(item.updated_at)}
                </span>
              </div>

              <h3 className="mt-2 text-base font-medium text-slate-100 transition-colors group-hover:text-sky-200">
                {item.title}
              </h3>

              {item.summary && (
                <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-slate-400">
                  {item.summary}
                </p>
              )}

              {item.tags.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {item.tags.map((tag) => (
                    <span
                      key={tag}
                      className="rounded-sm border border-white/10 bg-white/[0.03] px-1.5 py-0.5 font-mono text-[10px] text-slate-400"
                    >
                      #{tag}
                    </span>
                  ))}
                </div>
              )}
            </button>
          ))}
        </div>
      </div>
    );
  }

  // Article Detail Mode
  const isShareCopied = shareCopiedSlug === displayedArticle.slug;
  const archivePath = `/archive/${displayedArticle.slug}`;

  return (
    <div className="space-y-4">
      {/* Top Action Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
        <div className="flex items-center gap-2">
          {items.length > 1 && (
            <button
              type="button"
              onClick={() => onSelectSlug(null)}
              className="inline-flex items-center gap-1 rounded-sm border border-white/10 bg-white/[0.04] px-2.5 py-1 font-mono text-[11px] text-slate-300 transition-colors hover:border-sky-300/40 hover:text-sky-100"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>目录 ({items.length})</span>
            </button>
          )}

          {displayedArticle.pinned && (
            <span className="inline-flex items-center gap-1 rounded-sm border border-amber-200/35 bg-amber-200/10 px-1.5 py-0.5 font-mono text-[10px] text-amber-200">
              <Pin className="h-2.5 w-2.5" />
              PINNED
            </span>
          )}

          {isAdmin &&
            (displayedArticle.status === 'draft' ||
              displayedArticle.visibility !== 'public_full') && (
              <span className="rounded-sm border border-amber-200/35 bg-amber-200/10 px-1.5 py-0.5 font-mono text-[10px] uppercase text-amber-200">
                {displayedArticle.status === 'draft'
                  ? 'DRAFT'
                  : displayedArticle.visibility}
              </span>
            )}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => void handleCopyShareLink(displayedArticle.slug)}
            className="inline-flex items-center gap-1.5 rounded-sm border border-white/15 bg-white/[0.04] px-2.5 py-1 font-mono text-[11px] text-slate-200 transition-colors hover:border-sky-300/45 hover:bg-sky-300/10 hover:text-sky-100"
          >
            {isShareCopied ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-300" />
                <span className="text-emerald-200">已复制分享链</span>
              </>
            ) : (
              <>
                <Share2 className="h-3.5 w-3.5" />
                <span>复制分享链</span>
              </>
            )}
          </button>

          <a
            href={archivePath}
            target="_blank"
            rel="noopener noreferrer"
            title="在独立归档页中打开"
            className="inline-flex items-center gap-1 rounded-sm border border-white/10 bg-white/[0.03] px-2 py-1 font-mono text-[11px] text-slate-400 transition-colors hover:border-white/25 hover:text-slate-100"
          >
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>
      </div>

      {/* Article Header */}
      <header className="space-y-2.5">
        <h2 className="text-xl font-semibold leading-snug text-slate-100">
          {displayedArticle.title}
        </h2>

        <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] text-slate-400">
          <span className="inline-flex items-center gap-1">
            <Calendar className="h-3 w-3 opacity-70" />
            更新于 {formatDate(displayedArticle.updated_at)}
          </span>
          <span className="text-slate-600">|</span>
          <span className="truncate text-slate-500">{archivePath}</span>
        </div>

        {displayedArticle.summary && (
          <p className="rounded-sm border-l-2 border-white/20 bg-white/[0.025] px-3.5 py-2.5 text-sm leading-relaxed text-slate-300">
            {displayedArticle.summary}
          </p>
        )}

        {displayedArticle.tags.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-0.5">
            {displayedArticle.tags.map((tag) => (
              <span
                key={tag}
                className="rounded-sm border border-white/10 bg-white/[0.03] px-2 py-0.5 font-mono text-[10px] text-slate-400"
              >
                #{tag}
              </span>
            ))}
          </div>
        )}
      </header>

      {/* Auto-generated Table of Contents */}
      {headings.length >= 2 && (
        <nav
          aria-label="文章目录"
          className="rounded-sm border border-white/10 bg-white/[0.025]"
        >
          <button
            type="button"
            onClick={() => setTocOpen((prev) => !prev)}
            className="flex w-full items-center justify-between px-3.5 py-2 text-left"
          >
            <span className="inline-flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-[0.18em] text-slate-300">
              <List className="h-3.5 w-3.5 text-sky-300/80" />
              TOC // 目录 ({headings.length})
            </span>
            <span className="font-mono text-[10px] text-slate-500">
              {tocOpen ? '收起' : '展开'}
            </span>
          </button>

          {tocOpen && (
            <ul className="space-y-1 border-t border-white/10 px-3.5 py-2.5">
              {headings.map((heading, idx) => (
                <li
                  key={`${heading.id}-${idx}`}
                  style={{ paddingLeft: `${Math.max(0, heading.level - 1) * 12}px` }}
                >
                  <button
                    type="button"
                    onClick={() => scrollToHeading(heading.id)}
                    className="w-full truncate text-left text-xs text-slate-400 transition-colors hover:text-sky-200"
                  >
                    <span className="mr-1.5 font-mono text-[10px] text-slate-600">
                      {'#'.repeat(heading.level)}
                    </span>
                    {heading.text}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </nav>
      )}

      {/* Markdown Body (react-markdown + remark-gfm, NO rehype-raw) */}
      <article className="pb-6">
        <ReactMarkdown
          remarkPlugins={[remarkGfm]}
          components={markdownComponents}
        >
          {markdownSource}
        </ReactMarkdown>
      </article>

      {/* Image Lightbox */}
      {lightboxImage && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="图片预览灯箱"
          onClick={() => setLightboxImage(null)}
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/85 p-6 backdrop-blur-md"
        >
          <button
            type="button"
            onClick={() => setLightboxImage(null)}
            aria-label="关闭图片预览"
            className="fixed top-5 right-5 inline-flex items-center gap-1.5 rounded-sm border border-white/20 bg-[rgba(10,14,24,0.85)] px-3 py-1.5 font-mono text-xs text-slate-200 transition-colors hover:border-sky-300/50 hover:text-white"
          >
            <X className="h-4 w-4" />
            <span>ESC</span>
          </button>

          <figure
            onClick={(event) => event.stopPropagation()}
            className="flex max-h-[88vh] max-w-[90vw] flex-col items-center gap-3"
          >
            <Image
              src={lightboxImage.src}
              alt={lightboxImage.alt}
              width={1600}
              height={1200}
              unoptimized
              referrerPolicy="no-referrer"
              className="max-h-[80vh] max-w-full h-auto w-auto rounded-sm border border-white/15 object-contain shadow-2xl"
            />
            {lightboxImage.alt && (
              <figcaption className="font-mono text-xs text-slate-300">
                {lightboxImage.alt}
              </figcaption>
            )}
          </figure>
        </div>
      )}
    </div>
  );
}

export default ArticleView;
