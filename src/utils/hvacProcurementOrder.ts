import {
  AppLanguage,
  DuctBuySummary,
  DuctElbowRadiusRef,
  DuctFittingGroupRow,
  DuctFittingKind,
  DuctGaugeGuidelineConfig,
  DuctLayerSizeGroupRow,
  DuctSegmentEditSource,
  DuctSizeScheduleSummary,
  DuctVertexFittingType,
  HvacSystemCategory,
  MeasurementItem,
  MeasurementUnit,
  PageCalibration,
} from '../types/scalemeter';
import { TRANSLATIONS } from '../i18n/translations';
import {
  convertLength,
  formatNumeric,
  getScaleFactorPerHeight,
  isotropicDistance,
} from './geometry';
import { getSmacnaGaugeLabel } from './hvacFittingsAndSizesEngine';
import { resolveRunSectionsWithElevations } from './hvacSectionSizingEngine';
import {
  summarizeMixedDuctGaugeLabel,
  summarizeMixedDuctSizeLabel,
} from './ductMainLineSegments';
import {
  computeDuctRunLengthAndGiArea,
  getDuctFittingEventShortLabel,
  resolveCanonicalOrExactElbowDeg,
  summarizeDuctVertexEvents,
} from './smartDuctPathEngine';
import {
  DuctDimUnit,
  resolveDuctSegmentDisplayNameAndInfo,
  resolveDuctVertexFittingDisplayNameAndInfo,
} from './hvacFittingAutoNameInfo';
import {
  buildDuctOptionGroups,
  DuctExportStatus,
  resolveDuctRunOptionGroupName,
} from './ductOrderGroups';
import {
  computeGiWeightKg,
  computeSheetAreaSqM,
  DEFAULT_SHEET_LENGTH_M,
  DEFAULT_SHEET_WIDTH_M,
  formatDimMmInMeters,
  getSmacnaGaugeSpec,
  normalizeGuidelineConfig,
  SMACNA_GAUGE_CHART,
  SMACNA_GAUGE_CODES,
  type SmacnaGaugeSpec,
} from './smacnaGaugeGuideline';

export const STANDARD_GI_SHEET_WIDTH_M = DEFAULT_SHEET_WIDTH_M;
export const STANDARD_GI_SHEET_HEIGHT_M = DEFAULT_SHEET_LENGTH_M;
export const STANDARD_GI_SHEET_AREA_SQM = STANDARD_GI_SHEET_WIDTH_M * STANDARD_GI_SHEET_HEIGHT_M; // 2.9768 m²

export type { SmacnaGaugeSpec };

export const SMACNA_GAUGE_SPECS: Record<string, SmacnaGaugeSpec> = SMACNA_GAUGE_CHART;

export type OrderFittingKind = DuctFittingKind | 'ELBOW_ARC' | 'OFFSET';

export interface DrawnDuctSegmentOrderRow {
  segmentIndex: number;
  name?: string;
  shape: 'RECTANGULAR' | 'ROUND' | 'FLEX';
  sizeText: string;
  gaugeLabel: string;
  elevationMm?: number;
  cfm?: number;
  info?: string;
  source?: DuctSegmentEditSource;
  hasOverride?: boolean;
  netLengthMeters: number;
  buyLengthMeters: number;
  netAreaSqM: number;
  buyAreaSqM: number;
  netWeightKg?: number;
  buyWeightKg?: number;
}

export interface DrawnDuctPointOrderRow {
  vertexIndex: number;
  fittingType: DuctVertexFittingType;
  label: string;
  detail: string;
  downstreamElevationMm?: number;
  downstreamCfm?: number;
  note?: string;
}

export interface DrawnDuctRunOrderRow {
  id: string;
  label: string;
  mainLineName?: string;
  system: HvacSystemCategory;
  shape: 'RECTANGULAR' | 'ROUND' | 'FLEX';
  sizeText: string;
  elevationMm?: number;
  netLengthMeters: number;
  buyLengthMeters: number;
  stickCount: number;
  netAreaSqM: number;
  buyAreaSqM: number;
  netWeightKg?: number;
  buyWeightKg?: number;
  gaugeLabel: string;
  eventsSummary: string;
  fittingsCount: number;
  elbowRadiusMode?: DuctElbowRadiusRef;
  events: NonNullable<MeasurementItem['ductMeta']>['events'];
  pointDetails: DrawnDuctPointOrderRow[];
  segments: DrawnDuctSegmentOrderRow[];
  included: boolean;
  lineNumber: number;
  optionGroup: string;
  exportStatus: DuctExportStatus;
  exportedAt?: number;
}

export interface GiGaugeOrderRow {
  gaugeLabel: string;
  thicknessMm: number;
  kgPerSqM: number;
  lbPerSqFt: number;
  netAreaSqM: number;
  buyAreaSqM: number;
  sheetCount: number;
  weightKg: number;
  sizesIncluded: string[];
}

export interface MergedFittingOrderRow {
  key: string;
  kind: OrderFittingKind;
  label: string;
  system: HvacSystemCategory;
  autoCount: number;
  drawnCount: number;
  finalCount: number;
  isOverridden: boolean;
  sizeBreakdown: string;
  sourceGroupKey?: string;
}

export interface CustomOrderAccessoryItem {
  id: string;
  name: string;
  unit: string;
  qty: number;
  source?: 'MANUAL' | 'CALCULATOR';
  fittingType?: string;
  specText?: string;
  gaugeLabel?: string;
  areaSqM?: number;
  netWeightKg?: number;
  jointingKg?: number;
  totalWeightKg?: number;
  sheetCount?: number;
  system?: HvacSystemCategory;
  createdAt?: number;
}

export interface HvacAccessoriesEstimate {
  insulationSqM: number;
  hangerSetsCount: number;
  threadedRodMeters: number;
  flangeCornersCount: number;
  sealantTubesCount: number;
  foilTapeRollsCount: number;
}

export interface CalculatorTakeoffSummaryTotals {
  itemsCount: number;
  totalAreaSqM: number;
  totalWeightKg: number;
  totalSheets: number;
}

