/**
 * Shared logarithmic scale compression utilities for Cosmographia.
 * Guarantees deterministic, visually balanced spacing across Solar System
 * and Milky Way scenes without WebGL floating-point precision jitter.
 */

export const SOLAR_DISTANCE_OFFSET = 18.5;
export const SOLAR_DISTANCE_SCALE = 18.5;
export const SOLAR_AU_CURVE_FACTOR = 1.85;

/** True solar diameter (km) and anchor render radius for 1:1 linear solar body sizing. */
export const SUN_DIAMETER_KM = 1_392_700;
export const SUN_RENDER_RADIUS = 14.0;

/**
 * Convert a real celestial diameter (km) directly into true 1:1 linear scene radius
 * anchored at `SUN_RENDER_RADIUS = 14.0` (e.g. Sun/Jupiter ≈ 9.96x, Sun/Earth ≈ 109.3x).
 */
export function diameterKmToTrueSolarRadius(diameterKm: number): number {
  if (!Number.isFinite(diameterKm) || diameterKm <= 0) return 0;
  return Number(((diameterKm / SUN_DIAMETER_KM) * SUN_RENDER_RADIUS).toFixed(3));
}

/**
 * Clamp a numeric value into [min, max].
 */
export function clamp(value: number, min: number, max: number): number {
  if (Number.isNaN(value)) return min;
  return Math.min(max, Math.max(min, value));
}

/**
 * Compress astronomical units (AU) into Solar System scene distance units.
 * Strictly monotonically increasing for au >= 0; returns 0 at the Sun (au <= 0).
 */
export function auToSceneDistance(au: number): number {
  if (au <= 0) return 0;
  return SOLAR_DISTANCE_OFFSET + SOLAR_DISTANCE_SCALE * Math.log2(1 + au * SOLAR_AU_CURVE_FACTOR);
}

/**
 * Compress physical planetary radius (km) into visually readable scene units.
 * Avoids sub-pixel terrestrial planets while keeping gas giants clearly larger.
 */
export function radiusKmToScene(radiusKm: number): number {
  if (radiusKm <= 0) return 0.15;
  const logScaled = 0.22 * Math.pow(Math.log10(radiusKm + 10), 1.45);
  return clamp(Number(logScaled.toFixed(3)), 0.18, 4.2);
}

/**
 * Compute invisible interactive collision sphere radius for a celestial body.
 * Enforces both relative multiplier and optional minimum world radius so small bodies
 * (ISS, Moon, Mercury, comets) stay effortless to click from orbital overview.
 */
export function computeHitboxRadius(
  renderRadius: number,
  multiplier: number,
  minWorldRadius = 0
): number {
  const scaled = Math.max(0, renderRadius) * Math.max(1, multiplier);
  return Number(Math.max(scaled, minWorldRadius).toFixed(3));
}

/**
 * Compress astronomical distances in light-years into Milky Way scene radial units.
 * Returns 0 for distanceLy <= 0; strictly monotonically increasing.
 */
export function galacticLyToScene(distanceLy: number): number {
  if (distanceLy <= 0) return 0;
  return Number((6.0 * Math.log10(1 + distanceLy / 120)).toFixed(3));
}
