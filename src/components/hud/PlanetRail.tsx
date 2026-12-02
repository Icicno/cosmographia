'use client';

import { useMemo, useState } from 'react';
import { getCelestialsByView } from '@/data/celestialCatalog';
import { CONSTELLATIONS, type ConstellationDef } from '@/data/constellations';
import { equatorialToCartesian, formatDEC, formatRA } from '@/lib/astro';
import { useCosmicStore } from '@/store/useCosmicStore';
import { prefetchBodyContents } from '@/lib/contentCache';
import type { CelestialBeaconState, CelestialNode, CosmicIndexItem } from '@/types/cosmic';

interface BodyIndexSummary {
  publicCount: number;
  privateOrDraftCount: number;
  beaconState: CelestialBeaconState;
}

function summarizeIndexByBody(
  items: readonly CosmicIndexItem[],
  isAdminAuthenticated: boolean
): Map<string, BodyIndexSummary> {
  const counts = new Map<string, { publicCount: number; privateOrDraftCount: number }>();

  for (const item of items) {
    const entry = counts.get(item.celestial_id) ?? {
      publicCount: 0,
      privateOrDraftCount: 0,
    };

    if (item.status === 'published' && item.visibility !== 'admin_only') {
      entry.publicCount += 1;
    } else {
      entry.privateOrDraftCount += 1;
    }

    counts.set(item.celestial_id, entry);
  }

  const summary = new Map<string, BodyIndexSummary>();
  for (const [celestialId, entry] of counts) {
    let beaconState: CelestialBeaconState = 'uncharted';
    if (entry.publicCount > 0) {
      beaconState = 'lit';
    } else if (isAdminAuthenticated && entry.privateOrDraftCount > 0) {
      beaconState = 'draft_only';
    }
    summary.set(celestialId, {
      ...entry,
      beaconState,
    });
  }

  return summary;
}

function isSatelliteOrArtificial(node: CelestialNode): boolean {
  return node.orbitalTier === 'satellite' || node.orbitalTier === 'artificial';
}

function findNearestConstellationId(raHours: number, decDeg: number): string | null {
  const [lx, ly, lz] = equatorialToCartesian(raHours, decDeg, 1);
  let bestId: string | null = null;
  let bestDot = -2;

  for (const c of CONSTELLATIONS) {
    const [cx, cy, cz] = equatorialToCartesian(c.center[0], c.center[1], 1);
    const dot = lx * cx + ly * cy + lz * cz;
    if (dot > bestDot) {
      bestDot = dot;
      bestId = c.id;
    }
  }

  return bestDot > 0.72 ? bestId : null;
}

function focusConstellationInDeepSpace(constellation: ConstellationDef): void {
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
}

/**
 * Left vertical quick-index rail:
 * - `solar`: 13 Solar System bodies
 * - `milky_way`: 10 Milky Way & Extragalactic wonders
 * - `deep_space`: 20 Classical Constellations (slew telescope smoothly to any J2000 constellation)
 */
