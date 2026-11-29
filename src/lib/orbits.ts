import { CELESTIAL_CATALOG, getCelestialById } from '@/data/celestialCatalog';
import { auToSceneDistance } from '@/lib/scale';
import { degToRad } from '@/lib/astro';
import type { OrbitalParams, Vec3Tuple } from '@/types/cosmic';

/**
 * Deterministic orbital mechanics shared across SolarSystem, Comet, AsteroidBelt, and CameraRig.
 * Guarantees 100% synchronized body positions and camera lock-on tracking at any `simTimeDays`.
 *
 * Speed hierarchy (anchored at default `timeScale = 12` simDays/real-sec):
 * - Artificial / Near-Earth tier (ISS): ~240 s/rev (calm, steady, easily clickable)
 * - Satellite tier (Moon): ~520 s/rev
 * - Heliocentric tier (planets, belts, comets): shifted-log compression anchored at
 *   Earth = 3000 s/rev, Mercury ≈ 1358 s/rev, Neptune ≈ 10845 s/rev.
 */

const TWO_PI = Math.PI * 2;

/** Matches `useCosmicStore` default `timeScale` (simulated days advanced per real second). */
export const DEFAULT_SIM_TIME_SCALE = 12;

/** Real sidereal orbital period of Earth in days. */
export const HELIOCENTRIC_EARTH_PERIOD_DAYS = 365.256;

/** Global heliocentric anchor: Earth completes 1 full orbit in 3000 real seconds (50 min). */
export const HELIOCENTRIC_EARTH_GAME_PERIOD_SECONDS = 3000;

/**
 * Shift constant (in Earth days) for the smooth heliocentric logarithmic compression curve:
 *   T_game(P) = 3000 * ln(1 + P / 65) / ln(1 + 365.256 / 65)
 * Passing cleanly through Mercury ≈ 1358s (1200–1500s), Earth = 3000s, Neptune ≈ 10845s (9000–12000s).
 */
export const HELIOCENTRIC_LOG_SHIFT_DAYS = 65;

const EARTH_LOG_DENOM = Math.log(
  1 + HELIOCENTRIC_EARTH_PERIOD_DAYS / HELIOCENTRIC_LOG_SHIFT_DAYS
);

/**
 * Compute compressed in-app orbital period (in real seconds at 1x `DEFAULT_SIM_TIME_SCALE`)
 * for any heliocentric body or belt from its real sidereal orbital period in Earth days.
 */
export function computeHeliocentricGamePeriodSeconds(realPeriodDays: number): number {
  if (!Number.isFinite(realPeriodDays) || realPeriodDays <= 0) {
    return 0;
  }
  return (
    (HELIOCENTRIC_EARTH_GAME_PERIOD_SECONDS *
      Math.log(1 + realPeriodDays / HELIOCENTRIC_LOG_SHIFT_DAYS)) /
    EARTH_LOG_DENOM
  );
}

/**
 * Resolve the effective orbital period in `simTimeDays` units.
 * Prefers explicit table-driven `gameOrbitalPeriodSeconds` (multiplied by `DEFAULT_SIM_TIME_SCALE`
 * so 1 full orbit takes `gameOrbitalPeriodSeconds` real seconds at default `timeScale = 12`),
 * falling back to `orbital.orbitalPeriodDays` for standalone ad-hoc orbital configs.
 */
export function getEffectiveOrbitalPeriodDays(
  orbital: OrbitalParams,
  overrideGamePeriodSeconds?: number
): number {
  const gamePeriodSec =
    overrideGamePeriodSeconds !== undefined
      ? overrideGamePeriodSeconds
      : orbital.gameOrbitalPeriodSeconds;

  if (gamePeriodSec !== undefined && Number.isFinite(gamePeriodSec) && gamePeriodSec > 0) {
    return gamePeriodSec * DEFAULT_SIM_TIME_SCALE;
  }

  return orbital.orbitalPeriodDays;
}

/**
 * Return the configured in-app orbital period in real seconds (at 1x speed) for a catalog body,
 * or `0` for non-orbiting anchors.
 */
export function getBodyGameOrbitalPeriodSeconds(celestialId: string): number {
  const body = getCelestialById(celestialId);
  if (!body || body.gameOrbitalPeriodSeconds <= 0) {
    return 0;
  }
  return body.gameOrbitalPeriodSeconds;
}

/**
 * Return the nominal mean angular speed in rad/s (at default 1x speed) for a catalog body.
 */
export function getBodyAngularSpeedRadPerSec(celestialId: string): number {
  const periodSec = getBodyGameOrbitalPeriodSeconds(celestialId);
  return periodSec > 0 ? TWO_PI / periodSec : 0;
}

/**
 * Solve Kepler's equation M = E - e * sin(E) for eccentric anomaly E (radians)
 * using Newton-Raphson iteration. Handles both near-circular and high-eccentricity orbits.
 */
