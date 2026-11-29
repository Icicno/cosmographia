'use client';

import { useMemo } from 'react';
import Fuse, { type IFuseOptions } from 'fuse.js';
import {
  ArrowUpRight,
  BookOpen,
  Code2,
  Compass,
  ExternalLink,
  Pin,
  RotateCcw,
  Search,
  Sparkles,
  Wrench,
  X,
} from 'lucide-react';
import { CELESTIAL_CATALOG, getCelestialById } from '@/data/celestialCatalog';
import type {
  CelestialNode,
  ContentType,
  CosmicIndexItem,
  ViewMode,
} from '@/types/cosmic';

export type ContentTypeFilter = ContentType | 'all';
export type RegionFilter = ViewMode | 'all';

export interface EnrichedContentItem {
  item: CosmicIndexItem;
  body: CelestialNode | undefined;
  title: string;
  summary: string;
  tags: string[];
  celestialNameZh: string;
  celestialNameEn: string;
  celestialSubtitleZh: string;
}

export interface StarMapSearchState {
  matchedContents: EnrichedContentItem[];
  matchedBodies: CelestialNode[];
  matchedBodyIds: ReadonlySet<string>;
  hasActiveFilters: boolean;
}

const CONTENT_FUSE_OPTIONS: IFuseOptions<EnrichedContentItem> = {
  includeScore: true,
  threshold: 0.38,
  ignoreLocation: true,
  minMatchCharLength: 1,
  keys: [
    { name: 'title', weight: 0.36 },
    { name: 'celestialNameZh', weight: 0.2 },
    { name: 'celestialNameEn', weight: 0.18 },
    { name: 'tags', weight: 0.14 },
    { name: 'summary', weight: 0.1 },
    { name: 'celestialSubtitleZh', weight: 0.02 },
  ],
};

const BODY_FUSE_OPTIONS: IFuseOptions<CelestialNode> = {
  includeScore: true,
  threshold: 0.35,
  ignoreLocation: true,
  minMatchCharLength: 1,
  keys: [
    { name: 'nameZh', weight: 0.4 },
    { name: 'nameEn', weight: 0.36 },
    { name: 'subtitleZh', weight: 0.14 },
    { name: 'descriptionZh', weight: 0.06 },
    { name: 'id', weight: 0.04 },
  ],
};

const CONTENT_TYPE_OPTIONS: ReadonlyArray<{
  value: ContentTypeFilter;
  label: string;
}> = [
  { value: 'all', label: '全部' },
  { value: 'article', label: '知识库' },
  { value: 'external', label: '精选外链' },
  { value: 'repo', label: '仓库 / Prompt' },
  { value: 'tool', label: '常用工具' },
];

const REGION_OPTIONS: ReadonlyArray<{
  value: RegionFilter;
  label: string;
}> = [
  { value: 'all', label: '全宇宙' },
  { value: 'solar', label: '太阳系' },
  { value: 'milky_way', label: '银河系' },
  { value: 'deep_space', label: '深空天球' },
];

const CONTENT_TYPE_META: Record<
  ContentType,
  {
    shortLabel: string;
    badgeClass: string;
  }
> = {
  article: {
    shortLabel: 'ARTICLE',
    badgeClass: 'border-sky-300/30 bg-sky-400/10 text-sky-200',
  },
  external: {
    shortLabel: 'EXTERNAL',
    badgeClass: 'border-amber-200/30 bg-amber-300/10 text-amber-200',
  },
  repo: {
    shortLabel: 'REPO',
    badgeClass: 'border-violet-300/30 bg-violet-400/10 text-violet-200',
  },
  tool: {
    shortLabel: 'TOOL',
    badgeClass: 'border-emerald-300/30 bg-emerald-400/10 text-emerald-200',
  },
};

const VIEW_LABELS: Record<ViewMode, string> = {
  solar: '太阳系',
  milky_way: '银河系',
  deep_space: '深空',
};

function bodyMatchesRegion(
  body: CelestialNode | undefined,
  region: RegionFilter
): boolean {
  if (region === 'all') return true;
  if (!body) return false;
  return (
    body.viewMode === region || (body.secondaryViews?.includes(region) ?? false)
  );
}

