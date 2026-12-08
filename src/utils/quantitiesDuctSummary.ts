import {
  AppLanguage,
  DuctGaugeGuidelineConfig,
  DuctRunMetadata,
  DuctSectionSizingSegment,
  DuctSegmentCurve,
  DuctSegmentSpec,
  DuctVertexEvent,
  DuctVertexFittingType,
  HvacSystemCategory,
  MeasurementItem,
  MeasurementUnit,
  NormalizedPoint,
  PageCalibration,
} from '../types/scalemeter';
import { TRANSLATIONS } from '../i18n/translations';
import {
  computeAngleDegrees,
  computeCurveMeasurementMetrics,
  computePolygonMetrics,
  computePolylineMetrics,
  formatNumeric,
  getScaleFactorPerHeight,
  isotropicDistance,
  solveCircularArcFromThreePoints,
} from './geometry';
import { resolveAngleSectorGeometry } from './angleMeasureEngine';
import { formatRadialMeasurementBadgeLines } from './radialArcMeasureEngine';
import { getSmacnaGaugeLabel } from './hvacFittingsAndSizesEngine';
import {
  classifyGeneralMeasurementFittings,
  ResolvedGeneralMeasurementHvac,
  resolveGeneralMeasurementHvacSummary,
} from './generalMeasureFittingEngine';
import {
  computeEquivalentRoundMm,
  resolveRunSectionsWithElevations,
} from './hvacSectionSizingEngine';
import {
  computeGiWeightKg,
  computeSheetAreaSqM,
  DEFAULT_SHEET_LENGTH_M,
  DEFAULT_SHEET_WIDTH_M,
} from './smacnaGaugeGuideline';
import { computeDuctInsulationWrapAreaSqM } from './ductLineInfoEngine';
import {
  ClearanceEvaluation,
  DEFAULT_CLEARANCE_WARN_BUFFER_PCT,
  DEFAULT_MIN_CLEARANCE_MM,
  evaluateClearanceStatus,
  resolveEffectiveMinClearanceMm,
} from './clearanceMeasureEngine';
import {
  sanitizeDuctSegmentsList,
  summarizeMixedDuctGaugeLabel,
  summarizeMixedDuctSizeLabel,
} from './ductMainLineSegments';
import {
  formatMmForUnit,
  reconcileDuctRunTransitions,
  ReconcileTriggerKind,
} from './ductSnapAndReducer';
import {
  DuctDimUnit,
  resolveDuctSegmentDisplayNameAndInfo,
  resolveDuctVertexFittingDisplayNameAndInfo,
} from './hvacFittingAutoNameInfo';
import {
  buildSmartDuctMeasurementLabel,
  centerlineToHeelRadiusMm,
  computeDuctRunLengthAndGiArea,
  computeElbowArcLengthMm,
  deleteVertexFromDuctRun,
  getEffectiveElbowWidthMm,
  groupElbowEventsByDisplayDegree,
  heelToCenterlineRadiusMm,
  insertVertexInDuctRun,
  solveArcApexFromRadius,
  summarizeDuctVertexEvents,
} from './smartDuctPathEngine';

export const DUCT_VERTEX_FITTING_OPTIONS: readonly DuctVertexFittingType[] = [
  'NONE',
  'ELBOW_90',
  'ELBOW_60',
  'ELBOW_45',
  'ELBOW_30',
  'ELBOW_ARC',
  'OFFSET',
  'TEE_CONNECTION',
  'REDUCER',
  'DAMPER',
  'DIFFUSER',
  'VAV_EQUIPMENT',
  'END_CAP',
] as const;

const METERS_TO_UNIT: Record<MeasurementUnit, number> = {
  m: 1,
  cm: 100,
  mm: 1000,
  ft: 3.280839895013123,
  in: 39.37007874015748,
};

export interface DuctFittingSummaryCounts {
  elbows90: number;
  elbows60: number;
  elbows45: number;
  elbows30: number;
  elbowsArc: number;
  offsets: number;
  connections: number;
  reducers: number;
  dampers: number;
  diffusers: number;
  vavUnits: number;
  endCaps: number;
  riserElbows: number;
  riserCount: number;
  totalFittings: number;
}

export interface QuantitiesDuctRunDetails {
  mainLineDisplayName: string;
  sizeText: string;
  gaugeLabel: string;
  totalGiAreaSqM: number;
  totalInsulationSqM: number;
  totalWeightKg: number;
  estimatedSheets: number;
  frictionPaPerM?: number;
  maxVelocityMs?: number;
  equivalentRoundMm?: number;
  aspectRatioWarning?: boolean;
  ductAreaText: string | null;
  netLengthMeters: number;
  riserLengthMeters: number;
  sections: DuctSectionSizingSegment[];
  fittingCounts: DuctFittingSummaryCounts;
  pointEvents: DuctVertexEvent[];
  ductSummaryLine: string | null;
}

export interface QuantitiesComputedRow {
  item: MeasurementItem;
  primary: string;
  secondary: string;
  lengthInUnit: number;
  areaInUnitSq: number;
  ductDetails: QuantitiesDuctRunDetails | null;
  generalHvac?: ResolvedGeneralMeasurementHvac;
  clearanceStatus?: ClearanceEvaluation;
}

export interface QuantitiesSummaryTotals {
  rows: QuantitiesComputedRow[];
  totalLength: number;
  totalArea: number;
  totalDuctGiAreaSqM: number;
  totalDuctInsulationSqM: number;
  totalDuctWeightKg: number;
  totalDuctSheets: number;
  totalDuctFittingsCount: number;
  totalDuctOffsetsCount: number;
  totalDuctElbowsCount: number;
  ductRunCount: number;
  clearanceCounts: {
    pass: number;
    warn: number;
    clash: number;
    unrated: number;
  };
}

export interface QuantitiesEngineeringOptions {
  minClearanceMm?: number;
  warnBufferPct?: number;
  insulationEnabled?: boolean;
  insulationThicknessMm?: number;
  sheetWidthM?: number;
  sheetLengthM?: number;
  wastePercent?: number;
}

function getFallbackBaseSizeText(dm: DuctRunMetadata): string {
  if ((dm.shape === 'ROUND' || dm.shape === 'FLEX') && dm.diameterMm) {
    return `Ø${dm.diameterMm}`;
  }
  if (dm.widthMm && dm.heightMm) {
    return `${dm.widthMm}×${dm.heightMm}`;
  }
  if (dm.widthMm) {
    return `${dm.widthMm}×${dm.widthMm}`;
  }
  if (dm.diameterMm) {
    return `Ø${dm.diameterMm}`;
  }
  return '—';
}

function getFallbackBaseGauge(
  dm: DuctRunMetadata,
  gaugeGuideline?: DuctGaugeGuidelineConfig | null
): string {
  if (dm.shape === 'FLEX') return 'FLEX';
  const maxSide =
    dm.shape === 'ROUND'
      ? dm.diameterMm ?? 0
      : Math.max(dm.widthMm ?? 0, dm.heightMm ?? dm.widthMm ?? 0);
  return maxSide > 0 ? getSmacnaGaugeLabel(maxSide, gaugeGuideline) : '—';
}

export function buildMergedPointEventsList(
  pointCount: number,
  events: DuctVertexEvent[] | undefined
): DuctVertexEvent[] {
  const byVertex = new Map<number, DuctVertexEvent>();
  if (events) {
    for (const ev of events) {
      if (ev.vertexIndex >= 0 && ev.vertexIndex < pointCount) {
        byVertex.set(ev.vertexIndex, ev);
      }
    }
  }
  const out: DuctVertexEvent[] = [];
  for (let i = 0; i < pointCount; i++) {
    out.push(
      byVertex.get(i) ?? {
        vertexIndex: i,
        fittingType: 'NONE',
        detectedFromCad: false,
      }
    );
  }
  return out;
}

export function computeDuctOffsetGeometry(
  offsetDepthMm?: number,
  angleDeg?: number
): { travelMm: number; runMm: number } | null {
  if (!offsetDepthMm || !Number.isFinite(offsetDepthMm) || offsetDepthMm <= 0) {
    return null;
  }
  const rawAngle = angleDeg && Number.isFinite(angleDeg) ? angleDeg : 45;
  const clampedDeg = Math.min(89, Math.max(5, rawAngle));
  const rad = (clampedDeg * Math.PI) / 180;
  const sinA = Math.sin(rad);
  const tanA = Math.tan(rad);
  if (sinA <= 1e-6 || tanA <= 1e-6) return null;
  return {
    travelMm: Math.round(offsetDepthMm / sinA),
    runMm: Math.round(offsetDepthMm / tanA),
  };
}

