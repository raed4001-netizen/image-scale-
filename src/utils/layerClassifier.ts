import type {
  CadCurvePrimitive,
  CadDetectedShape,
  CadLayerInfo,
  CadTextAnnotation,
  PageCalibration,
  PdfVectorSegment,
  ProjectLayerRole,
} from '../types/scalemeter';
import { getScaleFactorPerHeight, resolveMinorCadArcAngles } from './geometry';

/**
 * Canonical classification categories for CAD/PDF drawing layers.
 * Part 1 scores layer names using US National CAD Standard (NCS) rules plus
 * common English and Arabic HVAC abbreviations; Part 2 extracts geometric
 * evidence (concentric elbow arcs, parallel duct corridors, terminal blocks,
 * flex waves) and fuses it with name scores.
 */
export type LayerCategory =
  | 'Duct'
  | 'Fittings'
  | 'Flex'
  | 'Diffuser/Equipment'
  | 'Ignore';

export type LayerDictionarySource = 'NCS' | 'EN' | 'AR' | 'MIXED' | 'UNKNOWN';

export interface LayerClassificationScoreBreakdown {
  Duct: number;
  Fittings: number;
  Flex: number;
  'Diffuser/Equipment': number;
  Ignore: number;
}

export interface LayerGeometryMetrics {
  segmentCount: number;
  curveCount: number;
  arcCount: number;
  circleCount: number;
  shapeCount: number;
  textCount: number;
  parallelPairCount: number;
  parallelLengthIso: number;
  parallelLengthRatio: number;
  concentricArcPairCount: number;
  diffuserSymbolCount: number;
  flexWaveChainCount: number;
  periodicHatchStackCount: number;
  medianParallelWidthIso?: number;
  medianParallelWidthMm?: number;
  medianConcentricGapIso?: number;
  medianConcentricGapMm?: number;
}

export interface LayerGeometryScoringResult {
  geometryConfidence: number;
  geometryScores: LayerClassificationScoreBreakdown;
  metrics: LayerGeometryMetrics;
  reason: string;
}

export interface LayerGeometryContext {
  segments?: readonly PdfVectorSegment[];
  curves?: readonly CadCurvePrimitive[];
  shapes?: readonly CadDetectedShape[];
  textAnnotations?: readonly CadTextAnnotation[];
  aspectRatio?: number;
  calibration?: PageCalibration | null;
  /** Optional physical duct width bounds in mm when calibrated (default: 75..2600mm). */
  minDuctWidthMm?: number;
  maxDuctWidthMm?: number;
}

export interface LayerClassificationResult {
  layerName: string;
  layerIndex?: number;
  type: LayerCategory;
  /** Combined confidence in [0, 1] for the predicted `type`. */
  confidence: number;
  /** Name-only confidence in [0, 1] prior to geometry fusion. */
  nameConfidence: number;
  /** Geometry-only confidence in [0, 1] when geometry context is evaluated. */
  geometryConfidence?: number;
  /** Normalized per-category final (or name-only) scores in [0, 1]. */
  scores: LayerClassificationScoreBreakdown;
  /** Normalized per-category name-only scores in [0, 1]. */
  nameScores?: LayerClassificationScoreBreakdown;
  /** Normalized per-category geometry-only scores in [0, 1]. */
  geometryScores?: LayerClassificationScoreBreakdown;
  /** Extracted per-layer CAD geometry measurements (Part 2). */
  geometryMetrics?: LayerGeometryMetrics;
  matchedTokens: string[];
  source: LayerDictionarySource;
  reason: string;
}

interface DictionaryRule {
  id: string;
  category: LayerCategory;
  source: 'NCS' | 'EN' | 'AR';
  weight: number;
  /** Match against individual normalized tokens */
  tokens?: readonly string[];
  /** Match against full normalized string (uppercase ASCII or normalized Arabic) */
  patterns?: readonly RegExp[];
}

const CATEGORIES: readonly LayerCategory[] = [
  'Duct',
  'Fittings',
  'Flex',
  'Diffuser/Equipment',
  'Ignore',
];

/**
 * Normalizes Arabic text for resilient dictionary lookup:
 * strips tashkeel/tatweel, unifies alef variants, teh marbuta -> heh, alef maksura -> yeh.
 */
export function normalizeArabicLayerText(input: string): string {
  return (input || '')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .trim();
}

/**
 * Splits a CAD layer name into uppercase ASCII + normalized Arabic tokens
 * across separators and CamelCase boundaries.
 */
export function tokenizeLayerName(layerName: string): {
  raw: string;
  upper: string;
  normalizedAr: string;
  tokens: string[];
} {
  const raw = (layerName || '').trim();
  const camelSplit = raw
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2');
  const upper = camelSplit.toUpperCase();
  const normalizedAr = normalizeArabicLayerText(camelSplit);

  const rawTokens = normalizedAr
    .split(/[\s\-_./\\|:;,+()[\]{}]+/)
    .map((t) => t.trim())
    .filter(Boolean);

  const tokens = Array.from(
    new Set(
      rawTokens.map((tok) => {
        // Keep Arabic tokens as normalized Arabic, ASCII tokens uppercase
        return /[a-zA-Z]/.test(tok) ? tok.toUpperCase() : tok;
      })
    )
  );

  return { raw, upper, normalizedAr, tokens };
}

/**
 * US National CAD Standard (NCS v5/v6) Mechanical/HVAC layer patterns,
 * common English CAD abbreviations, and Arabic MEP layer naming conventions.
 */
