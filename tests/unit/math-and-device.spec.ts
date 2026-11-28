import { describe, it, expect, afterEach } from 'vitest';
import {
  auToSceneDistance,
  clamp,
  computeHitboxRadius,
  galacticLyToScene,
  radiusKmToScene,
} from '@/lib/scale';
import {
  getBodyPosition,
  getOrbitalPosition,
  sampleOrbitPath,
  solveKepler,
} from '@/lib/orbits';
import {
  cartesianToEquatorial,
  equatorialToCartesian,
  equatorialToGalactic,
  formatDEC,
  formatRA,
  galacticToEquatorial,
} from '@/lib/astro';
import {
  detectWebGL2Support,
  isMobileUserAgent,
  resolveMobileArchiveRedirect,
  shouldForce3D,
} from '@/lib/deviceDetect';
import {
  CELESTIAL_BY_ID,
  CELESTIAL_CATALOG,
  getCelestialsByView,
  isValidCelestialId,
} from '@/data/celestialCatalog';

describe('scale.ts', () => {
  it('compresses AU distances monotonically with Sun at 0', () => {
    expect(auToSceneDistance(0)).toBe(0);
    expect(auToSceneDistance(-1)).toBe(0);

    const distances = [0.387, 0.723, 1.0, 1.524, 5.203, 9.537, 19.19, 30.07].map(
      auToSceneDistance
    );

    for (let i = 1; i < distances.length; i += 1) {
      expect(distances[i]).toBeGreaterThan(distances[i - 1]);
    }
  });

  it('enforces minimum hitbox radius for small celestial bodies', () => {
    expect(computeHitboxRadius(0.22, 3.5, 0.8)).toBe(0.8);
    expect(computeHitboxRadius(1.0, 1.35, 0)).toBe(1.35);
    expect(computeHitboxRadius(0.3, 3.0, 0.9)).toBe(0.9);
  });

  it('clamps radii and compresses galactic light-year distances monotonically', () => {
    expect(clamp(5, 0, 3)).toBe(3);
    expect(clamp(Number.NaN, 1, 5)).toBe(1);
    expect(radiusKmToScene(6_371)).toBeGreaterThan(radiusKmToScene(1_737));
    expect(galacticLyToScene(0)).toBe(0);
    expect(galacticLyToScene(26_670)).toBeGreaterThan(galacticLyToScene(1_344));
  });
});

describe('orbits.ts', () => {
  it('solves Kepler equation accurately for circular and eccentric orbits', () => {
    for (const e of [0, 0.0167, 0.2056, 0.72, 0.92]) {
      for (const M of [0, 0.5, 1.8, Math.PI, 4.9]) {
        const E = solveKepler(M, e);
        const residual = Math.abs(E - e * Math.sin(E) - M);
        expect(residual).toBeLessThan(1e-5);
      }
    }
  });

  it('places the Sun at origin and produces deterministic planetary orbits', () => {
    expect(getBodyPosition('sun', 0)).toEqual([0, 0, 0]);
    expect(getBodyPosition('sun', 500)).toEqual([0, 0, 0]);

    const earthT0 = getBodyPosition('earth', 0);
    const earthT1 = getBodyPosition('earth', 365.256);
    expect(Math.hypot(earthT0[0] - earthT1[0], earthT0[1] - earthT1[1], earthT0[2] - earthT1[2])).toBeLessThan(1e-4);
  });

  it('positions Moon and ISS relative to Earth at all times', () => {
    const t = 42.5;
    const earth = getBodyPosition('earth', t);
    const moon = getBodyPosition('moon', t);
    const iss = getBodyPosition('iss_station', t);

    const moonDist = Math.hypot(moon[0] - earth[0], moon[1] - earth[1], moon[2] - earth[2]);
    const issDist = Math.hypot(iss[0] - earth[0], iss[1] - earth[1], iss[2] - earth[2]);

    expect(moonDist).toBeGreaterThan(2.5);
    expect(moonDist).toBeLessThan(3.8);
    expect(issDist).toBeGreaterThan(1.5);
    expect(issDist).toBeLessThan(2.4);
  });

  it('samples closed orbital paths and handles parent offsets', () => {
    const path = sampleOrbitPath('mars', 64, 0);
    expect(path).toHaveLength(65);
    const first = path[0];
    const last = path[path.length - 1];
    expect(Math.hypot(first[0] - last[0], first[1] - last[1], first[2] - last[2])).toBeLessThan(1e-4);

    const staticPos = getOrbitalPosition(
      {
        semiMajorAxisAU: 0,
        eccentricity: 0,
        orbitalPeriodDays: 1,
        inclinationDeg: 0,
        initialPhaseRad: 0,
      },
      0,
      [1, 2, 3]
    );
    expect(staticPos).toEqual([1, 2, 3]);
  });
});