export function formatDuctPointEventShortDetail(
  ev: DuctVertexEvent,
  language: AppLanguage,
  dimUnit: DuctDimUnit = 'mm',
  context?: {
    section?: DuctSectionSizingSegment;
    baseMeta?: {
      shape: 'RECTANGULAR' | 'ROUND' | 'FLEX';
      widthMm?: number;
      heightMm?: number;
      diameterMm?: number;
      elbowRadiusMode?: 'CENTERLINE' | 'HEEL';
      defaultElbowRadiusMm?: number;
    };
  }
): string {
  const ar = language === 'ar';
  const unitTag = ar ? (dimUnit === 'cm' ? 'سم' : 'مم') : dimUnit;
  if (context?.baseMeta) {
    const res = resolveDuctVertexFittingDisplayNameAndInfo({
      event: ev,
      section: context.section,
      baseMeta: context.baseMeta,
      language,
      dimUnit,
    });
    if (res.displayInfo) return res.displayInfo;
  }
  const bits: string[] = [];
  if (ev.fittingType === 'OFFSET') {
    if (ev.angleDeg) bits.push(`${ev.angleDeg}°`);
    if (ev.offsetDepthMm) {
      const geo = computeDuctOffsetGeometry(ev.offsetDepthMm, ev.angleDeg);
      bits.push(
        geo
          ? `${formatMmForUnit(ev.offsetDepthMm, dimUnit)}${unitTag} (L${formatMmForUnit(geo.travelMm, dimUnit)})`
          : `${formatMmForUnit(ev.offsetDepthMm, dimUnit)}${unitTag}`
      );
    }
  } else if (ev.fittingType === 'ELBOW_ARC') {
    if (ev.angleDeg) bits.push(`${ev.angleDeg}°`);
    if (ev.arcRadiusMm) bits.push(`R${formatMmForUnit(ev.arcRadiusMm, dimUnit)}`);
    if (ev.arcLengthMm) bits.push(`L${formatMmForUnit(ev.arcLengthMm, dimUnit)}${unitTag}`);
  } else if (
    ev.fittingType === 'ELBOW_90' ||
    ev.fittingType === 'ELBOW_60' ||
    ev.fittingType === 'ELBOW_45' ||
    ev.fittingType === 'ELBOW_30'
  ) {
    if (ev.angleDeg) bits.push(`${ev.angleDeg}°`);
  } else if (ev.fittingType === 'REDUCER') {
    if (ev.endDiameterMm) bits.push(`→ Ø${formatMmForUnit(ev.endDiameterMm, dimUnit)}`);
    else if (ev.endWidthMm) {
      bits.push(
        `→ ${formatMmForUnit(ev.endWidthMm, dimUnit)}×${formatMmForUnit(ev.endHeightMm ?? ev.endWidthMm, dimUnit)}`
      );
    }
  } else if (ev.fittingType === 'TEE_CONNECTION') {
    if (ev.connectionSize) bits.push(ev.connectionSize);
  } else if (ev.connectionSize) {
    bits.push(ev.connectionSize);
  }
  if (ev.downstreamElevationMm !== undefined) {
    bits.push(`ΔEL:${formatMmForUnit(ev.downstreamElevationMm, dimUnit)}`);
  }
  if (ev.downstreamCfm !== undefined && ev.downstreamCfm > 0) {
    bits.push(`${ev.downstreamCfm} CFM`);
  }
  if (ev.note?.trim()) {
    bits.push(ev.note.trim());
  }
  return bits.join(' · ');
}

export function computeQuantitiesDuctDetails(
  item: MeasurementItem,
  calibration: PageCalibration | undefined,
  pageWidthPx: number,
  pageHeightPx: number,
  language: AppLanguage,
  dimUnit: DuctDimUnit = 'mm',
  gaugeGuideline?: DuctGaugeGuidelineConfig | null,
  engOptions?: QuantitiesEngineeringOptions
): QuantitiesDuctRunDetails | null {
  const dm = item.ductMeta;
  if (!dm) return null;

  const aspect = pageWidthPx / Math.max(1, pageHeightPx);
  const resolved =
    calibration && item.points.length >= 2
      ? resolveRunSectionsWithElevations(
          item.points,
          dm,
          calibration,
          aspect,
          undefined,
          gaugeGuideline
        )
      : null;

  const sections = (resolved?.sections ?? []).map((sec, idx, arr) => {
    if (!sec.isReducer && !sec.isOffset) return sec;
    const spec = dm.segments?.find((s) => s.segmentIndex === sec.segmentIndex);
    const curve = dm.segmentCurves?.find((c) => c.segmentIndex === sec.segmentIndex);
    const disp = resolveDuctSegmentDisplayNameAndInfo({
      segmentIndex: sec.segmentIndex,
      spec,
      section: sec,
      prevSection: idx > 0 ? arr[idx - 1] : undefined,
      curve,
      language,
      dimUnit,
    });
    return {
      ...sec,
      ...(disp.isAutoName && !sec.name ? { name: disp.displayName } : {}),
      ...(disp.isAutoInfo && !sec.info ? { info: disp.displayInfo } : {}),
    };
  });
  const baseSizeText = getFallbackBaseSizeText(dm);
  const baseGauge = getFallbackBaseGauge(dm, gaugeGuideline);
  const sizeText =
    sections.length > 0 ? summarizeMixedDuctSizeLabel(sections, baseSizeText) : baseSizeText;
  const gaugeLabel =
    sections.length > 0 ? summarizeMixedDuctGaugeLabel(sections, baseGauge) : baseGauge;

  const totalGiAreaSqM = resolved ? resolved.totalSurfaceAreaSqM : 0;
  const totalWeightKg =
    sections.length > 0
      ? sections.reduce(
          (acc, sec) =>
            acc +
            (sec.shape === 'FLEX' || dm.system === 'FLEX'
              ? 0
              : computeGiWeightKg(sec.surfaceAreaSqM, sec.gaugeLabel)),
          0
        )
      : dm.shape === 'FLEX' || dm.system === 'FLEX'
        ? 0
        : computeGiWeightKg(totalGiAreaSqM, gaugeLabel);
  const ductAreaText =
    totalGiAreaSqM > 0
      ? `${totalGiAreaSqM.toFixed(1)} ${language === 'ar' ? 'م²' : 'm²'}`
      : null;

  const evCounts = summarizeDuctVertexEvents(dm.events ?? []);
  const coveredOffsetSegs = new Set<number>();
  const coveredReducerSegs = new Set<number>();
  for (const ev of dm.events ?? []) {
    const linkedSeg = ev.segmentIndex ?? Math.max(0, ev.vertexIndex - 1);
    if (ev.fittingType === 'OFFSET') coveredOffsetSegs.add(linkedSeg);
    if (ev.fittingType === 'REDUCER') coveredReducerSegs.add(linkedSeg);
  }
  const extraSectionOffsets = sections.filter(
    (s) => s.isOffset && !coveredOffsetSegs.has(s.segmentIndex)
  ).length;
  const extraSectionReducers = sections.filter(
    (s) => s.isReducer && !coveredReducerSegs.has(s.segmentIndex)
  ).length;

  const totalOffsets = evCounts.offsets + extraSectionOffsets;
  const totalReducers = evCounts.reducers + extraSectionReducers;
  const riserElbows = resolved?.riserElbowsCount ?? 0;
  const riserCount = sections.filter((s) => s.riserDeltaMm >= 50).length;
  const totalFittings =
    evCounts.elbows90 +
    evCounts.elbows60 +
    evCounts.elbows45 +
    evCounts.elbows30 +
    evCounts.elbowsArc +
    totalOffsets +
    evCounts.connections +
    totalReducers +
    evCounts.dampers +
    evCounts.diffusers +
    evCounts.vavUnits +
    evCounts.endCaps +
    riserElbows;

  const fittingCounts: DuctFittingSummaryCounts = {
    ...evCounts,
    offsets: totalOffsets,
    reducers: totalReducers,
    riserElbows,
    riserCount,
    totalFittings,
  };

  const ar = language === 'ar';
  const ltr = (s: string) => (ar ? `\u2066${s}\u2069` : s);
  const bits: string[] = [];
  if (sizeText !== '—') bits.push(ltr(sizeText));
  if (gaugeLabel !== '—') bits.push(ltr(gaugeLabel));
  if (dm.elevationMm !== undefined) {
    bits.push(ar ? `منسوب ${ltr(String(dm.elevationMm))}` : `EL:${dm.elevationMm}`);
  }
  if (resolved && resolved.riserLengthMeters > 0) {
    bits.push(
      ar
        ? `رايزر +${ltr(resolved.riserLengthMeters.toFixed(2))}م`
        : `Riser +${resolved.riserLengthMeters.toFixed(2)}m`
    );
  }
  const elbowGrouped = groupElbowEventsByDisplayDegree(dm.events);
  if (elbowGrouped.arcCount > 0) {
    const customArcTag =
      elbowGrouped.arcDegrees.length === 1 && elbowGrouped.arcDegrees[0] !== 90
        ? ` ${ltr(`${elbowGrouped.arcDegrees[0]}°`)}`
        : '';
    bits.push(
      ar
        ? `${ltr(String(elbowGrouped.arcCount))} كوع آرك${customArcTag}`
        : `${elbowGrouped.arcCount} Arc${customArcTag}`
    );
  }
  for (const { deg, count } of elbowGrouped.byDegree) {
    bits.push(
      ar
        ? `${ltr(String(count))} كوع ${ltr(`${deg}°`)}`
        : `${count} Elbow ${deg}°`
    );
  }
  if (totalOffsets > 0) {
    bits.push(ar ? `${ltr(String(totalOffsets))} أوفست` : `${totalOffsets} Offset`);
  }
  if (evCounts.connections > 0) {
    bits.push(ar ? `${ltr(String(evCounts.connections))} كونيكشن` : `${evCounts.connections} Conn`);
  }
  if (totalReducers > 0) {
    bits.push(ar ? `${ltr(String(totalReducers))} نقّاص` : `${totalReducers} Red`);
  }
  if (evCounts.dampers > 0) {
    bits.push(ar ? `${ltr(String(evCounts.dampers))} دنبر` : `${evCounts.dampers} Damper`);
  }
  if (evCounts.diffusers > 0) {
    bits.push(ar ? `${ltr(String(evCounts.diffusers))} ديفيوزر` : `${evCounts.diffusers} Diff`);
  }
  if (evCounts.vavUnits > 0) {
    bits.push(ar ? `${ltr(String(evCounts.vavUnits))} وحدة` : `${evCounts.vavUnits} Unit`);
  }
  if (evCounts.endCaps > 0) {
    bits.push(ar ? `${ltr(String(evCounts.endCaps))} طبة` : `${evCounts.endCaps} Cap`);
  }

  const insEnabled = engOptions?.insulationEnabled ?? false;
  const insThickMm = engOptions?.insulationThicknessMm ?? 25;
  const totalInsulationSqM = insEnabled
    ? sections.length > 0
      ? sections.reduce(
          (acc, sec) =>
            acc +
            computeDuctInsulationWrapAreaSqM(
              sec.shape,
              sec.widthMm,
              sec.heightMm,
              sec.diameterMm,
              sec.totalLengthMeters,
              insThickMm
            ),
          0
        )
      : computeDuctInsulationWrapAreaSqM(
          dm.shape,
          dm.widthMm,
          dm.heightMm,
          dm.diameterMm,
          resolved?.totalLengthMeters ?? 0,
          insThickMm
        )
    : 0;
  const sheetAreaSqM = computeSheetAreaSqM(
    engOptions?.sheetWidthM ?? DEFAULT_SHEET_WIDTH_M,
    engOptions?.sheetLengthM ?? DEFAULT_SHEET_LENGTH_M
  );
  const wasteMul = 1 + Math.max(0, engOptions?.wastePercent ?? 10) / 100;
  const isFlexRun = dm.shape === 'FLEX' || dm.system === 'FLEX';
  const estimatedSheets =
    !isFlexRun && totalGiAreaSqM > 0 && sheetAreaSqM > 0
      ? Number(((totalGiAreaSqM * wasteMul) / sheetAreaSqM).toFixed(1))
      : 0;
  const frictionPaPerM =
    resolved && resolved.maxFrictionPaPerM > 0 ? resolved.maxFrictionPaPerM : undefined;
  const maxVelocityMs =
    resolved && resolved.maxVelocityMs > 0 ? resolved.maxVelocityMs : undefined;
  let equivalentRoundMm: number | undefined;
  let aspectRatioWarning = false;
  if ((dm.shape === 'ROUND' || dm.shape === 'FLEX') && dm.diameterMm) {
    equivalentRoundMm = dm.diameterMm;
  } else if (dm.widthMm && dm.heightMm) {
    const eq = computeEquivalentRoundMm(dm.widthMm, dm.heightMm);
    if (eq > 0) equivalentRoundMm = Math.round(eq);
    aspectRatioWarning =
      Math.max(dm.widthMm, dm.heightMm) / Math.max(1, Math.min(dm.widthMm, dm.heightMm)) > 4;
  } else if (sections.length > 0) {
    aspectRatioWarning = sections.some(
      (s) =>
        s.shape === 'RECTANGULAR' &&
        s.widthMm &&
        s.heightMm &&
        Math.max(s.widthMm, s.heightMm) / Math.max(1, Math.min(s.widthMm, s.heightMm)) > 4
    );
  }

  return {
    mainLineDisplayName: dm.mainLineName?.trim() || item.label || (ar ? 'خط دكت' : 'Duct Line'),
    sizeText,
    gaugeLabel,
    totalGiAreaSqM,
    totalInsulationSqM,
    totalWeightKg,
    estimatedSheets,
    ...(frictionPaPerM !== undefined ? { frictionPaPerM } : {}),
    ...(maxVelocityMs !== undefined ? { maxVelocityMs } : {}),
    ...(equivalentRoundMm !== undefined ? { equivalentRoundMm } : {}),
    ...(aspectRatioWarning ? { aspectRatioWarning } : {}),
    ductAreaText,
    netLengthMeters: resolved?.totalLengthMeters ?? 0,
    riserLengthMeters: resolved?.riserLengthMeters ?? 0,
    sections,
    fittingCounts,
    pointEvents: buildMergedPointEventsList(item.points.length, dm.events),
    ductSummaryLine: bits.length > 0 ? bits.join(' · ') : null,
  };
}

