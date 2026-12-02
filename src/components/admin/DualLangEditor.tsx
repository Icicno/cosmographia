'use client';

import {
  createElement,
  useCallback,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type ComponentPropsWithoutRef,
  type DragEvent,
  type ImgHTMLAttributes,
  type ReactNode,
  type RefObject,
} from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  Bold,
  Check,
  ChevronDown,
  ChevronUp,
  Code,
  Columns2,
  Eye,
  Heading2,
  ImagePlus,
  Italic,
  Link2,
  List,
  ListTree,
  Loader2,
  Maximize2,
  Minimize2,
  PenLine,
  Quote,
  Upload,
} from 'lucide-react';
import {
  extractMarkdownHeadings,
  scrollToTocHeading,
  slugifyHeading,
} from '@/lib/markdownToc';
import type { ContentLanguage, ContentType } from '@/types/cosmic';

interface UploadSuccessResponse {
  url: string;
  key: string;
  mime_type: string;
  size_bytes: number;
}

interface UploadErrorResponse {
  error?: string;
  code?: string;
}

export interface DualLangEditorProps {
  type: ContentType;
  language: ContentLanguage;
  contentZh: string;
  contentEn: string;
  onChangeContentZh: (value: string) => void;
  onChangeContentEn: (value: string) => void;
  disabled?: boolean;
  zenMode?: boolean;
  onToggleZenMode?: () => void;
}

type ActivePaneTarget = 'zh' | 'en';

// Remember server 501 NOT_CONFIGURED across editor instances during this session
// so upload controls remain silently hidden without repeating 501 calls.
let sessionUploadDisabled = false;

const ALLOWED_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);

const TOOLBAR_ITEMS = [
  { label: '二级标题', icon: Heading2, prefix: '\n## ', suffix: '', placeholder: '小节标题' },
  { label: '加粗', icon: Bold, prefix: '**', suffix: '**', placeholder: '加粗文本' },
  { label: '斜体', icon: Italic, prefix: '*', suffix: '*', placeholder: '斜体文本' },
  { label: '引用', icon: Quote, prefix: '\n> ', suffix: '', placeholder: '引用内容' },
  { label: '代码块', icon: Code, prefix: '\n```ts\n', suffix: '\n```\n', placeholder: '// code' },
  { label: '链接', icon: Link2, prefix: '[', suffix: '](https://)', placeholder: '链接文字' },
  { label: '列表', icon: List, prefix: '\n- ', suffix: '', placeholder: '列表项' },
] as const;

function sanitizeAltText(filename: string): string {
  const base = filename.replace(/\.[^/.]+$/, '').trim();
  const cleaned = base.replace(/[\[\]()!\\]/g, '').trim();
  return cleaned.length > 0 ? cleaned.slice(0, 60) : 'image';
}

function extractImageFiles(files: FileList | null | undefined): File[] {
  if (!files || files.length === 0) {
    return [];
  }
  const result: File[] = [];
  for (let i = 0; i < files.length; i += 1) {
    const file = files.item(i);
    if (file && (ALLOWED_IMAGE_MIMES.has(file.type) || file.type.startsWith('image/'))) {
      result.push(file);
    }
  }
  return result;
}

function extractPreviewNodeText(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') {
    return String(node);
  }
  if (Array.isArray(node)) {
    return node.map(extractPreviewNodeText).join('');
  }
  if (node && typeof node === 'object' && 'props' in node) {
    const props = (node as { props?: { children?: ReactNode } }).props;
    return extractPreviewNodeText(props?.children);
  }
  return '';
}