export function solveKepler(meanAnomaly: number, eccentricity: number): number {
  const e = Math.max(0, Math.min(0.99, eccentricity));
  let M = meanAnomaly % TWO_PI;
  if (M < 0) M += TWO_PI;

  if (e < 1e-6) return M;

  // Good initial guess even for high eccentricity
  let E = e < 0.8 ? M : Math.PI;
  for (let i = 0; i < 8; i += 1) {
    const f = E - e * Math.sin(E) - M;
    const fPrime = 1 - e * Math.cos(E);
    const delta = f / fPrime;
    E -= delta;
    if (Math.abs(delta) < 1e-7) break;
  }

  return E;
}

/**
 * Compute 3D scene position [x, y, z] for an arbitrary orbital configuration at `simTimeDays`.
 * Ecliptic plane is X-Z; +Y is ecliptic north.
 */
export function getOrbitalPosition(
  orbital: OrbitalParams,
  simTimeDays: number,
  parentPos: Vec3Tuple = [0, 0, 0]
): Vec3Tuple {
  const semiMajor =
    orbital.localOrbitRadius !== undefined
      ? orbital.localOrbitRadius
      : auToSceneDistance(orbital.semiMajorAxisAU);

  const effectivePeriodDays = getEffectiveOrbitalPeriodDays(orbital);
  if (semiMajor <= 0 || effectivePeriodDays <= 0) {
    return [parentPos[0], parentPos[1], parentPos[2]];
  }

  const e = Math.max(0, Math.min(0.95, orbital.eccentricity));
  const meanMotion = TWO_PI / effectivePeriodDays;
  const M = orbital.initialPhaseRad + meanMotion * simTimeDays;
  const E = solveKepler(M, e);

  // Position in orbital plane (focus at origin)
  const xOrb = semiMajor * (Math.cos(E) - e);
  const zOrb = semiMajor * Math.sqrt(1 - e * e) * Math.sin(E);

  // 3D Euler orientation: argument of periapsis (w), inclination (i), ascending node (O)
  const w = degToRad(orbital.argPeriapsisDeg ?? 0);
  const inc = degToRad(orbital.inclinationDeg);
  const omega = degToRad(orbital.ascendingNodeDeg ?? 0);

  const cosW = Math.cos(w);
  const sinW = Math.sin(w);
  const x1 = xOrb * cosW - zOrb * sinW;
  const z1 = xOrb * sinW + zOrb * cosW;

  const cosI = Math.cos(inc);
  const sinI = Math.sin(inc);
  const y2 = z1 * sinI;
  const z2 = z1 * cosI;

  const cosO = Math.cos(omega);
  const sinO = Math.sin(omega);
  const x3 = x1 * cosO - z2 * sinO;
  const z3 = x1 * sinO + z2 * cosO;

  return [parentPos[0] + x3, parentPos[1] + y2, parentPos[2] + z3];
}

/**
 * Compute deterministic scene-space position [x, y, z] for any catalog celestial body.
 * - Solar bodies return heliocentric (or parent-relative + parent) coordinates at `simTimeDays`.
 * - Milky Way / Deep Sky bodies return their artistic layered galactic coordinates.
 */
export function getBodyPosition(celestialId: string, simTimeDays = 0): Vec3Tuple {
  const body = getCelestialById(celestialId);
  if (!body) {
    return [0, 0, 0];
  }

  if (body.viewMode === 'solar' && body.orbital) {
    if (body.id === 'sun') {
      return [0, 0, 0];
    }

    const parentPos: Vec3Tuple = body.orbital.parentBodyId
      ? getBodyPosition(body.orbital.parentBodyId, simTimeDays)
      : [0, 0, 0];

    const orbitalWithGamePeriod: OrbitalParams =
      body.gameOrbitalPeriodSeconds > 0 &&
      body.orbital.gameOrbitalPeriodSeconds !== body.gameOrbitalPeriodSeconds
        ? { ...body.orbital, gameOrbitalPeriodSeconds: body.gameOrbitalPeriodSeconds }
        : body.orbital;

    return getOrbitalPosition(orbitalWithGamePeriod, simTimeDays, parentPos);
  }

  if (body.galactic) {
    return [...body.galactic.position] as Vec3Tuple;
  }

  return [0, 0, 0];
}

/**
 * Sample closed orbital path points for rendering orbit rings in SolarSystem and Comet.
 * For satellites (e.g. Moon, ISS), samples relative to their parent's position at `simTimeDays`.
 */
