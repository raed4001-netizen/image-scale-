import { AppLanguage, MeasurementUnit, UserPreferences } from '../types/scalemeter';
import { DEFAULT_MIN_CLEARANCE_MM } from './clearanceMeasureEngine';
import {
  DEFAULT_COMMON_ANGLE_THRESHOLD_45_DEG,
  DEFAULT_COMMON_ANGLE_THRESHOLD_90_DEG,
} from './snapEngine';

export type WorkspaceSettingsTabId = 'DISPLAY' | 'SNAP_DRAW' | 'HVAC_STANDARDS' | 'GENERAL';

export type GuidelineSubTabId = 'RULES' | 'SHEET_WEIGHTS' | 'CALCULATOR';

export interface WorkspaceSettingCatalogEntry {
  id: string;
  tabId: WorkspaceSettingsTabId;
  titleEn: string;
  titleAr: string;
  descEn: string;
  descAr: string;
  keywords: string[];
}

export const WORKSPACE_SETTINGS_TAB_ORDER: readonly WorkspaceSettingsTabId[] = [
  'DISPLAY',
  'SNAP_DRAW',
  'HVAC_STANDARDS',
  'GENERAL',
];

export const GUIDELINE_SUBTAB_ORDER: readonly GuidelineSubTabId[] = [
  'RULES',
  'SHEET_WEIGHTS',
  'CALCULATOR',
];

