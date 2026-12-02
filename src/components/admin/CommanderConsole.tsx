'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  EyeOff,
  Loader2,
  Lock,
  LogOut,
  Orbit,
  Pin,
  Plus,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import {
  CELESTIAL_CATALOG,
  getCelestialById,
} from '@/data/celestialCatalog';
import {
  clearContentCaches,
  getCachedDetailContent,
  prefetchContentDetail,
  setCachedDetailContent,
} from '@/lib/contentCache';
import { useCosmicStore } from '@/store/useCosmicStore';
import type {
  ContentStatus,
  ContentType,
  CosmicContent,
  CosmicIndexItem,
} from '@/types/cosmic';
import { CelestialKnowledgeGraph } from './CelestialKnowledgeGraph';
import { ConsoleCosmicBackdrop } from './ConsoleCosmicBackdrop';
import { ContentEditor } from './ContentEditor';

interface AdminIndexResponse {
  items: CosmicIndexItem[];
  total: number;
  generated_at: string;
}

interface ContentDetailResponse {
  item?: CosmicContent;
  error?: string;
}

type WorkspaceMode = 'overview' | 'create' | 'edit';
type StatusFilterMode = 'all' | ContentStatus | 'private';

const PAGE_SIZE = 10;

const TYPE_LABELS: Record<ContentType, string> = {
  article: '知识库',
  external: '精选外链',
  repo: '仓库',
  tool: '常用工具',
};

const TYPE_TABS: ReadonlyArray<{ value: 'all' | ContentType; label: string }> = [
  { value: 'all', label: '全部' },
  { value: 'article', label: '知识库' },
  { value: 'external', label: '精选外链' },
  { value: 'repo', label: '仓库' },
  { value: 'tool', label: '常用工具' },
];

const STATUS_PILLS: ReadonlyArray<{ value: StatusFilterMode; label: string }> = [
  { value: 'all', label: '全部状态' },
  { value: 'published', label: '已发布' },
  { value: 'draft', label: '草稿' },
  { value: 'private', label: '仅私密' },
];

function isEditableEventTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
    return true;
  }
  if (target.isContentEditable) {
    return true;
  }
  return Boolean(
    target.closest('[contenteditable="true"], [contenteditable=""]')
  );
}

function formatShortDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
  });
}

function formatLedgerDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '--.-- / ----';
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  const year = date.getFullYear();
  return `${month}.${day} / ${year}`;
}

interface CommanderConsoleWorkspaceProps {
  initialEditingId: string | null;
  initialPreselectedBody: string | null;
}