function buildGeneralQuantitiesDuctDetails(
  item: MeasurementItem,
  resolved: ResolvedGeneralMeasurementHvac,
  language: AppLanguage
): QuantitiesDuctRunDetails {
  const ar = language === 'ar';
  const ltr = (s: string) => (ar ? `\u2066${s}\u2069` : s);

  const fittingCounts: DuctFittingSummaryCounts = {
    elbows90: 0,
    elbows60: 0,
    elbows45: 0,
    elbows30: 0,
    elbowsArc: resolved.isCurveElbow ? 1 : resolved.fittings.elbowCount,
    offsets:
      resolved.fittings.offsetUpCount + resolved.fittings.offsetDownCount,
    connections: 0,
    reducers: resolved.isReducer ? Math.max(1, resolved.fittings.reducerCount) : resolved.fittings.reducerCount,
    dampers: 0,
    diffusers: 0,
    vavUnits: 0,
    endCaps: 0,
    riserElbows: 0,
    riserCount: 0,
    totalFittings:
      (resolved.isCurveElbow ? 1 : resolved.fittings.elbowCount) +
      resolved.fittings.offsetUpCount +
      resolved.fittings.offsetDownCount +
      (resolved.isReducer
        ? Math.max(1, resolved.fittings.reducerCount)
        : resolved.fittings.reducerCount),
  };

  const sections: DuctSectionSizingSegment[] = resolved.segments.map((s) => ({
    segmentIndex: s.segmentIndex,
    shape: s.shape,
    sizeText: s.sizeText,
    widthMm: s.widthMm,
    heightMm: s.heightMm,
    diameterMm: s.diameterMm,
    elevationMm: s.elevationMm,
    cfm: s.cfm,
    ...(s.isReducer
      ? {
          isReducer: true,
          startShape: s.startShape,
          startWidthMm: s.startWidthMm,
          startHeightMm: s.startHeightMm,
          startDiameterMm: s.startDiameterMm,
        }
      : {}),
    ...(s.isOffset
      ? {
          isOffset: true,
          offsetDirection: s.offsetDirection,
          offsetDepthMm: s.offsetDepthMm,
        }
      : {}),
    hasOverride: true,
    riserDeltaMm: s.isOffset && s.offsetDepthMm ? s.offsetDepthMm : 0,
    riserLengthMeters: s.isOffset && s.offsetDepthMm ? s.offsetDepthMm / 1000 : 0,
    riserElbowsAdded: 0,
    horizontalLengthMeters: s.lengthMeters,
    totalLengthMeters: s.lengthMeters,
    surfaceAreaSqM: s.surfaceAreaSqM,
    gaugeLabel: s.gaugeLabel,
    velocityStatus: 'UNRATED',
  }));

  const bits: string[] = [];
  if (resolved.sizeText && resolved.sizeText !== '—') bits.push(ltr(resolved.sizeText));
  if (resolved.gaugeLabel && resolved.gaugeLabel !== '—') bits.push(ltr(resolved.gaugeLabel));
  if (resolved.elevationMm !== undefined) {
    bits.push(
      ar ? `منسوب ${ltr(String(resolved.elevationMm))}` : `EL:${resolved.elevationMm}`
    );
  }
  if (fittingCounts.elbowsArc > 0) {
    const degTag = resolved.elbowAngleDeg ? ` ${ltr(`${resolved.elbowAngleDeg}°`)}` : '';
    bits.push(
      ar
        ? `${ltr(String(fittingCounts.elbowsArc))} كوع${degTag}`
        : `${fittingCounts.elbowsArc} Elbow${degTag}`
    );
  }
  if (fittingCounts.offsets > 0) {
    bits.push(
      ar
        ? `${ltr(String(fittingCounts.offsets))} أوفست`
        : `${fittingCounts.offsets} Offset`
    );
  }
  if (fittingCounts.reducers > 0) {
    bits.push(
      ar
        ? `${ltr(String(fittingCounts.reducers))} نقّاص`
        : `${fittingCounts.reducers} Red`
    );
  }

  let equivalentRoundMm: number | undefined;
  if ((resolved.shape === 'ROUND' || resolved.shape === 'FLEX') && resolved.diameterMm) {
    equivalentRoundMm = resolved.diameterMm;
  } else if (resolved.widthMm && resolved.heightMm) {
    const eq = computeEquivalentRoundMm(resolved.widthMm, resolved.heightMm);
    if (eq > 0) equivalentRoundMm = Math.round(eq);
  }

  const ductAreaText =
    resolved.giAreaSqM > 0
      ? `${resolved.giAreaSqM.toFixed(1)} ${ar ? 'م²' : 'm²'}`
      : null;

  return {
    mainLineDisplayName:
      item.label?.trim() ||
      (item.type === 'CURVE' && !item.curveMeta?.closed
        ? ar
          ? 'كوع'
          : 'Elbow'
        : ar
          ? 'قياس دكت'
          : 'Duct Line'),
    sizeText: resolved.sizeText,
    gaugeLabel: resolved.gaugeLabel,
    totalGiAreaSqM: resolved.giAreaSqM,
    totalInsulationSqM: resolved.insulationSqM,
    totalWeightKg: resolved.weightKg,
    estimatedSheets: resolved.estimatedSheets,
    ...(equivalentRoundMm !== undefined ? { equivalentRoundMm } : {}),
    ductAreaText,
    netLengthMeters: resolved.lengthMeters,
    riserLengthMeters: resolved.riserLengthMeters,
    sections,
    fittingCounts,
    pointEvents: [],
    ductSummaryLine: bits.length > 0 ? bits.join(' · ') : null,
  };
}

