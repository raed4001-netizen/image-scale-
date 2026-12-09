import {
  AppLanguage,
  HvacSystemCategory,
  MeasurementUnit,
} from '../types/scalemeter';
import { TRANSLATIONS } from '../i18n/translations';
import { DuctDimUnit, resolveDuctVertexFittingDisplayNameAndInfo } from './hvacFittingAutoNameInfo';
import { formatMmForUnit } from './ductSnapAndReducer';
import type { QuantitiesComputedRow } from './quantitiesDuctSummary';

const ARABIC_INDIC_DIGIT_MAP: Record<string, string> = {
  '\u0660': '0',
  '\u0661': '1',
  '\u0662': '2',
  '\u0663': '3',
  '\u0664': '4',
  '\u0665': '5',
  '\u0666': '6',
  '\u0667': '7',
  '\u0668': '8',
  '\u0669': '9',
  '\u06F0': '0',
  '\u06F1': '1',
  '\u06F2': '2',
  '\u06F3': '3',
  '\u06F4': '4',
  '\u06F5': '5',
  '\u06F6': '6',
  '\u06F7': '7',
  '\u06F8': '8',
  '\u06F9': '9',
};

const SYSTEM_SEARCH_ALIASES: Record<HvacSystemCategory, string> = {
  SUPPLY: 'supply تغذيه سبلاي امداد دفع هواء بارد sa sad',
  RETURN: 'return راجع ريتيرن سحب عائد ra rad',
  EXHAUST: 'exhaust طرد عادم اكزوست سحب عادم ea ead',
  FRESH: 'fresh فريش نقي هواء خارجي fa fad oa',
  FLEX: 'flex فليكس مرن وصلة مرنة',
  MAIN_DUCT: 'main trunk رئيسي ترنك مجرى رئيسي',
  OTHER: 'other اخرى عام',
};

const SHAPE_SEARCH_ALIASES: Record<'RECTANGULAR' | 'ROUND' | 'FLEX', string> = {
  RECTANGULAR: 'rect rectangular مستطيل مربع صاج مستطيل',
  ROUND: 'round circular دائري مدور حلزوني سبيرال spiral',
  FLEX: 'flex flexible فليكس مرن',
};

const GAUGE_SORT_ORDER: Record<string, number> = {
  '16 Ga': 16,
  '18 Ga': 18,
  '20 Ga': 20,
  '22 Ga': 22,
  '24 Ga': 24,
  '26 Ga': 26,
  FLEX: 90,
};

const METERS_TO_UNIT_FACTOR: Record<MeasurementUnit, number> = {
  m: 1,
  cm: 100,
  mm: 1000,
  ft: 3.280839895013123,
  in: 39.37007874015748,
};

/**
 * Normalizes Arabic/English numerals, Arabic letter forms, and duct size separators (×, *, x)
 * so searches like "٨٠٠*٤٠٠", "800x400", "تغذية", "سبلاي", and "22ga" match consistently.
 */
export function normalizeQuantitiesSearchText(raw: string): string {
  if (!raw) return '';
  let out = '';
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    out += ARABIC_INDIC_DIGIT_MAP[ch] ?? ch;
  }
  out = out
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .toLowerCase()
    .replace(/[×*✕✖х]/g, 'x')
    .replace(/[øφΦ]/g, 'ø')
    .replace(/(\d)\s*x\s*(\d)/g, '$1x$2')
    .replace(/\s+/g, ' ')
    .trim();
  return out;
}

