'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Image from 'next/image';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  ArrowLeft,
  CalendarClock,
  Check,
  Copy,
  ExternalLink,
  Globe,
  Languages,
  Lock,
  Pin,
  Share2,
  ShieldAlert,
  X,
  ZoomIn,
} from 'lucide-react';
import type { CosmicContent } from '@/types/cosmic';
import { slugifyHeading } from '@/lib/markdownToc';

export interface ExternalViewProps {
  items: readonly CosmicContent[];
  activeItem: CosmicContent | null;
  activeSlug: string | null;
  isLoadingDetail?: boolean;
  isAdmin: boolean;
  accentColor: string;
  onSelectSlug: (slug: string | null) => void;
  onLangModeChange?: (mode: 'en' | 'zh' | 'bilingual') => void;
}

type LangDisplayMode = 'en' | 'zh' | 'bilingual';

interface LightboxImage {
  src: string;
  alt: string;
}

function getSafeHttpUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) return null;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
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
  return getSafeHttpUrl(trimmed);
}

function extractSourceLabel(item: CosmicContent): string {
  if (item.source_name?.trim()) {
    return item.source_name.trim();
  }
  const safeUrl = getSafeHttpUrl(item.source_url);
  if (!safeUrl) return 'External Source';
  try {
    return new URL(safeUrl).hostname.replace(/^www\./, '');
  } catch {
    return 'External Source';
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

function formatFetchedAt(iso: string | null): string {
  if (!iso) return '未记录抓取日期';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '未记录抓取日期';
  return date.toISOString().slice(0, 10);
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
  if (typeof document === 'undefined') return false;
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

function ExternalCodeBlock({
  children,
}: {
  children?: React.ReactNode;
}): React.ReactElement {
  const [copied, setCopied] = useState(false);

  const firstChild = React.Children.toArray(children)[0];
  let language = 'text';
  let codeText = '';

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

  const handleCopy = async () => {
    const ok = await copyTextSafe(codeText);
    if (!ok) return;
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="my-3.5 overflow-hidden rounded-sm border border-white/10 bg-[#050811]/90">
      <div className="flex items-center justify-between border-b border-white/10 bg-white/[0.03] px-3 py-1">
        <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-slate-400">
          {language}
        </span>
        <button
          type="button"
          onClick={() => void handleCopy()}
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
              <span>复制</span>
            </>
          )}
        </button>
      </div>
      <pre className="overflow-x-auto p-3 font-mono text-xs leading-relaxed text-slate-200">
        {children}
      </pre>
    </div>
  );
}

export function ExternalView({
  items,
  activeItem,
  activeSlug,
  isLoadingDetail = false,
  isAdmin,
  accentColor,
  onSelectSlug,
  onLangModeChange,
}: ExternalViewProps): React.ReactElement {
  const [langModeById, setLangModeById] = useState<
    Record<string, LangDisplayMode>
  >({});
  const [shareCopiedSlug, setShareCopiedSlug] = useState<string | null>(null);
  const [lightboxImage, setLightboxImage] = useState<LightboxImage | null>(null);

  const displayedItem = useMemo(() => {
    if (activeItem) return activeItem;
    if (!activeSlug && items.length === 1) {
      return items[0] ?? null;
    }
    return null;
  }, [activeItem, activeSlug, items]);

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
          <h2
            id={id}
            data-toc-heading="true"
            className="mt-5 mb-2.5 scroll-mt-4 border-b border-white/10 pb-1.5 text-lg font-semibold text-slate-100"
          >
            {children}
          </h2>
        );
      },
      h2: ({ children }) => {
        const id = slugifyHeading(extractNodeText(children));
        return (
          <h3
            id={id}
            data-toc-heading="true"
            className="mt-5 mb-2 scroll-mt-4 text-base font-semibold text-slate-100"
          >
            {children}
          </h3>
        );
      },
      h3: ({ children }) => {
        const id = slugifyHeading(extractNodeText(children));
        return (
          <h4
            id={id}
            data-toc-heading="true"
            className="mt-4 mb-1.5 scroll-mt-4 text-sm font-medium text-slate-200"
          >
            {children}
          </h4>
        );
      },
      h4: ({ children }) => {
        const id = slugifyHeading(extractNodeText(children));
        return (
          <h4
            id={id}
            data-toc-heading="true"
            className="mt-3.5 mb-1 scroll-mt-4 font-mono text-xs font-medium text-slate-300"
          >
            {children}
          </h4>
        );
      },
      p: ({ children }) => (
        <p className="my-2.5 text-sm leading-7 text-slate-300">{children}</p>
      ),
      ul: ({ children }) => (
        <ul className="my-2.5 list-disc space-y-1.5 pl-5 text-sm leading-7 text-slate-300">
          {children}
        </ul>
      ),
      ol: ({ children }) => (
        <ol className="my-2.5 list-decimal space-y-1.5 pl-5 text-sm leading-7 text-slate-300">
          {children}
        </ol>
      ),
      blockquote: ({ children }) => (
        <blockquote className="my-3.5 border-l-2 border-amber-200/40 bg-white/[0.025] py-2 pr-3 pl-4 text-sm italic text-slate-300">
          {children}
        </blockquote>
      ),
      hr: () => <hr className="my-4 border-white/10" />,
      a: ({ href, children }) => {
        const safe = getSafeHttpUrl(href);
        if (!safe) {
          return <span className="text-slate-300 underline">{children}</span>;
        }
        return (
          <a
            href={safe}
            target="_blank"
            rel="noopener noreferrer"
            className="text-sky-300 underline decoration-sky-300/40 underline-offset-4 transition-colors hover:text-sky-200"
          >
            {children}
          </a>
        );
      },
      pre: ({ children }) => <ExternalCodeBlock>{children}</ExternalCodeBlock>,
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
          <span className="my-3.5 block">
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
                className="mx-auto max-h-[360px] h-auto w-auto object-contain transition-transform duration-300 group-hover:scale-[1.01]"
              />
              <span className="absolute right-2.5 bottom-2.5 inline-flex items-center gap-1 rounded-sm border border-white/15 bg-[rgba(10,14,24,0.85)] px-2 py-1 font-mono text-[10px] text-slate-200 opacity-0 transition-opacity group-hover:opacity-100">
                <ZoomIn className="h-3 w-3" />
                放大
              </span>
            </button>
            {altText && (
              <span className="mt-1 block text-center font-mono text-[11px] text-slate-500">
                {altText}
              </span>
            )}
          </span>
        );
      },
      table: ({ children }) => (
        <div className="my-3.5 overflow-x-auto rounded-sm border border-white/10">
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

  if (!displayedItem && activeSlug && isLoadingDetail) {
    return (
      <div className="space-y-3 py-4">
        <div className="h-14 w-full animate-pulse rounded-sm bg-white/10" />
        <div className="h-5 w-3/4 animate-pulse rounded-sm bg-white/10" />
        <div className="h-32 w-full animate-pulse rounded-sm bg-white/5" />
      </div>
    );
  }

  // Curated External Links List Mode
  if (!displayedItem) {
    return (
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <span className="font-mono text-[11px] uppercase tracking-[0.2em] text-slate-400">
            CURATED EXTERNAL // 精选外链存档
          </span>
          <span className="font-mono text-[11px] text-slate-500">
            {items.length} 篇
          </span>
        </div>

        <div className="space-y-2.5">
          {items.map((item) => {
            const sourceLabel = extractSourceLabel(item);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectSlug(item.slug)}
                className="group block w-full rounded-sm border border-white/10 bg-white/[0.03] p-4 text-left transition-colors hover:border-sky-300/40 hover:bg-white/[0.06]"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-300"
                      style={{ color: accentColor }}
                    >
                      <Globe className="h-3 w-3" />
                      {sourceLabel}
                    </span>

                    <span className="rounded-sm border border-white/10 bg-white/[0.04] px-1.5 py-0.5 font-mono text-[10px] uppercase text-slate-400">
                      {item.language === 'en' ? 'EN' : 'ZH'}
                    </span>

                    {item.visibility === 'public_summary' && (
                      <span className="rounded-sm border border-amber-200/30 bg-amber-200/10 px-1.5 py-0.5 font-mono text-[10px] text-amber-200">
                        仅摘要
                      </span>
                    )}

                    {isAdmin && item.visibility === 'admin_only' && (
                      <span className="rounded-sm border border-amber-200/40 bg-amber-200/15 px-1.5 py-0.5 font-mono text-[10px] uppercase text-amber-200">
                        ADMIN ONLY
                      </span>
                    )}

                    {item.pinned && (
                      <Pin className="h-3 w-3 text-amber-200/80" />
                    )}
                  </div>

                  <span className="font-mono text-[10px] text-slate-500">
                    抓取于 {formatFetchedAt(item.fetched_at)}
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
            );
          })}
        </div>
      </div>
    );
  }

  // Strict defense-in-depth visibility enforcement for admin_only
  if (displayedItem.visibility === 'admin_only' && !isAdmin) {
    return (
      <div className="rounded-sm border border-white/15 bg-white/[0.03] p-6 text-center">
        <Lock className="mx-auto h-6 w-6 text-slate-400" />
        <p className="mt-3 text-sm font-medium text-slate-200">
          该外链存档仅对管理员可见
        </p>
        <p className="mt-1 text-xs text-slate-400">
          当前处于公开访客态，无法访问受保护的私人摘录。
        </p>
      </div>
    );
  }

  const safeSourceUrl = getSafeHttpUrl(displayedItem.source_url);
  const sourceLabel = extractSourceLabel(displayedItem);
  const fetchedLabel = formatFetchedAt(displayedItem.fetched_at);

  const isSummaryOnlyForVisitor =
    displayedItem.visibility === 'public_summary' && !isAdmin;
  const isAdminPreviewingSummary =
    displayedItem.visibility === 'public_summary' && isAdmin;

  const hasZh = Boolean(displayedItem.content_zh?.trim());
  const hasEn = Boolean(displayedItem.content_en?.trim());
  const canToggleBilingual =
    !isSummaryOnlyForVisitor &&
    displayedItem.language === 'en' &&
    hasZh &&
    hasEn;

  const activeLangMode: LangDisplayMode = canToggleBilingual
    ? (langModeById[displayedItem.id] ?? 'zh')
    : displayedItem.language === 'en' && hasEn
      ? 'en'
      : 'zh';

  const isShareCopied = shareCopiedSlug === displayedItem.slug;

  return (
    <div className="space-y-4 pb-6">
      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {items.length > 1 && (
            <button
              type="button"
              onClick={() => onSelectSlug(null)}
              className="inline-flex items-center gap-1 rounded-sm border border-white/10 bg-white/[0.04] px-2.5 py-1 font-mono text-[11px] text-slate-300 transition-colors hover:border-sky-300/40 hover:text-sky-100"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>外链列表 ({items.length})</span>
            </button>
          )}

          {isAdmin && displayedItem.visibility === 'admin_only' && (
            <span className="inline-flex items-center gap-1 rounded-sm border border-amber-200/40 bg-amber-200/15 px-2 py-0.5 font-mono text-[10px] uppercase text-amber-200">
              <Lock className="h-3 w-3" />
              ADMIN ONLY
            </span>
          )}

          {isAdmin && displayedItem.status === 'draft' && (
            <span className="rounded-sm border border-amber-200/35 bg-amber-200/10 px-2 py-0.5 font-mono text-[10px] uppercase text-amber-200">
              DRAFT
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={() => void handleCopyShareLink(displayedItem.slug)}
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
      </div>

      {/* Fixed Source Metadata Banner */}
      <div className="rounded-sm border border-white/10 bg-white/[0.035] p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
            <span className="inline-flex items-center gap-1.5 font-mono text-xs text-slate-200">
              <Globe className="h-3.5 w-3.5 text-sky-300/80" />
              <span>{sourceLabel}</span>
            </span>
            <span className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-400">
              <CalendarClock className="h-3.5 w-3.5 opacity-75" />
              <span>抓取日期：{fetchedLabel}</span>
            </span>
          </div>

          {safeSourceUrl && (
            <a
              href={safeSourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex shrink-0 items-center gap-1 rounded-sm border border-sky-300/40 bg-sky-300/10 px-2.5 py-1 font-mono text-[11px] text-sky-200 transition-colors hover:border-sky-300/65 hover:bg-sky-300/20"
            >
              <span>访问原文</span>
              <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>

        {safeSourceUrl && (
          <div className="mt-2 truncate border-t border-white/[0.07] pt-2 font-mono text-[11px] text-slate-500">
            {safeSourceUrl}
          </div>
        )}
      </div>

      {/* Title, Language Switcher & Tags */}
      <header className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <h2 className="min-w-0 flex-1 text-xl font-semibold leading-snug text-slate-100">
            {displayedItem.title}
          </h2>

          {/* 3-State Language Switcher (only shown for English external articles with translation) */}
          {canToggleBilingual && (
            <div
              role="group"
              aria-label="语言显示切换"
              className="inline-flex shrink-0 items-center rounded-sm border border-white/15 bg-white/[0.03] p-0.5 font-mono text-[11px]"
            >
              <span className="px-1.5 text-slate-500" aria-hidden="true">
                <Languages className="h-3.5 w-3.5" />
              </span>
              {(
                [
                  { mode: 'en', label: '原文' },
                  { mode: 'zh', label: '中文' },
                  { mode: 'bilingual', label: '双语对照' },
                ] as const
              ).map(({ mode, label }) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => {
                    setLangModeById((prev) => ({
                      ...prev,
                      [displayedItem.id]: mode,
                    }));
                    onLangModeChange?.(mode);
                  }}
                  className={`rounded-sm px-2.5 py-1 transition-colors ${
                    activeLangMode === mode
                      ? 'bg-sky-300/20 text-sky-100'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>

        {displayedItem.tags.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {displayedItem.tags.map((tag) => (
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

      {/* Visibility Enforcement: public_summary (Anonymous Visitor View) */}
      {isSummaryOnlyForVisitor ? (
        <section className="space-y-4 rounded-sm border border-amber-200/25 bg-amber-200/[0.04] p-5">
          <div className="flex items-start gap-2.5">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-200/85" />
            <div className="space-y-1">
              <div className="font-mono text-[11px] uppercase tracking-[0.16em] text-amber-200">
                PUBLIC SUMMARY MODE // 仅公开摘要
              </div>
              <p className="text-xs leading-relaxed text-slate-300">
                为尊重原作者版权，此精选外链对外仅展示摘要与个人导读笔记；完整内容请点击下方按钮前往原站点阅读。
              </p>
            </div>
          </div>

          {displayedItem.summary && (
            <div className="rounded-sm border border-white/10 bg-[rgba(10,14,24,0.6)] p-4">
              <div className="mb-1.5 font-mono text-[10px] uppercase tracking-[0.16em] text-slate-400">
                SUMMARY & NOTES // 摘要与笔记
              </div>
              <p className="text-sm leading-7 text-slate-200">
                {displayedItem.summary}
              </p>
            </div>
          )}

          {safeSourceUrl && (
            <a
              href={safeSourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex w-full items-center justify-center gap-2 rounded-sm border border-sky-300/45 bg-sky-300/15 px-4 py-2.5 text-sm font-medium text-sky-100 transition-colors hover:border-sky-300/70 hover:bg-sky-300/25"
            >
              <span>前往 {sourceLabel} 阅读原文</span>
              <ExternalLink className="h-4 w-4" />
            </a>
          )}
        </section>
      ) : (
        <>
          {/* Admin notice when previewing a public_summary record */}
          {isAdminPreviewingSummary && (
            <div className="flex items-center gap-2 rounded-sm border border-amber-200/35 bg-amber-200/10 px-3.5 py-2 text-xs text-amber-100">
              <ShieldAlert className="h-4 w-4 shrink-0 text-amber-200" />
              <span>
                此条目设为 <code className="font-mono">public_summary</code>
                （访客仅见摘要），当前以管理员身份显示完整存档。
              </span>
            </div>
          )}

          {/* Summary Lead */}
          {displayedItem.summary && (
            <p className="rounded-sm border-l-2 border-white/20 bg-white/[0.025] px-3.5 py-2.5 text-sm leading-relaxed text-slate-300">
              {displayedItem.summary}
            </p>
          )}

          {/* Full Content Rendering */}
          {activeLangMode === 'bilingual' && canToggleBilingual ? (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <section className="rounded-sm border border-white/10 bg-white/[0.02] p-4">
                <div className="mb-3 border-b border-white/10 pb-1.5 font-mono text-[10px] uppercase tracking-[0.2em] text-slate-400">
                  ORIGINAL // 英文原文
                </div>
                <ReactMarkdown
                  remarkPlugins={[remarkGfm]}
                  components={markdownComponents}
                >
                  {displayedItem.content_en ?? ''}
                </ReactMarkdown>
              </section>

              <section className="rounded-sm border border-sky-300/20 bg-sky-300/[0.02] p-4">
                <div className="mb-3 border-b border-white/10 pb-1.5 font-mono text-[10px] uppercase tracking-[0.2em] text-sky-200/80">
                  TRANSLATION // 中文译文
                </div>
                <ReactMarkdown
                  remarkPlugins={[remarkGfm]}
                  components={markdownComponents}
                >
                  {displayedItem.content_zh ?? ''}
                </ReactMarkdown>
              </section>
            </div>
          ) : (
            <article>
              <ReactMarkdown
                remarkPlugins={[remarkGfm]}
                components={markdownComponents}
              >
                {activeLangMode === 'en'
                  ? (displayedItem.content_en ?? displayedItem.content_zh ?? '')
                  : (displayedItem.content_zh ?? displayedItem.content_en ?? '')}
              </ReactMarkdown>
            </article>
          )}
        </>
      )}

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

export default ExternalView;