export function computeQuantitiesRowsAndTotals(
  filtered: MeasurementItem[],
  calibrations: Record<number, PageCalibration | undefined>,
  pageWidthPx: number,
  pageHeightPx: number,
  displayUnit: MeasurementUnit,
  language: AppLanguage,
  noteFallbackTitle: string,
  ductDimUnit: DuctDimUnit = displayUnit === 'cm' ? 'cm' : 'mm',
  gaugeGuideline?: DuctGaugeGuidelineConfig | null,
  engOptions?: QuantitiesEngineeringOptions
): QuantitiesSummaryTotals {
  let totalLength = 0;
  let totalArea = 0;
  let totalDuctGiAreaSqM = 0;
  let totalDuctInsulationSqM = 0;
  let totalDuctWeightKg = 0;
  let totalDuctSheets = 0;
  let totalDuctFittingsCount = 0;
  let totalDuctOffsetsCount = 0;
  let totalDuctElbowsCount = 0;
  let ductRunCount = 0;
  const clearanceCounts = { pass: 0, warn: 0, clash: 0, unrated: 0 };
  const minClearanceMm = engOptions?.minClearanceMm ?? DEFAULT_MIN_CLEARANCE_MM;
  const warnBufferPct = engOptions?.warnBufferPct ?? DEFAULT_CLEARANCE_WARN_BUFFER_PCT;

  const rows: QuantitiesComputedRow[] = filtered.map((item) => {
    const cal = calibrations[item.pageIndex];
    const w = cal?.pageWidthPx ?? pageWidthPx;
    const h = cal?.pageHeightPx ?? pageHeightPx;
    const aspect = w / Math.max(1, h);

    let primary = '—';
    let secondary = '—';
    let lengthInUnit = 0;
    let areaInUnitSq = 0;
    let ductDetails: QuantitiesDuctRunDetails | null = null;
    let generalHvac: ResolvedGeneralMeasurementHvac | undefined;
    let clearanceStatus: ClearanceEvaluation | undefined;

    if (item.type === 'DISTANCE' && item.points.length >= 2) {
      const poly = computePolylineMetrics(
        item.points,
        w,
        h,
        cal,
        displayUnit,
        language,
        item.ductMeta?.segmentCurves ?? item.segmentCurves
      );
      primary = poly.text;
      if (item.clearanceMeta) {
        const cm = item.clearanceMeta;
        const tLang = TRANSLATIONS[language];
        const srcText = cm.sourceLabel || tLang.clearanceSurfaceNames[cm.sourceKind];
        const tgtText = cm.targetLabel || tLang.clearanceSurfaceNames[cm.targetKind];
        const zPart =
          cm.verticalGapMm !== undefined
            ? ` · Z ${cm.verticalGapMm >= 0 ? `+${cm.verticalGapMm}` : cm.verticalGapMm}mm`
            : '';
        secondary = `${srcText} ↔ ${tgtText}${zPart}`;
        const trueGapMm =
          cm.trueGapMm !== undefined
            ? cm.trueGapMm
            : poly.calibrated
              ? Math.round(poly.totalValue * (1000 / METERS_TO_UNIT[displayUnit]))
              : undefined;
        const effMinMm = resolveEffectiveMinClearanceMm(cm, minClearanceMm);
        clearanceStatus = evaluateClearanceStatus(
          trueGapMm,
          effMinMm,
          warnBufferPct,
          Boolean(cm.isVerticalClash)
        );
        if (clearanceStatus.status === 'PASS') clearanceCounts.pass++;
        else if (clearanceStatus.status === 'WARN') clearanceCounts.warn++;
        else if (clearanceStatus.status === 'CLASH') clearanceCounts.clash++;
        else clearanceCounts.unrated++;
        if (poly.calibrated) {
          lengthInUnit = poly.totalValue;
        }
      } else {
        if (item.points.length > 2) {
          secondary = `${item.points.length - 1} ${language === 'ar' ? 'أضلاع' : 'segs'}`;
        }

        if (item.ductMeta) {
          ductDetails = computeQuantitiesDuctDetails(
            item,
            cal,
            w,
            h,
            language,
            ductDimUnit,
            gaugeGuideline,
            engOptions
          );
          ductRunCount++;
          if (ductDetails) {
            if (cal && ductDetails.netLengthMeters > 0) {
              const valInUnit = ductDetails.netLengthMeters * METERS_TO_UNIT[displayUnit];
              lengthInUnit = valInUnit;
              const tUnitShort =
                language === 'ar'
                  ? { mm: 'مم', cm: 'سم', m: 'م', in: 'بوصة', ft: 'قدم' }[displayUnit]
                  : displayUnit;
              primary = `${formatNumeric(valInUnit)} ${tUnitShort}`;
            } else if (poly.calibrated) {
              lengthInUnit = poly.totalValue;
            }
            totalDuctGiAreaSqM += ductDetails.totalGiAreaSqM;
            totalDuctInsulationSqM += ductDetails.totalInsulationSqM;
            totalDuctWeightKg += ductDetails.totalWeightKg;
            totalDuctSheets += ductDetails.estimatedSheets;
            totalDuctFittingsCount += ductDetails.fittingCounts.totalFittings;
            totalDuctOffsetsCount += ductDetails.fittingCounts.offsets;
            totalDuctElbowsCount +=
              ductDetails.fittingCounts.elbows90 +
              ductDetails.fittingCounts.elbows60 +
              ductDetails.fittingCounts.elbows45 +
              ductDetails.fittingCounts.elbows30 +
              ductDetails.fittingCounts.elbowsArc +
              ductDetails.fittingCounts.riserElbows;
          }
        } else {
          const resolvedGen = resolveGeneralMeasurementHvacSummary(
            item,
            w,
            h,
            cal,
            displayUnit,
            language,
            ductDimUnit,
            {
              gaugeGuideline,
              insulationEnabled: engOptions?.insulationEnabled,
              insulationThicknessMm: engOptions?.insulationThicknessMm,
              sheetWidthM: engOptions?.sheetWidthM,
              sheetLengthM: engOptions?.sheetLengthM,
              wastePercent: engOptions?.wastePercent,
            }
          );
          const genClass =
            resolvedGen?.fittings ??
            classifyGeneralMeasurementFittings(
              item,
              w,
              h,
              cal,
              displayUnit,
              language,
              ductDimUnit
            );
          if (genClass.hasAnyFitting && genClass.summaryText) {
            secondary =
              secondary !== '—'
                ? `${secondary} · ${genClass.summaryText}`
                : genClass.summaryText;
          } else if (resolvedGen?.isReducer && resolvedGen.fromSizeText && resolvedGen.toSizeText) {
            const redNote = `${language === 'ar' ? 'نقّاص' : 'Reducer'} ${resolvedGen.fromSizeText} → ${resolvedGen.toSizeText}`;
            secondary = secondary !== '—' ? `${secondary} · ${redNote}` : redNote;
          }
          if (resolvedGen?.hasDuctSpecs) {
            generalHvac = resolvedGen;
            ductDetails = buildGeneralQuantitiesDuctDetails(item, resolvedGen, language);
            ductRunCount++;
            totalDuctGiAreaSqM += ductDetails.totalGiAreaSqM;
            totalDuctInsulationSqM += ductDetails.totalInsulationSqM;
            totalDuctWeightKg += ductDetails.totalWeightKg;
            totalDuctSheets += ductDetails.estimatedSheets;
            totalDuctFittingsCount += ductDetails.fittingCounts.totalFittings;
            totalDuctOffsetsCount += ductDetails.fittingCounts.offsets;
            totalDuctElbowsCount += ductDetails.fittingCounts.elbowsArc;
          }
          if (poly.calibrated) {
            lengthInUnit = poly.totalValue;
          }
        }

        totalLength += lengthInUnit;
      }
    } else if (item.type === 'CURVE' && item.points.length >= 2) {
      const cm = computeCurveMeasurementMetrics(item, w, h, cal, displayUnit, language);
      primary = cm.lengthText;
      if (!item.curveMeta?.closed) {
        const elbowWord = language === 'ar' ? 'كوع' : 'Elbow';
        const degText = cm.sweepDeg ? ` ${Math.round(cm.sweepDeg)}°` : '';
        const heelR = cm.heelRadiusText ?? cm.radiusText;
        const heelL = cm.heelLengthText ?? cm.lengthText;
        secondary = [
          `${elbowWord}${degText}`,
          heelR ? `Heel R ${heelR}` : '',
          `Heel L ${heelL}`,
          cm.radiusText && cm.heelRadiusText && cm.radiusText !== cm.heelRadiusText
            ? `CL R ${cm.radiusText}`
            : '',
        ]
          .filter(Boolean)
          .join(' · ');
      } else {
        secondary = cm.radiusText
          ? [
              `R ${cm.radiusText}`,
              cm.diameterText ? `Ø ${cm.diameterText}` : '',
            ]
              .filter(Boolean)
              .join(' · ')
          : formatRadialMeasurementBadgeLines(cm, {
              closed: true,
              language,
            }).join(' · ');
      }
      const resolvedGen = resolveGeneralMeasurementHvacSummary(
        item,
        w,
        h,
        cal,
        displayUnit,
        language,
        ductDimUnit,
        {
          gaugeGuideline,
          insulationEnabled: engOptions?.insulationEnabled,
          insulationThicknessMm: engOptions?.insulationThicknessMm,
          sheetWidthM: engOptions?.sheetWidthM,
          sheetLengthM: engOptions?.sheetLengthM,
          wastePercent: engOptions?.wastePercent,
        }
      );
      if (resolvedGen?.hasDuctSpecs) {
        generalHvac = resolvedGen;
        if (resolvedGen.isReducer && resolvedGen.fromSizeText && resolvedGen.toSizeText) {
          const redLabel = `${language === 'ar' ? 'نقّاص' : 'Reducer'} ${resolvedGen.fromSizeText} → ${resolvedGen.toSizeText}`;
          secondary = secondary !== '—' ? `${secondary} · ${redLabel}` : redLabel;
        }
        const curveSeg0 = resolvedGen.segments[0];
        if (curveSeg0?.isOffset && curveSeg0.offsetDirection && curveSeg0.offsetDepthMm) {
          const dirLbl =
            curveSeg0.offsetDirection === 'DROP'
              ? language === 'ar'
                ? 'أوفست نزول ↓'
                : 'Offset Down ↓'
              : curveSeg0.offsetDirection === 'RISE'
                ? language === 'ar'
                  ? 'أوفست صعود ↑'
                  : 'Offset Up ↑'
                : language === 'ar'
                  ? 'أوفست جانبي ↔'
                  : 'Lateral Offset ↔';
          const offLabel = `${dirLbl} ${curveSeg0.offsetDepthMm}mm`;
          secondary = secondary !== '—' ? `${secondary} · ${offLabel}` : offLabel;
        }
        ductDetails = buildGeneralQuantitiesDuctDetails(item, resolvedGen, language);
        ductRunCount++;
        totalDuctGiAreaSqM += ductDetails.totalGiAreaSqM;
        totalDuctInsulationSqM += ductDetails.totalInsulationSqM;
        totalDuctWeightKg += ductDetails.totalWeightKg;
        totalDuctSheets += ductDetails.estimatedSheets;
        totalDuctFittingsCount += ductDetails.fittingCounts.totalFittings;
        totalDuctOffsetsCount += ductDetails.fittingCounts.offsets;
        totalDuctElbowsCount += ductDetails.fittingCounts.elbowsArc;
      }
      if (cm.calibrated) {
        lengthInUnit = cm.lengthValue;
        totalLength += cm.lengthValue;
        if (cm.areaValue && cm.areaValue > 0) {
          areaInUnitSq = cm.areaValue;
          totalArea += cm.areaValue;
        }
      }
    } else if (item.type === 'AREA' && item.points.length >= 3) {
      const m = computePolygonMetrics(
        item.points,
        w,
        h,
        cal,
        displayUnit,
        language,
        item.ductMeta?.segmentCurves
      );
      primary = m.areaText;
      secondary = m.perimeterText;
      if (m.calibrated) {
        areaInUnitSq = m.areaValue;
        totalArea += m.areaValue;
      }
    } else if (item.type === 'ANGLE' && item.points.length >= 3) {
      const angGeo = resolveAngleSectorGeometry(
        item.points[0],
        item.points[1],
        item.points[2],
        aspect,
        item.angleMeta
      );
      primary = angGeo.formattedDeg;
      const angleSecondaryParts: string[] = [];
      if (angGeo.spanMode === 'REFLEX') angleSecondaryParts.push('>180°');
      else if (angGeo.spanMode === 'SUPPLEMENT') angleSecondaryParts.push('180°−θ');
      if (
        angGeo.slopeText &&
        (item.angleMeta?.showSlopePct ||
          item.angleMeta?.mode === 'BASELINE_H' ||
          item.angleMeta?.mode === 'BASELINE_V')
      ) {
        angleSecondaryParts.push(
          angGeo.pitchRatioText
            ? `${angGeo.slopeText} (${angGeo.pitchRatioText})`
            : angGeo.slopeText
        );
      }
      if (angleSecondaryParts.length > 0) {
        secondary = angleSecondaryParts.join(' · ');
      }
    } else if (item.type === 'NOTE') {
      primary = item.label || noteFallbackTitle;
    }

    return {
      item,
      primary,
      secondary,
      lengthInUnit,
      areaInUnitSq,
      ductDetails,
      ...(generalHvac ? { generalHvac } : {}),
      ...(clearanceStatus ? { clearanceStatus } : {}),
    };
  });

  return {
    rows,
    totalLength,
    totalArea,
    totalDuctGiAreaSqM,
    totalDuctInsulationSqM,
    totalDuctWeightKg,
    totalDuctSheets,
    totalDuctFittingsCount,
    totalDuctOffsetsCount,
    totalDuctElbowsCount,
    ductRunCount,
    clearanceCounts,
  };
}