const LAYER_NAME_RULES: readonly DictionaryRule[] = [
  // ---------------------------------------------------------------------------
  // 1. IGNORE: Non-duct disciplines, annotations, system layers, piping, arch
  // ---------------------------------------------------------------------------
  {
    id: 'NCS_SYSTEM_LAYERS',
    category: 'Ignore',
    source: 'NCS',
    weight: 0.98,
    tokens: ['0', 'DEFPOINTS', 'VIEWPORT', 'VPORT', 'MVPORT', 'ASHADE'],
    patterns: [/^0+$/],
  },
  {
    id: 'NCS_NON_HVAC_DISCIPLINE_PREFIX',
    category: 'Ignore',
    source: 'NCS',
    weight: 0.92,
    patterns: [
      /^(?:A|AR|ARCH|S|ST|STR|E|EL|ELEC|P|PL|PLMB|FP|FS|FA|C|CIV|L|LAND|G|GEN|T|TEL|I|ID|X|Z|V)-/,
      /^(?:A|S|E|P|C|G|L)[_-](?:WALL|DOOR|WIND|GRID|BEAM|COLS|SLAB|ANNO|NOTE|DIM|TEXT|TBLK|BORD|FLOR|CLNG|ROOF|PIPE|LITE|POWR)/,
    ],
  },
  {
    id: 'NCS_ANNOTATION_CODES',
    category: 'Ignore',
    source: 'NCS',
    weight: 0.95,
    tokens: [
      'ANNO',
      'NOTE',
      'NOTES',
      'TEXT',
      'TXT',
      'MTEXT',
      'DIM',
      'DIMS',
      'TAG',
      'TAGS',
      'LABL',
      'LABEL',
      'TITL',
      'TITLE',
      'TBLK',
      'BORD',
      'BORDER',
      'FRAM',
      'FRAME',
      'GRID',
      'AXIS',
      'AXES',
      'LEGD',
      'LEGEND',
      'SCHD',
      'SCHED',
      'SCHEDULE',
      'SYMB',
      'KEY',
      'REV',
      'REVS',
      'REVISION',
      'CLOUD',
      'HATCH',
      'PATT',
      'SHAD',
      'NPLT',
      'NOPLOT',
      'XREF',
      'BASE',
      'CALLOUT',
      'LEADER',
      'ID',
      'MARK',
      'ELEV',
      'FLOW',
      'CFM',
    ],
    patterns: [/(?:^|[-_])(ANNO|TEXT|TXT|DIM|DIMS|TAG|TAGS|NOTE|TBLK|NPLT|XREF|HATCH)(?:$|[-_])/],
  },
  {
    id: 'NCS_ARCH_STRUCT_ELEC_PLUMB_TOKENS',
    category: 'Ignore',
    source: 'NCS',
    weight: 0.92,
    tokens: [
      'WALL',
      'WALLS',
      'PART',
      'PARTITION',
      'DOOR',
      'DOORS',
      'DR',
      'WIND',
      'WINDOW',
      'WINDOWS',
      'GLAZ',
      'FURN',
      'FURNITURE',
      'CEIL',
      'CLNG',
      'CEILING',
      'FLOR',
      'FLOOR',
      'ROOF',
      'COLS',
      'COL',
      'COLUMN',
      'BEAM',
      'SLAB',
      'STAIR',
      'ELEVATOR',
      'ARCH',
      'STRUCT',
      'STR',
      'PIPE',
      'PIPES',
      'PIPING',
      'PLUMB',
      'PLBG',
      'SAN',
      'SANI',
      'SANITARY',
      'DOMW',
      'CW',
      'HW',
      'HWS',
      'HWR',
      'CHW',
      'CHWS',
      'CHWR',
      'CWS',
      'CWR',
      'COND',
      'CONDENSATE',
      'DRAIN',
      'REFR',
      'REFRIG',
      'SPRN',
      'SPRINKLER',
      'FIRE',
      'HYDRANT',
      'ELEC',
      'POWR',
      'POWER',
      'LITE',
      'LIGHTING',
      'TRAY',
      'CABLE',
      'CONDUIT',
      'ROOM',
      'SPACE',
      'INSUL',
      'INSL',
      'INSULATION',
    ],
  },
  {
    id: 'AR_IGNORE_TOKENS',
    category: 'Ignore',
    source: 'AR',
    weight: 0.93,
    tokens: [
      'معماري',
      'انشائي',
      'حوائط',
      'حائط',
      'جدار',
      'جدران',
      'ابواب',
      'باب',
      'شبابيك',
      'شباك',
      'نوافذ',
      'اثاث',
      'سقف',
      'اسقف',
      'اعمده',
      'عمود',
      'كمرات',
      'محاور',
      'محور',
      'شبكه',
      'نص',
      'نصوص',
      'كتابه',
      'ابعاد',
      'تسميات',
      'ملاحظات',
      'اطار',
      'برواز',
      'جدول',
      'مواسير',
      'ماسوره',
      'انابيب',
      'صرف',
      'مياه',
      'تغذيه_مياه',
      'حريق',
      'رشاشات',
      'كهرباء',
      'اضاءه',
      'اناره',
      'تهشير',
      'هاتش',
      'عزل',
    ],
    patterns: [/مجرى\s*مياه|شبكه\s*مياه|خطوط\s*صرف|مواسير\s*تبريد/],
  },

  // ---------------------------------------------------------------------------
  // 2. FLEX: Flexible ducting & connectors
  // ---------------------------------------------------------------------------
  {
    id: 'NCS_FLEX_CODES',
    category: 'Flex',
    source: 'NCS',
    weight: 0.96,
    tokens: ['DFLX', 'FLXD', 'FLEX', 'FLX'],
    patterns: [
      /(?:^|[-_])(DFLX|FLXD|FLEX|FLX)(?:$|[-_\d])/,
      /M[-_](?:HVAC[-_])?(?:SA|RA|EA|FA|OA|DUCT)[-_]?(?:DFLX|FLEX|FLX)/,
    ],
  },
  {
    id: 'EN_FLEX_TERMS',
    category: 'Flex',
    source: 'EN',
    weight: 0.94,
    tokens: ['FLEXIBLE', 'FLEXDUCT', 'SEMIRIGID', 'CANVAS'],
    patterns: [/FLEX[\s_-]*DUCT|FLEXIBLE[\s_-]*(DUCT|CONN)/],
  },
  {
    id: 'AR_FLEX_TERMS',
    category: 'Flex',
    source: 'AR',
    weight: 0.95,
    tokens: ['فلكس', 'فليكس', 'فلكسبل', 'فليكسبل', 'مرن', 'مرنه'],
    patterns: [/دكت\s*مرن|مجرى\s*مرن|وصله\s*مرنه/],
  },

  // ---------------------------------------------------------------------------
  // 3. FITTINGS: Elbows, reducers, dampers, tees, transitions, silencers
  // ---------------------------------------------------------------------------
  {
    id: 'NCS_FITTINGS_CODES',
    category: 'Fittings',
    source: 'NCS',
    weight: 0.95,
    tokens: [
      'FITT',
      'FITG',
      'FTG',
      'FTGS',
      'ELBW',
      'RDCR',
      'TRNS',
      'OFST',
      'DAMP',
      'DMPR',
      'DMP',
      'VCD',
      'FSD',
      'NRD',
      'BDD',
      'SLNC',
      'ATTN',
      'VANE',
    ],
    patterns: [
      /(?:^|[-_])(FITT|FTG|FITG|ELBW|RDCR|TRNS|OFST|DAMP|DMPR|VCD|FSD|SLNC|ATTN)(?:$|[-_])/,
      /M[-_](?:HVAC[-_])?(?:DUCT|SA|RA|EA|FA)[-_](?:FITT|DAMP|DMPR|ACCS)/,
    ],
  },
  {
    id: 'EN_FITTINGS_TERMS',
    category: 'Fittings',
    source: 'EN',
    weight: 0.93,
    tokens: [
      'FITTING',
      'FITTINGS',
      'ELBOW',
      'ELBOWS',
      'BEND',
      'BENDS',
      'REDUCER',
      'REDUCERS',
      'TRANSITION',
      'TRANSITIONS',
      'OFFSET',
      'OFFSETS',
      'TEE',
      'TEES',
      'WYE',
      'WYES',
      'TAKEOFF',
      'COLLAR',
      'SHOE',
      'BOOT',
      'DAMPER',
      'DAMPERS',
      'SPLITTER',
      'VANES',
      'ENDCAP',
      'CAP',
      'SILENCER',
      'ATTENUATOR',
      'ACCESSORY',
      'ACCESSORIES',
      'ACCS',
    ],
    patterns: [
      /FIRE[\s_-]*DAMPER|SMOKE[\s_-]*DAMPER|VOLUME[\s_-]*DAMPER|TURNING[\s_-]*VANE|SOUND[\s_-]*TRAP|ACCESS[\s_-]*DOOR/,
    ],
  },
  {
    id: 'AR_FITTINGS_TERMS',
    category: 'Fittings',
    source: 'AR',
    weight: 0.94,
    tokens: [
      'قطع',
      'كوع',
      'كيعان',
      'نقاص',
      'نقص',
      'مسلوب',
      'تحويله',
      'تخفيض',
      'مشترك',
      'دمبر',
      'دامبر',
      'مخمد',
      'بوابه',
      'اكسسوار',
      'اكسسوارات',
      'ملحقات',
    ],
    patterns: [/مخمد\s*حريق|ريش\s*توجيه|كاتم\s*صوت|غطاء\s*نهايه/],
  },

  // ---------------------------------------------------------------------------
  // 4. DIFFUSER / EQUIPMENT: Air terminals, grilles, AHUs, VAVs, fans
  // ---------------------------------------------------------------------------
  {
    id: 'NCS_DIFFUSER_EQUIPMENT_CODES',
    category: 'Diffuser/Equipment',
    source: 'NCS',
    weight: 0.96,
    tokens: [
      'CDFF',
      'DIFF',
      'GRIL',
      'GRLL',
      'REG',
      'LOUV',
      'LVRS',
      'EQPM',
      'EQPT',
      'EQUIP',
      'MACH',
      'AHU',
      'FAHU',
      'MAU',
      'FCU',
      'VAV',
      'CAV',
      'ERV',
      'HRV',
      'RTU',
      'CRAC',
      'CHLR',
      'CHIL',
      'EF',
      'SF',
      'RF',
      'KEX',
      'SAD',
      'RAD',
      'EAD',
      'FAD',
      'OAD',
      'SAG',
      'RAG',
      'EAG',
      'FAG',
      'SAR',
      'RAR',
      'THERM',
      'TSTAT',
      'STAT',
    ],
    patterns: [
      /(?:^|[-_])(CDFF|DIFF|GRIL|GRLL|EQPM|EQPT|MACH|AHU|FAHU|FCU|VAV|CAV|RTU|SAD|RAD|EAD|FAD)(?:$|[-_\d])/,
      /M[-_](?:HVAC[-_])?(?:CDFF|DIFF|GRIL|EQPM|EQPT|MACH|VAV|AHU|FCU)/,
    ],
  },
  {
    id: 'EN_DIFFUSER_EQUIPMENT_TERMS',
    category: 'Diffuser/Equipment',
    source: 'EN',
    weight: 0.94,
    tokens: [
      'DIFFUSER',
      'DIFFUSERS',
      'GRILLE',
      'GRILLES',
      'GRILL',
      'REGISTER',
      'REGISTERS',
      'LOUVER',
      'LOUVERS',
      'LOUVRE',
      'LOUVRES',
      'SWIRL',
      'SLOT',
      'PLENUM',
      'EQUIPMENT',
      'CHILLER',
      'CHILLERS',
      'FAN',
      'FANS',
      'BLOWER',
      'UNIT',
      'UNITS',
      'PUMP',
      'PUMPS',
      'BOILER',
      'COIL',
      'HEATER',
      'CASSETTE',
      'SPLIT',
      'THERMOSTAT',
      'TERMINAL',
      'TERMINALS',
      'NOZZLE',
    ],
    patterns: [
      /AIR[\s_-]*TERMINAL|AIR[\s_-]*HANDLING|FAN[\s_-]*COIL|EXHAUST[\s_-]*FAN|SUPPLY[\s_-]*FAN|JET[\s_-]*FAN|LINEAR[\s_-]*SLOT|DISC[\s_-]*VALVE/,
    ],
  },
  {
    id: 'AR_DIFFUSER_EQUIPMENT_TERMS',
    category: 'Diffuser/Equipment',
    source: 'AR',
    weight: 0.95,
    tokens: [
      'مخارج',
      'مخرج',
      'دفيوزر',
      'دفيوزرات',
      'جريله',
      'جريلات',
      'قريله',
      'ناشر',
      'لوفر',
      'ماكينه',
      'ماكينات',
      'معدات',
      'معده',
      'وحده',
      'وحدات',
      'مناوله',
      'مروحه',
      'مراوح',
      'شيلر',
      'ثرموستات',
      'بوكس',
    ],
    patterns: [/مخرج\s*هواء|مخارج\s*هواء|وحده\s*مناوله|وحدات\s*تكييف|صندوق\s*متغير/],
  },

  // ---------------------------------------------------------------------------
  // 5. DUCT: Supply, return, exhaust, fresh/outside air, main/branch ductwork
  // ---------------------------------------------------------------------------
  {
    id: 'NCS_EXPLICIT_DUCT_CODES',
    category: 'Duct',
    source: 'NCS',
    weight: 0.96,
    tokens: ['DUCT', 'DUCTS', 'DUCTWORK', 'DUCTING', 'MDCT', 'HDCT', 'SDCT', 'RDCT', 'EDCT', 'FDCT'],
    patterns: [
      /^(?:M|MD|H|HV|ME)[-_](?:HVAC[-_])?(?:SA|RA|EA|FA|OA|MA|EXH|SUP|RET|FRSH)?[-_]?DUCT(?:$|[-_])/,
      /^(?:M|H)[-_]DUCT(?:[-_](?:SUPP|RETN|EXHS|FRSH|MAIN|BRCH|RECT|RNDR|OVAL|SMK))?$/,
    ],
  },
  {
    id: 'NCS_HVAC_AIR_STREAM_CODES',
    category: 'Duct',
    source: 'NCS',
    weight: 0.86,
    tokens: [
      'SA',
      'RA',
      'EA',
      'FA',
      'OA',
      'MA',
      'SUPP',
      'SUP',
      'RETN',
      'RET',
      'EXHS',
      'EXH',
      'FRSH',
      'OAIR',
      'SMK',
      'SMOKE',
      'HVAC',
    ],
    patterns: [
      /^(?:M|H|HV|ME)[-_](?:HVAC[-_])?(?:SA|RA|EA|FA|OA|SUPP|RETN|EXHS|FRSH|SMK)(?:$|[-_\d])/,
      /^(?:SA|RA|EA|FA|OA)[-_]?(?:\d+|MAIN|BRCH|DUCT)?$/,
    ],
  },
  {
    id: 'EN_DUCT_TERMS',
    category: 'Duct',
    source: 'EN',
    weight: 0.85,
    tokens: [
      'SUPPLY',
      'RETURN',
      'EXHAUST',
      'FRESH',
      'OUTSIDE',
      'OUTDOOR',
      'INTAKE',
      'MAKEUP',
      'TRUNK',
      'MAIN',
      'BRANCH',
      'RISER',
      'RECTANGULAR',
      'RECT',
      'ROUND',
      'SPIRAL',
      'GALVANIZED',
      'SHEETMETAL',
      'AIRWAY',
      'VENTILATION',
      'VENT',
    ],
    patterns: [
      /SUPPLY[\s_-]*AIR|RETURN[\s_-]*AIR|EXHAUST[\s_-]*AIR|FRESH[\s_-]*AIR|OUTSIDE[\s_-]*AIR|MAIN[\s_-]*DUCT|BRANCH[\s_-]*DUCT|KITCHEN[\s_-]*EXHAUST|SMOKE[\s_-]*EXTRACT/,
    ],
  },
  {
    id: 'AR_DUCT_TERMS',
    category: 'Duct',
    source: 'AR',
    weight: 0.94,
    tokens: [
      'دكت',
      'الدكت',
      'مجاري',
      'مجري',
      'صاج',
      'تكييف',
      'تغذيه',
      'امداد',
      'راجع',
      'عائد',
      'طرد',
      'عادم',
      'سحب',
      'فريش',
      'نقي',
      'ترانك',
      'تهويه',
    ],
    patterns: [/مجاري\s*هواء|مجري\s*هواء|هواء\s*تغذيه|هواء\s*راجع|هواء\s*نقي|هواء\s*فريش|دكت\s*صاج/],
  },
];