export function sampleOrbitPath(
  celestialId: string,
  segments = 128,
  simTimeDays = 0
): Vec3Tuple[] {
  const body = getCelestialById(celestialId);
  if (!body?.orbital || body.id === 'sun') {
    return [];
  }

  const count = Math.max(16, segments);
  const parentPos: Vec3Tuple = body.orbital.parentBodyId
    ? getBodyPosition(body.orbital.parentBodyId, simTimeDays)
    : [0, 0, 0];

  const points: Vec3Tuple[] = [];
  const period = getEffectiveOrbitalPeriodDays(
    body.orbital,
    body.gameOrbitalPeriodSeconds > 0 ? body.gameOrbitalPeriodSeconds : undefined
  );

  for (let i = 0; i <= count; i += 1) {
    const t = (i / count) * period;
    points.push(getOrbitalPosition(body.orbital, t, parentPos));
  }

  return points;
}

const SOLAR_SPHERICAL_OCCLUDERS = CELESTIAL_CATALOG.filter(
  (node) =>
    node.viewMode === 'solar' &&
    (node.category === 'star' || node.category === 'planet' || node.category === 'moon') &&
    node.renderRadius > 0
);

/**
 * Analytic ray-sphere visibility factor in [0, 1] for a 3D point viewed from `camera`
 * against an occluding sphere. Returns 0 when the sphere lies strictly between camera
 * and target, smoothly ramping across the limb [0.97R, 1.05R] to prevent abrupt pop-in.
 */
export function computeRaySphereVisibility(
  camX: number,
  camY: number,
  camZ: number,
  targetX: number,
  targetY: number,
  targetZ: number,
  sphereX: number,
  sphereY: number,
  sphereZ: number,
  sphereRadius: number
): number {
  const dx = targetX - camX;
  const dy = targetY - camY;
  const dz = targetZ - camZ;
  const distSq = dx * dx + dy * dy + dz * dz;
  if (distSq < 1e-10 || sphereRadius <= 0) return 1;

  const dist = Math.sqrt(distSq);
  const invDist = 1 / dist;
  const ux = dx * invDist;
  const uy = dy * invDist;
  const uz = dz * invDist;

  const ocX = sphereX - camX;
  const ocY = sphereY - camY;
  const ocZ = sphereZ - camZ;
  const ocDistSq = ocX * ocX + ocY * ocY + ocZ * ocZ;

  // Camera inside sphere should never self-occlude
  if (ocDistSq <= sphereRadius * sphereRadius) return 1;

  const proj = ocX * ux + ocY * uy + ocZ * uz;
  // Occluder must sit strictly between camera and target
  if (proj <= 0 || proj >= dist) return 1;

  const perpSq = Math.max(0, ocDistSq - proj * proj);
  const innerR = sphereRadius * 0.97;
  const outerR = sphereRadius * 1.05;

  if (perpSq <= innerR * innerR) return 0;
  if (perpSq >= outerR * outerR) return 1;

  const perp = Math.sqrt(perpSq);
  const t = (perp - innerR) / (outerR - innerR);
  return t * t * (3 - 2 * t);
}

/**
 * Compute smooth [0, 1] visibility for a Solar System DOM `<Html>` label so labels never
 * bleed through ("穿模") when a planet, moon, station, or comet passes behind the Sun
 * or another closer spherical body. Zero allocations for safe per-frame use in `useFrame`.
 */
export function computeSolarLabelVisibility(
  celestialId: string,
  camX: number,
  camY: number,
  camZ: number,
  bodyX: number,
  bodyY: number,
  bodyZ: number,
  labelOffsetY: number,
  simTimeDays: number
): number {
  const targetBody = getCelestialById(celestialId);
  const targetRadius = targetBody?.renderRadius ?? 0;
  const labelY = bodyY + labelOffsetY;
  let visibility = 1;

  for (let i = 0; i < SOLAR_SPHERICAL_OCCLUDERS.length; i += 1) {
    const occ = SOLAR_SPHERICAL_OCCLUDERS[i];
    if (occ.id === celestialId) continue;

    // Fast path for the Sun at origin (0, 0, 0)
    let ox = 0;
    let oy = 0;
    let oz = 0;
    if (occ.id !== 'sun') {
      const occPos = getBodyPosition(occ.id, simTimeDays);
      ox = occPos[0];
      oy = occPos[1];
      oz = occPos[2];
    }

    // 1. Check whether the label anchor itself projects onto a closer sphere
    const labelVis = computeRaySphereVisibility(
      camX,
      camY,
      camZ,
      bodyX,
      labelY,
      bodyZ,
      ox,
      oy,
      oz,
      occ.renderRadius
    );
    if (labelVis < visibility) visibility = labelVis;

    // 2. If a larger sphere (e.g. Sun, Earth, Jupiter) eclipses the body center itself,
    // hide its label too so it doesn't peek out awkwardly above the occluder's upper limb.
    if (visibility > 0 && occ.renderRadius > targetRadius * 0.5) {
      const centerVis = computeRaySphereVisibility(
        camX,
        camY,
        camZ,
        bodyX,
        bodyY,
        bodyZ,
        ox,
        oy,
        oz,
        occ.renderRadius
      );
      if (centerVis < visibility) visibility = centerVis;
    }

    if (visibility <= 0) return 0;
  }

  return visibility;
}