export function PlanetRail() {
  const viewMode = useCosmicStore((state) => state.viewMode);
  const selectedBodyId = useCosmicStore((state) => state.selectedBodyId);
  const hoveredBodyId = useCosmicStore((state) => state.hoveredBodyId);
  const deepSpaceCursor = useCosmicStore((state) => state.deepSpaceCursor);
  const contentModeEnabled = useCosmicStore((state) => state.contentModeEnabled);
  const indexItems = useCosmicStore((state) => state.indexItems);
  const isAdminAuthenticated = useCosmicStore((state) => state.isAdminAuthenticated);
  const indexVersion = useCosmicStore((state) => state.indexVersion);
  const selectBody = useCosmicStore((state) => state.selectBody);
  const setHoveredBody = useCosmicStore((state) => state.setHoveredBody);

  const [hoveredConstellationId, setHoveredConstellationId] = useState<string | null>(null);

  const bodies = useMemo(() => getCelestialsByView(viewMode), [viewMode]);

  const indexSummary = useMemo(
    () => summarizeIndexByBody(indexItems, isAdminAuthenticated),
    [indexItems, isAdminAuthenticated]
  );

  const activeConstellationId = useMemo(
    () =>
      viewMode === 'deep_space'
        ? findNearestConstellationId(deepSpaceCursor.raHours, deepSpaceCursor.decDeg)
        : null,
    [viewMode, deepSpaceCursor.raHours, deepSpaceCursor.decDeg]
  );

  // Deep Space Observatory mode: index the 20 classical constellations instead of Milky Way wonders
  if (viewMode === 'deep_space') {
    return (
      <nav
        aria-label="星座快选索引"
        className="pointer-events-none flex flex-col items-start gap-1 select-none"
      >
        <div className="cosmos-glass pointer-events-auto flex max-h-[68vh] flex-col items-center gap-1 rounded-2xl border border-white/[0.11] bg-[rgba(10,11,16,0.8)] px-1.5 py-2 shadow-[0_12px_36px_rgba(0,0,0,0.55)] backdrop-blur-xl">
          <span className="mb-0.5 font-mono text-[8.5px] tracking-[0.18em] text-stone-400 uppercase">
            {CONSTELLATIONS.length}
          </span>
          <div className="h-px w-4 bg-white/10" />

          <ul className="mt-0.5 flex flex-col items-center gap-0.5 overflow-y-auto pr-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {CONSTELLATIONS.map((c) => {
              const isActive = activeConstellationId === c.id;
              const isHovered = hoveredConstellationId === c.id;
              const isGalacticCoreHost = c.id === 'Sgr';

              return (
                <li key={c.id} className="relative flex items-center">
                  <button
                    type="button"
                    onClick={() => focusConstellationInDeepSpace(c)}
                    onMouseEnter={() => setHoveredConstellationId(c.id)}
                    onMouseLeave={() => setHoveredConstellationId(null)}
                    onFocus={() => setHoveredConstellationId(c.id)}
                    onBlur={() => setHoveredConstellationId(null)}
                    aria-label={`转向${c.nameZh} (${c.nameEn})`}
                    aria-current={isActive ? 'true' : undefined}
                    className={`group relative flex h-6 w-9 items-center justify-center rounded-lg font-mono text-[9px] tracking-[0.06em] transition focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-amber-200/60 ${
                      isActive
                        ? 'bg-amber-200/15 text-amber-200'
                        : isGalacticCoreHost
                          ? 'text-amber-300/80 hover:bg-white/[0.06] hover:text-amber-200'
                          : 'text-stone-400 hover:bg-white/[0.06] hover:text-stone-100'
                    }`}
                  >
                    {isActive && (
                      <span
                        aria-hidden="true"
                        className="absolute left-0.5 h-3 w-0.5 rounded-full bg-amber-300"
                      />
                    )}
                    <span>{c.id.toUpperCase()}</span>

                    {/* Hover / focus tooltip showing Chinese/English constellation name & J2000 coords */}
                    <span
                      role="tooltip"
                      className={`pointer-events-none fixed left-16 z-30 ml-2 flex items-center gap-2 rounded-xl border border-white/[0.12] bg-[rgba(10,11,16,0.92)] px-2.5 py-1.5 whitespace-nowrap shadow-xl backdrop-blur-xl transition-all duration-150 ${
                        isHovered
                          ? 'translate-x-0 opacity-100'
                          : '-translate-x-1 opacity-0'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                          isGalacticCoreHost ? 'bg-amber-300' : 'bg-sky-200/80'
                        }`}
                      />
                      <span className="flex flex-col text-left">
                        <span className="flex items-baseline gap-1.5">
                          <span className="text-xs font-medium text-stone-100">
                            {c.nameZh}
                          </span>
                          <span className="font-mono text-[9.5px] tracking-[0.14em] text-stone-400 uppercase">
                            {c.nameEn}
                          </span>
                        </span>
                        <span className="font-mono text-[9.5px] text-stone-500">
                          RA {formatRA(c.center[0])} · DEC {formatDEC(c.center[1])}
                          {isGalacticCoreHost ? ' · 银河系中心方向' : ''}
                        </span>
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      </nav>
    );
  }

  if (bodies.length === 0) return null;

  return (
    <nav
      aria-label="天体快选轴"
      className="pointer-events-none flex flex-col items-start gap-1 select-none"
    >
      <div className="cosmos-glass pointer-events-auto flex flex-col items-center gap-1 rounded-sm px-1.5 py-2">
        <span className="mb-0.5 font-mono text-[9px] tracking-[0.2em] text-slate-500 uppercase">
          {bodies.length}
        </span>
        <div className="h-px w-3 bg-white/10" />

        <ul className="mt-0.5 flex flex-col items-center gap-0.5">
          {bodies.map((node) => {
            const info = indexSummary.get(node.id);
            const publicCount = info?.publicCount ?? 0;
            const privateOrDraftCount = info?.privateOrDraftCount ?? 0;
            const beaconState: CelestialBeaconState = info?.beaconState ?? 'uncharted';
            const isSelected = selectedBodyId === node.id;
            const isHovered = hoveredBodyId === node.id;
            const isSubBody = isSatelliteOrArtificial(node);
            const isComet = node.category === 'comet';

            const showUnchartedStyle =
              contentModeEnabled && beaconState === 'uncharted' && !isSelected;
            const showDraftStyle =
              contentModeEnabled && beaconState === 'draft_only' && !isSelected;
            const showLitDot =
              contentModeEnabled && beaconState === 'lit' && !isSelected;

            const statusLabel =
              beaconState === 'lit'
                ? `${publicCount} 篇记录`
                : beaconState === 'draft_only'
                  ? `草稿/私密 ${privateOrDraftCount}`
                  : '未探索';

            return (
              <li key={node.id} className="relative flex items-center">
                <button
                  type="button"
                  onClick={() => selectBody(node.id)}
                  onMouseEnter={() => {
                    setHoveredBody(node.id);
                    if (
                      contentModeEnabled &&
                      publicCount + privateOrDraftCount > 0
                    ) {
                      void prefetchBodyContents(
                        node.id,
                        indexVersion,
                        isAdminAuthenticated
                      );
                    }
                  }}
                  onMouseLeave={() => setHoveredBody(null)}
                  onFocus={() => {
                    setHoveredBody(node.id);
                    if (
                      contentModeEnabled &&
                      publicCount + privateOrDraftCount > 0
                    ) {
                      void prefetchBodyContents(
                        node.id,
                        indexVersion,
                        isAdminAuthenticated
                      );
                    }
                  }}
                  onBlur={() => setHoveredBody(null)}
                  aria-label={
                    contentModeEnabled
                      ? `${node.nameZh} (${node.nameEn}) · ${statusLabel}`
                      : `${node.nameZh} (${node.nameEn})`
                  }
                  aria-pressed={isSelected}
                  className={`group relative flex h-6 w-6 items-center justify-center rounded-sm transition focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-300/60 ${
                    isSelected
                      ? 'bg-white/10'
                      : 'hover:bg-white/5'
                  }`}
                >
                  {isSelected ? (
                    <span
                      aria-hidden="true"
                      className="absolute inset-0.5 rounded-full border border-sky-300/70"
                    />
                  ) : showDraftStyle ? (
                    <span
                      aria-hidden="true"
                      className="absolute inset-1 rounded-full border border-dashed border-amber-300/75"
                    />
                  ) : null}

                  <span
                    aria-hidden="true"
                    className={`block rounded-full transition-transform duration-200 ${
                      isSubBody ? 'h-1.5 w-1.5' : isComet ? 'h-2 w-2 rotate-45 rounded-[2px]' : 'h-2.5 w-2.5'
                    } ${
                      isSelected || isHovered ? 'scale-125' : 'group-hover:scale-125'
                    }`}
                    style={{
                      backgroundColor: showUnchartedStyle
                        ? 'transparent'
                        : node.themeColor,
                      border: showUnchartedStyle
                        ? `1.5px solid ${node.themeColor}`
                        : 'none',
                      opacity: showUnchartedStyle && !isHovered ? 0.5 : 1,
                      boxShadow:
                        !contentModeEnabled || beaconState === 'lit' || isSelected
                          ? `0 0 8px ${node.themeColor}99`
                          : 'none',
                    }}
                  />

                  {showLitDot ? (
                    <span
                      aria-hidden="true"
                      className="absolute top-0.5 right-0.5 h-1 w-1 rounded-full bg-amber-200/90"
                    />
                  ) : null}

                  <span
                    role="tooltip"
                    className={`cosmos-glass pointer-events-none absolute left-full z-30 ml-2.5 flex items-center gap-2 rounded-sm px-2.5 py-1 whitespace-nowrap transition-all duration-150 ${
                      isHovered
                        ? 'translate-x-0 opacity-100'
                        : '-translate-x-1 opacity-0'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ backgroundColor: node.themeColor }}
                    />
                    <span className="flex flex-col text-left">
                      <span className="flex items-baseline gap-1.5">
                        <span className="text-xs font-medium text-slate-100">
                          {node.nameZh}
                        </span>
                        <span className="font-mono text-[10px] tracking-[0.14em] text-slate-400 uppercase">
                          {node.nameEn}
                        </span>
                      </span>
                      {contentModeEnabled ? (
                        <span className="text-[10px] text-slate-400">
                          {node.subtitleZh}
                        </span>
                      ) : null}
                    </span>
                    {contentModeEnabled ? (
                      <span
                        className={`ml-1 rounded-sm px-1.5 py-0.5 font-mono text-[9px] ${
                          beaconState === 'lit'
                            ? 'bg-sky-400/15 text-sky-200'
                            : beaconState === 'draft_only'
                              ? 'bg-amber-400/15 text-amber-200'
                              : 'bg-white/5 text-slate-500'
                        }`}
                      >
                        {statusLabel}
                      </span>
                    ) : null}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </nav>
  );
}

export default PlanetRail;
