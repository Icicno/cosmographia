import { getCelestialById } from '@/data/celestialCatalog';
import { auToSceneDistance } from '@/lib/scale';
import { degToRad } from '@/lib/astro';
import type { OrbitalParams, Vec3Tuple } from '@/types/cosmic';

/**
 * Deterministic orbital mechanics shared across SolarSystem, Comet, and CameraRig.
 * Guarantees 100% synchronized body positions and camera lock-on tracking at any `simTimeDays`.
 */

const TWO_PI = Math.PI * 2;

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

  if (semiMajor <= 0 || orbital.orbitalPeriodDays <= 0) {
    return [parentPos[0], parentPos[1], parentPos[2]];
  }

  const e = Math.max(0, Math.min(0.95, orbital.eccentricity));
  const meanMotion = TWO_PI / orbital.orbitalPeriodDays;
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

    return getOrbitalPosition(body.orbital, simTimeDays, parentPos);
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
  const period = body.orbital.orbitalPeriodDays;

  for (let i = 0; i <= count; i += 1) {
    const t = (i / count) * period;
    points.push(getOrbitalPosition(body.orbital, t, parentPos));
  }

  return points;
}
