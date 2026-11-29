'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Eye,
  EyeOff,
  FileText,
  FolderGit2,
  Globe,
  Loader2,
  Lock,
  LogOut,
  Orbit,
  Pin,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Wrench,
  X,
} from 'lucide-react';
import {
  CELESTIAL_CATALOG,
  getCelestialById,
} from '@/data/celestialCatalog';
import { useCosmicStore } from '@/store/useCosmicStore';
import type {
  ContentStatus,
  ContentType,
  ContentVisibility,
  CosmicContent,
  CosmicIndexItem,
} from '@/types/cosmic';
import { ContentEditor } from './ContentEditor';
import {
  CosmicSelect,
  type CosmicSelectOption,
} from '@/components/ui/CosmicSelect';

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

function TypeIcon({ type }: { type: ContentType }) {
  switch (type) {
    case 'article':
      return <FileText className="h-3.5 w-3.5 text-amber-200" />;
    case 'external':
      return <Globe className="h-3.5 w-3.5 text-sky-300" />;
    case 'repo':
      return <FolderGit2 className="h-3.5 w-3.5 text-emerald-300" />;
    case 'tool':
      return <Wrench className="h-3.5 w-3.5 text-indigo-300" />;
  }
}

function VisibilityBadge({ visibility }: { visibility: ContentVisibility }) {
  if (visibility === 'admin_only') {
    return (
      <span
        title="仅自己可见"
        className="inline-flex items-center gap-1 rounded-sm border border-rose-400/30 bg-rose-500/10 px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-wider text-rose-200"
      >
        <Lock className="h-2.5 w-2.5" />
        <span>PRIVATE</span>
      </span>
    );
  }
  if (visibility === 'public_summary') {
    return (
      <span
        title="仅公开摘要"
        className="inline-flex items-center gap-1 rounded-sm border border-amber-300/30 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-wider text-amber-200"
      >
        <EyeOff className="h-2.5 w-2.5" />
        <span>SUMMARY</span>
      </span>
    );
  }
  return (
    <span
      title="公开全文"
      className="inline-flex items-center gap-1 rounded-sm border border-white/10 bg-white/5 px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-wider text-slate-400"
    >
      <Eye className="h-2.5 w-2.5" />
      <span>PUBLIC</span>
    </span>
  );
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
  const refreshIndex = useCosmicStore((state) => state.refreshIndex);

  const [adminItems, setAdminItems] = useState<CosmicIndexItem[]>([]);
  const [generatedAt, setGeneratedAt] = useState<string | null>(null);
  const [indexLoading, setIndexLoading] = useState(true);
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
    null
  );
  const [selectedItemId, setSelectedItemId] = useState<string | null>(
    initialEditingId
  );
  const [detailLoading, setDetailLoading] = useState(Boolean(initialEditingId));
  const [detailError, setDetailError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | ContentStatus>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | ContentType>('all');
  const [bodyFilter, setBodyFilter] = useState<string>('all');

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

  // Initial mount load for admin index (and preselected editing record if any).
  useEffect(() => {
    let cancelled = false;

    async function bootstrap() {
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

      if (initialEditingId && !cancelled) {
        try {
          const item = await fetchContentDetail(initialEditingId);
          if (cancelled || !item) return;

          setActiveContent(item);
          setSelectedItemId(item.id);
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
      }
    }

    void bootstrap();
    return () => {
      cancelled = true;
    };
  }, [fetchAdminIndex, fetchContentDetail, initialEditingId]);

  // Local Escape listener strictly ignoring INPUT/TEXTAREA/SELECT/contentEditable focus.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') {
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
  }, [handleClose]);

  const reloadAdminIndex = useCallback(async () => {
    setIndexLoading(true);
    setIndexError(null);
    try {
      const data = await fetchAdminIndex();
      if (!data) return;
      setAdminItems(data.items);
      setGeneratedAt(data.generated_at);
    } catch (err) {
      setIndexError(err instanceof Error ? err.message : '刷新列表失败');
    } finally {
      setIndexLoading(false);
    }
  }, [fetchAdminIndex]);

  const handleSelectItem = async (item: CosmicIndexItem) => {
    setWorkspaceMode('edit');
    setSelectedItemId(item.id);
    setEditingContentId(item.id);
    setDetailLoading(true);
    setDetailError(null);
    setBannerMessage(null);

    try {
      const fullItem = await fetchContentDetail(item.slug);
      if (!fullItem) return;
      setActiveContent(fullItem);
    } catch (err) {
      setDetailError(err instanceof Error ? err.message : '加载记录详情失败');
    } finally {
      setDetailLoading(false);
    }
  };

  const handleStartCreate = (preferredBodyId?: string | null) => {
    const resolvedBody =
      preferredBodyId ??
      (bodyFilter !== 'all' ? bodyFilter : initialPreselectedBody) ??
      'earth';
    setCreateBodyId(resolvedBody);
    setCreateNonce((prev) => prev + 1);
    setActiveContent(null);
    setSelectedItemId(null);
    setEditingContentId(null);
    setDetailError(null);
    setBannerMessage(null);
    setWorkspaceMode('create');
  };

  const handleSaved = async (savedItem: CosmicContent, notice?: string) => {
    setActiveContent(savedItem);
    setSelectedItemId(savedItem.id);
    setEditingContentId(savedItem.id);
    setWorkspaceMode('edit');
    if (notice) {
      setBannerMessage(notice);
    }

    await Promise.all([reloadAdminIndex(), refreshIndex()]);
  };

  const handleDeleted = async () => {
    setActiveContent(null);
    setSelectedItemId(null);
    setEditingContentId(null);
    setWorkspaceMode('overview');
    setBannerMessage('记录已软删除，星图点亮状态已同步更新。');

    await Promise.all([reloadAdminIndex(), refreshIndex()]);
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
      setAdminAuthenticated(false);
      setEditingContentId(null);
      setAdminConsoleOpen(false);
      setLoggingOut(false);
      await refreshIndex();
    }
  };

  const bodyCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of adminItems) {
      map.set(item.celestial_id, (map.get(item.celestial_id) ?? 0) + 1);
    }
    return map;
  }, [adminItems]);

  const stats = useMemo(() => {
    let published = 0;
    let draft = 0;
    let privateCount = 0;
    const litBodies = new Set<string>();

    for (const item of adminItems) {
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
    };
  }, [adminItems]);

  const filteredItems = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();

    return adminItems.filter((item) => {
      if (statusFilter !== 'all' && item.status !== statusFilter) {
        return false;
      }
      if (typeFilter !== 'all' && item.type !== typeFilter) {
        return false;
      }
      if (bodyFilter !== 'all' && item.celestial_id !== bodyFilter) {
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
  }, [adminItems, bodyFilter, searchQuery, statusFilter, typeFilter]);

  const statusOptions = useMemo<
    ReadonlyArray<CosmicSelectOption<'all' | ContentStatus>>
  >(
    () => [
      { value: 'all', label: '全部状态' },
      { value: 'published', label: `已发布 (${stats.published})` },
      { value: 'draft', label: `草稿 (${stats.draft})` },
    ],
    [stats.draft, stats.published]
  );

  const typeOptions = useMemo<
    ReadonlyArray<CosmicSelectOption<'all' | ContentType>>
  >(
    () => [
      { value: 'all', label: '全部类型' },
      { value: 'article', label: '知识库文章' },
      { value: 'external', label: '精选外链' },
      { value: 'repo', label: '仓库 / Prompt' },
      { value: 'tool', label: '常用工具' },
    ],
    []
  );

  const bodyFilterOptions = useMemo<ReadonlyArray<CosmicSelectOption<string>>>(
    () => [
      {
        value: 'all',
        label: `全部 ${CELESTIAL_CATALOG.length} 个天体 (${adminItems.length})`,
      },
      ...CELESTIAL_CATALOG.map((body) => ({
        value: body.id,
        label: `${body.nameZh} · ${body.nameEn} (${bodyCounts.get(body.id) ?? 0})`,
        group:
          body.viewMode === 'solar'
            ? '太阳系 · SOLAR SYSTEM'
            : '银河与深空奇观 · MILKY WAY & DEEP SKY',
      })),
    ],
    [adminItems.length, bodyCounts]
  );

  return (
    <div
      className="fixed inset-0 z-[55] flex flex-col bg-[rgba(6,9,16,0.94)] text-slate-100 backdrop-blur-lg"
      role="dialog"
      aria-modal="true"
      aria-label="COSMOGRAPHIA // COMMANDER CONSOLE"
    >
      {/* Top Bar */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-[rgba(10,14,24,0.85)] px-5 py-3 backdrop-blur-md">
        <div className="flex items-center gap-3">
          <div className="flex h-8 w-8 items-center justify-center rounded-sm border border-amber-200/35 bg-amber-200/10 text-amber-200">
            <Orbit className="h-4 w-4" />
          </div>
          <div>
            <h1 className="font-mono text-xs font-medium tracking-[0.22em] text-slate-100 sm:text-sm">
              COSMOGRAPHIA // COMMANDER CONSOLE
            </h1>
            <div className="mt-0.5 flex flex-wrap items-center gap-3 font-mono text-[10px] uppercase tracking-[0.14em] text-slate-400">
              <span>TOTAL {stats.total}</span>
              <span className="text-emerald-300/90">LIVE {stats.published}</span>
              <span className="text-amber-200/80">DRAFT {stats.draft}</span>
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
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void reloadAdminIndex()}
            disabled={indexLoading}
            title="刷新索引列表"
            className="inline-flex items-center gap-1.5 rounded-sm border border-white/10 bg-white/[0.03] px-2.5 py-1.5 font-mono text-[11px] uppercase tracking-wider text-slate-300 transition-colors hover:border-white/25 hover:text-white disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${indexLoading ? 'animate-spin text-sky-300' : ''}`}
            />
            <span className="hidden sm:inline">刷新</span>
          </button>

          <button
            type="button"
            onClick={() => handleStartCreate()}
            className="inline-flex items-center gap-1.5 rounded-sm border border-amber-200/40 bg-amber-200/15 px-3 py-1.5 font-mono text-[11px] tracking-[0.12em] text-amber-100 transition-colors hover:bg-amber-200/25"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>新建记录</span>
          </button>

          <button
            type="button"
            onClick={() => void handleLogout()}
            disabled={loggingOut}
            className="inline-flex items-center gap-1.5 rounded-sm border border-white/10 px-2.5 py-1.5 text-xs text-slate-300 transition-colors hover:border-rose-400/35 hover:bg-rose-500/10 hover:text-rose-200 disabled:opacity-50"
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
            className="inline-flex items-center gap-1 rounded-sm border border-white/15 bg-white/5 px-2.5 py-1.5 font-mono text-[11px] text-slate-200 transition-colors hover:border-sky-300/40 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">ESC</span>
          </button>
        </div>
      </header>

      {/* Main Split Workspace */}
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        {/* Left Sidebar: Filters + Content Directory */}
        <aside className="flex max-h-[38vh] w-full shrink-0 flex-col border-b border-white/10 bg-[rgba(10,14,24,0.68)] lg:max-h-none lg:w-[340px] lg:border-b-0 lg:border-r xl:w-[370px]">
          <div className="space-y-2.5 border-b border-white/10 p-3.5">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
              <input
                type="search"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="检索标题、slug、标签或天体名..."
                className="w-full rounded-sm border border-white/15 bg-[rgba(4,6,13,0.8)] py-1.5 pl-8 pr-3 text-xs text-slate-100 placeholder:text-slate-600 focus:border-sky-300/50 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <CosmicSelect
                ariaLabel="按状态筛选"
                size="sm"
                value={statusFilter}
                options={statusOptions}
                onChange={setStatusFilter}
              />

              <CosmicSelect
                ariaLabel="按类型筛选"
                size="sm"
                value={typeFilter}
                options={typeOptions}
                onChange={setTypeFilter}
              />
            </div>

            <CosmicSelect
              ariaLabel="按天体筛选"
              size="sm"
              value={bodyFilter}
              options={bodyFilterOptions}
              onChange={setBodyFilter}
            />
          </div>

          <div className="flex-1 overflow-y-auto">
            {indexError && (
              <div className="m-3 flex items-start gap-2 rounded-sm border border-rose-400/30 bg-rose-500/10 p-3 text-xs text-rose-200">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{indexError}</span>
              </div>
            )}

            {indexLoading && adminItems.length === 0 ? (
              <div className="flex items-center justify-center gap-2 py-12 font-mono text-xs text-slate-400">
                <Loader2 className="h-4 w-4 animate-spin text-sky-300" />
                <span>LOADING CATALOG...</span>
              </div>
            ) : filteredItems.length === 0 ? (
              <div className="px-4 py-10 text-center text-xs text-slate-500">
                {adminItems.length === 0
                  ? '暂无任何星图记录，点击右上角「新建记录」开始写入。'
                  : '当前筛选条件下没有匹配的记录。'}
              </div>
            ) : (
              <ul className="divide-y divide-white/5">
                {filteredItems.map((item) => {
                  const body = getCelestialById(item.celestial_id);
                  const isSelected =
                    workspaceMode === 'edit' && selectedItemId === item.id;

                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => void handleSelectItem(item)}
                        className={`w-full px-3.5 py-3 text-left transition-colors ${
                          isSelected
                            ? 'border-l-2 border-l-amber-200 bg-amber-200/[0.08]'
                            : 'border-l-2 border-l-transparent hover:bg-white/[0.03]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-1.5">
                            <span
                              className="h-2 w-2 shrink-0 rounded-full"
                              style={{
                                backgroundColor: body?.themeColor ?? '#38BDF8',
                              }}
                            />
                            <span className="truncate font-mono text-[10px] uppercase tracking-wider text-slate-400">
                              {body?.nameZh ?? item.celestial_id}
                            </span>
                            <TypeIcon type={item.type} />
                            {item.pinned && (
                              <Pin className="h-3 w-3 shrink-0 text-amber-300" />
                            )}
                          </div>
                          <span
                            className={`shrink-0 rounded-sm px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-wider ${
                              item.status === 'published'
                                ? 'border border-emerald-400/30 bg-emerald-500/10 text-emerald-200'
                                : 'border border-slate-500/30 bg-slate-500/10 text-slate-400'
                            }`}
                          >
                            {item.status === 'published' ? 'LIVE' : 'DRAFT'}
                          </span>
                        </div>

                        <p className="mt-1.5 line-clamp-1 text-xs font-medium text-slate-100">
                          {item.title}
                        </p>

                        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1.5">
                          <div className="flex items-center gap-1.5">
                            <VisibilityBadge visibility={item.visibility} />
                            <span className="font-mono text-[9px] uppercase text-slate-500">
                              {item.language}
                            </span>
                            {item.subtype && (
                              <span className="font-mono text-[9px] text-sky-300/70">
                                /{item.subtype}
                              </span>
                            )}
                          </div>
                          <span className="font-mono text-[10px] text-slate-500">
                            {formatShortDate(item.updated_at)}
                          </span>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </aside>

        {/* Right Main Pane: Editor or Mission Overview */}
        <main className="flex min-h-0 min-w-0 flex-1 flex-col bg-[rgba(6,9,16,0.5)]">
          {bannerMessage && workspaceMode === 'overview' && (
            <div className="flex items-center justify-between border-b border-emerald-400/25 bg-emerald-500/10 px-5 py-2 text-xs text-emerald-200">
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
                  className="rounded-sm border border-white/15 px-3 py-1.5 text-xs text-slate-200 hover:bg-white/5"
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
                  setSelectedItemId(null);
                  setEditingContentId(null);
                }}
                onAuthExpired={handleAuthExpired}
              />
            )
          ) : (
            /* Overview / Quick Launch */
            <div className="flex-1 overflow-y-auto p-6">
              <div className="mx-auto max-w-4xl space-y-6">
                <div className="rounded-sm border border-white/10 bg-[rgba(10,14,24,0.75)] p-6 backdrop-blur-md">
                  <p className="font-mono text-[10px] uppercase tracking-[0.24em] text-amber-200/80">
                    COMMANDER TELEMETRY
                  </p>
                  <h2 className="mt-1 text-lg font-medium text-slate-100">
                    星图内容中枢
                  </h2>
                  <p className="mt-1.5 text-xs leading-6 text-slate-400">
                    从左侧目录选择已有记录进行编辑，或点击下方任意天体直接创建新记录。保存发布后将即时刷新全站索引并点亮对应 3D 星球。
                  </p>

                  <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <div className="rounded-sm border border-white/10 bg-white/[0.02] p-3">
                      <p className="font-mono text-[10px] uppercase tracking-wider text-slate-500">
                        ALL RECORDS
                      </p>
                      <p className="mt-1 font-mono text-xl text-slate-100">
                        {stats.total}
                      </p>
                    </div>
                    <div className="rounded-sm border border-emerald-400/20 bg-emerald-500/[0.06] p-3">
                      <p className="font-mono text-[10px] uppercase tracking-wider text-emerald-300/80">
                        PUBLISHED
                      </p>
                      <p className="mt-1 font-mono text-xl text-emerald-200">
                        {stats.published}
                      </p>
                    </div>
                    <div className="rounded-sm border border-amber-300/20 bg-amber-500/[0.06] p-3">
                      <p className="font-mono text-[10px] uppercase tracking-wider text-amber-200/80">
                        DRAFTS
                      </p>
                      <p className="mt-1 font-mono text-xl text-amber-100">
                        {stats.draft}
                      </p>
                    </div>
                    <div className="rounded-sm border border-sky-300/20 bg-sky-500/[0.06] p-3">
                      <p className="font-mono text-[10px] uppercase tracking-wider text-sky-200/80">
                        PRIVATE ONLY
                      </p>
                      <p className="mt-1 font-mono text-xl text-sky-100">
                        {stats.privateCount}
                      </p>
                    </div>
                  </div>

                  <div className="mt-5">
                    <button
                      type="button"
                      onClick={() => handleStartCreate()}
                      className="inline-flex items-center gap-2 rounded-sm border border-amber-200/45 bg-amber-200/15 px-4 py-2 font-mono text-xs tracking-[0.14em] text-amber-100 transition-colors hover:bg-amber-200/25"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      <span>CREATE NEW RECORD · 新建记录</span>
                    </button>
                  </div>
                </div>

                {/* Celestial Body Quick Create Grid */}
                <div>
                  <div className="mb-3 flex items-center justify-between">
                    <h3 className="font-mono text-[11px] uppercase tracking-[0.2em] text-slate-400">
                      CELESTIAL COVERAGE · 23 个天体挂载分布
                    </h3>
                    <span className="font-mono text-[10px] text-slate-500">
                      点击天体直接创建记录
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4">
                    {CELESTIAL_CATALOG.map((body) => {
                      const count = bodyCounts.get(body.id) ?? 0;
                      return (
                        <button
                          key={body.id}
                          type="button"
                          onClick={() => handleStartCreate(body.id)}
                          className="group flex items-center justify-between rounded-sm border border-white/10 bg-[rgba(10,14,24,0.65)] px-3 py-2.5 text-left transition-colors hover:border-sky-300/40 hover:bg-white/[0.05]"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <span
                              className="h-2 w-2 shrink-0 rounded-full"
                              style={{
                                backgroundColor: body.themeColor,
                                opacity: count > 0 ? 1 : 0.4,
                              }}
                            />
                            <div className="min-w-0">
                              <p className="truncate text-xs text-slate-200 group-hover:text-white">
                                {body.nameZh}
                              </p>
                              <p className="truncate font-mono text-[9px] uppercase text-slate-500">
                                {body.nameEn}
                              </p>
                            </div>
                          </div>
                          <span
                            className={`ml-2 shrink-0 font-mono text-[11px] ${
                              count > 0 ? 'text-amber-200' : 'text-slate-600'
                            }`}
                          >
                            {count}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          )}
        </main>
      </div>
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