function MarkdownPreview({
  markdown,
  emptyHint,
  scrollContainerRef,
}: {
  markdown: string;
  emptyHint: string;
  scrollContainerRef?: RefObject<HTMLDivElement | null>;
}) {
  const [tocOpen, setTocOpen] = useState(true);
  const headings = useMemo(
    () => extractMarkdownHeadings(markdown, 'preview-toc'),
    [markdown]
  );

  const components = useMemo<Components>(
    () => ({
      h1: ({ children, ...props }: ComponentPropsWithoutRef<'h1'>) => {
        const id = slugifyHeading(extractPreviewNodeText(children), 'preview-toc');
        return (
          <h1
            {...props}
            id={id}
            data-toc-heading="true"
            className="mb-4 mt-6 scroll-mt-4 border-b border-white/10 pb-2 text-xl font-semibold tracking-tight text-slate-100 first:mt-0"
          >
            {children}
          </h1>
        );
      },
      h2: ({ children, ...props }: ComponentPropsWithoutRef<'h2'>) => {
        const id = slugifyHeading(extractPreviewNodeText(children), 'preview-toc');
        return (
          <h2
            {...props}
            id={id}
            data-toc-heading="true"
            className="mb-3 mt-5 scroll-mt-4 border-b border-white/10 pb-1.5 text-lg font-semibold text-slate-100 first:mt-0"
          >
            {children}
          </h2>
        );
      },
      h3: ({ children, ...props }: ComponentPropsWithoutRef<'h3'>) => {
        const id = slugifyHeading(extractPreviewNodeText(children), 'preview-toc');
        return (
          <h3
            {...props}
            id={id}
            data-toc-heading="true"
            className="mb-2 mt-4 scroll-mt-4 text-base font-semibold text-slate-100 first:mt-0"
          >
            {children}
          </h3>
        );
      },
      h4: ({ children, ...props }: ComponentPropsWithoutRef<'h4'>) => {
        const id = slugifyHeading(extractPreviewNodeText(children), 'preview-toc');
        return (
          <h4
            {...props}
            id={id}
            data-toc-heading="true"
            className="mb-1.5 mt-3.5 scroll-mt-4 font-mono text-sm font-medium text-slate-200 first:mt-0"
          >
            {children}
          </h4>
        );
      },
      p: ({ children, ...props }: ComponentPropsWithoutRef<'p'>) => (
        <p {...props} className="my-3 text-sm leading-7 text-slate-300">
          {children}
        </p>
      ),
      a: ({ children, href, ...props }: ComponentPropsWithoutRef<'a'>) => (
        <a
          {...props}
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="text-sky-300 underline decoration-sky-300/40 underline-offset-4 transition-colors hover:text-sky-200"
        >
          {children}
        </a>
      ),
      ul: ({ children, ...props }: ComponentPropsWithoutRef<'ul'>) => (
        <ul
          {...props}
          className="my-3 list-disc space-y-1.5 pl-5 text-sm text-slate-300"
        >
          {children}
        </ul>
      ),
      ol: ({ children, ...props }: ComponentPropsWithoutRef<'ol'>) => (
        <ol
          {...props}
          className="my-3 list-decimal space-y-1.5 pl-5 text-sm text-slate-300"
        >
          {children}
        </ol>
      ),
      li: ({ children, ...props }: ComponentPropsWithoutRef<'li'>) => (
        <li {...props} className="leading-6">
          {children}
        </li>
      ),
      blockquote: ({
        children,
        ...props
      }: ComponentPropsWithoutRef<'blockquote'>) => (
        <blockquote
          {...props}
          className="my-4 border-l-2 border-amber-200/45 bg-white/[0.03] py-1.5 pl-4 pr-3 text-sm italic text-slate-300"
        >
          {children}
        </blockquote>
      ),
      code: ({ children, className, ...props }: ComponentPropsWithoutRef<'code'>) => {
        const isBlock = Boolean(className?.includes('language-'));
        if (isBlock) {
          return (
            <code
              {...props}
              className={`font-mono text-xs leading-6 text-sky-100 ${className ?? ''}`}
            >
              {children}
            </code>
          );
        }
        return (
          <code
            {...props}
            className="rounded-sm border border-white/10 bg-white/5 px-1.5 py-0.5 font-mono text-xs text-amber-200"
          >
            {children}
          </code>
        );
      },
      pre: ({ children, ...props }: ComponentPropsWithoutRef<'pre'>) => (
        <pre
          {...props}
          className="my-4 overflow-x-auto rounded-sm border border-white/10 bg-[rgba(4,6,13,0.9)] p-3.5 font-mono text-xs leading-6 text-slate-200"
        >
          {children}
        </pre>
      ),
      table: ({ children, ...props }: ComponentPropsWithoutRef<'table'>) => (
        <div className="my-4 overflow-x-auto rounded-sm border border-white/10">
          <table
            {...props}
            className="w-full border-collapse text-left text-xs text-slate-300"
          >
            {children}
          </table>
        </div>
      ),
      thead: ({ children, ...props }: ComponentPropsWithoutRef<'thead'>) => (
        <thead {...props} className="bg-white/5 font-mono text-[11px] text-slate-200">
          {children}
        </thead>
      ),
      th: ({ children, ...props }: ComponentPropsWithoutRef<'th'>) => (
        <th {...props} className="border-b border-white/10 px-3 py-2 font-medium">
          {children}
        </th>
      ),
      td: ({ children, ...props }: ComponentPropsWithoutRef<'td'>) => (
        <td {...props} className="border-b border-white/5 px-3 py-2">
          {children}
        </td>
      ),
      hr: (props: ComponentPropsWithoutRef<'hr'>) => (
        <hr {...props} className="my-5 border-white/10" />
      ),
      img: ({ src, alt, title }: ComponentPropsWithoutRef<'img'>) => {
        if (typeof src !== 'string' || !src.trim()) {
          return null;
        }
        const imgProps: ImgHTMLAttributes<HTMLImageElement> = {
          src,
          alt: alt ?? '',
          title,
          loading: 'lazy',
          referrerPolicy: 'no-referrer',
          className:
            'my-3 max-h-[420px] max-w-full rounded-sm border border-white/10 object-contain',
        };
        return createElement('img', imgProps);
      },
    }),
    []
  );

  if (!markdown.trim()) {
    return (
      <div className="flex h-full min-h-[320px] items-center justify-center px-6 text-center text-xs text-slate-500">
        {emptyHint}
      </div>
    );
  }

  return (
    <div className="prose-cosmos">
      {/* Live Article Outline Preview */}
      {headings.length > 0 && (
        <nav
          aria-label="文章目录预览"
          data-testid="editor-preview-toc"
          className="mb-5 rounded-lg border border-white/[0.1] bg-[rgba(8,12,22,0.68)]"
        >
          <button
            type="button"
            onClick={() => setTocOpen((prev) => !prev)}
            className="flex w-full items-center justify-between px-3 py-2 text-left"
          >
            <span className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.18em] text-amber-200/85">
              <ListTree className="h-3.5 w-3.5" />
              <span>TOC PREVIEW · 目录预览 ({headings.length})</span>
            </span>
            {tocOpen ? (
              <ChevronUp className="h-3.5 w-3.5 text-slate-400" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
            )}
          </button>
          {tocOpen && (
            <ol className="max-h-44 space-y-0.5 overflow-y-auto border-t border-white/[0.08] px-2.5 py-2">
              {headings.map((heading) => (
                <li
                  key={`${heading.id}-${heading.index}`}
                  style={{ paddingLeft: `${heading.relativeDepth * 14}px` }}
                >
                  <button
                    type="button"
                    onClick={() =>
                      scrollToTocHeading(
                        scrollContainerRef?.current ?? null,
                        heading,
                        false
                      )
                    }
                    className={`flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-xs transition-colors hover:bg-white/[0.05] hover:text-amber-100 ${
                      heading.relativeDepth === 0
                        ? 'font-medium text-slate-200'
                        : 'text-slate-400'
                    }`}
                  >
                    <span className="font-mono text-[10px] text-slate-600">
                      {'#'.repeat(heading.level)}
                    </span>
                    <span className="truncate">{heading.text}</span>
                  </button>
                </li>
              ))}
            </ol>
          )}
        </nav>
      )}

      {/* Strictly remark-gfm only; raw HTML parsing is disabled for XSS safety. */}
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {markdown}
      </ReactMarkdown>
    </div>
  );
}

