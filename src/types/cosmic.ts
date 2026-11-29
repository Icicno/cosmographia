export type ViewMode = 'solar' | 'milky_way' | 'deep_space';

export type ContentType = 'article' | 'external' | 'repo' | 'tool';

export type DrawerMode = ContentType | 'uncharted';

export type ContentStatus = 'draft' | 'published';

export type ContentVisibility = 'public_full' | 'public_summary' | 'admin_only';

export type ContentLanguage = 'zh' | 'en';

export type RepoSubtype = 'github' | 'prompt' | 'skill';

export type TransitionState = 'idle' | 'warping_out' | 'warping_in';

export type PerformanceTier = 'high' | 'medium' | 'low';

export type CelestialBeaconState = 'lit' | 'draft_only' | 'uncharted';

export type OrbitalTier = 'heliocentric' | 'satellite' | 'artificial' | 'galactic';

export type CelestialCategory =
  | 'star'
  | 'planet'
  | 'moon'
  | 'station'
  | 'comet'
  | 'galaxy'
  | 'blackhole'
  | 'nebula'
  | 'cluster'
  | 'pulsar';

export type Vec3Tuple = [number, number, number];

export interface OrbitalParams {
  /** Semi-major axis in AU (for heliocentric bodies). Ignored if localOrbitRadius is provided. */
  semiMajorAxisAU: number;
  /** Optional direct scene-space orbital radius for local satellites (e.g. Moon, ISS around Earth). */
  localOrbitRadius?: number;
  /** Orbital eccentricity (0 = circle, < 1 = ellipse). */
  eccentricity: number;
  /** Sidereal orbital period in Earth days. */
  orbitalPeriodDays: number;
  /**
   * Tunable in-app orbital period in real seconds at default `timeScale` (12 simDays/s).
   * Synced automatically from `CelestialNode.gameOrbitalPeriodSeconds` in `celestialCatalog.ts`.
   */
  gameOrbitalPeriodSeconds?: number;
  /** Orbital inclination in degrees relative to the ecliptic plane. */
  inclinationDeg: number;
  /** Longitude of ascending node in degrees. */
  ascendingNodeDeg?: number;
  /** Argument of periapsis in degrees. */
  argPeriapsisDeg?: number;
  /** Deterministic initial mean anomaly in radians at t = 0. */
  initialPhaseRad: number;
  /** Parent body celestial_id (e.g. 'earth' for moon and iss_station). */
  parentBodyId?: string;
  /** Axial tilt in degrees. */
  axialTiltDeg?: number;
  /** Rotation period in hours (negative for retrograde). */
  rotationPeriodHours?: number;
}

export interface GalacticCoords {
  /** Artistic layered 3D position in the Milky Way scene coordinate system. */
  position: Vec3Tuple;
  /** True astronomical distance from Earth in light-years (informational). */
  distanceLy: number;
  /** Whether this object sits outside the Milky Way disc (e.g. M87*). */
  isExtragalactic?: boolean;
}

export interface EquatorialCoords {
  /** Right Ascension in decimal hours [0, 24). */
  raHours: number;
  /** Declination in decimal degrees [-90, +90]. */
  decDeg: number;
  /** Visual apparent magnitude (optional). */
  magnitude?: number;
}

export interface PhysicalStats {
  diameterKm?: number;
  massDisplay: string;
  distanceDisplay: string;
  temperatureDisplay?: string;
  orbitalPeriodDisplay?: string;
  spectralOrClass: string;
  facts: readonly string[];
}

export interface CelestialNode {
  id: string;
  nameEn: string;
  nameZh: string;
  subtitleZh: string;
  viewMode: ViewMode;
  secondaryViews?: readonly ViewMode[];
  category: CelestialCategory;
  defaultType: ContentType;
  defaultUncharted?: boolean;
  themeColor: string;
  accentColor: string;
  renderRadius: number;
  hitboxMultiplier: number;
  minHitboxRadius?: number;
  /** Precomputed interactive collision sphere radius in scene units. */
  hitboxRadius: number;
  /** Orbital hierarchy tier governing speed anchoring across vastly different spatial scales. */
  orbitalTier: OrbitalTier;
  /**
   * Explicit tunable in-app orbital period in real-world seconds (at default 1x simulation speed).
   * `0` for non-orbiting central/galactic anchors (e.g. Sun, Milky Way & Deep Sky objects).
   */
  gameOrbitalPeriodSeconds: number;
  textureKey?: string;
  textureResolution?: '2k' | '4k';
  /** Maximum flash frequency in Hz (strictly <= 3 for photosensitivity safety). */
  maxPulseHz?: number;
  orbital?: OrbitalParams;
  galactic?: GalacticCoords;
  equatorial?: EquatorialCoords;
  physical: PhysicalStats;
  descriptionZh: string;
}

export interface CosmicContent {
  id: string;
  slug: string;
  celestial_id: string;
  parent_id: string | null;
  type: ContentType;
  subtype: string | null;
  status: ContentStatus;
  visibility: ContentVisibility;
  language: ContentLanguage;
  title: string;
  summary: string | null;
  content_zh: string | null;
  content_en: string | null;
  source_url: string | null;
  source_name: string | null;
  favicon_url: string | null;
  tags: string[];
  pinned: boolean;
  sort_order: number;
  fetched_at: string | null;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface CosmicIndexItem {
  id: string;
  slug: string;
  celestial_id: string;
  type: ContentType;
  subtype: string | null;
  status: ContentStatus;
  visibility: ContentVisibility;
  language: ContentLanguage;
  title: string;
  summary: string | null;
  tags: string[];
  pinned: boolean;
  sort_order: number;
  source_url: string | null;
  source_name: string | null;
  favicon_url: string | null;
  fetched_at: string | null;
  updated_at: string;
}

export interface ScraperResult {
  title: string;
  summary: string;
  content: string;
  language: ContentLanguage;
  source_url: string;
  source_name: string;
  fetched_at: string;
  method: 'jina' | 'readability';
}

export interface DeepSpaceLayers {
  constellationArt: boolean;
  constellationLines: boolean;
  deepSkyMarkers: boolean;
  onlyRecorded: boolean;
}

export interface DeepSpaceCursor {
  raHours: number;
  decDeg: number;
  fovDeg: number;
  limitingMag: number;
}

export interface PendingFlyTo {
  viewMode: ViewMode;
  celestialId: string | null;
  postSlug?: string | null;
}
