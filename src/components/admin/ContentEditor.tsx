'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type KeyboardEvent,
  type MutableRefObject,
} from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Download,
  ExternalLink,
  Globe,
  Languages,
  Loader2,
  Minus,
  Pin,
  Plus,
  Save,
  Sparkles,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import {
  CELESTIAL_CATALOG,
  getCelestialById,
} from '@/data/celestialCatalog';
import { useCosmicStore } from '@/store/useCosmicStore';
import type {
  ContentLanguage,
  ContentStatus,
  ContentType,
  ContentVisibility,
  CosmicContent,
  CosmicIndexItem,
  RepoSubtype,
  ScraperResult,
} from '@/types/cosmic';
import { DualLangEditor } from './DualLangEditor';
import {
  CosmicSelect,
  type CosmicSelectOption,
} from '@/components/ui/CosmicSelect';

export interface ContentEditorProps {
  mode: 'create' | 'edit';
  initialContent?: CosmicContent | null;
  initialCelestialId?: string | null;
  allItems: readonly CosmicIndexItem[];
  onSaved: (
    item: CosmicContent,
    notice?: string,
    options?: { exitAfterSave?: boolean }
  ) => Promise<void> | void;
  onDeleted: (deletedId: string) => Promise<void> | void;
  onCancel?: () => void;
  onAuthExpired: () => void;
  exitTriggerRef?: MutableRefObject<(() => void) | null>;
}

interface ApiValidationIssue {
  path?: string;
  message?: string;
}

interface ContentMutationResponse {
  item?: CosmicContent;
  duplicate_source_count?: number;
  error?: string;
  issues?: ApiValidationIssue[];
}

interface ScrapeErrorResponse {
  error?: string;
  code?: string;
  issues?: ApiValidationIssue[];
}

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const CONTENT_TYPE_OPTIONS: readonly {
  value: ContentType;
  label: string;
  tag: string;
}[] = [
  { value: 'article', label: '知识库文章', tag: 'ARTICLE' },
  { value: 'external', label: '精选外链', tag: 'EXTERNAL' },
  { value: 'repo', label: '仓库', tag: 'REPO' },
  { value: 'tool', label: '常用工具', tag: 'TOOL' },
];

const REPO_SUBTYPES: readonly { value: RepoSubtype; label: string }[] = [
  { value: 'github', label: 'GitHub 仓库' },
  { value: 'prompt', label: 'Prompt 提示词' },
  { value: 'skill', label: 'Agent Skill' },
];

const VISIBILITY_OPTIONS: readonly {
  value: ContentVisibility;
  label: string;
  hint: string;
}[] = [
  { value: 'public_full', label: '公开全文', hint: '访客可见完整正文' },
  {
    value: 'public_summary',
    label: '仅公开摘要',
    hint: '匿名访客仅见摘要与原文链接',
  },
  { value: 'admin_only', label: '仅自己可见', hint: '仅管理员登录态可见' },
];

function buildClientSlugSuggestion(title: string): string {
  return title
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120);
}

function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function extractApiErrorMessage(
  payload: { error?: string; issues?: ApiValidationIssue[] },
  fallback: string
): string {
  if (Array.isArray(payload.issues) && payload.issues.length > 0) {
    const details = payload.issues
      .map((issue) =>
        issue.path ? `${issue.path}: ${issue.message ?? ''}` : (issue.message ?? '')
      )
      .filter(Boolean)
      .join('；');
    if (details) {
      return `${payload.error ?? '参数校验失败'}（${details}）`;
    }
  }
  return payload.error ?? fallback;
}

function buildEditorSnapshot(fields: {
  title: string;
  slug: string;
  celestialId: string;
  type: ContentType;
  subtype: string;
  status: ContentStatus;
  visibility: ContentVisibility;
  sourceLang: ContentLanguage;
  pinned: boolean;
  sortOrder: string;
  tags: readonly string[];
  tagDraft: string;
  summary: string;
  sourceUrl: string;
  sourceName: string;
  faviconUrl: string;
  contentZh: string;
  contentEn: string;
}): string {
  return JSON.stringify(fields);
}

