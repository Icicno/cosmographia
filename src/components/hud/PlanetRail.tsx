'use client';

import { useMemo } from 'react';
import { getCelestialsByView } from '@/data/celestialCatalog';
import { useCosmicStore } from '@/store/useCosmicStore';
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

export function PlanetRail() {
  const viewMode = useCosmicStore((state) => state.viewMode);
  const selectedBodyId = useCosmicStore((state) => state.selectedBodyId);
  const hoveredBodyId = useCosmicStore((state) => state.hoveredBodyId);
  const indexItems = useCosmicStore((state) => state.indexItems);
  const isAdminAuthenticated = useCosmicStore((state) => state.isAdminAuthenticated);
  const selectBody = useCosmicStore((state) => state.selectBody);
  const setHoveredBody = useCosmicStore((state) => state.setHoveredBody);

  const bodies = useMemo(() => getCelestialsByView(viewMode), [viewMode]);

  const indexSummary = useMemo(
    () => summarizeIndexByBody(indexItems, isAdminAuthenticated),
    [indexItems, isAdminAuthenticated]
  );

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
                  onMouseEnter={() => setHoveredBody(node.id)}
                  onMouseLeave={() => setHoveredBody(null)}
                  onFocus={() => setHoveredBody(node.id)}
                  onBlur={() => setHoveredBody(null)}
                  aria-label={`${node.nameZh} (${node.nameEn}) · ${statusLabel}`}
                  aria-pressed={isSelected}
                  className={`group relative flex h-6 w-6 items-center justify-center rounded-sm transition focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-300/60 ${
                    isSelected
                      ? 'bg-white/10'
                      : 'hover:bg-white/5'
                  }`}
                >
                  {/* Active or draft_only halo ring */}
                  {isSelected ? (
                    <span
                      aria-hidden="true"
                      className="absolute inset-0.5 rounded-full border border-sky-300/70"
                    />
                  ) : beaconState === 'draft_only' ? (
                    <span
                      aria-hidden="true"
                      className="absolute inset-1 rounded-full border border-dashed border-amber-300/75"
                    />
                  ) : null}

                  {/* Colored celestial dot */}
                  <span
                    aria-hidden="true"
                    className={`block rounded-full transition-transform duration-200 ${
                      isSubBody ? 'h-1.5 w-1.5' : isComet ? 'h-2 w-2 rotate-45 rounded-[2px]' : 'h-2.5 w-2.5'
                    } ${
                      isSelected || isHovered ? 'scale-125' : 'group-hover:scale-125'
                    }`}
                    style={{
                      backgroundColor:
                        beaconState === 'uncharted' && !isSelected
                          ? 'transparent'
                          : node.themeColor,
                      border:
                        beaconState === 'uncharted' && !isSelected
                          ? `1.5px solid ${node.themeColor}`
                          : 'none',
                      opacity: beaconState === 'uncharted' && !isSelected && !isHovered ? 0.5 : 1,
                      boxShadow:
                        beaconState === 'lit' || isSelected
                          ? `0 0 8px ${node.themeColor}aa`
                          : 'none',
                    }}
                  />

                  {/* Tiny lit count indicator dot for active/lit bodies */}
                  {beaconState === 'lit' && !isSelected ? (
                    <span
                      aria-hidden="true"
                      className="absolute top-0.5 right-0.5 h-1 w-1 rounded-full bg-amber-200/90"
                    />
                  ) : null}

                  {/* Hover / focus tooltip label */}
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
                      <span className="text-[10px] text-slate-400">
                        {node.subtitleZh}
                      </span>
                    </span>
                    <span
                      className={`ml-1 rounded-sm border px-1.5 py-0.5 font-mono text-[10px] ${
                        beaconState === 'lit'
                          ? 'border-sky-300/35 bg-sky-400/10 text-sky-200'
                          : beaconState === 'draft_only'
                            ? 'border-amber-200/35 bg-amber-300/10 text-amber-200'
                            : 'border-white/10 bg-white/5 text-slate-500'
                      }`}
                    >
                      {statusLabel}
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

export default PlanetRail;
