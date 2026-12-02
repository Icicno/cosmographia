'use client';

import { create } from 'zustand';
import { getCelestialById } from '@/data/celestialCatalog';
import type {
  ContentType,
  CosmicIndexItem,
  DeepSpaceCursor,
  DeepSpaceLayers,
  PendingFlyTo,
  PerformanceTier,
  TransitionState,
  ViewMode,
} from '@/types/cosmic';

/**
 * Global Zustand 5 state slices for Cosmographia.
 * Locked in Phase 0. Inside R3F `useFrame`, always read via `useCosmicStore.getState()`
 * to avoid React re-renders during the render loop.
 */

export interface CosmicState {
  // --- Navigation & Scene Slice ---
  viewMode: ViewMode;
  hasLaunched: boolean;
  isLaunching: boolean;
  transitionState: TransitionState;
  pendingFlyTo: PendingFlyTo | null;
  /** Elapsed simulation days for deterministic orbital positions in `orbits.ts`. */
  simulationTime: number;
  isTimePaused: boolean;
  /** Simulated days per real second. */
  timeScale: number;

  // --- Selection & Reading Drawer Slice ---
  selectedBodyId: string | null;
  hoveredBodyId: string | null;
  activePostSlug: string | null;
  drawerOpen: boolean;
  drawerExpanded: boolean;
  drawerTempHidden: boolean;
  activeContentTab: ContentType | null;

  // --- Deep Space HUD Slice ---
  deepSpaceLayers: DeepSpaceLayers;
  deepSpaceCursor: DeepSpaceCursor;

  // --- Modals & Commander Console Slice ---
  /** Whether personal content / archive display mode (`v v`) is active. Defaults to pure astronomy mode (`false`). */
  contentModeEnabled: boolean;
  starMapOpen: boolean;
  creditsOpen: boolean;
  adminAuthModalOpen: boolean;
  adminConsoleOpen: boolean;
  isAdminAuthenticated: boolean;
  editingContentId: string | null;
  preselectedBodyForCreate: string | null;

  // --- Content Index Slice ---
  indexItems: CosmicIndexItem[];
  indexLoaded: boolean;
  indexLoading: boolean;
  indexError: string | null;
  indexVersion: number;

  // --- Capability & Accessibility Slice ---
  performanceTier: PerformanceTier;
  webglContextLost: boolean;
  reducedMotion: boolean;

  // --- Actions ---
  setViewMode: (mode: ViewMode) => void;
  requestViewTransition: (target: PendingFlyTo) => void;
  setTransitionState: (state: TransitionState) => void;
  completeViewTransition: () => void;
  setHasLaunched: (launched: boolean) => void;
  setIsLaunching: (launching: boolean) => void;
  advanceSimulationTime: (deltaDays: number) => void;
  setSimulationTime: (days: number) => void;
  setTimePaused: (paused: boolean) => void;
  setTimeScale: (scale: number) => void;

  selectBody: (celestialId: string | null, postSlug?: string | null) => void;
  setHoveredBody: (celestialId: string | null) => void;
  openPost: (slug: string | null) => void;
  closeDrawer: () => void;
  toggleDrawerExpanded: () => void;
  setDrawerTempHidden: (hidden: boolean) => void;
  setActiveContentTab: (tab: ContentType | null) => void;

  toggleDeepSpaceLayer: (layer: keyof DeepSpaceLayers) => void;
  setDeepSpaceCursor: (cursor: Partial<DeepSpaceCursor>) => void;

  setContentModeEnabled: (enabled: boolean) => void;
  toggleContentMode: () => void;
  setStarMapOpen: (open: boolean) => void;
  setCreditsOpen: (open: boolean) => void;
  setAdminAuthModalOpen: (open: boolean) => void;
  setAdminConsoleOpen: (open: boolean) => void;
  setAdminAuthenticated: (authenticated: boolean) => void;
  setEditingContentId: (id: string | null) => void;
  openAdminCreateForBody: (celestialId: string) => void;