function renderTypeIcon(type: ContentType) {
  switch (type) {
    case 'article':
      return <BookOpen className="h-3 w-3 shrink-0" aria-hidden="true" />;
    case 'external':
      return <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />;
    case 'repo':
      return <Code2 className="h-3 w-3 shrink-0" aria-hidden="true" />;
    case 'tool':
      return <Wrench className="h-3 w-3 shrink-0" aria-hidden="true" />;
  }
}

export function useStarMapSearch(
  indexItems: readonly CosmicIndexItem[],
  query: string,
  typeFilter: ContentTypeFilter,
  regionFilter: RegionFilter
): StarMapSearchState {
  const enrichedItems = useMemo<EnrichedContentItem[]>(() => {
    return indexItems.map((item) => {
      const body = getCelestialById(item.celestial_id);
      return {
        item,
        body,
        title: item.title,
        summary: item.summary ?? '',
        tags: item.tags,
        celestialNameZh: body?.nameZh ?? item.celestial_id,
        celestialNameEn: body?.nameEn ?? item.celestial_id,
        celestialSubtitleZh: body?.subtitleZh ?? '',
      };
    });
  }, [indexItems]);

  const contentFuse = useMemo(
    () => new Fuse(enrichedItems, CONTENT_FUSE_OPTIONS),
    [enrichedItems]
  );

  const bodyFuse = useMemo(
    () => new Fuse([...CELESTIAL_CATALOG], BODY_FUSE_OPTIONS),
    []
  );

  return useMemo<StarMapSearchState>(() => {
    const trimmed = query.trim();
    const hasQuery = trimmed.length > 0;
    const hasActiveFilters =
      hasQuery || typeFilter !== 'all' || regionFilter !== 'all';

    const rawContents = hasQuery
      ? contentFuse.search(trimmed).map((result) => result.item)
      : [...enrichedItems].sort((a, b) => {
          if (a.item.pinned !== b.item.pinned) {
            return a.item.pinned ? -1 : 1;
          }
          if (a.item.sort_order !== b.item.sort_order) {
            return a.item.sort_order - b.item.sort_order;
          }
          return b.item.updated_at.localeCompare(a.item.updated_at);
        });

    const matchedContents = rawContents.filter((entry) => {
      if (typeFilter !== 'all' && entry.item.type !== typeFilter) {
        return false;
      }
      return bodyMatchesRegion(entry.body, regionFilter);
    });

    const rawBodies = hasQuery
      ? bodyFuse.search(trimmed).map((result) => result.item)
      : [...CELESTIAL_CATALOG];

    const matchedBodies = rawBodies.filter((body) => {
      if (!bodyMatchesRegion(body, regionFilter)) {
        return false;
      }
      if (typeFilter !== 'all' && !hasQuery) {
        return body.defaultType === typeFilter;
      }
      return true;
    });

    const matchedBodyIds = new Set<string>();
    if (hasActiveFilters) {
      for (const entry of matchedContents) {
        matchedBodyIds.add(entry.item.celestial_id);
      }
      if (hasQuery) {
        for (const body of matchedBodies) {
          matchedBodyIds.add(body.id);
        }
      }
    }

    return {
      matchedContents,
      matchedBodies,
      matchedBodyIds,
      hasActiveFilters,
    };
  }, [bodyFuse, contentFuse, enrichedItems, query, regionFilter, typeFilter]);
}

export interface SearchSidebarProps {
  query: string;
  onQueryChange: (value: string) => void;
  typeFilter: ContentTypeFilter;
  onTypeFilterChange: (value: ContentTypeFilter) => void;
  regionFilter: RegionFilter;
  onRegionFilterChange: (value: RegionFilter) => void;
  searchState: StarMapSearchState;
  indexLoading: boolean;
  totalIndexCount: number;
  bodyCountMap: ReadonlyMap<string, { published: number; draft: number }>;
  hoveredBodyId: string | null;
  selectedBodyId: string | null;
  onHoverBody: (bodyId: string | null) => void;
  onSelectContent: (item: CosmicIndexItem) => void;
  onSelectBody: (body: CelestialNode) => void;
  onResetFilters: () => void;
}