export type QuantitiesTypeFilter = 'ALL' | 'DUCT' | 'CLEARANCE' | 'OTHER';
export type QuantitiesClearanceStatusFilter = 'ALL' | 'CLASH' | 'WARN' | 'PASS';

function buildRowSearchHaystack(row: QuantitiesComputedRow): string {
  const { item, primary, secondary, ductDetails } = row;
  const parts: string[] = [
    item.label,
    item.cadLayerName ?? '',
    primary,
    secondary,
  ];
  if (item.clearanceMeta) {
    const cm = item.clearanceMeta;
    parts.push(
      cm.sourceKind,
      cm.targetKind,
      cm.sourceLabel ?? '',
      cm.targetLabel ?? '',
      TRANSLATIONS.en.typeNames.CLEARANCE,
      TRANSLATIONS.ar.typeNames.CLEARANCE,
      TRANSLATIONS.en.clearanceSurfaceNames[cm.sourceKind],
      TRANSLATIONS.en.clearanceSurfaceNames[cm.targetKind],
      TRANSLATIONS.ar.clearanceSurfaceNames[cm.sourceKind],
      TRANSLATIONS.ar.clearanceSurfaceNames[cm.targetKind]
    );
  }
  const dm = item.ductMeta;
  if (dm) {
    parts.push(
      dm.mainLineName ?? '',
      dm.system,
      dm.shape,
      dm.notes ?? '',
      TRANSLATIONS.en.ductSystems[dm.system] ?? '',
      TRANSLATIONS.ar.ductSystems[dm.system] ?? ''
    );
    if (dm.widthMm && dm.heightMm) parts.push(`${dm.widthMm}x${dm.heightMm}`, `${dm.widthMm}×${dm.heightMm}`);
    if (dm.diameterMm) parts.push(`${dm.diameterMm}`, `Ø${dm.diameterMm}`);
    for (const seg of dm.segments ?? []) {
      parts.push(seg.name ?? '', seg.info ?? '', seg.source ?? '');
      if (seg.widthMm && seg.heightMm) parts.push(`${seg.widthMm}x${seg.heightMm}`, `${seg.widthMm}×${seg.heightMm}`);
      if (seg.diameterMm) parts.push(`${seg.diameterMm}`);
    }
    for (const ev of dm.events ?? []) {
      if (ev.fittingType === 'NONE' && !ev.note && ev.downstreamElevationMm === undefined) continue;
      const adjSecIdx = Math.max(0, Math.min(Math.max(0, (ductDetails?.sections.length ?? 1) - 1), ev.vertexIndex - 1));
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
        ev.endWidthMm && ev.endHeightMm ? `${ev.endWidthMm}x${ev.endHeightMm}` : '',
        ev.endDiameterMm ? `${ev.endDiameterMm}` : ''
      );
    }
  }
  if (ductDetails) {
    parts.push(
      ductDetails.mainLineDisplayName,
      ductDetails.sizeText,
      ductDetails.gaugeLabel,
      ductDetails.ductSummaryLine ?? ''
    );
    for (const sec of ductDetails.sections) {
      parts.push(sec.name ?? '', sec.info ?? '', sec.sizeText, sec.gaugeLabel);
    }
  }
  return parts.join(' ').toLowerCase();
}

export function filterQuantitiesRows(
  rows: QuantitiesComputedRow[],
  query: string,
  typeFilter: QuantitiesTypeFilter,
  clearanceStatusFilter: QuantitiesClearanceStatusFilter = 'ALL'
): QuantitiesComputedRow[] {
  const tokens = query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);

  return rows.filter((row) => {
    if (typeFilter === 'DUCT' && !row.item.ductMeta) return false;
    if (typeFilter === 'CLEARANCE') {
      if (!row.item.clearanceMeta) return false;
      if (
        clearanceStatusFilter !== 'ALL' &&
        row.clearanceStatus?.status !== clearanceStatusFilter
      ) {
        return false;
      }
    }
    if (
      typeFilter === 'OTHER' &&
      (Boolean(row.item.ductMeta) || Boolean(row.item.clearanceMeta))
    ) {
      return false;
    }
    if (tokens.length === 0) return true;
    const hay = buildRowSearchHaystack(row);
    return tokens.every((tok) => hay.includes(tok));
  });
}

export function summarizeQuantitiesTotalsFromRows(
  rows: QuantitiesComputedRow[]
): QuantitiesSummaryTotals {
  let totalLength = 0;
  let totalArea = 0;
  let totalDuctGiAreaSqM = 0;
  let totalDuctInsulationSqM = 0;
  let totalDuctWeightKg = 0;
  let totalDuctSheets = 0;
  let totalDuctFittingsCount = 0;
  let totalDuctOffsetsCount = 0;
  let totalDuctElbowsCount = 0;
  let ductRunCount = 0;
  const clearanceCounts = { pass: 0, warn: 0, clash: 0, unrated: 0 };

  for (const row of rows) {
    if (row.clearanceStatus) {
      if (row.clearanceStatus.status === 'PASS') clearanceCounts.pass++;
      else if (row.clearanceStatus.status === 'WARN') clearanceCounts.warn++;
      else if (row.clearanceStatus.status === 'CLASH') clearanceCounts.clash++;
      else clearanceCounts.unrated++;
    }
    if (!row.item.clearanceMeta) {
      totalLength += row.lengthInUnit;
    }
    totalArea += row.areaInUnitSq;
    if (row.ductDetails) {
      ductRunCount++;
      totalDuctGiAreaSqM += row.ductDetails.totalGiAreaSqM;
      totalDuctInsulationSqM += row.ductDetails.totalInsulationSqM;
      totalDuctWeightKg += row.ductDetails.totalWeightKg;
      totalDuctSheets += row.ductDetails.estimatedSheets;
      totalDuctFittingsCount += row.ductDetails.fittingCounts.totalFittings;
      totalDuctOffsetsCount += row.ductDetails.fittingCounts.offsets;
      totalDuctElbowsCount +=
        row.ductDetails.fittingCounts.elbows90 +
        row.ductDetails.fittingCounts.elbows60 +
        row.ductDetails.fittingCounts.elbows45 +
        row.ductDetails.fittingCounts.elbows30 +
        row.ductDetails.fittingCounts.elbowsArc +
        row.ductDetails.fittingCounts.riserElbows;
    }
  }

  return {
    rows,
    totalLength,
    totalArea,
    totalDuctGiAreaSqM,
    totalDuctInsulationSqM,
    totalDuctWeightKg,
    totalDuctSheets,
    totalDuctFittingsCount,
    totalDuctOffsetsCount,
    totalDuctElbowsCount,
    ductRunCount,
    clearanceCounts,
  };
}