  setIndexItems: (items: CosmicIndexItem[]) => void;
  refreshIndex: () => Promise<void>;

  setPerformanceTier: (tier: PerformanceTier) => void;
  setWebglContextLost: (lost: boolean) => void;
  setReducedMotion: (reduced: boolean) => void;
}

export const useCosmicStore = create<CosmicState>((set, get) => ({
  // Initial navigation & scene state
  viewMode: 'solar',
  hasLaunched: false,
  isLaunching: false,
  transitionState: 'idle',
  pendingFlyTo: null,
  simulationTime: 0,
  isTimePaused: false,
  timeScale: 12,

  // Initial selection & drawer state
  selectedBodyId: null,
  hoveredBodyId: null,
  activePostSlug: null,
  drawerOpen: false,
  drawerExpanded: false,
  drawerTempHidden: false,
  activeContentTab: null,

  // Initial deep space HUD state
  deepSpaceLayers: {
    constellationArt: true,
    constellationLines: true,
    deepSkyMarkers: true,
    onlyRecorded: false,
  },
  deepSpaceCursor: {
    raHours: 17.7611,
    decDeg: -29.0078,
    fovDeg: 60,
    limitingMag: 6.5,
  },

  // Initial modals & admin state
  contentModeEnabled: false,
  starMapOpen: false,
  creditsOpen: false,
  adminAuthModalOpen: false,
  adminConsoleOpen: false,
  isAdminAuthenticated: false,
  editingContentId: null,
  preselectedBodyForCreate: null,

  // Initial index state
  indexItems: [],
  indexLoaded: false,
  indexLoading: false,
  indexError: null,
  indexVersion: 0,

  // Initial capability state
  performanceTier: 'high',
  webglContextLost: false,
  reducedMotion: false,

  // --- Actions ---
  setViewMode: (mode) => set({ viewMode: mode }),

  requestViewTransition: (target) => {
    const currentView = get().viewMode;
    if (currentView === target.viewMode) {
      set({
        pendingFlyTo: null,
        transitionState: 'idle',
        selectedBodyId: target.celestialId,
        activePostSlug: target.postSlug ?? null,
        drawerOpen: target.celestialId !== null,
        drawerTempHidden: false,
      });
      return;
    }

    set({
      pendingFlyTo: target,
      transitionState: 'warping_out',
      starMapOpen: false,
      drawerTempHidden: false,
    });
  },

  setTransitionState: (transitionState) => set({ transitionState }),

  completeViewTransition: () => {
    const pending = get().pendingFlyTo;
    if (!pending) {
      set({ transitionState: 'idle' });
      return;
    }

    set({
      viewMode: pending.viewMode,
      selectedBodyId: pending.celestialId,
      activePostSlug: pending.postSlug ?? null,
      drawerOpen: pending.celestialId !== null,
      drawerTempHidden: false,
      pendingFlyTo: null,
      transitionState: 'idle',
    });
  },

  setHasLaunched: (hasLaunched) => set({ hasLaunched }),
  setIsLaunching: (isLaunching) => set({ isLaunching }),

  advanceSimulationTime: (deltaDays) =>
    set((state) => ({
      simulationTime: state.isTimePaused
        ? state.simulationTime
        : state.simulationTime + deltaDays,
    })),

  setSimulationTime: (simulationTime) => set({ simulationTime }),
  setTimePaused: (isTimePaused) => set({ isTimePaused }),
  setTimeScale: (timeScale) => set({ timeScale }),

  selectBody: (celestialId, postSlug = null) => {
    if (!celestialId) {
      set({
        selectedBodyId: null,
        activePostSlug: null,
        drawerOpen: false,
        drawerTempHidden: false,
        activeContentTab: null,
      });
      return;
    }

    const body = getCelestialById(celestialId);
    const currentView = get().viewMode;

    if (
      body &&
      body.viewMode !== currentView &&
      !(body.secondaryViews?.includes(currentView) ?? false)
    ) {
      get().requestViewTransition({
        viewMode: body.viewMode,
        celestialId: body.id,
        postSlug,
      });
      return;
    }

    set({
      selectedBodyId: celestialId,
      activePostSlug: postSlug,
      drawerOpen: true,
      drawerTempHidden: false,
      activeContentTab: body?.defaultType ?? null,
    });
  },

  setHoveredBody: (hoveredBodyId) => set({ hoveredBodyId }),

  openPost: (activePostSlug) =>
    set((state) => ({
      activePostSlug,
      drawerOpen: activePostSlug !== null ? true : state.drawerOpen,
      drawerTempHidden: false,
    })),

  closeDrawer: () =>
    set({
      drawerOpen: false,
      drawerTempHidden: false,
      selectedBodyId: null,
      activePostSlug: null,
      activeContentTab: null,
    }),

  toggleDrawerExpanded: () =>
    set((state) => ({ drawerExpanded: !state.drawerExpanded })),

  setDrawerTempHidden: (drawerTempHidden) => set({ drawerTempHidden }),

  setActiveContentTab: (activeContentTab) => set({ activeContentTab }),

  toggleDeepSpaceLayer: (layer) =>
    set((state) => ({
      deepSpaceLayers: {
        ...state.deepSpaceLayers,
        [layer]: !state.deepSpaceLayers[layer],
      },
    })),

  setDeepSpaceCursor: (cursor) =>
    set((state) => ({
      deepSpaceCursor: {
        ...state.deepSpaceCursor,
        ...cursor,
      },
    })),

  setContentModeEnabled: (contentModeEnabled) =>
    set((state) => ({
      contentModeEnabled,
      activePostSlug: contentModeEnabled ? state.activePostSlug : null,
    })),
  toggleContentMode: () =>
    set((state) => {
      const next = !state.contentModeEnabled;
      return {
        contentModeEnabled: next,
        activePostSlug: next ? state.activePostSlug : null,
      };
    }),
  setStarMapOpen: (starMapOpen) => set({ starMapOpen }),
  setCreditsOpen: (creditsOpen) => set({ creditsOpen }),
  setAdminAuthModalOpen: (adminAuthModalOpen) => set({ adminAuthModalOpen }),
  setAdminConsoleOpen: (adminConsoleOpen) => set({ adminConsoleOpen }),
  setAdminAuthenticated: (isAdminAuthenticated) => set({ isAdminAuthenticated }),
  setEditingContentId: (editingContentId) => set({ editingContentId }),

  openAdminCreateForBody: (celestialId) =>
    set({
      preselectedBodyForCreate: celestialId,
      editingContentId: null,
      adminConsoleOpen: true,
    }),

  setIndexItems: (indexItems) =>
    set((state) => ({
      indexItems,
      indexLoaded: true,
      indexLoading: false,
      indexError: null,
      indexVersion: state.indexVersion + 1,
    })),

  refreshIndex: async () => {
    const { isAdminAuthenticated } = get();
    const endpoint = isAdminAuthenticated ? '/api/admin/index' : '/api/index';
    set({ indexLoading: true, indexError: null });

    try {
      const response = await fetch(endpoint, {
        cache: isAdminAuthenticated ? 'no-store' : 'default',
      });

      if (!response.ok) {
        throw new Error(`Failed to fetch index (${response.status})`);
      }

      const payload = (await response.json()) as
        | CosmicIndexItem[]
        | { items?: CosmicIndexItem[] };
      const items = Array.isArray(payload) ? payload : (payload.items ?? []);

      set((state) => ({
        indexItems: items,
        indexLoaded: true,
        indexLoading: false,
        indexError: null,
        indexVersion: state.indexVersion + 1,
      }));
    } catch (error) {
      set({
        indexLoading: false,
        indexError: error instanceof Error ? error.message : 'Unknown index error',
      });
    }
  },

  setPerformanceTier: (performanceTier) => set({ performanceTier }),
  setWebglContextLost: (webglContextLost) => set({ webglContextLost }),
  setReducedMotion: (reducedMotion) => set({ reducedMotion }),
}));
