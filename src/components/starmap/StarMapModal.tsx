'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { BookOpen, Compass, Terminal, X } from 'lucide-react';
import { CELESTIAL_CATALOG, getCelestialById } from '@/data/celestialCatalog';
import type { ConstellationDef } from '@/data/constellations';
import { useCosmicStore } from '@/store/useCosmicStore';
import type { CelestialNode, CosmicIndexItem, ViewMode } from '@/types/cosmic';
import {
  SearchSidebar,
  useStarMapSearch,
  type ContentTypeFilter,
  type RegionFilter,
} from './SearchSidebar';
import { VectorStarMap } from './VectorStarMap';

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const tagName = target.tagName;
  if (tagName === 'INPUT' || tagName === 'TEXTAREA' || tagName === 'SELECT') {
    return true;
  }
  return target.isContentEditable;
}

function bodyBelongsToView(body: CelestialNode, view: ViewMode): boolean {
  return body.viewMode === view || (body.secondaryViews?.includes(view) ?? false);
}

function StarMapModalContent() {
  const viewMode = useCosmicStore((s) => s.viewMode);
  const selectedBodyId = useCosmicStore((s) => s.selectedBodyId);
  const contentModeEnabled = useCosmicStore((s) => s.contentModeEnabled);
  const indexItems = useCosmicStore((s) => s.indexItems);
  const indexLoaded = useCosmicStore((s) => s.indexLoaded);
  const indexLoading = useCosmicStore((s) => s.indexLoading);
  const isAdminAuthenticated = useCosmicStore((s) => s.isAdminAuthenticated);
  const reducedMotion = useCosmicStore((s) => s.reducedMotion);

  const setStarMapOpen = useCosmicStore((s) => s.setStarMapOpen);
  const toggleContentMode = useCosmicStore((s) => s.toggleContentMode);
  const selectBody = useCosmicStore((s) => s.selectBody);
  const requestViewTransition = useCosmicStore((s) => s.requestViewTransition);
  const setActiveContentTab = useCosmicStore((s) => s.setActiveContentTab);
  const setAdminAuthModalOpen = useCosmicStore((s) => s.setAdminAuthModalOpen);
  const setAdminConsoleOpen = useCosmicStore((s) => s.setAdminConsoleOpen);
  const refreshIndex = useCosmicStore((s) => s.refreshIndex);

  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<ContentTypeFilter>('all');
  const [regionFilter, setRegionFilter] = useState<RegionFilter>('all');
  const [activeMapView, setActiveMapView] = useState<ViewMode>(viewMode);
  const [hoveredBodyId, setHoveredBodyId] = useState<string | null>(null);

  // Lazily sync index on first open if not yet loaded
  useEffect(() => {
    if (!indexLoaded && !indexLoading) {
      void refreshIndex();
    }
  }, [indexLoaded, indexLoading, refreshIndex]);

  // Local Escape listener strictly ignoring INPUT / TEXTAREA / SELECT / contentEditable
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') {
        return;
      }
      if (isEditableTarget(event.target)) {
        return;
      }
      event.preventDefault();
      setStarMapOpen(false);
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [setStarMapOpen]);

  const searchState = useStarMapSearch(
    indexItems,
    query,
    typeFilter,
    regionFilter
  );

  const bodyCountMap = useMemo(() => {
    const counts = new Map<string, { published: number; draft: number }>();
    for (const item of indexItems) {
      const current = counts.get(item.celestial_id) ?? { published: 0, draft: 0 };
      if (item.status === 'published') {
        current.published += 1;
      } else {
        current.draft += 1;
      }
      counts.set(item.celestial_id, current);
    }
    return counts;
  }, [indexItems]);

  const handleRegionFilterChange = useCallback((nextRegion: RegionFilter) => {
    setRegionFilter(nextRegion);
    if (nextRegion !== 'all') {
      setActiveMapView(nextRegion);
    }
  }, []);

  const handleSidebarHoverBody = useCallback(
    (bodyId: string | null) => {
      setHoveredBodyId(bodyId);
      if (!bodyId || regionFilter !== 'all') {
        return;
      }
      const body = getCelestialById(bodyId);
      if (body && !bodyBelongsToView(body, activeMapView)) {
        setActiveMapView(body.viewMode);
      }
    },
    [activeMapView, regionFilter]
  );

  const handleResetFilters = useCallback(() => {
    setQuery('');
    setTypeFilter('all');
    setRegionFilter('all');
  }, []);

  const navigateToTarget = useCallback(
    (
      body: CelestialNode,
      preferredView: ViewMode,
      postSlug: string | null,
      contentType?: CosmicIndexItem['type']
    ) => {
      const targetView = bodyBelongsToView(body, preferredView)
        ? preferredView
        : body.viewMode;

      if (targetView !== viewMode) {
        requestViewTransition({
          viewMode: targetView,
          celestialId: body.id,
          postSlug,
        });
        setStarMapOpen(false);
        return;
      }

      selectBody(body.id, postSlug);
      if (contentType) {
        setActiveContentTab(contentType);
      }
      setStarMapOpen(false);
    },
    [
      requestViewTransition,
      selectBody,
      setActiveContentTab,
      setStarMapOpen,
      viewMode,
    ]
  );

  const handleSelectContent = useCallback(
    (item: CosmicIndexItem) => {
      const body = getCelestialById(item.celestial_id);
      if (!body) {
        selectBody(item.celestial_id, item.slug);
        setStarMapOpen(false);
        return;
      }
      const preferredView =
        regionFilter !== 'all' && bodyBelongsToView(body, regionFilter)
          ? regionFilter
          : bodyBelongsToView(body, viewMode)
            ? viewMode
            : body.viewMode;

      navigateToTarget(body, preferredView, item.slug, item.type);
    },
    [navigateToTarget, regionFilter, selectBody, setStarMapOpen, viewMode]
  );

  const handleSelectBodyFromSidebar = useCallback(
    (body: CelestialNode) => {
      const preferredView =
        regionFilter !== 'all' && bodyBelongsToView(body, regionFilter)
          ? regionFilter
          : bodyBelongsToView(body, viewMode)
            ? viewMode
            : body.viewMode;

      navigateToTarget(body, preferredView, null);
    },
    [navigateToTarget, regionFilter, viewMode]
  );

  const handleSelectBodyFromMap = useCallback(
    (body: CelestialNode, mapView: ViewMode) => {
      navigateToTarget(body, mapView, null);
    },
    [navigateToTarget]
  );

  const handleWarpToScale = useCallback(
    (targetView: ViewMode) => {
      setStarMapOpen(false);
      if (targetView !== viewMode) {
        requestViewTransition({ viewMode: targetView, celestialId: null });
      }
    },
    [requestViewTransition, setStarMapOpen, viewMode]
  );

  const handleSelectConstellationFromMap = useCallback(
    (constellation: ConstellationDef) => {
      setStarMapOpen(false);
      const dispatchFocus = () => {
        if (typeof window === 'undefined') return;
        window.dispatchEvent(
          new CustomEvent('cosmographia:focus-constellation', {
            detail: {
              id: constellation.id,
              raHours: constellation.center[0],
              decDeg: constellation.center[1],
            },
          })
        );
      };

      if (viewMode !== 'deep_space') {
        requestViewTransition({ viewMode: 'deep_space', celestialId: null });
        window.setTimeout(dispatchFocus, reducedMotion ? 120 : 880);
      } else {
        dispatchFocus();
      }
    },
    [reducedMotion, requestViewTransition, setStarMapOpen, viewMode]
  );

  const handleAdminTrigger = useCallback(() => {
    setStarMapOpen(false);
    if (isAdminAuthenticated) {
      setAdminConsoleOpen(true);
    } else {
      setAdminAuthModalOpen(true);
    }
  }, [
    isAdminAuthenticated,
    setAdminAuthModalOpen,
    setAdminConsoleOpen,
    setStarMapOpen,
  ]);

  return (
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-label="星图与全局检索"
      data-testid="starmap-modal"
      initial={reducedMotion ? { opacity: 1 } : { opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={reducedMotion ? { opacity: 0 } : { opacity: 0 }}
      transition={{ duration: reducedMotion ? 0.05 : 0.2 }}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          setStarMapOpen(false);
        }
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-[rgba(4,6,13,0.72)] p-3 backdrop-blur-sm sm:p-6"
    >
      <motion.div
        initial={reducedMotion ? { opacity: 1 } : { opacity: 0, scale: 0.97, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.98, y: 8 }}
        transition={{ duration: reducedMotion ? 0.05 : 0.22, ease: 'easeOut' }}
        className="relative flex h-[85vh] w-[85vw] max-h-[920px] max-w-[1440px] flex-col overflow-hidden rounded-sm border border-white/10 bg-[rgba(10,14,24,0.75)] shadow-[0_24px_80px_rgba(0,0,0,0.65)] backdrop-blur-md"
      >
        {/* Modal Observatory Header */}
        <header className="flex shrink-0 items-center justify-between gap-4 border-b border-white/10 px-4 py-3 sm:px-5">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-sm border border-amber-200/30 bg-amber-200/10 text-amber-200">
              <Compass className="h-4 w-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="truncate font-mono text-xs font-medium uppercase tracking-[0.26em] text-slate-100">
                  {contentModeEnabled
                    ? 'STAR MAP // 星图与全局检索'
                    : 'STAR MAP // 宇宙星图概览'}
                </h2>
              </div>
              <p className="hidden font-mono text-[10px] tracking-[0.16em] text-slate-400 sm:block">
                {contentModeEnabled
                  ? `${CELESTIAL_CATALOG.length} CELESTIAL COORDINATES · ${indexItems.length} INDEXED RECORDS`
                  : `${CELESTIAL_CATALOG.length} CELESTIAL COORDINATES · OBSERVATORY ATLAS`}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <span className="hidden rounded-sm border border-white/10 bg-white/[0.03] px-2 py-0.5 font-mono text-[10px] tracking-[0.14em] text-slate-400 md:inline-block">
              ESC CLOSE
            </span>
            <button
              type="button"
              onClick={() => setStarMapOpen(false)}
              aria-label="关闭星图弹窗"
              data-testid="starmap-close-button"
              className="inline-flex h-8 w-8 items-center justify-center rounded-sm border border-white/10 bg-white/[0.03] text-slate-300 transition-colors hover:border-white/25 hover:bg-white/[0.08] hover:text-white"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </header>

        {/* Main Layout: Full-width Star Map in Astronomy Mode; 35% / 65% Split in Content Display Mode */}
        <div
          className={`grid min-h-0 flex-1 grid-cols-1 ${
            contentModeEnabled ? 'lg:grid-cols-[35%_65%]' : ''
          }`}
        >
          {contentModeEnabled ? (
            <SearchSidebar
              query={query}
              onQueryChange={setQuery}
              typeFilter={typeFilter}
              onTypeFilterChange={setTypeFilter}
              regionFilter={regionFilter}
              onRegionFilterChange={handleRegionFilterChange}
              searchState={searchState}
              indexLoading={indexLoading}
              totalIndexCount={indexItems.length}
              bodyCountMap={bodyCountMap}
              hoveredBodyId={hoveredBodyId}
              selectedBodyId={selectedBodyId}
              onHoverBody={handleSidebarHoverBody}
              onSelectContent={handleSelectContent}
              onSelectBody={handleSelectBodyFromSidebar}
              onResetFilters={handleResetFilters}
            />
          ) : null}

          <VectorStarMap
            activeView={activeMapView}
            currentSceneView={viewMode}
            onChangeView={setActiveMapView}
            hoveredBodyId={hoveredBodyId}
            selectedBodyId={selectedBodyId}
            matchedBodyIds={
              contentModeEnabled ? searchState.matchedBodyIds : new Set<string>()
            }
            bodyCountMap={bodyCountMap}
            contentModeEnabled={contentModeEnabled}
            reducedMotion={reducedMotion}
            onHoverBody={setHoveredBodyId}
            onSelectBody={handleSelectBodyFromMap}
            onWarpToScale={handleWarpToScale}
            onSelectConstellation={handleSelectConstellationFromMap}
          />
        </div>

        {/* Footer Bar with Minimal Fallback Content Mode (V·V) & Admin (C·C) Triggers */}
        <footer className="flex shrink-0 items-center justify-between gap-3 border-t border-white/10 bg-[rgba(6,9,16,0.72)] px-4 py-2">
          <div className="flex items-center gap-3 font-mono text-[10px] tracking-[0.14em] text-slate-500">
            <span>COSMOGRAPHIA // ASTROMETRY CONSOLE</span>
            <span className="hidden sm:inline text-slate-600">|</span>
            <span className="hidden sm:inline text-slate-400/80">
              {contentModeEnabled
                ? '悬停词条脉冲定位 · 点击即刻跨星域跃迁'
                : '悬停天体查看坐标 · 点击即刻跨星域跃迁'}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={toggleContentMode}
              aria-pressed={contentModeEnabled}
              aria-label={
                contentModeEnabled
                  ? '关闭内容展示模式，返回纯天文探索'
                  : '切换至内容展示模式'
              }
              title="切换内容展示模式 (v v)"
              data-testid="starmap-content-mode-trigger"
              className={`inline-flex items-center gap-1.5 rounded-sm border px-2 py-1 font-mono text-[10px] uppercase tracking-[0.16em] transition-colors ${
                contentModeEnabled
                  ? 'border-amber-200/40 bg-amber-200/12 text-amber-200 hover:border-amber-200/65 hover:bg-amber-200/18'
                  : 'border-white/8 bg-transparent text-slate-500/80 hover:border-white/20 hover:bg-white/[0.04] hover:text-slate-300'
              }`}
            >
              <BookOpen className="h-3 w-3" aria-hidden="true" />
              <span className="hidden sm:inline">
                {contentModeEnabled ? 'ARCHIVE' : 'V·V'}
              </span>
            </button>

            <button
              type="button"
              onClick={handleAdminTrigger}
              aria-label={
                isAdminAuthenticated
                  ? '打开指挥官控制台'
                  : '进入管理员身份验证'
              }
              title="COSMOGRAPHIA // COMMANDER CONSOLE (c c)"
              data-testid="starmap-admin-trigger"
              className={`inline-flex items-center gap-1.5 rounded-sm border px-2 py-1 font-mono text-[10px] uppercase tracking-[0.16em] transition-colors ${
                isAdminAuthenticated
                  ? 'border-amber-200/35 bg-amber-200/10 text-amber-200 hover:border-amber-200/60 hover:bg-amber-200/15'
                  : 'border-white/8 bg-transparent text-slate-500/80 hover:border-white/20 hover:bg-white/[0.04] hover:text-slate-300'
              }`}
            >
              <Terminal className="h-3 w-3" aria-hidden="true" />
              <span className="hidden sm:inline">
                {isAdminAuthenticated ? 'CMD' : 'C·C'}
              </span>
            </button>
          </div>
        </footer>
      </motion.div>
    </motion.div>
  );
}

export function StarMapModal() {
  const starMapOpen = useCosmicStore((s) => s.starMapOpen);

  return (
    <AnimatePresence>
      {starMapOpen ? <StarMapModalContent key="starmap-modal" /> : null}
    </AnimatePresence>
  );
}

export default StarMapModal;