export interface DuctMutationOptions {
  language: AppLanguage;
  calibration?: PageCalibration;
  aspectRatio?: number;
}

function rebuildDuctLabel(
  points: NormalizedPoint[],
  nextMeta: DuctRunMetadata,
  options: DuctMutationOptions
): string {
  let netLengthMeters: number | undefined;
  if (options.calibration && points.length >= 2) {
    netLengthMeters = computeDuctRunLengthAndGiArea(
      points,
      nextMeta,
      options.calibration,
      options.aspectRatio ?? 1
    ).netLengthMeters;
  }
  return buildSmartDuctMeasurementLabel(nextMeta, options.language, netLengthMeters);
}

export function updateDuctMeasurementMainLine(
  item: MeasurementItem,
  patch: Partial<{
    mainLineName: string;
    system: HvacSystemCategory;
    shape: 'RECTANGULAR' | 'ROUND' | 'FLEX';
    widthMm: number | undefined;
    heightMm: number | undefined;
    diameterMm: number | undefined;
    elevationMm: number | undefined;
    cfm: number | undefined;
    notes: string;
    lineNumber: number | undefined;
    optionGroup: string;
    exportStatus: 'PENDING' | 'EXPORTED' | undefined;
    exportedAt: number | undefined;
  }>,
  options: DuctMutationOptions
): { ductMeta: DuctRunMetadata; label: string } {
  const prev = item.ductMeta ?? {
    system: 'SUPPLY',
    shape: 'RECTANGULAR',
    events: [],
  };

  const nextShape = patch.shape ?? prev.shape;
  const nextMeta: DuctRunMetadata = {
    ...prev,
    ...patch,
    shape: nextShape,
    mainLineName:
      patch.mainLineName !== undefined
        ? patch.mainLineName.trim() || undefined
        : prev.mainLineName,
    optionGroup:
      patch.optionGroup !== undefined
        ? patch.optionGroup.trim() || undefined
        : prev.optionGroup,
    notes: patch.notes !== undefined ? patch.notes.trim() || undefined : prev.notes,
  };

  if (patch.shape === 'ROUND' || patch.shape === 'FLEX') {
    if (patch.widthMm === undefined) nextMeta.widthMm = undefined;
    if (patch.heightMm === undefined) nextMeta.heightMm = undefined;
  } else if (patch.shape === 'RECTANGULAR') {
    if (patch.diameterMm === undefined) nextMeta.diameterMm = undefined;
  }

  return {
    ductMeta: nextMeta,
    label: rebuildDuctLabel(item.points, nextMeta, options),
  };
}

export function updateDuctMeasurementSegment(
  item: MeasurementItem,
  segIdx: number,
  patch: Partial<DuctSegmentSpec> | null,
  options: DuctMutationOptions
): { ductMeta: DuctRunMetadata; label: string } {
  const prev = item.ductMeta ?? {
    system: 'SUPPLY',
    shape: 'RECTANGULAR',
    events: [],
  };
  const prevSegs = prev.segments ?? [];
  const filtered = prevSegs.filter((s) => s.segmentIndex !== segIdx);
  let nextSegments: DuctSegmentSpec[];

  if (patch === null) {
    nextSegments = sanitizeDuctSegmentsList(filtered, Math.max(0, item.points.length - 1));
  } else {
    const existing = prevSegs.find((s) => s.segmentIndex === segIdx) ?? { segmentIndex: segIdx };
    const merged: DuctSegmentSpec = {
      ...existing,
      ...patch,
      segmentIndex: segIdx,
    };
    if (patch.shape === 'ROUND' || patch.shape === 'FLEX') {
      merged.widthMm = undefined;
      merged.heightMm = undefined;
    } else if (patch.shape === 'RECTANGULAR') {
      merged.diameterMm = undefined;
    }
    nextSegments = sanitizeDuctSegmentsList(
      [...filtered, merged],
      Math.max(0, item.points.length - 1)
    );
  }

  let nextCurves = [...(prev.segmentCurves ?? [])];
  if (patch !== null) {
    const mergedSpec = nextSegments.find((s) => s.segmentIndex === segIdx);
    nextCurves = nextCurves.map((c) => {
      if (c.segmentIndex !== segIdx) return c;
      if (c.kind === 'REDUCER') {
        return {
          ...c,
          ...(patch.widthMm !== undefined ? { endWidthMm: patch.widthMm } : {}),
          ...(patch.heightMm !== undefined ? { endHeightMm: patch.heightMm } : {}),
          ...(patch.diameterMm !== undefined ? { endDiameterMm: patch.diameterMm } : {}),
          ...(patch.reducerAlignment !== undefined
            ? { reducerAlignment: patch.reducerAlignment }
            : {}),
          ...(patch.eccentricSide !== undefined ? { eccentricSide: patch.eccentricSide } : {}),
        };
      }
      if (c.kind === 'OFFSET') {
        return {
          ...c,
          ...(patch.offsetDepthMm !== undefined ? { offsetDepthMm: patch.offsetDepthMm } : {}),
          ...(patch.offsetDirection !== undefined
            ? { offsetDirection: patch.offsetDirection }
            : {}),
          ...(patch.offsetElbowAngleDeg !== undefined
            ? { offsetElbowAngleDeg: patch.offsetElbowAngleDeg }
            : {}),
          ...(mergedSpec?.offsetDepthMm !== undefined && patch.offsetDepthMm === undefined
            ? { offsetDepthMm: mergedSpec.offsetDepthMm }
            : {}),
        };
      }
      return c;
    });
  }

  if (patch !== null) {
    const hasSizePatch =
      patch.widthMm !== undefined ||
      patch.heightMm !== undefined ||
      patch.diameterMm !== undefined ||
      patch.shape !== undefined;
    const hasElPatch = patch.elevationMm !== undefined || patch.elevationRef !== undefined;
    const triggerKind: ReconcileTriggerKind | undefined =
      patch.offsetDepthMm !== undefined ||
      patch.offsetDirection !== undefined ||
      patch.offsetElbowAngleDeg !== undefined
        ? 'OFFSET_DEPTH'
        : patch.reducerAlignment !== undefined || patch.eccentricSide !== undefined
          ? 'SEGMENT_ALIGNMENT'
          : hasSizePatch && hasElPatch
            ? 'SEGMENT_SPEC'
            : hasSizePatch
              ? 'SEGMENT_SIZE'
              : hasElPatch
                ? 'SEGMENT_EL'
                : undefined;

    if (triggerKind && item.points.length >= 2) {
      const mmPerH = options.calibration
        ? getScaleFactorPerHeight(options.calibration, 'mm')
        : null;
      const aspect =
        options.aspectRatio !== undefined && options.aspectRatio > 0
          ? options.aspectRatio
          : 1;
      const segLengthsM =
        mmPerH && mmPerH > 0
          ? Array.from({ length: item.points.length - 1 }, (_, idx) =>
              (isotropicDistance(item.points[idx], item.points[idx + 1], aspect) * mmPerH) /
              1000
            )
          : undefined;
      const rec = reconcileDuctRunTransitions({
        segmentCount: Math.max(0, item.points.length - 1),
        baseMeta: {
          shape: prev.shape,
          widthMm: prev.widthMm,
          heightMm: prev.heightMm,
          diameterMm: prev.diameterMm,
          elevationMm: prev.elevationMm,
          elevationRef: prev.elevationRef,
          cfm: prev.cfm,
        },
        segments: nextSegments,
        segmentCurves: nextCurves,
        events: prev.events ?? [],
        segmentLengthsMeters: segLengthsM,
        trigger: { kind: triggerKind, segmentIndex: segIdx },
      });
      nextSegments = sanitizeDuctSegmentsList(
        rec.segments,
        Math.max(0, item.points.length - 1)
      );
      nextCurves = rec.segmentCurves;
      const mergedEventsMap = new Map<number, DuctVertexEvent>();
      for (const ev of prev.events ?? []) {
        mergedEventsMap.set(ev.vertexIndex, ev);
      }
      for (const ev of rec.events) {
        const existingEv = mergedEventsMap.get(ev.vertexIndex);
        if (
          existingEv &&
          (existingEv.fittingType === 'ELBOW_90' ||
            existingEv.fittingType === 'ELBOW_60' ||
            existingEv.fittingType === 'ELBOW_45' ||
            existingEv.fittingType === 'ELBOW_30' ||
            existingEv.fittingType === 'ELBOW_ARC' ||
            existingEv.fittingType === 'DAMPER') &&
          ev.fittingType === 'REDUCER'
        ) {
          continue;
        }
        if (
          ev.fittingType !== 'NONE' ||
          Boolean(ev.note?.trim()) ||
          ev.downstreamElevationMm !== undefined ||
          ev.downstreamCfm !== undefined
        ) {
          mergedEventsMap.set(ev.vertexIndex, ev);
        } else {
          mergedEventsMap.delete(ev.vertexIndex);
        }
      }
      const nextMetaWithEvents: DuctRunMetadata = {
        ...prev,
        events: Array.from(mergedEventsMap.values()).sort(
          (a, b) => a.vertexIndex - b.vertexIndex
        ),
        segments: nextSegments.length > 0 ? nextSegments : undefined,
        segmentCurves: nextCurves.length > 0 ? nextCurves : undefined,
      };
      return {
        ductMeta: nextMetaWithEvents,
        label: rebuildDuctLabel(item.points, nextMetaWithEvents, options),
      };
    }
  }

  const nextMeta: DuctRunMetadata = {
    ...prev,
    segments: nextSegments.length > 0 ? nextSegments : undefined,
    segmentCurves: nextCurves.length > 0 ? nextCurves : undefined,
  };

  return {
    ductMeta: nextMeta,
    label: rebuildDuctLabel(item.points, nextMeta, options),
  };
}

