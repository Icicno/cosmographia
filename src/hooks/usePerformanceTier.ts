'use client';

import { useEffect, useMemo } from 'react';
import { useCosmicStore } from '@/store/useCosmicStore';
import type { PerformanceTier } from '@/types/cosmic';

/**
 * Hardware/viewport performance tier & particle budget hook.
 * Phase 0 stub — Worker 4C extends GPU tier probing and memory auditing in Phase 4.
 */

export interface ParticleBudget {
  milkyWay: number;
  asteroidBelt: number;
  kuiperBelt: number;
}

export interface PerformanceProfile {
  tier: PerformanceTier;
  particleBudget: ParticleBudget;
  enablePostProcessing: boolean;
  dpr: [number, number];
  reducedMotion: boolean;
}

const PARTICLE_BUDGETS: Readonly<Record<PerformanceTier, ParticleBudget>> = {
  high: {
    milkyWay: 100_000,
    asteroidBelt: 4_000,
    kuiperBelt: 3_000,
  },
  medium: {
    milkyWay: 50_000,
    asteroidBelt: 2_000,
    kuiperBelt: 1_500,
  },
  low: {
    milkyWay: 20_000,
    asteroidBelt: 800,
    kuiperBelt: 600,
  },
};

export function getParticleBudget(tier: PerformanceTier): ParticleBudget {
  return PARTICLE_BUDGETS[tier];
}

export function usePerformanceTier(): PerformanceProfile {
  const tier = useCosmicStore((state) => state.performanceTier);
  const reducedMotion = useCosmicStore((state) => state.reducedMotion);
  const setPerformanceTier = useCosmicStore((state) => state.setPerformanceTier);
  const setReducedMotion = useCosmicStore((state) => state.setReducedMotion);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReducedMotion(motionQuery.matches);

    const onMotionChange = (event: MediaQueryListEvent) => {
      setReducedMotion(event.matches);
    };
    motionQuery.addEventListener('change', onMotionChange);

    // Lightweight baseline tier heuristic for Phase 0–3; refined by Worker 4C
    const cores = navigator.hardwareConcurrency ?? 4;
    if (cores <= 2) {
      setPerformanceTier('low');
    } else if (cores <= 4) {
      setPerformanceTier('medium');
    } else {
      setPerformanceTier('high');
    }

    return () => {
      motionQuery.removeEventListener('change', onMotionChange);
    };
  }, [setPerformanceTier, setReducedMotion]);

  return useMemo<PerformanceProfile>(() => {
    const dpr: [number, number] =
      tier === 'high' ? [1, 2] : tier === 'medium' ? [1, 1.5] : [1, 1];

    return {
      tier,
      particleBudget: PARTICLE_BUDGETS[tier],
      enablePostProcessing: tier !== 'low',
      dpr,
      reducedMotion,
    };
  }, [tier, reducedMotion]);
}
