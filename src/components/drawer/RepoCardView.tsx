'use client';

import React, { useMemo, useState } from 'react';
import Image from 'next/image';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Cpu,
  ExternalLink,
  GitBranch,
  Pin,
  Sparkles,
} from 'lucide-react';
import type { CosmicContent, RepoSubtype } from '@/types/cosmic';

export interface RepoCardViewProps {
  items: readonly CosmicContent[];
  isAdmin: boolean;
  accentColor: string;
}

const SUBTYPE_META: Record<
  RepoSubtype,
  {
    label: string;
    badge: string;
    badgeClass: string;
    copyLabel: string;
    icon: React.ReactNode;
  }
> = {
  github: {
    label: 'GitHub 仓库',
    badge: 'GITHUB REPO',
    badgeClass: 'border-sky-300/35 bg-sky-300/10 text-sky-200',
    copyLabel: '复制链接',
    icon: <GitBranch className="h-3.5 w-3.5" />,
  },
  prompt: {
    label: 'Prompt 模板',
    badge: 'PROMPT',
    badgeClass: 'border-amber-200/35 bg-amber-200/10 text-amber-200',
    copyLabel: '复制 Prompt',
    icon: <Sparkles className="h-3.5 w-3.5" />,
  },
  skill: {
    label: 'Agent Skill',
    badge: 'SKILL',
    badgeClass: 'border-emerald-300/35 bg-emerald-300/10 text-emerald-200',
    copyLabel: '复制 Skill',
    icon: <Cpu className="h-3.5 w-3.5" />,
  },
};

function normalizeSubtype(subtype: string | null): RepoSubtype {
  if (subtype === 'prompt' || subtype === 'skill' || subtype === 'github') {
    return subtype;
  }
  return 'github';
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

function extractRepoPath(sourceUrl: string | null): string | null {
  const safe = getSafeHttpUrl(sourceUrl);
  if (!safe) return null;
  try {
    const parsed = new URL(safe);
    const cleaned = parsed.pathname.replace(/^\/+|\/+$/g, '');
    return cleaned || parsed.hostname;
  } catch {
    return null;
  }
}

/**
 * Unwraps a single outer Markdown code fence if a prompt/skill body was stored
 * wrapped in ```...```, returning clean copy-ready text.
 */
function extractCopyableText(item: CosmicContent): string {
  const raw = (item.content_zh ?? item.content_en ?? item.summary ?? '').trim();
  if (!raw) return '';

  const fencedMatch = raw.match(/^```[^\n]*\n([\s\S]*?)\n```$/);
  if (fencedMatch && fencedMatch[1]) {
    return fencedMatch[1].trim();
  }
  return raw;
}

async function copyTextSafe(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to execCommand fallback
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

const markdownComponents: Components = {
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
        className="text-sky-300 underline decoration-sky-300/40 underline-offset-2 transition-colors hover:text-sky-200"
      >
        {children}
      </a>
    );
  },
  img: ({ src, alt }) => {
    const srcStr = typeof src === 'string' ? src : '';
    const safe = getSafeHttpUrl(srcStr);
    if (!safe) return null;
    return (
      <Image
        src={safe}
        alt={alt ?? ''}
        width={1200}
        height={800}
        unoptimized
        referrerPolicy="no-referrer"
        className="my-2 max-h-64 h-auto w-auto rounded-sm border border-white/10 object-contain"
      />
    );
  },
  h1: ({ children }) => (
    <h4 className="mt-3 mb-1.5 text-sm font-semibold text-slate-100">
      {children}
    </h4>
  ),
  h2: ({ children }) => (
    <h4 className="mt-3 mb-1.5 text-sm font-semibold text-slate-100">
      {children}
    </h4>
  ),
  h3: ({ children }) => (
    <h5 className="mt-2.5 mb-1 text-xs font-semibold uppercase tracking-wider text-slate-200">
      {children}
    </h5>
  ),
  p: ({ children }) => (
    <p className="my-1.5 text-xs leading-relaxed text-slate-300">{children}</p>
  ),
  ul: ({ children }) => (
    <ul className="my-1.5 list-disc space-y-1 pl-4 text-xs leading-relaxed text-slate-300">
      {children}
    </ul>
  ),
  ol: ({ children }) => (
    <ol className="my-1.5 list-decimal space-y-1 pl-4 text-xs leading-relaxed text-slate-300">
      {children}
    </ol>
  ),
  code: ({ className, children }) => {
    const isBlock = Boolean(className?.includes('language-'));
    if (isBlock) {
      return (
        <code className="block whitespace-pre-wrap break-words font-mono text-xs leading-relaxed text-slate-200">
          {children}
        </code>
      );
    }
    return (
      <code className="rounded-sm bg-white/10 px-1 py-0.5 font-mono text-[11px] text-amber-200">
        {children}
      </code>
    );
  },
  pre: ({ children }) => (
    <pre className="my-2 overflow-x-auto rounded-sm border border-white/10 bg-[#050811]/90 p-3 font-mono text-xs text-slate-200">
      {children}
    </pre>
  ),
};

