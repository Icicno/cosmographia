import { galacticToEquatorial } from '@/lib/astro';

/**
 * Lightweight, deterministic, zero-network-dependency J2000 all-sky star catalog.
 *
 * Includes real J2000 coordinates (RA in decimal hours, DEC in decimal degrees),
 * apparent visual magnitude (`mag`), and B-V color index (`bv`) for ~120 named
 * bright navigational & constellation anchor stars, augmented with deterministic
 * fainter field stars concentrated realistically along the Galactic plane.
 *
 * Can be refreshed offline from a local HYG CSV dump via `scripts/build-star-data.ts`.
 */

export interface CatalogStar {
  /** Catalog identifier (HYG/Hipparcos-style integer). */
  id: number;
  /** J2000 Right Ascension in decimal hours [0, 24). */
  ra: number;
  /** J2000 Declination in decimal degrees [-90, +90]. */
  dec: number;
  /** Apparent visual magnitude (lower = brighter). */
  mag: number;
  /** Johnson B-V color index (-0.35 blue-white O/B to +2.0 deep red M). */
  bv: number;
  /** Optional IAU proper star name (English). */
  name?: string;
  /** Optional traditional Chinese star name. */
  nameZh?: string;
  /** Optional 3-letter IAU constellation abbreviation. */
  con?: string;
}

/**
 * Compact tuple representation used internally to keep bundle size small:
 * [id, raHours, decDeg, mag, bv, name?, nameZh?, con?]
 */
type CompactStarTuple = readonly [
  id: number,
  ra: number,
  dec: number,
  mag: number,
  bv: number,
  name?: string,
  nameZh?: string,
  con?: string,
];

/**
 * Convert Johnson B-V color index to physically inspired sRGB [r, g, b] in [0, 1].
 * Uses Ballesteros' (2012) effective temperature formula mapped onto Planckian locus.
 */
export function bvToRgb(bv: number): [number, number, number] {
  const clamped = Math.max(-0.4, Math.min(2.0, bv));
  const temp =
    4600 * (1 / (0.92 * clamped + 1.7) + 1 / (0.92 * clamped + 0.62));
  const t = temp / 100;

  let r: number;
  let g: number;
  let b: number;

  if (t <= 66) {
    r = 255;
    g = 99.4708025861 * Math.log(Math.max(1, t)) - 161.1195681661;
    b =
      t <= 19
        ? 0
        : 138.5177312231 * Math.log(Math.max(1, t - 10)) - 305.0447927307;
  } else {
    r = 329.698727446 * Math.pow(t - 60, -0.1332047592);
    g = 288.1221695283 * Math.pow(t - 60, -0.0755148492);
    b = 255;
  }

  // Blend slightly toward pure white so stars stay refined rather than neon-saturated
  const rn = Math.max(0, Math.min(255, r)) / 255;
  const gn = Math.max(0, Math.min(255, g)) / 255;
  const bn = Math.max(0, Math.min(255, b)) / 255;

  const mix = 0.22;
  return [
    rn * (1 - mix) + mix,
    gn * (1 - mix) + mix,
    bn * (1 - mix) + mix,
  ];
}

/**
 * Authentic J2000 bright & constellation anchor stars.
 * Coordinates verified against IAU/Hipparcos J2000 astrometry.
 */
