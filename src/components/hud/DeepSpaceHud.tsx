'use client';

import { Compass, Eye, Layers, Sparkles, Waypoints } from 'lucide-react';
import { usePerformanceTier } from '@/hooks/usePerformanceTier';
import { useCosmicStore } from '@/store/useCosmicStore';
import type { DeepSpaceLayers } from '@/types/cosmic';

interface LayerToggleItem {
  key: keyof DeepSpaceLayers;
  labelZh: string;
  codeEn: string;
  icon: typeof Sparkles;
  accent: 'sky' | 'amber';
}

const LAYER_TOGGLES: readonly LayerToggleItem[] = [
  {
    key: 'constellationArt',
    labelZh: '古典星座插画',
    codeEn: 'ENGRAVING',
    icon: Sparkles,
    accent: 'amber',
  },
  {
    key: 'constellationLines',
    labelZh: '星座连线',
    codeEn: 'ASTERISM',
    icon: Waypoints,
    accent: 'sky',
  },
  {
    key: 'deepSkyMarkers',
    labelZh: '站内深空节点',
    codeEn: 'DSO NODES',
    icon: Compass,
    accent: 'sky',
  },
  {
    key: 'onlyRecorded',
    labelZh: '仅看已记录',
    codeEn: 'RECORDED',
    icon: Eye,
    accent: 'amber',
  },
];

/**
 * Deep Space Observatory HUD overlay (modeled after docs/references/deep_space_sphere_v2.png).
 * Zero required props — renders ONLY when `hasLaunched && viewMode === 'deep_space'`.
 */