export function DualLangEditor({
  type,
  language,
  contentZh,
  contentEn,
  onChangeContentZh,
  onChangeContentEn,
  disabled = false,
  zenMode = false,
  onToggleZenMode,
}: DualLangEditorProps) {
  const isBilingualMode = type === 'external' && language === 'en';

  const [rightBilingualMode, setRightBilingualMode] = useState<
    'edit' | 'preview'
  >('edit');
  const [syncScrollEnabled, setSyncScrollEnabled] = useState(true);
  const [uploadAvailable, setUploadAvailable] = useState(!sessionUploadDisabled);
  const [uploading, setUploading] = useState(false);
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);
  const [draggingTarget, setDraggingTarget] =
    useState<ActivePaneTarget | null>(null);
  const [activeTarget, setActiveTarget] = useState<ActivePaneTarget>('zh');

  const zhTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const enTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const zhPreviewRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const syncingFromRef = useRef<'left' | 'right' | null>(null);
  const syncReleaseRafRef = useRef<number | null>(null);

  const syncScrollRatio = useCallback(
    (
      sourceSide: 'left' | 'right',
      sourceEl: HTMLElement | null,
      targetEl: HTMLElement | null
    ) => {
      if (!syncScrollEnabled || !sourceEl || !targetEl) {
        return;
      }
      if (syncingFromRef.current && syncingFromRef.current !== sourceSide) {
        return;
      }

      const sourceMax = sourceEl.scrollHeight - sourceEl.clientHeight;
      const targetMax = targetEl.scrollHeight - targetEl.clientHeight;
      if (sourceMax <= 0 || targetMax <= 0) {
        return;
      }

      syncingFromRef.current = sourceSide;
      const ratio = sourceEl.scrollTop / sourceMax;
      targetEl.scrollTop = ratio * targetMax;

      if (syncReleaseRafRef.current !== null) {
        window.cancelAnimationFrame(syncReleaseRafRef.current);
      }
      syncReleaseRafRef.current = window.requestAnimationFrame(() => {
        syncingFromRef.current = null;
        syncReleaseRafRef.current = null;
      });
    },
    [syncScrollEnabled]
  );

  const getRightScrollElement = useCallback((): HTMLElement | null => {
    if (isBilingualMode) {
      return rightBilingualMode === 'edit'
        ? zhTextareaRef.current
        : zhPreviewRef.current;
    }
    return zhPreviewRef.current;
  }, [isBilingualMode, rightBilingualMode]);

  const getLeftScrollElement = useCallback((): HTMLElement | null => {
    return isBilingualMode ? enTextareaRef.current : zhTextareaRef.current;
  }, [isBilingualMode]);

  const insertTextAtCursor = useCallback(
    (
      target: ActivePaneTarget,
      prefix: string,
      suffix = '',
      placeholder = ''
    ) => {
      const textarea =
        target === 'en' ? enTextareaRef.current : zhTextareaRef.current;
      const currentValue = target === 'en' ? contentEn : contentZh;
      const onChange = target === 'en' ? onChangeContentEn : onChangeContentZh;

      if (!textarea) {
        onChange(`${currentValue}${prefix}${placeholder}${suffix}`);
        return;
      }

      const start = textarea.selectionStart ?? currentValue.length;
      const end = textarea.selectionEnd ?? currentValue.length;
      const selected = currentValue.slice(start, end);
      const inner = selected || placeholder;
      const nextValue =
        currentValue.slice(0, start) +
        prefix +
        inner +
        suffix +
        currentValue.slice(end);

      onChange(nextValue);

      const cursorStart = start + prefix.length;
      const cursorEnd = cursorStart + inner.length;
      window.requestAnimationFrame(() => {
        textarea.focus();
        textarea.setSelectionRange(cursorStart, cursorEnd);
      });
    },
    [contentEn, contentZh, onChangeContentEn, onChangeContentZh]
  );

  const handleUploadFiles = useCallback(
    async (files: File[], target: ActivePaneTarget) => {
      if (disabled || !uploadAvailable || files.length === 0) {
        return;
      }

      setUploading(true);
      setUploadNotice(null);

      try {
        const uploadedSnippets: string[] = [];

        for (const file of files) {
          const formData = new FormData();
          formData.append('file', file);

          const response = await fetch('/api/upload', {
            method: 'POST',
            credentials: 'same-origin',
            body: formData,
          });

          const payload = (await response.json().catch(() => ({}))) as
            | UploadSuccessResponse
            | UploadErrorResponse;

          if (
            response.status === 501 ||
            ('code' in payload && payload.code === 'NOT_CONFIGURED')
          ) {
            // Silently hide upload controls when server R2 upload is unconfigured.
            sessionUploadDisabled = true;
            setUploadAvailable(false);
            setUploadNotice(null);
            return;
          }

          if (!response.ok || !('url' in payload)) {
            const errMsg =
              'error' in payload && payload.error
                ? payload.error
                : `图片上传失败（HTTP ${response.status}）`;
            setUploadNotice(errMsg);
            return;
          }

          const alt = sanitizeAltText(file.name);
          uploadedSnippets.push(`![${alt}](${payload.url})`);
        }

        if (uploadedSnippets.length > 0) {
          const block = `\n${uploadedSnippets.join('\n')}\n`;
          insertTextAtCursor(target, block, '', '');
        }
      } catch {
        setUploadNotice('图片上传请求异常，请检查网络连接。');
      } finally {
        setUploading(false);
      }
    },
    [disabled, insertTextAtCursor, uploadAvailable]
  );

  const handlePaste = useCallback(
    (target: ActivePaneTarget) =>
      (event: ClipboardEvent<HTMLTextAreaElement>) => {
        if (!uploadAvailable || disabled) {
          return;
        }
        const imageFiles = extractImageFiles(event.clipboardData?.files);
        if (imageFiles.length === 0) {
          return;
        }
        event.preventDefault();
        void handleUploadFiles(imageFiles, target);
      },
    [disabled, handleUploadFiles, uploadAvailable]
  );

  const handleDragOver = useCallback(
    (target: ActivePaneTarget) =>
      (event: DragEvent<HTMLDivElement>) => {
        if (!uploadAvailable || disabled) {
          return;
        }
        if (event.dataTransfer.types.includes('Files')) {
          event.preventDefault();
          event.dataTransfer.dropEffect = 'copy';
          if (draggingTarget !== target) {
            setDraggingTarget(target);
          }
        }
      },
    [disabled, draggingTarget, uploadAvailable]
  );

  const handleDragLeave = useCallback((event: DragEvent<HTMLDivElement>) => {
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) {
      return;
    }
    setDraggingTarget(null);
  }, []);

  const handleDrop = useCallback(
    (target: ActivePaneTarget) =>
      (event: DragEvent<HTMLDivElement>) => {
        setDraggingTarget(null);
        if (!uploadAvailable || disabled) {
          return;
        }
        const imageFiles = extractImageFiles(event.dataTransfer?.files);
        if (imageFiles.length === 0) {
          return;
        }
        event.preventDefault();
        void handleUploadFiles(imageFiles, target);
      },
    [disabled, handleUploadFiles, uploadAvailable]
  );

  const effectiveToolbarTarget: ActivePaneTarget = isBilingualMode
    ? activeTarget
    : 'zh';

  const paneHeightClass = zenMode
    ? 'h-full min-h-0 flex-1'
    : 'h-[560px]';

  return (
    <div
      className={`flex flex-col overflow-hidden rounded-2xl bg-[rgba(8,12,24,0.44)] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] backdrop-blur-md transition-all duration-300 ${
        zenMode ? 'h-full min-h-0 flex-1' : ''
      }`}
    >
      {/* Editor top bar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] bg-white/[0.015] px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 inline-flex items-center gap-1.5 rounded-full bg-sky-400/10 px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-[0.16em] text-sky-200">
            <Columns2 className="h-3 w-3" />
            {isBilingualMode ? 'BILINGUAL SYNC · EN → ZH' : 'DUAL PANE · MARKDOWN'}
          </span>

          <div className="flex items-center gap-0.5">
            {TOOLBAR_ITEMS.map((tool) => {
              const Icon = tool.icon;
              return (
                <button
                  key={tool.label}
                  type="button"
                  title={tool.label}
                  disabled={disabled}
                  onClick={() =>
                    insertTextAtCursor(
                      effectiveToolbarTarget,
                      tool.prefix,
                      tool.suffix,
                      tool.placeholder
                    )
                  }
                  className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-white/[0.07] hover:text-slate-100 disabled:opacity-40"
                >
                  <Icon className="h-3.5 w-3.5" />
                </button>
              );
            })}

            {uploadAvailable && (
              <>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  className="hidden"
                  onChange={(event) => {
                    const files = extractImageFiles(event.target.files);
                    event.target.value = '';
                    if (files.length > 0) {
                      void handleUploadFiles(files, effectiveToolbarTarget);
                    }
                  }}
                />
                <button
                  type="button"
                  title="上传图片至 R2（支持粘贴与拖拽）"
                  disabled={disabled || uploading}
                  onClick={() => fileInputRef.current?.click()}
                  className="ml-0.5 inline-flex items-center gap-1 rounded-full bg-white/[0.05] px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.12em] text-slate-300 transition-colors hover:bg-amber-200/15 hover:text-amber-100 disabled:opacity-45"
                >
                  {uploading ? (
                    <Loader2 className="h-3 w-3 animate-spin text-amber-200" />
                  ) : (
                    <ImagePlus className="h-3 w-3" />
                  )}
                  <span>{uploading ? 'UPLOADING' : 'IMAGE'}</span>
                </button>
              </>
            )}
          </div>
        </div>

        <div className="flex items-center gap-3">
          <label className="group inline-flex cursor-pointer select-none items-center gap-2 font-mono text-[10px] uppercase tracking-[0.12em] text-slate-400 transition-colors hover:text-slate-200">
            <input
              type="checkbox"
              checked={syncScrollEnabled}
              onChange={(event) => setSyncScrollEnabled(event.target.checked)}
              className="peer sr-only"
            />
            <span
              aria-hidden="true"
              className={`flex h-3.5 w-3.5 items-center justify-center rounded-sm transition-colors peer-focus-visible:ring-1 peer-focus-visible:ring-sky-300/60 ${
                syncScrollEnabled
                  ? 'bg-sky-400/25 text-sky-200'
                  : 'bg-white/[0.08] text-transparent group-hover:bg-white/[0.14]'
              }`}
            >
              <Check className="h-2.5 w-2.5" strokeWidth={2.5} />
            </span>
            <span>同步滚动</span>
          </label>
          <span className="hidden font-mono text-[10px] text-slate-500 sm:inline">
            {isBilingualMode
              ? `EN ${contentEn.length} · ZH ${contentZh.length}`
              : `${contentZh.length} CHARS`}
          </span>

          {onToggleZenMode && (
            <button
              type="button"
              data-testid="editor-zen-toggle"
              onClick={onToggleZenMode}
              title={zenMode ? '退出纯享编辑模式' : '放大正文与预览区，进入纯享编辑模式'}
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-mono text-[10px] tracking-[0.1em] transition-colors ${
                zenMode
                  ? 'bg-amber-200/20 text-amber-100 hover:bg-amber-200/30'
                  : 'bg-white/[0.06] text-slate-200 hover:bg-white/[0.12] hover:text-white'
              }`}
            >
              {zenMode ? (
                <>
                  <Minimize2 className="h-3 w-3" />
                  <span>退出纯享</span>
                </>
              ) : (
                <>
                  <Maximize2 className="h-3 w-3" />
                  <span>纯享模式</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {uploadNotice && (
        <div className="flex shrink-0 items-center justify-between bg-amber-500/10 px-4 py-1.5 text-xs text-amber-200">
          <span>{uploadNotice}</span>
          <button
            type="button"
            onClick={() => setUploadNotice(null)}
            className="font-mono text-[10px] uppercase tracking-wider text-amber-200/80 hover:text-amber-100"
          >
            DISMISS
          </button>
        </div>
      )}

      {/* Dual-pane workspace */}
      {isBilingualMode ? (
        <div
          className={`grid grid-cols-1 divide-y divide-white/[0.06] lg:grid-cols-2 lg:divide-x lg:divide-y-0 ${
            zenMode ? 'min-h-0 flex-1' : 'min-h-[560px]'
          }`}
        >
          {/* Left: English Original */}
          <div
            onDragOver={handleDragOver('en')}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop('en')}
            className={`relative flex min-h-0 flex-col ${
              draggingTarget === 'en' ? 'bg-sky-500/10' : ''
            }`}
          >
            <div className="flex shrink-0 items-center justify-between border-b border-white/[0.05] px-4 py-2">
              <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-slate-400">
                ENGLISH ORIGINAL · 英文原文
              </span>
              <span className="font-mono text-[10px] text-slate-500">
                content_en
              </span>
            </div>
            <textarea
              ref={enTextareaRef}
              value={contentEn}
              disabled={disabled}
              onFocus={() => setActiveTarget('en')}
              onChange={(event) => onChangeContentEn(event.target.value)}
              onPaste={handlePaste('en')}
              onScroll={(event) =>
                syncScrollRatio('left', event.currentTarget, getRightScrollElement())
              }
              placeholder="Paste or scrape English original Markdown here..."
              spellCheck={false}
              className={`${paneHeightClass} w-full resize-none bg-transparent p-4 font-mono text-xs leading-7 text-slate-200 placeholder:text-slate-600 focus:outline-none disabled:opacity-60`}
            />
            {draggingTarget === 'en' && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center border border-dashed border-sky-300/60 bg-[rgba(6,9,16,0.75)]">
                <div className="flex items-center gap-2 font-mono text-xs uppercase tracking-[0.16em] text-sky-200">
                  <Upload className="h-4 w-4" />
                  <span>DROP IMAGE TO UPLOAD</span>
                </div>
              </div>
            )}
          </div>

          {/* Right: Chinese Translation (Edit / Preview toggle) */}
          <div
            onDragOver={handleDragOver('zh')}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop('zh')}
            className={`relative flex min-h-0 flex-col ${
              draggingTarget === 'zh' ? 'bg-amber-500/10' : ''
            }`}
          >
            <div className="flex shrink-0 items-center justify-between border-b border-white/[0.05] px-4 py-2">
              <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-amber-200/80">
                CHINESE TRANSLATION · 中文译文
              </span>
              <div className="inline-flex rounded-full bg-white/[0.05] p-0.5">
                <button
                  type="button"
                  onClick={() => setRightBilingualMode('edit')}
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-wider transition-colors ${
                    rightBilingualMode === 'edit'
                      ? 'bg-amber-200/20 text-amber-100'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <PenLine className="h-3 w-3" />
                  <span>编辑</span>
                </button>
                <button
                  type="button"
                  onClick={() => setRightBilingualMode('preview')}
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-wider transition-colors ${
                    rightBilingualMode === 'preview'
                      ? 'bg-sky-300/20 text-sky-100'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Eye className="h-3 w-3" />
                  <span>预览</span>
                </button>
              </div>
            </div>

            {rightBilingualMode === 'edit' ? (
              <textarea
                ref={zhTextareaRef}
                value={contentZh}
                disabled={disabled}
                onFocus={() => setActiveTarget('zh')}
                onChange={(event) => onChangeContentZh(event.target.value)}
                onPaste={handlePaste('zh')}
                onScroll={(event) =>
                  syncScrollRatio('right', event.currentTarget, getLeftScrollElement())
                }
                placeholder="在此对照左侧英文原文编写中文译文与批注（支持 Markdown / GFM）..."
                className={`${paneHeightClass} w-full resize-none bg-transparent p-4 text-sm leading-7 text-slate-100 placeholder:text-slate-600 focus:outline-none disabled:opacity-60`}
              />
            ) : (
              <div
                ref={zhPreviewRef}
                onScroll={(event) =>
                  syncScrollRatio('right', event.currentTarget, getLeftScrollElement())
                }
                className={`${paneHeightClass} overflow-y-auto p-5`}
              >
                <MarkdownPreview
                  markdown={contentZh}
                  emptyHint="尚未填写中文译文，切换回「编辑」即可对照左侧原文开始翻译。"
                  scrollContainerRef={zhPreviewRef}
                />
              </div>
            )}

            {draggingTarget === 'zh' && rightBilingualMode === 'edit' && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center border border-dashed border-amber-200/60 bg-[rgba(6,9,16,0.75)]">
                <div className="flex items-center gap-2 font-mono text-xs uppercase tracking-[0.16em] text-amber-200">
                  <Upload className="h-4 w-4" />
                  <span>DROP IMAGE TO UPLOAD</span>
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
        /* Pure Chinese Mode: Left Markdown Source + Right Live Preview */
        <div
          className={`grid grid-cols-1 divide-y divide-white/[0.06] lg:grid-cols-2 lg:divide-x lg:divide-y-0 ${
            zenMode ? 'min-h-0 flex-1' : 'min-h-[560px]'
          }`}
        >
          {/* Left: Markdown Source */}
          <div
            onDragOver={handleDragOver('zh')}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop('zh')}
            className={`relative flex min-h-0 flex-col ${
              draggingTarget === 'zh' ? 'bg-sky-500/10' : ''
            }`}
          >
            <div className="flex shrink-0 items-center justify-between border-b border-white/[0.05] px-4 py-2">
              <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-slate-400">
                MARKDOWN SOURCE · 正文编辑
              </span>
              <span className="font-mono text-[10px] text-slate-500">
                {uploadAvailable ? '支持粘贴 / 拖拽图片' : 'GFM MARKDOWN'}
              </span>
            </div>
            <textarea
              ref={zhTextareaRef}
              value={contentZh}
              disabled={disabled}
              onFocus={() => setActiveTarget('zh')}
              onChange={(event) => onChangeContentZh(event.target.value)}
              onPaste={handlePaste('zh')}
              onScroll={(event) =>
                syncScrollRatio('left', event.currentTarget, getRightScrollElement())
              }
              placeholder={
                type === 'repo'
                  ? '输入仓库笔记、Prompt 完整指令或 Skill 规范文档（支持 Markdown / 代码块）...'
                  : type === 'tool'
                    ? '输入工具详细使用说明或备注（选填）...'
                    : '在此编写 Markdown 正文，右侧实时渲染预览...'
              }
              className={`${paneHeightClass} w-full resize-none bg-transparent p-4 font-mono text-xs leading-7 text-slate-100 placeholder:text-slate-600 focus:outline-none disabled:opacity-60`}
            />
            {draggingTarget === 'zh' && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center border border-dashed border-sky-300/60 bg-[rgba(6,9,16,0.75)]">
                <div className="flex items-center gap-2 font-mono text-xs uppercase tracking-[0.16em] text-sky-200">
                  <Upload className="h-4 w-4" />
                  <span>DROP IMAGE TO UPLOAD</span>
                </div>
              </div>
            )}
          </div>

          {/* Right: Live Preview */}
          <div className="flex min-h-0 flex-col bg-white/[0.012]">
            <div className="flex shrink-0 items-center justify-between border-b border-white/[0.05] px-4 py-2">
              <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-sky-200/80">
                LIVE PREVIEW · 实时渲染预览
              </span>
              <span className="font-mono text-[10px] text-slate-500">
                SAFE GFM
              </span>
            </div>
            <div
              ref={zhPreviewRef}
              onScroll={(event) =>
                syncScrollRatio('right', event.currentTarget, getLeftScrollElement())
              }
              className={`${paneHeightClass} overflow-y-auto p-5`}
            >
              <MarkdownPreview
                markdown={contentZh}
                emptyHint="在左侧输入 Markdown 内容，此处将实时呈现排版预览。"
                scrollContainerRef={zhPreviewRef}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default DualLangEditor;