function clamp01(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.max(0, Math.min(1, val));
}

function round2(val: number): number {
  return Math.round(clamp01(val) * 100) / 100;
}

/**
 * Classifies a CAD/PDF layer using its name against the NCS + English + Arabic dictionary.
 * Designed so non-duct disciplines, annotations (`TEXT`, `TAG`, `DIM`, `ANNO`),
 * flexible ducts, fittings, and diffusers/equipment correctly take precedence over
 * bare stream tokens like `SA`/`RA`/`DUCT`.
 */
export function classifyLayerByName(
  layerName: string,
  layerIndex?: number
): LayerClassificationResult {
  const { raw, upper, normalizedAr, tokens } = tokenizeLayerName(layerName);

  const scores: LayerClassificationScoreBreakdown = {
    Duct: 0,
    Fittings: 0,
    Flex: 0,
    'Diffuser/Equipment': 0,
    Ignore: 0,
  };

  if (!raw) {
    return {
      layerName: raw,
      layerIndex,
      type: 'Ignore',
      confidence: 0.9,
      nameConfidence: 0.9,
      scores: { ...scores, Ignore: 0.9 },
      matchedTokens: [],
      source: 'UNKNOWN',
      reason: 'Empty layer name defaults to Ignore',
    };
  }

  const matchedTokensSet = new Set<string>();
  const matchedSources = new Set<'NCS' | 'EN' | 'AR'>();
  const matchedRuleIds: string[] = [];

  for (const rule of LAYER_NAME_RULES) {
    let hit = false;
    const ruleTokens: string[] = [];

    if (rule.tokens) {
      for (const tok of tokens) {
        if (rule.tokens.includes(tok)) {
          hit = true;
          ruleTokens.push(tok);
        }
      }
    }

    if (rule.patterns) {
      const targetStr = rule.source === 'AR' ? normalizedAr : upper;
      for (const re of rule.patterns) {
        if (re.test(targetStr)) {
          hit = true;
        }
      }
    }

    if (hit) {
      matchedRuleIds.push(rule.id);
      matchedSources.add(rule.source);
      for (const rt of ruleTokens) matchedTokensSet.add(rt);
      // Diminishing additive evidence capped at 1.0, preserving strongest weight
      const prev = scores[rule.category];
      const next = Math.min(1, Math.max(prev, rule.weight) + (prev > 0 ? 0.04 : 0));
      scores[rule.category] = next;
    }
  }

  // Disambiguation & hierarchy adjustments:
  // 1) Annotations / non-duct disciplines ("M-SA-TEXT", "M-DUCT-TAG", "M-SA-DIM", "P-PIPE")
  //    must resolve to Ignore even if they mention "SA" or "DUCT".
  const hasIgnoreAnnoOrSystem = matchedRuleIds.some(
    (id) =>
      id === 'NCS_SYSTEM_LAYERS' ||
      id === 'NCS_ANNOTATION_CODES' ||
      id === 'NCS_NON_HVAC_DISCIPLINE_PREFIX' ||
      id === 'NCS_ARCH_STRUCT_ELEC_PLUMB_TOKENS' ||
      id === 'AR_IGNORE_TOKENS'
  );
  const hasExplicitDuctWord =
    matchedRuleIds.includes('NCS_EXPLICIT_DUCT_CODES') ||
    matchedRuleIds.includes('AR_DUCT_TERMS');
  const hasExplicitFittingsWord =
    matchedRuleIds.includes('NCS_FITTINGS_CODES') ||
    matchedRuleIds.includes('EN_FITTINGS_TERMS') ||
    matchedRuleIds.includes('AR_FITTINGS_TERMS');

  // Words like FIRE / حريق mean "Fire Damper" or "Fire Rated Duct" when paired with
  // damper/fitting/duct terms (unless annotation, piping, sprinkler, or non-HVAC prefix is also present).
  const FIRE_QUALIFIER_TOKENS = new Set(['FIRE', 'حريق']);
  const FIRE_SUPPRESSION_OR_PIPE_TOKENS = new Set([
    'SPRN',
    'SPRINKLER',
    'HYDRANT',
    'PIPE',
    'PIPES',
    'PIPING',
    'رشاشات',
    'مواسير',
    'ماسوره',
    'انابيب',
    'صرف',
    'مياه',
    'ANNO',
    'TEXT',
    'TXT',
    'DIM',
    'DIMS',
    'TAG',
    'TAGS',
    'NOTE',
    'NOTES',
    'WALL',
    'DOOR',
    'CHW',
    'نص',
    'نصوص',
    'كتابه',
    'ابعاد',
    'تسميات',
    'ملاحظات',
    'حوائط',
    'معماري',
  ]);
  const isFireDamperOrRatedDuctCombo =
    !matchedRuleIds.includes('NCS_SYSTEM_LAYERS') &&
    !matchedRuleIds.includes('NCS_ANNOTATION_CODES') &&
    !matchedRuleIds.includes('NCS_NON_HVAC_DISCIPLINE_PREFIX') &&
    (hasExplicitFittingsWord || hasExplicitDuctWord) &&
    tokens.some((t) => FIRE_QUALIFIER_TOKENS.has(t)) &&
    !tokens.some((t) => FIRE_SUPPRESSION_OR_PIPE_TOKENS.has(t));

  if (hasIgnoreAnnoOrSystem && isFireDamperOrRatedDuctCombo) {
    scores.Ignore = Math.min(scores.Ignore, 0.25);
  } else if (hasIgnoreAnnoOrSystem) {
    // Explicit annotation/piping/arch markers strongly override generic HVAC terms.
    scores.Duct = Math.min(scores.Duct, 0.25);
    scores.Flex = Math.min(scores.Flex, 0.25);
    scores.Fittings = Math.min(scores.Fittings, 0.25);
    scores['Diffuser/Equipment'] = Math.min(scores['Diffuser/Equipment'], 0.25);
    scores.Ignore = Math.max(scores.Ignore, 0.9);
  }

  // 2) Within HVAC layers, Flex / Fittings / Diffuser/Equipment markers are more specific
  //    than generic duct/stream words ("M-DUCT-FLEX" -> Flex, "M-SA-DIFF" -> Diffuser/Equipment,
  //    "M-DUCT-FITT" -> Fittings).
  if (!hasIgnoreAnnoOrSystem) {
    if (scores.Flex >= 0.85) {
      scores.Duct = Math.min(scores.Duct, 0.35);
    }
    if (scores['Diffuser/Equipment'] >= 0.85) {
      scores.Duct = Math.min(scores.Duct, 0.35);
    }
    if (scores.Fittings >= 0.85) {
      scores.Duct = Math.min(scores.Duct, 0.4);
    }
  }

  // 3) Check if nothing matched at all -> low-confidence Ignore so Part 2 geometry can rescue it
  const totalSignal = CATEGORIES.reduce((sum, c) => sum + scores[c], 0);
  if (totalSignal <= 0) {
    return {
      layerName: raw,
      layerIndex,
      type: 'Ignore',
      confidence: 0.25,
      nameConfidence: 0.25,
      scores: {
        Duct: 0.15,
        Fittings: 0.1,
        Flex: 0.05,
        'Diffuser/Equipment': 0.1,
        Ignore: 0.25,
      },
      matchedTokens: [],
      source: 'UNKNOWN',
      reason: 'No NCS, English, or Arabic keyword matched (low-confidence Ignore)',
    };
  }

  // Determine winning category
  let bestCategory: LayerCategory = 'Ignore';
  let bestScore = -1;
  // Tie-break order favors specific HVAC subtypes over Ignore/Duct when exact tie occurs
  const priorityOrder: readonly LayerCategory[] = [
    'Ignore',
    'Flex',
    'Diffuser/Equipment',
    'Fittings',
    'Duct',
  ];
  for (const cat of priorityOrder) {
    if (scores[cat] >= bestScore) {
      bestScore = scores[cat];
      bestCategory = cat;
    }
  }

  // Compute margin-adjusted confidence in [0, 1]
  let runnerUp = 0;
  for (const cat of CATEGORIES) {
    if (cat !== bestCategory && scores[cat] > runnerUp) {
      runnerUp = scores[cat];
    }
  }
  const ambiguityPenalty = runnerUp > 0.45 ? Math.min(0.18, (runnerUp - 0.35) * 0.25) : 0;
  const confidence = round2(clamp01(bestScore - ambiguityPenalty));

  const normalizedScores: LayerClassificationScoreBreakdown = {
    Duct: round2(scores.Duct),
    Fittings: round2(scores.Fittings),
    Flex: round2(scores.Flex),
    'Diffuser/Equipment': round2(scores['Diffuser/Equipment']),
    Ignore: round2(scores.Ignore),
  };

  let source: LayerDictionarySource = 'UNKNOWN';
  if (matchedSources.size === 1) {
    source = Array.from(matchedSources)[0];
  } else if (matchedSources.size > 1) {
    source = 'MIXED';
  }

  return {
    layerName: raw,
    layerIndex,
    type: bestCategory,
    confidence,
    nameConfidence: confidence,
    scores: normalizedScores,
    nameScores: normalizedScores,
    matchedTokens: Array.from(matchedTokensSet),
    source,
    reason:
      matchedRuleIds.length > 0
        ? `Matched ${matchedRuleIds.join(', ')}`
        : 'Classified by name dictionary',
  };
}

