export interface TocHeading {
  /** Stable anchor id (`${prefix}-${slug}` or suffixed on duplicates). */
  id: string;
  /** Original Markdown ATX heading level (1..4). */
  level: number;
  /** Normalized depth relative to the shallowest heading in the document (0..3). */
  relativeDepth: number;
  /** Zero-based sequential order among all extracted headings. */
  index: number;
  /** Plain heading text with inline Markdown formatting stripped. */
  text: string;
}

/**
 * Strip inline Markdown syntax (links, code, emphasis, images) to produce clean TOC labels.
 */
export function stripInlineMarkdown(raw: string): string {
  return raw
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[`*_~]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Generate a URL-safe, Unicode-preserving heading anchor id.
 */
export function slugifyHeading(text: string, prefix = 'toc'): string {
  const normalized = stripInlineMarkdown(text)
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-');
  return normalized ? `${prefix}-${normalized}` : `${prefix}-section`;
}

/**
 * Extract H1–H4 ATX headings from Markdown while ignoring fenced code blocks.
 * Deduplicates identical slugs deterministically and computes `relativeDepth`
 * so documents starting at `##` don't get wasted leading indentation.
 */
export function extractMarkdownHeadings(
  markdown: string,
  prefix = 'toc'
): TocHeading[] {
  if (!markdown) return [];

  const lines = markdown.split(/\r?\n/);
  const rawHeadings: Array<{ level: number; text: string }> = [];
  let inFence = false;
  let fenceChar = '';

  for (const line of lines) {
    const fenceMatch = line.match(/^\s*(`{3,}|~{3,})/);
    if (fenceMatch && fenceMatch[1]) {
      const ch = fenceMatch[1][0] ?? '`';
      if (!inFence) {
        inFence = true;
        fenceChar = ch;
      } else if (ch === fenceChar) {
        inFence = false;
        fenceChar = '';
      }
      continue;
    }

    if (inFence) continue;

    const match = line.match(/^(#{1,4})\s+(.+?)\s*#*$/);
    if (match && match[1] && match[2]) {
      const level = match[1].length;
      const text = stripInlineMarkdown(match[2]);
      if (text) {
        rawHeadings.push({ level, text });
      }
    }
  }

  if (rawHeadings.length === 0) return [];

  let minLevel = 4;
  for (const h of rawHeadings) {
    if (h.level < minLevel) minLevel = h.level;
  }

  const seenCounts = new Map<string, number>();
  return rawHeadings.map((h, index) => {
    const baseId = slugifyHeading(h.text, prefix);
    const count = seenCounts.get(baseId) ?? 0;
    seenCounts.set(baseId, count + 1);
    const id = count === 0 ? baseId : `${baseId}-${count + 1}`;
    return {
      id,
      level: h.level,
      relativeDepth: Math.min(3, Math.max(0, h.level - minLevel)),
      index,
      text: h.text,
    };
  });
}

/**
 * Scroll a heading inside a container (or the document) into view using index-verified
 * matching first (handles duplicate heading titles cleanly) with id fallback.
 */
export function scrollToTocHeading(
  container: HTMLElement | null,
  heading: Pick<TocHeading, 'id' | 'index' | 'text'>,
  reducedMotion = false
): void {
  if (typeof document === 'undefined') return;
  let target: HTMLElement | null = null;

  if (container) {
    const nodes = container.querySelectorAll<HTMLElement>('[data-toc-heading="true"]');
    const indexed = nodes[heading.index];
    if (indexed) {
      target = indexed;
    } else {
      target = container.querySelector<HTMLElement>(`[id="${CSS.escape(heading.id)}"]`);
    }
  }

  if (!target) {
    target = document.getElementById(heading.id);
  }

  if (target) {
    target.scrollIntoView({
      behavior: reducedMotion ? 'auto' : 'smooth',
      block: 'start',
    });
  }
}