function CommanderConsoleWorkspace({
  initialEditingId,
  initialPreselectedBody,
}: CommanderConsoleWorkspaceProps) {
  const setAdminConsoleOpen = useCosmicStore(
    (state) => state.setAdminConsoleOpen
  );
  const setAdminAuthModalOpen = useCosmicStore(
    (state) => state.setAdminAuthModalOpen
  );
  const setAdminAuthenticated = useCosmicStore(
    (state) => state.setAdminAuthenticated
  );
  const setEditingContentId = useCosmicStore(
    (state) => state.setEditingContentId
  );
  const indexVersion = useCosmicStore((state) => state.indexVersion);
  const setIndexItems = useCosmicStore((state) => state.setIndexItems);
  const refreshIndex = useCosmicStore((state) => state.refreshIndex);

  const initialSeededItems = useMemo(() => {
    const storeState = useCosmicStore.getState();
    return storeState.isAdminAuthenticated && storeState.indexLoaded
      ? storeState.indexItems
      : [];
  }, []);

  const [adminItems, setAdminItems] =
    useState<CosmicIndexItem[]>(initialSeededItems);
  const [generatedAt, setGeneratedAt] = useState<string | null>(null);
  const [indexLoading, setIndexLoading] = useState(
    initialSeededItems.length === 0
  );
  const [indexError, setIndexError] = useState<string | null>(null);

  const [workspaceMode, setWorkspaceMode] = useState<WorkspaceMode>(() => {
    if (initialEditingId) return 'edit';
    if (initialPreselectedBody) return 'create';
    return 'overview';
  });
  const [createBodyId, setCreateBodyId] = useState<string | null>(
    initialPreselectedBody
  );
  const [createNonce, setCreateNonce] = useState(1);

  const [activeContent, setActiveContent] = useState<CosmicContent | null>(
    () => {
      if (!initialEditingId) return null;
      return getCachedDetailContent(initialEditingId, indexVersion, true);
    }
  );
  const [detailLoading, setDetailLoading] = useState(
    Boolean(
      initialEditingId &&
        !getCachedDetailContent(initialEditingId, indexVersion, true)
    )
  );
  const [detailError, setDetailError] = useState<string | null>(null);
  const requestEditorExitRef = useRef<(() => void) | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilterMode>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | ContentType>('all');
  const [bodyFilter, setBodyFilter] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(1);

  const [bannerMessage, setBannerMessage] = useState<string | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);

  const handleClose = useCallback(() => {
    setEditingContentId(null);
    setAdminConsoleOpen(false);
  }, [setAdminConsoleOpen, setEditingContentId]);

  const handleAuthExpired = useCallback(() => {
    setAdminAuthenticated(false);
    setEditingContentId(null);
    setAdminConsoleOpen(false);
    setAdminAuthModalOpen(true);
  }, [
    setAdminAuthModalOpen,
    setAdminAuthenticated,
    setAdminConsoleOpen,
    setEditingContentId,
  ]);

  const fetchAdminIndex = useCallback(async () => {
    const response = await fetch('/api/admin/index', {
      method: 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
    });

    if (response.status === 401 || response.status === 403) {
      handleAuthExpired();
      return null;
    }

    if (!response.ok) {
      throw new Error(`加载管理员索引失败（HTTP ${response.status}）`);
    }

    return (await response.json()) as AdminIndexResponse;
  }, [handleAuthExpired]);

  const fetchContentDetail = useCallback(
    async (identifier: string) => {
      const response = await fetch(
        `/api/contents/${encodeURIComponent(identifier)}`,
        {
          method: 'GET',
          credentials: 'same-origin',
          cache: 'no-store',
        }
      );

      if (response.status === 401 || response.status === 403) {
        handleAuthExpired();
        return null;
      }

      const payload = (await response
        .json()
        .catch(() => ({}))) as ContentDetailResponse;

      if (!response.ok || !payload.item) {
        throw new Error(
          payload.error ?? `读取内容详情失败（HTTP ${response.status}）`
        );
      }

      return payload.item;
    },
    [handleAuthExpired]
  );

  // Initial mount load for admin index (and preselected editing record in parallel if any).
  useEffect(() => {
    let cancelled = false;

    const loadIndexTask = async () => {
      try {
        const indexData = await fetchAdminIndex();
        if (cancelled || !indexData) return;

        setAdminItems(indexData.items);
        setGeneratedAt(indexData.generated_at);
        setIndexError(null);
      } catch (err) {
        if (!cancelled) {
          setIndexError(
            err instanceof Error ? err.message : '加载管理员索引失败'
          );
        }
      } finally {
        if (!cancelled) {
          setIndexLoading(false);
        }
      }
    };

    const loadInitialDetailTask = async () => {
      if (!initialEditingId) return;
      const latestVersion = useCosmicStore.getState().indexVersion;
      const cached = getCachedDetailContent(
        initialEditingId,
        latestVersion,
        true
      );
      if (cached) {
        if (!cancelled) {
          setActiveContent(cached);
          setDetailError(null);
          setDetailLoading(false);
        }
        return;
      }

      try {
        const item = await fetchContentDetail(initialEditingId);
        if (cancelled || !item) return;

        setCachedDetailContent(
          item,
          useCosmicStore.getState().indexVersion,
          true
        );
        setActiveContent(item);
        setDetailError(null);
      } catch (err) {
        if (!cancelled) {
          setDetailError(
            err instanceof Error ? err.message : '加载记录详情失败'
          );
        }
      } finally {
        if (!cancelled) {
          setDetailLoading(false);
        }
      }
    };

    void Promise.all([loadIndexTask(), loadInitialDetailTask()]);
    return () => {
      cancelled = true;
    };
  }, [fetchAdminIndex, fetchContentDetail, initialEditingId]);

  // Local Escape listener: only closes the console from Overview mode so pressing Esc
  // in Content Editor (non-Zen mode) never accidentally drops back to the 3D universe.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented) {
        return;
      }
      if (workspaceMode !== 'overview') {
        return;
      }
      if (isEditableEventTarget(event.target)) {
        return;
      }
      event.preventDefault();
      handleClose();
    }

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [handleClose, workspaceMode]);

  const reloadAdminIndex = useCallback(
    async (syncGlobalStore = false) => {
      setIndexLoading(true);
      setIndexError(null);
      try {
        const data = await fetchAdminIndex();
        if (!data) return null;
        setAdminItems(data.items);
        setGeneratedAt(data.generated_at);
        if (syncGlobalStore) {
          setIndexItems(data.items);
        }
        return data;
      } catch (err) {
        setIndexError(err instanceof Error ? err.message : '刷新列表失败');
        return null;
      } finally {
        setIndexLoading(false);
      }
    },
    [fetchAdminIndex, setIndexItems]
  );

  const handleSelectItem = async (item: CosmicIndexItem) => {
    setWorkspaceMode('edit');
    setEditingContentId(item.id);
    setDetailError(null);
    setBannerMessage(null);

    // Instant 0ms open when already hydrated by hover prefetch or previous visit
    const cached = getCachedDetailContent(item.slug, indexVersion, true);
    if (cached) {
      setActiveContent(cached);
      setDetailLoading(false);
      return;
    }

    setDetailLoading(true);
    try {
      // Join any in-flight hover/background prefetch before falling back to an explicit fetch
      const prefetched = await prefetchContentDetail(
        item.slug,
        indexVersion,
        true
      );
      if (prefetched) {
        setActiveContent(prefetched);
        return;
      }

      const fullItem = await fetchContentDetail(item.slug);
      if (!fullItem) return;
      setCachedDetailContent(fullItem, indexVersion, true);
      setActiveContent(fullItem);
    } catch (err) {
      setDetailError(err instanceof Error ? err.message : '加载记录详情失败');
    } finally {
      setDetailLoading(false);
    }
  };

  // Gently warm the top 3 recent records in background once overview index loads
  useEffect(() => {
    if (workspaceMode !== 'overview' || adminItems.length === 0) return;
    const timer = window.setTimeout(() => {
      const topRecent = [...adminItems]
        .sort(
          (a, b) =>
            new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()
        )
        .slice(0, 3);
      for (const item of topRecent) {
        void prefetchContentDetail(item.slug, indexVersion, true);
      }
    }, 350);
    return () => window.clearTimeout(timer);
  }, [adminItems, indexVersion, workspaceMode]);

  const handleStartCreate = (preferredBodyId?: string | null) => {
    const resolvedBody =
      preferredBodyId ?? bodyFilter ?? initialPreselectedBody ?? 'earth';
    setCreateBodyId(resolvedBody);
    setCreateNonce((prev) => prev + 1);
    setActiveContent(null);
    setEditingContentId(null);
    setDetailError(null);
    setBannerMessage(null);
    setWorkspaceMode('create');
  };

  const handleSaved = async (
    savedItem: CosmicContent,
    notice?: string,
    options?: { exitAfterSave?: boolean }
  ) => {
    if (options?.exitAfterSave) {
      setActiveContent(null);
      setEditingContentId(null);
      setWorkspaceMode('overview');
    } else {
      setActiveContent(savedItem);
      setEditingContentId(savedItem.id);
      setWorkspaceMode('edit');
    }
    if (notice) {
      setBannerMessage(notice);
    }

    // Fetch `/api/admin/index` ONCE and push directly into global store (eliminates duplicate query)
    await reloadAdminIndex(true);
    const latestVersion = useCosmicStore.getState().indexVersion;
    setCachedDetailContent(savedItem, latestVersion, true);
  };

  const handleDeleted = async () => {
    clearContentCaches();
    setActiveContent(null);
    setEditingContentId(null);
    setWorkspaceMode('overview');
    setBannerMessage('记录已软删除，星图点亮状态已同步更新。');

    await reloadAdminIndex(true);
  };

  const handleLogout = async () => {
    if (loggingOut) return;
    setLoggingOut(true);

    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'same-origin',
      });
    } catch {
      // Proceed to clear client state even if network fails.
    } finally {
      clearContentCaches();
      setAdminAuthenticated(false);
      setEditingContentId(null);
      setAdminConsoleOpen(false);
      setLoggingOut(false);
      await refreshIndex();
    }
  };

  const stats = useMemo(() => {
    let published = 0;
    let draft = 0;
    let privateCount = 0;
    const litBodies = new Set<string>();
    const byType: Record<ContentType, number> = {
      article: 0,
      external: 0,
      repo: 0,
      tool: 0,
    };

    for (const item of adminItems) {
      byType[item.type] += 1;
      if (item.status === 'published') {
        published += 1;
        if (item.visibility !== 'admin_only') {
          litBodies.add(item.celestial_id);
        }
      } else {
        draft += 1;
      }
      if (item.visibility === 'admin_only') {
        privateCount += 1;
      }
    }

    return {
      total: adminItems.length,
      published,
      draft,
      privateCount,
      litBodyCount: litBodies.size,
      byType,
    };
  }, [adminItems]);

  // Filter across title, summary, tags, slug, and celestial name; sort strictly by updated_at desc
  const filteredItems = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();

    const matched = adminItems.filter((item) => {
      if (statusFilter === 'published' && item.status !== 'published') {
        return false;
      }
      if (statusFilter === 'draft' && item.status !== 'draft') {
        return false;
      }
      if (statusFilter === 'private' && item.visibility !== 'admin_only') {
        return false;
      }
      if (typeFilter !== 'all' && item.type !== typeFilter) {
        return false;
      }
      if (bodyFilter && item.celestial_id !== bodyFilter) {
        return false;
      }
      if (!query) {
        return true;
      }

      const body = getCelestialById(item.celestial_id);
      const haystack = [
        item.title,
        item.slug,
        item.summary ?? '',
        item.tags.join(' '),
        item.celestial_id,
        body?.nameZh ?? '',
        body?.nameEn ?? '',
      ]
        .join(' ')
        .toLowerCase();

      return haystack.includes(query);
    });

    return [...matched].sort((a, b) => {
      const ta = new Date(a.updated_at).getTime();
      const tb = new Date(b.updated_at).getTime();
      return (Number.isNaN(tb) ? 0 : tb) - (Number.isNaN(ta) ? 0 : ta);
    });
  }, [adminItems, bodyFilter, searchQuery, statusFilter, typeFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredItems.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const pageStartIndex = (safePage - 1) * PAGE_SIZE;
  const paginatedItems = useMemo(
    () => filteredItems.slice(pageStartIndex, pageStartIndex + PAGE_SIZE),
    [filteredItems, pageStartIndex]
  );

  const activeFilterSummary = useMemo(() => {
    const parts: string[] = [];
    parts.push(typeFilter === 'all' ? '全部' : TYPE_LABELS[typeFilter]);
    if (bodyFilter) {
      const body = getCelestialById(bodyFilter);
      parts.push(body?.nameZh ?? bodyFilter);
    }
    if (statusFilter === 'published') parts.push('已发布');
    if (statusFilter === 'draft') parts.push('草稿');
    if (statusFilter === 'private') parts.push('仅私密');
    return parts.join(' · ');
  }, [bodyFilter, statusFilter, typeFilter]);

  const currentYear = new Date().getFullYear();

  return (
    <div
      className="fixed inset-0 z-[55] flex flex-col overflow-hidden text-slate-100"
      role="dialog"
      aria-modal="true"
      aria-label="COSMOGRAPHIA // COMMANDER CONSOLE"
      data-testid="commander-console"
    >
      {/* Shared Milky Way + Twinkling Stars + Occasional Meteors Deep Space Backdrop */}
      <ConsoleCosmicBackdrop />

      {/* Top Sticky COSMOGRAPHIA Bar (centered & aligned to max-w-[1180px]; right actions hidden in editor) */}
      <header className="relative z-20 shrink-0 border-b border-white/[0.06] bg-[rgba(6,9,18,0.58)] backdrop-blur-xl">
        <div className="mx-auto flex w-full max-w-[1180px] flex-wrap items-center justify-between gap-3 px-5 py-3.5 sm:px-8">
          <button
            type="button"
            onClick={() => {
              if (workspaceMode !== 'overview') {
                if (requestEditorExitRef.current) {
                  requestEditorExitRef.current();
                } else {
                  setWorkspaceMode('overview');
                  setEditingContentId(null);
                }
              }
            }}
            className="flex items-center gap-3 text-left transition-opacity hover:opacity-90"
          >
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-amber-200/[0.1] text-amber-200 shadow-[0_0_16px_rgba(253,230,138,0.16)]">
              <Orbit className="h-4 w-4" />
            </div>
            <div>
              <h1 className="font-mono text-xs font-medium tracking-[0.26em] text-stone-100 sm:text-sm">
                COSMOGRAPHIA
              </h1>
              <div className="mt-0.5 flex flex-wrap items-center gap-3 font-mono text-[10px] uppercase tracking-[0.14em] text-slate-400">
                <span>TOTAL {stats.total}</span>
                <span className="text-emerald-300/90">LIVE {stats.published}</span>
                <span className="text-amber-200/80">DRAFT {stats.draft}</span>
                {stats.privateCount > 0 && (
                  <span className="text-rose-300/85">PRIVATE {stats.privateCount}</span>
                )}
                <span className="text-sky-300/80">
                  LIT BODIES {stats.litBodyCount}/{CELESTIAL_CATALOG.length}
                </span>
                {generatedAt && (
                  <span className="hidden text-slate-500 md:inline">
                    SYNC {formatShortDate(generatedAt)}
                  </span>
                )}
              </div>
            </div>
          </button>

          {workspaceMode === 'overview' && (
            <div className="flex items-center gap-2" data-testid="console-header-actions">
              <button
                type="button"
                onClick={() => void reloadAdminIndex()}
                disabled={indexLoading}
                title="刷新索引列表"
                className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.04] px-3 py-1.5 font-mono text-[11px] uppercase tracking-wider text-slate-300 transition-colors hover:bg-white/[0.09] hover:text-white disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${indexLoading ? 'animate-spin text-sky-300' : ''}`}
                />
                <span className="hidden sm:inline">刷新</span>
              </button>

              <button
                type="button"
                data-testid="console-create-button"
                onClick={() => handleStartCreate()}
                className="inline-flex items-center gap-1.5 rounded-full bg-amber-200/[0.15] px-3.5 py-1.5 font-mono text-[11px] tracking-[0.12em] text-amber-100 transition-colors hover:bg-amber-200/[0.24]"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>新建</span>
              </button>

              <button
                type="button"
                onClick={() => void handleLogout()}
                disabled={loggingOut}
                className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.04] px-3 py-1.5 text-xs text-slate-300 transition-colors hover:bg-rose-500/15 hover:text-rose-200 disabled:opacity-50"
              >
                {loggingOut ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <LogOut className="h-3.5 w-3.5" />
                )}
                <span className="hidden sm:inline">退出登录</span>
              </button>

              <button
                type="button"
                onClick={handleClose}
                title="关闭控制台（非输入态按 Esc）"
                className="inline-flex items-center gap-1 rounded-full bg-white/[0.06] px-3 py-1.5 font-mono text-[11px] text-slate-200 transition-colors hover:bg-white/[0.12] hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">ESC</span>
              </button>
            </div>
          )}
        </div>
      </header>

      {/* Main Full-Width Content Workspace (No Left Sidebar) */}
      <main className="relative z-10 flex min-h-0 flex-1 flex-col">
        {bannerMessage && workspaceMode === 'overview' && (
          <div className="flex shrink-0 items-center justify-between border-b border-emerald-400/25 bg-emerald-500/10 px-6 py-2 text-xs text-emerald-200 backdrop-blur-md">
            <span>{bannerMessage}</span>
            <button
              type="button"
              onClick={() => setBannerMessage(null)}
              className="text-emerald-200/70 hover:text-emerald-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {workspaceMode === 'create' ? (
          <ContentEditor
            key={`create-${createNonce}-${createBodyId ?? 'default'}`}
            mode="create"
            initialCelestialId={createBodyId}
            allItems={adminItems}
            onSaved={handleSaved}
            onDeleted={handleDeleted}
            onCancel={() => setWorkspaceMode('overview')}
            onAuthExpired={handleAuthExpired}
            exitTriggerRef={requestEditorExitRef}
          />
        ) : workspaceMode === 'edit' ? (
          detailLoading ? (
            <div className="flex flex-1 items-center justify-center gap-2.5 font-mono text-xs tracking-wider text-slate-300">
              <Loader2 className="h-4 w-4 animate-spin text-sky-300" />
              <span>LOADING RECORD PAYLOAD...</span>
            </div>
          ) : detailError || !activeContent ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
              <AlertTriangle className="h-6 w-6 text-rose-300" />
              <p className="text-xs text-rose-200">
                {detailError ?? '无法读取该记录内容。'}
              </p>
              <button
                type="button"
                onClick={() => setWorkspaceMode('overview')}
                className="rounded-full bg-white/[0.06] px-4 py-1.5 text-xs text-slate-200 hover:bg-white/[0.12]"
              >
                返回指挥台概览
              </button>
            </div>
          ) : (
            <ContentEditor
              key={`edit-${activeContent.id}-${activeContent.updated_at}`}
              mode="edit"
              initialContent={activeContent}
              allItems={adminItems}
              onSaved={handleSaved}
              onDeleted={handleDeleted}
              onCancel={() => {
                setWorkspaceMode('overview');
                setEditingContentId(null);
              }}
              onAuthExpired={handleAuthExpired}
              exitTriggerRef={requestEditorExitRef}
            />
          )
        ) : (
          /* Single-Column Observatory Overview: Knowledge Graph -> Editorial Ledger -> Footer */
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
            <div className="mx-auto flex w-full max-w-[1180px] flex-1 flex-col gap-10 px-5 py-7 sm:px-8">
              {/* Section 1: CELESTIAL COVERAGE Dynamic Knowledge Graph */}
              <CelestialKnowledgeGraph
                items={adminItems}
                selectedBodyId={bodyFilter}
                onToggleFilterBody={(nextBody) => {
                  setBodyFilter(nextBody);
                  setCurrentPage(1);
                }}
                onCreateForBody={(targetBody) => handleStartCreate(targetBody)}
              />

              {/* Section 2: Editorial Content Ledger (modeled after docs/references/content_display.png) */}
              <section
                aria-label="全部内容列表"
                data-testid="console-content-ledger"
                className="flex flex-col"
              >
                {/* Top Ledger Filter Row: Left Underlined Type Tabs | Right Minimal Search Input */}
                <div className="flex flex-col gap-4 border-b border-white/[0.1] pb-4 lg:flex-row lg:items-end lg:justify-between">
                  <div className="flex flex-wrap items-center gap-x-6 gap-y-2.5">
                    {TYPE_TABS.map((tab) => {
                      const count =
                        tab.value === 'all'
                          ? stats.total
                          : stats.byType[tab.value];
                      const active = typeFilter === tab.value;
                      return (
                        <button
                          key={tab.value}
                          type="button"
                          onClick={() => {
                            setTypeFilter(tab.value);
                            setCurrentPage(1);
                          }}
                          className={`relative pb-1.5 text-sm transition-colors ${
                            active
                              ? 'font-medium text-stone-100'
                              : 'text-stone-400 hover:text-stone-200'
                          }`}
                        >
                          <span>{tab.label}</span>
                          <sup className="ml-1 font-mono text-[10px] text-stone-500">
                            {count}
                          </sup>
                          {active && (
                            <span
                              aria-hidden="true"
                              className="absolute right-0 -bottom-[17px] left-0 h-[1.5px] bg-stone-200"
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {/* Minimal Bottom-Bordered Search Input (top-right per content_display.png) */}
                  <div className="relative w-full lg:w-64">
                    <Search className="pointer-events-none absolute top-1/2 left-0.5 h-3.5 w-3.5 -translate-y-1/2 text-stone-500" />
                    <input
                      type="search"
                      data-testid="console-ledger-search"
                      value={searchQuery}
                      onChange={(event) => {
                        setSearchQuery(event.target.value);
                        setCurrentPage(1);
                      }}
                      placeholder="寻找/Search notes"
                      className="w-full border-b border-white/[0.12] bg-transparent py-1.5 pr-6 pl-6 text-xs text-stone-100 placeholder:text-stone-500 transition-colors focus:border-amber-200/50 focus:outline-none"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        aria-label="清空搜索"
                        onClick={() => {
                          setSearchQuery('');
                          setCurrentPage(1);
                        }}
                        className="absolute top-1/2 right-0.5 -translate-y-1/2 text-stone-500 hover:text-stone-200"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Secondary Status Strip + Summary Count */}
                <div className="flex flex-wrap items-center justify-between gap-3 py-4">
                  <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] uppercase tracking-[0.16em] text-stone-400">
                    <span>
                      {filteredItems.length} RECORDS / {activeFilterSummary}
                    </span>
                    {bodyFilter && (
                      <button
                        type="button"
                        onClick={() => {
                          setBodyFilter(null);
                          setCurrentPage(1);
                        }}
                        className="inline-flex items-center gap-1 rounded-full bg-amber-200/12 px-2.5 py-0.5 text-[10px] text-amber-100 transition-colors hover:bg-amber-200/20"
                      >
                        <span>清除天体筛选</span>
                        <X className="h-2.5 w-2.5" />
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {STATUS_PILLS.map((pill) => {
                      const active = statusFilter === pill.value;
                      return (
                        <button
                          key={pill.value}
                          type="button"
                          onClick={() => {
                            setStatusFilter(pill.value);
                            setCurrentPage(1);
                          }}
                          className={`rounded-full px-3 py-1 font-mono text-[10px] transition-colors ${
                            active
                              ? 'bg-amber-200/15 text-amber-100'
                              : 'bg-white/[0.03] text-stone-400 hover:bg-white/[0.07] hover:text-stone-200'
                          }`}
                        >
                          {pill.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Error / Loading / Empty / Editorial Rows */}
                {indexError && (
                  <div className="mb-4 flex items-start gap-2 rounded-lg border border-rose-400/30 bg-rose-500/10 p-3.5 text-xs text-rose-200">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{indexError}</span>
                  </div>
                )}

                {indexLoading && adminItems.length === 0 ? (
                  <div className="flex items-center justify-center gap-2.5 py-20 font-mono text-xs tracking-wider text-stone-400">
                    <Loader2 className="h-4 w-4 animate-spin text-sky-300" />
                    <span>LOADING COSMIC LEDGER...</span>
                  </div>
                ) : paginatedItems.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-white/10 bg-white/[0.015] px-6 py-16 text-center">
                    <p className="text-sm text-stone-400">
                      {adminItems.length === 0
                        ? '星图账簿尚未写入任何记录，点击右上角「新建记录」开始创作。'
                        : '当前筛选或检索条件下没有匹配的内容。'}
                    </p>
                    {(searchQuery || typeFilter !== 'all' || statusFilter !== 'all' || bodyFilter) && (
                      <button
                        type="button"
                        onClick={() => {
                          setSearchQuery('');
                          setTypeFilter('all');
                          setStatusFilter('all');
                          setBodyFilter(null);
                          setCurrentPage(1);
                        }}
                        className="mt-4 rounded-sm border border-white/15 bg-white/[0.04] px-3 py-1.5 font-mono text-[11px] text-stone-200 transition-colors hover:border-amber-200/40 hover:text-amber-100"
                      >
                        重置全部筛选
                      </button>
                    )}
                  </div>
                ) : (
                  <ul className="divide-y divide-white/[0.08] border-y border-white/[0.08]">
                    {paginatedItems.map((item, idx) => {
                      const body = getCelestialById(item.celestial_id);
                      const globalNum = String(pageStartIndex + idx + 1).padStart(2, '0');

                      return (
                        <li key={item.id}>
                          <button
                            type="button"
                            onMouseEnter={() => {
                              void prefetchContentDetail(item.slug, indexVersion, true);
                            }}
                            onFocus={() => {
                              void prefetchContentDetail(item.slug, indexVersion, true);
                            }}
                            onClick={() => void handleSelectItem(item)}
                            className="group flex w-full flex-col gap-3 rounded-xl py-6 text-left transition-colors hover:bg-white/[0.03] md:flex-row md:items-center md:gap-8 md:px-4"
                          >
                            {/* Left: Monospace Index + Date (matching content_display.png) */}
                            <div className="flex shrink-0 items-center gap-3 font-mono text-[11px] tracking-[0.1em] text-stone-500 md:w-36">
                              <span className="text-stone-400">{globalNum}</span>
                              <span>{formatLedgerDate(item.updated_at)}</span>
                            </div>

                            {/* Center: Title + Celestial & Type Metadata */}
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2">
                                {item.pinned && (
                                  <Pin className="h-3.5 w-3.5 shrink-0 text-amber-300" />
                                )}
                                <h3 className="truncate text-base font-normal tracking-wide text-stone-100 transition-colors group-hover:text-amber-100 sm:text-[18px]">
                                  {item.title}
                                </h3>
                              </div>

                              <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono text-[10.5px] text-stone-400">
                                <span className="inline-flex items-center gap-1.5">
                                  <span
                                    className="h-1.5 w-1.5 rounded-full"
                                    style={{
                                      backgroundColor: body?.themeColor ?? '#38BDF8',
                                    }}
                                  />
                                  <span>{body?.nameZh ?? item.celestial_id}</span>
                                </span>
                                <span className="text-stone-600">·</span>
                                <span>{TYPE_LABELS[item.type]}</span>
                                <span className="text-stone-600">·</span>
                                <span
                                  className={
                                    item.status === 'published'
                                      ? 'text-emerald-300/85'
                                      : 'text-amber-200/80'
                                  }
                                >
                                  {item.status === 'published' ? 'LIVE' : 'DRAFT'}
                                </span>
                                {item.visibility === 'admin_only' && (
                                  <span className="inline-flex items-center gap-1 text-rose-300/85">
                                    <Lock className="h-2.5 w-2.5" />
                                    PRIVATE
                                  </span>
                                )}
                                {item.visibility === 'public_summary' && (
                                  <span className="inline-flex items-center gap-1 text-amber-200/80">
                                    <EyeOff className="h-2.5 w-2.5" />
                                    SUMMARY
                                  </span>
                                )}
                                {item.tags.slice(0, 2).map((tag) => (
                                  <span
                                    key={tag}
                                    className="hidden text-stone-500 sm:inline"
                                  >
                                    #{tag}
                                  </span>
                                ))}
                              </div>
                            </div>

                            {/* Right: 2-line Summary Excerpt + Diagonal Launch Arrow */}
                            <div className="flex shrink-0 items-center justify-between gap-5 md:w-72 lg:w-80">
                              <p className="line-clamp-2 flex-1 text-xs leading-relaxed text-stone-400/90">
                                {item.summary?.trim() || `/${item.slug}`}
                              </p>
                              <ArrowUpRight className="h-4 w-4 shrink-0 text-stone-500 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-amber-200" />
                            </div>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}

                {/* Pagination Bar */}
                {filteredItems.length > 0 && (
                  <div className="mt-6 flex flex-wrap items-center justify-between gap-3 font-mono text-[11px] text-stone-400">
                    <span>
                      SHOWING {String(pageStartIndex + 1).padStart(2, '0')}–
                      {String(
                        Math.min(pageStartIndex + PAGE_SIZE, filteredItems.length)
                      ).padStart(2, '0')}{' '}
                      OF {filteredItems.length}
                    </span>

                    {totalPages > 1 && (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={safePage <= 1}
                          onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                          className="inline-flex items-center gap-1 rounded-full bg-white/[0.04] px-3 py-1 text-stone-300 transition-colors hover:bg-white/[0.09] hover:text-white disabled:cursor-not-allowed disabled:opacity-35"
                        >
                          <ChevronLeft className="h-3.5 w-3.5" />
                          <span>上一页</span>
                        </button>

                        {Array.from({ length: totalPages }, (_, i) => i + 1).map(
                          (pageNum) => (
                            <button
                              key={pageNum}
                              type="button"
                              onClick={() => setCurrentPage(pageNum)}
                              aria-current={pageNum === safePage ? 'page' : undefined}
                              className={`h-7 min-w-[28px] rounded-full px-2 text-center transition-colors ${
                                pageNum === safePage
                                  ? 'bg-amber-200/18 text-amber-100'
                                  : 'bg-white/[0.03] text-stone-400 hover:bg-white/[0.08] hover:text-stone-100'
                              }`}
                            >
                              {pageNum}
                            </button>
                          )
                        )}

                        <button
                          type="button"
                          disabled={safePage >= totalPages}
                          onClick={() =>
                            setCurrentPage((p) => Math.min(totalPages, p + 1))
                          }
                          className="inline-flex items-center gap-1 rounded-full bg-white/[0.04] px-3 py-1 text-stone-300 transition-colors hover:bg-white/[0.09] hover:text-white disabled:cursor-not-allowed disabled:opacity-35"
                        >
                          <span>下一页</span>
                          <ChevronRight className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </section>
            </div>

            {/* Bottom Site Footer Bar */}
            <footer
              data-testid="console-footer"
              className="mt-10 border-t border-white/[0.08] bg-[rgba(5,8,16,0.68)] px-6 py-5 backdrop-blur-md"
            >
              <div className="mx-auto flex max-w-[1180px] flex-col items-start justify-between gap-3 sm:flex-row sm:items-center">
                <div className="flex flex-wrap items-baseline gap-3">
                  <span className="font-mono text-xs tracking-[0.28em] text-stone-200">
                    C O S M O G R A P H I A
                  </span>
                  <span className="text-[11px] font-extralight tracking-[0.34em] text-stone-400">
                    宇 宙 纪 实 录
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[10px] tracking-[0.14em] text-stone-500">
                  <span>
                    {CELESTIAL_CATALOG.length} CELESTIAL COORDINATES · {stats.total} ARCHIVED RECORDS
                  </span>
                  <span className="hidden sm:inline text-stone-700">|</span>
                  <span>PRESS ESC TO RETURN TO UNIVERSE</span>
                  <span className="hidden sm:inline text-stone-700">|</span>
                  <span>© {currentYear} COSMOGRAPHIA</span>
                </div>
              </div>
            </footer>
          </div>
        )}
      </main>
    </div>
  );
}

export function CommanderConsole() {
  const adminConsoleOpen = useCosmicStore((state) => state.adminConsoleOpen);
  const editingContentId = useCosmicStore((state) => state.editingContentId);
  const preselectedBodyForCreate = useCosmicStore(
    (state) => state.preselectedBodyForCreate
  );

  if (!adminConsoleOpen) {
    return null;
  }

  return (
    <CommanderConsoleWorkspace
      initialEditingId={editingContentId}
      initialPreselectedBody={preselectedBodyForCreate}
    />
  );
}

export default CommanderConsole;