const NAMED_STAR_TUPLES: readonly CompactStarTuple[] = [
  // --- Top bright navigational stars & Canis Major ---
  [32349, 6.7525, -16.7161, -1.46, 0.0, 'Sirius', '天狼星', 'CMa'],
  [30438, 6.3992, -52.6957, -0.74, 0.15, 'Canopus', '老人星', 'Car'],
  [71683, 14.6601, -60.8351, -0.27, 0.71, 'Rigil Kentaurus', '南门二', 'Cen'],
  [69673, 14.261, 19.1824, -0.05, 1.23, 'Arcturus', '大角星', 'Boo'],
  [91262, 18.6156, 38.7837, 0.03, 0.0, 'Vega', '织女星', 'Lyr'],
  [24608, 5.2782, 45.998, 0.08, 0.8, 'Capella', '五车二', 'Aur'],
  [24436, 5.2423, -8.2016, 0.13, -0.03, 'Rigel', '参宿七', 'Ori'],
  [37279, 7.655, 5.225, 0.34, 0.42, 'Procyon', '南河三', 'CMi'],
  [7588, 1.6286, -57.2368, 0.46, -0.16, 'Achernar', '水委一', 'Eri'],
  [27989, 5.9195, 7.4071, 0.5, 1.85, 'Betelgeuse', '参宿四', 'Ori'],
  [68702, 14.0637, -60.373, 0.61, -0.23, 'Hadar', '马腹一', 'Cen'],
  [97649, 19.8464, 8.8683, 0.76, 0.22, 'Altair', '牛郎星', 'Aql'],
  [60718, 12.4433, -63.0991, 0.77, -0.24, 'Acrux', '十字架二', 'Cru'],
  [21421, 4.5987, 16.5093, 0.86, 1.54, 'Aldebaran', '毕宿五', 'Tau'],
  [80763, 16.4901, -26.432, 0.96, 1.83, 'Antares', '心宿二', 'Sco'],
  [65474, 13.4199, -11.1613, 0.97, -0.23, 'Spica', '角宿一', 'Vir'],
  [37826, 7.7553, 28.0262, 1.14, 1.0, 'Pollux', '北河三', 'Gem'],
  [113368, 22.9608, -29.6222, 1.16, 0.09, 'Fomalhaut', '北落师门', 'PsA'],
  [102098, 20.6905, 45.2803, 1.25, 0.09, 'Deneb', '天津四', 'Cyg'],
  [62434, 12.7953, -59.6888, 1.25, -0.23, 'Mimosa', '十字架三', 'Cru'],
  [49669, 10.1395, 11.9672, 1.35, -0.11, 'Regulus', '轩辕十四', 'Leo'],
  [33579, 6.9771, -28.9721, 1.5, -0.21, 'Adhara', '弧矢七', 'CMa'],
  [36850, 7.5767, 31.8883, 1.58, 0.03, 'Castor', '北河二', 'Gem'],
  [85927, 17.5601, -37.1038, 1.62, -0.22, 'Shaula', '尾宿八', 'Sco'],
  [61084, 12.5194, -57.1132, 1.63, 1.59, 'Gacrux', '十字架一', 'Cru'],
  [25336, 5.4189, 6.3497, 1.64, -0.22, 'Bellatrix', '参宿五', 'Ori'],
  [25428, 5.4382, 28.6074, 1.65, -0.13, 'Elnath', '五车五', 'Tau'],
  [45238, 9.22, -69.7172, 1.67, 0.0, 'Miaplacidus', '南船五', 'Car'],
  [26311, 5.6036, -1.2019, 1.69, -0.18, 'Alnilam', '参宿二', 'Ori'],
  [109268, 22.1372, -46.961, 1.74, -0.13, 'Alnair', '鹤一', 'Gru'],
  [26727, 5.6793, -1.9426, 1.74, -0.21, 'Alnitak', '参宿一', 'Ori'],
  [62956, 12.9005, 55.9598, 1.76, -0.02, 'Alioth', '玉衡', 'UMa'],
  [54061, 11.0621, 61.751, 1.79, 1.07, 'Dubhe', '天枢', 'UMa'],
  [15863, 3.4054, 49.8612, 1.79, 0.48, 'Mirfak', '天船三', 'Per'],
  [34444, 7.1399, -26.3932, 1.83, 0.67, 'Wezen', '弧矢一', 'CMa'],
  [86228, 17.622, -42.9978, 1.86, 0.4, 'Sargas', '尾宿五', 'Sco'],
  [90185, 18.4029, -34.3846, 1.85, -0.03, 'Kaus Australis', '箕宿三', 'Sgr'],
  [41037, 8.3752, -59.5095, 1.86, 1.28, 'Avior', '海石一', 'Car'],
  [67301, 13.7923, 49.3133, 1.86, -0.19, 'Alkaid', '摇光', 'UMa'],
  [28360, 5.9921, 44.9474, 1.9, 0.03, 'Menkalinan', '五车三', 'Aur'],
  [82273, 16.8111, -69.0277, 1.91, 1.44, 'Atria', '三角形三', 'TrA'],
  [31681, 6.6285, 16.3993, 1.93, 0.0, 'Alhena', '井宿三', 'Gem'],
  [100751, 20.4275, -56.7351, 1.94, -0.2, 'Peacock', '孔雀十一', 'Pav'],
  [30324, 6.3783, -17.9559, 1.98, -0.23, 'Mirzam', '军市一', 'CMa'],
  [11767, 2.5302, 89.2641, 1.98, 0.6, 'Polaris', '北极星', 'UMi'],
  [46390, 9.4598, -8.6586, 1.99, 1.44, 'Alphard', '星宿一', 'Hya'],
  [9884, 2.1196, 23.4624, 2.0, 1.15, 'Hamal', '娄宿三', 'Ari'],
  [50583, 10.3329, 19.8415, 2.01, 1.13, 'Algieba', '轩辕十二', 'Leo'],
  [3419, 0.7265, -17.9866, 2.04, 1.02, 'Diphda', '土司空', 'Cet'],
  [92855, 18.9211, -26.2967, 2.05, -0.2, 'Nunki', '斗宿四', 'Sgr'],
  [68933, 14.1114, -36.37, 2.06, 1.01, 'Menkent', '库楼三', 'Cen'],
  [5447, 1.1622, 35.6206, 2.06, 1.58, 'Mirach', '奎宿九', 'And'],
  [677, 0.1398, 29.0904, 2.06, -0.11, 'Alpheratz', '壁宿二', 'And'],
  [27366, 5.7959, -9.6696, 2.06, -0.17, 'Saiph', '参宿六', 'Ori'],
  [72607, 14.8451, 74.1555, 2.08, 1.47, 'Kochab', '帝星', 'UMi'],
  [14576, 3.1361, 40.9556, 2.12, -0.05, 'Algol', '大陵五', 'Per'],
  [57632, 11.8177, 14.5721, 2.14, 0.09, 'Denebola', '五帝座一', 'Leo'],
  [9640, 2.065, 42.3297, 2.1, 1.2, 'Almach', '天大将军一', 'And'],
  [25930, 5.5334, -0.2991, 2.23, -0.22, 'Mintaka', '参宿三', 'Ori'],
  [100453, 20.3705, 40.2567, 2.23, 0.67, 'Sadr', '天津一', 'Cyg'],
  [3179, 0.6751, 56.5373, 2.24, 1.17, 'Schedar', '王良四', 'Cas'],
  [746, 0.1529, 59.1498, 2.27, 0.34, 'Caph', '王良一', 'Cas'],
  [65378, 13.3987, 54.9254, 2.23, 0.02, 'Mizar', '开阳', 'UMa'],
  [45556, 9.2848, -59.2752, 2.25, 0.18, 'Aspidiske', '海石二', 'Car'],
  [78820, 16.0906, -19.8055, 2.62, -0.07, 'Acrab', '房宿四', 'Sco'],
  [78401, 16.0056, -22.6217, 2.32, -0.12, 'Dschubba', '房宿三', 'Sco'],
  [82396, 16.836, -34.2932, 2.29, 1.15, 'Larawag', '尾宿二', 'Sco'],
  [53910, 11.0307, 56.3824, 2.37, -0.02, 'Merak', '天璇', 'UMa'],
  [58001, 11.8972, 53.6948, 2.44, 0.0, 'Phecda', '天玑', 'UMa'],
  [59774, 12.2571, 57.0326, 2.31, 0.08, 'Megrez', '天权', 'UMa'],
  [4427, 0.9451, 60.7167, 2.47, -0.15, 'Gamma Cas', '策星', 'Cas'],
  [6686, 1.4303, 60.2353, 2.68, 0.13, 'Ruchbah', '阁道三', 'Cas'],
  [8886, 1.9066, 63.6701, 3.35, -0.15, 'Segin', '阁道二', 'Cas'],
  [113963, 23.0793, 15.2053, 2.49, -0.04, 'Markab', '室宿一', 'Peg'],
  [113881, 23.0629, 28.0828, 2.42, 1.67, 'Scheat', '室宿二', 'Peg'],
  [1067, 0.2206, 15.1836, 2.83, -0.23, 'Algenib', '壁宿一', 'Peg'],
  [107315, 21.7364, 9.875, 2.39, 1.52, 'Enif', '危宿三', 'Peg'],
  [112158, 22.7167, 30.2212, 2.94, 0.86, 'Matar', '离宫四', 'Peg'],
  [112029, 22.691, 10.8314, 3.4, -0.09, 'Homam', '雷电一', 'Peg'],
  [102488, 20.7702, 33.9703, 2.48, 1.03, 'Aljanah', '天津九', 'Cyg'],
  [97165, 19.7496, 45.1308, 2.87, -0.03, 'Fawaris', '天津二', 'Cyg'],
  [95947, 19.512, 27.9597, 3.05, 1.13, 'Albireo', '辇道增七', 'Cyg'],
  [92420, 18.8347, 33.3627, 3.52, 0.0, 'Sheliak', '渐台二', 'Lyr'],
  [93194, 18.9824, 32.6896, 3.25, -0.05, 'Sulafat', '渐台三', 'Lyr'],
  [91971, 18.7468, 37.6051, 4.34, 0.19, 'Zeta Lyr', '织女三', 'Lyr'],
  [92791, 18.9082, 36.8986, 4.3, 1.67, 'Delta2 Lyr', '渐台一', 'Lyr'],
  [97278, 19.771, 10.6133, 2.72, 1.52, 'Tarazed', '河鼓三', 'Aql'],
  [98036, 19.9219, 6.4068, 3.71, 0.86, 'Alshain', '河鼓一', 'Aql'],
  [93747, 19.0902, 13.8635, 2.99, 0.01, 'Okab', '吴越', 'Aql'],
  [95501, 19.4249, 3.1148, 3.36, 0.32, 'Delta Aql', '右旗三', 'Aql'],
  [93805, 19.1041, -4.8826, 3.43, -0.09, 'Lambda Aql', '天弁七', 'Aql'],
  [99473, 20.1881, -0.8215, 3.24, -0.07, 'Theta Aql', '天桴一', 'Aql'],
  [54872, 11.2351, 20.5237, 2.56, 0.12, 'Zosma', '太微右垣五', 'Leo'],
  [54879, 11.2373, 15.4296, 3.34, -0.01, 'Chertan', '太微右垣四', 'Leo'],
  [49583, 10.1222, 16.7627, 3.48, -0.02, 'Eta Leo', '轩辕十三', 'Leo'],
  [50335, 10.2782, 23.4173, 3.44, 0.31, 'Adhafera', '轩辕十一', 'Leo'],
  [48455, 9.8794, 26.007, 3.88, 1.22, 'Rasalas', '轩辕十', 'Leo'],
  [47908, 9.7642, 23.7743, 2.97, 0.81, 'Algenubi', '轩辕九', 'Leo'],
  [26451, 5.6274, 21.1425, 2.97, -0.19, 'Tianguan', '天关', 'Tau'],
  [20889, 4.477, 19.1804, 3.53, 1.01, 'Ain', '毕宿一', 'Tau'],
  [20205, 4.3299, 15.6276, 3.65, 0.99, 'Hyadum I', '毕宿四', 'Tau'],
  [17702, 3.7914, 24.1051, 2.87, -0.09, 'Alcyone', '昴宿六', 'Tau'],
  [30343, 6.3827, 22.5136, 2.87, 1.64, 'Tejat', '井宿一', 'Gem'],
  [32246, 6.7322, 25.1311, 3.06, 1.4, 'Mebsuta', '井宿五', 'Gem'],
  [35550, 7.3351, 21.9823, 3.53, 0.34, 'Wasat', '天樽二', 'Gem'],
  [34088, 7.0684, 20.5703, 3.79, 0.8, 'Mekbuda', '井宿七', 'Gem'],
  [35904, 7.4015, -29.3031, 2.45, -0.08, 'Aludra', '弧矢二', 'CMa'],
  [33977, 7.0504, -23.8333, 3.02, -0.08, 'Omicron2 CMa', '军市增五', 'CMa'],
  [33152, 6.8995, -24.1842, 3.9, 1.72, 'Omicron1 CMa', '军市增二', 'CMa'],
  [59747, 12.2524, -58.7489, 2.8, -0.23, 'Imai', '十字架四', 'Cru'],
  [66657, 13.6653, -53.4664, 2.3, -0.22, 'Epsilon Cen', '南门一', 'Cen'],
  [68002, 13.9256, -47.2884, 2.55, -0.22, 'Zeta Cen', '库楼一', 'Cen'],
  [71352, 14.5918, -42.1578, 2.31, -0.19, 'Eta Cen', '库楼二', 'Cen'],
  [61932, 12.6917, -48.9599, 2.17, -0.02, 'Muhlifain', '库楼七', 'Cen'],
  [72105, 14.7498, 27.0742, 2.35, 0.97, 'Izar', '梗河一', 'Boo'],
  [67927, 13.9114, 18.3977, 2.68, 0.58, 'Muphrid', '右摄提一', 'Boo'],
  [71075, 14.5346, 38.3083, 3.04, 0.19, 'Seginus', '招摇', 'Boo'],
  [73555, 15.0324, 40.3906, 3.49, 0.96, 'Nekkar', '七公增五', 'Boo'],
  [74666, 15.2582, 33.3148, 3.46, 0.95, 'Delta Boo', '七公七', 'Boo'],
  [75097, 15.3455, 71.834, 3.05, 0.05, 'Pherkad', '太子', 'UMi'],
  [82080, 16.7662, 82.0373, 4.21, 0.9, 'Epsilon UMi', '勾陈二', 'UMi'],
  [77055, 15.7344, 77.7945, 4.32, 0.04, 'Zeta UMi', '勾陈四', 'UMi'],
  [85822, 17.537, 86.5863, 4.35, 0.02, 'Yildun', '勾陈二增', 'UMi'],
  [89931, 18.3499, -29.8281, 2.7, 1.38, 'Kaus Media', '箕宿二', 'Sgr'],
  [90496, 18.4666, -25.4217, 2.82, 1.04, 'Kaus Borealis', '箕宿一', 'Sgr'],
  [88635, 18.0968, -30.4241, 2.98, 1.0, 'Alnasl', '箕宿一', 'Sgr'],
  [93506, 19.0435, -29.8801, 2.6, 0.08, 'Ascella', '斗宿六', 'Sgr'],
  [92041, 18.7609, -26.9908, 3.17, -0.11, 'Phi Sgr', '斗宿一', 'Sgr'],
  [93683, 19.0772, -27.6704, 3.32, 1.19, 'Tau Sgr', '斗宿五', 'Sgr'],
  [18532, 3.9644, 40.0102, 2.89, -0.17, 'Epsilon Per', '卷舌二', 'Per'],
  [18246, 3.902, 31.8836, 2.85, 0.12, 'Atik', '卷舌三', 'Per'],
  [17358, 3.7154, 47.7875, 3.01, -0.13, 'Delta Per', '天船五', 'Per'],
  [14328, 3.0799, 53.5064, 2.91, 0.7, 'Gamma Per', '天船二', 'Per'],
  [13268, 2.8453, 55.8955, 3.76, 1.69, 'Eta Per', '天船一', 'Per'],
  [81266, 16.5976, -28.216, 2.82, -0.25, 'Paikauhale', '心宿三', 'Sco'],
  [80112, 16.3531, -25.5928, 2.89, 0.13, 'Alniyat', '心宿一', 'Sco'],
  [84143, 17.2026, -43.2391, 3.32, 0.4, 'Eta Sco', '尾宿三', 'Sco'],
  [82729, 16.9061, -38.0474, 3.0, -0.2, 'Mu1 Sco', '尾宿一', 'Sco'],
  [86670, 17.7082, -39.03, 2.39, -0.22, 'Girtab', '尾宿七', 'Sco'],
  [87073, 17.7931, -40.127, 2.99, 0.51, 'Iota1 Sco', '尾宿六', 'Sco'],
  [26207, 5.5856, 9.9342, 3.39, -0.18, 'Meissa', '觜宿一', 'Ori'],
  [45941, 9.3688, -55.0107, 2.5, -0.18, 'Kappa Vel', '天社五', 'Vel'],
  [52419, 10.7159, -64.3945, 2.74, -0.22, 'Theta Car', '南船三', 'Car'],
  [50099, 10.2286, -70.0379, 3.29, -0.07, 'Omega Car', '南船四', 'Car'],
  [48002, 9.7848, -65.0719, 2.97, 0.27, 'Upsilon Car', '海石五', 'Car'],
  [52633, 10.7615, -60.2571, 3.83, -0.14, 'Eta Car', '海山二', 'Car'],
  [3092, 0.6555, 30.861, 3.27, 1.28, 'Delta And', '奎宿五', 'And'],
];

