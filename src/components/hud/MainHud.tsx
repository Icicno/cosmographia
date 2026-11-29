'use client';

import { Compass, Info, Pause, Play, Terminal } from 'lucide-react';
import { useCosmicStore } from '@/store/useCosmicStore';
import { AstronomicalVoices } from './AstronomicalVoices';
import { CreditsModal } from './CreditsModal';
import { PlanetRail } from './PlanetRail';
import { ViewSwitcher } from './ViewSwitcher';

/**
 * Primary desktop 3D observatory HUD overlay.
 * Zero required props — reads all state and actions directly from `useCosmicStore`.
 * Outer container is strictly `pointer-events-none`; only interactive controls opt into `pointer-events-auto`.
 */
export function MainHud() {
  const hasLaunched = useCosmicStore((state) => state.hasLaunched);
  const viewMode = useCosmicStore((state) => state.viewMode);
  const starMapOpen = useCosmicStore((state) => state.starMapOpen);
  const isTimePaused = useCosmicStore((state) => state.isTimePaused);
  const isAdminAuthenticated = useCosmicStore((state) => state.isAdminAuthenticated);
  const reducedMotion = useCosmicStore((state) => state.reducedMotion);

  const setStarMapOpen = useCosmicStore((state) => state.setStarMapOpen);
  const setCreditsOpen = useCosmicStore((state) => state.setCreditsOpen);
  const setTimePaused = useCosmicStore((state) => state.setTimePaused);
  const setAdminConsoleOpen = useCosmicStore((state) => state.setAdminConsoleOpen);

  if (!hasLaunched) {
    return null;
  }

  return (
    <>
      <div
        aria-label="Cosmographia 主界面仪表盘"
        className={`pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-4 sm:p-6 ${
          reducedMotion ? '' : 'transition-opacity duration-700'
        }`}
      >
      {/* Top row: Brand & Quotes (left) | View Switcher (center) | Instrument Actions (right) */}
      <div className="pointer-events-none relative flex items-start justify-between gap-4">
        {/* Top-left: Brand & rotating astronomical quotes */}
        <div className="pointer-events-none shrink-0">
          <AstronomicalVoices />
        </div>

        {/* Top-center: 3-segment cosmic scale switcher */}
        <div className="pointer-events-none absolute top-0 left-1/2 hidden -translate-x-1/2 lg:block">
          <ViewSwitcher />
        </div>

        {/* Top-right: StarMap trigger & observatory controls */}
        <div className="pointer-events-auto flex items-center gap-2">
          {viewMode === 'solar' ? (
            <button
              type="button"
              onClick={() => setTimePaused(!isTimePaused)}
              aria-label={isTimePaused ? '恢复轨道运行' : '暂停轨道运行'}
              title={isTimePaused ? '恢复轨道运行' : '暂停轨道运行'}
              className="cosmos-glass flex h-9 w-9 items-center justify-center rounded-sm text-slate-300 transition hover:border-sky-300/40 hover:text-slate-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-300/60"
            >
              {isTimePaused ? (
                <Play className="h-3.5 w-3.5" />
              ) : (
                <Pause className="h-3.5 w-3.5" />
              )}
            </button>
          ) : null}

          {isAdminAuthenticated ? (
            <button
              type="button"
              onClick={() => setAdminConsoleOpen(true)}
              aria-label="打开指挥官控制台"
              title="COSMOGRAPHIA // COMMANDER CONSOLE"
              className="cosmos-glass flex h-9 items-center gap-1.5 rounded-sm border-amber-200/35 px-2.5 font-mono text-[11px] tracking-[0.16em] text-amber-200 uppercase transition hover:bg-amber-200/10 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-amber-200/60"
            >
              <Terminal className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">CMD</span>
            </button>
          ) : null}

          <button
            type="button"
            onClick={() => setStarMapOpen(!starMapOpen)}
            aria-label="打开星图与全站检索"
            aria-expanded={starMapOpen}
            title="星图检索 (M / ⌘K)"
            className={`cosmos-glass flex h-9 items-center gap-2 rounded-sm px-3 text-xs transition focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-300/60 ${
              starMapOpen
                ? 'border-sky-300/40 bg-sky-400/15 text-sky-100'
                : 'text-slate-200 hover:border-sky-300/40 hover:text-white'
            }`}
          >
            <Compass className="h-4 w-4 text-sky-300/90" />
            <span className="hidden font-medium tracking-wide sm:inline">星图</span>
            <kbd className="hidden rounded-sm border border-white/15 bg-white/5 px-1 py-0.5 font-mono text-[10px] leading-none text-slate-400 md:inline">
              M
            </kbd>
          </button>
        </div>
      </div>

      {/* Compact responsive ViewSwitcher for narrower viewports */}
      <div className="pointer-events-none mt-2 flex justify-center lg:hidden">
        <ViewSwitcher />
      </div>

      {/* Middle-left: Planet quick-select rail */}
      <div className="pointer-events-none fixed top-1/2 left-4 z-20 -translate-y-1/2 sm:left-6">
        <PlanetRail />
      </div>

        {/* Bottom row: Credits trigger (bottom-right) */}
        <div className="pointer-events-none flex items-end justify-end">
          <button
            type="button"
            onClick={() => setCreditsOpen(true)}
            aria-label="查看天文素材与数据致谢"
            className="cosmos-glass pointer-events-auto inline-flex items-center gap-1.5 rounded-sm px-2.5 py-1.5 font-mono text-[10px] tracking-[0.2em] text-slate-400 uppercase transition hover:border-white/25 hover:text-slate-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-300/60"
          >
            <Info className="h-3 w-3 text-slate-400" />
            <span>Credits</span>
          </button>
        </div>
      </div>

      {/* Credits attribution modal rendered outside HUD z-20 stacking context */}
      <CreditsModal />
    </>
  );
}

export default MainHud;