export interface HvacProcurementOrderSummary {
  drawnRunRows: DrawnDuctRunOrderRow[];
  giSheetRowsByGauge: GiGaugeOrderRow[];
  mergedFittingRows: MergedFittingOrderRow[];
  accessories: HvacAccessoriesEstimate;
  customItems: CustomOrderAccessoryItem[];
  calculatorTakeoffTotals: CalculatorTakeoffSummaryTotals;
  flexTotalMeters: number;
  flexBoxes10mCount: number;
  totals: {
    drawnRunsCount: number;
    includedDrawnRunsCount: number;
    totalNetMeters: number;
    totalBuyMeters: number;
    totalSticks: number;
    totalNetAreaSqM: number;
    totalGiAreaSqM: number;
    totalSheets: number;
    totalWeightKg: number;
    totalFittings: number;
  };
  calibrated: boolean;
  wastePercent: number;
  stickLengthMeters: number;
  hangerSpacingMeters: number;
  includeCadLayersInOrder: boolean;
  includeDrawnRunsInOrder: boolean;
  includeInsulation: boolean;
  insulationThicknessMm: number;
  includeHangersAndFlanges: boolean;
}

function getDrawnRunSizeSpec(meta: NonNullable<MeasurementItem['ductMeta']>): {
  sizeText: string;
  perimeterMeters: number;
  maxDimMm: number;
  isFlex: boolean;
} {
  const isFlex = meta.shape === 'FLEX' || meta.system === 'FLEX';
  if (meta.shape === 'ROUND' && meta.diameterMm && meta.diameterMm > 0) {
    return {
      sizeText: `Ø${meta.diameterMm} mm`,
      perimeterMeters: (Math.PI * meta.diameterMm) / 1000,
      maxDimMm: meta.diameterMm,
      isFlex,
    };
  }
  if (meta.widthMm && meta.widthMm > 0) {
    const h = meta.heightMm && meta.heightMm > 0 ? meta.heightMm : meta.widthMm;
    return {
      sizeText: `${meta.widthMm}×${h} mm`,
      perimeterMeters: (2 * (meta.widthMm + h)) / 1000,
      maxDimMm: Math.max(meta.widthMm, h),
      isFlex,
    };
  }
  if (meta.diameterMm && meta.diameterMm > 0) {
    return {
      sizeText: `Ø${meta.diameterMm} mm`,
      perimeterMeters: (Math.PI * meta.diameterMm) / 1000,
      maxDimMm: meta.diameterMm,
      isFlex,
    };
  }
  return {
    sizeText: '—',
    perimeterMeters: 0,
    maxDimMm: 0,
    isFlex,
  };
}

function mapVertexTypeToOrderKind(fittingType: DuctVertexFittingType): OrderFittingKind | null {
  switch (fittingType) {
    case 'ELBOW_90':
      return 'ELBOW_90';
    case 'ELBOW_60':
      return 'ELBOW_60';
    case 'ELBOW_45':
      return 'ELBOW_45';
    case 'ELBOW_30':
      return 'ELBOW_30';
    case 'ELBOW_ARC':
      return 'ELBOW_ARC';
    case 'OFFSET':
      return 'OFFSET';
    case 'TEE_CONNECTION':
      return 'TEE';
    case 'REDUCER':
      return 'REDUCER';
    case 'DAMPER':
      return 'DAMPER';
    case 'DIFFUSER':
      return 'DIFFUSER';
    case 'VAV_EQUIPMENT':
      return 'VAV_EQUIPMENT';
    case 'END_CAP':
      return 'END_CAP';
    default:
      return null;
  }
}

export function getOrderFittingKindLabel(kind: OrderFittingKind, language: AppLanguage): string {
  const t = TRANSLATIONS[language];
  if (kind === 'ELBOW_ARC') return t.ductVertexTypes.ELBOW_ARC;
  if (kind === 'OFFSET') return t.ductVertexTypes.OFFSET;
  return t.fittingKinds[kind];
}

