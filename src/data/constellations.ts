/**
 * Classical IAU constellation stick-figure segments and celestial-atlas engraving
 * contour polylines in J2000 equatorial coordinates (`[raHours, decDeg]`).
 *
 * All primary stick-figure vertices align with the named J2000 stars in `src/data/stars.ts`.
 */

/** Compact J2000 sky coordinate tuple: `[raHours, decDeg]`. */
export type SkyCoord = readonly [raHours: number, decDeg: number];

/** Stick-figure segment connecting two J2000 sky coordinates. */
export type ConstellationSegment = readonly [from: SkyCoord, to: SkyCoord];

export interface ConstellationDef {
  /** IAU 3-letter constellation abbreviation. */
  id: string;
  /** Uppercase Latin/English name. */
  nameEn: string;
  /** Chinese constellation name. */
  nameZh: string;
  /** Label placement centroid in J2000 equatorial coordinates. */
  center: SkyCoord;
  /** Primary stick-figure constellation line segments. */
  lines: readonly ConstellationSegment[];
  /**
   * Subtle classical celestial-atlas engraving silhouette polylines
   * rendered when `deepSpaceLayers.constellationArt` is active.
   */
  artContours: readonly (readonly SkyCoord[])[];
}

// Anchor star coordinates matching `src/data/stars.ts`
const S = {
  // Orion
  betelgeuse: [5.9195, 7.4071] as SkyCoord,
  bellatrix: [5.4189, 6.3497] as SkyCoord,
  meissa: [5.5856, 9.9342] as SkyCoord,
  mintaka: [5.5334, -0.2991] as SkyCoord,
  alnilam: [5.6036, -1.2019] as SkyCoord,
  alnitak: [5.6793, -1.9426] as SkyCoord,
  saiph: [5.7959, -9.6696] as SkyCoord,
  rigel: [5.2423, -8.2016] as SkyCoord,

  // Ursa Major
  dubhe: [11.0621, 61.751] as SkyCoord,
  merak: [11.0307, 56.3824] as SkyCoord,
  phecda: [11.8972, 53.6948] as SkyCoord,
  megrez: [12.2571, 57.0326] as SkyCoord,
  alioth: [12.9005, 55.9598] as SkyCoord,
  mizar: [13.3987, 54.9254] as SkyCoord,
  alkaid: [13.7923, 49.3133] as SkyCoord,

  // Ursa Minor
  polaris: [2.5302, 89.2641] as SkyCoord,
  yildun: [17.537, 86.5863] as SkyCoord,
  epsUmi: [16.7662, 82.0373] as SkyCoord,
  zetaUmi: [15.7344, 77.7945] as SkyCoord,
  kochab: [14.8451, 74.1555] as SkyCoord,
  pherkad: [15.3455, 71.834] as SkyCoord,

  // Cassiopeia
  caph: [0.1529, 59.1498] as SkyCoord,
  schedar: [0.6751, 56.5373] as SkyCoord,
  gammaCas: [0.9451, 60.7167] as SkyCoord,
  ruchbah: [1.4303, 60.2353] as SkyCoord,
  segin: [1.9066, 63.6701] as SkyCoord,

  // Scorpius
  acrab: [16.0906, -19.8055] as SkyCoord,
  dschubba: [16.0056, -22.6217] as SkyCoord,
  alniyat: [16.3531, -25.5928] as SkyCoord,
  antares: [16.4901, -26.432] as SkyCoord,
  paikauhale: [16.5976, -28.216] as SkyCoord,
  larawag: [16.836, -34.2932] as SkyCoord,
  mu1Sco: [16.9061, -38.0474] as SkyCoord,
  etaSco: [17.2026, -43.2391] as SkyCoord,
  sargas: [17.622, -42.9978] as SkyCoord,
  iota1Sco: [17.7931, -40.127] as SkyCoord,
  girtab: [17.7082, -39.03] as SkyCoord,
  shaula: [17.5601, -37.1038] as SkyCoord,

  // Sagittarius (Teapot)
  alnasl: [18.0968, -30.4241] as SkyCoord,
  kausMedia: [18.3499, -29.8281] as SkyCoord,
  kausAustralis: [18.4029, -34.3846] as SkyCoord,
  kausBorealis: [18.4666, -25.4217] as SkyCoord,
  phiSgr: [18.7609, -26.9908] as SkyCoord,
  nunki: [18.9211, -26.2967] as SkyCoord,
  tauSgr: [19.0772, -27.6704] as SkyCoord,
  ascella: [19.0435, -29.8801] as SkyCoord,

  // Cygnus
  deneb: [20.6905, 45.2803] as SkyCoord,
  sadr: [20.3705, 40.2567] as SkyCoord,
  albireo: [19.512, 27.9597] as SkyCoord,
  fawaris: [19.7496, 45.1308] as SkyCoord,
  aljanah: [20.7702, 33.9703] as SkyCoord,

  // Lyra
  vega: [18.6156, 38.7837] as SkyCoord,
  zetaLyr: [18.7468, 37.6051] as SkyCoord,
  delta2Lyr: [18.9082, 36.8986] as SkyCoord,
  sulafat: [18.9824, 32.6896] as SkyCoord,
  sheliak: [18.8347, 33.3627] as SkyCoord,

  // Aquila
  tarazed: [19.771, 10.6133] as SkyCoord,
  altair: [19.8464, 8.8683] as SkyCoord,
  alshain: [19.9219, 6.4068] as SkyCoord,
  okab: [19.0902, 13.8635] as SkyCoord,
  deltaAql: [19.4249, 3.1148] as SkyCoord,
  lambdaAql: [19.1041, -4.8826] as SkyCoord,
  thetaAql: [20.1881, -0.8215] as SkyCoord,

  // Leo
  regulus: [10.1395, 11.9672] as SkyCoord,
  etaLeo: [10.1222, 16.7627] as SkyCoord,
  algieba: [10.3329, 19.8415] as SkyCoord,
  adhafera: [10.2782, 23.4173] as SkyCoord,
  rasalas: [9.8794, 26.007] as SkyCoord,
  algenubi: [9.7642, 23.7743] as SkyCoord,
  zosma: [11.2351, 20.5237] as SkyCoord,
  chertan: [11.2373, 15.4296] as SkyCoord,
  denebola: [11.8177, 14.5721] as SkyCoord,

  // Taurus
  aldebaran: [4.5987, 16.5093] as SkyCoord,
  elnath: [5.4382, 28.6074] as SkyCoord,
  tianguan: [5.6274, 21.1425] as SkyCoord,
  ain: [4.477, 19.1804] as SkyCoord,
  hyadum1: [4.3299, 15.6276] as SkyCoord,
  alcyone: [3.7914, 24.1051] as SkyCoord,

  // Gemini
  castor: [7.5767, 31.8883] as SkyCoord,
  pollux: [7.7553, 28.0262] as SkyCoord,
  mebsuta: [6.7322, 25.1311] as SkyCoord,
  tejat: [6.3827, 22.5136] as SkyCoord,
  wasat: [7.3351, 21.9823] as SkyCoord,
  mekbuda: [7.0684, 20.5703] as SkyCoord,
  alhena: [6.6285, 16.3993] as SkyCoord,

  // Canis Major
  sirius: [6.7525, -16.7161] as SkyCoord,
  mirzam: [6.3783, -17.9559] as SkyCoord,
  omi2Cma: [7.0504, -23.8333] as SkyCoord,
  omi1Cma: [6.8995, -24.1842] as SkyCoord,
  wezen: [7.1399, -26.3932] as SkyCoord,
  adhara: [6.9771, -28.9721] as SkyCoord,
  aludra: [7.4015, -29.3031] as SkyCoord,

  // Crux
  acrux: [12.4433, -63.0991] as SkyCoord,
  gacrux: [12.5194, -57.1132] as SkyCoord,
  mimosa: [12.7953, -59.6888] as SkyCoord,
  imai: [12.2524, -58.7489] as SkyCoord,

  // Centaurus
  rigilKent: [14.6601, -60.8351] as SkyCoord,
  hadar: [14.0637, -60.373] as SkyCoord,
  epsCen: [13.6653, -53.4664] as SkyCoord,
  zetaCen: [13.9256, -47.2884] as SkyCoord,
  etaCen: [14.5918, -42.1578] as SkyCoord,
  menkent: [14.1114, -36.37] as SkyCoord,
  muhlifain: [12.6917, -48.9599] as SkyCoord,

  // Pegasus
  markab: [23.0793, 15.2053] as SkyCoord,
  scheat: [23.0629, 28.0828] as SkyCoord,
  algenib: [0.2206, 15.1836] as SkyCoord,
  alpheratz: [0.1398, 29.0904] as SkyCoord,
  enif: [21.7364, 9.875] as SkyCoord,
  homam: [22.691, 10.8314] as SkyCoord,
  matar: [22.7167, 30.2212] as SkyCoord,

  // Andromeda
  deltaAnd: [0.6555, 30.861] as SkyCoord,
  mirach: [1.1622, 35.6206] as SkyCoord,
  almach: [2.065, 42.3297] as SkyCoord,

  // Perseus
  mirfak: [3.4054, 49.8612] as SkyCoord,
  algol: [3.1361, 40.9556] as SkyCoord,
  epsPer: [3.9644, 40.0102] as SkyCoord,
  atik: [3.902, 31.8836] as SkyCoord,
  deltaPer: [3.7154, 47.7875] as SkyCoord,
  gammaPer: [3.0799, 53.5064] as SkyCoord,
  etaPer: [2.8453, 55.8955] as SkyCoord,

  // Bootes
  arcturus: [14.261, 19.1824] as SkyCoord,
  muphrid: [13.9114, 18.3977] as SkyCoord,
  izar: [14.7498, 27.0742] as SkyCoord,
  deltaBoo: [15.2582, 33.3148] as SkyCoord,
  nekkar: [15.0324, 40.3906] as SkyCoord,
  seginus: [14.5346, 38.3083] as SkyCoord,

  // Carina
  canopus: [6.3992, -52.6957] as SkyCoord,
  avior: [8.3752, -59.5095] as SkyCoord,
  aspidiske: [9.2848, -59.2752] as SkyCoord,
  miaplacidus: [9.22, -69.7172] as SkyCoord,
  omegaCar: [10.2286, -70.0379] as SkyCoord,
  thetaCar: [10.7159, -64.3945] as SkyCoord,
  upsilonCar: [9.7848, -65.0719] as SkyCoord,
  etaCar: [10.7615, -60.2571] as SkyCoord,
};