export function ContentEditor({
  mode,
  initialContent = null,
  initialCelestialId = null,
  allItems,
  onSaved,
  onDeleted,
  onCancel,
  onAuthExpired,
  exitTriggerRef,
}: ContentEditorProps) {
  const defaultBodyId = useMemo(() => {
    if (mode === 'edit' && initialContent?.celestial_id) {
      return initialContent.celestial_id;
    }
    if (initialCelestialId && getCelestialById(initialCelestialId)) {
      return initialCelestialId;
    }
    return 'earth';
  }, [initialCelestialId, initialContent?.celestial_id, mode]);

  const defaultBodyNode = getCelestialById(defaultBodyId);

  const [title, setTitle] = useState(
    mode === 'edit' ? (initialContent?.title ?? '') : ''
  );
  const [slug, setSlug] = useState(
    mode === 'edit' ? (initialContent?.slug ?? '') : ''
  );
  const [celestialId, setCelestialId] = useState(defaultBodyId);
  const [type, setType] = useState<ContentType>(
    mode === 'edit'
      ? (initialContent?.type ?? 'article')
      : (defaultBodyNode?.defaultType ?? 'article')
  );
  const [subtype, setSubtype] = useState(
    mode === 'edit' ? (initialContent?.subtype ?? '') : ''
  );
  const [status, setStatus] = useState<ContentStatus>(
    mode === 'edit' ? (initialContent?.status ?? 'draft') : 'draft'
  );
  const [visibility, setVisibility] = useState<ContentVisibility>(
    mode === 'edit'
      ? (initialContent?.visibility ?? 'public_full')
      : 'public_full'
  );
  // Manual source_lang override (persisted as `language` in API contract)
  const [sourceLang, setSourceLang] = useState<ContentLanguage>(
    mode === 'edit' ? (initialContent?.language ?? 'zh') : 'zh'
  );
  const [pinned, setPinned] = useState(
    mode === 'edit' ? Boolean(initialContent?.pinned) : false
  );
  const [sortOrder, setSortOrder] = useState(
    mode === 'edit' ? String(initialContent?.sort_order ?? 0) : '0'
  );
  const [tags, setTags] = useState<string[]>(
    mode === 'edit' ? [...(initialContent?.tags ?? [])] : []
  );
  const [tagDraft, setTagDraft] = useState('');
  const [summary, setSummary] = useState(
    mode === 'edit' ? (initialContent?.summary ?? '') : ''
  );
  const [sourceUrl, setSourceUrl] = useState(
    mode === 'edit' ? (initialContent?.source_url ?? '') : ''
  );
  const [sourceName, setSourceName] = useState(
    mode === 'edit' ? (initialContent?.source_name ?? '') : ''
  );
  const [faviconUrl, setFaviconUrl] = useState(
    mode === 'edit' ? (initialContent?.favicon_url ?? '') : ''
  );
  const [fetchedAt, setFetchedAt] = useState<string | null>(
    mode === 'edit' ? (initialContent?.fetched_at ?? null) : null
  );
  const [contentZh, setContentZh] = useState(
    mode === 'edit' ? (initialContent?.content_zh ?? '') : ''
  );
  const [contentEn, setContentEn] = useState(
    mode === 'edit' ? (initialContent?.content_en ?? '') : ''
  );

  const [scraping, setScraping] = useState(false);
  const [scrapeMessage, setScrapeMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [zenMode, setZenMode] = useState(false);
  const [leaveConfirmOpen, setLeaveConfirmOpen] = useState(false);

  const reducedMotion = useCosmicStore((s) => s.reducedMotion);
  const effectiveZenMode = zenMode && type !== 'tool';

  const currentSnapshot = useMemo(
    () =>
      buildEditorSnapshot({
        title,
        slug,
        celestialId,
        type,
        subtype,
        status,
        visibility,
        sourceLang,
        pinned,
        sortOrder,
        tags,
        tagDraft,
        summary,
        sourceUrl,
        sourceName,
        faviconUrl,
        contentZh,
        contentEn,
      }),
    [
      title,
      slug,
      celestialId,
      type,
      subtype,
      status,
      visibility,
      sourceLang,
      pinned,
      sortOrder,
      tags,
      tagDraft,
      summary,
      sourceUrl,
      sourceName,
      faviconUrl,
      contentZh,
      contentEn,
    ]
  );

  const [savedSnapshot, setSavedSnapshot] = useState<string>(currentSnapshot);
  const isDirty = currentSnapshot !== savedSnapshot;
  const isEditingPublished =
    mode === 'edit' && initialContent?.status === 'published';

  const handleRequestExit = useCallback(() => {
    if (!onCancel) return;
    if (isDirty) {
      setLeaveConfirmOpen(true);
      return;
    }
    onCancel();
  }, [isDirty, onCancel]);

  // Expose guarded exit handler so CommanderConsole's top brand button shares the same prompt
  useEffect(() => {
    if (!exitTriggerRef) return;
    exitTriggerRef.current = handleRequestExit;
    return () => {
      exitTriggerRef.current = null;
    };
  }, [exitTriggerRef, handleRequestExit]);

  // Warn before browser tab unload/reload if there are unsaved changes
  useEffect(() => {
    if (!isDirty) return;
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isDirty]);

  // Capture-phase Esc handler: closes leave-confirm dialog or exits Zen writing mode cleanly
  useEffect(() => {
    if (!effectiveZenMode && !leaveConfirmOpen) return;

    function handleEditorEscape(event: globalThis.KeyboardEvent) {
      if (event.key !== 'Escape') return;
      if (leaveConfirmOpen) {
        event.preventDefault();
        event.stopPropagation();
        setLeaveConfirmOpen(false);
        return;
      }
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      setZenMode(false);
    }

    window.addEventListener('keydown', handleEditorEscape, true);
    return () => {
      window.removeEventListener('keydown', handleEditorEscape, true);
    };
  }, [effectiveZenMode, leaveConfirmOpen]);

  // Content count per celestial body from current admin index
  const bodyCountMap = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of allItems) {
      counts.set(item.celestial_id, (counts.get(item.celestial_id) ?? 0) + 1);
    }
    return counts;
  }, [allItems]);

  const solarBodies = useMemo(
    () => CELESTIAL_CATALOG.filter((node) => node.viewMode === 'solar'),
    []
  );
  const galacticBodies = useMemo(
    () => CELESTIAL_CATALOG.filter((node) => node.viewMode !== 'solar'),
    []
  );

  const selectedBodyNode = getCelestialById(celestialId);

  const celestialSelectOptions = useMemo<
    ReadonlyArray<CosmicSelectOption<string>>
  >(
    () => [
      ...solarBodies.map((node) => ({
        value: node.id,
        label: `${node.nameZh} · ${node.nameEn} (${bodyCountMap.get(node.id) ?? 0} 条)`,
        group: '太阳系 · SOLAR SYSTEM',
      })),
      ...galacticBodies.map((node) => ({
        value: node.id,
        label: `${node.nameZh} · ${node.nameEn} (${bodyCountMap.get(node.id) ?? 0} 条)`,
        group: '银河与深空奇观 · MILKY WAY & DEEP SKY',
      })),
    ],
    [bodyCountMap, galacticBodies, solarBodies]
  );

  const contentTypeSelectOptions = useMemo<
    ReadonlyArray<CosmicSelectOption<ContentType>>
  >(
    () =>
      CONTENT_TYPE_OPTIONS.map((opt) => ({
        value: opt.value,
        label: `${opt.label} (${opt.tag})`,
      })),
    []
  );

  const repoSubtypeSelectOptions = useMemo<
    ReadonlyArray<CosmicSelectOption<string>>
  >(
    () => [
      { value: '', label: '默认 / 无' },
      ...REPO_SUBTYPES.map((item) => ({
        value: item.value,
        label: `${item.value} · ${item.label}`,
        mono: true,
      })),
    ],
    []
  );

  const visibilitySelectOptions = useMemo<
    ReadonlyArray<CosmicSelectOption<ContentVisibility>>
  >(
    () =>
      VISIBILITY_OPTIONS.map((opt) => ({
        value: opt.value,
        label: opt.label,
        hint: opt.hint,
      })),
    []
  );

  // Soft duplicate warning for active records with matching source_url
  const duplicateSourceItems = useMemo(() => {
    const trimmed = sourceUrl.trim();
    if (!trimmed) return [];
    return allItems.filter(
      (item) =>
        item.source_url === trimmed &&
        (mode === 'create' || item.id !== initialContent?.id)
    );
  }, [allItems, initialContent?.id, mode, sourceUrl]);

  const addTagsFromText = (raw: string) => {
    const pieces = raw
      .split(/[,，]/)
      .map((part) => part.trim())
      .filter((part) => part.length > 0 && part.length <= 64);

    if (pieces.length === 0) return;

    setTags((prev) => {
      const merged = Array.from(new Set([...prev, ...pieces]));
      return merged.slice(0, 32);
    });
  };

  const handleTagKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter' || event.key === ',' || event.key === '，') {
      event.preventDefault();
      if (tagDraft.trim()) {
        addTagsFromText(tagDraft);
        setTagDraft('');
      }
    } else if (event.key === 'Backspace' && !tagDraft && tags.length > 0) {
      setTags((prev) => prev.slice(0, -1));
    }
  };

  const handleScrapeUrl = async () => {
    const trimmedUrl = sourceUrl.trim();
    if (!trimmedUrl) {
      setErrorMessage('请先输入有效的外部链接 URL 再执行抓取。');
      return;
    }

    try {
      const parsed = new URL(trimmedUrl);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        setErrorMessage('抓取链接必须以 http:// 或 https:// 开头。');
        return;
      }
    } catch {
      setErrorMessage('请输入格式正确的 http:// 或 https:// 链接。');
      return;
    }

    setScraping(true);
    setErrorMessage(null);
    setScrapeMessage(null);

    try {
      const response = await fetch('/api/scrape', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ url: trimmedUrl }),
      });

      if (response.status === 401 || response.status === 403) {
        onAuthExpired();
        return;
      }

      if (!response.ok) {
        const errPayload = (await response
          .json()
          .catch(() => ({}))) as ScrapeErrorResponse;
        setErrorMessage(
          extractApiErrorMessage(errPayload, `抓取失败（HTTP ${response.status}）`)
        );
        return;
      }

      const result = (await response.json()) as ScraperResult;
      setTitle(result.title || title);
      setSummary(result.summary || summary);
      setSourceUrl(result.source_url || trimmedUrl);
      setSourceName(result.source_name || sourceName);
      setFetchedAt(result.fetched_at || new Date().toISOString());
      setSourceLang(result.language);

      if (result.language === 'en') {
        setContentEn(result.content);
      } else {
        setContentZh(result.content);
      }

      if (!slug.trim() && result.title) {
        const suggested = buildClientSlugSuggestion(result.title);
        if (suggested) {
          setSlug(suggested);
        }
      }

      setScrapeMessage(
        `抓取完成（${result.method === 'jina' ? 'Jina Reader' : 'Readability 直连降级'}）· 自动识别语种：${
          result.language === 'en' ? '英文 (en)' : '中文 (zh)'
        }，如需调整可在下方手动切换语种。`
      );
    } catch {
      setErrorMessage('无法连接抓取接口，请检查网络后重试。');
    } finally {
      setScraping(false);
    }
  };

  const handleSave = async (
    overrideStatus?: ContentStatus,
    options?: { exitAfterSave?: boolean }
  ): Promise<boolean> => {
    setErrorMessage(null);
    setSuccessMessage(null);

    const effectiveStatus = overrideStatus ?? status;
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setErrorMessage('标题不能为空。');
      return false;
    }

    const trimmedSlug = slug.trim();
    if (trimmedSlug && !SLUG_PATTERN.test(trimmedSlug)) {
      setErrorMessage(
        'Slug 仅支持小写英文字母、数字和单个连字符（例如 deep-space-notes）。'
      );
      return false;
    }

    const parsedSortOrder = Number.parseInt(sortOrder.trim() || '0', 10);
    if (
      !Number.isFinite(parsedSortOrder) ||
      parsedSortOrder < -100_000 ||
      parsedSortOrder > 100_000
    ) {
      setErrorMessage('排序权重需为 -100000 至 100000 之间的整数。');
      return false;
    }

    // Include any pending tag text before saving
    const finalTags = tagDraft.trim()
      ? Array.from(
          new Set([
            ...tags,
            ...tagDraft
              .split(/[,，]/)
              .map((part) => part.trim())
              .filter(Boolean),
          ])
        ).slice(0, 32)
      : tags;

    if (tagDraft.trim()) {
      setTags(finalTags);
      setTagDraft('');
    }

    const payload: Record<string, unknown> = {
      celestial_id: celestialId,
      type,
      subtype: subtype.trim() ? subtype.trim() : null,
      status: effectiveStatus,
      visibility,
      language: sourceLang,
      title: trimmedTitle,
      summary: summary.trim() ? summary.trim() : null,
      content_zh: contentZh.length > 0 ? contentZh : null,
      content_en: contentEn.length > 0 ? contentEn : null,
      source_url: sourceUrl.trim() ? sourceUrl.trim() : null,
      source_name: sourceName.trim() ? sourceName.trim() : null,
      favicon_url: faviconUrl.trim() ? faviconUrl.trim() : null,
      tags: finalTags,
      pinned,
      sort_order: parsedSortOrder,
      fetched_at: fetchedAt,
    };

    if (trimmedSlug) {
      payload.slug = trimmedSlug;
    }

    setSaving(true);

    try {
      const endpoint =
        mode === 'edit' && initialContent
          ? `/api/contents/${encodeURIComponent(initialContent.slug)}`
          : '/api/contents';
      const method = mode === 'edit' ? 'PATCH' : 'POST';

      const response = await fetch(endpoint, {
        method,
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });

      if (response.status === 401 || response.status === 403) {
        onAuthExpired();
        return false;
      }

      const data = (await response
        .json()
        .catch(() => ({}))) as ContentMutationResponse;

      if (!response.ok || !data.item) {
        setErrorMessage(
          extractApiErrorMessage(data, `保存失败（HTTP ${response.status}）`)
        );
        return false;
      }

      setStatus(data.item.status);
      setSlug(data.item.slug);
      setSavedSnapshot(
        buildEditorSnapshot({
          title,
          slug: data.item.slug,
          celestialId,
          type,
          subtype,
          status: data.item.status,
          visibility,
          sourceLang,
          pinned,
          sortOrder,
          tags: finalTags,
          tagDraft: '',
          summary,
          sourceUrl,
          sourceName,
          faviconUrl,
          contentZh,
          contentEn,
        })
      );

      const dupNotice =
        typeof data.duplicate_source_count === 'number' &&
        data.duplicate_source_count > 0
          ? `已保存（提示：当前库中已有 ${data.duplicate_source_count} 条相同来源链接记录）`
          : mode === 'create'
            ? '新记录已写入星图，正在刷新 3D 点亮状态。'
            : '更改已保存并同步至星图索引。';

      setSuccessMessage(dupNotice);
      await onSaved(data.item, dupNotice, options);
      return true;
    } catch {
      setErrorMessage('保存请求失败，请检查网络连接。');
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleSoftDelete = async () => {
    if (mode !== 'edit' || !initialContent) {
      return;
    }

    setDeleting(true);
    setErrorMessage(null);

    try {
      const response = await fetch(
        `/api/contents/${encodeURIComponent(initialContent.slug)}`,
        {
          method: 'DELETE',
          credentials: 'same-origin',
        }
      );

      if (response.status === 401 || response.status === 403) {
        onAuthExpired();
        return;
      }

      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as {
          error?: string;
        };
        setErrorMessage(data.error ?? `删除失败（HTTP ${response.status}）`);
        return;
      }

      setConfirmingDelete(false);
      await onDeleted(initialContent.id);
    } catch {
      setErrorMessage('删除请求失败，请检查网络连接。');
    } finally {
      setDeleting(false);
    }
  };

  const busy = saving || deleting || scraping;
  const showSubtype = type === 'repo';
  const showLanguageToggle = type !== 'tool';
  const showSourceSection = type !== 'article';
  const showScraperAction = type === 'external';
  const showFaviconField = type === 'tool';

  return (
    <div
      className="flex h-full flex-col overflow-hidden"
      data-testid="content-editor"
      data-zen-mode={effectiveZenMode ? 'true' : 'false'}
    >
      {/* Editor Sticky Toolbar (borderless & snugly aligned above the editor canvas) */}
      <div className="shrink-0 bg-gradient-to-b from-[rgba(6,9,18,0.44)] to-transparent backdrop-blur-md">
        <div
          className={`mx-auto flex w-full flex-wrap items-center justify-between gap-3 px-5 pt-2.5 pb-1 transition-[max-width] duration-300 ease-out sm:px-8 ${
            effectiveZenMode ? 'max-w-[1440px]' : 'max-w-[1180px]'
          }`}
          data-testid="editor-sticky-toolbar"
        >
          <div className="flex min-w-0 flex-1 items-center gap-3">
            {onCancel && (
              <button
                type="button"
                disabled={busy}
                onClick={handleRequestExit}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-white/[0.05] px-3 py-1.5 text-xs text-slate-300 transition-colors hover:bg-white/[0.1] hover:text-white disabled:opacity-45"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>返回工作台</span>
                {isDirty && (
                  <span
                    className="ml-0.5 h-1.5 w-1.5 rounded-full bg-amber-300 shadow-[0_0_6px_rgba(252,211,77,0.8)]"
                    title="有未保存的更改"
                  />
                )}
              </button>
            )}

            <div className="hidden h-4 w-px bg-white/[0.08] sm:block" />

            <div className="flex min-w-0 items-center gap-2.5">
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-full"
                style={{
                  backgroundColor: selectedBodyNode?.themeColor ?? '#38BDF8',
                  boxShadow: `0 0 10px ${selectedBodyNode?.themeColor ?? '#38BDF8'}88`,
                }}
              />
              <div className="min-w-0">
                <p className="truncate font-mono text-[10px] uppercase tracking-[0.18em] text-slate-400">
                  {effectiveZenMode
                    ? `ZEN MODE · ${selectedBodyNode ? selectedBodyNode.nameZh : celestialId}`
                    : mode === 'create'
                      ? 'NEW CELESTIAL LOG // CREATE'
                      : `EDIT RECORD // ${initialContent?.slug ?? ''}`}
                </p>
                <h3 className="truncate text-xs font-medium text-slate-100 sm:text-sm">
                  {effectiveZenMode ? (
                    title.trim() || '未命名内容'
                  ) : (
                    <>
                      {selectedBodyNode
                        ? `${selectedBodyNode.nameZh} · ${selectedBodyNode.nameEn}`
                        : celestialId}
                      <span className="ml-2 font-mono text-[11px] text-slate-500">
                        ({bodyCountMap.get(celestialId) ?? 0} 条记录)
                      </span>
                    </>
                  )}
                </h3>
              </div>
            </div>
          </div>

          <div className="mr-3 flex shrink-0 flex-wrap items-center gap-2 sm:mr-5">
            {mode === 'edit' && initialContent && !confirmingDelete && (
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirmingDelete(true)}
                className="inline-flex items-center gap-1.5 rounded-full bg-rose-500/12 px-3 py-1.5 text-xs text-rose-200 transition-colors hover:bg-rose-500/22 disabled:opacity-45"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>软删除</span>
              </button>
            )}

            {mode === 'edit' && confirmingDelete && (
              <div className="flex items-center gap-1.5 rounded-full bg-rose-500/18 px-3 py-1">
                <span className="text-xs text-rose-100">确认软删除此记录？</span>
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => void handleSoftDelete()}
                  className="rounded-full bg-rose-500/85 px-2.5 py-0.5 font-mono text-[11px] text-white hover:bg-rose-500 disabled:opacity-50"
                >
                  {deleting ? 'DELETING...' : '确认'}
                </button>
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => setConfirmingDelete(false)}
                  className="rounded-full bg-white/[0.08] px-2.5 py-0.5 text-[11px] text-slate-200 hover:bg-white/[0.14]"
                >
                  取消
                </button>
              </div>
            )}

            <button
              type="button"
              disabled={busy}
              onClick={() => void handleSave('draft')}
              className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.06] px-3.5 py-1.5 text-xs text-slate-200 transition-colors hover:bg-white/[0.12] hover:text-white disabled:opacity-45"
            >
              {saving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Save className="h-3.5 w-3.5" />
              )}
              <span>存为草稿</span>
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={() => void handleSave('published')}
              className="inline-flex items-center gap-1.5 rounded-full bg-amber-200/18 px-4 py-1.5 font-mono text-xs tracking-[0.08em] text-amber-100 shadow-[0_0_16px_rgba(253,230,138,0.14)] transition-colors hover:bg-amber-200/28 disabled:opacity-45"
            >
              {saving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Check className="h-3.5 w-3.5" />
              )}
              <span>{status === 'published' ? '保存发布' : '发布点亮'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Scrollable Centered Full-Width Writing Canvas (expands seamlessly in Zen mode) */}
      <div
        className={`flex min-h-0 flex-1 flex-col ${
          effectiveZenMode ? 'overflow-hidden' : 'overflow-y-auto'
        }`}
      >
        <div
          className={`mx-auto flex w-full flex-col px-5 transition-[max-width,padding] duration-300 ease-out sm:px-8 ${
            effectiveZenMode
              ? 'h-full min-h-0 max-w-[1440px] flex-1 gap-3 pt-1.5 pb-3.5'
              : 'max-w-[1180px] gap-4 pt-1.5 pb-6'
          }`}
        >
          {errorMessage && (
            <div
              role="alert"
              className="flex shrink-0 items-start justify-between gap-3 rounded-2xl bg-rose-500/12 px-4 py-2.5 text-xs text-rose-200 shadow-[inset_0_1px_0_rgba(251,113,133,0.18)] backdrop-blur-md"
            >
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
                <span>{errorMessage}</span>
              </div>
              <button
                type="button"
                onClick={() => setErrorMessage(null)}
                className="text-rose-200/70 hover:text-rose-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {successMessage && (
            <div
              role="status"
              className="flex shrink-0 items-center justify-between gap-3 rounded-2xl bg-emerald-500/12 px-4 py-2 text-xs text-emerald-200 shadow-[inset_0_1px_0_rgba(52,211,153,0.18)] backdrop-blur-md"
            >
              <div className="flex items-center gap-2">
                <Check className="h-4 w-4 shrink-0 text-emerald-300" />
                <span>{successMessage}</span>
              </div>
              <button
                type="button"
                onClick={() => setSuccessMessage(null)}
                className="text-emerald-200/70 hover:text-emerald-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Collapsible Meta & Properties Cards (smoothly animated away in Zen mode) */}
          <AnimatePresence initial={false}>
            {!effectiveZenMode && (
              <motion.div
                key="editor-meta-cards"
                initial={{ opacity: 0, height: 0, y: -8 }}
                animate={{ opacity: 1, height: 'auto', y: 0 }}
                exit={{ opacity: 0, height: 0, y: -8 }}
                transition={{
                  duration: reducedMotion ? 0.05 : 0.3,
                  ease: [0.22, 1, 0.36, 1],
                }}
                className="space-y-5 overflow-hidden"
              >
                {/* Card 1: Editorial Hero Title + Core Properties */}
                <section className="rounded-2xl bg-[rgba(10,15,28,0.4)] p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] backdrop-blur-md">
                  <div>
                    <label htmlFor="editor-title" className="sr-only">
                      标题
                    </label>
                    <input
                      id="editor-title"
                      type="text"
                      value={title}
                      disabled={busy}
                      onChange={(event) => setTitle(event.target.value)}
                      placeholder={
                        type === 'tool'
                          ? '输入常用工具名称…'
                          : type === 'repo'
                            ? '输入仓库名称或标题…'
                            : type === 'external'
                              ? '输入外链文章标题（或使用下方一键抓取）…'
                              : '输入文章标题…'
                      }
                      className="w-full border-b border-white/[0.07] bg-transparent pb-3 text-xl font-normal tracking-wide text-stone-100 placeholder:text-slate-500 transition-colors focus:border-amber-200/45 focus:outline-none sm:text-2xl"
                    />
                  </div>

                  {/* Core Classification & Publishing Controls */}
                  <div className="mt-4 grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-12">
                    <div className="lg:col-span-3">
                      <label
                        htmlFor="editor-celestial"
                        className="mb-1.5 block font-mono text-[10px] uppercase tracking-[0.16em] text-slate-400"
                      >
                        CELESTIAL · 绑定天体
                      </label>
                      <CosmicSelect
                        id="editor-celestial"
                        ariaLabel="绑定天体"
                        accent="amber"
                        value={celestialId}
                        disabled={busy}
                        options={celestialSelectOptions}
                        onChange={setCelestialId}
                      />
                    </div>

                    <div className="lg:col-span-2">
                      <label
                        htmlFor="editor-type"
                        className="mb-1.5 block font-mono text-[10px] uppercase tracking-[0.16em] text-slate-400"
                      >
                        TYPE · 内容类型
                      </label>
                      <CosmicSelect
                        id="editor-type"
                        ariaLabel="内容类型"
                        value={type}
                        disabled={busy}
                        options={contentTypeSelectOptions}
                        onChange={(nextType) => {
                          setType(nextType);
                          if (nextType === 'repo' && !subtype) {
                            setSubtype('github');
                          }
                          if (nextType === 'tool') {
                            setSourceLang('zh');
                          }
                        }}
                      />
                    </div>

                    {showSubtype && (
                      <div className="lg:col-span-2">
                        <label
                          htmlFor="editor-subtype"
                          className="mb-1.5 block font-mono text-[10px] uppercase tracking-[0.16em] text-slate-400"
                        >
                          SUBTYPE · 仓库分类
                        </label>
                        <CosmicSelect
                          id="editor-subtype"
                          ariaLabel="仓库子类型"
                          mono
                          value={subtype}
                          disabled={busy}
                          options={repoSubtypeSelectOptions}
                          onChange={setSubtype}
                        />
                      </div>
                    )}

                    <div className="lg:col-span-3">
                      <label
                        htmlFor="editor-visibility"
                        className="mb-1.5 block font-mono text-[10px] uppercase tracking-[0.16em] text-slate-400"
                      >
                        VISIBILITY · 可见粒度
                      </label>
                      <CosmicSelect
                        id="editor-visibility"
                        ariaLabel="可见粒度"
                        value={visibility}
                        disabled={busy}
                        options={visibilitySelectOptions}
                        onChange={setVisibility}
                      />
                    </div>

                    <div className="lg:col-span-2">
                      <span className="mb-1.5 block font-mono text-[10px] uppercase tracking-[0.16em] text-slate-400">
                        STATUS · 状态
                      </span>
                      <div className="grid grid-cols-2 gap-1 rounded-xl bg-white/[0.045] p-1">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setStatus('draft')}
                          className={`rounded-lg py-1.5 font-mono text-[11px] transition-colors ${
                            status === 'draft'
                              ? 'bg-slate-400/25 text-slate-100'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          草稿
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setStatus('published')}
                          className={`rounded-lg py-1.5 font-mono text-[11px] transition-colors ${
                            status === 'published'
                              ? 'bg-emerald-500/25 text-emerald-200'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          发布
                        </button>
                      </div>
                    </div>

                    {showLanguageToggle && !showSubtype && (
                      <div className="lg:col-span-2">
                        <span className="mb-1.5 flex items-center gap-1 font-mono text-[10px] uppercase tracking-[0.16em] text-slate-400">
                          <Languages className="h-3 w-3 text-sky-300" />
                          <span>语种</span>
                        </span>
                        <div className="grid grid-cols-2 gap-1 rounded-xl bg-white/[0.045] p-1">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setSourceLang('zh')}
                            className={`rounded-lg py-1.5 font-mono text-[11px] transition-colors ${
                              sourceLang === 'zh'
                                ? 'bg-amber-200/20 text-amber-100'
                                : 'text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            ZH
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setSourceLang('en')}
                            className={`rounded-lg py-1.5 font-mono text-[11px] transition-colors ${
                              sourceLang === 'en'
                                ? 'bg-sky-400/20 text-sky-100'
                                : 'text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            EN
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </section>

                {/* Card 2: External Link / Repo URL / Tool URL (Hidden entirely for `article`; Scraper strictly for `external`) */}
                {showSourceSection && (
                  <section
                    data-testid="editor-source-section"
                    className="space-y-3.5 rounded-2xl bg-[rgba(10,15,28,0.36)] p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.055)] backdrop-blur-md"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.18em] text-slate-400">
                        <Globe className="h-3.5 w-3.5 text-sky-300" />
                        <span>
                          {showScraperAction
                            ? 'SOURCE URL & EXTERNAL SCRAPER · 外链地址与一键抓取'
                            : type === 'repo'
                              ? 'REPOSITORY URL · 仓库链接与来源'
                              : 'TOOL LAUNCH URL · 工具直达地址与图标'}
                        </span>
                      </span>
                      {showScraperAction && fetchedAt && (
                        <span className="font-mono text-[10px] text-slate-500">
                          FETCHED_AT: {formatDateTime(fetchedAt)}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-col gap-2 sm:flex-row">
                      <input
                        id="editor-source-url"
                        type="url"
                        value={sourceUrl}
                        disabled={busy}
                        onChange={(event) => setSourceUrl(event.target.value)}
                        placeholder={
                          type === 'repo'
                            ? 'https://github.com/owner/repo'
                            : type === 'tool'
                              ? 'https://tool.example.com'
                              : 'https://example.com/article'
                        }
                        className="flex-1 rounded-xl bg-white/[0.045] px-3.5 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-500 ring-1 ring-inset ring-white/[0.06] transition-all focus:bg-white/[0.07] focus:ring-sky-300/35 focus:outline-none"
                      />

                      {showScraperAction && (
                        <button
                          type="button"
                          data-testid="editor-scrape-button"
                          disabled={busy || !sourceUrl.trim()}
                          onClick={() => void handleScrapeUrl()}
                          className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full bg-sky-400/18 px-4 py-2 font-mono text-xs tracking-[0.1em] text-sky-100 transition-colors hover:bg-sky-400/28 disabled:cursor-not-allowed disabled:opacity-45"
                        >
                          {scraping ? (
                            <>
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              <span>SCRAPING...</span>
                            </>
                          ) : (
                            <>
                              <Download className="h-3.5 w-3.5" />
                              <span>一键抓取</span>
                            </>
                          )}
                        </button>
                      )}

                      {sourceUrl.trim() && (
                        <a
                          href={sourceUrl.trim()}
                          target="_blank"
                          rel="noopener noreferrer"
                          title="在新标签页打开原链接"
                          className="inline-flex shrink-0 items-center justify-center rounded-full bg-white/[0.05] px-3 py-2 text-slate-300 transition-colors hover:bg-white/[0.1] hover:text-white"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      )}
                    </div>

                    {duplicateSourceItems.length > 0 && (
                      <div className="flex items-center gap-2 rounded-xl bg-amber-500/12 px-3.5 py-2 text-xs text-amber-200">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                        <span>
                          软去重提示：库中已有 {duplicateSourceItems.length} 条记录使用相同
                          URL（{duplicateSourceItems[0]?.title}）。
                        </span>
                      </div>
                    )}

                    {showScraperAction && scrapeMessage && (
                      <div className="flex items-center gap-2 rounded-xl bg-sky-500/12 px-3.5 py-2 text-xs text-sky-200">
                        <Sparkles className="h-3.5 w-3.5 shrink-0 text-sky-300" />
                        <span>{scrapeMessage}</span>
                      </div>
                    )}

                    <div
                      className={`grid grid-cols-1 gap-3 ${
                        showFaviconField ? 'md:grid-cols-2' : ''
                      }`}
                    >
                      <div>
                        <label
                          htmlFor="editor-source-name"
                          className="mb-1.5 block font-mono text-[10px] uppercase tracking-[0.16em] text-slate-400"
                        >
                          SOURCE NAME · 来源站点名称（选填）
                        </label>
                        <input
                          id="editor-source-name"
                          type="text"
                          value={sourceName}
                          disabled={busy}
                          maxLength={128}
                          onChange={(event) => setSourceName(event.target.value)}
                          placeholder={
                            type === 'repo'
                              ? '例如：GitHub / HuggingFace'
                              : type === 'tool'
                                ? '例如：开发效率 / AI 工具'
                                : '例如：NASA / Anthropic Blog'
                          }
                          className="w-full rounded-xl bg-white/[0.045] px-3.5 py-2 text-xs text-slate-200 placeholder:text-slate-500 ring-1 ring-inset ring-white/[0.06] transition-all focus:bg-white/[0.07] focus:ring-sky-300/35 focus:outline-none"
                        />
                      </div>

                      {showFaviconField && (
                        <div>
                          <label
                            htmlFor="editor-favicon-url"
                            className="mb-1.5 block font-mono text-[10px] uppercase tracking-[0.16em] text-slate-400"
                          >
                            FAVICON URL · 工具图标地址（选填）
                          </label>
                          <input
                            id="editor-favicon-url"
                            type="url"
                            value={faviconUrl}
                            disabled={busy}
                            onChange={(event) => setFaviconUrl(event.target.value)}
                            placeholder="https://example.com/favicon.ico"
                            className="w-full rounded-xl bg-white/[0.045] px-3.5 py-2 font-mono text-xs text-slate-200 placeholder:text-slate-500 ring-1 ring-inset ring-white/[0.06] transition-all focus:bg-white/[0.07] focus:ring-sky-300/35 focus:outline-none"
                          />
                        </div>
                      )}
                    </div>
                  </section>
                )}

                {/* Card 3: Refined Metadata Panel (Tags, Slug, Pinned, Sort Order | Summary) */}
                <section className="grid grid-cols-1 gap-5 rounded-2xl bg-[rgba(10,15,28,0.36)] p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.055)] backdrop-blur-md lg:grid-cols-12">
                  {/* Left Column: Tags + Slug + Pinned/Sort/Lang(repo) */}
                  <div className="space-y-3.5 lg:col-span-6">
                    <div>
                      <label
                        htmlFor="editor-tags"
                        className="mb-1.5 flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.16em] text-slate-400"
                      >
                        <Tag className="h-3 w-3 text-amber-200" />
                        <span>TAGS · 标签（回车或逗号添加）</span>
                      </label>
                      <div className="flex min-h-[40px] flex-wrap items-center gap-1.5 rounded-xl bg-white/[0.045] px-3 py-1.5 ring-1 ring-inset ring-white/[0.06] transition-all focus-within:bg-white/[0.07] focus-within:ring-sky-300/35">
                        {tags.map((tag) => (
                          <span
                            key={tag}
                            className="inline-flex items-center gap-1 rounded-full bg-sky-400/14 px-2.5 py-0.5 font-mono text-[11px] text-sky-100"
                          >
                            <span>#{tag}</span>
                            <button
                              type="button"
                              aria-label={`移除标签 ${tag}`}
                              disabled={busy}
                              onClick={() =>
                                setTags((prev) => prev.filter((item) => item !== tag))
                              }
                              className="text-sky-200/70 hover:text-white"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </span>
                        ))}
                        <input
                          id="editor-tags"
                          type="text"
                          value={tagDraft}
                          disabled={busy}
                          onChange={(event) => setTagDraft(event.target.value)}
                          onKeyDown={handleTagKeyDown}
                          onBlur={() => {
                            if (tagDraft.trim()) {
                              addTagsFromText(tagDraft);
                              setTagDraft('');
                            }
                          }}
                          placeholder={tags.length === 0 ? '输入标签按 Enter…' : '添加…'}
                          className="min-w-[90px] flex-1 bg-transparent py-0.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                      <div className="sm:col-span-6">
                        <div className="mb-1.5 flex items-center justify-between">
                          <label
                            htmlFor="editor-slug"
                            className="font-mono text-[10px] uppercase tracking-[0.16em] text-slate-400"
                          >
                            URL SLUG
                          </label>
                          <button
                            type="button"
                            disabled={busy || !title.trim()}
                            onClick={() => {
                              const suggested = buildClientSlugSuggestion(title);
                              if (suggested) setSlug(suggested);
                            }}
                            className="font-mono text-[10px] text-sky-300/80 hover:text-sky-200 disabled:opacity-40"
                          >
                            自动生成
                          </button>
                        </div>
                        <input
                          id="editor-slug"
                          type="text"
                          value={slug}
                          disabled={busy}
                          onChange={(event) => setSlug(event.target.value.toLowerCase())}
                          placeholder="留空自动生成"
                          className="w-full rounded-xl bg-white/[0.045] px-3 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-500 ring-1 ring-inset ring-white/[0.06] transition-all focus:bg-white/[0.07] focus:ring-sky-300/35 focus:outline-none"
                        />
                      </div>

                      <div className="sm:col-span-3">
                        <label
                          htmlFor="editor-sort-order"
                          className="mb-1.5 block font-mono text-[10px] uppercase tracking-[0.16em] text-slate-400"
                        >
                          SORT
                        </label>
                        <div className="flex items-center overflow-hidden rounded-xl bg-white/[0.045] ring-1 ring-inset ring-white/[0.06] transition-all focus-within:bg-white/[0.07] focus-within:ring-sky-300/35">
                          <button
                            type="button"
                            disabled={busy}
                            aria-label="减小排序权重"
                            onClick={() => {
                              const current = Number.parseInt(
                                sortOrder.trim() || '0',
                                10
                              );
                              const next = Number.isFinite(current)
                                ? Math.max(-100_000, current - 1)
                                : 0;
                              setSortOrder(String(next));
                            }}
                            className="flex h-8 w-7 shrink-0 items-center justify-center text-slate-400 transition-colors hover:bg-white/[0.08] hover:text-slate-100 disabled:opacity-40"
                          >
                            <Minus className="h-3 w-3" />
                          </button>
                          <input
                            id="editor-sort-order"
                            type="number"
                            inputMode="numeric"
                            value={sortOrder}
                            disabled={busy}
                            onChange={(event) => setSortOrder(event.target.value)}
                            className="h-8 w-full min-w-0 bg-transparent text-center font-mono text-xs text-slate-100 [appearance:textfield] focus:outline-none [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                          />
                          <button
                            type="button"
                            disabled={busy}
                            aria-label="增大排序权重"
                            onClick={() => {
                              const current = Number.parseInt(
                                sortOrder.trim() || '0',
                                10
                              );
                              const next = Number.isFinite(current)
                                ? Math.min(100_000, current + 1)
                                : 0;
                              setSortOrder(String(next));
                            }}
                            className="flex h-8 w-7 shrink-0 items-center justify-center text-slate-400 transition-colors hover:bg-white/[0.08] hover:text-slate-100 disabled:opacity-40"
                          >
                            <Plus className="h-3 w-3" />
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-col justify-end sm:col-span-3">
                        <label
                          className={`group flex cursor-pointer select-none items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs transition-colors ${
                            pinned
                              ? 'bg-amber-200/18 text-amber-100 shadow-[0_0_12px_rgba(253,230,138,0.12)]'
                              : 'bg-white/[0.045] text-slate-300 hover:bg-white/[0.08] hover:text-slate-100'
                          } ${busy ? 'cursor-not-allowed opacity-55' : ''}`}
                        >
                          <input
                            type="checkbox"
                            checked={pinned}
                            disabled={busy}
                            onChange={(event) => setPinned(event.target.checked)}
                            className="peer sr-only"
                          />
                          <Pin className="h-3 w-3 shrink-0 text-amber-200" />
                          <span className="whitespace-nowrap">置顶</span>
                        </label>
                      </div>
                    </div>

                    {showSubtype && showLanguageToggle && (
                      <div className="flex items-center justify-between gap-3 border-t border-white/[0.06] pt-3">
                        <span className="flex items-center gap-1 font-mono text-[10px] uppercase tracking-[0.16em] text-slate-400">
                          <Languages className="h-3 w-3 text-sky-300" />
                          <span>SOURCE_LANG · 内容语种</span>
                        </span>
                        <div className="inline-grid grid-cols-2 gap-1 rounded-full bg-white/[0.05] p-0.5">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setSourceLang('zh')}
                            className={`rounded-full px-3 py-0.5 font-mono text-[11px] transition-colors ${
                              sourceLang === 'zh'
                                ? 'bg-amber-200/20 text-amber-100'
                                : 'text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            中文 · ZH
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setSourceLang('en')}
                            className={`rounded-full px-3 py-0.5 font-mono text-[11px] transition-colors ${
                              sourceLang === 'en'
                                ? 'bg-sky-400/20 text-sky-100'
                                : 'text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            英文 · EN
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Right Column: Summary */}
                  <div className="flex flex-col lg:col-span-6">
                    <label
                      htmlFor="editor-summary"
                      className="mb-1.5 block font-mono text-[10px] uppercase tracking-[0.16em] text-slate-400"
                    >
                      SUMMARY · 摘要（用于账簿预览、星图检索与仅公开摘要模式）
                    </label>
                    <textarea
                      id="editor-summary"
                      rows={4}
                      value={summary}
                      disabled={busy}
                      onChange={(event) => setSummary(event.target.value)}
                      placeholder={
                        type === 'tool'
                          ? '简短描述该工具的核心用途与亮点…'
                          : '用一两句话概括核心观点、脉络或背景…'
                      }
                      className="min-h-[98px] w-full flex-1 resize-y rounded-xl bg-white/[0.045] px-3.5 py-2.5 text-xs leading-6 text-slate-100 placeholder:text-slate-500 ring-1 ring-inset ring-white/[0.06] transition-all focus:bg-white/[0.07] focus:ring-sky-300/35 focus:outline-none"
                    />
                  </div>
                </section>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Card 4: Markdown Editor with Live TOC Preview & Zen Mode (Compact note textarea for `tool`) */}
          {type === 'tool' ? (
            <section className="rounded-2xl bg-[rgba(10,15,28,0.38)] p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] backdrop-blur-md">
              <label
                htmlFor="editor-tool-notes"
                className="mb-1.5 block font-mono text-[10px] uppercase tracking-[0.18em] text-slate-400"
              >
                NOTES · 工具使用备注（选填，支持 Markdown）
              </label>
              <textarea
                id="editor-tool-notes"
                rows={5}
                value={contentZh}
                disabled={busy}
                onChange={(event) => setContentZh(event.target.value)}
                placeholder="可记录常用快捷键、账号提示或使用技巧…"
                className="w-full resize-y rounded-xl bg-white/[0.045] px-3.5 py-2.5 font-mono text-xs leading-6 text-slate-100 placeholder:text-slate-500 ring-1 ring-inset ring-white/[0.06] transition-all focus:bg-white/[0.07] focus:ring-sky-300/35 focus:outline-none"
              />
            </section>
          ) : (
            <section
              className={`rounded-2xl bg-[rgba(10,15,28,0.44)] p-1.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.065)] backdrop-blur-md transition-all duration-300 ${
                effectiveZenMode ? 'flex min-h-0 flex-1 flex-col' : ''
              }`}
            >
              <DualLangEditor
                type={type}
                language={sourceLang}
                contentZh={contentZh}
                contentEn={contentEn}
                onChangeContentZh={setContentZh}
                onChangeContentEn={setContentEn}
                disabled={busy}
                zenMode={effectiveZenMode}
                onToggleZenMode={() => setZenMode((prev) => !prev)}
              />
            </section>
          )}
        </div>
      </div>

      {/* Unsaved Changes Leave Confirmation Modal */}
      <AnimatePresence>
        {leaveConfirmOpen && (
          <motion.div
            key="unsaved-leave-modal"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reducedMotion ? 0.05 : 0.18 }}
            className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 px-4 backdrop-blur-sm"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="unsaved-dialog-title"
            data-testid="unsaved-leave-dialog"
            onClick={(event) => {
              if (event.target === event.currentTarget && !saving) {
                setLeaveConfirmOpen(false);
              }
            }}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              transition={{ duration: reducedMotion ? 0.05 : 0.2, ease: [0.22, 1, 0.36, 1] }}
              className="w-full max-w-md rounded-2xl bg-[rgba(10,15,28,0.92)] p-6 shadow-[0_24px_64px_rgba(0,0,0,0.65),inset_0_1px_0_rgba(255,255,255,0.1)] backdrop-blur-xl"
            >
              <div className="flex items-start gap-3">
                <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-amber-300/12 text-amber-200">
                  <AlertTriangle className="h-4 w-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <h4
                    id="unsaved-dialog-title"
                    className="text-sm font-medium text-stone-100"
                  >
                    有尚未保存的更改
                  </h4>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-300">
                    {isEditingPublished
                      ? `当前已发布内容「${title.trim() || initialContent?.title || '未命名内容'}」存在未保存的修改，退出前是否保存并发布？`
                      : mode === 'create'
                        ? '当前新建内容尚未保存，退出前是否存为草稿？'
                        : `当前草稿「${title.trim() || initialContent?.title || '未命名内容'}」存在未保存的修改，退出前是否存为草稿？`}
                  </p>
                </div>
              </div>

              <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setLeaveConfirmOpen(false)}
                  className="rounded-full bg-white/[0.06] px-3.5 py-1.5 text-xs text-slate-300 transition-colors hover:bg-white/[0.12] hover:text-white disabled:opacity-45"
                >
                  继续编辑
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => {
                    setLeaveConfirmOpen(false);
                    onCancel?.();
                  }}
                  className="rounded-full bg-rose-500/15 px-3.5 py-1.5 text-xs text-rose-200 transition-colors hover:bg-rose-500/25 disabled:opacity-45"
                >
                  放弃修改离开
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={async () => {
                    const targetStatus: ContentStatus = isEditingPublished
                      ? 'published'
                      : 'draft';
                    const ok = await handleSave(targetStatus, {
                      exitAfterSave: true,
                    });
                    setLeaveConfirmOpen(false);
                    if (!ok) {
                      return;
                    }
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-medium transition-colors disabled:opacity-45 ${
                    isEditingPublished
                      ? 'bg-amber-200/20 text-amber-100 shadow-[0_0_16px_rgba(253,230,138,0.14)] hover:bg-amber-200/30'
                      : 'bg-sky-400/20 text-sky-100 shadow-[0_0_16px_rgba(56,189,248,0.14)] hover:bg-sky-400/30'
                  }`}
                >
                  {saving ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : isEditingPublished ? (
                    <Check className="h-3.5 w-3.5" />
                  ) : (
                    <Save className="h-3.5 w-3.5" />
                  )}
                  <span>{isEditingPublished ? '保存发布' : '存为草稿'}</span>
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export default ContentEditor;
