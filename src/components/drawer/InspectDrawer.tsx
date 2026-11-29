'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Code2,
  Eye,
  EyeOff,
  Globe,
  Info,
  Maximize2,
  Minimize2,
  Plus,
  Wrench,
  X,
} from 'lucide-react';
import { getCelestialById } from '@/data/celestialCatalog';
import { formatDEC, formatRA } from '@/lib/astro';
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
  repo: { label: '仓库与提示词', icon: <Code2 className="h-3.5 w-3.5" /> },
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
  const isAdminAuthenticated = useCosmicStore((s) => s.isAdminAuthenticated);
  const indexItems = useCosmicStore((s) => s.indexItems);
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

  // Track whether user toggled the Celestial Profile view for a specific body
  const [profileBodyId, setProfileBodyId] = useState<string | null>(null);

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

  const bodyRequestKey =
    drawerOpen && selectedBodyId
      ? `${selectedBodyId}:${indexVersion}:${isAdminAuthenticated ? 'admin' : 'public'}`
      : '';

  const detailRequestKey =
    drawerOpen && activePostSlug
      ? `${activePostSlug}:${indexVersion}:${isAdminAuthenticated ? 'admin' : 'public'}`
      : '';

  // Fetch all contents bound to the selected celestial body: GET /api/contents -> { items, total }
  useEffect(() => {
    if (!drawerOpen || !selectedBodyId || !bodyRequestKey) {
      return;
    }

    const controller = new AbortController();
    const url = `/api/contents?celestial_id=${encodeURIComponent(selectedBodyId)}&limit=100`;

    fetch(url, {
      signal: controller.signal,
      credentials: 'same-origin',
      cache: isAdminAuthenticated ? 'no-store' : 'default',
    })
      .then(async (response) => {
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }
        return (await response.json()) as {
          items?: CosmicContent[];
          total?: number;
        };
      })
      .then((payload) => {
        if (controller.signal.aborted) return;
        const items = Array.isArray(payload.items) ? payload.items : [];
        const total =
          typeof payload.total === 'number' ? payload.total : items.length;
        setBodyFetch({
          requestKey: bodyRequestKey,
          items,
          total,
          error: null,
        });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setBodyFetch({
          requestKey: bodyRequestKey,
          items: [],
          total: 0,
          error: error instanceof Error ? error.message : '加载内容失败',
        });
      });

    return () => controller.abort();
  }, [drawerOpen, selectedBodyId, bodyRequestKey, isAdminAuthenticated]);

  // Fetch full single-record detail when activePostSlug is set: GET /api/contents/[slug] -> { item }
  useEffect(() => {
    if (!drawerOpen || !activePostSlug || !detailRequestKey) {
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
  }, [drawerOpen, activePostSlug, detailRequestKey, isAdminAuthenticated]);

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

  const isLoadingBody =
    Boolean(bodyRequestKey) && bodyFetch.requestKey !== bodyRequestKey;

  const isLoadingDetail =
    Boolean(detailRequestKey) && detailFetch.requestKey !== detailRequestKey;

  const bodyItems = useMemo(() => {
    if (bodyFetch.requestKey !== bodyRequestKey) {
      return [] as CosmicContent[];
    }
    if (isAdminAuthenticated) {
      return bodyFetch.items;
    }
    // Defense-in-depth client filter
    return bodyFetch.items.filter(
      (item) =>
        item.status === 'published' && item.visibility !== 'admin_only'
    );
  }, [bodyFetch, bodyRequestKey, isAdminAuthenticated]);

  const activeDetailItem = useMemo(() => {
    if (!activePostSlug) return null;
    if (
      detailFetch.requestKey === detailRequestKey &&
      detailFetch.item &&
      detailFetch.item.slug === activePostSlug
    ) {
      if (
        !isAdminAuthenticated &&
        (detailFetch.item.status !== 'published' ||
          detailFetch.item.visibility === 'admin_only')
      ) {
        return null;
      }
      return detailFetch.item;
    }
    return bodyItems.find((item) => item.slug === activePostSlug) ?? null;
  }, [
    activePostSlug,
    detailFetch,
    detailRequestKey,
    bodyItems,
    isAdminAuthenticated,
  ]);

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
  const preliminaryIndexTypes = useMemo(() => {
    if (!selectedBodyId) return [] as ContentType[];
    const present = new Set<ContentType>();
    for (const item of indexItems) {
      if (item.celestial_id !== selectedBodyId) continue;
      if (
        !isAdminAuthenticated &&
        (item.status !== 'published' || item.visibility === 'admin_only')
      ) {
        continue;
      }
      present.add(item.type);
    }
    return CONTENT_TYPE_ORDER.filter((type) => present.has(type));
  }, [indexItems, selectedBodyId, isAdminAuthenticated]);

  const availableTypes = useMemo(() => {
    const loadedTypes = CONTENT_TYPE_ORDER.filter(
      (type) => itemsByType[type].length > 0
    );
    if (loadedTypes.length > 0) {
      return loadedTypes;
    }
    return isLoadingBody ? preliminaryIndexTypes : [];
  }, [itemsByType, isLoadingBody, preliminaryIndexTypes]);

  const showingProfile =
    Boolean(selectedBodyId) && profileBodyId === selectedBodyId;

  const activeDrawerMode: DrawerMode = useMemo(() => {
    if (showingProfile) {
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
  }, [showingProfile, availableTypes, activeDetailItem, activeContentTab, body]);

  if (!drawerOpen || !selectedBodyId || !body) {
    return null;
  }

  const transitionClass = reducedMotion
    ? ''
    : 'transition-[width,transform,opacity] duration-300 ease-out';

  // Floating restore pill when temporarily hidden to admire the stars
  if (drawerTempHidden) {
    return (
      <div className="pointer-events-auto fixed right-6 bottom-6 z-40 flex items-center gap-1.5 rounded-sm border border-white/15 bg-[rgba(10,14,24,0.82)] p-1.5 shadow-2xl backdrop-blur-md">
        <button
          type="button"
          onClick={() => setDrawerTempHidden(false)}
          className="flex items-center gap-2.5 rounded-sm px-3 py-1.5 text-xs text-slate-100 transition-colors hover:bg-white/[0.08]"
        >
          <span
            className="h-2.5 w-2.5 rounded-full"
            style={{
              backgroundColor: body.accentColor,
              boxShadow: `0 0 8px ${body.themeColor}`,
            }}
          />
          <span className="font-medium">{body.nameZh}</span>
          <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-slate-400">
            {body.nameEn}
          </span>
          <span className="ml-1 inline-flex items-center gap-1 rounded-sm border border-sky-300/35 bg-sky-300/10 px-2 py-0.5 font-mono text-[10px] text-sky-200">
            <Eye className="h-3 w-3" />
            恢复面板
          </span>
        </button>

        <button
          type="button"
          onClick={closeDrawer}
          aria-label="关闭阅读面板"
          title="关闭面板 (Esc)"
          className="rounded-sm p-1.5 text-slate-400 transition-colors hover:bg-white/10 hover:text-slate-100"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  }

  const handleSelectTab = (tab: ContentType) => {
    setProfileBodyId(null);
    setActiveContentTab(tab);
    if (activePostSlug) {
      openPost(null);
    }
  };

  const handleToggleProfile = () => {
    setProfileBodyId((prev) =>
      prev === selectedBodyId ? null : selectedBodyId
    );
  };

  const totalLoadedRecords = bodyItems.length;
  const fetchError =
    bodyFetch.requestKey === bodyRequestKey ? bodyFetch.error : null;

  return (
    <aside
      role="complementary"
      aria-label={`${body.nameZh} 阅读面板`}
      className={`pointer-events-auto fixed top-0 right-0 bottom-0 z-40 flex flex-col border-l border-white/10 bg-[rgba(10,14,24,0.75)] text-slate-100 shadow-2xl backdrop-blur-md ${
        drawerExpanded ? 'w-full md:w-[75vw]' : 'w-full md:w-[45vw]'
      } min-w-[320px] max-w-[96vw] ${transitionClass}`}
    >
      {/* Top Celestial Instrument Header */}
      <header className="shrink-0 border-b border-white/10 px-5 pt-4 pb-3.5">
        <div className="flex items-start justify-between gap-3">
          {/* Celestial Identity */}
          <div className="flex min-w-0 items-start gap-3">
            <span
              className="mt-1.5 h-3 w-3 shrink-0 rounded-full"
              style={{
                backgroundColor: body.accentColor,
                boxShadow: `0 0 12px ${body.themeColor}`,
              }}
            />
            <div className="min-w-0">
              <div className="flex flex-wrap items-baseline gap-2">
                <h1 className="truncate text-lg font-medium tracking-wide text-slate-100">
                  {body.nameZh}
                </h1>
                <span className="font-mono text-xs uppercase tracking-[0.2em] text-slate-400">
                  {body.nameEn}
                </span>
              </div>
              <p className="mt-0.5 truncate text-xs text-slate-400">
                {body.subtitleZh}
              </p>
            </div>
          </div>

          {/* Drawer Control Toolbar */}
          <div className="flex shrink-0 items-center gap-1">
            {totalLoadedRecords > 0 && (
              <button
                type="button"
                onClick={handleToggleProfile}
                aria-label="查看天体档案"
                title={showingProfile ? '返回内容视图' : '查看天体物理档案'}
                className={`inline-flex items-center gap-1 rounded-sm border px-2 py-1.5 font-mono text-[11px] transition-colors ${
                  showingProfile
                    ? 'border-sky-300/45 bg-sky-300/15 text-sky-100'
                    : 'border-white/10 bg-white/[0.03] text-slate-300 hover:border-white/25 hover:text-white'
                }`}
              >
                <Info className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">档案</span>
              </button>
            )}

            {isAdminAuthenticated && (
              <button
                type="button"
                onClick={() => openAdminCreateForBody(body.id)}
                aria-label="在此天体新建记录"
                title="在此天体新建记录"
                className="inline-flex items-center gap-1 rounded-sm border border-amber-200/35 bg-amber-200/10 px-2 py-1.5 font-mono text-[11px] text-amber-100 transition-colors hover:border-amber-200/60 hover:bg-amber-200/20"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            )}

            <button
              type="button"
              onClick={toggleDrawerExpanded}
              aria-label={drawerExpanded ? '还原为 45% 宽度' : '展开为 75% 宽屏'}
              title={drawerExpanded ? '切换 45% 宽度' : '切换 75% 宽屏'}
              className="hidden items-center gap-1 rounded-sm border border-white/10 bg-white/[0.03] px-2 py-1.5 font-mono text-[11px] text-slate-300 transition-colors hover:border-sky-300/40 hover:text-sky-100 md:inline-flex"
            >
              {drawerExpanded ? (
                <>
                  <Minimize2 className="h-3.5 w-3.5" />
                  <span>45%</span>
                </>
              ) : (
                <>
                  <Maximize2 className="h-3.5 w-3.5" />
                  <span>75%</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => setDrawerTempHidden(true)}
              aria-label="临时隐藏赏星"
              title="临时隐藏面板以欣赏星空"
              className="inline-flex items-center gap-1 rounded-sm border border-white/10 bg-white/[0.03] px-2 py-1.5 font-mono text-[11px] text-slate-300 transition-colors hover:border-sky-300/40 hover:text-sky-100"
            >
              <EyeOff className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">赏星</span>
            </button>

            <button
              type="button"
              onClick={closeDrawer}
              aria-label="关闭面板"
              title="关闭面板 (Esc)"
              className="inline-flex items-center justify-center rounded-sm border border-white/10 bg-white/[0.03] p-1.5 text-slate-300 transition-colors hover:border-white/30 hover:bg-white/10 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Telemetry Strip */}
        <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[10px] uppercase tracking-[0.14em] text-slate-500">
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

        {/* Multi-Type Tabs (rendered automatically when celestial body holds multiple content types) */}
        {availableTypes.length > 1 && (
          <div
            role="tablist"
            aria-label="内容类型切换"
            className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-white/10 pt-3"
          >
            {availableTypes.map((type) => {
              const meta = CONTENT_TYPE_META[type];
              const count = itemsByType[type].length;
              const isSelected = !showingProfile && activeDrawerMode === type;

              return (
                <button
                  key={type}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => handleSelectTab(type)}
                  className={`inline-flex items-center gap-1.5 rounded-sm border px-2.5 py-1.5 font-mono text-[11px] transition-colors ${
                    isSelected
                      ? 'border-sky-300/45 bg-sky-300/15 text-sky-100'
                      : 'border-white/10 bg-white/[0.03] text-slate-400 hover:border-white/25 hover:text-slate-200'
                  }`}
                >
                  {meta.icon}
                  <span>{meta.label}</span>
                  {count > 0 && (
                    <span className="rounded-sm bg-white/10 px-1 py-0.2 text-[10px] text-slate-300">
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
      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
        {fetchError && (
          <div className="mb-4 rounded-sm border border-rose-400/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
            内容加载失败：{fetchError}
          </div>
        )}

        {isLoadingBody && bodyItems.length === 0 ? (
          <div className="space-y-3 py-2" aria-busy="true">
            <div className="h-4 w-1/3 animate-pulse rounded-sm bg-white/10" />
            <div className="h-24 w-full animate-pulse rounded-sm bg-white/[0.06]" />
            <div className="h-24 w-full animate-pulse rounded-sm bg-white/[0.04]" />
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
          <UnchartedCard
            body={body}
            isAdmin={isAdminAuthenticated}
            isUncharted={totalLoadedRecords === 0}
            onCreateFirst={openAdminCreateForBody}
          />
        )}
      </div>
    </aside>
  );
}

export default InspectDrawer;