export function DeepSpaceHud() {
  const { tier } = usePerformanceTier();
  const hasLaunched = useCosmicStore((state) => state.hasLaunched);
  const viewMode = useCosmicStore((state) => state.viewMode);
  const deepSpaceCursor = useCosmicStore((state) => state.deepSpaceCursor);
  const deepSpaceLayers = useCosmicStore((state) => state.deepSpaceLayers);
  const toggleDeepSpaceLayer = useCosmicStore((state) => state.toggleDeepSpaceLayer);
  const contentModeEnabled = useCosmicStore((state) => state.contentModeEnabled);
  const drawerOpen = useCosmicStore((state) => state.drawerOpen);
  const drawerTempHidden = useCosmicStore((state) => state.drawerTempHidden);
  const reducedMotion = useCosmicStore((state) => state.reducedMotion);

  if (!hasLaunched || viewMode !== 'deep_space') {
    return null;
  }

  const drawerCoveringRight = drawerOpen && !drawerTempHidden;
  const raDeg = ((deepSpaceCursor.raHours * 15) % 360 + 360) % 360;
  const starCountLabel = tier === 'high' ? '10.2K' : tier === 'medium' ? '6.7K' : '3.6K';

  return (
    <div
      aria-label="深空天球天文仪器仪表盘"
      className={`pointer-events-none fixed inset-0 z-20 ${
        reducedMotion ? '' : 'transition-opacity duration-500'
      }`}
    >
      {/* Middle-right: 4 Deep-Space Layer Toggles */}
      {!drawerCoveringRight && (
        <aside
          aria-label="深空天球图层控制"
          className="pointer-events-auto fixed top-1/2 right-4 -translate-y-1/2 sm:right-6"
        >
          <div className="rounded-2xl border border-white/[0.11] bg-[rgba(10,11,16,0.82)] p-2 shadow-[0_16px_48px_rgba(0,0,0,0.65)] backdrop-blur-xl">
            <div className="mb-1.5 flex items-center gap-1.5 border-b border-white/[0.08] px-2 pb-1.5">
              <Layers className="h-3 w-3 text-amber-200/80" />
              <span className="font-mono text-[9px] tracking-[0.22em] text-stone-400 uppercase">
                SKY LAYERS
              </span>
            </div>

            <div className="flex flex-col gap-1">
              {LAYER_TOGGLES.filter(
                (item) => contentModeEnabled || item.key !== 'onlyRecorded'
              ).map((item) => {
                const active = deepSpaceLayers[item.key];
                const Icon = item.icon;
                const displayLabel =
                  !contentModeEnabled && item.key === 'deepSkyMarkers'
                    ? '深空天体节点'
                    : item.labelZh;
                const activeClasses =
                  item.accent === 'amber'
                    ? 'border-amber-200/35 bg-amber-200/[0.1] text-amber-100'
                    : 'border-white/25 bg-white/[0.08] text-stone-100';

                return (
                  <button
                    key={item.key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggleDeepSpaceLayer(item.key)}
                    className={`group flex min-w-[144px] items-center justify-between gap-2.5 rounded-xl border px-2.5 py-1.5 text-left transition focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-amber-200/50 ${
                      active
                        ? activeClasses
                        : 'border-transparent bg-transparent text-stone-400 hover:border-white/[0.12] hover:bg-white/[0.04] hover:text-stone-200'
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <Icon
                        className={`h-3.5 w-3.5 shrink-0 ${
                          active
                            ? item.accent === 'amber'
                              ? 'text-amber-200'
                              : 'text-stone-200'
                            : 'text-stone-500 group-hover:text-stone-300'
                        }`}
                      />
                      <span className="flex flex-col leading-tight">
                        <span className="text-[11px] font-medium tracking-wide">
                          {displayLabel}
                        </span>
                        <span className="font-mono text-[9px] tracking-[0.16em] text-stone-500 uppercase">
                          {item.codeEn}
                        </span>
                      </span>
                    </span>

                    <span
                      aria-hidden="true"
                      className={`h-1.5 w-1.5 shrink-0 rounded-full transition ${
                        active
                          ? item.accent === 'amber'
                            ? 'bg-amber-300 shadow-[0_0_8px_rgba(252,211,77,0.85)]'
                            : 'bg-stone-200 shadow-[0_0_6px_rgba(255,255,255,0.7)]'
                          : 'bg-stone-700'
                      }`}
                    />
                  </button>
                );
              })}
            </div>
          </div>
        </aside>
      )}

      {/* Bottom-center: Compact Stellarium-style J2000 Telemetry Bar (RA / DEC / FOV / LIM / Stars) */}
      <div
        role="status"
        aria-live="off"
        aria-label="实时天文坐标遥测"
        className="pointer-events-auto fixed bottom-4 left-1/2 max-w-[calc(100vw-11rem)] -translate-x-1/2 sm:bottom-5"
      >
        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 rounded-full border border-white/[0.12] bg-[rgba(10,11,16,0.84)] px-4 py-1.5 font-mono text-[11px] text-stone-200 shadow-[0_12px_36px_rgba(0,0,0,0.65)] backdrop-blur-xl">
          <div className="flex items-center gap-1.5">
            <span className="text-[9px] tracking-[0.18em] text-stone-500 uppercase">RA</span>
            <span className="tabular-nums text-stone-100">{raDeg.toFixed(2)}°</span>
          </div>

          <div className="flex items-center gap-1.5">
            <span className="text-[9px] tracking-[0.18em] text-stone-500 uppercase">DEC</span>
            <span className="tabular-nums text-stone-100">
              {deepSpaceCursor.decDeg >= 0 ? '+' : ''}
              {deepSpaceCursor.decDeg.toFixed(2)}°
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <span className="text-[9px] tracking-[0.18em] text-stone-500 uppercase">FOV</span>
            <span className="tabular-nums text-stone-100">
              {deepSpaceCursor.fovDeg.toFixed(1)}°
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <span className="text-[9px] tracking-[0.18em] text-stone-500 uppercase">LIM</span>
            <span className="tabular-nums text-amber-200">
              {deepSpaceCursor.limitingMag.toFixed(1)}
            </span>
          </div>

          <div className="hidden items-center gap-1.5 sm:flex">
            <span className="text-[9px] tracking-[0.12em] text-stone-500">星</span>
            <span className="tabular-nums text-stone-300">{starCountLabel}</span>
          </div>
        </div>
      </div>
    </div>
  );
}

export default DeepSpaceHud;
