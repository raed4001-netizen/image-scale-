import {
  AppLanguage,
  DuctElevationRef,
  DuctGaugeGuidelineConfig,
  DuctOffsetDirection,
  DuctReducerAlignment,
  DuctSegmentCurve,
  DuctSegmentSpec,
  HvacSystemCategory,
  MeasurementItem,
  MeasurementUnit,
  PageCalibration,
} from '../types/scalemeter';
import {
  formatReducerAlignmentShortTag,
  inferReducerAndLevelTransition,
} from './measurementGroupEngine';
import {
  computeCurveMeasurementMetrics,
  computePolylineMetrics,
  getScaleFactorPerHeight,
  isotropicDistance,
  solveCircularArcFromThreePoints,
} from './geometry';
import { formatMmForUnit } from './ductSnapAndReducer';
import {
  DuctDimUnit,
  formatDuctSizeTupleForUnit,
  formatOffsetDisplayName,
} from './hvacFittingAutoNameInfo';
import { parseHvacCalloutTexts } from './hvacLeaderTagEngine';
import { classifyHvacLayerSystem } from './hvacDuctTakeoff';
import { getSmacnaGaugeLabel } from './hvacFittingsAndSizesEngine';
import {
  computeGiWeightKg,
  computeSheetAreaSqM,
  DEFAULT_SHEET_LENGTH_M,
  DEFAULT_SHEET_WIDTH_M,
} from './smacnaGaugeGuideline';
import { computeDuctInsulationWrapAreaSqM } from './ductLineInfoEngine';

export type GeneralFittingKind =
  | 'OFFSET_UP'
  | 'OFFSET_DOWN'
  | 'ELBOW'
  | 'REDUCER'
  | 'STRAIGHT';

export interface GeneralMeasureSegmentClassification {
  segmentIndex: number;
  widthMm?: number;
  heightMm?: number;
  diameterMm?: number;
  elevationMm?: number;
  sizeText: string;
  elevationText: string;
  fittingKind: GeneralFittingKind;
  fittingLabel: string;
  fittingInfo: string;
  elbowAngleDeg?: number;
  elbowHeelRadiusMm?: number;
  elbowHeelLengthMm?: number;
  offsetDirection?: DuctOffsetDirection;
  offsetDepthMm?: number;
  offsetElbowAngleDeg?: number;
  fromSizeText?: string;
  toSizeText?: string;
  reducerAlignment?: DuctReducerAlignment;
}

export interface GeneralMeasureItemFittingsSummary {
  segments: GeneralMeasureSegmentClassification[];
  offsetUpCount: number;
  offsetDownCount: number;
  elbowCount: number;
  reducerCount: number;
  hasAnyFitting: boolean;
  summaryText: string;
  primaryFittingTitle?: string;
}

function getUnitTag(dimUnit: DuctDimUnit, language: AppLanguage): string {
  if (language === 'ar') return dimUnit === 'cm' ? 'سم' : 'مم';
  return dimUnit;
}

function getScaleFactorMmPerHeight(
  calibration: PageCalibration | undefined
): number | undefined {
  if (!calibration) return undefined;
  const factor = getScaleFactorPerHeight(calibration, 'mm');
  return factor !== null && Number.isFinite(factor) && factor > 0 ? factor : undefined;
}

function getSpecSizeTuple(
  spec: DuctSegmentSpec | undefined,
  prevShape: 'RECTANGULAR' | 'ROUND' | 'FLEX',
  prevW: number | undefined,
  prevH: number | undefined,
  prevD: number | undefined,
  dimUnit: DuctDimUnit
): {
  shape: 'RECTANGULAR' | 'ROUND' | 'FLEX';
  widthMm?: number;
  heightMm?: number;
  diameterMm?: number;
  sizeText: string;
  hasExplicitSize: boolean;
} {
  if (!spec) {
    return {
      shape: prevShape,
      widthMm: prevW,
      heightMm: prevH,
      diameterMm: prevD,
      sizeText: formatDuctSizeTupleForUnit(prevShape, prevW, prevH, prevD, dimUnit),
      hasExplicitSize: false,
    };
  }
  const hasExplicitSize = Boolean(
    (spec.diameterMm && spec.diameterMm > 0) ||
      (spec.widthMm && spec.widthMm > 0) ||
      (spec.heightMm && spec.heightMm > 0)
  );
  if (!hasExplicitSize) {
    return {
      shape: spec.shape ?? prevShape,
      widthMm: prevW,
      heightMm: prevH,
      diameterMm: prevD,
      sizeText: formatDuctSizeTupleForUnit(spec.shape ?? prevShape, prevW, prevH, prevD, dimUnit),
      hasExplicitSize: false,
    };
  }
  const nextShape =
    spec.shape ??
    (spec.diameterMm && spec.diameterMm > 0 && !spec.widthMm ? 'ROUND' : 'RECTANGULAR');
  const isRound = nextShape === 'ROUND' || nextShape === 'FLEX';
  const w = isRound ? undefined : spec.widthMm ?? prevW;
  const h = isRound ? undefined : spec.heightMm ?? prevH ?? spec.widthMm;
  const d = isRound ? spec.diameterMm ?? spec.widthMm ?? prevD : undefined;
  return {
    shape: nextShape,
    widthMm: w,
    heightMm: h,
    diameterMm: d,
    sizeText: formatDuctSizeTupleForUnit(nextShape, w, h, d, dimUnit),
    hasExplicitSize: true,
  };
}