/**
 * Classifies an array of CAD layers using the name dictionary.
 */
export function classifyLayersByName(
  layers: readonly Pick<CadLayerInfo, 'index' | 'name'>[]
): LayerClassificationResult[] {
  return layers.map((layer) => classifyLayerByName(layer.name, layer.index));
}

// =============================================================================
// PART 2: CAD GEOMETRY SCORING (CONCENTRIC ARCS, PARALLEL DUCT WALLS, BLOCKS)
// =============================================================================

interface NormalizedSegmentGeom {
  idx: number;
  mx: number;
  my: number;
  ux: number;
  uy: number;
  ax1: number;
  ay1: number;
  ax2: number;
  ay2: number;
  len: number;
}

function medianNumber(values: number[]): number | undefined {
  if (values.length === 0) return undefined;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) * 0.5;
}

function resolveWidthBoundsIso(context: LayerGeometryContext): {
  aspect: number;
  mmPerHeight: number | null;
  minWidthIso: number;
  maxWidthIso: number;
  minSegLenIso: number;
} {
  const cal = context.calibration ?? null;
  const aspect = Math.max(
    0.1,
    cal && cal.pageHeightPx > 0
      ? cal.pageWidthPx / Math.max(1, cal.pageHeightPx)
      : context.aspectRatio || 1
  );
  const mmPerHeight = cal ? getScaleFactorPerHeight(cal, 'mm') : null;
  if (mmPerHeight && mmPerHeight > 0) {
    const minMm = context.minDuctWidthMm ?? 75;
    const maxMm = context.maxDuctWidthMm ?? 2600;
    const minWidthIso = Math.max(0.00025, minMm / mmPerHeight);
    const maxWidthIso = Math.min(0.45, Math.max(minWidthIso * 2.5, maxMm / mmPerHeight));
    const minSegLenIso = Math.max(0.0006, 40 / mmPerHeight);
    return { aspect, mmPerHeight, minWidthIso, maxWidthIso, minSegLenIso };
  }
  return {
    aspect,
    mmPerHeight: null,
    minWidthIso: 0.0012,
    maxWidthIso: 0.075,
    minSegLenIso: 0.0012,
  };
}

