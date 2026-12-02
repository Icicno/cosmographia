'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Code2,
  Eye,
  EyeOff,
  Globe,
  Info,
  ListTree,
  Maximize2,
  Minimize2,
  Plus,
  Wrench,
  X,
} from 'lucide-react';
import { getCelestialById } from '@/data/celestialCatalog';
import { getCelestialAstronomyProfile } from '@/data/celestialProfiles';
import { formatDEC, formatRA } from '@/lib/astro';
import {
  getCachedBodyContents,
  getCachedDetailContent,
  makeBodyCacheKey,
  prefetchBodyContents,
  setCachedDetailContent,
} from '@/lib/contentCache';
import { extractMarkdownHeadings, scrollToTocHeading } from '@/lib/markdownToc';
import { useCosmicStore } from '@/store/useCosmicStore';
import type { ContentType, CosmicContent, DrawerMode } from '@/types/cosmic';
import { ArticleView } from './ArticleView';
import { ExternalView } from './ExternalView';
import { RepoCardView } from './RepoCardView';
import { ToolLaunchpad } from './ToolLaunchpad';
import { UnchartedCard } from './UnchartedCard';

const CONTENT_TYPE_ORDER: readonly ContentType[] = [
  'article',
  'external',
  'repo',
  'tool',
];

const CONTENT_TYPE_META: Record<
  ContentType,
  { label: string; icon: React.ReactNode }
> = {
  article: { label: '知识库', icon: <BookOpen className="h-3.5 w-3.5" /> },
  external: { label: '精选外链', icon: <Globe className="h-3.5 w-3.5" /> },
  repo: { label: '仓库', icon: <Code2 className="h-3.5 w-3.5" /> },
  tool: { label: '常用工具', icon: <Wrench className="h-3.5 w-3.5" /> },
};

interface BodyFetchState {
  requestKey: string;
  items: CosmicContent[];
  total: number;
  error: string | null;
}