export const WORKSPACE_SETTINGS_CATALOG: readonly WorkspaceSettingCatalogEntry[] = [
  {
    id: 'sheetTheme',
    tabId: 'DISPLAY',
    titleEn: 'Sheet Background',
    titleAr: 'خلفية المخطط',
    descEn: 'Switch between Crisp Paper and Dark CAD blueprint mode',
    descAr: 'التبديل بين خلفية الورق الفاتحة ووضع CAD الداكن',
    keywords: ['theme', 'dark', 'light', 'paper', 'blueprint', 'gpu', 'background', 'ثيم', 'داكن', 'فاتح', 'ورق', 'خلفية'],
  },
  {
    id: 'cadLineWeight',
    tabId: 'DISPLAY',
    titleEn: 'CAD Line Weight',
    titleAr: 'سماكة خطوط CAD',
    descEn: 'Adjust DWG/DXF vector crispness (1.0x, 1.5x, 2.0x)',
    descAr: 'ضبط وضوح وسماكة خطوط الدروينج (1.0x / 1.5x / 2.0x)',
    keywords: ['weight', 'crispness', 'cad', 'dwg', 'line', 'gpu', 'سماكة', 'خطوط', 'وضوح'],
  },
  {
    id: 'showMeasurementLabels',
    tabId: 'DISPLAY',
    titleEn: 'Measurement Labels',
    titleAr: 'تسميات القياسات',
    descEn: 'Show or hide dimension tags and notes on canvas',
    descAr: 'إظهار أو إخفاء نصوص الأبعاد والملاحظات على المخطط',
    keywords: ['labels', 'tags', 'text', 'dimensions', 'show', 'hide', 'تسميات', 'نصوص', 'أبعاد'],
  },
  {
    id: 'measurementLabelSize',
    tabId: 'DISPLAY',
    titleEn: 'Label Text Size',
    titleAr: 'حجم كتابة القياسات',
    descEn: 'Shrink measurement callout badges so text does not cover tight details',
    descAr: 'تصغير حجم مربعات الكتابة حتى لا تحجب تفاصيل المخطط',
    keywords: ['label', 'size', 'font', 'compact', 'small', 'text', 'callout', 'حجم', 'خط', 'كتابة', 'تصغير'],
  },
  {
    id: 'showSegmentLengths',
    tabId: 'DISPLAY',
    titleEn: 'Segment Edge Lengths',
    titleAr: 'أطوال الأضلاع والمقاطع',
    descEn: 'Display individual span lengths along polylines and duct runs',
    descAr: 'عرض طول كل مقطع منفصل على المسارات المتعددة والدكت',
    keywords: ['segment', 'edge', 'lengths', 'spans', 'polyline', 'مقاطع', 'أضلاع', 'أطوال'],
  },
  {
    id: 'highlightLayerShapes',
    tabId: 'DISPLAY',
    titleEn: 'Highlight Layer Shapes',
    titleAr: 'تمييز أشكال الطبقات',
    descEn: 'Highlight CAD polylines and duct profiles under hover cursor',
    descAr: 'تمييز أشكال CAD وخطوط الدكت تلقائياً عند تمرير المؤشر',
    keywords: ['highlight', 'hover', 'layer', 'shapes', 'تمييز', 'توهج', 'طبقات'],
  },
  {
    id: 'preferredStrokeStyle',
    tabId: 'DISPLAY',
    titleEn: 'Default Line Color & Width',
    titleAr: 'لون وسماكة خط القياس',
    descEn: 'Color swatch and stroke thickness for new measurements',
    descAr: 'لون وسماكة الخط الافتراضية للقياسات الجديدة',
    keywords: ['color', 'stroke', 'width', 'style', 'cyan', 'amber', 'لون', 'سماكة', 'نمط'],
  },
  {
    id: 'snapEnabled',
    tabId: 'SNAP_DRAW',
    titleEn: 'Endpoint & Midpoint Snap (M)',
    titleAr: 'الالتقاط الهندسي (M)',
    descEn: 'Magnetic snapping to vertices, corners, and midpoints',
    descAr: 'التقاط مغناطيسي للزوايا ونقاط النهاية والمنتصف',
    keywords: ['snap', 'magnet', 'endpoint', 'midpoint', 'vertex', 'التقاط', 'مغناطيسي', 'زوايا'],
  },
  {
    id: 'geometrySnapEnabled',
    tabId: 'SNAP_DRAW',
    titleEn: 'CAD Geometry Snap (J)',
    titleAr: 'التقاط خطوط المخطط (J)',
    descEn: 'Lock onto CAD vector walls, centerlines, and duct edges',
    descAr: 'الالتقاط المباشر على جدران وخطوط المخطط الهندسي CAD',
    keywords: ['geometry', 'cad', 'vector', 'centerline', 'wall', 'هندسي', 'جدران', 'مخطط'],
  },
  {
    id: 'orthoEnabled',
    tabId: 'SNAP_DRAW',
    titleEn: 'Ortho 90° Lock (O / Shift)',
    titleAr: 'التعامد 90° (O)',
    descEn: 'Constrain lines horizontally and vertically at 90 degrees',
    descAr: 'تقييد الرسم أفقياً وعمودياً بزاوية 90 درجة',
    keywords: ['ortho', '90', 'angle', 'straight', 'lock', 'تعامد', 'زاوية', 'مستقيم'],
  },
  {
    id: 'commonAngleSnap',
    tabId: 'SNAP_DRAW',
    titleEn: 'Snap to Common Angles (45° / 90°)',
    titleAr: 'الالتقاط بالزوايا الشائعة (45° / 90°)',
    descEn: 'Configure magnetic sensitivity thresholds for 45° diagonals and 90° cardinals',
    descAr: 'ضبط حساسية الالتقاط التلقائي للزوايا القطرية 45° والأساسية 90° أثناء الرسم',
    keywords: [
      'common',
      'angle',
      'angles',
      '45',
      '90',
      'sensitivity',
      'threshold',
      'polar',
      'snap',
      'شائعة',
      'زوايا',
      'زاوية',
      'حساسية',
      'التقاط',
    ],
  },
  {
    id: 'chainMode',
    tabId: 'SNAP_DRAW',
    titleEn: 'Chain Measure Mode (C)',
    titleAr: 'القياس المتسلسل (C)',
    descEn: 'Start next measurement directly from previous endpoint',
    descAr: 'بدء القياس التالي تلقائياً من نقطة نهاية القياس السابق',
    keywords: ['chain', 'continuous', 'sequence', 'متسلسل', 'متصل'],
  },
  {
    id: 'hoverMeasureEnabled',
    tabId: 'SNAP_DRAW',
    titleEn: 'Live Hover Preview',
    titleAr: 'المعاينة الفورية عند التمرير',
    descEn: 'Detect line lengths and clearances live before clicking',
    descAr: 'حساب وعرض الأطوال والخلوصات تلقائياً عند تحريك المؤشر',
    keywords: ['hover', 'live', 'preview', 'probe', 'معاينة', 'تمرير', 'مباشر'],
  },
  {
    id: 'ductSnapMode',
    tabId: 'SNAP_DRAW',
    titleEn: 'Duct Snap Mode',
    titleAr: 'سناب الدكت',
    descEn: 'Choose Straight (90°/45°), Free, or Tight CAD snapping while drawing ducts',
    descAr: 'تحديد وضع السناب المستقيم 90°/45° أو الحر أو الالتقاط الهندسي أثناء رسم الدكت',
    keywords: ['duct', 'snap', 'straight', 'free', 'cad', 'دكت', 'سناب', 'مستقيم', 'حر'],
  },
  {
    id: 'clearanceLaserMode',
    tabId: 'SNAP_DRAW',
    titleEn: 'Clearance Laser Mode',
    titleAr: 'وضع ليزر الخلوص',
    descEn: 'Shortest gap, 4-Way Cross, or Pick Reference Edge',
    descAr: 'أقصر مسافة، قياس 4 اتجاهات، أو تثبيت وجه مرجعي',
    keywords: ['clearance', 'laser', 'gap', 'cross', '4-way', 'خلوص', 'ليزر', 'فراغ'],
  },
  {
    id: 'minClearanceMm',
    tabId: 'SNAP_DRAW',
    titleEn: 'Min Clearance Limit (mm)',
    titleAr: 'الحد الأدنى للخلوص (مم)',
    descEn: 'Threshold for Pass, Tight (+20%), and Clash alerts',
    descAr: 'حد المطابقة والتنبيه والتعارض لقياس الخلوص بالمليمتر',
    keywords: ['clearance', 'limit', 'min', 'clash', 'pass', 'warn', 'threshold', 'mm', 'خلوص', 'تعارض', 'حد'],
  },
  {
    id: 'ductDimensionUnit',
    tabId: 'HVAC_STANDARDS',
    titleEn: 'Duct Input Unit',
    titleAr: 'وحدة مقاسات الدكت',
    descEn: 'Enter duct width, height, and elevation in mm or cm',
    descAr: 'إدخال عرض وارتفاع ومنسوب الدكت بالمليمتر أو السنتيمتر',
    keywords: ['duct', 'mm', 'cm', 'unit', 'width', 'height', 'دكت', 'مقاس', 'ملم', 'سم'],
  },
  {
    id: 'ductGaugeGuideline',
    tabId: 'HVAC_STANDARDS',
    titleEn: 'SMACNA Gauge Standard',
    titleAr: 'معيار جيج الصاج SMACNA',
    descEn: 'Preset thickness bracket rules used for GI weight calculation',
    descAr: 'قواعد تحديد سماكة الصاج (Gauge) تلقائياً حسب المقاس لحساب الوزن',
    keywords: ['smacna', 'gauge', 'gi', 'weight', 'sheet', 'thickness', 'جيج', 'صاج', 'وزن', 'سماكة'],
  },
  {
    id: 'ductInsulation',
    tabId: 'HVAC_STANDARDS',
    titleEn: 'External Duct Insulation',
    titleAr: 'العزل الحراري للدكت',
    descEn: 'Enable outer wrap area calculation with insulation thickness (mm)',
    descAr: 'تفعيل حساب مساحة العزل الخارجي (م²) مع احتساب سماكة العزل بالمليمتر',
    keywords: ['insulation', 'fiberglass', 'wrap', 'thickness', 'mm', 'عزل', 'فيبرجلاس', 'سماكة'],
  },
  {
    id: 'ductSheetSize',
    tabId: 'HVAC_STANDARDS',
    titleEn: 'GI Sheet / Coil Dimensions',
    titleAr: 'أبعاد لوح الصاج GI',
    descEn: 'Standard sheet width × length in meters for sheet count & kg/sheet',
    descAr: 'عرض وطول لوح الصاج بالمتر لحساب عدد الألواح ووزن كل لوح',
    keywords: ['sheet', 'coil', 'width', 'length', 'meter', 'gi', 'لوح', 'صاج', 'عرض', 'طول'],
  },
  {
    id: 'language',
    tabId: 'GENERAL',
    titleEn: 'App Language',
    titleAr: 'لغة التطبيق',
    descEn: 'Switch interface between English and Arabic (RTL)',
    descAr: 'تبديل لغة الواجهة بين العربية والإنجليزية',
    keywords: ['language', 'arabic', 'english', 'rtl', 'لغة', 'عربي', 'إنجليزي'],
  },
  {
    id: 'defaultUnit',
    tabId: 'GENERAL',
    titleEn: 'Default Measurement Unit',
    titleAr: 'وحدة القياس الافتراضية',
    descEn: 'Active blueprint readout unit (mm, cm, m, in, ft)',
    descAr: 'وحدة عرض الأطوال والمساحات على المخطط',
    keywords: ['unit', 'mm', 'cm', 'm', 'in', 'ft', 'وحدة', 'قياس', 'متر'],
  },
  {
    id: 'applyScaleToAllPages',
    tabId: 'GENERAL',
    titleEn: 'Apply Scale to All Pages',
    titleAr: 'تطبيق المقياس على جميع الصفحات',
    descEn: 'Propagate blueprint calibration across multi-page PDF sheets',
    descAr: 'نسخ معايرة المقياس تلقائياً لجميع صفحات ملف PDF',
    keywords: ['scale', 'calibration', 'pages', 'pdf', 'all', 'مقياس', 'معايرة', 'صفحات'],
  },
  {
    id: 'workspaceActions',
    tabId: 'GENERAL',
    titleEn: 'Shortcuts & Reset Defaults',
    titleAr: 'الاختصارات واستعادة الافتراضي',
    descEn: 'Open keyboard commands guide or reset display & snap settings',
    descAr: 'عرض اختصارات لوحة المفاتيح أو استعادة إعدادات العرض والالتقاط',
    keywords: ['reset', 'default', 'shortcuts', 'commands', 'help', 'استعادة', 'افتراضي', 'اختصارات'],
  },
];