export function setDuctMeasurementSegmentKind(
  item: MeasurementItem,
  segIdx: number,
  kind: 'STRAIGHT' | 'REDUCER' | 'OFFSET',
  options: DuctMutationOptions
): { ductMeta: DuctRunMetadata; label: string } {
  const prev = item.ductMeta ?? {
    system: 'SUPPLY',
    shape: 'RECTANGULAR',
    events: [],
  };
  const maxSegs = Math.max(0, item.points.length - 1);
  const existingSpec = (prev.segments ?? []).find((s) => s.segmentIndex === segIdx) ?? {
    segmentIndex: segIdx,
  };
  const prevCurves = prev.segmentCurves ?? [];
  const filteredCurves = prevCurves.filter(
    (c) => !(c.segmentIndex === segIdx && (c.kind === 'REDUCER' || c.kind === 'OFFSET'))
  );

  // Sync any vertex event tied specifically to this segment when switching kinds
  const nextEvents = [...(prev.events ?? [])].filter((ev) => {
    const tiedSeg = ev.segmentIndex ?? Math.max(0, ev.vertexIndex - 1);
    if (tiedSeg !== segIdx) return true;
    if (kind === 'STRAIGHT' && (ev.fittingType === 'REDUCER' || ev.fittingType === 'OFFSET')) {
      return false;
    }
    if (kind === 'REDUCER' && ev.fittingType === 'OFFSET') return false;
    if (kind === 'OFFSET' && ev.fittingType === 'REDUCER') return false;
    return true;
  });

  let nextSpec: DuctSegmentSpec = {
    ...existingSpec,
    segmentIndex: segIdx,
    source: 'MANUAL',
  };

  if (kind === 'STRAIGHT') {
    delete nextSpec.autoDetectedKind;
    delete nextSpec.reducerAlignment;
    delete nextSpec.eccentricSide;
    delete nextSpec.offsetDepthMm;
    delete nextSpec.offsetDirection;
    delete nextSpec.offsetElbowAngleDeg;
    nextSpec.manualStraightLock = true;
  } else if (kind === 'REDUCER') {
    delete nextSpec.manualStraightLock;
    delete nextSpec.offsetDepthMm;
    delete nextSpec.offsetDirection;
    delete nextSpec.offsetElbowAngleDeg;
    nextSpec.autoDetectedKind = 'REDUCER';
    nextSpec.reducerAlignment = nextSpec.reducerAlignment ?? 'MIDDLE';
    nextSpec.eccentricSide = nextSpec.eccentricSide ?? 'CENTER';
    filteredCurves.push({
      segmentIndex: segIdx,
      kind: 'REDUCER',
      ...(nextSpec.widthMm ? { endWidthMm: nextSpec.widthMm } : {}),
      ...(nextSpec.heightMm ? { endHeightMm: nextSpec.heightMm } : {}),
      ...(nextSpec.diameterMm ? { endDiameterMm: nextSpec.diameterMm } : {}),
      reducerAlignment: nextSpec.reducerAlignment,
      eccentricSide: nextSpec.eccentricSide,
    });
  } else {
    delete nextSpec.manualStraightLock;
    delete nextSpec.reducerAlignment;
    delete nextSpec.eccentricSide;
    nextSpec.autoDetectedKind = 'OFFSET';
    nextSpec.offsetDirection = nextSpec.offsetDirection ?? 'DROP';
    nextSpec.offsetDepthMm = nextSpec.offsetDepthMm ?? 250;
    nextSpec.offsetElbowAngleDeg = nextSpec.offsetElbowAngleDeg ?? 45;
    filteredCurves.push({
      segmentIndex: segIdx,
      kind: 'OFFSET',
      offsetDirection: nextSpec.offsetDirection,
      offsetDepthMm: nextSpec.offsetDepthMm,
      offsetElbowAngleDeg: nextSpec.offsetElbowAngleDeg,
    });
  }

  const otherSegs = (prev.segments ?? []).filter((s) => s.segmentIndex !== segIdx);
  let nextSegments = sanitizeDuctSegmentsList([...otherSegs, nextSpec], maxSegs);
  let nextCurves = filteredCurves;
  let mergedEvents = nextEvents;

  if (item.points.length >= 2) {
    const mmPerH = options.calibration
      ? getScaleFactorPerHeight(options.calibration, 'mm')
      : null;
    const aspect =
      options.aspectRatio !== undefined && options.aspectRatio > 0 ? options.aspectRatio : 1;
    const segLengthsM =
      mmPerH && mmPerH > 0
        ? Array.from({ length: item.points.length - 1 }, (_, idx) =>
            (isotropicDistance(item.points[idx], item.points[idx + 1], aspect) * mmPerH) / 1000
          )
        : undefined;
    const triggerKind =
      kind === 'REDUCER'
        ? 'REDUCER_TOGGLE'
        : kind === 'OFFSET'
          ? 'OFFSET_TOGGLE'
          : 'STRAIGHT_TOGGLE';
    const rec = reconcileDuctRunTransitions({
      segmentCount: maxSegs,
      baseMeta: {
        shape: prev.shape,
        widthMm: prev.widthMm,
        heightMm: prev.heightMm,
        diameterMm: prev.diameterMm,
        elevationMm: prev.elevationMm,
        elevationRef: prev.elevationRef,
        cfm: prev.cfm,
      },
      segments: nextSegments,
      segmentCurves: nextCurves,
      events: mergedEvents,
      segmentLengthsMeters: segLengthsM,
      trigger: { kind: triggerKind, segmentIndex: segIdx },
    });
    nextSegments = sanitizeDuctSegmentsList(rec.segments, maxSegs);
    nextCurves = rec.segmentCurves;

    const mergedMap = new Map<number, DuctVertexEvent>();
    for (const ev of mergedEvents) {
      mergedMap.set(ev.vertexIndex, ev);
    }
    for (const ev of rec.events) {
      const existingEv = mergedMap.get(ev.vertexIndex);
      if (
        existingEv &&
        (existingEv.fittingType === 'ELBOW_90' ||
          existingEv.fittingType === 'ELBOW_60' ||
          existingEv.fittingType === 'ELBOW_45' ||
          existingEv.fittingType === 'ELBOW_30' ||
          existingEv.fittingType === 'ELBOW_ARC' ||
          existingEv.fittingType === 'DAMPER') &&
        ev.fittingType === 'REDUCER'
      ) {
        continue;
      }
      if (
        ev.fittingType !== 'NONE' ||
        Boolean(ev.note?.trim()) ||
        ev.downstreamElevationMm !== undefined ||
        ev.downstreamCfm !== undefined
      ) {
        mergedMap.set(ev.vertexIndex, ev);
      } else {
        mergedMap.delete(ev.vertexIndex);
      }
    }
    mergedEvents = Array.from(mergedMap.values()).sort(
      (a, b) => a.vertexIndex - b.vertexIndex
    );
  }

  const nextMeta: DuctRunMetadata = {
    ...prev,
    events: mergedEvents,
    segments: nextSegments.length > 0 ? nextSegments : undefined,
    segmentCurves: nextCurves.length > 0 ? nextCurves : undefined,
  };

  return {
    ductMeta: nextMeta,
    label: rebuildDuctLabel(item.points, nextMeta, options),
  };
}

function isMeaningfulVertexEvent(ev: DuctVertexEvent): boolean {
  return Boolean(
    ev.fittingType !== 'NONE' ||
      ev.note?.trim() ||
      ev.downstreamElevationMm !== undefined ||
      ev.downstreamCfm !== undefined
  );
}