export function buildEnhancedRowSearchHaystack(row: QuantitiesComputedRow): string {
  const { item, primary, secondary, ductDetails, generalHvac, clearanceStatus } = row;
  const parts: string[] = [
    item.label,
    item.cadLayerName ?? '',
    item.groupMeta?.groupName ?? '',
    item.groupMeta?.partCode ?? '',
    `p${item.pageIndex + 1}`,
    `page${item.pageIndex + 1}`,
    primary,
    secondary,
    TRANSLATIONS.en.typeNames[item.type] ?? '',
    TRANSLATIONS.ar.typeNames[item.type] ?? '',
  ];

  if (item.clearanceMeta) {
    const cm = item.clearanceMeta;
    parts.push(
      'clearance خلوص فحص تعارض مسافه',
      cm.sourceKind,
      cm.targetKind,
      cm.sourceLabel ?? '',
      cm.targetLabel ?? '',
      cm.fixNote ?? '',
      cm.rulePreset ?? '',
      TRANSLATIONS.en.typeNames.CLEARANCE,
      TRANSLATIONS.ar.typeNames.CLEARANCE,
      TRANSLATIONS.en.clearanceSurfaceNames[cm.sourceKind],
      TRANSLATIONS.en.clearanceSurfaceNames[cm.targetKind],
      TRANSLATIONS.ar.clearanceSurfaceNames[cm.sourceKind],
      TRANSLATIONS.ar.clearanceSurfaceNames[cm.targetKind]
    );
    const liveClrMm = clearanceStatus?.trueGapMm ?? cm.trueGapMm;
    if (liveClrMm !== undefined) parts.push(`${liveClrMm}mm`, `${liveClrMm}`);
    if (clearanceStatus) {
      if (clearanceStatus.status === 'CLASH') parts.push('clash تعارض اصطدام مرفوض');
      else if (clearanceStatus.status === 'WARN') parts.push('warn tight ضيق تحذير حرج');
      else if (clearanceStatus.status === 'PASS') parts.push('pass مقبول سليم ناجح');
    }
  }

  const dm = item.ductMeta;
  if (dm) {
    const isDone = dm.exportStatus === 'EXPORTED';
    parts.push(
      'duct دكت مجرى مجاري صاج',
      dm.mainLineName ?? '',
      dm.system,
      SYSTEM_SEARCH_ALIASES[dm.system] ?? '',
      dm.shape,
      SHAPE_SEARCH_ALIASES[dm.shape] ?? '',
      dm.notes ?? '',
      dm.optionGroup ?? '',
      isDone ? 'done exported تم جاهز منجز صدر' : 'pending notdone معلق متبقي قيد',
      TRANSLATIONS.en.ductSystems[dm.system] ?? '',
      TRANSLATIONS.ar.ductSystems[dm.system] ?? ''
    );
    if (dm.elevationMm !== undefined) {
      parts.push(`el${dm.elevationMm}`, `el:${dm.elevationMm}`, `${dm.elevationMm}`, 'منسوب');
    }
    if (dm.cfm !== undefined && dm.cfm > 0) {
      parts.push(`${dm.cfm}cfm`, `${dm.cfm} cfm`);
    }
    if (dm.widthMm && dm.heightMm) {
      parts.push(`${dm.widthMm}x${dm.heightMm}`, `${dm.widthMm}`, `${dm.heightMm}`);
    }
    if (dm.diameterMm) {
      parts.push(`${dm.diameterMm}`, `ø${dm.diameterMm}`, `d${dm.diameterMm}`);
    }
    for (const seg of dm.segments ?? []) {
      parts.push(seg.name ?? '', seg.info ?? '', seg.source ?? '');
      if (seg.shape) parts.push(SHAPE_SEARCH_ALIASES[seg.shape] ?? '');
      if (seg.widthMm && seg.heightMm) {
        parts.push(`${seg.widthMm}x${seg.heightMm}`, `${seg.widthMm}`, `${seg.heightMm}`);
      }
      if (seg.diameterMm) parts.push(`${seg.diameterMm}`, `ø${seg.diameterMm}`);
      if (seg.elevationMm !== undefined) parts.push(`el${seg.elevationMm}`, `${seg.elevationMm}`);
      if (seg.cfm !== undefined && seg.cfm > 0) parts.push(`${seg.cfm}cfm`);
    }
    for (const ev of dm.events ?? []) {
      if (ev.fittingType === 'NONE' && !ev.note && ev.downstreamElevationMm === undefined) continue;
      const adjSecIdx = Math.max(
        0,
        Math.min(Math.max(0, (ductDetails?.sections.length ?? 1) - 1), ev.vertexIndex - 1)
      );
      const adjSec = ductDetails?.sections[adjSecIdx];
      const evEn = resolveDuctVertexFittingDisplayNameAndInfo({
        event: ev,
        section: adjSec,
        baseMeta: dm,
        language: 'en',
        dimUnit: 'mm',
      });
      const evAr = resolveDuctVertexFittingDisplayNameAndInfo({
        event: ev,
        section: adjSec,
        baseMeta: dm,
        language: 'ar',
        dimUnit: 'mm',
      });
      parts.push(
        ev.fittingType,
        TRANSLATIONS.en.ductVertexTypes[ev.fittingType] ?? '',
        TRANSLATIONS.ar.ductVertexTypes[ev.fittingType] ?? '',
        evEn.displayName,
        evEn.displayInfo,
        evAr.displayName,
        evAr.displayInfo,
        ev.note ?? '',
        ev.connectionSize ?? '',
        ev.offsetDepthMm ? `${ev.offsetDepthMm}` : '',
        ev.arcRadiusMm ? `${ev.arcRadiusMm}` : '',
        ev.endWidthMm && ev.endHeightMm
          ? `${ev.endWidthMm}x${ev.endHeightMm} ${ev.endWidthMm} ${ev.endHeightMm}`
          : '',
        ev.endDiameterMm ? `${ev.endDiameterMm} ø${ev.endDiameterMm}` : ''
      );
      if (ev.fittingType.startsWith('ELBOW')) {
        parts.push('elbow كوع اكواع كيعان', ev.angleDeg ? `${ev.angleDeg}° ${ev.angleDeg}` : '');
      } else if (ev.fittingType === 'OFFSET') {
        parts.push('offset اوفست انحراف نزول صعود');
      } else if (ev.fittingType === 'REDUCER') {
        parts.push('reducer نقاص نقاصات مسلوب');
      } else if (ev.fittingType === 'DAMPER') {
        parts.push('damper دنبر دامبر');
      } else if (ev.fittingType === 'DIFFUSER') {
        parts.push('diffuser ديفيوزر مخرج مخارج');
      } else if (ev.fittingType === 'END_CAP') {
        parts.push('cap endcap طبه نهايه');
      }
    }
  }

  if (generalHvac?.hasDuctSpecs) {
    parts.push(
      'duct دكت',
      generalHvac.system,
      SYSTEM_SEARCH_ALIASES[generalHvac.system] ?? '',
      generalHvac.shape,
      SHAPE_SEARCH_ALIASES[generalHvac.shape] ?? '',
      generalHvac.sizeText,
      generalHvac.gaugeLabel
    );
    if (generalHvac.widthMm && generalHvac.heightMm) {
      parts.push(`${generalHvac.widthMm}x${generalHvac.heightMm}`, `${generalHvac.widthMm}`, `${generalHvac.heightMm}`);
    }
    if (generalHvac.diameterMm) parts.push(`${generalHvac.diameterMm}`, `ø${generalHvac.diameterMm}`);
    if (generalHvac.endWidthMm && generalHvac.endHeightMm) {
      parts.push(`${generalHvac.endWidthMm}x${generalHvac.endHeightMm}`);
    }
    if (generalHvac.isReducer) parts.push('reducer نقاص مسلوب');
    if (generalHvac.isCurveElbow) parts.push('elbow كوع قوس ارك');
  }

  if (ductDetails) {
    const compactGauge = ductDetails.gaugeLabel.replace(/\s+/g, '');
    const gaugeNum = ductDetails.gaugeLabel.replace(/[^0-9]/g, '');
    parts.push(
      ductDetails.mainLineDisplayName,
      ductDetails.sizeText,
      ductDetails.gaugeLabel,
      compactGauge,
      gaugeNum ? `${gaugeNum}g ${gaugeNum}ga gauge جيج` : '',
      ductDetails.ductSummaryLine ?? ''
    );
    if (ductDetails.riserLengthMeters > 0) {
      parts.push('riser رايزر صاعد نازل');
    }
    for (const sec of ductDetails.sections) {
      const secGaugeCompact = sec.gaugeLabel.replace(/\s+/g, '');
      parts.push(
        sec.name ?? '',
        sec.info ?? '',
        sec.sizeText,
        sec.gaugeLabel,
        secGaugeCompact,
        sec.shape ? SHAPE_SEARCH_ALIASES[sec.shape] ?? '' : ''
      );
    }
  }

  return normalizeQuantitiesSearchText(parts.join(' '));
}