export function filterSettingsCatalog(
  query: string,
  _language: AppLanguage
): WorkspaceSettingCatalogEntry[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return [...WORKSPACE_SETTINGS_CATALOG];
  const tokens = normalized.split(/\s+/).filter(Boolean);
  return WORKSPACE_SETTINGS_CATALOG.filter((entry) => {
    const haystack = [
      entry.titleEn,
      entry.titleAr,
      entry.descEn,
      entry.descAr,
      ...entry.keywords,
    ]
      .join(' ')
      .toLowerCase();
    return tokens.every((tok) => haystack.includes(tok));
  });
}

export function getNextTabId<T extends string>(
  order: readonly T[],
  current: T,
  key: string,
  isRtl = false
): T | null {
  if (order.length === 0) return null;
  const idx = order.indexOf(current);
  const safeIdx = idx >= 0 ? idx : 0;

  if (key === 'Home') return order[0];
  if (key === 'End') return order[order.length - 1];

  const moveForward = isRtl ? key === 'ArrowLeft' : key === 'ArrowRight';
  const moveBackward = isRtl ? key === 'ArrowRight' : key === 'ArrowLeft';

  if (moveForward) {
    return order[(safeIdx + 1) % order.length];
  }
  if (moveBackward) {
    return order[(safeIdx - 1 + order.length) % order.length];
  }
  return null;
}