export function SearchSidebar({
  query,
  onQueryChange,
  typeFilter,
  onTypeFilterChange,
  regionFilter,
  onRegionFilterChange,
  searchState,
  indexLoading,
  totalIndexCount,
  bodyCountMap,
  hoveredBodyId,
  selectedBodyId,
  onHoverBody,
  onSelectContent,
  onSelectBody,
  onResetFilters,
}: SearchSidebarProps) {
  const { matchedContents, matchedBodies, hasActiveFilters } = searchState;
  const trimmedQuery = query.trim();
  const showBodySection =
    trimmedQuery.length > 0 || (totalIndexCount === 0 && !indexLoading);

  return (
    <aside
      aria-label="星图检索侧栏"
      className="flex h-full min-h-0 flex-col border-b border-white/10 bg-[rgba(8,12,22,0.55)] lg:border-b-0 lg:border-r"
    >
      {/* Search Input & Dual-Row Filter Chips */}
      <div className="shrink-0 space-y-3 border-b border-white/10 p-4">
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono text-[10px] uppercase tracking-[0.22em] text-slate-400">
            GLOBAL INDEX // FUSE SEARCH
          </span>
          <span className="font-mono text-[10px] tracking-[0.16em] text-amber-200/80">
            {indexLoading
              ? 'SYNCING...'
              : `${matchedContents.length} RECORDS`}
          </span>
        </div>

        {/* Search Input (intentionally not autoFocus so immediate Esc closes modal) */}
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            type="text"
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            placeholder="检索标题、摘要、标签或天体中英文名…"
            aria-label="全局星图检索"
            data-testid="starmap-search-input"
            className="w-full rounded-sm border border-white/15 bg-slate-950/75 py-2 pl-9 pr-8 text-xs text-slate-100 placeholder:text-slate-500 transition-colors focus:border-sky-300/50 focus:outline-none"
          />
          {query.length > 0 ? (
            <button
              type="button"
              onClick={() => onQueryChange('')}
              aria-label="清空搜索词"
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded-sm p-1 text-slate-400 transition-colors hover:text-slate-100"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          ) : null}
        </div>

        {/* Row 1: Content Type Filter Chips */}
        <div className="space-y-1.5">
          <div className="font-mono text-[9px] uppercase tracking-[0.2em] text-slate-500">
            TYPE // 内容类型
          </div>
          <div
            className="flex flex-wrap gap-1.5"
            role="group"
            aria-label="按内容类型筛选"
          >
            {CONTENT_TYPE_OPTIONS.map((option) => {
              const active = typeFilter === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => onTypeFilterChange(option.value)}
                  aria-pressed={active}
                  className={`rounded-sm border px-2 py-1 text-[11px] transition-colors ${
                    active
                      ? 'border-sky-300/50 bg-sky-400/15 text-sky-100'
                      : 'border-white/10 bg-white/[0.03] text-slate-400 hover:border-white/25 hover:text-slate-200'
                  }`}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Row 2: Cosmic Region / ViewMode Filter Chips */}
        <div className="space-y-1.5">
          <div className="font-mono text-[9px] uppercase tracking-[0.2em] text-slate-500">
            SECTOR // 所属星域
          </div>
          <div
            className="flex flex-wrap gap-1.5"
            role="group"
            aria-label="按所属星域筛选"
          >
            {REGION_OPTIONS.map((option) => {
              const active = regionFilter === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => onRegionFilterChange(option.value)}
                  aria-pressed={active}
                  className={`rounded-sm border px-2 py-1 text-[11px] transition-colors ${
                    active
                      ? 'border-amber-200/45 bg-amber-300/15 text-amber-100'
                      : 'border-white/10 bg-white/[0.03] text-slate-400 hover:border-white/25 hover:text-slate-200'
                  }`}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Scrollable Results List */}
      <div className="min-h-0 flex-1 overflow-y-auto p-3 space-y-4">
        {/* Matched Celestial Bodies (shown when searching or when content index is empty) */}
        {showBodySection && matchedBodies.length > 0 ? (
          <section aria-label="匹配天体">
            <div className="mb-2 flex items-center justify-between px-1">
              <span className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.2em] text-slate-400">
                <Compass className="h-3 w-3 text-amber-200/80" aria-hidden="true" />
                {trimmedQuery.length > 0 ? 'MATCHED BODIES // 匹配天体' : 'CELESTIAL DIRECTORY // 天体坐标'}
              </span>
              <span className="font-mono text-[10px] text-slate-500">
                {matchedBodies.length}
              </span>
            </div>
            <ul className="space-y-1.5">
              {matchedBodies.slice(0, trimmedQuery.length > 0 ? 8 : 23).map((body) => {
                const counts = bodyCountMap.get(body.id);
                const totalForBody = (counts?.published ?? 0) + (counts?.draft ?? 0);
                const isHovered = hoveredBodyId === body.id;
                const isSelected = selectedBodyId === body.id;

                return (
                  <li key={body.id}>
                    <button
                      type="button"
                      onClick={() => onSelectBody(body)}
                      onMouseEnter={() => onHoverBody(body.id)}
                      onMouseLeave={() => onHoverBody(null)}
                      onFocus={() => onHoverBody(body.id)}
                      onBlur={() => onHoverBody(null)}
                      className={`group flex w-full items-center justify-between gap-2 rounded-sm border px-2.5 py-2 text-left transition-colors ${
                        isHovered
                          ? 'border-amber-200/40 bg-white/[0.08]'
                          : isSelected
                            ? 'border-sky-300/35 bg-sky-400/10'
                            : 'border-white/8 bg-white/[0.02] hover:border-white/20 hover:bg-white/[0.06]'
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{
                            backgroundColor: body.themeColor,
                            boxShadow: `0 0 8px ${body.themeColor}`,
                          }}
                          aria-hidden="true"
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-xs font-medium text-slate-100">
                              {body.nameZh}
                            </span>
                            <span className="truncate font-mono text-[10px] uppercase tracking-[0.12em] text-slate-400">
                              {body.nameEn}
                            </span>
                          </div>
                          <p className="truncate text-[11px] text-slate-400">
                            {body.subtitleZh}
                          </p>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        <span className="rounded-sm border border-white/10 bg-slate-900/70 px-1.5 py-0.5 font-mono text-[9px] text-slate-400">
                          {VIEW_LABELS[body.viewMode]}
                        </span>
                        {totalForBody > 0 ? (
                          <span className="font-mono text-[10px] text-amber-200/90">
                            {totalForBody}
                          </span>
                        ) : null}
                        <ArrowUpRight
                          className="h-3.5 w-3.5 text-slate-500 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-amber-200"
                          aria-hidden="true"
                        />
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ) : null}

        {/* Content Index Results */}
        <section aria-label="索引内容列表">
          <div className="mb-2 flex items-center justify-between px-1">
            <span className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.2em] text-slate-400">
              <Sparkles className="h-3 w-3 text-sky-300/80" aria-hidden="true" />
              CONTENT RECORDS // 宇宙纪实索引
            </span>
            {hasActiveFilters ? (
              <button
                type="button"
                onClick={onResetFilters}
                className="inline-flex items-center gap-1 font-mono text-[10px] text-slate-400 transition-colors hover:text-amber-200"
              >
                <RotateCcw className="h-2.5 w-2.5" aria-hidden="true" />
                重置
              </button>
            ) : null}
          </div>

          {indexLoading && matchedContents.length === 0 ? (
            <div className="space-y-2">
              {[0, 1, 2, 3].map((slot) => (
                <div
                  key={slot}
                  className="h-16 animate-pulse rounded-sm border border-white/8 bg-white/[0.03]"
                />
              ))}
            </div>
          ) : matchedContents.length > 0 ? (
            <ul className="space-y-2">
              {matchedContents.map(({ item, body }) => {
                const typeMeta = CONTENT_TYPE_META[item.type];
                const isHovered = hoveredBodyId === item.celestial_id;
                const isSelected = selectedBodyId === item.celestial_id;

                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => onSelectContent(item)}
                      onMouseEnter={() => onHoverBody(item.celestial_id)}
                      onMouseLeave={() => onHoverBody(null)}
                      onFocus={() => onHoverBody(item.celestial_id)}
                      onBlur={() => onHoverBody(null)}
                      className={`group block w-full rounded-sm border p-3 text-left transition-colors ${
                        isHovered
                          ? 'border-amber-200/45 bg-white/[0.08]'
                          : isSelected
                            ? 'border-sky-300/35 bg-sky-400/[0.08]'
                            : 'border-white/10 bg-white/[0.025] hover:border-white/20 hover:bg-white/[0.055]'
                      }`}
                    >
                      <div className="mb-1.5 flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-1.5">
                          <span
                            className={`inline-flex items-center gap-1 rounded-sm border px-1.5 py-0.5 font-mono text-[9px] tracking-[0.12em] ${typeMeta.badgeClass}`}
                          >
                            {renderTypeIcon(item.type)}
                            {typeMeta.shortLabel}
                          </span>
                          {item.status === 'draft' ? (
                            <span className="rounded-sm border border-amber-300/40 bg-amber-400/10 px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.12em] text-amber-200">
                              DRAFT
                            </span>
                          ) : null}
                          {item.pinned ? (
                            <Pin
                              className="h-3 w-3 shrink-0 text-amber-200/80"
                              aria-label="置顶记录"
                            />
                          ) : null}
                        </div>

                        {body ? (
                          <span className="inline-flex shrink-0 items-center gap-1.5 text-[11px] text-slate-300">
                            <span
                              className="h-2 w-2 rounded-full"
                              style={{ backgroundColor: body.themeColor }}
                              aria-hidden="true"
                            />
                            <span className="max-w-[96px] truncate">{body.nameZh}</span>
                          </span>
                        ) : null}
                      </div>

                      <div className="flex items-start justify-between gap-2">
                        <h3 className="line-clamp-1 text-xs font-medium text-slate-100 group-hover:text-amber-100">
                          {item.title}
                        </h3>
                        <ArrowUpRight
                          className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-amber-200"
                          aria-hidden="true"
                        />
                      </div>

                      {item.summary ? (
                        <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-slate-400">
                          {item.summary}
                        </p>
                      ) : null}

                      {item.tags.length > 0 ? (
                        <div className="mt-2 flex flex-wrap gap-1">
                          {item.tags.slice(0, 3).map((tag) => (
                            <span
                              key={tag}
                              className="rounded-sm border border-white/8 bg-slate-900/70 px-1.5 py-0.5 font-mono text-[9px] text-slate-400"
                            >
                              #{tag}
                            </span>
                          ))}
                          {item.tags.length > 3 ? (
                            <span className="px-1 font-mono text-[9px] text-slate-500">
                              +{item.tags.length - 3}
                            </span>
                          ) : null}
                        </div>
                      ) : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="rounded-sm border border-dashed border-white/10 bg-white/[0.015] px-4 py-6 text-center">
              <p className="text-xs text-slate-300">
                {totalIndexCount === 0
                  ? '尚未收录公开纪实记录，可直接从上方目录或右侧星图跃迁至任意天体。'
                  : '未找到匹配的内容记录'}
              </p>
              {hasActiveFilters ? (
                <button
                  type="button"
                  onClick={onResetFilters}
                  className="mt-3 inline-flex items-center gap-1.5 rounded-sm border border-sky-300/35 bg-sky-400/10 px-3 py-1 font-mono text-[10px] uppercase tracking-[0.16em] text-sky-200 transition-colors hover:bg-sky-400/20"
                >
                  <RotateCcw className="h-3 w-3" aria-hidden="true" />
                  重置检索条件
                </button>
              ) : null}
            </div>
          )}
        </section>
      </div>
    </aside>
  );
}

export default SearchSidebar;
