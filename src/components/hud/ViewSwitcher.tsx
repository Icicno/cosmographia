'use client';

import { useCosmicStore } from '@/store/useCosmicStore';
import type { ViewMode } from '@/types/cosmic';

interface ViewSegment {
  readonly mode: ViewMode;
  readonly labelZh: string;
  readonly codeEn: string;
}

const VIEW_SEGMENTS: readonly ViewSegment[] = [
  { mode: 'solar', labelZh: '太阳系 3D', codeEn: 'SOLAR' },
  { mode: 'milky_way', labelZh: '银河系 3D', codeEn: 'MILKY WAY' },
  { mode: 'deep_space', labelZh: '深空天球', codeEn: 'DEEP SKY' },
];

export function ViewSwitcher() {
  const viewMode = useCosmicStore((state) => state.viewMode);
  const transitionState = useCosmicStore((state) => state.transitionState);
  const requestViewTransition = useCosmicStore((state) => state.requestViewTransition);

  const isTransitioning = transitionState !== 'idle';

  const handleSelect = (mode: ViewMode) => {
    if (mode === viewMode || isTransitioning) return;
    requestViewTransition({
      viewMode: mode,
      celestialId: null,
      postSlug: null,
    });
  };

  return (
    <div
      role="tablist"
      aria-label="宇宙尺度视图切换"
      className="cosmos-glass pointer-events-auto inline-flex items-center gap-0.5 rounded-sm p-1 select-none"
    >
      {VIEW_SEGMENTS.map((segment) => {
        const isActive = viewMode === segment.mode;

        return (
          <button
            key={segment.mode}
            type="button"
            role="tab"
            aria-selected={isActive}
            disabled={isTransitioning && !isActive}
            onClick={() => handleSelect(segment.mode)}
            className={`group relative flex items-center gap-1.5 rounded-sm px-2.5 py-1 text-xs transition focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-300/60 sm:px-3.5 sm:py-1.5 ${
              isActive
                ? 'border border-sky-300/40 bg-sky-400/12 text-slate-100'
                : 'border border-transparent text-slate-400 hover:bg-white/5 hover:text-slate-200 disabled:cursor-not-allowed disabled:opacity-45'
            }`}
          >
            <span className="font-medium tracking-wide">{segment.labelZh}</span>
            <span
              className={`hidden font-mono text-[9px] tracking-[0.18em] uppercase md:inline ${
                isActive ? 'text-sky-200/80' : 'text-slate-500 group-hover:text-slate-400'
              }`}
            >
              {segment.codeEn}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export default ViewSwitcher;