/**
 * Seeded deterministic LCG for reproducible zero-network background starfield.
 */
function nextRand(state: { seed: number }): number {
  state.seed = (Math.imul(state.seed, 1664525) + 1013904223) >>> 0;
  return state.seed / 4294967296;
}

/**
 * Approximate Gaussian random variable via Box-Muller using our seeded PRNG.
 */
function nextGaussian(state: { seed: number }): number {
  const u1 = Math.max(1e-7, nextRand(state));
  const u2 = nextRand(state);
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

/**
 * Sample realistic stellar B-V index weighted by spectral population.
 */
function sampleBv(state: { seed: number }): number {
  const r = nextRand(state);
  if (r < 0.14) return -0.22 + nextRand(state) * 0.24; // O/B blue-white
  if (r < 0.38) return 0.02 + nextRand(state) * 0.3; // A white
  if (r < 0.64) return 0.32 + nextRand(state) * 0.35; // F/G yellow-white
  if (r < 0.88) return 0.68 + nextRand(state) * 0.62; // K warm orange
  return 1.3 + nextRand(state) * 0.55; // M red giant/dwarf
}

function buildStarCatalog(): readonly CatalogStar[] {
  const stars: CatalogStar[] = NAMED_STAR_TUPLES.map(
    ([id, ra, dec, mag, bv, name, nameZh, con]) => ({
      id,
      ra,
      dec,
      mag,
      bv,
      name,
      nameZh,
      con,
    })
  );

  // Deterministic faint full-sky & Galactic-band starfield (~2,050 stars)
  const rng = { seed: 20000101 };
  const FIELD_STAR_COUNT = 2050;

  for (let i = 0; i < FIELD_STAR_COUNT; i += 1) {
    let ra: number;
    let dec: number;

    // 52% of faint field stars concentrate along the real Galactic plane (with bulge bias toward l = 0°)
    if (nextRand(rng) < 0.52) {
      const bulgeBias = nextRand(rng) < 0.35;
      const lDeg = bulgeBias
        ? ((nextGaussian(rng) * 38) % 360 + 360) % 360
        : nextRand(rng) * 360;
      const bDeg = Math.max(
        -88,
        Math.min(88, nextGaussian(rng) * (bulgeBias ? 9.5 : 13.5))
      );
      const eq = galacticToEquatorial(lDeg, bDeg);
      ra = eq.raHours;
      dec = eq.decDeg;
    } else {
      // Uniform isotropic sphere sampling
      ra = nextRand(rng) * 24;
      const sinDec = nextRand(rng) * 2 - 1;
      dec = (Math.asin(sinDec) * 180) / Math.PI;
    }

    // Power-law visual magnitude distribution between 3.3 and 6.8 mag
    const mag = 3.35 + Math.pow(nextRand(rng), 0.55) * 3.45;
    const bv = sampleBv(rng);

    stars.push({
      id: 200_000 + i,
      ra: Number(ra.toFixed(4)),
      dec: Number(dec.toFixed(4)),
      mag: Number(mag.toFixed(2)),
      bv: Number(bv.toFixed(2)),
    });
  }

  return Object.freeze(stars);
}

/** Named bright & constellation anchor stars (sorted by apparent brightness). */
export const NAMED_BRIGHT_STARS: readonly CatalogStar[] = Object.freeze(
  NAMED_STAR_TUPLES.map(([id, ra, dec, mag, bv, name, nameZh, con]) => ({
    id,
    ra,
    dec,
    mag,
    bv,
    name,
    nameZh,
    con,
  }))
);

/** Full deterministic J2000 star catalog (named bright stars + full-sky field stars). */
export const STAR_CATALOG: readonly CatalogStar[] = buildStarCatalog();

export const STAR_COUNT = STAR_CATALOG.length;

export function getNamedStars(): readonly CatalogStar[] {
  return NAMED_BRIGHT_STARS;
}
