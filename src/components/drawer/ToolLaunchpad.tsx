'use client';

import React, { useMemo, useState } from 'react';
import Image from 'next/image';
import { ExternalLink, Globe, Pin, Tag } from 'lucide-react';
import type { CosmicContent } from '@/types/cosmic';

export interface ToolLaunchpadProps {
  items: readonly CosmicContent[];
  isAdmin: boolean;
  accentColor: string;
}

function getSafeHttpUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) {
    return null;
  }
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

function extractDomainLabel(item: CosmicContent): string {
  if (item.source_name?.trim()) {
    return item.source_name.trim();
  }
  const safeUrl = getSafeHttpUrl(item.source_url);
  if (!safeUrl) {
    return 'BOOKMARK';
  }
  try {
    return new URL(safeUrl).hostname.replace(/^www\./, '');
  } catch {
    return 'BOOKMARK';
  }
}

export function ToolLaunchpad({
  items,
  isAdmin,
  accentColor,
}: ToolLaunchpadProps): React.ReactElement {
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [failedFavicons, setFailedFavicons] = useState<Record<string, boolean>>({});

  const allTags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of items) {
      for (const rawTag of item.tags) {
        const tag = rawTag.trim();
        if (!tag) continue;
        counts.set(tag, (counts.get(tag) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [items]);

  const activeTag =
    selectedTag && allTags.some(([tag]) => tag === selectedTag)
      ? selectedTag
      : null;

  const filteredItems = useMemo(() => {
    if (!activeTag) {
      return items;
    }
    return items.filter((item) => item.tags.includes(activeTag));
  }, [items, activeTag]);

  return (
    <div className="space-y-4">
      {/* Header & Tag Filter */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="font-mono text-[11px] uppercase tracking-[0.2em] text-slate-400">
            TOOL LAUNCHPAD // 工具启动台
          </span>
          <span className="font-mono text-[11px] text-slate-500">
            {filteredItems.length} / {items.length}
          </span>
        </div>

        {allTags.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSelectedTag(null)}
              className={`rounded-sm border px-2 py-1 font-mono text-[11px] transition-colors ${
                activeTag === null
                  ? 'border-sky-300/45 bg-sky-300/15 text-sky-100'
                  : 'border-white/10 bg-white/[0.03] text-slate-400 hover:border-white/20 hover:text-slate-200'
              }`}
            >
              全部 ({items.length})
            </button>
            {allTags.map(([tag, count]) => (
              <button
                key={tag}
                type="button"
                onClick={() =>
                  setSelectedTag((prev) => (prev === tag ? null : tag))
                }
                className={`inline-flex items-center gap-1 rounded-sm border px-2 py-1 font-mono text-[11px] transition-colors ${
                  activeTag === tag
                    ? 'border-sky-300/45 bg-sky-300/15 text-sky-100'
                    : 'border-white/10 bg-white/[0.03] text-slate-400 hover:border-white/20 hover:text-slate-200'
                }`}
              >
                <Tag className="h-2.5 w-2.5 opacity-70" />
                <span>{tag}</span>
                <span className="text-[10px] opacity-60">{count}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* 3-Column Launchpad Grid */}
      {filteredItems.length === 0 ? (
        <div className="rounded-sm border border-dashed border-white/15 bg-white/[0.02] px-4 py-8 text-center text-xs text-slate-400">
          当前标签下暂无工具条目。
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
          {filteredItems.map((item) => {
            const safeUrl = getSafeHttpUrl(item.source_url);
            const safeFavicon = getSafeHttpUrl(item.favicon_url);
            const showFavicon = Boolean(safeFavicon && !failedFavicons[item.id]);
            const domain = extractDomainLabel(item);

            const cardContent = (
              <>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-sm border border-white/10 bg-white/[0.05]">
                    {showFavicon && safeFavicon ? (
                      <Image
                        src={safeFavicon}
                        alt=""
                        width={20}
                        height={20}
                        unoptimized
                        referrerPolicy="no-referrer"
                        className="h-5 w-5 object-contain"
                        onError={() =>
                          setFailedFavicons((prev) => ({
                            ...prev,
                            [item.id]: true,
                          }))
                        }
                      />
                    ) : (
                      <Globe
                        className="h-4 w-4 text-slate-300/80"
                        style={{ color: accentColor }}
                      />
                    )}
                  </div>

                  <div className="flex items-center gap-1">
                    {item.pinned && (
                      <Pin
                        className="h-3 w-3 text-amber-200/80"
                        aria-label="置顶"
                      />
                    )}
                    {safeUrl && (
                      <ExternalLink className="h-3.5 w-3.5 text-slate-500 transition-colors group-hover:text-sky-300" />
                    )}
                  </div>
                </div>

                <div className="mt-2.5 min-w-0 flex-1 space-y-1">
                  <h3 className="truncate text-sm font-medium text-slate-100 transition-colors group-hover:text-sky-200">
                    {item.title}
                  </h3>
                  <p className="line-clamp-2 text-xs leading-relaxed text-slate-400">
                    {item.summary ?? '点击新标签页访问该在线工具。'}
                  </p>
                </div>

                <div className="mt-3 flex items-center justify-between gap-1 border-t border-white/[0.07] pt-2">
                  <span className="truncate font-mono text-[10px] text-slate-500">
                    {domain}
                  </span>
                  {isAdmin &&
                    (item.status === 'draft' ||
                      item.visibility === 'admin_only') && (
                      <span className="shrink-0 rounded-sm border border-amber-200/35 bg-amber-200/10 px-1 py-0.5 font-mono text-[9px] uppercase text-amber-200">
                        {item.status === 'draft' ? 'DRAFT' : 'PRIVATE'}
                      </span>
                    )}
                </div>
              </>
            );

            if (safeUrl) {
              return (
                <a
                  key={item.id}
                  href={safeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="group flex flex-col rounded-sm border border-white/10 bg-white/[0.03] p-3 transition-colors hover:border-sky-300/40 hover:bg-white/[0.06]"
                >
                  {cardContent}
                </a>
              );
            }

            return (
              <div
                key={item.id}
                className="flex flex-col rounded-sm border border-white/10 bg-white/[0.02] p-3 opacity-80"
              >
                {cardContent}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default ToolLaunchpad;
