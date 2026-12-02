'use client';

import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Network, Plus, X } from 'lucide-react';
import { CELESTIAL_CATALOG, getCelestialById } from '@/data/celestialCatalog';
import { useCosmicStore } from '@/store/useCosmicStore';
import type { CelestialNode, CosmicIndexItem } from '@/types/cosmic';

export interface CelestialKnowledgeGraphProps {
  items: readonly CosmicIndexItem[];
  selectedBodyId: string | null;
  onToggleFilterBody: (celestialId: string | null) => void;
  onCreateForBody: (celestialId: string) => void;
}

interface GraphNode {
  body: CelestialNode;
  baseX: number;
  baseY: number;
  cluster: 'solar' | 'deep';
  totalCount: number;
  publishedCount: number;
  draftCount: number;
  privateCount: number;
  tags: string[];
  radius: number;
  phase: number;
  ampX: number;
  ampY: number;
}

interface GraphEdge {
  from: string;
  to: string;
  kind: 'orbital' | 'semantic';
  sharedTags?: string[];
}

const VIEW_W = 1040;
const VIEW_H = 330;

// Deterministic dual-cluster astronomical layout:
// Left cluster (x: 85..475): Solar System centered around Sun
// Right cluster (x: 565..965): Milky Way & Deep Space centered around Sgr A* / Milky Way
const NODE_ANCHORS: Readonly<Record<string, readonly [number, number]>> = {
  // Solar System (13)
  sun: [275, 165],
  mercury: [222, 134],
  venus: [324, 126],
  earth: [215, 206],
  moon: [164, 240],
  iss_station: [176, 174],
  mars: [338, 214],
  jupiter: [148, 108],
  saturn: [392, 92],
  uranus: [414, 176],
  neptune: [384, 260],
  halley_comet: [104, 190],
  hale_bopp: [284, 278],

  // Milky Way & Deep Space (10)
  sagittarius_a: [755, 165],
  milky_way: [690, 122],
  orion_nebula: [842, 114],
  carina_nebula: [824, 226],
  pleiades: [634, 208],
  pillars_of_creation: [730, 264],
  crab_pulsar: [918, 172],
  ring_nebula: [618, 86],
  helix_nebula: [566, 162],
  m87_blackhole: [956, 86],
};

const ORBITAL_EDGES: ReadonlyArray<readonly [string, string]> = [
  ['sun', 'mercury'],
  ['sun', 'venus'],
  ['sun', 'earth'],
  ['sun', 'mars'],
  ['sun', 'jupiter'],
  ['sun', 'saturn'],
  ['sun', 'uranus'],
  ['sun', 'neptune'],
  ['earth', 'moon'],
  ['earth', 'iss_station'],
  ['sun', 'halley_comet'],
  ['sun', 'hale_bopp'],
  // Galactic bridge between Solar System and Milky Way
  ['neptune', 'milky_way'],
  ['milky_way', 'sagittarius_a'],
  ['sagittarius_a', 'orion_nebula'],
  ['sagittarius_a', 'carina_nebula'],
  ['sagittarius_a', 'pleiades'],
  ['sagittarius_a', 'pillars_of_creation'],
  ['sagittarius_a', 'crab_pulsar'],
  ['milky_way', 'ring_nebula'],
  ['milky_way', 'helix_nebula'],
  ['orion_nebula', 'm87_blackhole'],
];

/**
 * Interactive dynamic celestial knowledge graph for Commander Console `CELESTIAL COVERAGE`.
 * - Click any node to filter the content ledger below (click again to reset)
 * - Hover/select displays live telemetry and a dedicated `+ 在此新建` quick action
 * - Renders subtle shared-tag semantic chords and gentle gravitational drift
 */