export function countModifiedSettingsByTab(
  prefs: Partial<UserPreferences>,
  defaultSheetW: number,
  defaultSheetL: number
): Record<WorkspaceSettingsTabId, number> {
  let display = 0;
  if (prefs.darkBlueprint) display += 1;
  if ((prefs.cadLineWeight ?? 1.0) > 1.05) display += 1;
  if (prefs.showMeasurementLabels === false) display += 1;
  if (prefs.measurementLabelSize && prefs.measurementLabelSize !== 'NORMAL') display += 1;
  if (prefs.showSegmentLengths === false) display += 1;
  if (prefs.highlightLayerShapes === false) display += 1;
  if (
    (prefs.preferredStrokeColor && prefs.preferredStrokeColor !== '#00E5FF') ||
    (prefs.preferredStrokeWidth !== undefined && Math.abs(prefs.preferredStrokeWidth - 2.2) > 0.05)
  ) {
    display += 1;
  }

  let snap = 0;
  if (prefs.snapEnabled === false) snap += 1;
  if (prefs.geometrySnapEnabled === true) snap += 1;
  if (prefs.orthoEnabled === true) snap += 1;
  if (
    prefs.commonAngleSnapEnabled === false ||
    (prefs.angleSnapThreshold45Deg !== undefined &&
      Math.abs(prefs.angleSnapThreshold45Deg - DEFAULT_COMMON_ANGLE_THRESHOLD_45_DEG) > 0.05) ||
    (prefs.angleSnapThreshold90Deg !== undefined &&
      Math.abs(prefs.angleSnapThreshold90Deg - DEFAULT_COMMON_ANGLE_THRESHOLD_90_DEG) > 0.05)
  ) {
    snap += 1;
  }
  if (prefs.chainMode === true) snap += 1;
  if (prefs.hoverMeasureEnabled === false) snap += 1;
  if (prefs.ductSnapMode && prefs.ductSnapMode !== 'STRAIGHT') snap += 1;
  if (prefs.clearanceLaserMode && prefs.clearanceLaserMode !== 'AUTO_PAIR') snap += 1;
  if (
    prefs.minClearanceMm !== undefined &&
    Math.abs(prefs.minClearanceMm - DEFAULT_MIN_CLEARANCE_MM) > 0.5
  ) {
    snap += 1;
  }

  let hvac = 0;
  if (prefs.ductDimensionUnit === 'cm') hvac += 1;
  if (prefs.ductGaugeGuideline) hvac += 1;
  if (
    prefs.ductInsulationEnabled === true ||
    (prefs.ductInsulationThicknessMm !== undefined &&
      Math.abs(prefs.ductInsulationThicknessMm - 25) > 0.5)
  ) {
    hvac += 1;
  }
  if (
    (prefs.ductSheetWidthM !== undefined && Math.abs(prefs.ductSheetWidthM - defaultSheetW) > 0.005) ||
    (prefs.ductSheetLengthM !== undefined && Math.abs(prefs.ductSheetLengthM - defaultSheetL) > 0.005)
  ) {
    hvac += 1;
  }

  let general = 0;
  if (prefs.applyScaleToAllPages === false) general += 1;

  return {
    DISPLAY: display,
    SNAP_DRAW: snap,
    HVAC_STANDARDS: hvac,
    GENERAL: general,
  };
}