function getRowMaxDimMm(row: QuantitiesComputedRow): number {
  let maxDim = 0;
  const dm = row.item.ductMeta;
  if (dm) {
    maxDim = Math.max(maxDim, dm.widthMm ?? 0, dm.heightMm ?? 0, dm.diameterMm ?? 0);
    for (const seg of dm.segments ?? []) {
      maxDim = Math.max(maxDim, seg.widthMm ?? 0, seg.heightMm ?? 0, seg.diameterMm ?? 0);
    }
  }
  const gh = row.generalHvac;
  if (gh) {
    maxDim = Math.max(
      maxDim,
      gh.widthMm ?? 0,
      gh.heightMm ?? 0,
      gh.diameterMm ?? 0,
      gh.endWidthMm ?? 0,
      gh.endHeightMm ?? 0,
      gh.endDiameterMm ?? 0
    );
  }
  if (row.ductDetails) {
    for (const s of row.ductDetails.sections) {
      maxDim = Math.max(maxDim, s.widthMm ?? 0, s.heightMm ?? 0, s.diameterMm ?? 0);
    }
  }
  return maxDim;
}

export function getRowLengthMetersApprox(
  row: QuantitiesComputedRow,
  displayUnit: MeasurementUnit = 'm'
): number {
  if (row.ductDetails) return row.ductDetails.netLengthMeters;
  if (row.lengthInUnit > 0) {
    return row.lengthInUnit / METERS_TO_UNIT_FACTOR[displayUnit];
  }
  return 0;
}