interface DetailFetchState {
  requestKey: string;
  item: CosmicContent | null;
  error: string | null;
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

export function InspectDrawer(): React.ReactElement | null {
  const selectedBodyId = useCosmicStore((s) => s.selectedBodyId);
  const activePostSlug = useCosmicStore((s) => s.activePostSlug);
  const drawerOpen = useCosmicStore((s) => s.drawerOpen);
  const drawerExpanded = useCosmicStore((s) => s.drawerExpanded);
  const drawerTempHidden = useCosmicStore((s) => s.drawerTempHidden);
  const activeContentTab = useCosmicStore((s) => s.activeContentTab);
  const contentModeEnabled = useCosmicStore((s) => s.contentModeEnabled);
  const isAdminAuthenticated = useCosmicStore((s) => s.isAdminAuthenticated);
  const indexItems = useCosmicStore((s) => s.indexItems);
  const indexLoaded = useCosmicStore((s) => s.indexLoaded);
  const indexVersion = useCosmicStore((s) => s.indexVersion);
  const reducedMotion = useCosmicStore((s) => s.reducedMotion);

  const closeDrawer = useCosmicStore((s) => s.closeDrawer);
  const toggleDrawerExpanded = useCosmicStore((s) => s.toggleDrawerExpanded);
  const setDrawerTempHidden = useCosmicStore((s) => s.setDrawerTempHidden);
  const setActiveContentTab = useCosmicStore((s) => s.setActiveContentTab);
  const openPost = useCosmicStore((s) => s.openPost);
  const openAdminCreateForBody = useCosmicStore(
    (s) => s.openAdminCreateForBody
  );

  // In Content Mode, bodies always open on `00 <bodyName> · 概况档案` first until the user
  // explicitly selects a content category/record (stored as `contentBodyId`) or opens a postSlug.
  const [contentBodyId, setContentBodyId] = useState<string | null>(null);
  const [externalLangMode, setExternalLangMode] = useState<'en' | 'zh' | 'bilingual'>('zh');
  const [tocBodyOverrideSlug, setTocBodyOverrideSlug] = useState<string | null>(null);
  const [activeHeadingIndex, setActiveHeadingIndex] = useState<number>(0);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  const [bodyFetch, setBodyFetch] = useState<BodyFetchState>({
    requestKey: '',
    items: [],
    total: 0,
    error: null,
  });

  const [detailFetch, setDetailFetch] = useState<DetailFetchState>({
    requestKey: '',
    item: null,
    error: null,
  });

  const body = useMemo(
    () => (selectedBodyId ? getCelestialById(selectedBodyId) : undefined),
    [selectedBodyId]
  );

  const astronomyProfile = useMemo(
    () => (body ? getCelestialAstronomyProfile(body) : null),
    [body]
  );

  // Short-circuit network calls completely when the loaded index confirms this celestial body has 0 records
  const knownEmptyBody = useMemo(
    () =>
      Boolean(
        selectedBodyId &&
          indexLoaded &&
          !indexItems.some((item) => item.celestial_id === selectedBodyId)
      ),
    [indexItems, indexLoaded, selectedBodyId]
  );

  const bodyRequestKey =
    drawerOpen && contentModeEnabled && selectedBodyId && !knownEmptyBody
      ? makeBodyCacheKey(selectedBodyId, indexVersion, isAdminAuthenticated)
      : '';

  const detailRequestKey =
    drawerOpen && contentModeEnabled && activePostSlug
      ? `${activePostSlug}:${indexVersion}:${isAdminAuthenticated ? 'admin' : 'public'}`
      : '';

  const cachedBodyEntry = bodyRequestKey
    ? getCachedBodyContents(bodyRequestKey)
    : null;

  const cachedDetailItem =
    activePostSlug && detailRequestKey
      ? getCachedDetailContent(activePostSlug, indexVersion, isAdminAuthenticated)
      : null;

  // Fetch (or join an in-flight hover prefetch) for contents bound to the selected celestial body
  useEffect(() => {
    if (!drawerOpen || !selectedBodyId || !bodyRequestKey) {
      return;
    }
    if (getCachedBodyContents(bodyRequestKey)) {
      return;
    }

    let cancelled = false;
    void prefetchBodyContents(selectedBodyId, indexVersion, isAdminAuthenticated)
      .then((entry) => {
        if (cancelled) return;
        if (!entry) {
          setBodyFetch({
            requestKey: bodyRequestKey,
            items: [],
            total: 0,
            error: '加载内容失败',
          });
          return;
        }
        setBodyFetch({
          requestKey: bodyRequestKey,
          items: entry.items,
          total: entry.total,
          error: null,
        });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setBodyFetch({
          requestKey: bodyRequestKey,
          items: [],
          total: 0,
          error: error instanceof Error ? error.message : '加载内容失败',
        });
      });

    return () => {
      cancelled = true;
    };
  }, [
    drawerOpen,
    selectedBodyId,
    bodyRequestKey,
    indexVersion,
    isAdminAuthenticated,
  ]);

  // Fetch full single-record detail ONLY on cache miss (body fetch already hydrates detail cache)
  useEffect(() => {
    if (!drawerOpen || !activePostSlug || !detailRequestKey) {
      return;
    }
    if (getCachedDetailContent(activePostSlug, indexVersion, isAdminAuthenticated)) {
      return;
    }

    const controller = new AbortController();
    const url = `/api/contents/${encodeURIComponent(activePostSlug)}`;

    fetch(url, {
      signal: controller.signal,
      credentials: 'same-origin',
      cache: isAdminAuthenticated ? 'no-store' : 'default',
    })
      .then(async (response) => {
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }
        return (await response.json()) as { item?: CosmicContent };
      })
      .then((payload) => {
        if (controller.signal.aborted) return;
        if (payload.item) {
          setCachedDetailContent(
            payload.item,
            indexVersion,
            isAdminAuthenticated
          );
        }
        setDetailFetch({
          requestKey: detailRequestKey,
          item: payload.item ?? null,
          error: null,
        });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setDetailFetch({
          requestKey: detailRequestKey,
          item: null,
          error: error instanceof Error ? error.message : '加载详情失败',
        });
      });

    return () => controller.abort();
  }, [
    drawerOpen,
    activePostSlug,
    detailRequestKey,
    indexVersion,
    isAdminAuthenticated,
  ]);

  // Local Escape key listener strictly ignoring editable inputs & higher modals
  useEffect(() => {
    if (!drawerOpen) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) {
        return;
      }
      if (isEditableElement(event.target)) {
        return;
      }

      const state = useCosmicStore.getState();
      if (
        state.starMapOpen ||
        state.creditsOpen ||
        state.adminAuthModalOpen ||
        state.adminConsoleOpen
      ) {
        return;
      }

      event.preventDefault();
      closeDrawer();
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [drawerOpen, closeDrawer]);