export function classifyGeneralMeasurementFittings(
  item: Pick<MeasurementItem, 'type' | 'points' | 'label' | 'curveMeta' | 'segmentCurves' | 'segmentSpecs' | 'groupMeta'>,
  pageWidthPx: number,
  pageHeightPx: number,
  calibration: PageCalibration | undefined,
  _displayUnit: MeasurementUnit,
  language: AppLanguage,
  dimUnit: DuctDimUnit = 'mm'
): GeneralMeasureItemFittingsSummary {
  const ar = language === 'ar';
  const unitTag = getUnitTag(dimUnit, language);
  const segCount = item.type === 'DISTANCE' ? Math.max(0, item.points.length - 1) : 0;
  const aspect = pageWidthPx / Math.max(1, pageHeightPx);
  const mmPerHeight = getScaleFactorMmPerHeight(calibration);

  const specsByIdx = new Map<number, DuctSegmentSpec>();
  for (const s of item.segmentSpecs ?? []) {
    specsByIdx.set(s.segmentIndex, s);
  }
  const curvesByIdx = new Map<number, DuctSegmentCurve>();
  for (const c of item.segmentCurves ?? []) {
    curvesByIdx.set(c.segmentIndex, c);
  }

  const segments: GeneralMeasureSegmentClassification[] = [];
  let offsetUpCount = 0;
  let offsetDownCount = 0;
  let elbowCount = 0;
  let reducerCount = 0;

  let prevShape: 'RECTANGULAR' | 'ROUND' | 'FLEX' = 'RECTANGULAR';
  let prevW: number | undefined;
  let prevH: number | undefined;
  let prevD: number | undefined;
  let prevEl: number | undefined;
  let prevElRef: DuctElevationRef | undefined;

  for (let i = 0; i < segCount; i++) {
    const spec = specsByIdx.get(i);
    const curve = curvesByIdx.get(i);
    const sizeInfo = getSpecSizeTuple(spec, prevShape, prevW, prevH, prevD, dimUnit);
    const curEl =
      spec?.elevationMm !== undefined && Number.isFinite(spec.elevationMm)
        ? Math.round(spec.elevationMm)
        : prevEl;
    const curElRef = spec?.elevationRef ?? prevElRef;

    const prevSizeText = formatDuctSizeTupleForUnit(prevShape, prevW, prevH, prevD, dimUnit);
    const curSizeText = sizeInfo.sizeText;
    const curveReducer = Boolean(
      curve?.kind === 'REDUCER' && (curve.endWidthMm || curve.endDiameterMm)
    );
    const hasInterSegSizeChange = Boolean(
      i > 0 &&
        prevSizeText &&
        curSizeText &&
        prevSizeText !== curSizeText
    );
    const hasSizeChange = hasInterSegSizeChange || curveReducer;

    const reducerEndShape: 'RECTANGULAR' | 'ROUND' | 'FLEX' = curveReducer
      ? curve?.endDiameterMm && !curve?.endWidthMm
        ? sizeInfo.shape === 'FLEX'
          ? 'FLEX'
          : 'ROUND'
        : curve?.endWidthMm
          ? 'RECTANGULAR'
          : sizeInfo.shape
      : sizeInfo.shape;
    const reducerEndW = curveReducer ? curve?.endWidthMm : sizeInfo.widthMm;
    const reducerEndH = curveReducer ? curve?.endHeightMm : sizeInfo.heightMm;
    const reducerEndD = curveReducer ? curve?.endDiameterMm : sizeInfo.diameterMm;

    const reducerFromSizeText = curveReducer ? curSizeText : prevSizeText;
    const reducerToSizeText = curveReducer
      ? formatDuctSizeTupleForUnit(reducerEndShape, reducerEndW, reducerEndH, reducerEndD, dimUnit)
      : curSizeText;

    const inferredTransition =
      hasInterSegSizeChange && (prevW !== undefined || prevD !== undefined)
        ? inferReducerAndLevelTransition(
            {
              shape: prevShape,
              widthMm: prevW,
              heightMm: prevH,
              diameterMm: prevD,
              system: 'OTHER',
              elevationMm: prevEl,
              elevationRef: prevElRef,
              rawLabel: '',
            },
            {
              shape: sizeInfo.shape,
              widthMm: sizeInfo.widthMm,
              heightMm: sizeInfo.heightMm,
              diameterMm: sizeInfo.diameterMm,
              system: 'OTHER',
              elevationMm: curEl,
              elevationRef: curElRef,
              rawLabel: '',
            }
          )
        : undefined;

    let resolvedReducerAlignment: DuctReducerAlignment | undefined =
      curve?.reducerAlignment ?? spec?.reducerAlignment ?? item.groupMeta?.reducerAlignment;
    if (hasSizeChange && !resolvedReducerAlignment) {
      resolvedReducerAlignment = inferredTransition?.reducerAlignment ?? 'MIDDLE';
    }

    const signedElDelta =
      prevEl !== undefined && curEl !== undefined ? curEl - prevEl : 0;
    const absElDelta = Math.abs(signedElDelta);
    // Avoid flagging pure flush (FLAT_TOP / FLAT_BOTTOM) reducers as false vertical Offsets!
    const reducerSuppressedFlushOffset = Boolean(
      hasInterSegSizeChange && inferredTransition && !inferredTransition.isOffset
    );
    const crossRefOffset = Boolean(
      hasInterSegSizeChange &&
        inferredTransition?.isOffset &&
        (prevElRef !== undefined || curElRef !== undefined) &&
        prevElRef !== curElRef
    );
    const hasLevelChange = Boolean(
      i > 0 &&
        prevEl !== undefined &&
        curEl !== undefined &&
        !reducerSuppressedFlushOffset &&
        (crossRefOffset
          ? (inferredTransition?.offsetDepthMm ?? 0) >= 25
          : absElDelta >= 25)
    );
    const offsetDirection: DuctOffsetDirection | undefined =
      spec?.offsetDirection ?? curve?.offsetDirection
        ? spec?.offsetDirection ?? curve?.offsetDirection
        : hasLevelChange
          ? crossRefOffset && inferredTransition?.offsetDirection
            ? inferredTransition.offsetDirection
            : signedElDelta >= 0
              ? 'RISE'
              : 'DROP'
          : i === 0 &&
              item.groupMeta?.offsetDirection &&
              item.groupMeta?.offsetDepthMm !== undefined &&
              item.groupMeta.offsetDepthMm >= 25
            ? item.groupMeta.offsetDirection
            : undefined;
    const offsetDepthMm =
      spec?.offsetDepthMm ??
      curve?.offsetDepthMm ??
      (hasLevelChange
        ? crossRefOffset && inferredTransition?.offsetDepthMm
          ? inferredTransition.offsetDepthMm
          : absElDelta
        : i === 0 && item.groupMeta?.offsetDepthMm !== undefined && item.groupMeta.offsetDepthMm >= 25
          ? item.groupMeta.offsetDepthMm
          : undefined);
    const offsetElbowAngleDeg =
      spec?.offsetElbowAngleDeg ?? curve?.offsetElbowAngleDeg ?? 45;

    const isArcElbow = curve?.kind === 'ELBOW_ARC' && Boolean(curve.apex);

    let elbowAngleDeg: number | undefined;
    let elbowHeelRadiusMm: number | undefined;
    let elbowHeelLengthMm: number | undefined;

    if (isArcElbow && curve?.apex && item.points[i] && item.points[i + 1]) {
      const arcGeom = solveCircularArcFromThreePoints(
        item.points[i],
        curve.apex,
        item.points[i + 1],
        aspect
      );
      elbowAngleDeg = curve.angleDeg ?? Math.round(arcGeom.sweepDeg || 90);
      const effW =
        sizeInfo.shape === 'ROUND' || sizeInfo.shape === 'FLEX'
          ? sizeInfo.diameterMm ?? sizeInfo.widthMm
          : sizeInfo.widthMm ?? sizeInfo.diameterMm;
      const clR =
        curve.arcRadiusMm ??
        (mmPerHeight && arcGeom.radiusIso > 0
          ? Math.round(arcGeom.radiusIso * mmPerHeight)
          : undefined);
      elbowHeelRadiusMm =
        curve.heelRadiusMm ??
        (clR && effW && effW > 0 ? Math.round(clR + effW * 0.5) : clR);
      const rad = ((elbowAngleDeg || 90) * Math.PI) / 180;
      elbowHeelLengthMm =
        curve.heelArcLengthMm ??
        (elbowHeelRadiusMm
          ? Math.max(1, Math.round(elbowHeelRadiusMm * rad))
          : mmPerHeight && arcGeom.arcLengthIso > 0
            ? Math.max(1, Math.round(arcGeom.arcLengthIso * mmPerHeight))
            : undefined);
    }

    let fittingKind: GeneralFittingKind = 'STRAIGHT';
    const labels: string[] = [];
    const infos: string[] = [];

    if (hasSizeChange) {
      fittingKind = 'REDUCER';
      reducerCount++;
      labels.push(ar ? 'نقّاص' : 'Reducer');
      const alignTag = resolvedReducerAlignment
        ? ` · ${formatReducerAlignmentShortTag(resolvedReducerAlignment, language)}`
        : '';
      infos.push(`${reducerFromSizeText} → ${reducerToSizeText} ${unitTag}${alignTag}`);
    }

    if (offsetDirection && (hasLevelChange || (offsetDepthMm && offsetDepthMm >= 25))) {
      if (fittingKind === 'STRAIGHT') {
        fittingKind = offsetDirection === 'DROP' ? 'OFFSET_DOWN' : 'OFFSET_UP';
      }
      if (offsetDirection === 'DROP') offsetDownCount++;
      else offsetUpCount++;
      labels.push(formatOffsetDisplayName(offsetDirection, language));
      if (offsetDepthMm && offsetDepthMm > 0) {
        const dirWord =
          offsetDirection === 'RISE'
            ? ar
              ? 'صعود ↑'
              : 'Up ↑'
            : offsetDirection === 'DROP'
              ? ar
                ? 'نزول ↓'
                : 'Down ↓'
              : ar
                ? 'جانبي ↔'
                : 'Lateral ↔';
        const angleTag = offsetElbowAngleDeg ? ` (2×${Math.round(offsetElbowAngleDeg)}°)` : '';
        infos.push(`${dirWord} ${formatMmForUnit(offsetDepthMm, dimUnit)}${unitTag}${angleTag}`);
      }
    }

    if (isArcElbow) {
      if (fittingKind === 'STRAIGHT') {
        fittingKind = 'ELBOW';
      }
      elbowCount++;
      const deg = elbowAngleDeg ?? 90;
      labels.push(ar ? `كوع ${deg}°` : `Elbow ${deg}°`);
      const elbowParts: string[] = [];
      if (elbowHeelRadiusMm) {
        elbowParts.push(`Heel R ${formatMmForUnit(elbowHeelRadiusMm, dimUnit)}${unitTag}`);
      }
      if (elbowHeelLengthMm) {
        elbowParts.push(`Heel L ${formatMmForUnit(elbowHeelLengthMm, dimUnit)}${unitTag}`);
      }
      if (elbowParts.length > 0) infos.push(elbowParts.join(' · '));
    }

    const elevationText =
      curEl !== undefined ? `EL ${formatMmForUnit(curEl, dimUnit)}${unitTag}` : '';

    segments.push({
      segmentIndex: i,
      widthMm: curveReducer ? reducerEndW : sizeInfo.widthMm,
      heightMm: curveReducer ? reducerEndH : sizeInfo.heightMm,
      diameterMm: curveReducer ? reducerEndD : sizeInfo.diameterMm,
      elevationMm: curEl,
      sizeText: reducerToSizeText ? `${reducerToSizeText} ${unitTag}` : '',
      elevationText,
      fittingKind,
      fittingLabel: labels.join(' + '),
      fittingInfo: infos.join(' · '),
      elbowAngleDeg,
      elbowHeelRadiusMm,
      elbowHeelLengthMm,
      offsetDirection,
      offsetDepthMm,
      ...(offsetDirection && offsetDepthMm ? { offsetElbowAngleDeg } : {}),
      ...(hasSizeChange
        ? {
            fromSizeText: reducerFromSizeText,
            toSizeText: reducerToSizeText,
            reducerAlignment: resolvedReducerAlignment,
          }
        : {}),
    });

    prevShape = curveReducer ? reducerEndShape : sizeInfo.shape;
    prevW = curveReducer ? reducerEndW : sizeInfo.widthMm;
    prevH = curveReducer ? reducerEndH : sizeInfo.heightMm;
    prevD = curveReducer ? reducerEndD : sizeInfo.diameterMm;
    prevEl = curEl;
    prevElRef = curElRef;
  }

  const hasAnyFitting =
    offsetUpCount > 0 || offsetDownCount > 0 || elbowCount > 0 || reducerCount > 0;

  const summaryParts: string[] = [];
  let primaryFittingTitle: string | undefined;

  for (const s of segments) {
    if (s.fittingKind === 'STRAIGHT') continue;
    if (!primaryFittingTitle) primaryFittingTitle = s.fittingLabel;
    summaryParts.push(
      s.fittingInfo ? `${s.fittingLabel} (${s.fittingInfo})` : s.fittingLabel
    );
  }

  return {
    segments,
    offsetUpCount,
    offsetDownCount,
    elbowCount,
    reducerCount,
    hasAnyFitting,
    summaryText: summaryParts.join(' · '),
    primaryFittingTitle,
  };
}