/**
 * Counts paired concentric elbow arcs inside a layer's curve list:
 * - centers within concentric tolerance
 * - radial gap delta-r within realistic duct width
 * - overlapping angular sector + compatible elbow sweep (12..155 deg)
 * - realistic centerline radius-to-width elbow ratio (0.45 <= R_cl / W <= 6.0)
 */
function detectConcentricElbowArcPairsInLayer(
  curves: readonly CadCurvePrimitive[],
  aspect: number,
  minWidthIso: number,
  maxWidthIso: number,
  mmPerHeight: number | null
): {
  concentricArcPairCount: number;
  arcCount: number;
  circleCount: number;
  medianConcentricGapIso?: number;
  medianConcentricGapMm?: number;
} {
  let circleCount = 0;
  const arcs: Array<{
    curve: CadCurvePrimitive;
    rIso: number;
    startAngle: number;
    endAngle: number;
    midAngle: number;
    sweepDeg: number;
  }> = [];

  for (let i = 0; i < curves.length; i++) {
    const c = curves[i];
    if (c.kind === 'CIRCLE') {
      circleCount++;
      continue;
    }
    if (c.kind !== 'ARC') continue;
    const rIso = (c.rx * aspect + c.ry) * 0.5;
    if (!Number.isFinite(rIso) || rIso <= 0.0003 || rIso > 0.5) continue;
    const resolved = resolveMinorCadArcAngles(c.startAngle, c.endAngle);
    const sweepDeg = (resolved.sweepRad * 180) / Math.PI;
    if (sweepDeg < 12 || sweepDeg > 160) continue;
    arcs.push({
      curve: c,
      rIso,
      startAngle: resolved.startAngle,
      endAngle: resolved.endAngle,
      midAngle: (resolved.startAngle + resolved.endAngle) * 0.5,
      sweepDeg,
    });
  }

  if (arcs.length < 2) {
    return {
      concentricArcPairCount: 0,
      arcCount: arcs.length,
      circleCount,
    };
  }

  // Spatial center binning for fast concentric lookup
  const cellSize = Math.max(0.02, Math.min(0.15, maxWidthIso * 1.1));
  const centerBins = new Map<string, number[]>();
  for (let i = 0; i < arcs.length; i++) {
    const gx = Math.floor((arcs[i].curve.cx * aspect) / cellSize);
    const gy = Math.floor(arcs[i].curve.cy / cellSize);
    const key = `${gx},${gy}`;
    let bucket = centerBins.get(key);
    if (!bucket) {
      bucket = [];
      centerBins.set(key, bucket);
    }
    bucket.push(i);
  }

  const used = new Set<number>();
  const gapsIso: number[] = [];
  let pairCount = 0;

  for (let i = 0; i < arcs.length; i++) {
    if (used.has(i)) continue;
    const a = arcs[i];
    const centerTol = Math.max(0.0018, a.rIso * 0.16);
    const span = Math.max(1, Math.ceil(centerTol / cellSize));
    const gx0 = Math.floor((a.curve.cx * aspect) / cellSize);
    const gy0 = Math.floor(a.curve.cy / cellSize);

    let bestJ = -1;
    let bestScore = Infinity;
    let bestGap = 0;

    for (let dx = -span; dx <= span; dx++) {
      for (let dy = -span; dy <= span; dy++) {
        const list = centerBins.get(`${gx0 + dx},${gy0 + dy}`);
        if (!list) continue;
        for (let k = 0; k < list.length; k++) {
          const j = list[k];
          if (j === i || used.has(j)) continue;
          const b = arcs[j];
          const centerDist = Math.hypot(
            (b.curve.cx - a.curve.cx) * aspect,
            b.curve.cy - a.curve.cy
          );
          if (centerDist > centerTol) continue;

          const gap = Math.abs(b.rIso - a.rIso);
          if (gap < minWidthIso * 0.7 || gap > maxWidthIso * 1.15) continue;

          const rCl = (a.rIso + b.rIso) * 0.5;
          const radiusToWidth = rCl / Math.max(1e-6, gap);
          if (radiusToWidth < 0.45 || radiusToWidth > 6.5) continue;

          if (Math.abs(a.sweepDeg - b.sweepDeg) > 20) continue;
          const midDiff = Math.abs(
            Math.atan2(
              Math.sin(a.midAngle - b.midAngle),
              Math.cos(a.midAngle - b.midAngle)
            )
          );
          if (midDiff > 0.48) continue; // > ~27.5 deg angular offset -> not a concentric elbow pair

          const score = gap + centerDist * 4;
          if (score < bestScore) {
            bestScore = score;
            bestJ = j;
            bestGap = gap;
          }
        }
      }
    }

    if (bestJ >= 0) {
      used.add(i);
      used.add(bestJ);
      pairCount++;
      gapsIso.push(bestGap);
    }
  }

  const medianConcentricGapIso = medianNumber(gapsIso);
  const medianConcentricGapMm =
    medianConcentricGapIso !== undefined && mmPerHeight && mmPerHeight > 0
      ? Math.round(medianConcentricGapIso * mmPerHeight)
      : undefined;

  return {
    concentricArcPairCount: pairCount,
    arcCount: arcs.length,
    circleCount,
    medianConcentricGapIso,
    medianConcentricGapMm,
  };
}

/**
 * Counts parallel duct wall pairs at realistic duct widths and detects
 * periodic hatch/grid stacks vs flex zig-zags vs crossed diffuser X-patterns.
 */