  const bodyItems = useMemo(() => {
    const rawItems =
      bodyFetch.requestKey === bodyRequestKey
        ? bodyFetch.items
        : (cachedBodyEntry?.items ?? []);
    if (isAdminAuthenticated) {
      return rawItems;
    }
    // Defense-in-depth client filter
    return rawItems.filter(
      (item) =>
        item.status === 'published' && item.visibility !== 'admin_only'
    );
  }, [bodyFetch, bodyRequestKey, cachedBodyEntry, isAdminAuthenticated]);

  const activeDetailItem = useMemo(() => {
    if (!activePostSlug) return null;
    const candidate =
      detailFetch.requestKey === detailRequestKey &&
      detailFetch.item?.slug === activePostSlug
        ? detailFetch.item
        : (cachedDetailItem ??
          bodyItems.find((item) => item.slug === activePostSlug) ??
          null);

    if (!candidate) return null;
    if (
      !isAdminAuthenticated &&
      (candidate.status !== 'published' ||
        candidate.visibility === 'admin_only')
    ) {
      return null;
    }
    return candidate;
  }, [
    activePostSlug,
    detailFetch,
    detailRequestKey,
    cachedDetailItem,
    bodyItems,
    isAdminAuthenticated,
  ]);

  const isLoadingBody =
    Boolean(bodyRequestKey) &&
    !cachedBodyEntry &&
    bodyFetch.requestKey !== bodyRequestKey;

  const isLoadingDetail =
    Boolean(detailRequestKey) &&
    !activeDetailItem &&
    detailFetch.requestKey !== detailRequestKey;

  // Group items by ContentType
  const itemsByType = useMemo(() => {
    const grouped: Record<ContentType, CosmicContent[]> = {
      article: [],
      external: [],
      repo: [],
      tool: [],
    };
    for (const item of bodyItems) {
      grouped[item.type].push(item);
    }
    return grouped;
  }, [bodyItems]);

  // Preliminary index counts while full body fetch is in flight
  const preliminaryIndexCounts = useMemo(() => {
    const counts: Record<ContentType, number> = {
      article: 0,
      external: 0,
      repo: 0,
      tool: 0,
    };
    if (!selectedBodyId) return counts;
    for (const item of indexItems) {
      if (item.celestial_id !== selectedBodyId) continue;
      if (
        !isAdminAuthenticated &&
        (item.status !== 'published' || item.visibility === 'admin_only')
      ) {
        continue;
      }
      counts[item.type] += 1;
    }
    return counts;
  }, [indexItems, selectedBodyId, isAdminAuthenticated]);

  const preliminaryIndexTypes = useMemo(
    () => CONTENT_TYPE_ORDER.filter((type) => preliminaryIndexCounts[type] > 0),
    [preliminaryIndexCounts]
  );

  const availableTypes = useMemo(() => {
    const loadedTypes = CONTENT_TYPE_ORDER.filter(
      (type) => itemsByType[type].length > 0
    );
    if (loadedTypes.length > 0) {
      return loadedTypes;
    }
    return isLoadingBody ? preliminaryIndexTypes : [];
  }, [itemsByType, isLoadingBody, preliminaryIndexTypes]);

  // In pure astronomy mode, always show celestial dossier.
  // In Content Mode (`v v`), default to `00 <bodyName> · 概况档案` first unless the user
  // clicked a specific postSlug or explicitly switched into this body's content tabs.
  const showingProfile =
    !contentModeEnabled ||
    (!activePostSlug && contentBodyId !== selectedBodyId);

  const activeDrawerMode: DrawerMode = useMemo(() => {
    if (!contentModeEnabled || showingProfile) {
      return 'uncharted';
    }
    if (availableTypes.length === 0) {
      return 'uncharted';
    }
    if (activeDetailItem && availableTypes.includes(activeDetailItem.type)) {
      return activeDetailItem.type;
    }
    if (activeContentTab && availableTypes.includes(activeContentTab)) {
      return activeContentTab;
    }
    if (body && availableTypes.includes(body.defaultType)) {
      return body.defaultType;
    }
    return availableTypes[0] ?? 'uncharted';
  }, [
    contentModeEnabled,
    showingProfile,
    availableTypes,
    activeDetailItem,
    activeContentTab,
    body,
  ]);