describe('astro.ts', () => {
  it('round-trips equatorial <-> cartesian coordinates accurately', () => {
    const samples = [
      { raHours: 0, decDeg: 0 },
      { raHours: 5.5881, decDeg: -5.3911 },
      { raHours: 17.7611, decDeg: -29.0078 },
      { raHours: 22.494, decDeg: 45.25 },
    ];

    for (const s of samples) {
      const [x, y, z] = equatorialToCartesian(s.raHours, s.decDeg, 200);
      expect(Math.hypot(x, y, z)).toBeCloseTo(200, 6);
      const back = cartesianToEquatorial(x, y, z);
      expect(back.raHours).toBeCloseTo(s.raHours, 5);
      expect(back.decDeg).toBeCloseTo(s.decDeg, 5);
    }
  });

  it('converts Sagittarius A* equatorial coordinates near Galactic Center (l≈0, b≈0) and round-trips', () => {
    const gal = equatorialToGalactic(17.7611, -29.0078);
    const lDistanceFromZero = Math.min(gal.lDeg, 360 - gal.lDeg);
    expect(lDistanceFromZero).toBeLessThan(0.5);
    expect(Math.abs(gal.bDeg)).toBeLessThan(0.5);

    const eq = galacticToEquatorial(gal.lDeg, gal.bDeg);
    expect(eq.raHours).toBeCloseTo(17.7611, 4);
    expect(eq.decDeg).toBeCloseTo(-29.0078, 4);
  });

  it('formats RA and DEC strings cleanly', () => {
    expect(formatRA(17.7611)).toBe('17h 45m 40s');
    expect(formatDEC(-29.0078)).toBe('-29° 00\' 28"');
    expect(formatDEC(24.1167)).toBe('+24° 07\' 00"');
  });
});

describe('deviceDetect.ts', () => {
  const originalWindow = globalThis.window;
  const originalDocument = globalThis.document;

  afterEach(() => {
    if (originalWindow === undefined) {
      delete (globalThis as Record<string, unknown>).window;
    } else {
      globalThis.window = originalWindow;
    }
    if (originalDocument === undefined) {
      delete (globalThis as Record<string, unknown>).document;
    } else {
      globalThis.document = originalDocument;
    }
  });

  it('distinguishes mobile User-Agents from desktop browsers', () => {
    expect(
      isMobileUserAgent(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'
      )
    ).toBe(true);
    expect(
      isMobileUserAgent(
        'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Mobile Safari/537.36'
      )
    ).toBe(true);
    expect(
      isMobileUserAgent(
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36'
      )
    ).toBe(false);
    expect(isMobileUserAgent(null)).toBe(false);
  });

  it('parses force3d override and resolves mobile redirects', () => {
    expect(shouldForce3D('?force3d=1')).toBe(true);
    expect(shouldForce3D(new URLSearchParams('force3d=true'))).toBe(true);
    expect(shouldForce3D('?body=mars')).toBe(false);

    const mobileUA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile/15E148';
    const desktopUA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/130.0';

    expect(resolveMobileArchiveRedirect('/', new URLSearchParams(), mobileUA)).toBe('/archive');
    expect(
      resolveMobileArchiveRedirect('/', new URLSearchParams('post=about-cosmographia'), mobileUA)
    ).toBe('/archive/about-cosmographia');
    expect(
      resolveMobileArchiveRedirect('/', new URLSearchParams('force3d=1'), mobileUA)
    ).toBeNull();
    expect(resolveMobileArchiveRedirect('/', new URLSearchParams(), desktopUA)).toBeNull();
    expect(resolveMobileArchiveRedirect('/archive', new URLSearchParams(), mobileUA)).toBeNull();
  });

  it('probes WebGL2 safely in SSR and browser contexts', () => {
    // Node environment without DOM
    expect(detectWebGL2Support()).toBe(false);

    let lostCalled = false;
    (globalThis as Record<string, unknown>).window = {};
    (globalThis as Record<string, unknown>).document = {
      createElement: () => ({
        getContext: (id: string) =>
          id === 'webgl2'
            ? {
                getExtension: () => ({
                  loseContext: () => {
                    lostCalled = true;
                  },
                }),
              }
            : null,
      }),
    };

    expect(detectWebGL2Support()).toBe(true);
    expect(lostCalled).toBe(true);
  });
});

describe('celestialCatalog.ts', () => {
  it('contains exactly 23 unique celestial bodies with valid hitboxes and safety constraints', () => {
    expect(CELESTIAL_CATALOG).toHaveLength(23);
    expect(Object.keys(CELESTIAL_BY_ID)).toHaveLength(23);
    expect(getCelestialsByView('solar')).toHaveLength(13);
    expect(getCelestialsByView('milky_way')).toHaveLength(10);

    expect(isValidCelestialId('earth')).toBe(true);
    expect(isValidCelestialId('sagittarius_a')).toBe(true);
    expect(isValidCelestialId('unknown_planet')).toBe(false);

    expect(CELESTIAL_BY_ID.iss_station.hitboxRadius).toBeGreaterThanOrEqual(0.8);
    expect(CELESTIAL_BY_ID.moon.hitboxRadius).toBeGreaterThanOrEqual(0.7);
    expect(CELESTIAL_BY_ID.mercury.hitboxRadius).toBeGreaterThanOrEqual(0.75);
    expect(CELESTIAL_BY_ID.halley_comet.hitboxRadius).toBeGreaterThanOrEqual(0.9);
    expect(CELESTIAL_BY_ID.hale_bopp.hitboxRadius).toBeGreaterThanOrEqual(0.9);
    expect(CELESTIAL_BY_ID.crab_pulsar.maxPulseHz).toBeLessThanOrEqual(3);
  });
});
