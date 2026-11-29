'use client';

import { useMemo, useState, type KeyboardEvent } from 'react';
import {
  AlertTriangle,
  Check,
  Download,
  ExternalLink,
  Globe,
  Languages,
  Loader2,
  Pin,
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
  onSaved: (item: CosmicContent, notice?: string) => Promise<void> | void;
  onDeleted: (deletedId: string) => Promise<void> | void;
  onCancel?: () => void;
  onAuthExpired: () => void;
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
  { value: 'repo', label: '仓库 / Prompt / Skill', tag: 'REPO' },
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

export function ContentEditor({
  mode,
  initialContent = null,
  initialCelestialId = null,
  allItems,
  onSaved,
  onDeleted,
  onCancel,
  onAuthExpired,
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

  const handleSave = async (overrideStatus?: ContentStatus) => {
    setErrorMessage(null);
    setSuccessMessage(null);

    const effectiveStatus = overrideStatus ?? status;
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setErrorMessage('标题不能为空。');
      return;
    }

    const trimmedSlug = slug.trim();
    if (trimmedSlug && !SLUG_PATTERN.test(trimmedSlug)) {
      setErrorMessage(
        'Slug 仅支持小写英文字母、数字和单个连字符（例如 deep-space-notes）。'
      );
      return;
    }

    const parsedSortOrder = Number.parseInt(sortOrder.trim() || '0', 10);
    if (
      !Number.isFinite(parsedSortOrder) ||
      parsedSortOrder < -100_000 ||
      parsedSortOrder > 100_000
    ) {
      setErrorMessage('排序权重需为 -100000 至 100000 之间的整数。');
      return;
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
        return;
      }

      const data = (await response
        .json()
        .catch(() => ({}))) as ContentMutationResponse;

      if (!response.ok || !data.item) {
        setErrorMessage(
          extractApiErrorMessage(data, `保存失败（HTTP ${response.status}）`)
        );
        return;
      }

      setStatus(data.item.status);
      setSlug(data.item.slug);

      const dupNotice =
        typeof data.duplicate_source_count === 'number' &&
        data.duplicate_source_count > 0
          ? `已保存（提示：当前库中已有 ${data.duplicate_source_count} 条相同来源链接记录）`
          : mode === 'create'
            ? '新记录已写入星图，正在刷新 3D 点亮状态。'
            : '更改已保存并同步至星图索引。';

      setSuccessMessage(dupNotice);
      await onSaved(data.item, dupNotice);
    } catch {
      setErrorMessage('保存请求失败，请检查网络连接。');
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

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Editor Sticky Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-[rgba(10,14,24,0.8)] px-5 py-3 backdrop-blur-md">
        <div className="flex items-center gap-2.5">
          <span
            className="h-2.5 w-2.5 rounded-full"
            style={{
              backgroundColor: selectedBodyNode?.themeColor ?? '#38BDF8',
              boxShadow: `0 0 10px ${selectedBodyNode?.themeColor ?? '#38BDF8'}88`,
            }}
          />
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-slate-400">
              {mode === 'create'
                ? 'NEW CELESTIAL LOG // CREATE'
                : `EDIT RECORD // ${initialContent?.slug ?? ''}`}
            </p>
            <h3 className="text-sm font-medium text-slate-100">
              {selectedBodyNode
                ? `${selectedBodyNode.nameZh} · ${selectedBodyNode.nameEn}`
                : celestialId}
              <span className="ml-2 font-mono text-[11px] text-slate-500">
                ({bodyCountMap.get(celestialId) ?? 0} 条已有记录)
              </span>
            </h3>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {mode === 'edit' && initialContent && !confirmingDelete && (
            <button
              type="button"
              disabled={busy}
              onClick={() => setConfirmingDelete(true)}
              className="inline-flex items-center gap-1.5 rounded-sm border border-rose-400/25 bg-rose-500/10 px-2.5 py-1.5 text-xs text-rose-200 transition-colors hover:border-rose-400/50 hover:bg-rose-500/20 disabled:opacity-45"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>软删除</span>
            </button>
          )}

          {mode === 'edit' && confirmingDelete && (
            <div className="flex items-center gap-1.5 rounded-sm border border-rose-400/45 bg-rose-500/15 px-2.5 py-1">
              <span className="text-xs text-rose-100">确认软删除此记录？</span>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleSoftDelete()}
                className="rounded-sm bg-rose-500/80 px-2 py-0.5 font-mono text-[11px] text-white hover:bg-rose-500 disabled:opacity-50"
              >
                {deleting ? 'DELETING...' : '确认'}
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => setConfirmingDelete(false)}
                className="rounded-sm border border-white/15 px-2 py-0.5 text-[11px] text-slate-200 hover:bg-white/10"
              >
                取消
              </button>
            </div>
          )}

          {onCancel && (
            <button
              type="button"
              disabled={busy}
              onClick={onCancel}
              className="rounded-sm border border-white/10 px-3 py-1.5 text-xs text-slate-300 transition-colors hover:bg-white/5 hover:text-slate-100"
            >
              返回概览
            </button>
          )}

          <button
            type="button"
            disabled={busy}
            onClick={() => void handleSave('draft')}
            className="inline-flex items-center gap-1.5 rounded-sm border border-white/15 bg-white/5 px-3 py-1.5 text-xs text-slate-200 transition-colors hover:border-sky-300/40 hover:text-sky-100 disabled:opacity-45"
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
            className="inline-flex items-center gap-1.5 rounded-sm border border-amber-200/45 bg-amber-200/15 px-3.5 py-1.5 font-mono text-xs tracking-[0.1em] text-amber-100 transition-colors hover:bg-amber-200/25 disabled:opacity-45"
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

      {/* Scrollable Editor Body */}
      <div className="flex-1 space-y-5 overflow-y-auto px-5 py-5">
        {errorMessage && (
          <div
            role="alert"
            className="flex items-start justify-between gap-3 rounded-sm border border-rose-400/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200"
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
            className="flex items-center justify-between gap-3 rounded-sm border border-emerald-400/30 bg-emerald-500/10 px-3.5 py-2 text-xs text-emerald-200"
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

        {/* Section 1: Title + Slug */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <label
              htmlFor="editor-title"
              className="mb-1.5 block font-mono text-[10px] uppercase tracking-[0.18em] text-slate-400"
            >
              TITLE · 标题 *
            </label>
            <input
              id="editor-title"
              type="text"
              value={title}
              disabled={busy}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="输入文章、外链、仓库或工具标题..."
              className="w-full rounded-sm border border-white/15 bg-[rgba(4,6,13,0.8)] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:border-sky-300/50 focus:outline-none"
            />
          </div>

          <div className="lg:col-span-5">
            <div className="mb-1.5 flex items-center justify-between">
              <label
                htmlFor="editor-slug"
                className="font-mono text-[10px] uppercase tracking-[0.18em] text-slate-400"
              >
                URL SLUG（留空自动生成）
              </label>
              <button
                type="button"
                disabled={busy || !title.trim()}
                onClick={() => {
                  const suggested = buildClientSlugSuggestion(title);
                  if (suggested) setSlug(suggested);
                }}
                className="font-mono text-[10px] uppercase tracking-wider text-sky-300/80 hover:text-sky-200 disabled:opacity-40"
              >
                从标题生成
              </button>
            </div>
            <input
              id="editor-slug"
              type="text"
              value={slug}
              disabled={busy}
              onChange={(event) => setSlug(event.target.value.toLowerCase())}
              placeholder="e.g. voyager-golden-record"
              className="w-full rounded-sm border border-white/15 bg-[rgba(4,6,13,0.8)] px-3 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-sky-300/50 focus:outline-none"
            />
          </div>
        </div>

        {/* Section 2: Celestial Binding + Type + Subtype + Source Language */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-12">
          {/* Celestial Body Selector */}
          <div className="lg:col-span-4">
            <label
              htmlFor="editor-celestial"
              className="mb-1.5 block font-mono text-[10px] uppercase tracking-[0.18em] text-slate-400"
            >
              CELESTIAL BODY · 绑定天体（含记录数）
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

          {/* Content Type */}
          <div className="lg:col-span-3">
            <label
              htmlFor="editor-type"
              className="mb-1.5 block font-mono text-[10px] uppercase tracking-[0.18em] text-slate-400"
            >
              CONTENT TYPE · 类型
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
              }}
            />
          </div>

          {/* Subtype */}
          <div className="lg:col-span-2">
            <label
              htmlFor="editor-subtype"
              className="mb-1.5 block font-mono text-[10px] uppercase tracking-[0.18em] text-slate-400"
            >
              SUBTYPE · 子类型
            </label>
            {type === 'repo' ? (
              <CosmicSelect
                id="editor-subtype"
                ariaLabel="仓库子类型"
                mono
                value={subtype}
                disabled={busy}
                options={repoSubtypeSelectOptions}
                onChange={setSubtype}
              />
            ) : (
              <input
                id="editor-subtype"
                type="text"
                value={subtype}
                disabled={busy}
                maxLength={32}
                onChange={(event) => setSubtype(event.target.value)}
                placeholder="选填（如 note）"
                className="w-full rounded-sm border border-white/15 bg-[rgba(4,6,13,0.8)] px-2.5 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-sky-300/50 focus:outline-none"
              />
            )}
          </div>

          {/* Manual source_lang override */}
          <div className="lg:col-span-3">
            <span className="mb-1.5 flex items-center gap-1 font-mono text-[10px] uppercase tracking-[0.18em] text-slate-400">
              <Languages className="h-3 w-3 text-sky-300" />
              <span>SOURCE_LANG · 语种手动修正</span>
            </span>
            <div className="grid grid-cols-2 gap-1.5 rounded-sm border border-white/15 bg-[rgba(4,6,13,0.85)] p-1">
              <button
                type="button"
                disabled={busy}
                onClick={() => setSourceLang('zh')}
                className={`rounded-sm py-1 font-mono text-xs transition-colors ${
                  sourceLang === 'zh'
                    ? 'border border-amber-200/40 bg-amber-200/15 text-amber-100'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                中文 · ZH
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => setSourceLang('en')}
                className={`rounded-sm py-1 font-mono text-xs transition-colors ${
                  sourceLang === 'en'
                    ? 'border border-sky-300/40 bg-sky-400/15 text-sky-100'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                英文 · EN
              </button>
            </div>
          </div>
        </div>

        {/* Section 3: Visibility, Status, Pinned, Sort Order */}
        <div className="grid grid-cols-1 gap-4 rounded-sm border border-white/10 bg-white/[0.02] p-3.5 md:grid-cols-2 lg:grid-cols-12">
          {/* Visibility */}
          <div className="lg:col-span-5">
            <label
              htmlFor="editor-visibility"
              className="mb-1.5 block font-mono text-[10px] uppercase tracking-[0.18em] text-slate-400"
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

          {/* Status */}
          <div className="lg:col-span-3">
            <span className="mb-1.5 block font-mono text-[10px] uppercase tracking-[0.18em] text-slate-400">
              STATUS · 发布状态
            </span>
            <div className="grid grid-cols-2 gap-1.5 rounded-sm border border-white/15 bg-[rgba(4,6,13,0.85)] p-0.5">
              <button
                type="button"
                disabled={busy}
                onClick={() => setStatus('draft')}
                className={`rounded-sm py-1 font-mono text-xs transition-colors ${
                  status === 'draft'
                    ? 'bg-slate-600/40 text-slate-100'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                草稿 DRAFT
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => setStatus('published')}
                className={`rounded-sm py-1 font-mono text-xs transition-colors ${
                  status === 'published'
                    ? 'bg-emerald-500/25 text-emerald-200'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                已发布 LIVE
              </button>
            </div>
          </div>

          {/* Pinned */}
          <div className="flex flex-col justify-end lg:col-span-2">
            <label
              className={`group flex cursor-pointer select-none items-center gap-2 rounded-sm border px-3 py-2 text-xs transition-colors ${
                pinned
                  ? 'border-amber-200/40 bg-amber-200/10 text-amber-100'
                  : 'border-white/15 bg-[rgba(4,6,13,0.85)] text-slate-300 hover:border-white/25 hover:text-slate-100'
              } ${busy ? 'cursor-not-allowed opacity-55' : ''}`}
            >
              <input
                type="checkbox"
                checked={pinned}
                disabled={busy}
                onChange={(event) => setPinned(event.target.checked)}
                className="peer sr-only"
              />
              <span
                aria-hidden="true"
                className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-sm border transition-colors peer-focus-visible:ring-1 peer-focus-visible:ring-amber-200/60 ${
                  pinned
                    ? 'border-amber-200/70 bg-amber-200/25 text-amber-100'
                    : 'border-white/25 bg-[rgba(4,6,13,0.9)] text-transparent group-hover:border-white/40'
                }`}
              >
                <Check className="h-2.5 w-2.5" strokeWidth={2.5} />
              </span>
              <Pin className="h-3.5 w-3.5 shrink-0 text-amber-200" />
              <span className="whitespace-nowrap">置顶</span>
            </label>
          </div>

          {/* Sort order */}
          <div className="lg:col-span-2">
            <label
              htmlFor="editor-sort-order"
              className="mb-1.5 block font-mono text-[10px] uppercase tracking-[0.18em] text-slate-400"
            >
              SORT ORDER
            </label>
            <input
              id="editor-sort-order"
              type="number"
              value={sortOrder}
              disabled={busy}
              onChange={(event) => setSortOrder(event.target.value)}
              className="w-full rounded-sm border border-white/15 bg-[rgba(4,6,13,0.85)] px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-sky-300/50 focus:outline-none"
            />
          </div>
        </div>

        {/* Section 4: Source URL + One-Click Scrape + Source Name & Favicon */}
        <div className="space-y-3 rounded-sm border border-white/10 bg-white/[0.02] p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.18em] text-slate-400">
              <Globe className="h-3.5 w-3.5 text-sky-300" />
              <span>SOURCE URL & EXTERNAL SCRAPER · 外链与一键抓取</span>
            </span>
            {fetchedAt && (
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
              placeholder="https://example.com/article-or-repo"
              className="flex-1 rounded-sm border border-white/15 bg-[rgba(4,6,13,0.85)] px-3 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-sky-300/50 focus:outline-none"
            />
            <button
              type="button"
              disabled={busy || !sourceUrl.trim()}
              onClick={() => void handleScrapeUrl()}
              className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-sm border border-sky-300/40 bg-sky-400/15 px-3.5 py-2 font-mono text-xs tracking-[0.12em] text-sky-100 transition-colors hover:bg-sky-400/25 disabled:cursor-not-allowed disabled:opacity-45"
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
            {sourceUrl.trim() && (
              <a
                href={sourceUrl.trim()}
                target="_blank"
                rel="noopener noreferrer"
                title="在新标签页打开原链接"
                className="inline-flex shrink-0 items-center justify-center rounded-sm border border-white/15 px-2.5 py-2 text-slate-300 transition-colors hover:border-white/30 hover:text-white"
              >
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            )}
          </div>

          {duplicateSourceItems.length > 0 && (
            <div className="flex items-center gap-2 rounded-sm border border-amber-300/35 bg-amber-500/10 px-3 py-1.5 text-xs text-amber-200">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              <span>
                软去重提示：库中已有 {duplicateSourceItems.length} 条记录使用相同
                URL（{duplicateSourceItems[0]?.title}）。
              </span>
            </div>
          )}

          {scrapeMessage && (
            <div className="flex items-center gap-2 rounded-sm border border-sky-300/30 bg-sky-500/10 px-3 py-1.5 text-xs text-sky-200">
              <Sparkles className="h-3.5 w-3.5 shrink-0 text-sky-300" />
              <span>{scrapeMessage}</span>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div>
              <label
                htmlFor="editor-source-name"
                className="mb-1 block font-mono text-[10px] uppercase tracking-[0.16em] text-slate-500"
              >
                SOURCE NAME · 来源站点名称
              </label>
              <input
                id="editor-source-name"
                type="text"
                value={sourceName}
                disabled={busy}
                maxLength={128}
                onChange={(event) => setSourceName(event.target.value)}
                placeholder="例如：NASA / GitHub / Anthropic Blog"
                className="w-full rounded-sm border border-white/10 bg-[rgba(4,6,13,0.75)] px-3 py-1.5 text-xs text-slate-200 placeholder:text-slate-600 focus:border-sky-300/40 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="editor-favicon-url"
                className="mb-1 block font-mono text-[10px] uppercase tracking-[0.16em] text-slate-500"
              >
                FAVICON URL · 工具/站点图标（选填）
              </label>
              <input
                id="editor-favicon-url"
                type="url"
                value={faviconUrl}
                disabled={busy}
                onChange={(event) => setFaviconUrl(event.target.value)}
                placeholder="https://example.com/favicon.ico"
                className="w-full rounded-sm border border-white/10 bg-[rgba(4,6,13,0.75)] px-3 py-1.5 font-mono text-xs text-slate-200 placeholder:text-slate-600 focus:border-sky-300/40 focus:outline-none"
              />
            </div>
          </div>
        </div>

        {/* Section 5: Tags + Summary */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="lg:col-span-5">
            <label
              htmlFor="editor-tags"
              className="mb-1.5 flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.18em] text-slate-400"
            >
              <Tag className="h-3 w-3 text-amber-200" />
              <span>TAGS · 标签（回车或逗号添加）</span>
            </label>
            <div className="flex min-h-[42px] flex-wrap items-center gap-1.5 rounded-sm border border-white/15 bg-[rgba(4,6,13,0.8)] px-2.5 py-1.5 focus-within:border-sky-300/50">
              {tags.map((tag) => (
                <span
                  key={tag}
                  className="inline-flex items-center gap-1 rounded-sm border border-sky-300/30 bg-sky-400/10 px-2 py-0.5 font-mono text-[11px] text-sky-100"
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
                placeholder={tags.length === 0 ? '输入标签按 Enter...' : '添加...'}
                className="min-w-[100px] flex-1 bg-transparent py-0.5 text-xs text-slate-100 placeholder:text-slate-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="lg:col-span-7">
            <label
              htmlFor="editor-summary"
              className="mb-1.5 block font-mono text-[10px] uppercase tracking-[0.18em] text-slate-400"
            >
              SUMMARY · 摘要（用于卡片、星图检索及仅公开摘要模式）
            </label>
            <textarea
              id="editor-summary"
              rows={2}
              value={summary}
              disabled={busy}
              onChange={(event) => setSummary(event.target.value)}
              placeholder="用一两句话概括核心观点或用途..."
              className="w-full resize-y rounded-sm border border-white/15 bg-[rgba(4,6,13,0.8)] px-3 py-2 text-xs leading-6 text-slate-100 placeholder:text-slate-600 focus:border-sky-300/50 focus:outline-none"
            />
          </div>
        </div>

        {/* Section 6: Dual-Mode Markdown Editor */}
        <div>
          <DualLangEditor
            type={type}
            language={sourceLang}
            contentZh={contentZh}
            contentEn={contentEn}
            onChangeContentZh={setContentZh}
            onChangeContentEn={setContentEn}
            disabled={busy}
          />
        </div>
      </div>
    </div>
  );
}

export default ContentEditor;