export function CelestialKnowledgeGraph({
  items,
  selectedBodyId,
  onToggleFilterBody,
  onCreateForBody,
}: CelestialKnowledgeGraphProps) {
  const reducedMotion = useCosmicStore((s) => s.reducedMotion);
  const [collapsed, setCollapsed] = useState(false);
  const [hoveredBodyId, setHoveredBodyId] = useState<string | null>(null);
  const [tickSec, setTickSec] = useState(0);

  // Subtle ~24fps breathing animation when expanded and motion is allowed
  useEffect(() => {
    if (collapsed || reducedMotion) return;
    let rafId = 0;
    let lastUpdate = 0;
    const step = (now: number) => {
      if (now - lastUpdate >= 42) {
        lastUpdate = now;
        setTickSec(now * 0.001);
      }
      rafId = window.requestAnimationFrame(step);
    };
    rafId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(rafId);
  }, [collapsed, reducedMotion]);

  const { nodes, edges, litCount } = useMemo(() => {
    const statsByBody = new Map<
      string,
      {
        total: number;
        published: number;
        draft: number;
        privateCount: number;
        tagSet: Set<string>;
      }
    >();

    for (const item of items) {
      const entry = statsByBody.get(item.celestial_id) ?? {
        total: 0,
        published: 0,
        draft: 0,
        privateCount: 0,
        tagSet: new Set<string>(),
      };
      entry.total += 1;
      if (item.status === 'published') entry.published += 1;
      else entry.draft += 1;
      if (item.visibility === 'admin_only') entry.privateCount += 1;
      for (const tag of item.tags) {
        entry.tagSet.add(tag.toLowerCase());
      }
      statsByBody.set(item.celestial_id, entry);
    }

    const graphNodes: GraphNode[] = CELESTIAL_CATALOG.map((body, idx) => {
      const anchor = NODE_ANCHORS[body.id] ?? [VIEW_W / 2, VIEW_H / 2];
      const st = statsByBody.get(body.id);
      const total = st?.total ?? 0;
      const isHub = body.id === 'sun' || body.id === 'sagittarius_a';
      const radius = isHub
        ? 11 + Math.min(total * 1.4, 6)
        : total > 0
          ? 6.5 + Math.min(Math.sqrt(total) * 2.8, 7)
          : 4.5;

      return {
        body,
        baseX: anchor[0],
        baseY: anchor[1],
        cluster: body.viewMode === 'solar' ? 'solar' : 'deep',
        totalCount: total,
        publishedCount: st?.published ?? 0,
        draftCount: st?.draft ?? 0,
        privateCount: st?.privateCount ?? 0,
        tags: st ? Array.from(st.tagSet).slice(0, 5) : [],
        radius,
        phase: idx * 0.77,
        ampX: isHub ? 1.4 : 3.2 + (idx % 3) * 0.8,
        ampY: isHub ? 1.2 : 2.6 + ((idx + 1) % 3) * 0.8,
      };
    });

    const graphEdges: GraphEdge[] = ORBITAL_EDGES.map(([from, to]) => ({
      from,
      to,
      kind: 'orbital',
    }));

    // Add semantic chords between populated bodies sharing tags (capped for crispness)
    const populated = graphNodes.filter((n) => n.tags.length > 0);
    for (let i = 0; i < populated.length; i += 1) {
      for (let j = i + 1; j < populated.length; j += 1) {
        const a = populated[i];
        const b = populated[j];
        const shared = a.tags.filter((t) => b.tags.includes(t));
        if (shared.length > 0) {
          graphEdges.push({
            from: a.body.id,
            to: b.body.id,
            kind: 'semantic',
            sharedTags: shared.slice(0, 2),
          });
        }
      }
    }

    const litCount = graphNodes.filter((n) => n.totalCount > 0).length;
    return { nodes: graphNodes, edges: graphEdges, litCount };
  }, [items]);

  const nodePositions = useMemo(() => {
    const map = new Map<string, { x: number; y: number; node: GraphNode }>();
    for (const n of nodes) {
      const dx = reducedMotion ? 0 : Math.sin(tickSec * 0.65 + n.phase) * n.ampX;
      const dy = reducedMotion ? 0 : Math.cos(tickSec * 0.52 + n.phase * 1.3) * n.ampY;
      map.set(n.body.id, {
        x: n.baseX + dx,
        y: n.baseY + dy,
        node: n,
      });
    }
    return map;
  }, [nodes, reducedMotion, tickSec]);

  const activeBodyId = hoveredBodyId ?? selectedBodyId;
  const activeNode = activeBodyId ? nodePositions.get(activeBodyId)?.node ?? null : null;
  const selectedBodyMeta = selectedBodyId ? getCelestialById(selectedBodyId) : null;

  const connectedBodyIds = useMemo(() => {
    if (!activeBodyId) return new Set<string>();
    const set = new Set<string>([activeBodyId]);
    for (const e of edges) {
      if (e.from === activeBodyId) set.add(e.to);
      if (e.to === activeBodyId) set.add(e.from);
    }
    return set;
  }, [activeBodyId, edges]);

  return (
    <section
      aria-label="CELESTIAL COVERAGE 宇宙知识图谱"
      data-testid="celestial-knowledge-graph"
      className="relative overflow-hidden rounded-2xl bg-[rgba(8,12,24,0.36)] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] backdrop-blur-md"
    >
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3">
        <div className="flex items-center gap-2.5">
          <Network className="h-3.5 w-3.5 text-amber-200/85" />
          <h2 className="font-mono text-[11px] uppercase tracking-[0.2em] text-slate-200">
            CELESTIAL COVERAGE · 宇宙知识图谱
          </h2>
          <span className="rounded-full bg-white/[0.05] px-2.5 py-0.5 font-mono text-[10px] text-slate-400">
            {litCount}/{CELESTIAL_CATALOG.length} 已点亮
          </span>
          {selectedBodyMeta ? (
            <button
              type="button"
              onClick={() => onToggleFilterBody(null)}
              className="inline-flex items-center gap-1 rounded-full bg-amber-200/14 px-2.5 py-0.5 font-mono text-[10px] text-amber-100 transition-colors hover:bg-amber-200/24"
            >
              <span>筛选：{selectedBodyMeta.nameZh}</span>
              <X className="h-2.5 w-2.5" />
            </button>
          ) : null}
        </div>

        <div className="flex items-center gap-2">
          <span className="hidden font-mono text-[10px] text-slate-500 md:inline">
            点击天体筛选下方账簿 · 节点浮卡可一键新建
          </span>
          <button
            type="button"
            onClick={() => setCollapsed((prev) => !prev)}
            aria-expanded={!collapsed}
            className="inline-flex items-center gap-1 rounded-full bg-white/[0.04] px-2.5 py-1 font-mono text-[10px] uppercase tracking-wider text-slate-300 transition-colors hover:bg-white/[0.09] hover:text-white"
          >
            {collapsed ? (
              <>
                <ChevronDown className="h-3 w-3" />
                <span>展开图谱</span>
              </>
            ) : (
              <>
                <ChevronUp className="h-3 w-3" />
                <span>收起</span>
              </>
            )}
          </button>
        </div>
      </div>

      {!collapsed && (
        <>
          {/* Interactive Dynamic Knowledge Graph Canvas */}
          <div className="relative h-[270px] w-full sm:h-[310px]">
            <svg
              viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
              className="h-full w-full select-none"
              role="img"
              aria-label="23 颗天体内容覆盖知识图谱"
            >
              <defs>
                <radialGradient id="kg-solar-halo" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="#F59E0B" stopOpacity="0.12" />
                  <stop offset="65%" stopColor="#38BDF8" stopOpacity="0.03" />
                  <stop offset="100%" stopColor="#050811" stopOpacity="0" />
                </radialGradient>
                <radialGradient id="kg-galaxy-halo" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="#818CF8" stopOpacity="0.14" />
                  <stop offset="60%" stopColor="#F59E0B" stopOpacity="0.04" />
                  <stop offset="100%" stopColor="#050811" stopOpacity="0" />
                </radialGradient>
              </defs>

              {/* Cluster Ambience Halos */}
              <ellipse cx={275} cy={165} rx={215} ry={138} fill="url(#kg-solar-halo)" />
              <ellipse cx={765} cy={165} rx={235} ry={142} fill="url(#kg-galaxy-halo)" />

              {/* Subtle Sector Labels */}
              <text
                x={26}
                y={26}
                className="fill-amber-200/45 font-mono text-[9.5px] tracking-[0.22em]"
              >
                SOLAR SECTOR // 太阳系星域
              </text>
              <text
                x={VIEW_W - 26}
                y={26}
                textAnchor="end"
                className="fill-sky-200/45 font-mono text-[9.5px] tracking-[0.22em]"
              >
                GALACTIC &amp; DEEP SPACE // 银河深空星域
              </text>

              {/* Concentric Orbital Reference Rings */}
              <ellipse
                cx={275}
                cy={165}
                rx={122}
                ry={84}
                fill="none"
                stroke="rgba(148,163,184,0.08)"
                strokeDasharray="3 6"
              />
              <ellipse
                cx={755}
                cy={165}
                rx={142}
                ry={96}
                fill="none"
                stroke="rgba(148,163,184,0.08)"
                strokeDasharray="3 6"
              />

              {/* Orbital & Shared-Tag Semantic Chords */}
              <g pointerEvents="none">
                {edges.map((edge, idx) => {
                  const p1 = nodePositions.get(edge.from);
                  const p2 = nodePositions.get(edge.to);
                  if (!p1 || !p2) return null;

                  const isDirect =
                    activeBodyId !== null &&
                    (edge.from === activeBodyId || edge.to === activeBodyId);
                  const isDimmed = activeBodyId !== null && !isDirect;

                  if (edge.kind === 'semantic') {
                    // Curved quadratic chord for shared-tag knowledge links
                    const mx = (p1.x + p2.x) * 0.5;
                    const my = (p1.y + p2.y) * 0.5 - 24;
                    return (
                      <path
                        key={`sem-${idx}`}
                        d={`M ${p1.x.toFixed(1)} ${p1.y.toFixed(1)} Q ${mx.toFixed(1)} ${my.toFixed(1)} ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`}
                        fill="none"
                        stroke={
                          isDirect
                            ? 'rgba(253, 230, 138, 0.58)'
                            : 'rgba(125, 211, 252, 0.16)'
                        }
                        strokeWidth={isDirect ? 1.35 : 0.85}
                        strokeDasharray="4 4"
                        opacity={isDimmed ? 0.15 : 1}
                      />
                    );
                  }

                  return (
                    <line
                      key={`orb-${idx}`}
                      x1={p1.x}
                      y1={p1.y}
                      x2={p2.x}
                      y2={p2.y}
                      stroke={
                        isDirect
                          ? 'rgba(186, 230, 253, 0.45)'
                          : 'rgba(148, 163, 184, 0.14)'
                      }
                      strokeWidth={isDirect ? 1.15 : 0.75}
                      opacity={isDimmed ? 0.25 : 1}
                    />
                  );
                })}
              </g>

              {/* Celestial Nodes */}
              <g>
                {nodes.map((node) => {
                  const pos = nodePositions.get(node.body.id);
                  if (!pos) return null;
                  const { x, y } = pos;
                  const isSelected = selectedBodyId === node.body.id;
                  const isHovered = hoveredBodyId === node.body.id;
                  const isPopulated = node.totalCount > 0;
                  const isConnected = connectedBodyIds.has(node.body.id);
                  const isDimmed = activeBodyId !== null && !isConnected;

                  return (
                    <g
                      key={node.body.id}
                      role="button"
                      tabIndex={0}
                      aria-label={`${node.body.nameZh} (${node.totalCount} 条记录) — 点击筛选`}
                      aria-pressed={isSelected}
                      onClick={() =>
                        onToggleFilterBody(isSelected ? null : node.body.id)
                      }
                      onMouseEnter={() => setHoveredBodyId(node.body.id)}
                      onMouseLeave={() => setHoveredBodyId(null)}
                      onFocus={() => setHoveredBodyId(node.body.id)}
                      onBlur={() => setHoveredBodyId(null)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onToggleFilterBody(isSelected ? null : node.body.id);
                        }
                      }}
                      className="cursor-pointer outline-none"
                      opacity={isDimmed ? 0.34 : 1}
                    >
                      {/* Generous hit target */}
                      <circle cx={x} cy={y} r={18} fill="transparent" />

                      {/* Selection / Hover Reticle */}
                      {isSelected || isHovered ? (
                        <circle
                          cx={x}
                          cy={y}
                          r={node.radius + 6}
                          fill="none"
                          stroke={isSelected ? '#FDE68A' : '#7DD3FC'}
                          strokeWidth={1.2}
                          strokeDasharray="3 3"
                        />
                      ) : null}

                      {/* Ambient Glow Halo for Populated Nodes */}
                      {isPopulated ? (
                        <circle
                          cx={x}
                          cy={y}
                          r={node.radius + 5}
                          fill={node.body.themeColor}
                          opacity={isSelected || isHovered ? 0.34 : 0.18}
                        />
                      ) : null}

                      {/* Node Core */}
                      <circle
                        cx={x}
                        cy={y}
                        r={node.radius}
                        fill={
                          isPopulated
                            ? node.body.themeColor
                            : 'rgba(8, 12, 22, 0.92)'
                        }
                        stroke={
                          isSelected
                            ? '#FEF3C7'
                            : isHovered
                              ? '#E0F2FE'
                              : node.body.themeColor
                        }
                        strokeWidth={isSelected ? 1.8 : isPopulated ? 1.2 : 1.15}
                      />

                      {/* Record Count Badge inside/next to Populated Node */}
                      {isPopulated && (
                        <text
                          x={x + node.radius + 4}
                          y={y - node.radius + 2}
                          className="pointer-events-none fill-amber-200 font-mono text-[9px] font-semibold"
                        >
                          {node.totalCount}
                        </text>
                      )}

                      {/* Celestial Label */}
                      <text
                        x={x}
                        y={y + node.radius + 13}
                        textAnchor="middle"
                        className={`pointer-events-none transition-colors ${
                          isSelected || isHovered
                            ? 'fill-amber-100 text-[10.5px] font-medium'
                            : isPopulated
                              ? 'fill-slate-200 text-[9.5px]'
                              : 'fill-slate-500 text-[9px]'
                        }`}
                      >
                        {node.body.nameZh}
                      </text>
                    </g>
                  );
                })}
              </g>
            </svg>
          </div>

          {/* Bottom Interactive Telemetry & Quick-Create Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 bg-[rgba(5,8,16,0.34)] px-5 py-2.5 text-xs">
            {activeNode ? (
              <>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="inline-flex items-center gap-2 font-medium text-slate-100">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{
                        backgroundColor: activeNode.body.themeColor,
                        boxShadow: `0 0 8px ${activeNode.body.themeColor}`,
                      }}
                    />
                    {activeNode.body.nameZh}
                    <span className="font-mono text-[10px] uppercase tracking-wider text-slate-400">
                      {activeNode.body.nameEn}
                    </span>
                  </span>
                  <span className="font-mono text-[10px] text-slate-400">
                    共 {activeNode.totalCount} 条 · 已发布 {activeNode.publishedCount} · 草稿{' '}
                    {activeNode.draftCount}
                    {activeNode.privateCount > 0 ? ` · 私密 ${activeNode.privateCount}` : ''}
                  </span>
                  {activeNode.tags.length > 0 && (
                    <span className="hidden font-mono text-[10px] text-sky-300/75 lg:inline">
                      {activeNode.tags.map((t) => `#${t}`).join(' ')}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      onToggleFilterBody(
                        selectedBodyId === activeNode.body.id ? null : activeNode.body.id
                      )
                    }
                    className="rounded-full bg-white/[0.06] px-3 py-1 font-mono text-[10px] text-slate-200 transition-colors hover:bg-white/[0.12] hover:text-white"
                  >
                    {selectedBodyId === activeNode.body.id ? '取消筛选' : '仅看此天体'}
                  </button>
                  <button
                    type="button"
                    data-testid="kg-create-for-body"
                    onClick={() => onCreateForBody(activeNode.body.id)}
                    className="inline-flex items-center gap-1 rounded-full bg-amber-200/15 px-3 py-1 font-mono text-[10px] text-amber-100 transition-colors hover:bg-amber-200/26"
                  >
                    <Plus className="h-3 w-3" />
                    <span>在此新建</span>
                  </button>
                </div>
              </>
            ) : (
              <>
                <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-slate-500">
                  HOVER OR CLICK ANY CELESTIAL NODE TO INSPECT CHORDS &amp; FILTER LEDGER
                </span>
                <div className="flex items-center gap-3 font-mono text-[10px] text-slate-500">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-amber-300/90" />
                    已挂载内容
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full border border-slate-400/70" />
                    待挂载
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-px w-4 border-t border-dashed border-sky-300/60" />
                    标签星弦
                  </span>
                </div>
              </>
            )}
          </div>
        </>
      )}
    </section>
  );
}

export default CelestialKnowledgeGraph;
