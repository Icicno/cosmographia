'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import {
  getAssetLoadingServerSnapshot,
  getAssetLoadingSnapshot,
  subscribeAssetLoadingProgress,
} from '@/lib/assets';
import { useCosmicStore } from '@/store/useCosmicStore';

const FAILSAFE_DISMISS_MS = 10_000;
const RING_RADIUS = 13;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

function formatAssetLabel(path: string | null): string {
  if (!path) return 'CELESTIAL MAPS';
  const fileName = path.split('/').pop() ?? path;
  return fileName.replace(/\.webp$/i, '').replace(/_/g, ' ').toUpperCase();
}

/**
 * Non-blocking deep-space orbital ring texture loading indicator.
 * Automatically stays hidden when R2/proxy assets are unconfigured,
 * dismisses upon completion, and enforces a failsafe timeout so it never stalls the HUD.
 */
export function CosmicLoader() {
  const snapshot = useSyncExternalStore(
    subscribeAssetLoadingProgress,
    getAssetLoadingSnapshot,
    getAssetLoadingServerSnapshot
  );
  const reducedMotion = useCosmicStore((state) => state.reducedMotion);
  const [timedOutBatchId, setTimedOutBatchId] = useState<number>(-1);

  useEffect(() => {
    if (!snapshot.configured || !snapshot.active) {
      return;
    }

    const activeBatchId = snapshot.batchId;
    const timer = window.setTimeout(() => {
      setTimedOutBatchId(activeBatchId);
    }, FAILSAFE_DISMISS_MS);

    return () => {
      window.clearTimeout(timer);
    };
  }, [snapshot.configured, snapshot.active, snapshot.batchId]);

  if (
    !snapshot.configured ||
    !snapshot.active ||
    timedOutBatchId === snapshot.batchId
  ) {
    return null;
  }

  const clampedProgress = Math.min(1, Math.max(0, snapshot.progress));
  const percent = Math.round(clampedProgress * 100);
  const strokeDashoffset = RING_CIRCUMFERENCE * (1 - clampedProgress);

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={`正在流式加载深空贴图 ${percent}%`}
      className="pointer-events-none fixed bottom-6 left-1/2 z-40 -translate-x-1/2 select-none"
    >
      <div className="flex items-center gap-3 rounded-sm border border-white/10 bg-[rgba(10,14,24,0.75)] px-3.5 py-2 shadow-2xl backdrop-blur-md">
        <div className="relative flex h-8 w-8 shrink-0 items-center justify-center">
          <svg
            viewBox="0 0 36 36"
            className="h-8 w-8 -rotate-90"
            aria-hidden="true"
          >
            <circle
              cx="18"
              cy="18"
              r={RING_RADIUS}
              fill="none"
              stroke="rgba(148, 163, 184, 0.2)"
              strokeWidth="1.5"
              strokeDasharray="2 2.5"
            />
            <circle
              cx="18"
              cy="18"
              r={RING_RADIUS}
              fill="none"
              stroke="#7dd3fc"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeDasharray={RING_CIRCUMFERENCE}
              strokeDashoffset={strokeDashoffset}
              className="transition-[stroke-dashoffset] duration-200 ease-out"
            />
          </svg>
          <span
            className={`absolute inset-0 flex items-center justify-center ${
              reducedMotion ? '' : 'animate-spin'
            }`}
            style={reducedMotion ? undefined : { animationDuration: '3.2s' }}
            aria-hidden="true"
          >
            <span className="h-1 w-1 -translate-y-3 rounded-full bg-amber-200 shadow-[0_0_6px_rgba(253,230,138,0.9)]" />
          </span>
          <span
            className="absolute h-1.5 w-1.5 rounded-full bg-sky-300/80"
            aria-hidden="true"
          />
        </div>

        <div className="flex flex-col gap-0.5">
          <div className="flex items-center gap-2 font-mono text-[10px] tracking-[0.2em] text-sky-200/90 uppercase">
            <span>STREAMING TEXTURES</span>
            <span className="tabular-nums text-slate-200">{percent}%</span>
          </div>
          <div className="flex items-center gap-2 font-mono text-[9px] tracking-[0.14em] text-slate-400">
            <span className="max-w-[160px] truncate">
              {formatAssetLabel(snapshot.currentPath)}
            </span>
            <span className="tabular-nums text-slate-500">
              {snapshot.completed}/{snapshot.total}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

export default CosmicLoader;