  const activeReadingItem = useMemo(() => {
    if (!contentModeEnabled || showingProfile) return null;
    if (activeDetailItem && (activeDetailItem.type === 'article' || activeDetailItem.type === 'external')) {
      return activeDetailItem;
    }
    if (!activePostSlug && activeDrawerMode === 'article' && itemsByType.article.length === 1) {
      return itemsByType.article[0] ?? null;
    }
    if (!activePostSlug && activeDrawerMode === 'external' && itemsByType.external.length === 1) {
      return itemsByType.external[0] ?? null;
    }
    return null;
  }, [
    contentModeEnabled,
    showingProfile,
    activeDetailItem,
    activePostSlug,
    activeDrawerMode,
    itemsByType.article,
    itemsByType.external,
  ]);

  const activeReadingMarkdown = useMemo(() => {
    if (!activeReadingItem) return '';
    if (!isAdminAuthenticated && activeReadingItem.visibility === 'public_summary') {
      return '';
    }
    if (activeReadingItem.type === 'external') {
      if (externalLangMode === 'en') {
        return activeReadingItem.content_en ?? activeReadingItem.content_zh ?? '';
      }
      return activeReadingItem.content_zh ?? activeReadingItem.content_en ?? '';
    }
    return activeReadingItem.content_zh ?? activeReadingItem.content_en ?? '';
  }, [activeReadingItem, isAdminAuthenticated, externalLangMode]);

  const articleHeadings = useMemo(
    () => extractMarkdownHeadings(activeReadingMarkdown),
    [activeReadingMarkdown]
  );

  const activeReadingSlugKey = activeReadingItem?.slug ?? null;
  const canShowArticleToc =
    contentModeEnabled &&
    drawerExpanded &&
    Boolean(activeReadingItem) &&
    articleHeadings.length > 0;
  const showingArticleToc =
    canShowArticleToc && tocBodyOverrideSlug !== activeReadingSlugKey;

  // Scroll spy for wide-screen Article TOC
  useEffect(() => {
    if (!showingArticleToc) return;
    const container = scrollContainerRef.current;
    if (!container) return;

    const handleScroll = () => {
      const headingEls = container.querySelectorAll<HTMLElement>('[data-toc-heading="true"]');
      if (headingEls.length === 0) return;
      const containerTop = container.getBoundingClientRect().top;
      let currentIdx = 0;
      for (let i = 0; i < headingEls.length; i += 1) {
        const rect = headingEls[i].getBoundingClientRect();
        if (rect.top - containerTop <= 88) {
          currentIdx = i;
        } else {
          break;
        }
      }
      setActiveHeadingIndex(currentIdx);
    };

    handleScroll();
    container.addEventListener('scroll', handleScroll, { passive: true });
    return () => container.removeEventListener('scroll', handleScroll);
  }, [showingArticleToc, activeReadingSlugKey, articleHeadings.length]);

  if (!drawerOpen || !selectedBodyId || !body) {
    return null;
  }

  const transitionClass = reducedMotion
    ? ''
    : 'transition-[width,transform,opacity] duration-300 ease-out';