function analyzeLayerSegmentsGeometry(
  rawSegments: readonly PdfVectorSegment[],
  aspect: number,
  minWidthIso: number,
  maxWidthIso: number,
  minSegLenIso: number,
  mmPerHeight: number | null
): {
  parallelPairCount: number;
  parallelLengthIso: number;
  parallelLengthRatio: number;
  periodicHatchStackCount: number;
  flexWaveChainCount: number;
  xCrossSymbolCount: number;
  medianParallelWidthIso?: number;
  medianParallelWidthMm?: number;
} {
  if (rawSegments.length === 0) {
    return {
      parallelPairCount: 0,
      parallelLengthIso: 0,
      parallelLengthRatio: 0,
      periodicHatchStackCount: 0,
      flexWaveChainCount: 0,
      xCrossSymbolCount: 0,
    };
  }

  // Cap processing work evenly across ultra-dense sheets while preserving spatial locality
  const step = rawSegments.length > 2500 ? Math.ceil(rawSegments.length / 2500) : 1;
  const segs: NormalizedSegmentGeom[] = [];
  let totalSegLenIso = 0;
  let shortFlexCandidates = 0;

  for (let i = 0; i < rawSegments.length; i += step) {
    const s = rawSegments[i];
    const ax1 = s.p1.x * aspect;
    const ay1 = s.p1.y;
    const ax2 = s.p2.x * aspect;
    const ay2 = s.p2.y;
    const dx = ax2 - ax1;
    const dy = ay2 - ay1;
    const len = Math.hypot(dx, dy);
    if (!Number.isFinite(len) || len <= 1e-6) continue;
    totalSegLenIso += len;

    if (len < Math.max(minSegLenIso * 2.2, minWidthIso * 1.4)) {
      shortFlexCandidates++;
    }
    if (len < minSegLenIso) continue;

    segs.push({
      idx: segs.length,
      mx: (ax1 + ax2) * 0.5,
      my: (ay1 + ay2) * 0.5,
      ux: dx / len,
      uy: dy / len,
      ax1,
      ay1,
      ax2,
      ay2,
      len,
    });
  }

  // Detect flex-like clusters: many tiny connected/dense non-corridor segments
  const flexWaveChainCount =
    rawSegments.length >= 12 &&
    shortFlexCandidates / Math.max(1, Math.ceil(rawSegments.length / step)) >= 0.72
      ? Math.max(1, Math.floor(shortFlexCandidates / 10))
      : 0;

  if (segs.length < 2) {
    return {
      parallelPairCount: 0,
      parallelLengthIso: 0,
      parallelLengthRatio: 0,
      periodicHatchStackCount: 0,
      flexWaveChainCount,
      xCrossSymbolCount: 0,
    };
  }

  const cellSize = Math.max(0.015, Math.min(0.16, maxWidthIso * 1.15));
  const grid = new Map<string, number[]>();
  for (let i = 0; i < segs.length; i++) {
    const g = segs[i];
    const minCx = Math.floor(Math.min(g.ax1, g.ax2) / cellSize);
    const maxCx = Math.floor(Math.max(g.ax1, g.ax2) / cellSize);
    const minCy = Math.floor(Math.min(g.ay1, g.ay2) / cellSize);
    const maxCy = Math.floor(Math.max(g.ay1, g.ay2) / cellSize);
    if ((maxCx - minCx + 1) * (maxCy - minCy + 1) > 24) {
      const mcx = Math.floor(g.mx / cellSize);
      const mcy = Math.floor(g.my / cellSize);
      const mk = `${mcx},${mcy}`;
      const list = grid.get(mk);
      if (list) list.push(i);
      else grid.set(mk, [i]);
      continue;
    }
    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cy = minCy; cy <= maxCy; cy++) {
        const key = `${cx},${cy}`;
        const list = grid.get(key);
        if (list) list.push(i);
        else grid.set(key, [i]);
      }
    }
  }

  const paired = new Set<number>();
  const parallelWidthsIso: number[] = [];
  let parallelPairCount = 0;
  let parallelLengthIso = 0;
  let periodicHatchStackCount = 0;
  let xCrossSymbolCount = 0;

  const span = Math.max(1, Math.ceil(maxWidthIso / cellSize));
  const neighborSeenStamp = new Int32Array(segs.length);
  let stamp = 1;

  for (let i = 0; i < segs.length; i++) {
    const a = segs[i];
    const cx0 = Math.floor(a.mx / cellSize);
    const cy0 = Math.floor(a.my / cellSize);
    stamp++;

    let bestMateIdx = -1;
    let bestMateWidth = 0;
    let bestMateScore = Infinity;
    let bestOverlap = 0;
    const parallelOffsets: number[] = [];

    for (let dx = -span; dx <= span; dx++) {
      for (let dy = -span; dy <= span; dy++) {
        const list = grid.get(`${cx0 + dx},${cy0 + dy}`);
        if (!list) continue;
        for (let k = 0; k < list.length; k++) {
          const j = list[k];
          if (j === i || neighborSeenStamp[j] === stamp) continue;
          neighborSeenStamp[j] = stamp;

          const b = segs[j];
          const dot = a.ux * b.ux + a.uy * b.uy;
          const absDot = Math.abs(dot);

          // Check X-cross diffuser diagonal pattern (two nearly orthogonal short equal segments crossing near midpoint)
          if (
            j > i &&
            absDot < 0.35 &&
            a.len <= maxWidthIso * 1.4 &&
            b.len <= maxWidthIso * 1.4 &&
            Math.max(a.len, b.len) / Math.max(1e-6, Math.min(a.len, b.len)) <= 1.35
          ) {
            const midDist = Math.hypot(a.mx - b.mx, a.my - b.my);
            if (midDist <= Math.min(a.len, b.len) * 0.2) {
              xCrossSymbolCount++;
            }
          }

          if (absDot < 0.9925) continue; // > ~7 deg angle diff

          // Signed perpendicular offset from A to B midpoint
          const nx = -a.uy;
          const ny = a.ux;
          const signedOffset = (b.mx - a.mx) * nx + (b.my - a.my) * ny;
          const w = Math.abs(signedOffset);
          if (w < minWidthIso || w > maxWidthIso) continue;

          // Projection overlap along A's axis
          const pB1 = (b.ax1 - a.ax1) * a.ux + (b.ay1 - a.ay1) * a.uy;
          const pB2 = (b.ax2 - a.ax1) * a.ux + (b.ay2 - a.ay1) * a.uy;
          const ovStart = Math.max(0, Math.min(pB1, pB2));
          const ovEnd = Math.min(a.len, Math.max(pB1, pB2));
          const overlap = ovEnd - ovStart;
          const minLen = Math.min(a.len, b.len);
          if (overlap < minLen * 0.3 || overlap < w * 0.45) continue;

          // Track parallel neighbors along normal to detect regular multi-line hatch/grid stacks
          parallelOffsets.push(signedOffset);

          if (!paired.has(i) && !paired.has(j)) {
            const lengthMatchPenalty = Math.abs(a.len - b.len) * 0.35;
            const score = w + lengthMatchPenalty;
            if (score < bestMateScore) {
              bestMateScore = score;
              bestMateIdx = j;
              bestMateWidth = w;
              bestOverlap = overlap;
            }
          }
        }
      }
    }

    // Check if this segment sits inside a periodic parallel hatch/louver stack (>= 4 uniformly spaced parallels)
    if (parallelOffsets.length >= 4) {
      const sorted = [...parallelOffsets].sort((x, y) => x - y);
      let uniformSteps = 0;
      const firstGap = Math.abs(sorted[1] - sorted[0]);
      if (firstGap >= minWidthIso * 0.5) {
        for (let m = 2; m < sorted.length; m++) {
          const stepGap = Math.abs(sorted[m] - sorted[m - 1]);
          if (Math.abs(stepGap - firstGap) <= firstGap * 0.25) {
            uniformSteps++;
          }
        }
      }
      if (uniformSteps >= 3) {
        periodicHatchStackCount++;
      }
    }

    if (bestMateIdx >= 0) {
      paired.add(i);
      paired.add(bestMateIdx);
      parallelPairCount++;
      parallelWidthsIso.push(bestMateWidth);
      parallelLengthIso += bestOverlap * 2;
    }
  }

  const parallelLengthRatio =
    totalSegLenIso > 0 ? Math.min(1, parallelLengthIso / totalSegLenIso) : 0;
  const medianParallelWidthIso = medianNumber(parallelWidthsIso);
  const medianParallelWidthMm =
    medianParallelWidthIso !== undefined && mmPerHeight && mmPerHeight > 0
      ? Math.round(medianParallelWidthIso * mmPerHeight)
      : undefined;

  return {
    parallelPairCount,
    parallelLengthIso,
    parallelLengthRatio,
    periodicHatchStackCount,
    flexWaveChainCount,
    xCrossSymbolCount,
    medianParallelWidthIso,
    medianParallelWidthMm,
  };
}

/**
 * Extracts raw per-layer geometry metrics from full-drawing CAD segments, curves, shapes, and texts.
 */