export function getRowMaxDimensionMm(row: QuantitiesComputedRow): number {
  return getRowMaxDimMm(row);
}

/**
 * Evaluates smart normalized tokens including bilingual keywords, dimension shapes (800*400),
 * Arabic digits, page tokens (p1, p2), and numeric comparisons (>5m, >800, >20kg, <400mm).
 */
export function matchesQuantitiesSearchToken(
  row: QuantitiesComputedRow,
  haystack: string,
  token: string,
  displayUnit: MeasurementUnit = 'm'
): boolean {
  const cmpMatch = token.match(/^([><]=?)(\d+(?:\.\d+)?)(mm|m|م|kg|كجم|m2|sqm|م2)?$/);
  if (cmpMatch) {
    const op = cmpMatch[1];
    const threshold = parseFloat(cmpMatch[2]);
    const unit = cmpMatch[3] ?? '';
    if (!Number.isFinite(threshold)) return haystack.includes(token);

    let actual: number;
    if (unit === 'kg' || unit === 'كجم') {
      actual = row.ductDetails?.totalWeightKg ?? 0;
    } else if (unit === 'm2' || unit === 'sqm' || unit === 'م2') {
      actual = row.ductDetails?.totalGiAreaSqM ?? row.areaInUnitSq;
    } else if (unit === 'm' || unit === 'م') {
      actual = getRowLengthMetersApprox(row, displayUnit);
    } else if (unit === 'mm') {
      actual = row.clearanceStatus?.trueGapMm ?? row.item.clearanceMeta?.trueGapMm ?? getRowMaxDimMm(row);
    } else if (threshold >= 50) {
      actual = row.clearanceStatus?.trueGapMm ?? row.item.clearanceMeta?.trueGapMm ?? getRowMaxDimMm(row);
    } else {
      actual = getRowLengthMetersApprox(row, displayUnit);
    }

    if (op === '>') return actual > threshold;
    if (op === '>=') return actual >= threshold;
    if (op === '<') return actual > 0 && actual < threshold;
    return actual > 0 && actual <= threshold;
  }

  if (/^p\d+$/.test(token)) {
    return `p${row.item.pageIndex + 1}` === token;
  }

  if (haystack.includes(token)) return true;

  // Match gauge shorthand without spaces (e.g. "22ga" vs "22 ga")
  const gaMatch = token.match(/^(\d{2})g(?:a)?$/);
  if (gaMatch && haystack.includes(`${gaMatch[1]} ga`)) return true;

  // Allow matching numeric dimension without diameter symbol
  const strippedDia = token.replace(/^ø/, '');
  if (strippedDia !== token && haystack.includes(strippedDia)) return true;

  return false;
}

export interface ConsolidatedSizeGaugeRow {
  key: string;
  system: HvacSystemCategory;
  systemLabel: string;
  shape: 'RECTANGULAR' | 'ROUND' | 'FLEX';
  sizeText: string;
  widthMm?: number;
  heightMm?: number;
  diameterMm?: number;
  gaugeLabel: string;
  pieceCount: number;
  runCount: number;
  runNames: string[];
  totalLengthMeters: number;
  totalGiAreaSqM: number;
  totalInsulationSqM: number;
  totalWeightKg: number;
  estimatedSheets: number;
}