export function upsertDuctMeasurementVertexEvent(
  item: MeasurementItem,
  vertexIndex: number,
  patch: Partial<DuctVertexEvent>,
  options: DuctMutationOptions
): { ductMeta: DuctRunMetadata; label: string } {
  const prev = item.ductMeta ?? {
    system: 'SUPPLY',
    shape: 'RECTANGULAR',
    events: [],
  };
  const existing =
    prev.events?.find((ev) => ev.vertexIndex === vertexIndex) ??
    ({ vertexIndex, fittingType: 'NONE', detectedFromCad: false } as DuctVertexEvent);

  const effW = getEffectiveElbowWidthMm(prev);
  const resolvedPatch: Partial<DuctVertexEvent> = { ...patch };

  // Sensible engineering defaults when changing fittingType interactively
  if (patch.fittingType === 'OFFSET' && existing.fittingType !== 'OFFSET') {
    if (resolvedPatch.angleDeg === undefined && existing.angleDeg === undefined) {
      resolvedPatch.angleDeg = 45;
    }
  } else if (patch.fittingType === 'ELBOW_90' && existing.fittingType !== 'ELBOW_90') {
    if (resolvedPatch.angleDeg === undefined && existing.angleDeg === undefined) {
      resolvedPatch.angleDeg = 90;
    }
  } else if (patch.fittingType === 'ELBOW_60' && existing.fittingType !== 'ELBOW_60') {
    if (resolvedPatch.angleDeg === undefined && existing.angleDeg === undefined) {
      resolvedPatch.angleDeg = 60;
    }
  } else if (patch.fittingType === 'ELBOW_45' && existing.fittingType !== 'ELBOW_45') {
    if (resolvedPatch.angleDeg === undefined && existing.angleDeg === undefined) {
      resolvedPatch.angleDeg = 45;
    }
  } else if (patch.fittingType === 'ELBOW_30' && existing.fittingType !== 'ELBOW_30') {
    if (resolvedPatch.angleDeg === undefined && existing.angleDeg === undefined) {
      resolvedPatch.angleDeg = 30;
    }
  }

  if (patch.arcRadiusMm !== undefined && patch.heelRadiusMm === undefined) {
    if (Number.isFinite(patch.arcRadiusMm) && patch.arcRadiusMm > 0) {
      resolvedPatch.arcRadiusMm = Math.round(patch.arcRadiusMm);
      resolvedPatch.heelRadiusMm = centerlineToHeelRadiusMm(resolvedPatch.arcRadiusMm, effW);
    } else {
      resolvedPatch.arcRadiusMm = undefined;
      resolvedPatch.heelRadiusMm = undefined;
    }
  } else if (patch.heelRadiusMm !== undefined && patch.arcRadiusMm === undefined) {
    if (Number.isFinite(patch.heelRadiusMm) && patch.heelRadiusMm > 0) {
      resolvedPatch.heelRadiusMm = Math.round(patch.heelRadiusMm);
      resolvedPatch.arcRadiusMm = heelToCenterlineRadiusMm(resolvedPatch.heelRadiusMm, effW);
    } else {
      resolvedPatch.heelRadiusMm = undefined;
      resolvedPatch.arcRadiusMm = undefined;
    }
  }

  let nextCurves: DuctSegmentCurve[] = [...(prev.segmentCurves ?? [])];
  const mergedEv: DuctVertexEvent = {
    ...existing,
    ...resolvedPatch,
    vertexIndex,
  };

  if (
    mergedEv.fittingType === 'ELBOW_ARC' &&
    mergedEv.arcRadiusMm &&
    mergedEv.arcRadiusMm > 0
  ) {
    const existingCurveIdx = nextCurves.findIndex(
      (c) =>
        c.kind === 'ELBOW_ARC' &&
        (c.segmentIndex === vertexIndex - 1 || c.segmentIndex === vertexIndex)
    );
    const existingCurve = existingCurveIdx >= 0 ? nextCurves[existingCurveIdx] : null;
    const aspect = options.aspectRatio ?? 1;
    const mmPerH = options.calibration ? getScaleFactorPerHeight(options.calibration, 'mm') : null;
    if (
      existingCurve &&
      mmPerH &&
      mmPerH > 0 &&
      existingCurve.segmentIndex + 1 < item.points.length
    ) {
      const targetRadiusIso = mergedEv.arcRadiusMm / mmPerH;
      const newApex = solveArcApexFromRadius(
        item.points[existingCurve.segmentIndex],
        item.points[existingCurve.segmentIndex + 1],
        targetRadiusIso,
        aspect,
        existingCurve.apex ?? null
      );
      const sol = solveCircularArcFromThreePoints(
        item.points[existingCurve.segmentIndex],
        newApex,
        item.points[existingCurve.segmentIndex + 1],
        aspect
      );
      const nextDeg = !sol.isCollinear
        ? Math.round(sol.sweepDeg)
        : mergedEv.angleDeg ?? existingCurve.angleDeg ?? 90;
      mergedEv.angleDeg = nextDeg;
      mergedEv.arcLengthMm = computeElbowArcLengthMm(mergedEv.arcRadiusMm, nextDeg);
      mergedEv.heelArcLengthMm = computeElbowArcLengthMm(mergedEv.heelRadiusMm, nextDeg);
      nextCurves[existingCurveIdx] = {
        ...existingCurve,
        apex: newApex,
        arcRadiusMm: mergedEv.arcRadiusMm,
        heelRadiusMm: mergedEv.heelRadiusMm,
        arcLengthMm: mergedEv.arcLengthMm,
        heelArcLengthMm: mergedEv.heelArcLengthMm,
        angleDeg: nextDeg,
      };
    } else {
      const refDeg = mergedEv.angleDeg ?? 90;
      mergedEv.arcLengthMm = computeElbowArcLengthMm(mergedEv.arcRadiusMm, refDeg);
      mergedEv.heelArcLengthMm = computeElbowArcLengthMm(mergedEv.heelRadiusMm, refDeg);
    }
  }

  // Sync mid-run REDUCER dimensions to segmentCurves so canvas taper & GI area update immediately
  const touchesReducerDims =
    patch.endWidthMm !== undefined ||
    patch.endHeightMm !== undefined ||
    patch.endDiameterMm !== undefined ||
    patch.fittingType !== undefined;
  if (touchesReducerDims) {
    const segIdx = Math.max(0, vertexIndex - 1);
    nextCurves = nextCurves.filter((sc) => !(sc.segmentIndex === segIdx && sc.kind === 'REDUCER'));
    if (
      mergedEv.fittingType === 'REDUCER' &&
      (mergedEv.endWidthMm || mergedEv.endHeightMm || mergedEv.endDiameterMm)
    ) {
      nextCurves.push({
        segmentIndex: segIdx,
        kind: 'REDUCER',
        endWidthMm: mergedEv.endWidthMm,
        endHeightMm: mergedEv.endHeightMm,
        endDiameterMm: mergedEv.endDiameterMm,
      });
    }
  }

  const others = (prev.events ?? []).filter((ev) => ev.vertexIndex !== vertexIndex);
  const nextEvents = (
    isMeaningfulVertexEvent(mergedEv) ? [...others, mergedEv] : others
  ).sort((a, b) => a.vertexIndex - b.vertexIndex);

  const nextMeta: DuctRunMetadata = {
    ...prev,
    events: nextEvents,
    segmentCurves: nextCurves.length > 0 ? nextCurves : undefined,
  };

  return {
    ductMeta: nextMeta,
    label: rebuildDuctLabel(item.points, nextMeta, options),
  };
}

export function addMidpointVertexToDuctMeasurement(
  item: MeasurementItem,
  afterSegmentIndex: number,
  options: DuctMutationOptions,
  initialEventPatch?: Partial<DuctVertexEvent>
): {
  points: NormalizedPoint[];
  ductMeta: DuctRunMetadata;
  label: string;
  newVertexIndex: number;
} {
  const prev = item.ductMeta ?? {
    system: 'SUPPLY',
    shape: 'RECTANGULAR',
    events: [],
  };
  const segIdx = Math.max(0, Math.min(Math.max(0, item.points.length - 2), afterSegmentIndex));
  const a = item.points[segIdx];
  const b = item.points[segIdx + 1];
  const midPt: NormalizedPoint = {
    x: (a.x + b.x) * 0.5,
    y: (a.y + b.y) * 0.5,
  };
  const newVertexIndex = segIdx + 1;

  const inserted = insertVertexInDuctRun(
    item.points,
    newVertexIndex,
    midPt,
    prev.events ?? [],
    prev.segmentCurves ?? [],
    prev.segments ?? []
  );

  let nextMeta: DuctRunMetadata = {
    ...prev,
    events: inserted.events,
    segmentCurves: inserted.segmentCurves.length > 0 ? inserted.segmentCurves : undefined,
    segments: inserted.segments.length > 0 ? inserted.segments : undefined,
  };

  if (initialEventPatch) {
    const updated = upsertDuctMeasurementVertexEvent(
      { ...item, points: inserted.points, ductMeta: nextMeta },
      newVertexIndex,
      initialEventPatch,
      options
    );
    nextMeta = updated.ductMeta;
  }

  return {
    points: inserted.points,
    ductMeta: nextMeta,
    label: rebuildDuctLabel(inserted.points, nextMeta, options),
    newVertexIndex,
  };
}

export function deleteVertexFromDuctMeasurement(
  item: MeasurementItem,
  vertexIndex: number,
  options: DuctMutationOptions
): {
  points: NormalizedPoint[];
  ductMeta: DuctRunMetadata;
  label: string;
  deleted: boolean;
} {
  const prev = item.ductMeta ?? {
    system: 'SUPPLY',
    shape: 'RECTANGULAR',
    events: [],
  };
  const del = deleteVertexFromDuctRun(
    item.points,
    vertexIndex,
    2,
    prev.events ?? [],
    prev.segmentCurves ?? [],
    prev.segments ?? []
  );
  if (!del.deleted) {
    return {
      points: item.points,
      ductMeta: prev,
      label: item.label,
      deleted: false,
    };
  }
  const nextMeta: DuctRunMetadata = {
    ...prev,
    events: del.events,
    segmentCurves: del.segmentCurves.length > 0 ? del.segmentCurves : undefined,
    segments: del.segments.length > 0 ? del.segments : undefined,
  };
  return {
    points: del.points,
    ductMeta: nextMeta,
    label: rebuildDuctLabel(del.points, nextMeta, options),
    deleted: true,
  };
}