export function extractLayerGeometryMetricsMap(
  context: LayerGeometryContext
): Map<number, LayerGeometryMetrics> {
  const { aspect, mmPerHeight, minWidthIso, maxWidthIso, minSegLenIso } =
    resolveWidthBoundsIso(context);

  const segsByLayer = new Map<number, PdfVectorSegment[]>();
  const curvesByLayer = new Map<number, CadCurvePrimitive[]>();
  const shapesByLayer = new Map<number, CadDetectedShape[]>();
  const textCountByLayer = new Map<number, number>();
  const seenLayers = new Set<number>();

  for (const s of context.segments ?? []) {
    if (s.layerIndex === undefined) continue;
    seenLayers.add(s.layerIndex);
    const list = segsByLayer.get(s.layerIndex);
    if (list) list.push(s);
    else segsByLayer.set(s.layerIndex, [s]);
  }

  for (const c of context.curves ?? []) {
    if (c.layerIndex === undefined) continue;
    seenLayers.add(c.layerIndex);
    const list = curvesByLayer.get(c.layerIndex);
    if (list) list.push(c);
    else curvesByLayer.set(c.layerIndex, [c]);
  }

  for (const sh of context.shapes ?? []) {
    if (sh.layerIndex === undefined) continue;
    seenLayers.add(sh.layerIndex);
    const list = shapesByLayer.get(sh.layerIndex);
    if (list) list.push(sh);
    else shapesByLayer.set(sh.layerIndex, [sh]);
  }

  for (const tx of context.textAnnotations ?? []) {
    if (tx.layerIndex === undefined) continue;
    seenLayers.add(tx.layerIndex);
    textCountByLayer.set(tx.layerIndex, (textCountByLayer.get(tx.layerIndex) ?? 0) + 1);
  }

  const result = new Map<number, LayerGeometryMetrics>();

  for (const layerIdx of seenLayers) {
    const layerSegs = segsByLayer.get(layerIdx) ?? [];
    const layerCurves = curvesByLayer.get(layerIdx) ?? [];
    const layerShapes = shapesByLayer.get(layerIdx) ?? [];
    const textCount = textCountByLayer.get(layerIdx) ?? 0;

    const arcStats = detectConcentricElbowArcPairsInLayer(
      layerCurves,
      aspect,
      minWidthIso,
      maxWidthIso,
      mmPerHeight
    );
    const segStats = analyzeLayerSegmentsGeometry(
      layerSegs,
      aspect,
      minWidthIso,
      maxWidthIso,
      minSegLenIso,
      mmPerHeight
    );

    // Closed compact polygons (square/rect terminal devices) + round circles + X-crosses
    let compactPolygonCount = 0;
    for (const sh of layerShapes) {
      if (!sh.closed) continue;
      const wIso = (sh.maxX - sh.minX) * aspect;
      const hIso = sh.maxY - sh.minY;
      const maxDim = Math.max(wIso, hIso);
      const minDim = Math.max(1e-6, Math.min(wIso, hIso));
      if (maxDim >= minWidthIso * 0.45 && maxDim <= maxWidthIso * 2.2 && maxDim / minDim <= 2.4) {
        compactPolygonCount++;
      }
    }

    const diffuserSymbolCount =
      segStats.xCrossSymbolCount +
      Math.floor(arcStats.circleCount * 0.8) +
      Math.floor(compactPolygonCount * 0.7);

    result.set(layerIdx, {
      segmentCount: layerSegs.length,
      curveCount: layerCurves.length,
      arcCount: arcStats.arcCount,
      circleCount: arcStats.circleCount,
      shapeCount: layerShapes.length,
      textCount,
      parallelPairCount: segStats.parallelPairCount,
      parallelLengthIso: Math.round(segStats.parallelLengthIso * 1000) / 1000,
      parallelLengthRatio: round2(segStats.parallelLengthRatio),
      concentricArcPairCount: arcStats.concentricArcPairCount,
      diffuserSymbolCount,
      flexWaveChainCount: segStats.flexWaveChainCount,
      periodicHatchStackCount: segStats.periodicHatchStackCount,
      medianParallelWidthIso: segStats.medianParallelWidthIso,
      medianParallelWidthMm: segStats.medianParallelWidthMm,
      medianConcentricGapIso: arcStats.medianConcentricGapIso,
      medianConcentricGapMm: arcStats.medianConcentricGapMm,
    });
  }

  return result;
}

/**
 * Scores a single layer purely from extracted CAD geometry metrics (`0..1` per category).
 */
export function scoreLayerGeometry(
  metrics: LayerGeometryMetrics | undefined
): LayerGeometryScoringResult {
  const emptyScores: LayerClassificationScoreBreakdown = {
    Duct: 0,
    Fittings: 0,
    Flex: 0,
    'Diffuser/Equipment': 0,
    Ignore: 0,
  };

  if (!metrics) {
    return {
      geometryConfidence: 0,
      geometryScores: emptyScores,
      metrics: {
        segmentCount: 0,
        curveCount: 0,
        arcCount: 0,
        circleCount: 0,
        shapeCount: 0,
        textCount: 0,
        parallelPairCount: 0,
        parallelLengthIso: 0,
        parallelLengthRatio: 0,
        concentricArcPairCount: 0,
        diffuserSymbolCount: 0,
        flexWaveChainCount: 0,
        periodicHatchStackCount: 0,
      },
      reason: 'No geometry primitives on layer',
    };
  }

  const totalGeomEntities =
    metrics.segmentCount + metrics.curveCount + metrics.shapeCount;
  if (totalGeomEntities === 0 && metrics.textCount === 0) {
    return {
      geometryConfidence: 0,
      geometryScores: emptyScores,
      metrics,
      reason: 'Empty layer geometry',
    };
  }

  // Pure text-annotation layer with negligible vector geometry
  if (metrics.textCount > 0 && totalGeomEntities <= Math.max(2, Math.floor(metrics.textCount * 0.25))) {
    return {
      geometryConfidence: round2(Math.min(0.92, 0.65 + metrics.textCount * 0.04)),
      geometryScores: { ...emptyScores, Ignore: 0.9 },
      metrics,
      reason: `Text-dominant geometry (${metrics.textCount} annotations vs ${totalGeomEntities} vectors)`,
    };
  }

  const hasHatchDominance =
    metrics.periodicHatchStackCount >= 2 &&
    metrics.concentricArcPairCount === 0 &&
    metrics.periodicHatchStackCount >= Math.max(2, Math.floor(metrics.parallelPairCount * 0.35));

  // Score parallel lines at duct width
  const effectiveParallelPairs = hasHatchDominance
    ? Math.max(0, metrics.parallelPairCount - metrics.periodicHatchStackCount * 2)
    : metrics.parallelPairCount;

  const parallelStrength =
    effectiveParallelPairs > 0
      ? clamp01(
          0.35 +
            Math.min(0.45, Math.log2(effectiveParallelPairs + 1) * 0.14) +
            metrics.parallelLengthRatio * 0.2
        )
      : 0;

  // Score paired concentric elbow arcs
  const arcPairStrength =
    metrics.concentricArcPairCount > 0
      ? clamp01(
          0.52 + Math.min(0.45, Math.log2(metrics.concentricArcPairCount + 1) * 0.18)
        )
      : 0;

  // Width coherence bonus when parallel duct walls & concentric elbow arcs match widths!
  let widthAgreementBonus = 0;
  if (
    metrics.medianParallelWidthIso !== undefined &&
    metrics.medianConcentricGapIso !== undefined &&
    metrics.medianParallelWidthIso > 0
  ) {
    const relDiff =
      Math.abs(metrics.medianParallelWidthIso - metrics.medianConcentricGapIso) /
      Math.max(metrics.medianParallelWidthIso, metrics.medianConcentricGapIso);
    if (relDiff <= 0.35) {
      widthAgreementBonus = 0.12;
    }
  }

  // Duct score: parallel walls + (concentric arcs with duct walls)
  let ductScore = 0;
  if (effectiveParallelPairs > 0 && metrics.concentricArcPairCount > 0) {
    ductScore = clamp01(
      Math.max(parallelStrength, 0.72) +
        Math.min(0.16, arcPairStrength * 0.18) +
        widthAgreementBonus
    );
  } else if (effectiveParallelPairs > 0) {
    ductScore = clamp01(parallelStrength * 0.92);
  } else if (metrics.concentricArcPairCount > 0) {
    // Dedicated arc/elbow layer without long straight trunks tilts toward Fittings
    ductScore = clamp01(arcPairStrength * 0.42);
  }

  // Fittings score: strong when concentric arcs appear WITHOUT straight duct corridors
  let fittingsScore = 0;
  if (metrics.concentricArcPairCount > 0) {
    const isDedicatedFittingLayer =
      effectiveParallelPairs === 0 || metrics.parallelLengthRatio < 0.22;
    fittingsScore = isDedicatedFittingLayer
      ? clamp01(Math.max(0.76, arcPairStrength + 0.08))
      : clamp01(arcPairStrength * 0.62);
  }

  // Flex score: dense short wavy/zigzag chains with minimal straight parallel duct runs
  let flexScore = 0;
  if (metrics.flexWaveChainCount > 0 && effectiveParallelPairs <= 1) {
    flexScore = clamp01(0.65 + Math.min(0.28, metrics.flexWaveChainCount * 0.06));
  }

  // Diffuser/Equipment score: X-cross blocks, circles, or compact terminals without long corridors
  let diffuserScore = 0;
  if (
    metrics.diffuserSymbolCount > 0 &&
    metrics.parallelLengthRatio < 0.35 &&
    metrics.concentricArcPairCount === 0
  ) {
    diffuserScore = clamp01(0.6 + Math.min(0.32, metrics.diffuserSymbolCount * 0.08));
  }

  // Ignore score: periodic hatch stacks or sparse un-corridored stray segments
  let ignoreScore = 0.15;
  if (hasHatchDominance) {
    ignoreScore = clamp01(0.78 + Math.min(0.18, metrics.periodicHatchStackCount * 0.03));
  } else if (
    ductScore < 0.25 &&
    fittingsScore < 0.25 &&
    flexScore < 0.25 &&
    diffuserScore < 0.25 &&
    totalGeomEntities >= 3
  ) {
    ignoreScore = 0.55;
  }

  const geometryScores: LayerClassificationScoreBreakdown = {
    Duct: round2(ductScore),
    Fittings: round2(fittingsScore),
    Flex: round2(flexScore),
    'Diffuser/Equipment': round2(diffuserScore),
    Ignore: round2(ignoreScore),
  };

  const maxHvacGeom = Math.max(
    geometryScores.Duct,
    geometryScores.Fittings,
    geometryScores.Flex,
    geometryScores['Diffuser/Equipment']
  );
  const topScore = Math.max(maxHvacGeom, geometryScores.Ignore);
  const geometryConfidence = round2(
    topScore <= 0.2 ? 0.1 : clamp01(topScore)
  );

  const reasons: string[] = [];
  if (effectiveParallelPairs > 0) {
    reasons.push(`${effectiveParallelPairs} parallel duct pair(s)`);
  }
  if (metrics.concentricArcPairCount > 0) {
    reasons.push(`${metrics.concentricArcPairCount} concentric arc pair(s)`);
  }
  if (metrics.diffuserSymbolCount > 0) {
    reasons.push(`${metrics.diffuserSymbolCount} diffuser/equipment symbol(s)`);
  }
  if (metrics.flexWaveChainCount > 0) {
    reasons.push(`${metrics.flexWaveChainCount} flex wave chain(s)`);
  }
  if (hasHatchDominance) {
    reasons.push(`${metrics.periodicHatchStackCount} hatch stack(s)`);
  }

  return {
    geometryConfidence,
    geometryScores,
    metrics,
    reason: reasons.length > 0 ? reasons.join(', ') : 'Unstructured vector geometry',
  };
}