export interface ConsolidatedGaugeTotal {
  gaugeLabel: string;
  pieceCount: number;
  totalLengthMeters: number;
  totalGiAreaSqM: number;
  totalInsulationSqM: number;
  totalWeightKg: number;
  estimatedSheets: number;
}

export interface ConsolidatedSystemTotal {
  system: HvacSystemCategory;
  systemLabel: string;
  runCount: number;
  totalLengthMeters: number;
  totalGiAreaSqM: number;
  totalInsulationSqM: number;
  totalWeightKg: number;
  estimatedSheets: number;
}

export interface QuantitiesSizeGaugeMatrix {
  sizeRows: ConsolidatedSizeGaugeRow[];
  gaugeTotals: ConsolidatedGaugeTotal[];
  systemTotals: ConsolidatedSystemTotal[];
  totals: {
    pieceCount: number;
    totalLengthMeters: number;
    totalGiAreaSqM: number;
    totalInsulationSqM: number;
    totalWeightKg: number;
    estimatedSheets: number;
  };
}

function formatMatrixSizeText(
  shape: 'RECTANGULAR' | 'ROUND' | 'FLEX',
  widthMm: number | undefined,
  heightMm: number | undefined,
  diameterMm: number | undefined,
  dimUnit: DuctDimUnit,
  fallbackText: string
): string {
  if ((shape === 'ROUND' || shape === 'FLEX') && diameterMm && diameterMm > 0) {
    return `Ø${formatMmForUnit(diameterMm, dimUnit)}`;
  }
  if (widthMm && widthMm > 0) {
    const h = heightMm && heightMm > 0 ? heightMm : widthMm;
    return `${formatMmForUnit(widthMm, dimUnit)}×${formatMmForUnit(h, dimUnit)}`;
  }
  return fallbackText || '—';
}

export function compareGaugeLabels(a: string, b: string): number {
  const oa = GAUGE_SORT_ORDER[a] ?? 99;
  const ob = GAUGE_SORT_ORDER[b] ?? 99;
  if (oa !== ob) return oa - ob;
  return a.localeCompare(b, 'en', { numeric: true });
}

/**
 * Consolidates Quantities rows into a unified Size × System × Gauge procurement & fabrication matrix.
 */