export interface GeneralResolvedSegmentHvac {
  segmentIndex: number;
  shape: 'RECTANGULAR' | 'ROUND' | 'FLEX';
  widthMm?: number;
  heightMm?: number;
  diameterMm?: number;
  startShape?: 'RECTANGULAR' | 'ROUND' | 'FLEX';
  startWidthMm?: number;
  startHeightMm?: number;
  startDiameterMm?: number;
  sizeText: string;
  isReducer: boolean;
  isOffset: boolean;
  offsetDirection?: DuctOffsetDirection;
  offsetDepthMm?: number;
  offsetElbowAngleDeg?: number;
  offsetSlantLengthMeters?: number;
  isElbowArc: boolean;
  elbowAngleDeg?: number;
  elbowRadiusClMm?: number;
  elbowHeelRadiusMm?: number;
  elbowHeelLengthMm?: number;
  elevationMm?: number;
  cfm?: number;
  lengthMeters: number;
  surfaceAreaSqM: number;
  gaugeLabel: string;
  weightKg: number;
  insulationSqM: number;
  fittingLabel: string;
  fittingInfo: string;
  reducerAlignment?: DuctReducerAlignment;
}

export interface ResolvedGeneralMeasurementHvac {
  hasDuctSpecs: boolean;
  system: HvacSystemCategory;
  groupName?: string;
  shape: 'RECTANGULAR' | 'ROUND' | 'FLEX';
  widthMm?: number;
  heightMm?: number;
  diameterMm?: number;
  isReducer: boolean;
  reducerAlignment?: DuctReducerAlignment;
  endShape?: 'RECTANGULAR' | 'ROUND' | 'FLEX';
  endWidthMm?: number;
  endHeightMm?: number;
  endDiameterMm?: number;
  fromSizeText?: string;
  toSizeText?: string;
  sizeText: string;
  elevationMm?: number;
  elevationRef?: DuctElevationRef;
  cfm?: number;
  lps?: number;
  lengthMeters: number;
  riserLengthMeters: number;
  gaugeLabel: string;
  giAreaSqM: number;
  insulationSqM: number;
  weightKg: number;
  estimatedSheets: number;
  isCurveElbow: boolean;
  elbowAngleDeg?: number;
  elbowRadiusClMm?: number;
  elbowRadiusHeelMm?: number;
  elbowHeelArcLengthMm?: number;
  offsetElbowAngleDeg?: number;
  offsetSlantLengthMeters?: number;
  fittings: GeneralMeasureItemFittingsSummary;
  segments: GeneralResolvedSegmentHvac[];
}

export interface GeneralHvacResolveOptions {
  gaugeGuideline?: DuctGaugeGuidelineConfig | null;
  insulationEnabled?: boolean;
  insulationThicknessMm?: number;
  sheetWidthM?: number;
  sheetLengthM?: number;
  wastePercent?: number;
}

function calcDuctPerimeterMeters(
  shape: 'RECTANGULAR' | 'ROUND' | 'FLEX',
  widthMm?: number,
  heightMm?: number,
  diameterMm?: number
): number {
  if ((shape === 'ROUND' || shape === 'FLEX') && diameterMm && diameterMm > 0) {
    return (Math.PI * diameterMm) / 1000;
  }
  if (widthMm && widthMm > 0 && heightMm && heightMm > 0) {
    return (2 * (widthMm + heightMm)) / 1000;
  }
  return 0;
}