/**
 * Combines Part 1 name classification with Part 2 geometry evaluation.
 */
export function combineNameAndGeometryScores(
  nameResult: LayerClassificationResult,
  geometryEval: LayerGeometryScoringResult
): LayerClassificationResult {
  const baseNameScores = nameResult.nameScores ?? nameResult.scores;

  // No meaningful geometry available -> preserve Part 1 name result
  if (geometryEval.geometryConfidence <= 0) {
    return {
      ...nameResult,
      nameScores: baseNameScores,
      geometryConfidence: 0,
      geometryScores: geometryEval.geometryScores,
      geometryMetrics: geometryEval.metrics,
    };
  }

  const isUnknownName = nameResult.source === 'UNKNOWN';
  const isStrongNonHvacIgnore =
    nameResult.type === 'Ignore' &&
    nameResult.source !== 'UNKNOWN' &&
    nameResult.nameConfidence >= 0.78;
  const isGenericHvacTokenOnly =
    nameResult.type === 'Duct' &&
    nameResult.matchedTokens.length > 0 &&
    nameResult.matchedTokens.every((t) => t === 'HVAC' || t === 'M' || t === 'ME');

  let wName: number;
  let wGeom: number;
  if (isUnknownName) {
    // Cryptic/numeric layer name: let clear CAD geometry decide
    wName = 0.2;
    wGeom = 0.8;
  } else if (isStrongNonHvacIgnore) {
    // Explicit A-WALL / P-PIPE / M-SA-TEXT / DEFPOINTS stays protected from architectural double walls
    wName = 0.8;
    wGeom = 0.2;
  } else if (isGenericHvacTokenOnly) {
    wName = 0.48;
    wGeom = 0.52;
  } else {
    wName = 0.64;
    wGeom = 0.36;
  }

  const fusedRaw: LayerClassificationScoreBreakdown = {
    Duct: 0,
    Fittings: 0,
    Flex: 0,
    'Diffuser/Equipment': 0,
    Ignore: 0,
  };

  let bestGeomCat: LayerCategory = 'Ignore';
  let bestGeomScore = -1;
  for (const cat of CATEGORIES) {
    if (geometryEval.geometryScores[cat] > bestGeomScore) {
      bestGeomScore = geometryEval.geometryScores[cat];
      bestGeomCat = cat;
    }
  }

  for (const cat of CATEGORIES) {
    let val =
      wName * baseNameScores[cat] + wGeom * geometryEval.geometryScores[cat];
    // Agreement reinforcement when name and geometry point to the same category
    if (!isUnknownName && cat === nameResult.type && cat === bestGeomCat && bestGeomScore >= 0.55) {
      val = Math.min(1, val + 0.08);
    }
    fusedRaw[cat] = val;
  }

  const priorityOrder: readonly LayerCategory[] = [
    'Ignore',
    'Flex',
    'Diffuser/Equipment',
    'Fittings',
    'Duct',
  ];
  let bestCategory: LayerCategory = 'Ignore';
  let bestScore = -1;
  for (const cat of priorityOrder) {
    if (fusedRaw[cat] >= bestScore) {
      bestScore = fusedRaw[cat];
      bestCategory = cat;
    }
  }

  let runnerUp = 0;
  for (const cat of CATEGORIES) {
    if (cat !== bestCategory && fusedRaw[cat] > runnerUp) {
      runnerUp = fusedRaw[cat];
    }
  }
  const ambiguityPenalty =
    runnerUp > 0.45 ? Math.min(0.16, (runnerUp - 0.35) * 0.22) : 0;
  const confidence = round2(clamp01(bestScore - ambiguityPenalty));

  const finalScores: LayerClassificationScoreBreakdown = {
    Duct: round2(fusedRaw.Duct),
    Fittings: round2(fusedRaw.Fittings),
    Flex: round2(fusedRaw.Flex),
    'Diffuser/Equipment': round2(fusedRaw['Diffuser/Equipment']),
    Ignore: round2(fusedRaw.Ignore),
  };

  return {
    ...nameResult,
    type: bestCategory,
    confidence,
    geometryConfidence: geometryEval.geometryConfidence,
    scores: finalScores,
    nameScores: baseNameScores,
    geometryScores: geometryEval.geometryScores,
    geometryMetrics: geometryEval.metrics,
    reason: `${nameResult.reason} | Geometry: ${geometryEval.reason}`,
  };
}

/**
 * Classifies a single CAD layer combining NCS/EN/AR name scoring and Part 2 geometry scoring.
 */
export function classifyLayerWithGeometry(
  layer: Pick<CadLayerInfo, 'index' | 'name'>,
  context: LayerGeometryContext,
  precomputedMetricsMap?: ReadonlyMap<number, LayerGeometryMetrics>
): LayerClassificationResult {
  const nameResult = classifyLayerByName(layer.name, layer.index);
  const metricsMap = precomputedMetricsMap ?? extractLayerGeometryMetricsMap(context);
  const geomEval = scoreLayerGeometry(metricsMap.get(layer.index));
  return combineNameAndGeometryScores(nameResult, geomEval);
}

/**
 * Classifies all CAD layers on a drawing combining NCS/EN/AR name scores with
 * geometry scores (paired concentric elbow arcs, parallel duct walls, terminals, flex, hatches).
 */
export function classifyLayersWithGeometry(
  layers: readonly Pick<CadLayerInfo, 'index' | 'name'>[],
  context: LayerGeometryContext
): LayerClassificationResult[] {
  const metricsMap = extractLayerGeometryMetricsMap(context);
  return layers.map((layer) =>
    classifyLayerWithGeometry(layer, context, metricsMap)
  );
}

/**
 * Maps the 5-way LayerCategory into the 4-way ProjectLayerRole used by existing drawers/takeoff.
 */
export function layerCategoryToProjectRole(category: LayerCategory): ProjectLayerRole {
  switch (category) {
    case 'Duct':
    case 'Fittings':
      return 'DUCT';
    case 'Flex':
      return 'FLEX';
    case 'Diffuser/Equipment':
      return 'DIFFUSER';
    case 'Ignore':
    default:
      return 'IGNORE';
  }
}