export function buildWorkspaceSettingsResetPatch(
  defaultSheetW: number,
  defaultSheetL: number
): Partial<UserPreferences> {
  return {
    darkBlueprint: false,
    cadLineWeight: 1.0,
    showMeasurementLabels: true,
    measurementLabelSize: 'NORMAL',
    showSegmentLengths: true,
    highlightLayerShapes: true,
    preferredStrokeColor: '#00E5FF',
    preferredStrokeWidth: 2.2,
    snapEnabled: true,
    geometrySnapEnabled: false,
    orthoEnabled: false,
    commonAngleSnapEnabled: true,
    angleSnapThreshold45Deg: DEFAULT_COMMON_ANGLE_THRESHOLD_45_DEG,
    angleSnapThreshold90Deg: DEFAULT_COMMON_ANGLE_THRESHOLD_90_DEG,
    chainMode: false,
    hoverMeasureEnabled: true,
    ductSnapMode: 'STRAIGHT',
    clearanceLaserMode: 'AUTO_PAIR',
    minClearanceMm: DEFAULT_MIN_CLEARANCE_MM,
    ductDimensionUnit: 'mm',
    ductGaugeGuideline: undefined,
    ductInsulationEnabled: false,
    ductInsulationThicknessMm: 25,
    ductSheetWidthM: defaultSheetW,
    ductSheetLengthM: defaultSheetL,
    applyScaleToAllPages: true,
  };
}

export function formatDefaultUnitLabel(unit: MeasurementUnit): string {
  return unit;
}

export interface WorkspaceSettingSectionAnchor {
  id: string;
  titleEn: string;
  titleAr: string;
  settingIds: readonly string[];
}

export const WORKSPACE_SETTINGS_SECTIONS_BY_TAB: Record<
  WorkspaceSettingsTabId,
  readonly WorkspaceSettingSectionAnchor[]