export function extractDrawnDuctRuns(input: {
  measurements: MeasurementItem[];
  pageWidthPx: number;
  pageHeightPx: number;
  calibration: PageCalibration | undefined;
  wastePercent: number;
  stickLengthMeters: number;
  systemFilter?: HvacSystemCategory | 'ALL';
  excludedRunIds?: ReadonlySet<string>;
  language: AppLanguage;
  dimUnit?: DuctDimUnit;
  gaugeGuideline?: DuctGaugeGuidelineConfig | null;
}): DrawnDuctRunOrderRow[] {
  const {
    measurements,
    pageWidthPx,
    pageHeightPx,
    calibration,
    wastePercent,
    stickLengthMeters,
    systemFilter = 'ALL',
    excludedRunIds,
    language,
    dimUnit = 'mm',
    gaugeGuideline,
  } = input;

  const metersPerHeight = calibration ? getScaleFactorPerHeight(calibration, 'm') : null;
  const calibrated = Boolean(metersPerHeight && metersPerHeight > 0);
  const aspect = pageWidthPx / Math.max(1, pageHeightPx);
  const wasteMul = 1 + Math.max(0, wastePercent) / 100;
  const safeStickM = Math.max(0.1, stickLengthMeters);

  const rows: DrawnDuctRunOrderRow[] = [];
  for (const m of measurements) {
    if (!m.ductMeta) continue;
    const dm = m.ductMeta;
    if (systemFilter !== 'ALL' && dm.system !== systemFilter) continue;

    const resolvedSections =
      calibrated && metersPerHeight
        ? resolveRunSectionsWithElevations(m.points, dm, calibration, aspect, undefined, gaugeGuideline)
        : null;

    const netLengthMeters = resolvedSections ? resolvedSections.totalLengthMeters : 0;
    const surfaceAreaSqM = resolvedSections ? resolvedSections.totalSurfaceAreaSqM : 0;

    const buyLengthMeters = netLengthMeters * wasteMul;
    const stickCount =
      calibrated && buyLengthMeters > 0 ? Math.max(1, Math.ceil(buyLengthMeters / safeStickM)) : 0;

    const { sizeText: baseSizeText, perimeterMeters, maxDimMm, isFlex } = getDrawnRunSizeSpec(dm);
    const segmentRows: DrawnDuctSegmentOrderRow[] = resolvedSections
      ? resolvedSections.sections.map((sec, secPos, arr) => {
          const spec = dm.segments?.find((s) => s.segmentIndex === sec.segmentIndex);
          const curve = dm.segmentCurves?.find((c) => c.segmentIndex === sec.segmentIndex);
          const segDisplay = resolveDuctSegmentDisplayNameAndInfo({
            segmentIndex: sec.segmentIndex,
            spec,
            section: sec,
            prevSection: secPos > 0 ? arr[secPos - 1] : undefined,
            curve,
            language,
            dimUnit,
          });
          const effectiveName = spec?.name?.trim() || (segDisplay.isAutoName ? segDisplay.displayName : sec.name);
          const effectiveInfo = spec?.info?.trim() || segDisplay.displayInfo || sec.info;
          const segIsFlex = sec.shape === 'FLEX' || dm.system === 'FLEX';
          const segNetLen = sec.totalLengthMeters;
          const segBuyLen = segNetLen * wasteMul;
          const segNetArea = segIsFlex ? 0 : sec.surfaceAreaSqM;
          const segBuyArea = segNetArea * wasteMul;
          const segGaugeLabel = segIsFlex ? 'FLEX' : sec.gaugeLabel;
          return {
            segmentIndex: sec.segmentIndex,
            ...(effectiveName ? { name: effectiveName } : {}),
            shape: sec.shape,
            sizeText: sec.sizeText !== '—' ? `${sec.sizeText} mm` : baseSizeText,
            gaugeLabel: segGaugeLabel,
            ...(sec.elevationMm !== undefined ? { elevationMm: sec.elevationMm } : {}),
            ...(sec.cfm !== undefined ? { cfm: sec.cfm } : {}),
            ...(effectiveInfo ? { info: effectiveInfo } : {}),
            ...(sec.source ? { source: sec.source } : {}),
            ...(sec.hasOverride ? { hasOverride: true } : {}),
            netLengthMeters: segNetLen,
            buyLengthMeters: segBuyLen,
            netAreaSqM: segNetArea,
            buyAreaSqM: segBuyArea,
            netWeightKg: computeGiWeightKg(segNetArea, segGaugeLabel),
            buyWeightKg: computeGiWeightKg(segBuyArea, segGaugeLabel),
          };
        })
      : [];

    const fallbackNetAreaSqM = !isFlex && perimeterMeters > 0 ? netLengthMeters * perimeterMeters : 0;
    const summedSegNetArea =
      segmentRows.length > 0
        ? segmentRows.reduce((acc, s) => acc + s.netAreaSqM, 0)
        : 0;
    const netAreaSqM =
      segmentRows.length > 0
        ? summedSegNetArea
        : !isFlex
          ? surfaceAreaSqM > 0
            ? surfaceAreaSqM
            : fallbackNetAreaSqM
          : 0;
    const buyAreaSqM = netAreaSqM * wasteMul;
    const baseGaugeLabel = isFlex
      ? 'FLEX'
      : maxDimMm > 0
        ? getSmacnaGaugeLabel(maxDimMm, gaugeGuideline)
        : '—';
    const gaugeLabel =
      resolvedSections && resolvedSections.sections.length > 0
        ? summarizeMixedDuctGaugeLabel(resolvedSections.sections, baseGaugeLabel)
        : baseGaugeLabel;
    const netWeightKg =
      segmentRows.length > 0
        ? segmentRows.reduce((acc, s) => acc + (s.netWeightKg ?? 0), 0)
        : computeGiWeightKg(netAreaSqM, baseGaugeLabel);
    const buyWeightKg =
      segmentRows.length > 0
        ? segmentRows.reduce((acc, s) => acc + (s.buyWeightKg ?? 0), 0)
        : computeGiWeightKg(buyAreaSqM, baseGaugeLabel);
    const sizeText =
      resolvedSections && resolvedSections.sections.length > 0
        ? summarizeMixedDuctSizeLabel(resolvedSections.sections, baseSizeText)
        : baseSizeText;

    const evCounts = summarizeDuctVertexEvents(dm.events);
    const riserElbows = resolvedSections?.riserElbowsCount ?? 0;
    const fittingsCount =
      evCounts.elbows90 +
      evCounts.elbows60 +
      evCounts.elbows45 +
      evCounts.elbows30 +
      evCounts.elbowsArc +
      evCounts.offsets +
      evCounts.connections +
      evCounts.reducers +
      evCounts.dampers +
      evCounts.diffusers +
      evCounts.vavUnits +
      evCounts.endCaps +
      riserElbows;

    const eventChips: string[] = [];
    const pointDetails: DrawnDuctPointOrderRow[] = [];
    const sortedEvents = [...dm.events].sort((a, b) => a.vertexIndex - b.vertexIndex);
    for (const ev of sortedEvents) {
      const hasMeta =
        ev.fittingType !== 'NONE' ||
        Boolean(ev.note?.trim()) ||
        ev.downstreamElevationMm !== undefined ||
        ev.downstreamCfm !== undefined;
      if (!hasMeta) continue;
      const segIdxForEv = ev.segmentIndex ?? Math.max(0, ev.vertexIndex - 1);
      const secForEv = resolvedSections?.sections[
        Math.min((resolvedSections.sections.length || 1) - 1, Math.max(0, segIdxForEv))
      ];
      const resolvedEv = resolveDuctVertexFittingDisplayNameAndInfo({
        event: ev,
        section: secForEv,
        baseMeta: dm,
        language,
        dimUnit,
      });
      const short =
        ev.fittingType !== 'NONE'
          ? resolvedEv.displayInfo ||
            getDuctFittingEventShortLabel(ev, language, dm.elbowRadiusMode, dimUnit, dm)
          : '';
      if (short) eventChips.push(resolvedEv.displayName ? `${resolvedEv.displayName} · ${short}` : short);
      pointDetails.push({
        vertexIndex: ev.vertexIndex,
        fittingType: ev.fittingType,
        label: resolvedEv.displayName || TRANSLATIONS[language].ductVertexTypes[ev.fittingType],
        detail: short,
        ...(ev.downstreamElevationMm !== undefined
          ? { downstreamElevationMm: ev.downstreamElevationMm }
          : {}),
        ...(ev.downstreamCfm !== undefined ? { downstreamCfm: ev.downstreamCfm } : {}),
        ...(ev.note?.trim() ? { note: ev.note.trim() } : {}),
      });
    }

    const fallbackRowIdx = rows.length;
    const resolvedLineNumber =
      typeof dm.lineNumber === 'number' && Number.isFinite(dm.lineNumber) && dm.lineNumber > 0
        ? Math.round(dm.lineNumber)
        : fallbackRowIdx + 1;
    const resolvedOptionGroup = resolveDuctRunOptionGroupName({
      optionGroup: dm.optionGroup,
      mainLineName: dm.mainLineName,
      lineNumber: resolvedLineNumber,
      fallbackIndex: fallbackRowIdx,
      language,
    });
    const resolvedExportStatus: DuctExportStatus =
      dm.exportStatus === 'EXPORTED' ? 'EXPORTED' : 'PENDING';

    rows.push({
      id: m.id,
      label: m.label,
      ...(dm.mainLineName?.trim() ? { mainLineName: dm.mainLineName.trim() } : {}),
      system: dm.system,
      shape: dm.shape,
      sizeText,
      elevationMm: dm.elevationMm,
      netLengthMeters,
      buyLengthMeters,
      stickCount,
      netAreaSqM,
      buyAreaSqM,
      netWeightKg,
      buyWeightKg,
      gaugeLabel,
      eventsSummary: eventChips.slice(0, 4).join(' · '),
      fittingsCount,
      elbowRadiusMode: dm.elbowRadiusMode,
      events: dm.events,
      pointDetails,
      segments: segmentRows,
      included: !(excludedRunIds && excludedRunIds.has(m.id)),
      lineNumber: resolvedLineNumber,
      optionGroup: resolvedOptionGroup,
      exportStatus: resolvedExportStatus,
      ...(dm.exportedAt ? { exportedAt: dm.exportedAt } : {}),
    });
  }

  return rows;
}