  // Floating restore pill when temporarily hidden to admire the stars
  if (drawerTempHidden) {
    return (
      <div className="pointer-events-auto fixed right-5 bottom-5 z-40 flex items-center gap-1.5 rounded-full border border-white/[0.14] bg-[rgba(11,12,17,0.88)] px-2 py-1.5 shadow-[0_16px_48px_rgba(0,0,0,0.65)] backdrop-blur-xl">
        <button
          type="button"
          onClick={() => setDrawerTempHidden(false)}
          className="flex items-center gap-2.5 rounded-full px-3 py-1 text-xs text-stone-100 transition-colors hover:bg-white/[0.08]"
        >
          <span
            className="h-2 w-2 rounded-full"
            style={{
              backgroundColor: body.accentColor,
              boxShadow: `0 0 8px ${body.themeColor}`,
            }}
          />
          <span className="font-medium tracking-wide">{body.nameZh}</span>
          <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-stone-400">
            {body.nameEn}
          </span>
          <span className="ml-1 inline-flex items-center gap-1 rounded-full border border-amber-200/30 bg-amber-200/10 px-2.5 py-0.5 font-mono text-[10px] text-amber-100">
            <Eye className="h-3 w-3" />
            恢复面板
          </span>
        </button>

        <button
          type="button"
          onClick={closeDrawer}
          aria-label="关闭阅读面板"
          title="关闭面板 (Esc)"
          className="rounded-full p-1.5 text-stone-400 transition-colors hover:bg-white/10 hover:text-stone-100"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  }

  const handleSelectProfile = () => {
    setContentBodyId(null);
    if (activePostSlug) {
      openPost(null);
    }
  };

  const handleSelectTab = (tab: ContentType) => {
    setContentBodyId(selectedBodyId);
    setActiveContentTab(tab);
    if (activePostSlug) {
      openPost(null);
    }
  };

  const handleToggleProfile = () => {
    if (showingProfile) {
      setContentBodyId(selectedBodyId);
    } else {
      handleSelectProfile();
    }
  };

  const totalLoadedRecords = bodyItems.length;
  const fetchError =
    bodyFetch.requestKey === bodyRequestKey ? bodyFetch.error : null;

  // Floating narrow left TOC entries (shown strictly in Content Display Mode):
  // - Always starts with `00 <bodyName> · 概况档案`
  // - For `tool` (e.g. ISS), show a single summary entry `常用工具 (N)` without listing individual tools
  // - For `article`, `external`, and `repo`, list the stored items directly without redundant type headers
  type TocEntry = {
    key: string;
    num: string;
    label: string;
    active: boolean;
    onSelect: () => void;
  };

  const tocEntries: TocEntry[] = [];
  let tocIdx = 1;
  const padNum = (n: number) => String(n).padStart(2, '0');

  if (contentModeEnabled) {
    tocEntries.push({
      key: 'toc-overview',
      num: '00',
      label: `${body.nameZh} · 概况档案`,
      active: showingProfile,
      onSelect: handleSelectProfile,
    });

    if (availableTypes.includes('tool')) {
      const toolCount =
        itemsByType.tool.length > 0
          ? itemsByType.tool.length
          : preliminaryIndexCounts.tool;
      tocEntries.push({
        key: 'toc-type-tool',
        num: padNum(tocIdx++),
        label: `${CONTENT_TYPE_META.tool.label} (${toolCount})`,
        active: !showingProfile && activeDrawerMode === 'tool',
        onSelect: () => handleSelectTab('tool'),
      });
    }

    const tocDirectItems =
      bodyItems.length > 0
        ? bodyItems.filter((item) => item.type !== 'tool')
        : indexItems.filter(
            (item) =>
              item.celestial_id === selectedBodyId &&
              item.type !== 'tool' &&
              (isAdminAuthenticated ||
                (item.status === 'published' && item.visibility !== 'admin_only'))
          );

    for (const item of tocDirectItems) {
      tocEntries.push({
        key: `toc-item-${item.slug}`,
        num: padNum(tocIdx++),
        label: item.title,
        active:
          !showingProfile &&
          (activePostSlug === item.slug ||
            (item.type === 'repo' &&
              activeDrawerMode === 'repo' &&
              !activePostSlug &&
              itemsByType.repo.length === 1)),
        onSelect: () => {
          setContentBodyId(selectedBodyId);
          setActiveContentTab(item.type);
          openPost(item.slug);
        },
      });
    }
  }

  return (
    <div className="pointer-events-none fixed top-4 right-4 bottom-4 z-40 flex items-start justify-end gap-3">
      {/* Floating Narrow Left TOC Card: Wide-Screen Article Outline OR Celestial Index */}
      {showingArticleToc ? (
        <nav
          aria-label="文章分级目录"
          data-testid="drawer-article-toc"
          className="pointer-events-auto hidden max-h-full w-56 shrink-0 flex-col overflow-hidden rounded-2xl border border-white/[0.11] bg-[rgba(11,12,17,0.88)] text-stone-200 shadow-[0_20px_60px_rgba(0,0,0,0.65)] backdrop-blur-xl xl:flex"
        >
          <div className="flex items-center justify-between gap-2 border-b border-white/[0.08] px-3.5 py-2.5">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium tracking-wider text-amber-100">
              <ListTree className="h-3.5 w-3.5 text-amber-200/80" />
              <span>文章目录</span>
            </span>
            <button
              type="button"
              onClick={() => setTocBodyOverrideSlug(activeReadingSlugKey)}
              title="切换回天体目录索引"
              className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-white/[0.03] px-1.5 py-0.5 font-mono text-[9.5px] text-stone-400 transition-colors hover:border-white/25 hover:text-stone-100"
            >
              <ArrowLeft className="h-2.5 w-2.5" />
              <span>天体</span>
            </button>
          </div>
          <ol className="min-h-0 flex-1 space-y-0.5 overflow-y-auto p-2">
            {articleHeadings.map((heading) => {
              const isActive = activeHeadingIndex === heading.index;
              const depth = heading.relativeDepth;
              const paddingClass =
                depth === 0
                  ? 'pl-2.5'
                  : depth === 1
                    ? 'pl-5'
                    : depth === 2
                      ? 'pl-7'
                      : 'pl-9';
              const textStyleClass =
                depth === 0
                  ? 'text-[11.5px] font-medium'
                  : depth === 1
                    ? 'text-[11px] font-normal'
                    : 'text-[10.5px] font-normal';

              return (
                <li key={`${heading.id}-${heading.index}`} className="relative">
                  {depth > 0 && (
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute top-1 bottom-1 w-px bg-white/[0.08]"
                      style={{ left: `${depth * 10 + 4}px` }}
                    />
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setActiveHeadingIndex(heading.index);
                      scrollToTocHeading(
                        scrollContainerRef.current,
                        heading,
                        reducedMotion
                      );
                    }}
                    className={`flex w-full items-start gap-2 rounded-lg border py-1.5 pr-2 text-left leading-snug transition-colors ${paddingClass} ${textStyleClass} ${
                      isActive
                        ? 'border-amber-200/30 bg-amber-200/[0.09] text-amber-50'
                        : depth === 0
                          ? 'border-transparent text-stone-200 hover:bg-white/[0.04] hover:text-white'
                          : 'border-transparent text-stone-400 hover:bg-white/[0.04] hover:text-stone-200'
                    }`}
                  >
                    {depth === 0 ? (
                      <span
                        aria-hidden="true"
                        className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${
                          isActive ? 'bg-amber-300' : 'bg-sky-300/60'
                        }`}
                      />
                    ) : (
                      <span
                        aria-hidden="true"
                        className={`mt-1.5 h-1 w-1 shrink-0 rounded-full ${
                          isActive ? 'bg-amber-200' : 'bg-stone-600'
                        }`}
                      />
                    )}
                    <span className="line-clamp-2">{heading.text}</span>
                  </button>
                </li>
              );
            })}
          </ol>
        </nav>
      ) : contentModeEnabled && tocEntries.length > 0 ? (
        <nav
          aria-label="阅读面板目录"
          data-testid="drawer-content-toc"
          className="pointer-events-auto hidden max-h-full w-48 shrink-0 flex-col overflow-hidden rounded-2xl border border-white/[0.11] bg-[rgba(11,12,17,0.84)] text-stone-200 shadow-[0_20px_60px_rgba(0,0,0,0.6)] backdrop-blur-xl xl:flex"
        >
          <div className="flex items-center justify-between border-b border-white/[0.08] px-3.5 py-2.5">
            <span className="text-[11px] font-medium tracking-wider text-stone-300">
              目录索引
            </span>
            {canShowArticleToc ? (
              <button
                type="button"
                onClick={() => setTocBodyOverrideSlug(null)}
                title="返回文章分级目录"
                className="inline-flex items-center gap-1 rounded-md border border-amber-200/25 bg-amber-200/10 px-1.5 py-0.5 font-mono text-[9.5px] text-amber-200 transition-colors hover:bg-amber-200/20"
              >
                <ListTree className="h-2.5 w-2.5" />
                <span>文章</span>
              </button>
            ) : (
              <span className="font-mono text-[10px] text-stone-500">
                {tocEntries.length}
              </span>
            )}
          </div>
          <ol className="min-h-0 flex-1 space-y-0.5 overflow-y-auto p-2">
            {tocEntries.map((entry) => (
              <li key={entry.key}>
                <button
                  type="button"
                  onClick={entry.onSelect}
                  className={`flex w-full items-start gap-2 rounded-xl border px-2.5 py-2 text-left text-[11px] leading-snug transition-colors ${
                    entry.active
                      ? 'border-amber-200/30 bg-amber-200/[0.08] text-stone-100'
                      : 'border-transparent text-stone-400 hover:bg-white/[0.04] hover:text-stone-200'
                  }`}
                >
                  <span className="mt-px shrink-0 font-mono text-[10px] text-stone-500">
                    {entry.num}
                  </span>
                  <span className="line-clamp-2">{entry.label}</span>
                </button>
              </li>
            ))}
          </ol>
        </nav>
      ) : null}

      {/* Main Floating Rounded Glass Card (30vw default, 62vw expanded) */}
      <aside
        role="complementary"
        aria-label={`${body.nameZh} 阅读面板`}
        className={`pointer-events-auto flex h-full flex-col overflow-hidden rounded-2xl border border-white/[0.12] bg-[rgba(11,12,17,0.86)] text-stone-100 shadow-[0_24px_80px_rgba(0,0,0,0.72)] backdrop-blur-xl ${
          drawerExpanded
            ? 'w-[calc(100vw-2rem)] md:w-[62vw] md:max-w-[920px]'
            : 'w-[calc(100vw-2rem)] md:w-[30vw] md:min-w-[340px] md:max-w-[460px]'
        } ${transitionClass}`}
      >
        {/* Subtle Top Metadata & Pill Control Bar */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/[0.08] bg-white/[0.02] px-4 py-2.5">
          <div className="flex min-w-0 items-center gap-2 font-mono text-[10px] uppercase tracking-[0.18em] text-stone-400">
            <span
              className="h-2 w-2 shrink-0 rounded-full"
              style={{
                backgroundColor: body.accentColor,
                boxShadow: `0 0 8px ${body.themeColor}`,
              }}
            />
            <span className="truncate">
              天体档案 · {body.category} · {body.nameEn}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {contentModeEnabled && totalLoadedRecords > 0 && (
              <button
                type="button"
                onClick={handleToggleProfile}
                aria-label="查看天体概况档案"
                title={showingProfile ? '查看寄存内容' : '返回 00 概况档案'}
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 font-mono text-[10px] transition-colors ${
                  showingProfile
                    ? 'border-amber-200/40 bg-amber-200/15 text-amber-100'
                    : 'border-white/[0.12] bg-white/[0.04] text-stone-300 hover:border-white/25 hover:text-white'
                }`}
              >
                <Info className="h-3 w-3" />
                <span className="hidden sm:inline">
                  {showingProfile ? '00 档案' : '概况'}
                </span>
              </button>
            )}

            {contentModeEnabled && isAdminAuthenticated && (
              <button
                type="button"
                onClick={() => openAdminCreateForBody(body.id)}
                aria-label="在此天体新建记录"
                title="在此天体新建记录"
                className="inline-flex items-center justify-center rounded-full border border-amber-200/35 bg-amber-200/10 p-1 text-amber-100 transition-colors hover:border-amber-200/60 hover:bg-amber-200/20"
              >
                <Plus className="h-3 w-3" />
              </button>
            )}

            <button
              type="button"
              onClick={toggleDrawerExpanded}
              aria-label={drawerExpanded ? '还原为 30% 宽度' : '展开为 62% 宽屏'}
              title={drawerExpanded ? '还原 30% 宽度' : '展开 62% 宽屏'}
              className="hidden items-center gap-1 rounded-full border border-white/[0.12] bg-white/[0.04] px-2.5 py-1 font-mono text-[10px] text-stone-300 transition-colors hover:border-white/25 hover:text-white md:inline-flex"
            >
              {drawerExpanded ? (
                <>
                  <Minimize2 className="h-3 w-3" />
                  <span>30%</span>
                </>
              ) : (
                <>
                  <Maximize2 className="h-3 w-3" />
                  <span>宽屏</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => setDrawerTempHidden(true)}
              aria-label="临时隐藏赏星"
              title="临时隐藏面板以欣赏星空"
              className="inline-flex items-center gap-1 rounded-full border border-white/[0.12] bg-white/[0.04] px-2.5 py-1 font-mono text-[10px] text-stone-300 transition-colors hover:border-amber-200/35 hover:text-amber-100"
            >
              <EyeOff className="h-3 w-3" />
              <span className="hidden sm:inline">赏星</span>
            </button>

            <button
              type="button"
              onClick={closeDrawer}
              aria-label="关闭面板"
              title="关闭面板 (Esc)"
              className="inline-flex items-center gap-1 rounded-full border border-white/[0.12] bg-white/[0.04] px-2.5 py-1 font-mono text-[10px] text-stone-300 transition-colors hover:border-white/30 hover:bg-white/10 hover:text-white"
            >
              <span>关闭</span>
              <X className="h-3 w-3" />
            </button>
          </div>
        </div>

        {/* Celestial Title & Filter Header */}
        <header className="shrink-0 border-b border-white/[0.07] px-5 pt-4 pb-3.5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h1 className="text-lg font-medium tracking-wide text-stone-100">
              {body.nameZh}
            </h1>
            <span className="font-mono text-[10px] text-stone-500">
              {contentModeEnabled && totalLoadedRecords > 0
                ? `${totalLoadedRecords} 条记录`
                : '概况档案'}
            </span>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-stone-400">
            {contentModeEnabled && !showingProfile
              ? body.subtitleZh
              : (astronomyProfile?.astronomySubtitleZh ?? body.physical.spectralOrClass)}
          </p>

          {/* Compact Telemetry Metadata */}
          <div className="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono text-[10px] uppercase tracking-[0.12em] text-stone-500">
            <span>{body.physical.spectralOrClass}</span>
            <span>·</span>
            <span>{body.physical.distanceDisplay}</span>
            {body.equatorial && (
              <>
                <span>·</span>
                <span>
                  RA {formatRA(body.equatorial.raHours)} / DEC{' '}
                  {formatDEC(body.equatorial.decDeg)}
                </span>
              </>
            )}
          </div>

          {/* Compact Pill Tabs on narrower viewports (< xl) where floating left TOC is hidden */}
          {contentModeEnabled && availableTypes.length > 0 && (
            <div
              role="tablist"
              aria-label="天体档案与内容切换"
              className="mt-3 flex flex-wrap items-center gap-1.5 xl:hidden"
            >
              <button
                type="button"
                role="tab"
                aria-selected={showingProfile}
                onClick={handleSelectProfile}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] transition-colors ${
                  showingProfile
                    ? 'border-amber-200/40 bg-amber-200/[0.12] text-stone-100'
                    : 'border-white/[0.1] bg-white/[0.03] text-stone-400 hover:border-white/25 hover:text-stone-200'
                }`}
              >
                <span className="font-mono text-[10px] text-stone-500">00</span>
                <Info className="h-3.5 w-3.5" />
                <span>概况档案</span>
              </button>

              {availableTypes.map((type, index) => {
                const meta = CONTENT_TYPE_META[type];
                const count =
                  itemsByType[type].length > 0
                    ? itemsByType[type].length
                    : preliminaryIndexCounts[type];
                const isSelected = !showingProfile && activeDrawerMode === type;

                return (
                  <button
                    key={type}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    onClick={() => handleSelectTab(type)}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] transition-colors ${
                      isSelected
                        ? 'border-amber-200/40 bg-amber-200/[0.12] text-stone-100'
                        : 'border-white/[0.1] bg-white/[0.03] text-stone-400 hover:border-white/25 hover:text-stone-200'
                    }`}
                  >
                    <span className="font-mono text-[10px] text-stone-500">
                      {padNum(index + 1)}
                    </span>
                    {meta.icon}
                    <span>{meta.label}</span>
                    {count > 0 && (
                      <span className="font-mono text-[10px] text-stone-400">
                        {count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </header>

        {/* Scrollable Content Region */}
        <div ref={scrollContainerRef} className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {contentModeEnabled && !showingProfile && fetchError && (
            <div className="mb-4 rounded-xl border border-rose-400/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
              内容加载失败：{fetchError}
            </div>
          )}

          {!showingProfile && isLoadingBody && bodyItems.length === 0 ? (
            <div className="space-y-3 py-2" aria-busy="true">
              <div className="h-4 w-1/3 animate-pulse rounded-lg bg-white/10" />
              <div className="h-24 w-full animate-pulse rounded-xl bg-white/[0.06]" />
              <div className="h-24 w-full animate-pulse rounded-xl bg-white/[0.04]" />
            </div>
          ) : activeDrawerMode === 'article' ? (
            <ArticleView
              items={itemsByType.article}
              activeItem={
                activeDetailItem?.type === 'article' ? activeDetailItem : null
              }
              activeSlug={activePostSlug}
              isLoadingDetail={isLoadingDetail}
              isAdmin={isAdminAuthenticated}
              accentColor={body.accentColor}
              reducedMotion={reducedMotion}
              hideInlineToc={showingArticleToc}
              onSelectSlug={openPost}
            />
          ) : activeDrawerMode === 'external' ? (
            <ExternalView
              items={itemsByType.external}
              activeItem={
                activeDetailItem?.type === 'external' ? activeDetailItem : null
              }
              activeSlug={activePostSlug}
              isLoadingDetail={isLoadingDetail}
              isAdmin={isAdminAuthenticated}
              accentColor={body.accentColor}
              onSelectSlug={openPost}
              onLangModeChange={setExternalLangMode}
            />
          ) : activeDrawerMode === 'repo' ? (
            <RepoCardView
              items={itemsByType.repo}
              isAdmin={isAdminAuthenticated}
              accentColor={body.accentColor}
            />
          ) : activeDrawerMode === 'tool' ? (
            <ToolLaunchpad
              items={itemsByType.tool}
              isAdmin={isAdminAuthenticated}
              accentColor={body.accentColor}
            />
          ) : (
            <UnchartedCard body={body} />
          )}
        </div>
      </aside>
    </div>
  );
}

export default InspectDrawer;