> = {
  DISPLAY: [
    {
      id: 'sheet-appearance',
      titleEn: 'Sheet Theme',
      titleAr: 'خلفية المخطط',
      settingIds: ['sheetTheme', 'cadLineWeight'],
    },
    {
      id: 'overlays',
      titleEn: 'Canvas Overlays',
      titleAr: 'التسميات والطبقات',
      settingIds: ['showMeasurementLabels', 'measurementLabelSize', 'showSegmentLengths', 'highlightLayerShapes'],
    },
    {
      id: 'line-style',
      titleEn: 'Line Style',
      titleAr: 'نمط الخط',
      settingIds: ['preferredStrokeStyle'],
    },
  ],
  SNAP_DRAW: [
    {
      id: 'precision-snap',
      titleEn: 'Magnetic & Angle Snap',
      titleAr: 'الالتقاط والزوايا',
      settingIds: ['snapEnabled', 'geometrySnapEnabled', 'orthoEnabled', 'commonAngleSnap'],
    },
    {
      id: 'drawing-flow',
      titleEn: 'Drawing Flow',
      titleAr: 'تدفق الرسم',
      settingIds: ['chainMode', 'hoverMeasureEnabled'],
    },
    {
      id: 'tool-defaults',
      titleEn: 'Tool Defaults',
      titleAr: 'إعدادات الأدوات',
      settingIds: ['ductSnapMode', 'clearanceLaserMode', 'minClearanceMm'],
    },
  ],
  HVAC_STANDARDS: [
    {
      id: 'duct-specs',
      titleEn: 'Duct Units & Gauge',
      titleAr: 'وحدات الدكت والجيج',
      settingIds: ['ductDimensionUnit', 'ductGaugeGuideline', 'ductInsulation'],
    },
    {
      id: 'sheet-size',
      titleEn: 'GI Sheet Dimensions',
      titleAr: 'مقاس لوح الصاج',
      settingIds: ['ductSheetSize'],
    },
  ],
  GENERAL: [
    {
      id: 'locale-units',
      titleEn: 'Language & Units',
      titleAr: 'اللغة والوحدات',
      settingIds: ['language', 'defaultUnit'],
    },
    {
      id: 'calibration-scope',
      titleEn: 'PDF Calibration',
      titleAr: 'نطاق المعايرة',
      settingIds: ['applyScaleToAllPages'],
    },
    {
      id: 'actions-reset',
      titleEn: 'Shortcuts & Reset',
      titleAr: 'الاختصارات والاستعادة',
      settingIds: ['workspaceActions'],
    },
  ],
};

export interface SectionOffsetItem {
  id: string;
  offsetTop: number;
}

export function resolveActiveSectionFromOffsets(
  sections: readonly SectionOffsetItem[],
  scrollTop: number,
  thresholdPx = 28,
  isAtBottom = false
): string | null {
  if (sections.length === 0) return null;
  if (isAtBottom) return sections[sections.length - 1].id;
  const probe = Math.max(0, scrollTop + thresholdPx);
  let active = sections[0].id;
  for (const sec of sections) {
    if (sec.offsetTop <= probe) {
      active = sec.id;
    } else {
      break;
    }
  }
  return active;
}

export function buildTabSettingsResetPatch(
  tabId: WorkspaceSettingsTabId,
  defaultSheetW: number,
  defaultSheetL: number
): Partial<UserPreferences> {
  if (tabId === 'DISPLAY') {
    return {
      darkBlueprint: false,
      cadLineWeight: 1.0,
      showMeasurementLabels: true,
      measurementLabelSize: 'NORMAL',
      showSegmentLengths: true,
      highlightLayerShapes: true,
      preferredStrokeColor: '#00E5FF',
      preferredStrokeWidth: 2.2,
    };
  }
  if (tabId === 'SNAP_DRAW') {
    return {
      snapEnabled: true,
      geometrySnapEnabled: false,
      orthoEnabled: false,
      commonAngleSnapEnabled: true,
      angleSnapThreshold45Deg: DEFAULT_COMMON_ANGLE_THRESHOLD_45_DEG,
      angleSnapThreshold90Deg: DEFAULT_COMMON_ANGLE_THRESHOLD_90_DEG,
      chainMode: false,
      hoverMeasureEnabled: true,
      ductSnapMode: 'STRAIGHT',
      clearanceLaserMode: 'AUTO_PAIR',
      minClearanceMm: DEFAULT_MIN_CLEARANCE_MM,
    };
  }
  if (tabId === 'HVAC_STANDARDS') {
    return {
      ductDimensionUnit: 'mm',
      ductGaugeGuideline: undefined,
      ductInsulationEnabled: false,
      ductInsulationThicknessMm: 25,
      ductSheetWidthM: defaultSheetW,
      ductSheetLengthM: defaultSheetL,
    };
  }
  return {
    applyScaleToAllPages: true,
  };
}

export function sumModifiedSettings(counts: Record<WorkspaceSettingsTabId, number>): number {
  return WORKSPACE_SETTINGS_TAB_ORDER.reduce((acc, tab) => acc + (counts[tab] ?? 0), 0);
}