export const CONSTELLATIONS: readonly ConstellationDef[] = [
  {
    id: 'Ori',
    nameEn: 'ORION',
    nameZh: '猎户座',
    center: [5.58, -1.2],
    lines: [
      [S.meissa, S.betelgeuse],
      [S.meissa, S.bellatrix],
      [S.betelgeuse, S.bellatrix],
      [S.betelgeuse, S.alnitak],
      [S.bellatrix, S.mintaka],
      [S.mintaka, S.alnilam],
      [S.alnilam, S.alnitak],
      [S.mintaka, S.rigel],
      [S.alnitak, S.saiph],
      [S.rigel, S.saiph],
    ],
    artContours: [
      // Hunter's shield / bow arc in front of Bellatrix
      [
        [4.95, 11.2],
        [4.82, 7.6],
        [4.79, 3.2],
        [4.9, -0.5],
      ],
      // Raised club & shoulder mantle contour
      [
        [6.18, 15.2],
        [6.04, 11.4],
        [6.06, 7.2],
        [5.86, 2.5],
        [5.83, -1.9],
        [5.98, -6.2],
        [5.9, -10.8],
      ],
      // Tunic flare & left stride
      [
        [5.28, 7.1],
        [5.36, 2.6],
        [5.36, -0.6],
        [5.12, -4.6],
        [5.08, -9.2],
      ],
    ],
  },
  {
    id: 'UMa',
    nameEn: 'URSA MAJOR',
    nameZh: '大熊座',
    center: [12.15, 56.2],
    lines: [
      [S.dubhe, S.merak],
      [S.merak, S.phecda],
      [S.phecda, S.megrez],
      [S.megrez, S.dubhe],
      [S.megrez, S.alioth],
      [S.alioth, S.mizar],
      [S.mizar, S.alkaid],
    ],
    artContours: [
      // Bear dorsal & snout arch
      [
        [9.6, 61.0],
        [10.35, 64.2],
        [11.2, 63.4],
        [12.3, 59.5],
        [13.45, 57.1],
        [14.1, 49.4],
      ],
      // Belly & foreleg engraved contour
      [
        [9.7, 58.2],
        [10.6, 53.8],
        [11.8, 51.0],
        [12.95, 53.2],
      ],
    ],
  },
  {
    id: 'UMi',
    nameEn: 'URSA MINOR',
    nameZh: '小熊座',
    center: [15.5, 79.0],
    lines: [
      [S.polaris, S.yildun],
      [S.yildun, S.epsUmi],
      [S.epsUmi, S.zetaUmi],
      [S.zetaUmi, S.kochab],
      [S.kochab, S.pherkad],
      [S.pherkad, S.zetaUmi],
    ],
    artContours: [
      [
        [14.2, 74.8],
        [14.8, 70.4],
        [15.75, 71.2],
        [16.3, 77.6],
        [17.3, 83.2],
      ],
    ],
  },
  {
    id: 'Cas',
    nameEn: 'CASSIOPEIA',
    nameZh: '仙后座',
    center: [1.0, 60.2],
    lines: [
      [S.caph, S.schedar],
      [S.schedar, S.gammaCas],
      [S.gammaCas, S.ruchbah],
      [S.ruchbah, S.segin],
    ],
    artContours: [
      // Classical throne backrest & crown curve
      [
        [23.85, 61.5],
        [0.45, 54.4],
        [0.98, 58.2],
        [1.52, 57.8],
        [2.2, 64.8],
      ],
      [
        [0.12, 62.6],
        [0.95, 64.0],
        [1.82, 66.2],
      ],
    ],
  },
  {
    id: 'Sco',
    nameEn: 'SCORPIUS',
    nameZh: '天蝎座',
    center: [16.85, -31.5],
    lines: [
      [S.acrab, S.dschubba],
      [S.dschubba, S.alniyat],
      [S.alniyat, S.antares],
      [S.antares, S.paikauhale],
      [S.paikauhale, S.larawag],
      [S.larawag, S.mu1Sco],
      [S.mu1Sco, S.etaSco],
      [S.etaSco, S.sargas],
      [S.sargas, S.iota1Sco],
      [S.iota1Sco, S.girtab],
      [S.girtab, S.shaula],
    ],
    artContours: [
      // Claws & carapace engraved outline
      [
        [15.75, -17.5],
        [16.12, -18.2],
        [16.45, -23.4],
        [16.82, -28.0],
        [17.12, -35.8],
        [17.38, -45.0],
        [17.98, -43.2],
        [17.92, -37.2],
        [17.42, -35.5],
      ],
      [
        [15.65, -23.8],
        [16.1, -26.8],
        [16.52, -32.2],
      ],
    ],
  },
  {
    id: 'Sgr',
    nameEn: 'SAGITTARIUS',
    nameZh: '人马座',
    center: [18.6, -29.0],
    lines: [
      [S.alnasl, S.kausMedia],
      [S.kausMedia, S.kausBorealis],
      [S.kausBorealis, S.phiSgr],
      [S.phiSgr, S.kausMedia],
      [S.kausMedia, S.kausAustralis],
      [S.kausAustralis, S.ascella],
      [S.ascella, S.phiSgr],
      [S.phiSgr, S.nunki],
      [S.nunki, S.tauSgr],
      [S.tauSgr, S.ascella],
    ],
    artContours: [
      // Archer's drawn bow & arrow arc pointing toward Scorpius / Galactic Core
      [
        [18.55, -22.8],
        [18.25, -26.5],
        [18.18, -30.5],
        [18.42, -36.4],
      ],
      [
        [17.85, -30.8],
        [18.75, -29.4],
        [19.35, -28.2],
      ],
    ],
  },
  {
    id: 'Cyg',
    nameEn: 'CYGNUS',
    nameZh: '天鹅座',
    center: [20.25, 39.5],
    lines: [
      [S.deneb, S.sadr],
      [S.sadr, S.albireo],
      [S.fawaris, S.sadr],
      [S.sadr, S.aljanah],
    ],
    artContours: [
      // Swept swan wings engraved arc
      [
        [19.35, 48.2],
        [19.95, 44.0],
        [20.42, 42.2],
        [20.85, 37.0],
        [21.15, 31.2],
      ],
      [
        [21.02, 46.8],
        [20.52, 42.6],
        [19.92, 34.8],
        [19.4, 27.2],
      ],
    ],
  },
  {
    id: 'Lyr',
    nameEn: 'LYRA',
    nameZh: '天琴座',
    center: [18.82, 35.5],
    lines: [
      [S.vega, S.zetaLyr],
      [S.zetaLyr, S.delta2Lyr],
      [S.delta2Lyr, S.sulafat],
      [S.sulafat, S.sheliak],
      [S.sheliak, S.zetaLyr],
    ],
    artContours: [
      // Classical harp frame
      [
        [18.5, 39.8],
        [18.68, 32.2],
        [19.12, 31.6],
        [19.06, 38.6],
      ],
    ],
  },
  {
    id: 'Aql',
    nameEn: 'AQUILA',
    nameZh: '天鹰座',
    center: [19.65, 6.2],
    lines: [
      [S.tarazed, S.altair],
      [S.altair, S.alshain],
      [S.okab, S.tarazed],
      [S.altair, S.deltaAql],
      [S.deltaAql, S.lambdaAql],
      [S.alshain, S.thetaAql],
    ],
    artContours: [
      // Spread eagle pinions
      [
        [18.92, 15.2],
        [19.45, 11.4],
        [20.1, 8.8],
        [20.4, -1.8],
      ],
      [
        [18.95, -6.0],
        [19.52, 1.5],
        [19.95, 5.2],
      ],
    ],
  },
  {
    id: 'Leo',
    nameEn: 'LEO',
    nameZh: '狮子座',
    center: [10.72, 18.2],
    lines: [
      [S.regulus, S.etaLeo],
      [S.etaLeo, S.algieba],
      [S.algieba, S.adhafera],
      [S.adhafera, S.rasalas],
      [S.rasalas, S.algenubi],
      [S.algieba, S.zosma],
      [S.zosma, S.denebola],
      [S.denebola, S.chertan],
      [S.chertan, S.regulus],
      [S.zosma, S.chertan],
    ],
    artContours: [
      // Lion's mane & crouching back
      [
        [9.52, 24.4],
        [9.88, 28.0],
        [10.48, 25.2],
        [11.35, 22.4],
        [12.05, 15.0],
      ],
      [
        [9.85, 11.2],
        [10.75, 12.8],
        [11.55, 13.6],
      ],
    ],
  },
  {
    id: 'Tau',
    nameEn: 'TAURUS',
    nameZh: '金牛座',
    center: [4.65, 20.5],
    lines: [
      [S.elnath, S.ain],
      [S.ain, S.hyadum1],
      [S.hyadum1, S.aldebaran],
      [S.aldebaran, S.tianguan],
      [S.ain, S.alcyone],
    ],
    artContours: [
      // Sweeping bull horns
      [
        [5.62, 29.8],
        [4.95, 24.2],
        [4.35, 20.8],
        [3.62, 25.2],
      ],
      [
        [5.82, 21.8],
        [5.1, 17.4],
        [4.22, 14.0],
      ],
    ],
  },
  {
    id: 'Gem',
    nameEn: 'GEMINI',
    nameZh: '双子座',
    center: [7.15, 24.2],
    lines: [
      [S.castor, S.pollux],
      [S.castor, S.mebsuta],
      [S.mebsuta, S.tejat],
      [S.pollux, S.wasat],
      [S.wasat, S.mekbuda],
      [S.mekbuda, S.alhena],
    ],
    artContours: [
      [
        [7.72, 33.4],
        [7.02, 28.4],
        [6.22, 23.0],
      ],
      [
        [7.96, 27.2],
        [7.48, 20.8],
        [6.55, 14.8],
      ],
    ],
  },
  {
    id: 'CMa',
    nameEn: 'CANIS MAJOR',
    nameZh: '大犬座',
    center: [6.88, -23.5],
    lines: [
      [S.mirzam, S.sirius],
      [S.sirius, S.omi2Cma],
      [S.omi2Cma, S.wezen],
      [S.wezen, S.adhara],
      [S.wezen, S.aludra],
      [S.sirius, S.omi1Cma],
      [S.omi1Cma, S.adhara],
    ],
    artContours: [
      [
        [6.22, -16.8],
        [6.78, -14.8],
        [7.22, -21.8],
        [7.62, -29.8],
      ],
    ],
  },
  {
    id: 'Cru',
    nameEn: 'CRUX',
    nameZh: '南十字座',
    center: [12.52, -60.1],
    lines: [
      [S.gacrux, S.acrux],
      [S.imai, S.mimosa],
    ],
    artContours: [
      // Gilded diamond medallion around the Southern Cross
      [
        [12.52, -55.8],
        [12.96, -59.7],
        [12.44, -64.4],
        [12.08, -58.7],
        [12.52, -55.8],
      ],
    ],
  },
  {
    id: 'Cen',
    nameEn: 'CENTAURUS',
    nameZh: '半人马座',
    center: [13.95, -50.2],
    lines: [
      [S.rigilKent, S.hadar],
      [S.hadar, S.epsCen],
      [S.epsCen, S.zetaCen],
      [S.zetaCen, S.etaCen],
      [S.etaCen, S.menkent],
      [S.epsCen, S.muhlifain],
    ],
    artContours: [
      [
        [14.85, -62.0],
        [13.85, -61.8],
        [12.55, -50.2],
        [13.95, -34.5],
        [14.82, -41.5],
      ],
    ],
  },
  {
    id: 'Peg',
    nameEn: 'PEGASUS',
    nameZh: '飞马座',
    center: [23.15, 21.5],
    lines: [
      [S.markab, S.scheat],
      [S.scheat, S.alpheratz],
      [S.alpheratz, S.algenib],
      [S.algenib, S.markab],
      [S.markab, S.homam],
      [S.homam, S.enif],
      [S.scheat, S.matar],
    ],
    artContours: [
      // Winged steed forebody arc
      [
        [21.55, 10.6],
        [22.45, 13.8],
        [22.9, 29.8],
        [0.35, 30.8],
        [0.42, 14.0],
      ],
    ],
  },
  {
    id: 'And',
    nameEn: 'ANDROMEDA',
    nameZh: '仙女座',
    center: [1.15, 35.8],
    lines: [
      [S.alpheratz, S.deltaAnd],
      [S.deltaAnd, S.mirach],
      [S.mirach, S.almach],
    ],
    artContours: [
      [
        [0.05, 31.4],
        [0.95, 38.2],
        [2.22, 44.2],
      ],
      [
        [0.35, 27.5],
        [1.35, 33.4],
        [2.18, 40.4],
      ],
    ],
  },
  {
    id: 'Per',
    nameEn: 'PERSEUS',
    nameZh: '英仙座',
    center: [3.48, 45.2],
    lines: [
      [S.etaPer, S.gammaPer],
      [S.gammaPer, S.mirfak],
      [S.mirfak, S.deltaPer],
      [S.deltaPer, S.epsPer],
      [S.epsPer, S.atik],
      [S.mirfak, S.algol],
    ],
    artContours: [
      [
        [2.72, 57.2],
        [3.65, 51.8],
        [4.18, 40.6],
        [3.98, 30.5],
      ],
    ],
  },
  {
    id: 'Boo',
    nameEn: 'BOOTES',
    nameZh: '牧夫座',
    center: [14.55, 29.5],
    lines: [
      [S.muphrid, S.arcturus],
      [S.arcturus, S.izar],
      [S.izar, S.deltaBoo],
      [S.deltaBoo, S.nekkar],
      [S.nekkar, S.seginus],
      [S.seginus, S.arcturus],
    ],
    artContours: [
      // Herdsman kite halo
      [
        [13.78, 17.6],
        [14.32, 39.6],
        [15.16, 41.8],
        [15.46, 32.8],
        [14.42, 17.8],
      ],
    ],
  },
  {
    id: 'Car',
    nameEn: 'CARINA',
    nameZh: '船底座',
    center: [8.85, -62.5],
    lines: [
      [S.canopus, S.avior],
      [S.avior, S.aspidiske],
      [S.aspidiske, S.upsilonCar],
      [S.upsilonCar, S.miaplacidus],
      [S.miaplacidus, S.omegaCar],
      [S.omegaCar, S.thetaCar],
      [S.thetaCar, S.etaCar],
    ],
    artContours: [
      // Argo Navis keel curve
      [
        [6.15, -51.8],
        [7.95, -62.5],
        [9.45, -71.8],
        [10.95, -65.2],
        [10.92, -58.8],
      ],
    ],
  },
];
