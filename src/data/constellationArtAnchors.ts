/**
 * Exact 3-anchor-star UV-to-J2000 registration metadata for the 20 classical
 * constellation illustrations (`textures/constellations/<id>.webp`).
 *
 * Artwork source: Johan Meuris / Stellarium modern skyculture (Free Art License 1.3).
 * Anchor J2000 coordinates resolved from ESA Hipparcos catalog.
 */

export interface ConstellationArtAnchor {
  /** Normalized horizontal texture coordinate in [0, 1] (left -> right). */
  readonly u: number;
  /** Normalized vertical WebGL UV coordinate in [0, 1] (bottom -> top). */
  readonly v: number;
  /** Exact J2000 Right Ascension in decimal hours [0, 24). */
  readonly ra: number;
  /** Exact J2000 Declination in decimal degrees [-90, +90]. */
  readonly dec: number;
}

export interface ConstellationArtSpec {
  readonly id: string;
  readonly texturePath: string;
  readonly anchors: readonly [ConstellationArtAnchor, ConstellationArtAnchor, ConstellationArtAnchor];
}

export const CONSTELLATION_ART_SPECS: readonly ConstellationArtSpec[] = [
  {
    id: 'Aql',
    texturePath: 'textures/constellations/aql.webp',
    anchors: [
      { u: 0.31836, v: 0.54688, ra: 19.84639, dec: 8.8683 },
      { u: 0.75195, v: 0.74414, ra: 18.99371, dec: 15.0683 },
      { u: 0.77539, v: 0.22461, ra: 19.10415, dec: -4.8826 },
    ],
  },
  {
    id: 'And',
    texturePath: 'textures/constellations/and.webp',
    anchors: [
      { u: 0.38672, v: 0.58008, ra: 0.83023, dec: 41.0789 },
      { u: 0.6582, v: 0.73438, ra: 0.65547, dec: 30.861 },
      { u: 0.4375, v: 0.16406, ra: 2.06499, dec: 42.3297 },
    ],
  },
  {
    id: 'Boo',
    texturePath: 'textures/constellations/boo.webp',
    anchors: [
      { u: 0.43945, v: 0.56641, ra: 14.74978, dec: 27.0742 },
      { u: 0.71289, v: 0.64063, ra: 14.53463, dec: 38.3083 },
      { u: 0.4043, v: 0.2168, ra: 13.91141, dec: 18.3977 },
    ],
  },
  {
    id: 'Car',
    texturePath: 'textures/constellations/car.webp',
    anchors: [
      { u: 0.39453, v: 0.11133, ra: 9.21999, dec: -69.7172 },
      { u: 0.12109, v: 0.57813, ra: 10.2456, dec: -42.1219 },
      { u: 0.58203, v: 0.95703, ra: 8.12573, dec: -24.3043 },
    ],
  },
  {
    id: 'Cas',
    texturePath: 'textures/constellations/cas.webp',
    anchors: [
      { u: 0.76172, v: 0.34375, ra: 1.90659, dec: 63.6701 },
      { u: 0.31836, v: 0.69531, ra: 0.67512, dec: 56.5373 },
      { u: 0.14258, v: 0.52539, ra: 0.15297, dec: 59.1498 },
    ],
  },
  {
    id: 'Cen',
    texturePath: 'textures/constellations/cen.webp',
    anchors: [
      { u: 0.23047, v: 0.69336, ra: 14.11137, dec: -36.37 },
      { u: 0.37891, v: 0.13281, ra: 14.66014, dec: -60.834 },
      { u: 0.9043, v: 0.19531, ra: 11.59636, dec: -63.0198 },
    ],
  },
  {
    id: 'Cru',
    texturePath: 'textures/constellations/cru.webp',
    anchors: [
      { u: 0.875, v: 0.83594, ra: 12.51943, dec: -57.1132 },
      { u: 0.32813, v: 0.84375, ra: 12.79535, dec: -59.6888 },
      { u: 0.16406, v: 0.17188, ra: 12.44331, dec: -63.0991 },
    ],
  },
  {
    id: 'Cyg',
    texturePath: 'textures/constellations/cyg.webp',
    anchors: [
      { u: 0.01367, v: 0.25391, ra: 21.73571, dec: 28.7426 },
      { u: 0.92578, v: 0.91016, ra: 19.28505, dec: 53.3685 },
      { u: 0.91211, v: 0.11523, ra: 19.51202, dec: 27.9597 },
    ],
  },
  {
    id: 'Gem',
    texturePath: 'textures/constellations/gem.webp',
    anchors: [
      { u: 0.05469, v: 0.68359, ra: 7.74079, dec: 24.398 },
      { u: 0.45703, v: 0.01563, ra: 6.75483, dec: 12.8956 },
      { u: 0.97266, v: 0.35547, ra: 6.06867, dec: 23.2633 },
    ],
  },
  {
    id: 'CMa',
    texturePath: 'textures/constellations/cma.webp',
    anchors: [
      { u: 0.04102, v: 0.32227, ra: 7.40159, dec: -29.3031 },
      { u: 0.62695, v: 0.95313, ra: 6.90317, dec: -12.0386 },
      { u: 0.62109, v: 0.03906, ra: 6.33855, dec: -30.0634 },
    ],
  },
  {
    id: 'UMa',
    texturePath: 'textures/constellations/uma.webp',
    anchors: [
      { u: 0.05078, v: 0.85352, ra: 13.79235, dec: 49.3133 },
      { u: 0.88281, v: 0.46875, ra: 8.50441, dec: 60.7182 },
      { u: 0.50391, v: 0.23047, ra: 10.28494, dec: 42.9144 },
    ],
  },
  {
    id: 'Leo',
    texturePath: 'textures/constellations/leo.webp',
    anchors: [
      { u: 0.13477, v: 0.19727, ra: 11.81766, dec: 14.5721 },
      { u: 0.74805, v: 0.63672, ra: 10.13953, dec: 11.9672 },
      { u: 0.62695, v: 0.9375, ra: 9.76419, dec: 23.7743 },
    ],
  },
  {
    id: 'Lyr',
    texturePath: 'textures/constellations/lyr.webp',
    anchors: [
      { u: 0.39063, v: 0.625, ra: 18.90841, dec: 36.8986 },
      { u: 0.61328, v: 0.85156, ra: 18.61565, dec: 38.7837 },
      { u: 0.54297, v: 0.36719, ra: 18.83467, dec: 33.3627 },
    ],
  },
  {
    id: 'Ori',
    texturePath: 'textures/constellations/ori.webp',
    anchors: [
      { u: 0.11523, v: 0.97852, ra: 5.90639, dec: 20.2762 },
      { u: 0.64258, v: 0.06836, ra: 5.79594, dec: -9.6696 },
      { u: 0.82227, v: 0.82227, ra: 4.83067, dec: 6.9613 },
    ],
  },
  {
    id: 'Peg',
    texturePath: 'textures/constellations/peg.webp',
    anchors: [
      { u: 0.32031, v: 0.91992, ra: 21.73643, dec: 9.875 },
      { u: 0.0918, v: 0.44727, ra: 22.16646, dec: 33.1782 },
      { u: 0.79883, v: 0.31836, ra: 0.2206, dec: 15.1836 },
    ],
  },
  {
    id: 'Per',
    texturePath: 'textures/constellations/per.webp',
    anchors: [
      { u: 0.32031, v: 0.36914, ra: 3.96423, dec: 40.0102 },
      { u: 0.58398, v: 0.6582, ra: 3.40538, dec: 49.8612 },
      { u: 0.75195, v: 0.24609, ra: 2.84307, dec: 38.3186 },
    ],
  },
  {
    id: 'UMi',
    texturePath: 'textures/constellations/umi.webp',
    anchors: [
      { u: 0.05859, v: 0.92188, ra: 2.5303, dec: 89.2641 },
      { u: 0.75391, v: 0.80078, ra: 12.20332, dec: 77.6162 },
      { u: 0.36328, v: 0.18359, ra: 16.29175, dec: 75.7553 },
    ],
  },
  {
    id: 'Sgr',
    texturePath: 'textures/constellations/sgr.webp',
    anchors: [
      { u: 0.1875, v: 0.83984, ra: 19.36121, dec: -17.8472 },
      { u: 0.59961, v: 0.03906, ra: 19.38698, dec: -44.7998 },
      { u: 0.98828, v: 0.80469, ra: 17.79267, dec: -27.8308 },
    ],
  },
  {
    id: 'Sco',
    texturePath: 'textures/constellations/sco.webp',
    anchors: [
      { u: 0.87305, v: 0.94336, ra: 16.09062, dec: -19.8055 },
      { u: 0.12109, v: 0.28711, ra: 17.56015, dec: -37.1038 },
      { u: 0.42383, v: 0.09766, ra: 16.90973, dec: -42.3613 },
    ],
  },
  {
    id: 'Tau',
    texturePath: 'textures/constellations/tau.webp',
    anchors: [
      { u: 0.02539, v: 0.82031, ra: 5.62741, dec: 21.1425 },
      { u: 0.7793, v: 0.14453, ra: 3.41355, dec: 9.0289 },
      { u: 0.74609, v: 0.625, ra: 3.84789, dec: 23.9615 },
    ],
  },
];

export const CONSTELLATION_ART_BY_ID: Readonly<Record<string, ConstellationArtSpec>> = Object.fromEntries(
  CONSTELLATION_ART_SPECS.map((spec) => [spec.id, spec])
);