export interface ComputeDuctProcurementOrderInput {
  language: AppLanguage;
  displayUnit: MeasurementUnit;
  layerSummary: DuctBuySummary;
  sizeSummary: DuctSizeScheduleSummary;
  fittingGroups: DuctFittingGroupRow[];
  drawnRunRows: DrawnDuctRunOrderRow[];
  wastePercent: number;
  stickLengthMeters: number;
  hangerSpacingMeters?: number;
  includeCadLayersInOrder?: boolean;
  includeDrawnRunsInOrder?: boolean;
  includeInsulation?: boolean;
  insulationThicknessMm?: number;
  includeHangersAndFlanges?: boolean;
  fittingQtyOverrides?: Record<string, number>;
  customItems?: CustomOrderAccessoryItem[];
  sheetWidthM?: number;
  sheetLengthM?: number;
}

export function computeDuctProcurementOrder(
  input: ComputeDuctProcurementOrderInput
): HvacProcurementOrderSummary {
  const {
    language,
    displayUnit,
    layerSummary,
    sizeSummary,
    fittingGroups,
    drawnRunRows,
    wastePercent,
    stickLengthMeters,
    hangerSpacingMeters = 1.8,
    includeCadLayersInOrder = true,
    includeDrawnRunsInOrder = true,
    includeInsulation = false,
    insulationThicknessMm = 25,
    includeHangersAndFlanges = true,
    fittingQtyOverrides = {},
    customItems = [],
    sheetWidthM = DEFAULT_SHEET_WIDTH_M,
    sheetLengthM = DEFAULT_SHEET_LENGTH_M,
  } = input;

  const sheetAreaSqM = computeSheetAreaSqM(sheetWidthM, sheetLengthM);
  const calibrated = layerSummary.calibrated;
  const wasteMul = 1 + Math.max(0, wastePercent) / 100;
  const safeStickM = Math.max(0.1, stickLengthMeters);
  const safeSpacingM = Math.max(0.6, hangerSpacingMeters);

  // 1. Aggregate GI sheet requirements by SMACNA Gauge
  const gaugeBuckets = new Map<
    string,
    {
      netAreaSqM: number;
      buyAreaSqM: number;
      sizes: Set<string>;
    }
  >();

  const addToGauge = (
    gaugeLabel: string,
    netAreaSqM: number,
    buyAreaSqM: number,
    sizeKey: string
  ) => {
    if (!SMACNA_GAUGE_SPECS[gaugeLabel] || buyAreaSqM <= 0) return;
    let b = gaugeBuckets.get(gaugeLabel);
    if (!b) {
      b = { netAreaSqM: 0, buyAreaSqM: 0, sizes: new Set() };
      gaugeBuckets.set(gaugeLabel, b);
    }
    b.netAreaSqM += netAreaSqM;
    b.buyAreaSqM += buyAreaSqM;
    if (sizeKey && sizeKey !== '—') b.sizes.add(sizeKey);
  };

  let cadNetMeters = 0;
  let cadBuyMeters = 0;
  let cadSticks = 0;
  let flexTotalMeters = 0;

  if (includeCadLayersInOrder) {
    if (calibrated) {
      cadNetMeters = convertLength(layerSummary.totalNetValue, displayUnit, 'm');
      cadBuyMeters = convertLength(layerSummary.totalBuyValue, displayUnit, 'm');
      cadSticks = layerSummary.totalStickCount;
    }
    for (const r of layerSummary.rows) {
      if (r.system === 'FLEX' && calibrated) {
        flexTotalMeters += convertLength(r.buyValue, displayUnit, 'm');
      }
    }
    for (const s of sizeSummary.rows) {
      if (s.system === 'FLEX') continue;
      if (s.surfaceAreaSqM > 0 && SMACNA_GAUGE_SPECS[s.gaugeLabel]) {
        const netArea = s.surfaceAreaSqM / Math.max(1, wasteMul);
        addToGauge(s.gaugeLabel, netArea, s.surfaceAreaSqM, s.sizeKey);
      }
    }
  }

  const includedRuns = includeDrawnRunsInOrder
    ? drawnRunRows.filter((r) => r.included)
    : [];

  let drawnNetMeters = 0;
  let drawnBuyMeters = 0;
  let drawnSticks = 0;

  for (const run of includedRuns) {
    drawnNetMeters += run.netLengthMeters;
    drawnBuyMeters += run.buyLengthMeters;
    drawnSticks += run.stickCount;
    if (run.segments && run.segments.length > 0) {
      for (const seg of run.segments) {
        if (seg.shape === 'FLEX' || run.system === 'FLEX') {
          flexTotalMeters += seg.buyLengthMeters;
        } else {
          addToGauge(seg.gaugeLabel, seg.netAreaSqM, seg.buyAreaSqM, seg.sizeText);
        }
      }
    } else if (run.shape === 'FLEX' || run.system === 'FLEX') {
      flexTotalMeters += run.buyLengthMeters;
    } else {
      addToGauge(run.gaugeLabel, run.netAreaSqM, run.buyAreaSqM, run.sizeText);
    }
  }

  // Include Calculator-pushed fabrication items that carry m² / gauge metadata
  const calculatorTakeoffTotals: CalculatorTakeoffSummaryTotals = {
    itemsCount: 0,
    totalAreaSqM: 0,
    totalWeightKg: 0,
    totalSheets: 0,
  };
  let extraUnmappedAreaSqM = 0;
  let extraUnmappedWeightKg = 0;
  let extraUnmappedSheets = 0;

  for (const ci of customItems) {
    if (ci.qty <= 0) continue;
    const areaSqM = typeof ci.areaSqM === 'number' && ci.areaSqM > 0 ? ci.areaSqM : 0;
    const wtKg =
      typeof ci.totalWeightKg === 'number' && ci.totalWeightKg > 0
        ? ci.totalWeightKg
        : typeof ci.netWeightKg === 'number' && ci.netWeightKg > 0
          ? ci.netWeightKg
          : 0;
    const sheets =
      typeof ci.sheetCount === 'number' && ci.sheetCount > 0
        ? ci.sheetCount
        : areaSqM > 0
          ? Math.max(1, Math.ceil((areaSqM * wasteMul) / sheetAreaSqM))
          : 0;

    if (areaSqM > 0 || wtKg > 0 || ci.source === 'CALCULATOR') {
      calculatorTakeoffTotals.itemsCount += ci.qty;
      calculatorTakeoffTotals.totalAreaSqM += areaSqM;
      calculatorTakeoffTotals.totalWeightKg += wtKg;
      calculatorTakeoffTotals.totalSheets += sheets;

      if (ci.gaugeLabel && SMACNA_GAUGE_SPECS[ci.gaugeLabel] && areaSqM > 0) {
        addToGauge(ci.gaugeLabel, areaSqM, areaSqM * wasteMul, ci.specText || ci.name);
      } else {
        extraUnmappedAreaSqM += areaSqM;
        extraUnmappedWeightKg += wtKg;
        extraUnmappedSheets += sheets;
      }
    }
  }

  const giSheetRowsByGauge: GiGaugeOrderRow[] = [];
  let totalNetAreaSqM = 0;
  let totalGiAreaSqM = 0;
  let totalSheets = 0;
  let totalWeightKg = 0;

  for (const gLabel of SMACNA_GAUGE_CODES) {
    const b = gaugeBuckets.get(gLabel);
    if (!b) continue;
    const spec = SMACNA_GAUGE_CHART[gLabel];
    const sheetCount = Math.max(1, Math.ceil(b.buyAreaSqM / sheetAreaSqM));
    const weightKg = b.buyAreaSqM * spec.kgPerSqM;
    totalNetAreaSqM += b.netAreaSqM;
    totalGiAreaSqM += b.buyAreaSqM;
    totalSheets += sheetCount;
    totalWeightKg += weightKg;
    giSheetRowsByGauge.push({
      gaugeLabel: gLabel,
      thicknessMm: spec.thicknessMm,
      kgPerSqM: spec.kgPerSqM,
      lbPerSqFt: spec.lbPerSqFt,
      netAreaSqM: b.netAreaSqM,
      buyAreaSqM: b.buyAreaSqM,
      sheetCount,
      weightKg,
      sizesIncluded: Array.from(b.sizes),
    });
  }

  // 2. Merge fittings from CAD/AI/Symbol + User Drawn Smart Duct Runs
  const mergedMap = new Map<
    string,
    {
      key: string;
      kind: OrderFittingKind;
      label: string;
      system: HvacSystemCategory;
      autoCount: number;
      drawnCount: number;
      sizes: Set<string>;
      angleCounts: Map<number, number>;
      sourceGroupKey?: string;
    }
  >();

  const isOrderElbowKind = (k: OrderFittingKind) =>
    k === 'ELBOW_90' || k === 'ELBOW_60' || k === 'ELBOW_45' || k === 'ELBOW_30' || k === 'ELBOW_ARC';

  const nominalOrderDeg = (k: OrderFittingKind): number | null => {
    switch (k) {
      case 'ELBOW_30':
        return 30;
      case 'ELBOW_45':
        return 45;
      case 'ELBOW_60':
        return 60;
      case 'ELBOW_90':
        return 90;
      default:
        return null;
    }
  };

  if (includeCadLayersInOrder) {
    for (const grp of fittingGroups) {
      const key = grp.kind === 'CUSTOM_SYMBOL' ? grp.key : `${grp.kind}::${grp.system}`;
      let entry = mergedMap.get(key);
      if (!entry) {
        entry = {
          key,
          kind: grp.kind,
          label: grp.kind === 'CUSTOM_SYMBOL' ? grp.label : getOrderFittingKindLabel(grp.kind, language),
          system: grp.system,
          autoCount: 0,
          drawnCount: 0,
          sizes: new Set(),
          angleCounts: new Map(),
          sourceGroupKey: grp.key,
        };
        mergedMap.set(key, entry);
      }
      entry.autoCount += grp.count;
      if (grp.sizeBreakdown) {
        for (const s of grp.sizeBreakdown.split(',').map((x) => x.trim()).filter(Boolean)) {
          entry.sizes.add(s);
        }
      }
      if (isOrderElbowKind(grp.kind)) {
        for (const item of grp.items ?? []) {
          if (item.angleDeg !== undefined) {
            const deg = resolveCanonicalOrExactElbowDeg(grp.kind as DuctVertexFittingType, item.angleDeg);
            entry.angleCounts.set(deg, (entry.angleCounts.get(deg) ?? 0) + 1);
          }
        }
      }
    }
  }

  for (const run of includedRuns) {
    for (const ev of run.events) {
      const kind = mapVertexTypeToOrderKind(ev.fittingType);
      if (!kind) continue;
      const key = `${kind}::${run.system}`;
      let entry = mergedMap.get(key);
      if (!entry) {
        entry = {
          key,
          kind,
          label: getOrderFittingKindLabel(kind, language),
          system: run.system,
          autoCount: 0,
          drawnCount: 0,
          sizes: new Set(),
          angleCounts: new Map(),
        };
        mergedMap.set(key, entry);
      }
      entry.drawnCount += 1;
      if (isOrderElbowKind(kind) && ev.angleDeg !== undefined) {
        const deg = resolveCanonicalOrExactElbowDeg(ev.fittingType, ev.angleDeg);
        entry.angleCounts.set(deg, (entry.angleCounts.get(deg) ?? 0) + 1);
      }
      const sizeDetail =
        ev.connectionSize ||
        (kind === 'ELBOW_ARC'
          ? (() => {
              const rTag =
                run.elbowRadiusMode === 'HEEL' && ev.heelRadiusMm
                  ? `RH${ev.heelRadiusMm}`
                  : ev.arcRadiusMm
                    ? `R${ev.arcRadiusMm}`
                    : ev.heelRadiusMm
                      ? `RH${ev.heelRadiusMm}`
                      : '';
              const arcLen =
                run.elbowRadiusMode === 'HEEL' && ev.heelArcLengthMm
                  ? ev.heelArcLengthMm
                  : ev.arcLengthMm;
              const lTag = arcLen ? `L${arcLen}mm` : '';
              return [run.sizeText !== '—' ? run.sizeText : '', rTag, lTag].filter(Boolean).join(' ') || run.sizeText;
            })()
          : run.sizeText);
      if (sizeDetail && sizeDetail !== '—') entry.sizes.add(sizeDetail);
    }
  }

  const mergedFittingRows: MergedFittingOrderRow[] = [];
  let totalFittings = 0;

  for (const entry of mergedMap.values()) {
    const baseCount = entry.autoCount + entry.drawnCount;
    const hasOverride = Object.prototype.hasOwnProperty.call(fittingQtyOverrides, entry.key);
    const finalCount = hasOverride
      ? Math.max(0, Math.round(fittingQtyOverrides[entry.key]))
      : baseCount;
    totalFittings += finalCount;
    const sizeList = Array.from(entry.sizes).slice(0, 4);
    const nom = nominalOrderDeg(entry.kind);
    const hasCustomDeg =
      entry.angleCounts.size > 0 &&
      (nom === null
        ? Array.from(entry.angleCounts.keys()).some((d) => d !== 90)
        : Array.from(entry.angleCounts.keys()).some((d) => d !== nom));
    if (hasCustomDeg) {
      const degTags = Array.from(entry.angleCounts.entries())
        .sort((a, b) => b[0] - a[0])
        .map(([d, cnt]) => `${d}°×${cnt}`)
        .join(' · ');
      if (degTags && !sizeList.some((s) => s.includes('°'))) {
        sizeList.push(degTags);
      }
    }
    mergedFittingRows.push({
      key: entry.key,
      kind: entry.kind,
      label: entry.label,
      system: entry.system,
      autoCount: entry.autoCount,
      drawnCount: entry.drawnCount,
      finalCount,
      isOverridden: hasOverride && finalCount !== baseCount,
      sizeBreakdown: sizeList.join(', '),
      sourceGroupKey: entry.sourceGroupKey,
    });
  }

  mergedFittingRows.sort((a, b) => b.finalCount - a.finalCount);

  const totalNetMeters = cadNetMeters + drawnNetMeters;
  const totalBuyMeters = cadBuyMeters + drawnBuyMeters;
  const totalSticks = cadSticks + drawnSticks;

  const safeInsThick =
    typeof insulationThicknessMm === 'number' &&
    Number.isFinite(insulationThicknessMm) &&
    insulationThicknessMm > 0
      ? insulationThicknessMm
      : 0;
  const effectiveInsWrapFactor = 1.05 + (safeInsThick > 0 ? Math.min(0.25, (safeInsThick * 0.002)) : 0);
  const combinedGiAreaForTotals = totalGiAreaSqM + extraUnmappedAreaSqM;
  const combinedNetAreaForTotals = totalNetAreaSqM + extraUnmappedAreaSqM;
  const combinedSheetsForTotals = totalSheets + extraUnmappedSheets;
  const combinedWeightForTotals = totalWeightKg + extraUnmappedWeightKg;

  // 3. Consumables & Mounting Estimator
  const rigidBuyMeters = Math.max(0, totalBuyMeters - flexTotalMeters);
  const hangerSetsCount =
    includeHangersAndFlanges && rigidBuyMeters > 0
      ? Math.max(2, Math.ceil(rigidBuyMeters / safeSpacingM))
      : 0;
  const threadedRodMeters = hangerSetsCount * 2; // 2 threaded drops (~1m each) per trapeze
  const flangeCornersCount = includeHangersAndFlanges && totalSticks > 0 ? totalSticks * 8 : 0;
  const insulationSqM =
    includeInsulation && combinedGiAreaForTotals > 0
      ? combinedGiAreaForTotals * effectiveInsWrapFactor
      : 0;
  const sealantTubesCount =
    includeHangersAndFlanges && (combinedGiAreaForTotals > 0 || totalBuyMeters > 0)
      ? Math.max(1, Math.ceil(Math.max(combinedGiAreaForTotals / 18, totalBuyMeters / 12)))
      : 0;
  const foilTapeRollsCount =
    insulationSqM > 0
      ? Math.max(1, Math.ceil(insulationSqM / 25))
      : includeHangersAndFlanges && totalBuyMeters > 0
        ? Math.max(1, Math.ceil(totalBuyMeters / 30))
        : 0;

  return {
    drawnRunRows,
    giSheetRowsByGauge,
    mergedFittingRows,
    accessories: {
      insulationSqM,
      hangerSetsCount,
      threadedRodMeters,
      flangeCornersCount,
      sealantTubesCount,
      foilTapeRollsCount,
    },
    customItems,
    calculatorTakeoffTotals,
    flexTotalMeters,
    flexBoxes10mCount: flexTotalMeters > 0 ? Math.ceil(flexTotalMeters / 10) : 0,
    totals: {
      drawnRunsCount: drawnRunRows.length,
      includedDrawnRunsCount: includedRuns.length,
      totalNetMeters,
      totalBuyMeters,
      totalSticks,
      totalNetAreaSqM: combinedNetAreaForTotals,
      totalGiAreaSqM: combinedGiAreaForTotals,
      totalSheets: combinedSheetsForTotals,
      totalWeightKg: combinedWeightForTotals,
      totalFittings,
    },
    calibrated,
    wastePercent,
    stickLengthMeters: safeStickM,
    hangerSpacingMeters: safeSpacingM,
    includeCadLayersInOrder,
    includeDrawnRunsInOrder,
    includeInsulation,
    insulationThicknessMm: safeInsThick,
    includeHangersAndFlanges,
  };
}