function calcMaxSideMm(
  shape: 'RECTANGULAR' | 'ROUND' | 'FLEX',
  widthMm?: number,
  heightMm?: number,
  diameterMm?: number
): number {
  if ((shape === 'ROUND' || shape === 'FLEX') && diameterMm && diameterMm > 0) {
    return diameterMm;
  }
  return Math.max(widthMm ?? 0, heightMm ?? 0, diameterMm ?? 0);
}

/**
 * Resolves HVAC duct dimensions, Reducer Start->End sizes, Elevation, Airflow,
 * SMACNA Gauge, GI Sheet Area (m²), Weight (kg), Sheets, and Breakdown for general
 * `CURVE` and `DISTANCE` measurements using both structured `segmentSpecs`/`curveMeta`
 * and parsed Read-tool labels (`item.label`).
 */
export function resolveGeneralMeasurementHvacSummary(
  item: Pick<
    MeasurementItem,
    'id' | 'projectId' | 'pageIndex' | 'color' | 'createdAt' | 'type' | 'points' | 'label' | 'cadLayerName' | 'curveMeta' | 'segmentCurves' | 'segmentSpecs' | 'ductMeta' | 'clearanceMeta' | 'groupMeta'
  >,
  pageWidthPx: number,
  pageHeightPx: number,
  calibration: PageCalibration | undefined,
  displayUnit: MeasurementUnit,
  language: AppLanguage,
  dimUnit: DuctDimUnit = 'mm',
  options?: GeneralHvacResolveOptions
): ResolvedGeneralMeasurementHvac | null {
  if (item.ductMeta || item.clearanceMeta) return null;
  if (item.type !== 'CURVE' && item.type !== 'DISTANCE') return null;

  const parsedLabel = parseHvacCalloutTexts(item.label ? [item.label] : []);
  const layerSystem = item.cadLayerName
    ? classifyHvacLayerSystem(item.cadLayerName)
    : 'OTHER';
  const system: HvacSystemCategory =
    parsedLabel.system ??
    item.groupMeta?.carriedSpec?.system ??
    (layerSystem !== 'OTHER' ? layerSystem : 'OTHER');
  const groupName = item.groupMeta?.groupName;

  const gaugeGuideline = options?.gaugeGuideline;
  const insEnabled = Boolean(options?.insulationEnabled);
  const insThickMm = Math.max(0, options?.insulationThicknessMm ?? 25);
  const sheetAreaSqM = computeSheetAreaSqM(
    options?.sheetWidthM ?? DEFAULT_SHEET_WIDTH_M,
    options?.sheetLengthM ?? DEFAULT_SHEET_LENGTH_M
  );
  const wasteMul = 1 + Math.max(0, options?.wastePercent ?? 10) / 100;
  const aspect = pageWidthPx / Math.max(1, pageHeightPx);
  const scaleMetersPerH = calibration
    ? getScaleFactorPerHeight(calibration, 'm')
    : null;

  const specsByIdx = new Map<number, DuctSegmentSpec>();
  for (const s of item.segmentSpecs ?? []) {
    specsByIdx.set(s.segmentIndex, s);
  }

  // Case 1: CURVE measurement
  if (item.type === 'CURVE') {
    const spec0 = specsByIdx.get(0);
    const spec1 = specsByIdx.get(1);

    const startDiameter = spec0?.diameterMm ?? parsedLabel.diameterMm;
    const startWidth =
      spec0?.widthMm ??
      parsedLabel.widthMm ??
      (startDiameter ? undefined : item.curveMeta?.ductWidthMm);
    const startHeight = spec0?.heightMm ?? parsedLabel.heightMm;
    const startShape: 'RECTANGULAR' | 'ROUND' | 'FLEX' =
      spec0?.shape ??
      parsedLabel.shape ??
      (startDiameter ? (system === 'FLEX' ? 'FLEX' : 'ROUND') : 'RECTANGULAR');

    const hasExplicitEnd = Boolean(
      spec1 &&
        (spec1.widthMm || spec1.heightMm || spec1.diameterMm)
    );
    const candEndShape = hasExplicitEnd
      ? spec1?.shape ??
        (spec1?.diameterMm && !spec1?.widthMm ? 'ROUND' : startShape)
      : parsedLabel.endShape ?? (parsedLabel.isReducer ? startShape : undefined);
    const candEndW = hasExplicitEnd
      ? spec1?.widthMm
      : parsedLabel.endWidthMm;
    const candEndH = hasExplicitEnd
      ? spec1?.heightMm
      : parsedLabel.endHeightMm;
    const candEndD = hasExplicitEnd
      ? spec1?.diameterMm
      : parsedLabel.endDiameterMm;

    const isReducer = Boolean(
      (candEndW || candEndH || candEndD) &&
        (candEndShape !== startShape ||
          candEndW !== startWidth ||
          candEndH !== startHeight ||
          candEndD !== startDiameter)
    );

    const hasDuctSpecs = Boolean(
      (startWidth && startWidth > 0) ||
        (startDiameter && startDiameter > 0)
    );

    const cmM = computeCurveMeasurementMetrics(
      item as MeasurementItem,
      pageWidthPx,
      pageHeightPx,
      calibration,
      'm',
      language
    );
    const cmMm = computeCurveMeasurementMetrics(
      item as MeasurementItem,
      pageWidthPx,
      pageHeightPx,
      calibration,
      'mm',
      language
    );
    const lengthMeters = cmM.calibrated ? cmM.lengthValue : 0;
    const isCurveElbow = !item.curveMeta?.closed;
    const elbowAngleDeg =
      isCurveElbow && cmMm.sweepDeg !== undefined && Number.isFinite(cmMm.sweepDeg)
        ? Math.round(cmMm.sweepDeg)
        : undefined;
    const elbowRadiusClMm =
      isCurveElbow && cmMm.calibrated && cmMm.radiusValue !== undefined
        ? Math.round(cmMm.radiusValue)
        : undefined;
    const elbowRadiusHeelMm =
      isCurveElbow && cmMm.calibrated
        ? Math.round(cmMm.heelRadiusValue ?? cmMm.radiusValue ?? 0) || undefined
        : undefined;
    const elbowHeelArcLengthMm =
      isCurveElbow && cmMm.calibrated
        ? Math.round(cmMm.heelLengthValue ?? cmMm.lengthValue) || undefined
        : undefined;

    const pStartM = calcDuctPerimeterMeters(
      startShape,
      startWidth,
      startHeight,
      startDiameter
    );
    const pEndM = isReducer
      ? calcDuctPerimeterMeters(
          candEndShape ?? startShape,
          candEndW,
          candEndH,
          candEndD
        )
      : pStartM;
    const effPerimM =
      pStartM > 0 && pEndM > 0
        ? (pStartM + pEndM) * 0.5
        : pStartM > 0
          ? pStartM
          : 0;

    const isFlex = startShape === 'FLEX' || system === 'FLEX';
    const giAreaSqM =
      !isFlex && lengthMeters > 0 && effPerimM > 0 ? lengthMeters * effPerimM : 0;
    const maxDim = Math.max(
      calcMaxSideMm(startShape, startWidth, startHeight, startDiameter),
      isReducer
        ? calcMaxSideMm(candEndShape ?? startShape, candEndW, candEndH, candEndD)
        : 0
    );
    const gaugeLabel = isFlex
      ? 'FLEX'
      : maxDim > 0
        ? getSmacnaGaugeLabel(maxDim, gaugeGuideline)
        : '—';
    const weightKg =
      !isFlex && giAreaSqM > 0 && gaugeLabel !== '—'
        ? computeGiWeightKg(giAreaSqM, gaugeLabel)
        : 0;

    let insulationSqM = 0;
    if (insEnabled && !isFlex && lengthMeters > 0 && pStartM > 0) {
      const iStart = computeDuctInsulationWrapAreaSqM(
        startShape,
        startWidth,
        startHeight,
        startDiameter,
        lengthMeters,
        insThickMm
      );
      if (isReducer && pEndM > 0) {
        const iEnd = computeDuctInsulationWrapAreaSqM(
          candEndShape ?? startShape,
          candEndW,
          candEndH,
          candEndD,
          lengthMeters,
          insThickMm
        );
        insulationSqM = (iStart + iEnd) * 0.5;
      } else {
        insulationSqM = iStart;
      }
    }

    const estimatedSheets =
      !isFlex && giAreaSqM > 0 && sheetAreaSqM > 0
        ? Number(((giAreaSqM * wasteMul) / sheetAreaSqM).toFixed(1))
        : 0;

    const fromSizeText = formatDuctSizeTupleForUnit(
      startShape,
      startWidth,
      startHeight,
      startDiameter,
      dimUnit
    );
    const toSizeText = isReducer
      ? formatDuctSizeTupleForUnit(
          candEndShape ?? startShape,
          candEndW,
          candEndH,
          candEndD,
          dimUnit
        )
      : undefined;
    const sizeText =
      isReducer && fromSizeText && toSizeText
        ? `${fromSizeText} → ${toSizeText}`
        : fromSizeText || '—';

    let curveOffsetDir =
      spec1?.offsetDirection ?? spec0?.offsetDirection ?? item.groupMeta?.offsetDirection;
    let curveOffsetDepth =
      spec1?.offsetDepthMm ?? spec0?.offsetDepthMm ?? item.groupMeta?.offsetDepthMm;
    let inferredCurveAlign: DuctReducerAlignment | undefined;
    if (
      isReducer &&
      (!curveOffsetDir || curveOffsetDepth === undefined) &&
      (spec0?.elevationMm !== undefined || parsedLabel.elevationMm !== undefined) &&
      (spec1?.elevationMm !== undefined || parsedLabel.endElevationMm !== undefined)
    ) {
      const inf = inferReducerAndLevelTransition(
        {
          shape: startShape,
          widthMm: startWidth,
          heightMm: startHeight,
          diameterMm: startDiameter,
          system,
          elevationMm: spec0?.elevationMm ?? parsedLabel.elevationMm,
          elevationRef: spec0?.elevationRef ?? parsedLabel.elevationRef,
          rawLabel: '',
        },
        {
          shape: candEndShape ?? startShape,
          widthMm: candEndW,
          heightMm: candEndH,
          diameterMm: candEndD,
          system,
          elevationMm: spec1?.elevationMm ?? parsedLabel.endElevationMm,
          elevationRef: spec1?.elevationRef ?? parsedLabel.endElevationRef ?? parsedLabel.elevationRef,
          rawLabel: '',
        }
      );
      inferredCurveAlign = inf.reducerAlignment;
      if (inf.isOffset && inf.offsetDirection && inf.offsetDepthMm) {
        curveOffsetDir = inf.offsetDirection;
        curveOffsetDepth = inf.offsetDepthMm;
      }
    }
    const hasCurveOffset = Boolean(
      curveOffsetDir &&
        curveOffsetDepth !== undefined &&
        curveOffsetDepth >= 25
    );

    const fittings = classifyGeneralMeasurementFittings(
      item,
      pageWidthPx,
      pageHeightPx,
      calibration,
      displayUnit,
      language,
      dimUnit
    );
    const curveFittings: GeneralMeasureItemFittingsSummary = {
      ...fittings,
      elbowCount: isCurveElbow ? 1 : 0,
      reducerCount: isReducer ? 1 : 0,
      offsetUpCount: hasCurveOffset && curveOffsetDir !== 'DROP' ? 1 : 0,
      offsetDownCount: hasCurveOffset && curveOffsetDir === 'DROP' ? 1 : 0,
      hasAnyFitting: isCurveElbow || isReducer || hasCurveOffset,
    };

    const elevationMm = spec0?.elevationMm ?? parsedLabel.elevationMm;
    const cfm = spec0?.cfm ?? parsedLabel.cfm;

    const curveReducerAlign: DuctReducerAlignment | undefined = isReducer
      ? item.groupMeta?.reducerAlignment ??
        spec1?.reducerAlignment ??
        spec0?.reducerAlignment ??
        inferredCurveAlign ??
        (spec0 && spec1
          ? inferReducerAndLevelTransition(
              {
                shape: startShape,
                widthMm: startWidth,
                heightMm: startHeight,
                diameterMm: startDiameter,
                system,
                elevationMm: spec0.elevationMm,
                elevationRef: spec0.elevationRef,
                rawLabel: '',
              },
              {
                shape: candEndShape ?? startShape,
                widthMm: candEndW,
                heightMm: candEndH,
                diameterMm: candEndD,
                system,
                elevationMm: spec1.elevationMm,
                elevationRef: spec1.elevationRef,
                rawLabel: '',
              }
            ).reducerAlignment
          : 'MIDDLE')
      : undefined;

    const curveOffsetAngle =
      spec1?.offsetElbowAngleDeg ?? spec0?.offsetElbowAngleDeg ?? 45;
    const curveSlantLengthMeters =
      hasCurveOffset && curveOffsetDepth
        ? (curveOffsetDir === 'RISE' || curveOffsetDir === 'DROP')
          ? curveOffsetAngle >= 89.5
            ? lengthMeters + curveOffsetDepth / 1000
            : lengthMeters > 0
              ? Math.hypot(lengthMeters, curveOffsetDepth / 1000)
              : curveOffsetDepth / 1000 / Math.sin((Math.min(89, Math.max(5, curveOffsetAngle)) * Math.PI) / 180)
          : lengthMeters
        : undefined;
    const curveEffAreaSqM =
      !isFlex && (curveSlantLengthMeters ?? lengthMeters) > 0 && effPerimM > 0
        ? (curveSlantLengthMeters ?? lengthMeters) * effPerimM
        : giAreaSqM;
    const curveEffWeightKg =
      !isFlex && curveEffAreaSqM > 0 && gaugeLabel !== '—'
        ? computeGiWeightKg(curveEffAreaSqM, gaugeLabel)
        : weightKg;

    const seg: GeneralResolvedSegmentHvac = {
      segmentIndex: 0,
      shape: isReducer ? candEndShape ?? startShape : startShape,
      widthMm: isReducer ? candEndW : startWidth,
      heightMm: isReducer ? candEndH : startHeight,
      diameterMm: isReducer ? candEndD : startDiameter,
      ...(isReducer
        ? {
            startShape,
            startWidthMm: startWidth,
            startHeightMm: startHeight,
            startDiameterMm: startDiameter,
            reducerAlignment: curveReducerAlign,
          }
        : {}),
      sizeText,
      isReducer,
      isOffset: hasCurveOffset,
      ...(hasCurveOffset
        ? {
            offsetDirection: curveOffsetDir,
            offsetDepthMm: curveOffsetDepth,
            offsetElbowAngleDeg: Math.round(curveOffsetAngle),
            ...(curveSlantLengthMeters !== undefined
              ? { offsetSlantLengthMeters: curveSlantLengthMeters }
              : {}),
          }
        : {}),
      isElbowArc: isCurveElbow,
      elbowAngleDeg,
      elbowRadiusClMm,
      elbowHeelRadiusMm: elbowRadiusHeelMm,
      elbowHeelLengthMm: elbowHeelArcLengthMm,
      elevationMm,
      cfm,
      lengthMeters,
      surfaceAreaSqM: curveEffAreaSqM,
      gaugeLabel,
      weightKg: curveEffWeightKg,
      insulationSqM,
      fittingLabel: '',
      fittingInfo: '',
    };

    return {
      hasDuctSpecs,
      system,
      ...(groupName ? { groupName } : {}),
      shape: startShape,
      widthMm: startWidth,
      heightMm: startHeight,
      diameterMm: startDiameter,
      isReducer,
      ...(curveReducerAlign ? { reducerAlignment: curveReducerAlign } : {}),
      ...(isReducer
        ? {
            endShape: candEndShape ?? startShape,
            endWidthMm: candEndW,
            endHeightMm: candEndH,
            endDiameterMm: candEndD,
          }
        : {}),
      ...(fromSizeText ? { fromSizeText } : {}),
      ...(toSizeText ? { toSizeText } : {}),
      sizeText,
      ...(elevationMm !== undefined ? { elevationMm } : {}),
      ...(spec0?.elevationRef ?? parsedLabel.elevationRef
        ? { elevationRef: spec0?.elevationRef ?? parsedLabel.elevationRef }
        : {}),
      ...(cfm !== undefined ? { cfm } : {}),
      ...(parsedLabel.lps !== undefined ? { lps: parsedLabel.lps } : {}),
      lengthMeters,
      riserLengthMeters: hasCurveOffset && curveOffsetDepth ? curveOffsetDepth / 1000 : 0,
      gaugeLabel,
      giAreaSqM: curveEffAreaSqM,
      insulationSqM,
      weightKg: curveEffWeightKg,
      estimatedSheets:
        !isFlex && curveEffAreaSqM > 0 && sheetAreaSqM > 0
          ? Number(((curveEffAreaSqM * wasteMul) / sheetAreaSqM).toFixed(1))
          : estimatedSheets,
      isCurveElbow,
      elbowAngleDeg,
      elbowRadiusClMm,
      elbowRadiusHeelMm,
      elbowHeelArcLengthMm,
      ...(hasCurveOffset
        ? {
            offsetElbowAngleDeg: Math.round(curveOffsetAngle),
            ...(curveSlantLengthMeters !== undefined
              ? { offsetSlantLengthMeters: curveSlantLengthMeters }
              : {}),
          }
        : {}),
      fittings: curveFittings,
      segments: [seg],
    };
  }

  // Case 2: General DISTANCE polyline
  const segCount = Math.max(0, item.points.length - 1);
  if (segCount === 0) return null;

  const hasAnyStructuredSize = (item.segmentSpecs ?? []).some((s) =>
    Boolean((s.widthMm && s.widthMm > 0) || (s.heightMm && s.heightMm > 0) || (s.diameterMm && s.diameterMm > 0))
  );

  // Merge label-parsed specs into effective segmentSpecs when structured specs lack size
  const mergedSpecs: DuctSegmentSpec[] = [];
  for (let i = 0; i < segCount; i++) {
    const existing = specsByIdx.get(i);
    const hasOwnSize = Boolean(
      existing && (existing.widthMm || existing.heightMm || existing.diameterMm)
    );
    if (i === 0 && !hasOwnSize && !hasAnyStructuredSize && (parsedLabel.widthMm || parsedLabel.diameterMm)) {
      const singleLabelTransition =
        segCount === 1 &&
        parsedLabel.isReducer &&
        parsedLabel.elevationMm !== undefined &&
        parsedLabel.endElevationMm !== undefined
          ? inferReducerAndLevelTransition(
              {
                shape: parsedLabel.shape ?? 'RECTANGULAR',
                widthMm: parsedLabel.widthMm,
                heightMm: parsedLabel.heightMm,
                diameterMm: parsedLabel.diameterMm,
                system,
                elevationMm: parsedLabel.elevationMm,
                elevationRef: parsedLabel.elevationRef,
                rawLabel: '',
              },
              {
                shape: parsedLabel.endShape ?? parsedLabel.shape ?? 'RECTANGULAR',
                widthMm: parsedLabel.endWidthMm,
                heightMm: parsedLabel.endHeightMm,
                diameterMm: parsedLabel.endDiameterMm,
                system,
                elevationMm: parsedLabel.endElevationMm,
                elevationRef: parsedLabel.endElevationRef ?? parsedLabel.elevationRef,
                rawLabel: '',
              }
            )
          : undefined;
      mergedSpecs.push({
        ...(existing ?? {}),
        segmentIndex: i,
        ...(parsedLabel.shape ? { shape: parsedLabel.shape } : {}),
        ...(parsedLabel.widthMm ? { widthMm: parsedLabel.widthMm } : {}),
        ...(parsedLabel.heightMm ? { heightMm: parsedLabel.heightMm } : {}),
        ...(parsedLabel.diameterMm ? { diameterMm: parsedLabel.diameterMm } : {}),
        ...(existing?.elevationMm === undefined && parsedLabel.elevationMm !== undefined
          ? { elevationMm: parsedLabel.elevationMm }
          : {}),
        ...(existing?.elevationRef === undefined && parsedLabel.elevationRef !== undefined
          ? { elevationRef: parsedLabel.elevationRef }
          : {}),
        ...(existing?.cfm === undefined && parsedLabel.cfm !== undefined
          ? { cfm: parsedLabel.cfm }
          : {}),
        ...(singleLabelTransition && !existing?.reducerAlignment
          ? { reducerAlignment: singleLabelTransition.reducerAlignment }
          : {}),
        ...(singleLabelTransition?.isOffset &&
        !existing?.offsetDirection &&
        singleLabelTransition.offsetDirection &&
        singleLabelTransition.offsetDepthMm
          ? {
              offsetDirection: singleLabelTransition.offsetDirection,
              offsetDepthMm: singleLabelTransition.offsetDepthMm,
            }
          : {}),
      });
    } else if (
      i === segCount - 1 &&
      segCount >= 2 &&
      !hasOwnSize &&
      !hasAnyStructuredSize &&
      parsedLabel.isReducer &&
      (parsedLabel.endWidthMm || parsedLabel.endDiameterMm)
    ) {
      mergedSpecs.push({
        ...(existing ?? {}),
        segmentIndex: i,
        ...(parsedLabel.endShape ? { shape: parsedLabel.endShape } : {}),
        ...(parsedLabel.endWidthMm ? { widthMm: parsedLabel.endWidthMm } : {}),
        ...(parsedLabel.endHeightMm ? { heightMm: parsedLabel.endHeightMm } : {}),
        ...(parsedLabel.endDiameterMm ? { diameterMm: parsedLabel.endDiameterMm } : {}),
      });
    } else if (existing) {
      mergedSpecs.push(existing);
    }
  }

  const effectiveItem: Pick<
    MeasurementItem,
    'type' | 'points' | 'label' | 'curveMeta' | 'segmentCurves' | 'segmentSpecs' | 'groupMeta'
  > = {
    type: item.type,
    points: item.points,
    label: item.label,
    curveMeta: item.curveMeta,
    segmentCurves: item.segmentCurves,
    segmentSpecs: mergedSpecs.length > 0 ? mergedSpecs : item.segmentSpecs,
    groupMeta: item.groupMeta,
  };

  const fittings = classifyGeneralMeasurementFittings(
    effectiveItem,
    pageWidthPx,
    pageHeightPx,
    calibration,
    displayUnit,
    language,
    dimUnit
  );

  const polyM = computePolylineMetrics(
    item.points,
    pageWidthPx,
    pageHeightPx,
    calibration,
    'm',
    language,
    item.segmentCurves
  );
  const lengthMeters = polyM.calibrated ? polyM.totalValue : 0;

  const curvesByIdx = new Map<number, DuctSegmentCurve>();
  for (const c of item.segmentCurves ?? []) {
    curvesByIdx.set(c.segmentIndex, c);
  }
  const mergedSpecsByIdx = new Map<number, DuctSegmentSpec>();
  for (const s of mergedSpecs) {
    mergedSpecsByIdx.set(s.segmentIndex, s);
  }

  const resolvedSegs: GeneralResolvedSegmentHvac[] = [];
  let totalGiAreaSqM = 0;
  let totalWeightKg = 0;
  let totalInsulationSqM = 0;
  let maxSideOverall = 0;
  let riserLengthMeters = 0;
  let firstShape: 'RECTANGULAR' | 'ROUND' | 'FLEX' = parsedLabel.shape ?? 'RECTANGULAR';
  let firstW: number | undefined;
  let firstH: number | undefined;
  let firstD: number | undefined;
  let lastShape: 'RECTANGULAR' | 'ROUND' | 'FLEX' = firstShape;
  let lastW: number | undefined;
  let lastH: number | undefined;
  let lastD: number | undefined;

  for (let i = 0; i < segCount; i++) {
    const cls = fittings.segments[i];
    const spec = mergedSpecsByIdx.get(i);
    const curve = curvesByIdx.get(i);
    const p1 = item.points[i];
    const p2 = item.points[i + 1];

    let segLenM = 0;
    if (scaleMetersPerH !== null && p1 && p2) {
      if (curve?.kind === 'ELBOW_ARC' && curve.apex) {
        const arc = solveCircularArcFromThreePoints(p1, curve.apex, p2, aspect);
        segLenM = arc.arcLengthIso * scaleMetersPerH;
      } else {
        segLenM = isotropicDistance(p1, p2, aspect) * scaleMetersPerH;
      }
    }

    const segD = cls?.diameterMm;
    const segW = cls?.widthMm;
    const segH = cls?.heightMm;
    const segShape: 'RECTANGULAR' | 'ROUND' | 'FLEX' =
      spec?.shape ??
      (segD && !segW ? (system === 'FLEX' ? 'FLEX' : 'ROUND') : parsedLabel.shape ?? 'RECTANGULAR');

    const curveReducerSeg = Boolean(
      curve?.kind === 'REDUCER' && (curve.endWidthMm || curve.endDiameterMm)
    );
    const singleSegReducer = Boolean(
      segCount === 1 &&
        parsedLabel.isReducer &&
        !hasAnyStructuredSize &&
        (parsedLabel.endWidthMm || parsedLabel.endDiameterMm)
    );
    const segStartShape = spec?.shape ?? (segD && !segW ? (system === 'FLEX' ? 'FLEX' : 'ROUND') : parsedLabel.shape ?? 'RECTANGULAR');
    const segStartW = spec?.widthMm ?? cls?.widthMm;
    const segStartH = spec?.heightMm ?? cls?.heightMm;
    const segStartD = spec?.diameterMm ?? cls?.diameterMm;

    if (i === 0) {
      firstShape = curveReducerSeg ? segStartShape : segShape;
      firstW = curveReducerSeg ? segStartW : segW;
      firstH = curveReducerSeg ? segStartH : segH;
      firstD = curveReducerSeg ? segStartD : segD;
    }

    const isReducerSeg = cls?.fittingKind === 'REDUCER' || singleSegReducer || curveReducerSeg;
    const isOffsetSeg = Boolean(
      cls?.fittingKind === 'OFFSET_UP' ||
        cls?.fittingKind === 'OFFSET_DOWN' ||
        (cls?.offsetDirection && cls?.offsetDepthMm && cls.offsetDepthMm >= 25)
    );
    if (isOffsetSeg && cls?.offsetDepthMm) {
      riserLengthMeters += cls.offsetDepthMm / 1000;
    }

    const prevSeg = i > 0 ? resolvedSegs[i - 1] : undefined;
    const endShapeForSeg = curveReducerSeg
      ? curve?.endDiameterMm && !curve?.endWidthMm
        ? segStartShape === 'FLEX'
          ? 'FLEX'
          : 'ROUND'
        : curve?.endWidthMm
          ? 'RECTANGULAR'
          : segStartShape
      : singleSegReducer
        ? parsedLabel.endShape ?? segShape
        : segShape;
    const endWForSeg = curveReducerSeg ? curve?.endWidthMm : singleSegReducer ? parsedLabel.endWidthMm : segW;
    const endHForSeg = curveReducerSeg ? curve?.endHeightMm : singleSegReducer ? parsedLabel.endHeightMm : segH;
    const endDForSeg = curveReducerSeg ? curve?.endDiameterMm : singleSegReducer ? parsedLabel.endDiameterMm : segD;

    lastShape = endShapeForSeg;
    lastW = endWForSeg;
    lastH = endHForSeg;
    lastD = endDForSeg;

    const pEnd = calcDuctPerimeterMeters(endShapeForSeg, endWForSeg, endHForSeg, endDForSeg);
    const pStart = isReducerSeg
      ? curveReducerSeg
        ? calcDuctPerimeterMeters(segStartShape, segStartW, segStartH, segStartD)
        : singleSegReducer
          ? calcDuctPerimeterMeters(segShape, segW, segH, segD)
          : prevSeg
            ? calcDuctPerimeterMeters(prevSeg.shape, prevSeg.widthMm, prevSeg.heightMm, prevSeg.diameterMm)
            : pEnd
      : pEnd;
    const effPerim =
      isReducerSeg && pStart > 0 && pEnd > 0
        ? (pStart + pEnd) * 0.5
        : pEnd;

    const effCalcMaxStartSide = curveReducerSeg
      ? calcMaxSideMm(segStartShape, segStartW, segStartH, segStartD)
      : calcMaxSideMm(segShape, segW, segH, segD);

    const isFlex = segShape === 'FLEX' || system === 'FLEX';
    const segOffsetAngleDeg = cls?.offsetElbowAngleDeg ?? spec?.offsetElbowAngleDeg ?? curve?.offsetElbowAngleDeg ?? 45;
    const segSlantM =
      isOffsetSeg &&
      (cls?.offsetDirection === 'RISE' || cls?.offsetDirection === 'DROP') &&
      cls?.offsetDepthMm &&
      cls.offsetDepthMm >= 25 &&
      segLenM > 0
        ? segOffsetAngleDeg >= 89.5
          ? segLenM + cls.offsetDepthMm / 1000
          : Math.hypot(segLenM, cls.offsetDepthMm / 1000)
        : segLenM;
    const segArea = !isFlex && segSlantM > 0 && effPerim > 0 ? segSlantM * effPerim : 0;
    const segMaxSide = Math.max(
      effCalcMaxStartSide,
      calcMaxSideMm(endShapeForSeg, endWForSeg, endHForSeg, endDForSeg)
    );
    if (segMaxSide > maxSideOverall) maxSideOverall = segMaxSide;
    const segGauge = isFlex
      ? 'FLEX'
      : segMaxSide > 0
        ? getSmacnaGaugeLabel(segMaxSide, gaugeGuideline)
        : '—';
    const segWeight =
      !isFlex && segArea > 0 && segGauge !== '—'
        ? computeGiWeightKg(segArea, segGauge)
        : 0;
    const segIns =
      insEnabled && !isFlex && segSlantM > 0 && effPerim > 0
        ? computeDuctInsulationWrapAreaSqM(
            endShapeForSeg,
            endWForSeg,
            endHForSeg,
            endDForSeg,
            segSlantM,
            insThickMm
          )
        : 0;

    totalGiAreaSqM += segArea;
    totalWeightKg += segWeight;
    totalInsulationSqM += segIns;

    const effDisplayShape = curveReducerSeg || singleSegReducer ? endShapeForSeg : segShape;
    const segSizeText =
      formatDuctSizeTupleForUnit(effDisplayShape, endWForSeg, endHForSeg, endDForSeg, dimUnit) ||
      '—';
    const segReducerAlign = isReducerSeg
      ? cls?.reducerAlignment ??
        curve?.reducerAlignment ??
        spec?.reducerAlignment ??
        item.groupMeta?.reducerAlignment ??
        'MIDDLE'
      : undefined;

    resolvedSegs.push({
      segmentIndex: i,
      shape: effDisplayShape,
      widthMm: endWForSeg,
      heightMm: endHForSeg,
      diameterMm: endDForSeg,
      ...(isReducerSeg
        ? {
            startShape: curveReducerSeg ? segStartShape : singleSegReducer ? segShape : prevSeg?.shape,
            startWidthMm: curveReducerSeg ? segStartW : singleSegReducer ? segW : prevSeg?.widthMm,
            startHeightMm: curveReducerSeg ? segStartH : singleSegReducer ? segH : prevSeg?.heightMm,
            startDiameterMm: curveReducerSeg ? segStartD : singleSegReducer ? segD : prevSeg?.diameterMm,
            reducerAlignment: segReducerAlign,
          }
        : {}),
      sizeText: segSizeText,
      isReducer: isReducerSeg,
      isOffset: isOffsetSeg,
      offsetDirection: cls?.offsetDirection,
      offsetDepthMm: cls?.offsetDepthMm,
      ...(isOffsetSeg ? { offsetElbowAngleDeg: Math.round(segOffsetAngleDeg), offsetSlantLengthMeters: segSlantM } : {}),
      isElbowArc: curve?.kind === 'ELBOW_ARC' && Boolean(curve.apex),
      elbowAngleDeg: cls?.elbowAngleDeg,
      elbowHeelRadiusMm: cls?.elbowHeelRadiusMm,
      elbowHeelLengthMm: cls?.elbowHeelLengthMm,
      elevationMm: cls?.elevationMm,
      cfm: spec?.cfm ?? (i === 0 ? parsedLabel.cfm : undefined),
      lengthMeters: segLenM,
      surfaceAreaSqM: segArea,
      gaugeLabel: segGauge,
      weightKg: segWeight,
      insulationSqM: segIns,
      fittingLabel: cls?.fittingLabel ?? '',
      fittingInfo: cls?.fittingInfo ?? '',
    });
  }

  const singleSegReducerOverall =
    segCount === 1 &&
    parsedLabel.isReducer &&
    !hasAnyStructuredSize &&
    Boolean(parsedLabel.endWidthMm || parsedLabel.endDiameterMm);
  const endShape = singleSegReducerOverall
    ? parsedLabel.endShape ?? firstShape
    : lastShape;
  const endW = singleSegReducerOverall ? parsedLabel.endWidthMm : lastW;
  const endH = singleSegReducerOverall ? parsedLabel.endHeightMm : lastH;
  const endD = singleSegReducerOverall ? parsedLabel.endDiameterMm : lastD;

  const isReducer = Boolean(
    (endW || endD) &&
      (firstW || firstD) &&
      (endShape !== firstShape || endW !== firstW || endH !== firstH || endD !== firstD)
  );
  const overallReducerAlignment = isReducer
    ? item.groupMeta?.reducerAlignment ??
      resolvedSegs.find((s) => s.isReducer)?.reducerAlignment ??
      'MIDDLE'
    : undefined;

  const hasDuctSpecs = Boolean(firstW || firstD || endW || endD);
  const overallFlex = firstShape === 'FLEX' || system === 'FLEX';
  const gaugeLabel = overallFlex
    ? 'FLEX'
    : maxSideOverall > 0
      ? getSmacnaGaugeLabel(maxSideOverall, gaugeGuideline)
      : '—';
  const estimatedSheets =
    !overallFlex && totalGiAreaSqM > 0 && sheetAreaSqM > 0
      ? Number(((totalGiAreaSqM * wasteMul) / sheetAreaSqM).toFixed(1))
      : 0;

  const fromSizeText = formatDuctSizeTupleForUnit(firstShape, firstW, firstH, firstD, dimUnit);
  const toSizeText = isReducer
    ? formatDuctSizeTupleForUnit(endShape, endW, endH, endD, dimUnit)
    : undefined;
  const sizeText =
    isReducer && fromSizeText && toSizeText
      ? `${fromSizeText} → ${toSizeText}`
      : fromSizeText || '—';

  const elevationMm = resolvedSegs[0]?.elevationMm ?? parsedLabel.elevationMm;
  const cfm = resolvedSegs[0]?.cfm ?? parsedLabel.cfm;

  return {
    hasDuctSpecs,
    system,
    ...(groupName ? { groupName } : {}),
    shape: firstShape,
    widthMm: firstW,
    heightMm: firstH,
    diameterMm: firstD,
    isReducer,
    ...(overallReducerAlignment ? { reducerAlignment: overallReducerAlignment } : {}),
    ...(isReducer
      ? {
          endShape,
          endWidthMm: endW,
          endHeightMm: endH,
          endDiameterMm: endD,
        }
      : {}),
    ...(fromSizeText ? { fromSizeText } : {}),
    ...(toSizeText ? { toSizeText } : {}),
    sizeText,
    ...(elevationMm !== undefined ? { elevationMm } : {}),
    ...(mergedSpecsByIdx.get(0)?.elevationRef ?? parsedLabel.elevationRef
      ? { elevationRef: mergedSpecsByIdx.get(0)?.elevationRef ?? parsedLabel.elevationRef }
      : {}),
    ...(cfm !== undefined ? { cfm } : {}),
    ...(parsedLabel.lps !== undefined ? { lps: parsedLabel.lps } : {}),
    lengthMeters,
    riserLengthMeters,
    gaugeLabel,
    giAreaSqM: totalGiAreaSqM,
    insulationSqM: totalInsulationSqM,
    weightKg: totalWeightKg,
    estimatedSheets,
    isCurveElbow: false,
    fittings: singleSegReducerOverall
      ? { ...fittings, reducerCount: Math.max(1, fittings.reducerCount), hasAnyFitting: true }
      : fittings,
    segments: resolvedSegs,
  };
}

