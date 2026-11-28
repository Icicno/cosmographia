import type { Vec3Tuple } from '@/types/cosmic';

/**
 * Astronomical spherical coordinate conversion utilities (J2000 IAU standard).
 * Shared by DeepSpaceSphere (3D celestial dome) and DeepSpaceHud (RA/DEC instrument).
 */

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

// J2000 North Galactic Pole (IAU 1958/J2000 epoch)
const NGP_RA_RAD = 192.85948 * DEG_TO_RAD;
const NGP_DEC_RAD = 27.12825 * DEG_TO_RAD;
const GALACTIC_NCP_LON_RAD = 122.93192 * DEG_TO_RAD;

export function degToRad(deg: number): number {
  return deg * DEG_TO_RAD;
}

export function radToDeg(rad: number): number {
  return rad * RAD_TO_DEG;
}

export function normalizeDegrees(deg: number): number {
  const mod = deg % 360;
  return mod < 0 ? mod + 360 : mod;
}

export function normalizeRaHours(raHours: number): number {
  const mod = raHours % 24;
  return mod < 0 ? mod + 24 : mod;
}

export function raHoursToDeg(raHours: number): number {
  return normalizeRaHours(raHours) * 15;
}

export function degToRaHours(deg: number): number {
  return normalizeDegrees(deg) / 15;
}

/**
 * Convert equatorial coordinates (RA in hours, DEC in degrees) to Three.js Cartesian [x, y, z].
 * Y-axis points to the North Celestial Pole (DEC = +90°).
 * +X points toward RA = 0h, DEC = 0°; -Z points toward RA = 6h, DEC = 0° (right-handed).
 */
export function equatorialToCartesian(
  raHours: number,
  decDeg: number,
  radius = 100
): Vec3Tuple {
  const raRad = degToRad(raHoursToDeg(raHours));
  const decRad = degToRad(decDeg);
  const cosDec = Math.cos(decRad);

  const x = radius * cosDec * Math.cos(raRad);
  const y = radius * Math.sin(decRad);
  const z = -radius * cosDec * Math.sin(raRad);

  return [x, y, z];
}

/**
 * Convert Three.js Cartesian [x, y, z] direction vector back to equatorial (RA hours, DEC deg).
 */
export function cartesianToEquatorial(
  x: number,
  y: number,
  z: number
): { raHours: number; decDeg: number } {
  const r = Math.hypot(x, y, z);
  if (r === 0) {
    return { raHours: 0, decDeg: 0 };
  }

  const sinDec = Math.max(-1, Math.min(1, y / r));
  const decDeg = radToDeg(Math.asin(sinDec));
  const raRad = Math.atan2(-z, x);
  const raHours = degToRaHours(radToDeg(raRad));

  return { raHours, decDeg };
}

/**
 * Convert J2000 equatorial coordinates (RA hours, DEC deg) to Galactic coordinates (l, b in deg).
 */
export function equatorialToGalactic(
  raHours: number,
  decDeg: number
): { lDeg: number; bDeg: number } {
  const alpha = degToRad(raHoursToDeg(raHours));
  const delta = degToRad(decDeg);

  const sinB =
    Math.sin(delta) * Math.sin(NGP_DEC_RAD) +
    Math.cos(delta) * Math.cos(NGP_DEC_RAD) * Math.cos(alpha - NGP_RA_RAD);
  const bRad = Math.asin(Math.max(-1, Math.min(1, sinB)));

  const y = Math.cos(delta) * Math.sin(alpha - NGP_RA_RAD);
  const x =
    Math.sin(delta) * Math.cos(NGP_DEC_RAD) -
    Math.cos(delta) * Math.sin(NGP_DEC_RAD) * Math.cos(alpha - NGP_RA_RAD);

  const lRad = GALACTIC_NCP_LON_RAD - Math.atan2(y, x);

  return {
    lDeg: normalizeDegrees(radToDeg(lRad)),
    bDeg: radToDeg(bRad),
  };
}

/**
 * Convert Galactic coordinates (l, b in deg) to J2000 equatorial coordinates (RA hours, DEC deg).
 */
export function galacticToEquatorial(
  lDeg: number,
  bDeg: number
): { raHours: number; decDeg: number } {
  const l = degToRad(normalizeDegrees(lDeg));
  const b = degToRad(bDeg);

  const sinDelta =
    Math.sin(b) * Math.sin(NGP_DEC_RAD) +
    Math.cos(b) * Math.cos(NGP_DEC_RAD) * Math.cos(GALACTIC_NCP_LON_RAD - l);
  const delta = Math.asin(Math.max(-1, Math.min(1, sinDelta)));

  const y = Math.cos(b) * Math.sin(GALACTIC_NCP_LON_RAD - l);
  const x =
    Math.sin(b) * Math.cos(NGP_DEC_RAD) -
    Math.cos(b) * Math.sin(NGP_DEC_RAD) * Math.cos(GALACTIC_NCP_LON_RAD - l);

  const alpha = NGP_RA_RAD + Math.atan2(y, x);

  return {
    raHours: degToRaHours(radToDeg(alpha)),
    decDeg: radToDeg(delta),
  };
}

/**
 * Format Right Ascension in decimal hours as `HHh MMm SSs`.
 */
export function formatRA(raHours: number): string {
  const normalized = normalizeRaHours(raHours);
  let totalSeconds = Math.round(normalized * 3600);
  if (totalSeconds >= 86400) totalSeconds = 0;

  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  const hh = String(hours).padStart(2, '0');
  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');
  return `${hh}h ${mm}m ${ss}s`;
}

/**
 * Format Declination in decimal degrees as `+DD° MM' SS"`.
 */
export function formatDEC(decDeg: number): string {
  const clamped = Math.max(-90, Math.min(90, decDeg));
  const sign = clamped < 0 ? '-' : '+';
  const absDeg = Math.abs(clamped);
  const totalSeconds = Math.round(absDeg * 3600);

  const degrees = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  const dd = String(degrees).padStart(2, '0');
  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');
  return `${sign}${dd}° ${mm}' ${ss}"`;
}