export function formatSupplierOrderText(input: {
  projectTitle: string;
  language: AppLanguage;
  order: HvacProcurementOrderSummary;
  sizeSummary: DuctSizeScheduleSummary;
  layerSizeGroups?: DuctLayerSizeGroupRow[];
  sheetWidthM?: number;
  sheetLengthM?: number;
  jointingKg?: number;
}): string {
  const {
    projectTitle,
    language,
    order,
    sizeSummary,
    layerSizeGroups = [],
    sheetWidthM = DEFAULT_SHEET_WIDTH_M,
    sheetLengthM = DEFAULT_SHEET_LENGTH_M,
    jointingKg = 0,
  } = input;
  const sheetAreaSqM = computeSheetAreaSqM(sheetWidthM, sheetLengthM);
  const ar = language === 'ar';
  const t = TRANSLATIONS[language];
  const lines: string[] = [];

  lines.push(ar ? `📋 طلبية وتوريد دكت التكييف (HVAC)` : `📋 HVAC DUCTWORK PURCHASE ORDER`);
  lines.push(ar ? `المشروع: ${projectTitle}` : `Project: ${projectTitle}`);
  lines.push(
    ar
      ? `نسبة الهالك: +${order.wastePercent}% | طول القطعة القياسي: ${order.stickLengthMeters} م`
      : `Waste Allowance: +${order.wastePercent}% | Std Section: ${order.stickLengthMeters} m`
  );
  lines.push('----------------------------------------');

  // Overall Totals
  lines.push(
    ar
      ? `• الطول الصافي: ${formatNumeric(order.totals.totalNetMeters)} م | طول الشراء: ${formatNumeric(order.totals.totalBuyMeters)} م (${order.totals.totalSticks} قطعة)`
      : `• Net Length: ${formatNumeric(order.totals.totalNetMeters)} m | Buy Length: ${formatNumeric(order.totals.totalBuyMeters)} m (${order.totals.totalSticks} pcs)`
  );

  // 1. GI Sheets by Gauge
  if (order.giSheetRowsByGauge.length > 0) {
    lines.push('');
    lines.push(
      ar
        ? `1) ألواح الصاج المجلفن (${sheetWidthM.toFixed(2)}×${sheetLengthM.toFixed(2)} م = ${sheetAreaSqM.toFixed(2)} م²/لوح):`
        : `1) GALVANIZED STEEL SHEETS (${sheetWidthM.toFixed(2)}×${sheetLengthM.toFixed(2)} m = ${sheetAreaSqM.toFixed(2)} m²/sheet):`
    );
    for (const g of order.giSheetRowsByGauge) {
      lines.push(
        ar
          ? `  - ${g.gaugeLabel} (${g.thicknessMm.toFixed(2)} مم | ${g.kgPerSqM.toFixed(2)} كجم/م² | ${g.lbPerSqFt.toFixed(3)} lb/ft²): ${g.sheetCount} لوح | ${g.buyAreaSqM.toFixed(1)} م² | ~${Math.round(g.weightKg)} كجم`
          : `  - ${g.gaugeLabel} (${g.thicknessMm.toFixed(2)} mm | ${g.kgPerSqM.toFixed(2)} kg/m² | ${g.lbPerSqFt.toFixed(3)} lb/ft²): ${g.sheetCount} sheets | ${g.buyAreaSqM.toFixed(1)} m² | ~${Math.round(g.weightKg)} kg`
      );
    }
    const safeJointing = Number.isFinite(jointingKg) && jointingKg > 0 ? jointingKg : 0;
    const finalWeightKg = order.totals.totalWeightKg + safeJointing;
    lines.push(
      ar
        ? `  > الإجمالي: ${order.totals.totalSheets} لوح صاج | ${order.totals.totalGiAreaSqM.toFixed(1)} م² | صافي ${order.totals.totalWeightKg.toFixed(1)} كجم${safeJointing > 0 ? ` + وصلات ${safeJointing.toFixed(1)} كجم = ${finalWeightKg.toFixed(1)} كجم` : ''}`
        : `  > Total GI: ${order.totals.totalSheets} sheets | ${order.totals.totalGiAreaSqM.toFixed(1)} m² | Net ${order.totals.totalWeightKg.toFixed(1)} kg${safeJointing > 0 ? ` + Jointing ${safeJointing.toFixed(1)} kg = ${finalWeightKg.toFixed(1)} kg` : ''}`
    );
  }

  // 2. Flex Duct
  if (order.flexTotalMeters > 0) {
    lines.push('');
    lines.push(
      ar
        ? `2) الدكت المرن (فلكسبل): ${order.flexTotalMeters.toFixed(1)} م (${order.flexBoxes10mCount} كرتون × 10 م)`
        : `2) FLEXIBLE DUCT: ${order.flexTotalMeters.toFixed(1)} m (${order.flexBoxes10mCount} boxes × 10m)`
    );
  }

  // 3. Drawn Runs (grouped by Option Group)
  const includedDrawn = order.drawnRunRows.filter((r) => r.included);
  if (includedDrawn.length > 0) {
    const groupedDrawn = buildDuctOptionGroups(includedDrawn, language);
    lines.push('');
    lines.push(
      ar
        ? `3) مسارات الدكت المقاسة (${includedDrawn.length} مسار / ${groupedDrawn.length} مجموعة):`
        : `3) MEASURED DUCT RUNS (${includedDrawn.length} runs in ${groupedDrawn.length} option group(s)):`
    );
    for (const grp of groupedDrawn) {
      const grpKg = grp.totalWeightKg > 0 ? ` | ~${Math.round(grp.totalWeightKg)} ${ar ? 'كجم' : 'kg'}` : '';
      lines.push(
        ar
          ? `  [${grp.groupName}] — ${grp.totalBuyMeters.toFixed(2)} م | ${grp.totalBuyAreaSqM.toFixed(1)} م²${grpKg} | ${grp.runsCount} خط`
          : `  [${grp.groupName}] — ${grp.totalBuyMeters.toFixed(2)} m | ${grp.totalBuyAreaSqM.toFixed(1)} m²${grpKg} | ${grp.runsCount} line(s)`
      );
      for (const r of grp.runs) {
        const elev = r.elevationMm ? (ar ? ` | منسوب ${r.elevationMm}` : ` | EL:${r.elevationMm}`) : '';
        const area = r.buyAreaSqM > 0 ? ` | ${r.buyAreaSqM.toFixed(1)} m²` : '';
        const wt = r.buyWeightKg && r.buyWeightKg > 0 ? ` | ~${r.buyWeightKg.toFixed(1)} kg` : '';
        const statusTag =
          r.exportStatus === 'EXPORTED'
            ? ar
              ? ' [منتهي]'
              : ' [Done]'
            : ar
              ? ' [غير منتهي]'
              : ' [Not Done]';
        lines.push(
          `    - #${r.lineNumber} ${r.label} [${r.sizeText} · ${r.gaugeLabel}${elev}]: ${r.buyLengthMeters.toFixed(2)} m (${r.stickCount} pcs${area}${wt})${statusTag}`
        );
        const showSegBreakdown =
          r.segments &&
          (r.segments.length > 1 || r.segments.some((s) => s.name || s.info || s.hasOverride));
        if (showSegBreakdown) {
          for (const seg of r.segments) {
            const segTitle = seg.name ? `S${seg.segmentIndex + 1} (${seg.name})` : `S${seg.segmentIndex + 1}`;
            const segInfo = seg.info ? ` | ${seg.info}` : '';
            const segArea = seg.buyAreaSqM > 0 ? ` | ${seg.buyAreaSqM.toFixed(2)} m²` : '';
            const segWt = seg.buyWeightKg && seg.buyWeightKg > 0 ? ` | ${seg.buyWeightKg.toFixed(1)} kg` : '';
            lines.push(
              `        • ${segTitle}: ${seg.sizeText} (${seg.gaugeLabel}) · ${seg.buyLengthMeters.toFixed(2)} m${segArea}${segWt}${segInfo}`
            );
          }
        }
      }
    }
  }

  // 4. Sized CAD schedule
  const sizedRows = sizeSummary.rows.filter((s) => s.widthMm > 0);
  if (order.includeCadLayersInOrder && sizedRows.length > 0) {
    lines.push('');
    lines.push(ar ? `4) جدول المقاسات من المخطط:` : `4) SIZED DUCT SCHEDULE:`);
    for (const s of sizedRows.slice(0, 15)) {
      lines.push(
        `  - ${s.sizeKey} (${s.gaugeLabel}): ${formatNumeric(s.buyLengthInUnit)} ${sizeSummary.unitShort} | ${s.surfaceAreaSqM.toFixed(1)} m²`
      );
    }
  }

  // 4B. Layer x Size Grouped Breakdown (from Fast Double-Line / Box Scan)
  if (layerSizeGroups.length > 0) {
    lines.push('');
    lines.push(
      ar
        ? `4ب) ملخص الطبقات والمقاسات (المسح السريع):`
        : `4B) LAYER × DUCT SIZE SUMMARY:`
    );
    for (const g of layerSizeGroups.slice(0, 24)) {
      lines.push(
        `  - ${g.layerName} | ${g.sizeTag} (${g.gaugeLabel}): ${formatNumeric(g.buyLengthInUnit)} ${sizeSummary.unitShort} (${g.stickCount} pcs | ${g.surfaceAreaSqM.toFixed(1)} m²)`
      );
    }
  }

  // 5. Fittings
  const activeFittings = order.mergedFittingRows.filter((f) => f.finalCount > 0);
  if (activeFittings.length > 0) {
    lines.push('');
    lines.push(
      ar
        ? `5) القطع والأكواع والاكسسوار (${order.totals.totalFittings} قطعة):`
        : `5) FITTINGS & ACCESSORIES (${order.totals.totalFittings} pcs):`
    );
    for (const f of activeFittings) {
      const sizeStr = f.sizeBreakdown ? ` [${f.sizeBreakdown}]` : '';
      lines.push(`  - ${f.label} (${t.ductSystems[f.system]}): ×${f.finalCount}${sizeStr}`);
    }
  }

  // 6. Consumables & Mounting
  const acc = order.accessories;
  if (order.includeInsulation || order.includeHangersAndFlanges || order.customItems.length > 0) {
    lines.push('');
    lines.push(ar ? `6) مستلزمات التركيب والعزل:` : `6) MOUNTING, INSULATION & CONSUMABLES:`);
    if (acc.insulationSqM > 0) {
      lines.push(
        ar
          ? `  - عزل خارجي (صوف صخري / فايبر): ${acc.insulationSqM.toFixed(1)} م²`
          : `  - External Duct Insulation (+5%): ${acc.insulationSqM.toFixed(1)} m²`
      );
    }
    if (acc.hangerSetsCount > 0) {
      lines.push(
        ar
          ? `  - تعليقات وحوامل دكت (كل ${order.hangerSpacingMeters}م): ${acc.hangerSetsCount} طقم + ${acc.threadedRodMeters} م تيش (Threaded Rod)`
          : `  - Trapeze Hangers (@ ${order.hangerSpacingMeters}m): ${acc.hangerSetsCount} sets + ${acc.threadedRodMeters} m Threaded Rod`
      );
    }
    if (acc.flangeCornersCount > 0) {
      lines.push(
        ar
          ? `  - زوايا فلانشات TDC: ${acc.flangeCornersCount} زاوية`
          : `  - TDC Flange Corners: ${acc.flangeCornersCount} pcs`
      );
    }
    if (acc.sealantTubesCount > 0) {
      lines.push(
        ar
          ? `  - سيلانت مانع تسريب هواء: ${acc.sealantTubesCount} أنبوب`
          : `  - Duct Sealant Cartridges: ${acc.sealantTubesCount} tubes`
      );
    }
    if (acc.foilTapeRollsCount > 0) {
      lines.push(
        ar
          ? `  - شريط ألمنيوم لاصق (Foil Tape): ${acc.foilTapeRollsCount} رول`
          : `  - Aluminum Foil Tape: ${acc.foilTapeRollsCount} rolls`
      );
    }
    for (const c of order.customItems) {
      if (c.qty > 0 && c.name.trim()) {
        const extra = [
          c.specText,
          c.gaugeLabel,
          c.areaSqM && c.areaSqM > 0 ? `${c.areaSqM.toFixed(2)} m²` : null,
          c.totalWeightKg && c.totalWeightKg > 0 ? `${c.totalWeightKg.toFixed(1)} kg` : null,
        ]
          .filter(Boolean)
          .join(' · ');
        lines.push(`  - ${c.name.trim()}: ${c.qty} ${c.unit}${extra ? ` (${extra})` : ''}`);
      }
    }
  }

  return lines.join('\n');
}