export function RepoCardView({
  items,
  isAdmin,
  accentColor,
}: RepoCardViewProps): React.ReactElement {
  const [activeSubtype, setActiveSubtype] = useState<RepoSubtype | 'all'>('all');
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const subtypeCounts = useMemo(() => {
    const counts: Record<RepoSubtype, number> = {
      github: 0,
      prompt: 0,
      skill: 0,
    };
    for (const item of items) {
      const st = normalizeSubtype(item.subtype);
      counts[st] += 1;
    }
    return counts;
  }, [items]);

  const presentSubtypes = useMemo(
    () =>
      (['github', 'prompt', 'skill'] as const).filter(
        (st) => subtypeCounts[st] > 0
      ),
    [subtypeCounts]
  );

  const effectiveSubtype =
    activeSubtype !== 'all' && subtypeCounts[activeSubtype] > 0
      ? activeSubtype
      : 'all';

  const visibleItems = useMemo(() => {
    if (effectiveSubtype === 'all') {
      return items;
    }
    return items.filter(
      (item) => normalizeSubtype(item.subtype) === effectiveSubtype
    );
  }, [items, effectiveSubtype]);

  const handleCopy = async (id: string, text: string) => {
    const ok = await copyTextSafe(text);
    if (!ok) return;
    setCopiedId(id);
    window.setTimeout(() => {
      setCopiedId((current) => (current === id ? null : current));
    }, 2000);
  };

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <div className="space-y-4">
      {/* Subtype Filter Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-mono text-[11px] uppercase tracking-[0.2em] text-slate-400">
          REPOS / PROMPTS / SKILLS
        </span>

        {presentSubtypes.length > 1 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setActiveSubtype('all')}
              className={`rounded-sm border px-2 py-1 font-mono text-[11px] transition-colors ${
                effectiveSubtype === 'all'
                  ? 'border-sky-300/45 bg-sky-300/15 text-sky-100'
                  : 'border-white/10 bg-white/[0.03] text-slate-400 hover:text-slate-200'
              }`}
            >
              全部 ({items.length})
            </button>
            {presentSubtypes.map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setActiveSubtype(st)}
                className={`inline-flex items-center gap-1 rounded-sm border px-2 py-1 font-mono text-[11px] transition-colors ${
                  effectiveSubtype === st
                    ? 'border-sky-300/45 bg-sky-300/15 text-sky-100'
                    : 'border-white/10 bg-white/[0.03] text-slate-400 hover:text-slate-200'
                }`}
              >
                {SUBTYPE_META[st].icon}
                <span>{SUBTYPE_META[st].label}</span>
                <span className="opacity-65">({subtypeCounts[st]})</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Cards List */}
      <div className="space-y-3">
        {visibleItems.map((item) => {
          const subtype = normalizeSubtype(item.subtype);
          const meta = SUBTYPE_META[subtype];
          const safeUrl = getSafeHttpUrl(item.source_url);
          const repoPath = extractRepoPath(item.source_url);
          const bodyMarkdown = (item.content_zh ?? item.content_en ?? '').trim();
          const copyPayload =
            subtype === 'github'
              ? (safeUrl ?? extractCopyableText(item))
              : extractCopyableText(item);
          const isExpanded = Boolean(expandedIds[item.id]);
          const isCopied = copiedId === item.id;
          const isPromptOrSkill = subtype === 'prompt' || subtype === 'skill';

          return (
            <article
              key={item.id}
              className="rounded-sm border border-white/10 bg-white/[0.03] p-4 transition-colors hover:border-white/20"
            >
              {/* Top Meta Row */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`inline-flex items-center gap-1 rounded-sm border px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.14em] ${meta.badgeClass}`}
                  >
                    {meta.icon}
                    {meta.badge}
                  </span>

                  {item.pinned && (
                    <span className="inline-flex items-center gap-1 rounded-sm border border-amber-200/30 bg-amber-200/10 px-1.5 py-0.5 font-mono text-[10px] text-amber-200">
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

                {/* Primary Actions */}
                <div className="flex items-center gap-1.5">
                  {copyPayload && (
                    <button
                      type="button"
                      onClick={() => void handleCopy(item.id, copyPayload)}
                      className="inline-flex items-center gap-1.5 rounded-sm border border-white/15 bg-white/[0.04] px-2.5 py-1 font-mono text-[11px] text-slate-200 transition-colors hover:border-sky-300/45 hover:bg-sky-300/10 hover:text-sky-100"
                    >
                      {isCopied ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-300" />
                          <span className="text-emerald-200">已复制</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          <span>{meta.copyLabel}</span>
                        </>
                      )}
                    </button>
                  )}

                  {safeUrl && (
                    <a
                      href={safeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-sm border border-sky-300/35 bg-sky-300/10 px-2.5 py-1 font-mono text-[11px] text-sky-200 transition-colors hover:border-sky-300/60 hover:bg-sky-300/20"
                    >
                      <span>{subtype === 'github' ? '访问仓库' : '来源'}</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
              </div>

              {/* Title & Repo Path */}
              <div className="mt-3 space-y-1">
                <h3 className="text-base font-medium text-slate-100">
                  {item.title}
                </h3>
                {subtype === 'github' && repoPath && (
                  <div
                    className="font-mono text-xs text-slate-400"
                    style={{ color: accentColor }}
                  >
                    {repoPath}
                  </div>
                )}
              </div>

              {/* Summary */}
              {item.summary && (
                <p className="mt-2 text-sm leading-relaxed text-slate-300">
                  {item.summary}
                </p>
              )}

              {/* Prompt Preview / Expandable Content */}
              {bodyMarkdown && (
                <div className="mt-3">
                  {subtype === 'prompt' ? (
                    <div className="relative rounded-sm border border-white/10 bg-[#050811]/85">
                      <pre
                        className={`overflow-x-auto whitespace-pre-wrap break-words p-3 font-mono text-xs leading-relaxed text-slate-200 ${
                          isExpanded ? '' : 'max-h-36 overflow-hidden'
                        }`}
                      >
                        {extractCopyableText(item)}
                      </pre>
                      {!isExpanded && (
                        <div
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-[#050811] to-transparent"
                        />
                      )}
                    </div>
                  ) : isExpanded ? (
                    <div className="rounded-sm border border-white/10 bg-white/[0.02] px-3.5 py-2.5">
                      <ReactMarkdown
                        remarkPlugins={[remarkGfm]}
                        components={markdownComponents}
                      >
                        {bodyMarkdown}
                      </ReactMarkdown>
                    </div>
                  ) : null}

                  <button
                    type="button"
                    onClick={() => toggleExpand(item.id)}
                    className="mt-2 inline-flex items-center gap-1 font-mono text-[11px] text-slate-400 transition-colors hover:text-sky-200"
                  >
                    {isExpanded ? (
                      <>
                        <ChevronUp className="h-3.5 w-3.5" />
                        <span>
                          {isPromptOrSkill ? '收起全文' : '收起架构说明'}
                        </span>
                      </>
                    ) : (
                      <>
                        <ChevronDown className="h-3.5 w-3.5" />
                        <span>
                          {isPromptOrSkill ? '展开全文' : '展开架构说明'}
                        </span>
                      </>
                    )}
                  </button>
                </div>
              )}

              {/* Tags */}
              {item.tags.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-1.5 border-t border-white/[0.07] pt-2.5">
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
            </article>
          );
        })}
      </div>
    </div>
  );
}

export default RepoCardView;