export function buildQuantitiesSizeGaugeMatrix(
  rows: QuantitiesComputedRow[],
  language: AppLanguage,
  dimUnit: DuctDimUnit = 'mm'
): QuantitiesSizeGaugeMatrix {
  const t = TRANSLATIONS[language];
  const sizeBuckets = new Map<
    string,
    ConsolidatedSizeGaugeRow & { runIds: Set<string>; runNameSet: Set<string> }
  >();
  const gaugeMap = new Map<string, ConsolidatedGaugeTotal>();
  const systemMap = new Map<
    HvacSystemCategory,
    ConsolidatedSystemTotal & { runIds: Set<string> }
  >();

  for (const row of rows) {
    const { item, ductDetails, generalHvac } = row;
    if (!ductDetails) continue;
    const effSystem: HvacSystemCategory =
      item.ductMeta?.system ?? generalHvac?.system ?? 'SUPPLY';
    const runName = ductDetails.mainLineDisplayName;

    let sysEntry = systemMap.get(effSystem);
    if (!sysEntry) {
      sysEntry = {
        system: effSystem,
        systemLabel: t.ductSystems[effSystem] ?? effSystem,
        runCount: 0,
        totalLengthMeters: 0,
        totalGiAreaSqM: 0,
        totalInsulationSqM: 0,
        totalWeightKg: 0,
        estimatedSheets: 0,
        runIds: new Set(),
      };
      systemMap.set(effSystem, sysEntry);
    }
    if (!sysEntry.runIds.has(item.id)) {
      sysEntry.runIds.add(item.id);
      sysEntry.runCount++;
    }
    sysEntry.totalLengthMeters += ductDetails.netLengthMeters;
    sysEntry.totalGiAreaSqM += ductDetails.totalGiAreaSqM;
    sysEntry.totalInsulationSqM += ductDetails.totalInsulationSqM;
    sysEntry.totalWeightKg += ductDetails.totalWeightKg;
    sysEntry.estimatedSheets += ductDetails.estimatedSheets;

    const runTotalArea = Math.max(0, ductDetails.totalGiAreaSqM);
    const segments = ductDetails.sections;

    if (segments.length === 0) {
      const fallbackShape = item.ductMeta?.shape ?? generalHvac?.shape ?? 'RECTANGULAR';
      const wMm = item.ductMeta?.widthMm ?? generalHvac?.widthMm;
      const hMm = item.ductMeta?.heightMm ?? generalHvac?.heightMm;
      const dMm = item.ductMeta?.diameterMm ?? generalHvac?.diameterMm;
      const gauge = ductDetails.gaugeLabel || '—';
      const sizeText = formatMatrixSizeText(fallbackShape, wMm, hMm, dMm, dimUnit, ductDetails.sizeText);
      const key = `${effSystem}|${fallbackShape}|${wMm ?? ''}|${hMm ?? ''}|${dMm ?? ''}|${sizeText}|${gauge}`;

      let b = sizeBuckets.get(key);
      if (!b) {
        b = {
          key,
          system: effSystem,
          systemLabel: t.ductSystems[effSystem] ?? effSystem,
          shape: fallbackShape,
          sizeText,
          widthMm: wMm,
          heightMm: hMm,
          diameterMm: dMm,
          gaugeLabel: gauge,
          pieceCount: 0,
          runCount: 0,
          runNames: [],
          totalLengthMeters: 0,
          totalGiAreaSqM: 0,
          totalInsulationSqM: 0,
          totalWeightKg: 0,
          estimatedSheets: 0,
          runIds: new Set(),
          runNameSet: new Set(),
        };
        sizeBuckets.set(key, b);
      }
      b.pieceCount += 1;
      if (!b.runIds.has(item.id)) {
        b.runIds.add(item.id);
        b.runCount++;
      }
      if (!b.runNameSet.has(runName)) {
        b.runNameSet.add(runName);
        b.runNames.push(runName);
      }
      b.totalLengthMeters += ductDetails.netLengthMeters;
      b.totalGiAreaSqM += ductDetails.totalGiAreaSqM;
      b.totalInsulationSqM += ductDetails.totalInsulationSqM;
      b.totalWeightKg += ductDetails.totalWeightKg;
      b.estimatedSheets += ductDetails.estimatedSheets;

      let gEntry = gaugeMap.get(gauge);
      if (!gEntry) {
        gEntry = {
          gaugeLabel: gauge,
          pieceCount: 0,
          totalLengthMeters: 0,
          totalGiAreaSqM: 0,
          totalInsulationSqM: 0,
          totalWeightKg: 0,
          estimatedSheets: 0,
        };
        gaugeMap.set(gauge, gEntry);
      }
      gEntry.pieceCount += 1;
      gEntry.totalLengthMeters += ductDetails.netLengthMeters;
      gEntry.totalGiAreaSqM += ductDetails.totalGiAreaSqM;
      gEntry.totalInsulationSqM += ductDetails.totalInsulationSqM;
      gEntry.totalWeightKg += ductDetails.totalWeightKg;
      gEntry.estimatedSheets += ductDetails.estimatedSheets;
      continue;
    }

    for (const sec of segments) {
      const share =
        runTotalArea > 1e-6
          ? sec.surfaceAreaSqM / runTotalArea
          : 1 / Math.max(1, segments.length);
      const secWeightKg = ductDetails.totalWeightKg * share;
      const secInsSqM = ductDetails.totalInsulationSqM * share;
      const secSheets = ductDetails.estimatedSheets * share;
      const gauge = sec.gaugeLabel || ductDetails.gaugeLabel || '—';
      const sizeText = sec.isReducer
        ? `${sec.startDiameterMm ? `Ø${formatMmForUnit(sec.startDiameterMm, dimUnit)}` : `${formatMmForUnit(sec.startWidthMm ?? 0, dimUnit)}×${formatMmForUnit(sec.startHeightMm ?? 0, dimUnit)}`} → ${formatMatrixSizeText(sec.shape, sec.widthMm, sec.heightMm, sec.diameterMm, dimUnit, sec.sizeText)}`
        : formatMatrixSizeText(sec.shape, sec.widthMm, sec.heightMm, sec.diameterMm, dimUnit, sec.sizeText);
      const key = `${effSystem}|${sec.shape}|${sec.isReducer ? 'RED' : 'ST'}|${sec.widthMm ?? ''}|${sec.heightMm ?? ''}|${sec.diameterMm ?? ''}|${sizeText}|${gauge}`;

      let b = sizeBuckets.get(key);
      if (!b) {
        b = {
          key,
          system: effSystem,
          systemLabel: t.ductSystems[effSystem] ?? effSystem,
          shape: sec.shape,
          sizeText,
          widthMm: sec.widthMm,
          heightMm: sec.heightMm,
          diameterMm: sec.diameterMm,
          gaugeLabel: gauge,
          pieceCount: 0,
          runCount: 0,
          runNames: [],
          totalLengthMeters: 0,
          totalGiAreaSqM: 0,
          totalInsulationSqM: 0,
          totalWeightKg: 0,
          estimatedSheets: 0,
          runIds: new Set(),
          runNameSet: new Set(),
        };
        sizeBuckets.set(key, b);
      }
      b.pieceCount += 1;
      if (!b.runIds.has(item.id)) {
        b.runIds.add(item.id);
        b.runCount++;
      }
      if (!b.runNameSet.has(runName)) {
        b.runNameSet.add(runName);
        b.runNames.push(runName);
      }
      b.totalLengthMeters += sec.totalLengthMeters;
      b.totalGiAreaSqM += sec.surfaceAreaSqM;
      b.totalInsulationSqM += secInsSqM;
      b.totalWeightKg += secWeightKg;
      b.estimatedSheets += secSheets;

      let gEntry = gaugeMap.get(gauge);
      if (!gEntry) {
        gEntry = {
          gaugeLabel: gauge,
          pieceCount: 0,
          totalLengthMeters: 0,
          totalGiAreaSqM: 0,
          totalInsulationSqM: 0,
          totalWeightKg: 0,
          estimatedSheets: 0,
        };
        gaugeMap.set(gauge, gEntry);
      }
      gEntry.pieceCount += 1;
      gEntry.totalLengthMeters += sec.totalLengthMeters;
      gEntry.totalGiAreaSqM += sec.surfaceAreaSqM;
      gEntry.totalInsulationSqM += secInsSqM;
      gEntry.totalWeightKg += secWeightKg;
      gEntry.estimatedSheets += secSheets;
    }
  }

  const sizeRows: ConsolidatedSizeGaugeRow[] = Array.from(sizeBuckets.values())
    .map(({ runIds: _ids, runNameSet: _names, ...rest }) => ({
      ...rest,
      estimatedSheets: Number(rest.estimatedSheets.toFixed(1)),
    }))
    .sort((a, b) => {
      if (Math.abs(b.totalWeightKg - a.totalWeightKg) > 0.05) {
        return b.totalWeightKg - a.totalWeightKg;
      }
      return b.totalLengthMeters - a.totalLengthMeters;
    });

  const gaugeTotals: ConsolidatedGaugeTotal[] = Array.from(gaugeMap.values())
    .map((g) => ({
      ...g,
      estimatedSheets: Number(g.estimatedSheets.toFixed(1)),
    }))
    .sort((a, b) => compareGaugeLabels(a.gaugeLabel, b.gaugeLabel));

  const systemTotals: ConsolidatedSystemTotal[] = Array.from(systemMap.values())
    .map(({ runIds: _ids, ...rest }) => ({
      ...rest,
      estimatedSheets: Number(rest.estimatedSheets.toFixed(1)),
    }))
    .sort((a, b) => b.totalWeightKg - a.totalWeightKg);

  const totals = {
    pieceCount: sizeRows.reduce((s, r) => s + r.pieceCount, 0),
    totalLengthMeters: sizeRows.reduce((s, r) => s + r.totalLengthMeters, 0),
    totalGiAreaSqM: sizeRows.reduce((s, r) => s + r.totalGiAreaSqM, 0),
    totalInsulationSqM: sizeRows.reduce((s, r) => s + r.totalInsulationSqM, 0),
    totalWeightKg: sizeRows.reduce((s, r) => s + r.totalWeightKg, 0),
    estimatedSheets: Number(
      sizeRows.reduce((s, r) => s + r.estimatedSheets, 0).toFixed(1)
    ),
  };

  return { sizeRows, gaugeTotals, systemTotals, totals };
}
