import {
  AppLanguage,
  CadCurvePrimitive,
  CadLayerInfo,
  DuctElbowRadiusRef,
  DuctElevationRef,
  DuctRunMetadata,
  DuctSegmentCurve,
  DuctSegmentSpec,
  DuctVertexEvent,
  DuctVertexFittingType,
  HvacSystemCategory,
  MeasurementItem,
  MeasurementUnit,
  NormalizedPoint,
  PageCalibration,
  PdfVectorSegment,
  ProjectLayerRolesMap,
  SpatialIndexLike,
} from '../types/scalemeter';
import {
  getScaleFactorPerHeight,
  isotropicDistance,
  solveCircularArcFromThreePoints,
} from './geometry';
import {
  analyzeDuctDraftPath,
  buildSmartDuctMeasurementLabel,
  centerlineToHeelRadiusMm,
  computeElbowArcLengthMm,
  getEffectiveElbowWidthMm,
} from './smartDuctPathEngine';
import { resolveGeneralMeasurementHvacSummary } from './generalMeasureFittingEngine';
import { getNextDuctLineNumber } from './ductOrderGroups';
import { parseHvacCalloutTexts } from './hvacLeaderTagEngine';
import { sanitizeDuctSegmentsList } from './ductMainLineSegments';
import { DuctDimUnit } from './hvacFittingAutoNameInfo';
import { reconcileDuctRunTransitions } from './ductSnapAndReducer';

export type MeasurementToDuctLineMode = 'OUTER_EDGE' | 'CENTERLINE';
export type OuterEdgeSideChoice = 'AUTO' | 'LEFT' | 'RIGHT';

export type EdgeOffsetSideSource =
  | 'USER'
  | 'CAD_ARC'
  | 'CAD_WALL'
  | 'NEIGHBOR_CHAIN'
  | 'ARC_HEEL_DEFAULT'
  | 'GEOMETRY_DEFAULT';

export interface ResolvedEdgeOffsetSideInfo {
  sign: 1 | -1;
  source: EdgeOffsetSideSource;
  confidence: number;
  detectedWidthMm?: number;
}

export interface MeasurementDuctSpecBundle {
  system: HvacSystemCategory;
  shape: 'RECTANGULAR' | 'ROUND' | 'FLEX';
  widthMm?: number;
  heightMm?: number;
  diameterMm?: number;
  elevationMm?: number;
  elevationRef: DuctElevationRef;
  cfm?: number;
  mainLineName?: string;
  optionGroup?: string;
  segments: DuctSegmentSpec[];
  sourcePoints: NormalizedPoint[];
  sourceCurves: DuctSegmentCurve[];
  isFromOpenCurve: boolean;
}

export interface OffsetCenterlineGeometryResult {
  points: NormalizedPoint[];
  segmentCurves: DuctSegmentCurve[];
  elbowDetails: Array<{
    segmentIndex: number;
    angleDeg: number;
    arcRadiusMm?: number;
    heelRadiusMm?: number;
    throatRadiusMm?: number;
    arcLengthMm?: number;
    heelArcLengthMm?: number;
  }>;
}

export interface ConvertMeasurementToDuctOptions {
  calibration?: PageCalibration;
  pageWidthPx: number;
  pageHeightPx: number;
  language: AppLanguage;
  displayUnit: MeasurementUnit;
  dimUnit?: DuctDimUnit;
  lineMode?: MeasurementToDuctLineMode;
  sideChoice?: OuterEdgeSideChoice;
  defaultWidthMm?: number;
  defaultHeightMm?: number;
  defaultDiameterMm?: number;
  defaultShape?: 'RECTANGULAR' | 'ROUND' | 'FLEX';
  defaultSystem?: HvacSystemCategory;
  ductColor?: string;
  lineNumber?: number;
  elbowRadiusMode?: DuctElbowRadiusRef;
  vectorSegments?: PdfVectorSegment[];
  curvePrimitives?: CadCurvePrimitive[];
  layers?: readonly CadLayerInfo[];
  layerRoles?: ProjectLayerRolesMap;
  hiddenLayerIndices?: ReadonlySet<number>;
  spatialIndex?: SpatialIndexLike;
  overrideSign?: 1 | -1;
  overrideSideSource?: EdgeOffsetSideSource;
}

export interface ConvertedSingleMeasurementResult {
  item: MeasurementItem;
  effectiveSideSign: 1 | -1;
  sideSource: EdgeOffsetSideSource;
  resolvedWidthMm?: number;
  detectedCadWidthMm?: number;
}

export interface BatchConvertMeasurementsResult {
  measurements: MeasurementItem[];
  convertedIds: string[];
  convertedCount: number;
  skippedCount: number;
  detectedCadWidthsCount: number;
}

const DEFAULT_DUCT_COLOR = '#F59E0B';
const TWO_PI = Math.PI * 2;

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function getMmPerHeight(calibration?: PageCalibration): number | undefined {
  if (!calibration) return undefined;
  const f = getScaleFactorPerHeight(calibration, 'mm');
  return f !== null && Number.isFinite(f) && f > 0 ? f : undefined;
}

export function isEligibleMeasurementForDuctConversion(
  item: Pick<MeasurementItem, 'type' | 'points' | 'ductMeta' | 'clearanceMeta' | 'curveMeta'>
): boolean {
  if (item.ductMeta || item.clearanceMeta) return false;
  if (!item.points || item.points.length < 2) return false;
  if (item.type === 'DISTANCE') return true;
  if (item.type === 'CURVE' && !item.curveMeta?.closed) return true;
  return false;
}

/**
 * Extracts canonical outer `[p0, p2]` + `ELBOW_ARC` `segmentCurves` from an open `CURVE` measurement
 * (supporting both 3-point manual arcs and dense CAD sampled arc curves).
 */
export function buildArcElbowSourceFromOpenCurve(
  points: NormalizedPoint[],
  aspectRatio: number,
  mmPerHeight?: number,
  ductWidthMm?: number
): {
  sourcePoints: NormalizedPoint[];
  sourceCurves: DuctSegmentCurve[];
} {
  const aspect = Math.max(0.1, aspectRatio || 1);
  if (points.length < 2) {
    return { sourcePoints: points.map((p) => ({ ...p })), sourceCurves: [] };
  }
  const p0 = { ...points[0] };
  const pLast = { ...points[points.length - 1] };
  if (points.length === 2) {
    return { sourcePoints: [p0, pLast], sourceCurves: [] };
  }

  const rawMid =
    points.length === 3 ? points[1] : points[Math.floor(points.length / 2)];
  const arc = solveCircularArcFromThreePoints(p0, rawMid, pLast, aspect);
  if (arc.isCollinear || arc.radiusIso <= 1e-6) {
    return { sourcePoints: points.map((p) => ({ ...p })), sourceCurves: [] };
  }

  const apex = { ...arc.midPoint };
  const angleDeg = Math.max(5, Math.min(180, arc.sweepDeg));
  const rawRMm = mmPerHeight ? Math.round(arc.radiusIso * mmPerHeight) : undefined;
  const arcLengthMm = computeElbowArcLengthMm(rawRMm, angleDeg);
  const heelMm =
    rawRMm !== undefined && ductWidthMm && ductWidthMm > 0
      ? centerlineToHeelRadiusMm(rawRMm, ductWidthMm)
      : rawRMm;

  return {
    sourcePoints: [p0, pLast],
    sourceCurves: [
      {
        segmentIndex: 0,
        kind: 'ELBOW_ARC',
        apex,
        angleDeg,
        ...(rawRMm !== undefined ? { arcRadiusMm: rawRMm } : {}),
        ...(heelMm !== undefined ? { heelRadiusMm: heelMm } : {}),
        ...(arcLengthMm !== undefined ? { arcLengthMm } : {}),
        radiusSource: 'picked from drawing',
      },
    ],
  };
}

/**
 * Extracts resolved duct specs, sizes, elevation, airflow, group metadata, and normalized
 * polyline + elbow curves from a general `DISTANCE` or open `CURVE` measurement.
 */
export function extractMeasurementHvacSpecsForDuctConversion(
  item: MeasurementItem,
  options: {
    calibration?: PageCalibration;
    pageWidthPx: number;
    pageHeightPx: number;
    language: AppLanguage;
    displayUnit: MeasurementUnit;
    dimUnit?: DuctDimUnit;
    defaultWidthMm?: number;
    defaultHeightMm?: number;
    defaultDiameterMm?: number;
    defaultShape?: 'RECTANGULAR' | 'ROUND' | 'FLEX';
    defaultSystem?: HvacSystemCategory;
  }
): MeasurementDuctSpecBundle {
  const {
    calibration,
    pageWidthPx,
    pageHeightPx,
    language,
    displayUnit,
    dimUnit = 'mm',
    defaultWidthMm,
    defaultHeightMm,
    defaultDiameterMm,
    defaultShape,
    defaultSystem,
  } = options;

  const aspect = pageWidthPx / Math.max(1, pageHeightPx);
  const mmPerH = getMmPerHeight(calibration);

  const summary = resolveGeneralMeasurementHvacSummary(
    item,
    pageWidthPx,
    pageHeightPx,
    calibration,
    displayUnit,
    language,
    dimUnit
  );
  const parsedLabel = parseHvacCalloutTexts([
    item.label || '',
    item.groupMeta?.carriedSpec?.rawLabel || '',
  ]);
  const carried = item.groupMeta?.carriedSpec;

  const isFromOpenCurve = item.type === 'CURVE' && !item.curveMeta?.closed;

  const resolvedSystem: HvacSystemCategory =
    summary?.system && summary.system !== 'OTHER'
      ? summary.system
      : parsedLabel.system ??
        (carried?.system && carried.system !== 'OTHER' ? carried.system : undefined) ??
        defaultSystem ??
        'SUPPLY';

  let resolvedShape: 'RECTANGULAR' | 'ROUND' | 'FLEX' =
    summary?.shape ??
    parsedLabel.shape ??
    carried?.shape ??
    (resolvedSystem === 'FLEX' ? 'FLEX' : defaultShape ?? 'RECTANGULAR');

  const explicitCurveWidth =
    item.curveMeta?.ductWidthMm && item.curveMeta.ductWidthMm > 0
      ? Math.round(item.curveMeta.ductWidthMm)
      : undefined;

  let widthMm =
    summary?.widthMm ??
    parsedLabel.widthMm ??
    carried?.widthMm ??
    explicitCurveWidth;
  let heightMm =
    summary?.heightMm ?? parsedLabel.heightMm ?? carried?.heightMm;
  let diameterMm =
    summary?.diameterMm ?? parsedLabel.diameterMm ?? carried?.diameterMm;

  if (resolvedShape === 'ROUND' || resolvedShape === 'FLEX') {
    if (!diameterMm && widthMm) diameterMm = widthMm;
    if (!diameterMm && defaultDiameterMm && defaultDiameterMm > 0) {
      diameterMm = defaultDiameterMm;
    } else if (!diameterMm && defaultWidthMm && defaultWidthMm > 0) {
      diameterMm = defaultWidthMm;
    }
  } else {
    if (!widthMm && !diameterMm && defaultWidthMm && defaultWidthMm > 0) {
      widthMm = defaultWidthMm;
    }
    if (!heightMm && defaultHeightMm && defaultHeightMm > 0) {
      heightMm = defaultHeightMm;
    }
    if (!widthMm && diameterMm) {
      resolvedShape = 'ROUND';
    }
  }

  const elevationMm =
    summary?.elevationMm ?? parsedLabel.elevationMm ?? carried?.elevationMm;
  const elevationRef: DuctElevationRef =
    summary?.elevationRef ?? parsedLabel.elevationRef ?? carried?.elevationRef ?? 'CL';
  const cfm = summary?.cfm ?? parsedLabel.cfm ?? carried?.cfm;
  const optionGroup = item.groupMeta?.groupName?.trim() || undefined;
  const mainLineName = item.groupMeta
    ? `${item.groupMeta.groupName}${item.groupMeta.partCode ? ` ${item.groupMeta.partCode}` : ''}`.trim()
    : item.label?.trim() && !parsedLabel.widthMm && !parsedLabel.diameterMm
      ? item.label.trim()
      : undefined;

  let sourcePoints: NormalizedPoint[];
  let sourceCurves: DuctSegmentCurve[];

  if (isFromOpenCurve) {
    const curveW = getEffectiveElbowWidthMm({ shape: resolvedShape, widthMm, diameterMm });
    const arcSrc = buildArcElbowSourceFromOpenCurve(
      item.points,
      aspect,
      mmPerH,
      curveW
    );
    sourcePoints = arcSrc.sourcePoints;
    sourceCurves = arcSrc.sourceCurves;
  } else {
    sourcePoints = item.points.map((p) => ({ ...p }));
    sourceCurves = (item.segmentCurves ?? []).map((c) => ({
      ...c,
      ...(c.apex ? { apex: { ...c.apex } } : {}),
    }));
  }

  // Carry over segmentSpecs cleanly (including reducer alignment / end sizes / offset / elev / cfm)
  const segCount = Math.max(0, sourcePoints.length - 1);
  const rawSegs: DuctSegmentSpec[] = [];
  const existingByIdx = new Map<number, DuctSegmentSpec>();
  for (const s of item.segmentSpecs ?? []) {
    existingByIdx.set(s.segmentIndex, s);
  }
  for (let i = 0; i < segCount; i++) {
    const existing = existingByIdx.get(i);
    const sumSeg = summary?.segments?.[i];
    const hasCustom =
      existing ||
      (sumSeg &&
        (sumSeg.widthMm ||
          sumSeg.heightMm ||
          sumSeg.diameterMm ||
          sumSeg.elevationMm !== undefined ||
          sumSeg.cfm ||
          sumSeg.isReducer ||
          sumSeg.isOffset));
    if (hasCustom) {
      rawSegs.push({
        ...(existing ?? {}),
        segmentIndex: i,
        shape: existing?.shape ?? sumSeg?.shape ?? resolvedShape,
        ...(existing?.widthMm ?? sumSeg?.widthMm ?? (i === 0 ? widthMm : undefined)
          ? { widthMm: existing?.widthMm ?? sumSeg?.widthMm ?? (i === 0 ? widthMm : undefined) }
          : {}),
        ...(existing?.heightMm ?? sumSeg?.heightMm ?? (i === 0 ? heightMm : undefined)
          ? { heightMm: existing?.heightMm ?? sumSeg?.heightMm ?? (i === 0 ? heightMm : undefined) }
          : {}),
        ...(existing?.diameterMm ?? sumSeg?.diameterMm ?? (i === 0 ? diameterMm : undefined)
          ? {
              diameterMm:
                existing?.diameterMm ??
                sumSeg?.diameterMm ??
                (i === 0 ? diameterMm : undefined),
            }
          : {}),
        ...(existing?.elevationMm !== undefined || sumSeg?.elevationMm !== undefined
          ? { elevationMm: existing?.elevationMm ?? sumSeg?.elevationMm }
          : {}),
        ...(existing?.elevationRef ?? (i === 0 ? elevationRef : undefined)
          ? { elevationRef: existing?.elevationRef ?? (i === 0 ? elevationRef : undefined) }
          : {}),
        ...(existing?.cfm ?? sumSeg?.cfm
          ? { cfm: existing?.cfm ?? sumSeg?.cfm }
          : {}),
        ...(existing?.reducerAlignment ?? sumSeg?.reducerAlignment
          ? { reducerAlignment: existing?.reducerAlignment ?? sumSeg?.reducerAlignment }
          : {}),
        ...(existing?.offsetDirection ?? sumSeg?.offsetDirection
          ? { offsetDirection: existing?.offsetDirection ?? sumSeg?.offsetDirection }
          : {}),
        ...(existing?.offsetDepthMm ?? sumSeg?.offsetDepthMm
          ? { offsetDepthMm: existing?.offsetDepthMm ?? sumSeg?.offsetDepthMm }
          : {}),
        ...(existing?.offsetElbowAngleDeg ?? sumSeg?.offsetElbowAngleDeg
          ? { offsetElbowAngleDeg: existing?.offsetElbowAngleDeg ?? sumSeg?.offsetElbowAngleDeg }
          : {}),
      });
    }
  }

  // If this was a 1-seg transition tagged via groupMeta (e.g. fromSpec -> carriedSpec reducer),
  // make sure sourceCurves carries the REDUCER taper if not already present.
  if (
    !isFromOpenCurve &&
    segCount === 1 &&
    item.groupMeta?.transitionFromSpec &&
    !sourceCurves.some((c) => c.segmentIndex === 0)
  ) {
    const tr = item.groupMeta.transitionFromSpec;
    const isRed =
      (tr.widthMm && widthMm && tr.widthMm !== widthMm) ||
      (tr.heightMm && heightMm && tr.heightMm !== heightMm) ||
      (tr.diameterMm && diameterMm && tr.diameterMm !== diameterMm);
    if (isRed) {
      widthMm = tr.widthMm ?? widthMm;
      heightMm = tr.heightMm ?? heightMm;
      diameterMm = tr.diameterMm ?? diameterMm;
      resolvedShape = tr.shape ?? resolvedShape;
      sourceCurves.push({
        segmentIndex: 0,
        kind: 'REDUCER',
        endWidthMm: summary?.endWidthMm ?? carried?.widthMm,
        endHeightMm: summary?.endHeightMm ?? carried?.heightMm,
        endDiameterMm: summary?.endDiameterMm ?? carried?.diameterMm,
        reducerAlignment: item.groupMeta.reducerAlignment ?? 'MIDDLE',
      });
      if (rawSegs[0]) {
        rawSegs[0] = {
          ...rawSegs[0],
          shape: tr.shape ?? rawSegs[0].shape,
          widthMm: tr.widthMm ?? rawSegs[0].widthMm,
          heightMm: tr.heightMm ?? rawSegs[0].heightMm,
          diameterMm: tr.diameterMm ?? rawSegs[0].diameterMm,
        };
      }
    }
  }

  return {
    system: resolvedSystem,
    shape: resolvedShape,
    widthMm,
    heightMm,
    diameterMm,
    elevationMm,
    elevationRef,
    cfm,
    mainLineName,
    optionGroup,
    segments: sanitizeDuctSegmentsList(rawSegs, segCount),
    sourcePoints,
    sourceCurves,
    isFromOpenCurve,
  };
}

export function getSegmentWidthsForOffset(
  points: NormalizedPoint[],
  curves: DuctSegmentCurve[],
  specs: DuctSegmentSpec[],
  shape: 'RECTANGULAR' | 'ROUND' | 'FLEX',
  baseWidthMm?: number,
  baseDiameterMm?: number
): { startWidthsMm: number[]; endWidthsMm: number[]; hasAnyWidth: boolean } {
  const segCount = Math.max(0, points.length - 1);
  const startWidthsMm: number[] = [];
  const endWidthsMm: number[] = [];
  const specByIdx = new Map(specs.map((s) => [s.segmentIndex, s]));
  const curveByIdx = new Map(curves.map((c) => [c.segmentIndex, c]));
  const baseIsRound = shape === 'ROUND' || shape === 'FLEX';

  let currW = baseIsRound
    ? baseDiameterMm && baseDiameterMm > 0
      ? baseDiameterMm
      : baseWidthMm ?? 0
    : baseWidthMm && baseWidthMm > 0
      ? baseWidthMm
      : baseDiameterMm ?? 0;

  let hasAnyWidth = currW > 0;

  for (let i = 0; i < segCount; i++) {
    const spec = specByIdx.get(i);
    const curve = curveByIdx.get(i);
    const segShape = spec?.shape ?? shape;
    const segRound = segShape === 'ROUND' || segShape === 'FLEX';
    const explicitStartW = segRound
      ? spec?.diameterMm && spec.diameterMm > 0
        ? spec.diameterMm
        : spec?.widthMm && spec.widthMm > 0
          ? spec.widthMm
          : undefined
      : spec?.widthMm && spec.widthMm > 0
        ? spec.widthMm
        : spec?.diameterMm && spec.diameterMm > 0
          ? spec.diameterMm
          : undefined;

    const w1 = explicitStartW ?? currW;
    if (w1 > 0) hasAnyWidth = true;

    let w2 = w1;
    if (curve?.kind === 'REDUCER') {
      const endCand = segRound
        ? curve.endDiameterMm || curve.endWidthMm
        : curve.endWidthMm || curve.endDiameterMm;
      if (endCand && endCand > 0) {
        w2 = endCand;
      }
    }

    startWidthsMm.push(w1);
    endWidthsMm.push(w2);
    currW = w2 > 0 ? w2 : w1;
  }

  return { startWidthsMm, endWidthsMm, hasAnyWidth };
}

function roundSuggestedCadWidthMm(wMm: number): number {
  if (!Number.isFinite(wMm) || wMm <= 0) return 0;
  if (wMm >= 100) return Math.round(wMm / 25) * 25;
  return Math.round(wMm / 5) * 5;
}

/**
 * Probes CAD vector segments and concentric CAD arcs along the traced line/elbow to determine:
 * - Which side (`+1` vs `-1` isotropic normal) contains the opposite parallel wall / duct body
 * - Whether an elbow arc was traced on its Outer Heel (inward = toward center C) or Inner Throat (away from C)
 * - Optionally infers the duct width `detectedWidthMm` from CAD wall spacing!
 */
export function detectInwardOffsetSideFromCad(input: {
  sourcePoints: NormalizedPoint[];
  sourceCurves?: DuctSegmentCurve[];
  aspectRatio: number;
  mmPerHeight?: number;
  expectedWidthMm?: number;
  vectorSegments?: PdfVectorSegment[];
  curvePrimitives?: CadCurvePrimitive[];
  hiddenLayerIndices?: ReadonlySet<number>;
  spatialIndex?: SpatialIndexLike;
}): ResolvedEdgeOffsetSideInfo {
  const {
    sourcePoints,
    sourceCurves = [],
    aspectRatio,
    mmPerHeight,
    expectedWidthMm,
    vectorSegments = [],
    curvePrimitives = [],
    hiddenLayerIndices,
    spatialIndex,
  } = input;

  const aspect = Math.max(0.1, aspectRatio || 1);
  if (sourcePoints.length < 2) {
    return { sign: 1, source: 'GEOMETRY_DEFAULT', confidence: 0 };
  }

  let scorePos = 0;
  let scoreNeg = 0;
  const cadMatchedWidthsMm: number[] = [];
  let hasArcHeelMatch = false;

  const curveByIdx = new Map<number, DuctSegmentCurve>();
  for (const c of sourceCurves) curveByIdx.set(c.segmentIndex, c);

  const expectedIso =
    expectedWidthMm && expectedWidthMm > 0 && mmPerHeight && mmPerHeight > 0
      ? expectedWidthMm / mmPerHeight
      : undefined;
  const minW_Iso = expectedIso
    ? Math.max(0.0004, expectedIso * 0.62)
    : mmPerHeight && mmPerHeight > 0
      ? 80 / mmPerHeight
      : 0.0014;
  const maxW_Iso = expectedIso
    ? Math.min(0.28, expectedIso * 1.48)
    : mmPerHeight && mmPerHeight > 0
      ? 3200 / mmPerHeight
      : 0.11;

  // 1) Check any ELBOW_ARC segments against concentric CAD arcs
  for (let i = 0; i < sourcePoints.length - 1; i++) {
    const curve = curveByIdx.get(i);
    if (curve?.kind !== 'ELBOW_ARC' || !curve.apex) continue;
    const p1 = sourcePoints[i];
    const p2 = sourcePoints[i + 1];
    const arc = solveCircularArcFromThreePoints(p1, curve.apex, p2, aspect);
    if (arc.isCollinear || arc.radiusIso <= 1e-6) continue;

    // Recall: sweepSigned along p1 -> p2 implies inward toward center C aligns with sign = sgnSweep!
    const a1 = Math.atan2(p1.y - arc.centerNorm.y, (p1.x - arc.centerNorm.x) * aspect);
    const aMid = Math.atan2(
      curve.apex.y - arc.centerNorm.y,
      (curve.apex.x - arc.centerNorm.x) * aspect
    );
    const a3 = Math.atan2(p2.y - arc.centerNorm.y, (p2.x - arc.centerNorm.x) * aspect);
    const normA = (a: number) => ((a % TWO_PI) + TWO_PI) % TWO_PI;
    const ccwTot = normA(a3 - a1);
    const ccwMid = normA(aMid - a1);
    const sgnSweep: 1 | -1 = ccwMid <= ccwTot ? 1 : -1;
    // sign = +sgnSweep pushes toward center C (Outer Heel -> CL).
    // sign = -sgnSweep pushes away from C (Inner Throat -> CL).

    if (curvePrimitives.length > 0) {
      const centerTol = Math.max(0.0024, arc.radiusIso * 0.18);
      for (const cp of curvePrimitives) {
        if (cp.kind !== 'ARC') continue;
        if (hiddenLayerIndices && cp.layerIndex !== undefined && hiddenLayerIndices.has(cp.layerIndex)) {
          continue;
        }
        const cDist = isotropicDistance(arc.centerNorm, { x: cp.cx, y: cp.cy }, aspect);
        if (cDist > centerTol) continue;
        const cpR = (cp.rx * aspect + cp.ry) * 0.5;
        const dr = cpR - arc.radiusIso;
        const absDr = Math.abs(dr);
        if (absDr < minW_Iso || absDr > maxW_Iso) continue;
        // Inner partner exists (cpR < rTraced) -> traced is Outer Heel -> push toward center!
        const towardCenter = dr < 0;
        const voteSign = towardCenter ? sgnSweep : ((-sgnSweep) as 1 | -1);
        const weight = expectedIso
          ? Math.max(1, 5 - Math.abs(absDr - expectedIso) / Math.max(1e-4, expectedIso * 0.25))
          : 4;
        if (voteSign > 0) scorePos += weight;
        else scoreNeg += weight;
        hasArcHeelMatch = true;
        if (mmPerHeight) cadMatchedWidthsMm.push(absDr * mmPerHeight);
      }
    }

    // Check straight tangent walls near arc endpoints along inward/outward radial directions
    if (vectorSegments.length > 0) {
      for (const endPt of [p1, p2]) {
        const radOutX = (endPt.x - arc.centerNorm.x) * aspect;
        const radOutY = endPt.y - arc.centerNorm.y;
        const radLen = Math.hypot(radOutX, radOutY);
        if (radLen < 1e-6) continue;
        const rx = radOutX / radLen;
        const ry = radOutY / radLen;
        const tx = -ry;
        const ty = rx;
        const pxIso = endPt.x * aspect;
        const pyIso = endPt.y;

        const pool = spatialIndex
          ? spatialIndex.querySegmentsNear(endPt, (maxW_Iso + 0.02) / aspect, maxW_Iso + 0.02)
          : vectorSegments;
        for (const s of pool) {
          if (hiddenLayerIndices && s.layerIndex !== undefined && hiddenLayerIndices.has(s.layerIndex)) {
            continue;
          }
          const sx1 = s.p1.x * aspect;
          const sy1 = s.p1.y;
          const sx2 = s.p2.x * aspect;
          const sy2 = s.p2.y;
          const sLen = Math.hypot(sx2 - sx1, sy2 - sy1);
          if (sLen < 0.0015) continue;
          const ux = (sx2 - sx1) / sLen;
          const uy = (sy2 - sy1) / sLen;
          if (Math.abs(ux * tx + uy * ty) < 0.9) continue;
          const tProj = Math.max(0, Math.min(1, ((pxIso - sx1) * ux + (pyIso - sy1) * uy) / sLen));
          const cxIso = sx1 + (sx2 - sx1) * tProj;
          const cyIso = sy1 + (sy2 - sy1) * tProj;
          const alongErr = Math.abs((cxIso - pxIso) * tx + (cyIso - pyIso) * ty);
          if (alongErr > Math.max(0.014, arc.radiusIso * 0.45)) continue;
          const signedRadial = (cxIso - pxIso) * rx + (cyIso - pyIso) * ry;
          const absRad = Math.abs(signedRadial);
          if (absRad < minW_Iso || absRad > maxW_Iso) continue;
          // signedRadial < 0 means opposite tangent wall is inside toward center C
          const towardCenter = signedRadial < 0;
          if (towardCenter && absRad > arc.radiusIso * 0.98) continue;
          const voteSign = towardCenter ? sgnSweep : ((-sgnSweep) as 1 | -1);
          const weight = expectedIso
            ? Math.max(0.8, 3.5 - Math.abs(absRad - expectedIso) / Math.max(1e-4, expectedIso * 0.25))
            : 2.5;
          if (voteSign > 0) scorePos += weight;
          else scoreNeg += weight;
          hasArcHeelMatch = true;
          if (mmPerHeight) cadMatchedWidthsMm.push(absRad * mmPerHeight);
        }
      }
    }
  }

  // 2) Probe CAD parallel opposite walls along every straight segment
  if (vectorSegments.length > 0) {
    const queryRadiusIso = maxW_Iso + 0.025;
    for (let i = 0; i < sourcePoints.length - 1; i++) {
      const curve = curveByIdx.get(i);
      if (curve?.kind === 'ELBOW_ARC' && curve.apex) continue;
      const a = sourcePoints[i];
      const b = sourcePoints[i + 1];
      const ax = a.x * aspect;
      const ay = a.y;
      const bx = b.x * aspect;
      const by = b.y;
      const dx = bx - ax;
      const dy = by - ay;
      const segLen = Math.hypot(dx, dy);
      if (segLen < 1e-4) continue;
      const ux = dx / segLen;
      const uy = dy / segLen;
      // +1 normal is (-uy, ux)
      const nx = -uy;
      const ny = ux;

      for (const frac of [0.25, 0.5, 0.75]) {
        const probeNorm: NormalizedPoint = {
          x: a.x + (b.x - a.x) * frac,
          y: a.y + (b.y - a.y) * frac,
        };
        const px = probeNorm.x * aspect;
        const py = probeNorm.y;
        const pool = spatialIndex
          ? spatialIndex.querySegmentsNear(probeNorm, queryRadiusIso / aspect, queryRadiusIso)
          : vectorSegments;

        let bestPosW: number | null = null;
        let bestPosScore = 0;
        let bestNegW: number | null = null;
        let bestNegScore = 0;

        for (const s of pool) {
          if (hiddenLayerIndices && s.layerIndex !== undefined && hiddenLayerIndices.has(s.layerIndex)) {
            continue;
          }
          const sx1 = s.p1.x * aspect;
          const sy1 = s.p1.y;
          const sx2 = s.p2.x * aspect;
          const sy2 = s.p2.y;
          const sdx = sx2 - sx1;
          const sdy = sy2 - sy1;
          const sLen = Math.hypot(sdx, sdy);
          if (sLen < 0.0018) continue;
          const sux = sdx / sLen;
          const suy = sdy / sLen;
          const dotParallel = Math.abs(sux * ux + suy * uy);
          if (dotParallel < 0.93) continue;

          // Ensure the candidate segment overlaps along this probe position
          const along1 = (sx1 - px) * ux + (sy1 - py) * uy;
          const along2 = (sx2 - px) * ux + (sy2 - py) * uy;
          const minAlong = Math.min(along1, along2);
          const maxAlong = Math.max(along1, along2);
          if (minAlong > 0.004 || maxAlong < -0.004) continue;

          const signedPerp = (sx1 - px) * nx + (sy1 - py) * ny;
          const absPerp = Math.abs(signedPerp);
          if (absPerp < minW_Iso || absPerp > maxW_Iso) continue;

          const closenessBonus = expectedIso
            ? Math.max(0.2, 2.5 - Math.abs(absPerp - expectedIso) / Math.max(1e-4, expectedIso * 0.35))
            : Math.max(0.4, 2.0 - absPerp * 12);
          const lenFactor = Math.min(1.5, sLen / Math.max(0.005, segLen * 0.4));
          const voteW = closenessBonus * (0.6 + 0.4 * lenFactor);

          if (signedPerp > 0 && voteW > bestPosScore) {
            bestPosScore = voteW;
            bestPosW = absPerp;
          } else if (signedPerp < 0 && voteW > bestNegScore) {
            bestNegScore = voteW;
            bestNegW = absPerp;
          }
        }

        if (bestPosScore > 0) {
          scorePos += bestPosScore;
          if (bestPosW !== null && mmPerHeight && bestPosScore >= bestNegScore) {
            cadMatchedWidthsMm.push(bestPosW * mmPerHeight);
          }
        }
        if (bestNegScore > 0) {
          scoreNeg += bestNegScore;
          if (bestNegW !== null && mmPerHeight && bestNegScore > bestPosScore) {
            cadMatchedWidthsMm.push(bestNegW * mmPerHeight);
          }
        }
      }
    }
  }

  let detectedWidthMm: number | undefined;
  if (cadMatchedWidthsMm.length > 0) {
    const sorted = [...cadMatchedWidthsMm].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    const rounded = roundSuggestedCadWidthMm(median);
    if (rounded > 0) detectedWidthMm = rounded;
  }

  if (Math.abs(scorePos - scoreNeg) > 0.25) {
    return {
      sign: scorePos >= scoreNeg ? 1 : -1,
      source: hasArcHeelMatch ? 'CAD_ARC' : 'CAD_WALL',
      confidence: Math.abs(scorePos - scoreNeg),
      ...(detectedWidthMm ? { detectedWidthMm } : {}),
    };
  }

  // 3) Pure geometry fallback for ELBOW_ARC without CAD walls: default Outer Heel -> Centerline
  //    provided the traced arc radius is safely larger than W/2 (otherwise Throat -> Centerline).
  for (let i = 0; i < sourcePoints.length - 1; i++) {
    const curve = curveByIdx.get(i);
    if (curve?.kind !== 'ELBOW_ARC' || !curve.apex) continue;
    const p1 = sourcePoints[i];
    const p2 = sourcePoints[i + 1];
    const arc = solveCircularArcFromThreePoints(p1, curve.apex, p2, aspect);
    if (arc.isCollinear || arc.radiusIso <= 1e-6) continue;
    const a1 = Math.atan2(p1.y - arc.centerNorm.y, (p1.x - arc.centerNorm.x) * aspect);
    const aMid = Math.atan2(
      curve.apex.y - arc.centerNorm.y,
      (curve.apex.x - arc.centerNorm.x) * aspect
    );
    const a3 = Math.atan2(p2.y - arc.centerNorm.y, (p2.x - arc.centerNorm.x) * aspect);
    const normA = (a: number) => ((a % TWO_PI) + TWO_PI) % TWO_PI;
    const sgnSweep: 1 | -1 = normA(aMid - a1) <= normA(a3 - a1) ? 1 : -1;
    const wIso = expectedIso ?? 0;
    const towardCenter = wIso > 0 ? arc.radiusIso > wIso * 0.58 : true;
    const sign: 1 | -1 = towardCenter ? sgnSweep : ((-sgnSweep) as 1 | -1);
    return {
      sign,
      source: 'ARC_HEEL_DEFAULT',
      confidence: 0.6,
      ...(detectedWidthMm ? { detectedWidthMm } : {}),
    };
  }

  // 4) Polyline bending heuristic (concave inside for L-bends when no CAD walls exist)
  if (sourcePoints.length >= 3) {
    let crossSum = 0;
    for (let i = 1; i < sourcePoints.length - 1; i++) {
      const p0 = sourcePoints[i - 1];
      const p1 = sourcePoints[i];
      const p2 = sourcePoints[i + 1];
      const v1x = (p1.x - p0.x) * aspect;
      const v1y = p1.y - p0.y;
      const v2x = (p2.x - p1.x) * aspect;
      const v2y = p2.y - p1.y;
      crossSum += v1x * v2y - v1y * v2x;
    }
    if (Math.abs(crossSum) > 1e-6) {
      // Note: normal (+1) is (-vy, vx). Dot with next direction v2 = -v1y*v2x + v1x*v2y = cross(v1, v2).
      // So cross(v1, v2) > 0 bends toward +1 normal (concave inside = +1, outer heel corner turns toward +1)!
      return {
        sign: crossSum >= 0 ? 1 : -1,
        source: 'GEOMETRY_DEFAULT',
        confidence: 0.25,
        ...(detectedWidthMm ? { detectedWidthMm } : {}),
      };
    }
  }

  return {
    sign: 1,
    source: 'GEOMETRY_DEFAULT',
    confidence: 0,
    ...(detectedWidthMm ? { detectedWidthMm } : {}),
  };
}

/**
 * Shifts a polyline (including `ELBOW_ARC` concentric curves and tapered `REDUCER` segments)
 * perpendicular by `W_i / 2` along `side` (`+1` or `-1` isotropic normal) from its traced
 * outer wall line onto the true Duct Centerline.
 */
export function offsetPolylineFromEdgeToCenterline(input: {
  sourcePoints: NormalizedPoint[];
  sourceCurves?: DuctSegmentCurve[];
  startWidthsMm: number[];
  endWidthsMm?: number[];
  side: 1 | -1;
  aspectRatio: number;
  mmPerHeight?: number;
  lineMode?: MeasurementToDuctLineMode;
}): OffsetCenterlineGeometryResult {
  const {
    sourcePoints,
    sourceCurves = [],
    startWidthsMm,
    endWidthsMm,
    side,
    aspectRatio,
    mmPerHeight,
    lineMode = 'OUTER_EDGE',
  } = input;

  const aspect = Math.max(0.1, aspectRatio || 1);
  const segCount = Math.max(0, sourcePoints.length - 1);
  if (segCount === 0) {
    return {
      points: sourcePoints.map((p) => ({ ...p })),
      segmentCurves: [],
      elbowDetails: [],
    };
  }

  const curveByIdx = new Map<number, DuctSegmentCurve>();
  for (const c of sourceCurves) curveByIdx.set(c.segmentIndex, c);

  if (lineMode === 'CENTERLINE' || !mmPerHeight || mmPerHeight <= 0) {
    const outCurves: DuctSegmentCurve[] = [];
    const elbowDetails: OffsetCenterlineGeometryResult['elbowDetails'] = [];
    for (const c of sourceCurves) {
      if (c.kind === 'ELBOW_ARC' && c.apex && c.segmentIndex >= 0 && c.segmentIndex < segCount) {
        const p1 = sourcePoints[c.segmentIndex];
        const p2 = sourcePoints[c.segmentIndex + 1];
        const arc = solveCircularArcFromThreePoints(p1, c.apex, p2, aspect);
        const wMm = startWidthsMm[c.segmentIndex] || undefined;
        const rClMm =
          !arc.isCollinear && mmPerHeight
            ? Math.round(arc.radiusIso * mmPerHeight)
            : c.arcRadiusMm;
        const angleDeg = !arc.isCollinear ? Math.max(5, Math.min(180, arc.sweepDeg)) : c.angleDeg ?? 90;
        const heelMm =
          rClMm !== undefined && wMm && wMm > 0
            ? centerlineToHeelRadiusMm(rClMm, wMm)
            : c.heelRadiusMm ?? rClMm;
        const throatMm =
          rClMm !== undefined && wMm && wMm > 0
            ? Math.max(10, Math.round(rClMm - wMm * 0.5))
            : c.throatRadiusMm;
        const arcLenMm = computeElbowArcLengthMm(rClMm, angleDeg);
        const heelArcLenMm = computeElbowArcLengthMm(heelMm, angleDeg);
        outCurves.push({
          ...c,
          apex: { ...c.apex },
          angleDeg,
          ...(rClMm !== undefined ? { arcRadiusMm: rClMm } : {}),
          ...(heelMm !== undefined ? { heelRadiusMm: heelMm } : {}),
          ...(throatMm !== undefined ? { throatRadiusMm: throatMm } : {}),
          ...(arcLenMm !== undefined ? { arcLengthMm: arcLenMm } : {}),
          ...(heelArcLenMm !== undefined ? { heelArcLengthMm: heelArcLenMm } : {}),
        });
        elbowDetails.push({
          segmentIndex: c.segmentIndex,
          angleDeg,
          arcRadiusMm: rClMm,
          heelRadiusMm: heelMm,
          throatRadiusMm: throatMm,
          arcLengthMm: arcLenMm,
          heelArcLengthMm: heelArcLenMm,
        });
      } else {
        outCurves.push({ ...c, ...(c.apex ? { apex: { ...c.apex } } : {}) });
      }
    }
    return {
      points: sourcePoints.map((p) => ({ ...p })),
      segmentCurves: outCurves,
      elbowDetails,
    };
  }

  interface ShiftedSegGeom {
    kind: 'STRAIGHT' | 'ELBOW_ARC';
    startPtIso: { x: number; y: number };
    endPtIso: { x: number; y: number };
    dirIso: { x: number; y: number };
    d1Iso: number;
    d2Iso: number;
    shiftedCurve?: DuctSegmentCurve;
    elbowDetail?: OffsetCenterlineGeometryResult['elbowDetails'][number];
  }

  const shiftedSegs: ShiftedSegGeom[] = [];

  for (let i = 0; i < segCount; i++) {
    const p1 = sourcePoints[i];
    const p2 = sourcePoints[i + 1];
    const w1Mm = Math.max(0, startWidthsMm[i] ?? 0);
    const w2Mm = Math.max(0, endWidthsMm?.[i] ?? w1Mm);
    const d1Iso = (w1Mm * 0.5) / mmPerHeight;
    const d2Iso = (w2Mm * 0.5) / mmPerHeight;
    const curve = curveByIdx.get(i);

    if (curve?.kind === 'ELBOW_ARC' && curve.apex && (d1Iso > 0 || d2Iso > 0)) {
      const arc = solveCircularArcFromThreePoints(p1, curve.apex, p2, aspect);
      if (!arc.isCollinear && arc.radiusIso > 1e-6) {
        const cx = arc.centerNorm.x * aspect;
        const cy = arc.centerNorm.y;
        const x1 = p1.x * aspect;
        const y1 = p1.y;
        const xMid = curve.apex.x * aspect;
        const yMid = curve.apex.y;
        const x2 = p2.x * aspect;
        const y2 = p2.y;

        const normA = (a: number) => ((a % TWO_PI) + TWO_PI) % TWO_PI;
        const a1 = Math.atan2(y1 - cy, x1 - cx);
        const aMid = Math.atan2(yMid - cy, xMid - cx);
        const a3 = Math.atan2(y2 - cy, x2 - cx);
        const sgnSweep: 1 | -1 = normA(aMid - a1) <= normA(a3 - a1) ? 1 : -1;
        const dMidIso = (d1Iso + d2Iso) * 0.5;
        const towardCenter = side * sgnSweep > 0;
        const minSafeRIso = Math.max(0.00025, arc.radiusIso * 0.08);
        const rClIso = towardCenter
          ? Math.max(minSafeRIso, arc.radiusIso - dMidIso)
          : arc.radiusIso + dMidIso;
        const ratio = rClIso / arc.radiusIso;

        const clStartIso = {
          x: cx + (x1 - cx) * ratio,
          y: cy + (y1 - cy) * ratio,
        };
        const clEndIso = {
          x: cx + (x2 - cx) * ratio,
          y: cy + (y2 - cy) * ratio,
        };
        const clApexNorm: NormalizedPoint = {
          x: clamp01((cx + (xMid - cx) * ratio) / aspect),
          y: clamp01(cy + (yMid - cy) * ratio),
        };

        const dxC = clEndIso.x - clStartIso.x;
        const dyC = clEndIso.y - clStartIso.y;
        const lenC = Math.hypot(dxC, dyC) || 1;
        const angleDeg = Math.max(5, Math.min(180, arc.sweepDeg));
        const rTracedMm = Math.round(arc.radiusIso * mmPerHeight);
        const rClMm = Math.max(10, Math.round(rClIso * mmPerHeight));
        const avgWMm = (w1Mm + w2Mm) * 0.5;
        const heelRadiusMm = towardCenter
          ? rTracedMm
          : Math.round(rClMm + avgWMm * 0.5);
        const throatRadiusMm = towardCenter
          ? Math.max(10, Math.round(rTracedMm - avgWMm))
          : rTracedMm;
        const arcLengthMm = computeElbowArcLengthMm(rClMm, angleDeg);
        const heelArcLengthMm = computeElbowArcLengthMm(heelRadiusMm, angleDeg);

        const shiftedCurve: DuctSegmentCurve = {
          ...curve,
          segmentIndex: i,
          kind: 'ELBOW_ARC',
          apex: clApexNorm,
          angleDeg,
          arcRadiusMm: rClMm,
          heelRadiusMm,
          throatRadiusMm,
          ...(arcLengthMm !== undefined ? { arcLengthMm } : {}),
          ...(heelArcLengthMm !== undefined ? { heelArcLengthMm } : {}),
          radiusSource: curve.radiusSource ?? 'picked from drawing',
        };
        const elbowDetail = {
          segmentIndex: i,
          angleDeg,
          arcRadiusMm: rClMm,
          heelRadiusMm,
          throatRadiusMm,
          arcLengthMm,
          heelArcLengthMm,
        };

        shiftedSegs.push({
          kind: 'ELBOW_ARC',
          startPtIso: clStartIso,
          endPtIso: clEndIso,
          dirIso: { x: dxC / lenC, y: dyC / lenC },
          d1Iso,
          d2Iso,
          shiftedCurve,
          elbowDetail,
        });
        continue;
      }
    }

    const x1 = p1.x * aspect;
    const y1 = p1.y;
    const x2 = p2.x * aspect;
    const y2 = p2.y;
    const dx = x2 - x1;
    const dy = y2 - y1;
    const segLen = Math.hypot(dx, dy);
    if (segLen < 1e-7) {
      shiftedSegs.push({
        kind: 'STRAIGHT',
        startPtIso: { x: x1, y: y1 },
        endPtIso: { x: x2, y: y2 },
        dirIso: { x: 1, y: 0 },
        d1Iso,
        d2Iso,
        ...(curve ? { shiftedCurve: { ...curve } } : {}),
      });
      continue;
    }

    const ux = dx / segLen;
    const uy = dy / segLen;
    const nx = side * -uy;
    const ny = side * ux;
    const startPtIso = { x: x1 + nx * d1Iso, y: y1 + ny * d1Iso };
    const endPtIso = { x: x2 + nx * d2Iso, y: y2 + ny * d2Iso };
    const sdx = endPtIso.x - startPtIso.x;
    const sdy = endPtIso.y - startPtIso.y;
    const sLen = Math.hypot(sdx, sdy) || 1;

    shiftedSegs.push({
      kind: 'STRAIGHT',
      startPtIso,
      endPtIso,
      dirIso: { x: sdx / sLen, y: sdy / sLen },
      d1Iso,
      d2Iso,
      ...(curve ? { shiftedCurve: { ...curve, segmentIndex: i } } : {}),
    });
  }

  // Reconstruct continuous centerline vertices across junctions
  const outPoints: NormalizedPoint[] = [];
  const toNorm = (v: { x: number; y: number }): NormalizedPoint => ({
    x: clamp01(v.x / aspect),
    y: clamp01(v.y),
  });

  // Vertex 0
  outPoints.push(toNorm(shiftedSegs[0].startPtIso));

  // Interior vertices 1 .. segCount - 1
  for (let i = 1; i < segCount; i++) {
    const prev = shiftedSegs[i - 1];
    const curr = shiftedSegs[i];
    const origCornerIso = { x: sourcePoints[i].x * aspect, y: sourcePoints[i].y };

    if (prev.kind === 'ELBOW_ARC' && curr.kind === 'STRAIGHT') {
      outPoints.push(toNorm(prev.endPtIso));
      continue;
    }
    if (curr.kind === 'ELBOW_ARC' && prev.kind === 'STRAIGHT') {
      outPoints.push(toNorm(curr.startPtIso));
      continue;
    }
    if (prev.kind === 'ELBOW_ARC' && curr.kind === 'ELBOW_ARC') {
      outPoints.push(
        toNorm({
          x: (prev.endPtIso.x + curr.startPtIso.x) * 0.5,
          y: (prev.endPtIso.y + curr.startPtIso.y) * 0.5,
        })
      );
      continue;
    }

    // Both segments are straight/reducer: intersect their offset lines
    const d1 = prev.dirIso;
    const d2 = curr.dirIso;
    const denom = d1.x * d2.y - d1.y * d2.x;
    const maxOffset = Math.max(prev.d2Iso, curr.d1Iso, 0.0005);

    if (Math.abs(denom) > 1e-3) {
      const rx = curr.startPtIso.x - prev.endPtIso.x;
      const ry = curr.startPtIso.y - prev.endPtIso.y;
      const t = (rx * d2.y - ry * d2.x) / denom;
      const ix = prev.endPtIso.x + d1.x * t;
      const iy = prev.endPtIso.y + d1.y * t;
      const cornerDist = Math.hypot(ix - origCornerIso.x, iy - origCornerIso.y);
      if (Number.isFinite(cornerDist) && cornerDist <= maxOffset * 3.4) {
        outPoints.push(toNorm({ x: ix, y: iy }));
        continue;
      }
      // Sharp acute miter clamp
      const mx = ix - origCornerIso.x;
      const my = iy - origCornerIso.y;
      const mLen = Math.hypot(mx, my) || 1;
      const clampedDist = maxOffset * 3.0;
      outPoints.push(
        toNorm({
          x: origCornerIso.x + (mx / mLen) * clampedDist,
          y: origCornerIso.y + (my / mLen) * clampedDist,
        })
      );
      continue;
    }

    // Near-collinear junction
    outPoints.push(
      toNorm({
        x: (prev.endPtIso.x + curr.startPtIso.x) * 0.5,
        y: (prev.endPtIso.y + curr.startPtIso.y) * 0.5,
      })
    );
  }

  // Last vertex
  outPoints.push(toNorm(shiftedSegs[segCount - 1].endPtIso));

  const outCurves: DuctSegmentCurve[] = [];
  const elbowDetails: OffsetCenterlineGeometryResult['elbowDetails'] = [];

  for (let i = 0; i < shiftedSegs.length; i++) {
    const sg = shiftedSegs[i];
    if (sg.shiftedCurve) {
      outCurves.push(sg.shiftedCurve);
    }
    if (sg.elbowDetail) {
      elbowDetails.push(sg.elbowDetail);
    }
  }

  return {
    points: outPoints,
    segmentCurves: outCurves,
    elbowDetails,
  };
}

/**
 * Resolves vertex events (including shifted `ELBOW_ARC`, miter elbows `ELBOW_90`/`45`, `REDUCER`, `OFFSET`)
 * for a converted centerline polyline + `segmentCurves`.
 */
function buildConvertedRunVertexEvents(input: {
  points: NormalizedPoint[];
  segmentCurves: DuctSegmentCurve[];
  segments: DuctSegmentSpec[];
  shape: 'RECTANGULAR' | 'ROUND' | 'FLEX';
  widthMm?: number;
  heightMm?: number;
  diameterMm?: number;
  system: HvacSystemCategory;
  calibration?: PageCalibration;
  displayUnit: MeasurementUnit;
  aspectRatio: number;
  vectorSegments?: PdfVectorSegment[];
  curvePrimitives?: CadCurvePrimitive[];
  layers?: readonly CadLayerInfo[];
  hiddenLayerIndices?: ReadonlySet<number>;
  spatialIndex?: SpatialIndexLike;
  elbowDetails: OffsetCenterlineGeometryResult['elbowDetails'];
}): DuctVertexEvent[] {
  const {
    points,
    segmentCurves,
    segments,
    shape,
    widthMm,
    heightMm,
    diameterMm,
    system,
    calibration,
    displayUnit,
    aspectRatio,
    vectorSegments = [],
    curvePrimitives = [],
    layers = [],
    hiddenLayerIndices,
    spatialIndex,
    elbowDetails,
  } = input;

  const manualEvents: DuctVertexEvent[] = elbowDetails.map((el) => ({
    vertexIndex: el.segmentIndex + 1 < points.length ? el.segmentIndex + 1 : el.segmentIndex,
    segmentIndex: el.segmentIndex,
    fittingType: 'ELBOW_ARC' as DuctVertexFittingType,
    angleDeg: el.angleDeg,
    ...(el.arcRadiusMm !== undefined ? { arcRadiusMm: el.arcRadiusMm } : {}),
    ...(el.heelRadiusMm !== undefined ? { heelRadiusMm: el.heelRadiusMm } : {}),
    ...(el.throatRadiusMm !== undefined ? { throatRadiusMm: el.throatRadiusMm } : {}),
    ...(el.arcLengthMm !== undefined ? { arcLengthMm: el.arcLengthMm } : {}),
    ...(el.heelArcLengthMm !== undefined ? { heelArcLengthMm: el.heelArcLengthMm } : {}),
    radiusSource: 'picked from drawing' as const,
    detectedFromCad: false,
  }));

  // Also add REDUCER / OFFSET segment events if present on segments/curves
  const curveByIdx = new Map(segmentCurves.map((c) => [c.segmentIndex, c]));
  for (const seg of segments) {
    const c = curveByIdx.get(seg.segmentIndex);
    const evVertex = seg.segmentIndex + 1 < points.length ? seg.segmentIndex + 1 : seg.segmentIndex;
    if (c?.kind === 'REDUCER') {
      manualEvents.push({
        vertexIndex: evVertex,
        segmentIndex: seg.segmentIndex,
        fittingType: 'REDUCER',
        ...(c.endWidthMm ? { endWidthMm: c.endWidthMm } : {}),
        ...(c.endHeightMm ? { endHeightMm: c.endHeightMm } : {}),
        ...(c.endDiameterMm ? { endDiameterMm: c.endDiameterMm } : {}),
        ...(c.reducerAlignment ? { reducerAlignment: c.reducerAlignment } : {}),
        detectedFromCad: false,
      });
    } else if (
      seg.offsetDepthMm &&
      seg.offsetDirection &&
      !manualEvents.some((m) => m.vertexIndex === evVertex && m.fittingType === 'ELBOW_ARC')
    ) {
      manualEvents.push({
        vertexIndex: evVertex,
        segmentIndex: seg.segmentIndex,
        fittingType: 'OFFSET',
        offsetDepthMm: seg.offsetDepthMm,
        offsetDirection: seg.offsetDirection,
        ...(seg.offsetElbowAngleDeg ? { angleDeg: seg.offsetElbowAngleDeg } : {}),
        detectedFromCad: false,
      });
    }
  }

  const analysis = analyzeDuctDraftPath({
    points,
    segments: vectorSegments,
    curvePrimitives,
    layers,
    hiddenLayerIndices,
    spatialIndex,
    calibration,
    displayUnit,
    aspectRatio,
    segmentCurves,
    manualEvents,
    manualMeta: {
      shape,
      widthMm,
      heightMm,
      diameterMm,
      system,
      segments,
    },
  });

  const merged = new Map<number, DuctVertexEvent>();
  for (const ev of analysis.autoEvents) {
    if (ev.fittingType !== 'NONE') merged.set(ev.vertexIndex, ev);
  }
  for (const ev of manualEvents) {
    merged.set(ev.vertexIndex, ev);
  }

  return Array.from(merged.values()).sort((a, b) => a.vertexIndex - b.vertexIndex);
}

/**
 * Converts a single general measurement (`DISTANCE` or open `CURVE`) into a full Duct Tool item,
 * shifting outer-edge traces (both straight segments AND elbow arcs) inward by `W / 2` to centerline.
 */
export function convertSingleMeasurementToDuct(
  item: MeasurementItem,
  options: ConvertMeasurementToDuctOptions
): ConvertedSingleMeasurementResult | null {
  if (!isEligibleMeasurementForDuctConversion(item)) return null;

  const {
    calibration,
    pageWidthPx,
    pageHeightPx,
    language,
    displayUnit,
    dimUnit = 'mm',
    lineMode = 'OUTER_EDGE',
    sideChoice = 'AUTO',
    defaultWidthMm,
    defaultHeightMm,
    defaultDiameterMm,
    defaultShape,
    defaultSystem,
    ductColor = DEFAULT_DUCT_COLOR,
    lineNumber = 1,
    elbowRadiusMode = 'CENTERLINE',
    vectorSegments = [],
    curvePrimitives = [],
    layers = [],
    hiddenLayerIndices,
    spatialIndex,
    overrideSign,
    overrideSideSource,
  } = options;

  const aspect = pageWidthPx / Math.max(1, pageHeightPx);
  const mmPerH = getMmPerHeight(calibration);

  const bundle = extractMeasurementHvacSpecsForDuctConversion(item, {
    calibration,
    pageWidthPx,
    pageHeightPx,
    language,
    displayUnit,
    dimUnit,
    defaultWidthMm,
    defaultHeightMm,
    defaultDiameterMm,
    defaultShape,
    defaultSystem,
  });

  const explicitWidth = getEffectiveElbowWidthMm({
    shape: bundle.shape,
    widthMm: bundle.widthMm,
    diameterMm: bundle.diameterMm,
  });

  const sideDetection = detectInwardOffsetSideFromCad({
    sourcePoints: bundle.sourcePoints,
    sourceCurves: bundle.sourceCurves,
    aspectRatio: aspect,
    mmPerHeight: mmPerH,
    expectedWidthMm: explicitWidth,
    vectorSegments,
    curvePrimitives,
    hiddenLayerIndices,
    spatialIndex,
  });

  const resolvedWidthMm = explicitWidth ?? sideDetection.detectedWidthMm;
  const finalWidthMm =
    bundle.shape === 'ROUND' || bundle.shape === 'FLEX'
      ? bundle.widthMm
      : bundle.widthMm ?? sideDetection.detectedWidthMm;
  const finalDiameterMm =
    bundle.shape === 'ROUND' || bundle.shape === 'FLEX'
      ? bundle.diameterMm ?? sideDetection.detectedWidthMm
      : bundle.diameterMm;

  const chosenSign: 1 | -1 =
    overrideSign !== undefined
      ? overrideSign
      : sideChoice === 'LEFT'
        ? 1
        : sideChoice === 'RIGHT'
          ? -1
          : sideDetection.sign;
  const chosenSource: EdgeOffsetSideSource =
    overrideSideSource !== undefined
      ? overrideSideSource
      : sideChoice === 'AUTO'
        ? sideDetection.source
        : 'USER';

  const widths = getSegmentWidthsForOffset(
    bundle.sourcePoints,
    bundle.sourceCurves,
    bundle.segments,
    bundle.shape,
    finalWidthMm,
    finalDiameterMm
  );

  const offsetGeo = offsetPolylineFromEdgeToCenterline({
    sourcePoints: bundle.sourcePoints,
    sourceCurves: bundle.sourceCurves,
    startWidthsMm: widths.startWidthsMm,
    endWidthsMm: widths.endWidthsMm,
    side: chosenSign,
    aspectRatio: aspect,
    mmPerHeight: mmPerH,
    lineMode,
  });

  const events = buildConvertedRunVertexEvents({
    points: offsetGeo.points,
    segmentCurves: offsetGeo.segmentCurves,
    segments: bundle.segments,
    shape: bundle.shape,
    widthMm: finalWidthMm,
    heightMm: bundle.heightMm,
    diameterMm: finalDiameterMm,
    system: bundle.system,
    calibration,
    displayUnit,
    aspectRatio: aspect,
    vectorSegments,
    curvePrimitives,
    layers,
    hiddenLayerIndices,
    spatialIndex,
    elbowDetails: offsetGeo.elbowDetails,
  });

  let finalSegments = bundle.segments;
  let finalCurves = offsetGeo.segmentCurves;
  let finalEvents = events;

  if (!bundle.isFromOpenCurve && offsetGeo.points.length >= 2) {
    const segLenMeters =
      mmPerH && mmPerH > 0
        ? Array.from({ length: offsetGeo.points.length - 1 }, (_, i) => {
            const c = offsetGeo.segmentCurves.find((sc) => sc.segmentIndex === i);
            const iso =
              c?.kind === 'ELBOW_ARC' && c.apex
                ? solveCircularArcFromThreePoints(
                    offsetGeo.points[i],
                    c.apex,
                    offsetGeo.points[i + 1],
                    aspect
                  ).arcLengthIso
                : isotropicDistance(offsetGeo.points[i], offsetGeo.points[i + 1], aspect);
            return (iso * mmPerH) / 1000;
          })
        : undefined;

    const reconciled = reconcileDuctRunTransitions({
      segmentCount: offsetGeo.points.length - 1,
      baseMeta: {
        shape: bundle.shape,
        widthMm: finalWidthMm,
        heightMm: bundle.heightMm,
        diameterMm: finalDiameterMm,
        elevationMm: bundle.elevationMm,
        elevationRef: bundle.elevationRef,
        cfm: bundle.cfm,
      },
      segments: finalSegments,
      segmentCurves: finalCurves,
      events: finalEvents,
      segmentLengthsMeters: segLenMeters,
    });
    finalSegments = reconciled.segments;
    finalCurves = reconciled.segmentCurves;
    finalEvents = reconciled.events;
  }

  const finalMeta: DuctRunMetadata = {
    ...(bundle.mainLineName ? { mainLineName: bundle.mainLineName } : {}),
    lineNumber,
    ...(bundle.optionGroup ? { optionGroup: bundle.optionGroup } : {}),
    system: bundle.system,
    shape: bundle.shape,
    ...(finalWidthMm ? { widthMm: Math.round(finalWidthMm) } : {}),
    ...(bundle.heightMm ? { heightMm: Math.round(bundle.heightMm) } : {}),
    ...(finalDiameterMm ? { diameterMm: Math.round(finalDiameterMm) } : {}),
    ...(bundle.elevationMm !== undefined ? { elevationMm: Math.round(bundle.elevationMm) } : {}),
    ...(bundle.elevationRef && bundle.elevationRef !== 'CL'
      ? { elevationRef: bundle.elevationRef }
      : {}),
    ...(bundle.cfm ? { cfm: Math.round(bundle.cfm) } : {}),
    elbowRadiusMode,
    tracedFromLineMode: lineMode,
    tracedEdgeOffsetSign: chosenSign,
    tracedOuterPoints: bundle.sourcePoints.map((p) => ({ ...p })),
    ...(bundle.sourceCurves.length > 0
      ? {
          tracedOuterCurves: bundle.sourceCurves.map((c) => ({
            ...c,
            ...(c.apex ? { apex: { ...c.apex } } : {}),
          })),
        }
      : {}),
    events: finalEvents,
    ...(finalCurves.length > 0 ? { segmentCurves: finalCurves } : {}),
    ...(finalSegments.length > 0 ? { segments: finalSegments } : {}),
  };

  const analysisLen = analyzeDuctDraftPath({
    points: offsetGeo.points,
    segments: [],
    calibration,
    displayUnit,
    aspectRatio: aspect,
    segmentCurves: finalCurves,
    manualMeta: finalMeta,
  }).netLengthMeters;

  const label = buildSmartDuctMeasurementLabel(finalMeta, language, analysisLen);

  // Clean converted item as DISTANCE run
  const convertedItem: MeasurementItem = {
    id: item.id,
    projectId: item.projectId,
    pageIndex: item.pageIndex,
    type: 'DISTANCE',
    points: offsetGeo.points,
    label,
    color: ductColor,
    strokeWidth: item.strokeWidth,
    createdAt: item.createdAt,
    ductMeta: finalMeta,
    ...(item.groupMeta ? { groupMeta: item.groupMeta } : {}),
  };

  return {
    item: convertedItem,
    effectiveSideSign: chosenSign,
    sideSource: chosenSource,
    resolvedWidthMm,
    detectedCadWidthMm: sideDetection.detectedWidthMm,
  };
}

/**
 * Flips the inward offset side (Side A <-> Side B) or toggles `OUTER_EDGE` <-> `CENTERLINE`
 * on an already-converted duct run, preserving exact elbow arcs & mitered geometry.
 */
export function recomputeConvertedDuctRunEdgeSide(
  item: MeasurementItem,
  options: {
    targetLineMode?: MeasurementToDuctLineMode;
    targetSign?: 1 | -1;
    calibration?: PageCalibration;
    pageWidthPx: number;
    pageHeightPx: number;
    language: AppLanguage;
    displayUnit: MeasurementUnit;
  }
): MeasurementItem | null {
  const dm = item.ductMeta;
  if (!dm) return null;

  const aspect = options.pageWidthPx / Math.max(1, options.pageHeightPx);
  const mmPerH = getMmPerHeight(options.calibration);

  const nextLineMode = options.targetLineMode ?? dm.tracedFromLineMode ?? 'OUTER_EDGE';
  const prevSign: 1 | -1 = dm.tracedEdgeOffsetSign ?? 1;
  const nextSign: 1 | -1 =
    options.targetSign ?? (options.targetLineMode ? prevSign : prevSign === 1 ? -1 : 1);

  const widths = getSegmentWidthsForOffset(
    dm.tracedOuterPoints && dm.tracedOuterPoints.length >= 2
      ? dm.tracedOuterPoints
      : item.points,
    dm.tracedOuterCurves ?? dm.segmentCurves ?? [],
    dm.segments ?? [],
    dm.shape,
    dm.widthMm,
    dm.diameterMm
  );

  // Use exact stored outer source polyline if untouched; otherwise reconstruct outer source
  // via exact inverse (-prevSign) shift from current points!
  let sourcePoints: NormalizedPoint[];
  let sourceCurves: DuctSegmentCurve[];
  if (dm.tracedOuterPoints && dm.tracedOuterPoints.length === item.points.length) {
    sourcePoints = dm.tracedOuterPoints;
    sourceCurves = dm.tracedOuterCurves ?? [];
  } else if (dm.tracedFromLineMode === 'OUTER_EDGE' && mmPerH) {
    const recovered = offsetPolylineFromEdgeToCenterline({
      sourcePoints: item.points,
      sourceCurves: dm.segmentCurves ?? [],
      startWidthsMm: widths.startWidthsMm,
      endWidthsMm: widths.endWidthsMm,
      side: (prevSign === 1 ? -1 : 1) as 1 | -1,
      aspectRatio: aspect,
      mmPerHeight: mmPerH,
      lineMode: 'OUTER_EDGE',
    });
    sourcePoints = recovered.points;
    sourceCurves = recovered.segmentCurves;
  } else {
    sourcePoints = item.points;
    sourceCurves = dm.segmentCurves ?? [];
  }

  const shifted = offsetPolylineFromEdgeToCenterline({
    sourcePoints,
    sourceCurves,
    startWidthsMm: widths.startWidthsMm,
    endWidthsMm: widths.endWidthsMm,
    side: nextSign,
    aspectRatio: aspect,
    mmPerHeight: mmPerH,
    lineMode: nextLineMode,
  });

  const events = buildConvertedRunVertexEvents({
    points: shifted.points,
    segmentCurves: shifted.segmentCurves,
    segments: dm.segments ?? [],
    shape: dm.shape,
    widthMm: dm.widthMm,
    heightMm: dm.heightMm,
    diameterMm: dm.diameterMm,
    system: dm.system,
    calibration: options.calibration,
    displayUnit: options.displayUnit,
    aspectRatio: aspect,
    elbowDetails: shifted.elbowDetails,
  });

  const nextMeta: DuctRunMetadata = {
    ...dm,
    tracedFromLineMode: nextLineMode,
    tracedEdgeOffsetSign: nextSign,
    tracedOuterPoints: sourcePoints.map((p) => ({ ...p })),
    ...(sourceCurves.length > 0
      ? {
          tracedOuterCurves: sourceCurves.map((c) => ({
            ...c,
            ...(c.apex ? { apex: { ...c.apex } } : {}),
          })),
        }
      : {}),
    events,
    ...(shifted.segmentCurves.length > 0 ? { segmentCurves: shifted.segmentCurves } : {}),
  };

  const analysisLen = analyzeDuctDraftPath({
    points: shifted.points,
    segments: [],
    calibration: options.calibration,
    displayUnit: options.displayUnit,
    aspectRatio: aspect,
    segmentCurves: shifted.segmentCurves,
    manualMeta: nextMeta,
  }).netLengthMeters;

  return {
    ...item,
    points: shifted.points,
    ductMeta: nextMeta,
    label: buildSmartDuctMeasurementLabel(nextMeta, options.language, analysisLen),
  };
}

/**
 * Batch-converts multiple (or all) general `DISTANCE` and open `CURVE` measurements into native Duct Tool runs.
 * Features smart CAD opposite-wall detection, carried group spec sharing, and neighbor-endpoint
 * shift propagation so connected straight legs + curved elbows shift coherently on raster/non-CAD plans too!
 */
export function convertMeasurementListToDuctRuns(
  allMeasurements: MeasurementItem[],
  options: {
    targetIds?: ReadonlySet<string>;
    pageIndexFilter?: number;
    calibrations: Record<number, PageCalibration | undefined>;
    defaultPageWidthPx: number;
    defaultPageHeightPx: number;
    language: AppLanguage;
    displayUnit: MeasurementUnit;
    dimUnit?: DuctDimUnit;
    lineMode?: MeasurementToDuctLineMode;
    sideChoice?: OuterEdgeSideChoice;
    defaultWidthMm?: number;
    defaultHeightMm?: number;
    defaultDiameterMm?: number;
    defaultShape?: 'RECTANGULAR' | 'ROUND' | 'FLEX';
    defaultSystem?: HvacSystemCategory;
    ductColor?: string;
    vectorSegmentsByPage?: Record<number, PdfVectorSegment[] | undefined>;
    curvePrimitivesByPage?: Record<number, CadCurvePrimitive[] | undefined>;
    layersByPage?: Record<number, readonly CadLayerInfo[] | undefined>;
    hiddenLayerIndicesByPage?: Record<number, ReadonlySet<number> | undefined>;
    spatialIndexByPage?: Record<number, SpatialIndexLike | undefined>;
  }
): BatchConvertMeasurementsResult {
  const {
    targetIds,
    pageIndexFilter,
    calibrations,
    defaultPageWidthPx,
    defaultPageHeightPx,
    language,
    displayUnit,
    dimUnit = 'mm',
    lineMode = 'OUTER_EDGE',
    sideChoice = 'AUTO',
    defaultWidthMm,
    defaultHeightMm,
    defaultDiameterMm,
    defaultShape,
    defaultSystem,
    ductColor = DEFAULT_DUCT_COLOR,
    vectorSegmentsByPage,
    curvePrimitivesByPage,
    layersByPage,
    hiddenLayerIndicesByPage,
    spatialIndexByPage,
  } = options;

  // Determine eligible items
  const eligibleIndices: number[] = [];
  for (let i = 0; i < allMeasurements.length; i++) {
    const m = allMeasurements[i];
    if (pageIndexFilter !== undefined && m.pageIndex !== pageIndexFilter) continue;
    if (targetIds && !targetIds.has(m.id)) continue;
    if (!isEligibleMeasurementForDuctConversion(m)) continue;
    eligibleIndices.push(i);
  }

  if (eligibleIndices.length === 0) {
    return {
      measurements: allMeasurements,
      convertedIds: [],
      convertedCount: 0,
      skippedCount: 0,
      detectedCadWidthsCount: 0,
    };
  }

  // Group fallback carried widths for sibling items sharing a groupId
  const groupSpecFallback = new Map<
    string,
    { widthMm?: number; heightMm?: number; diameterMm?: number; shape?: 'RECTANGULAR' | 'ROUND' | 'FLEX'; system?: HvacSystemCategory }
  >();
  for (const idx of eligibleIndices) {
    const m = allMeasurements[idx];
    if (!m.groupMeta?.groupId) continue;
    const cal = calibrations[m.pageIndex];
    const wPx = cal?.pageWidthPx ?? defaultPageWidthPx;
    const hPx = cal?.pageHeightPx ?? defaultPageHeightPx;
    const spec = extractMeasurementHvacSpecsForDuctConversion(m, {
      calibration: cal,
      pageWidthPx: wPx,
      pageHeightPx: hPx,
      language,
      displayUnit,
      dimUnit,
    });
    if (spec.widthMm || spec.diameterMm) {
      if (!groupSpecFallback.has(m.groupMeta.groupId)) {
        groupSpecFallback.set(m.groupMeta.groupId, {
          widthMm: spec.widthMm,
          heightMm: spec.heightMm,
          diameterMm: spec.diameterMm,
          shape: spec.shape,
          system: spec.system,
        });
      }
    }
  }

  const nextLineNumByPage = new Map<number, number>();
  const allocLineNumber = (pageIdx: number): number => {
    if (!nextLineNumByPage.has(pageIdx)) {
      const pageItems = allMeasurements.filter((m) => m.pageIndex === pageIdx);
      nextLineNumByPage.set(pageIdx, getNextDuctLineNumber(pageItems));
    }
    const val = nextLineNumByPage.get(pageIdx)!;
    nextLineNumByPage.set(pageIdx, val + 1);
    return val;
  };

  interface PendingConversion {
    idx: number;
    item: MeasurementItem;
    bundle: MeasurementDuctSpecBundle;
    sideInfo: ResolvedEdgeOffsetSideInfo;
    effWidthMm?: number;
    lineNum: number;
    pageW: number;
    pageH: number;
    cal?: PageCalibration;
    vecs: PdfVectorSegment[];
    curves: CadCurvePrimitive[];
    layers: readonly CadLayerInfo[];
    hidden?: ReadonlySet<number>;
    spatial?: SpatialIndexLike;
  }

  const pending: PendingConversion[] = [];
  let detectedCadWidthsCount = 0;

  // Pass 1: Extract specs + run CAD / curve side detection for each eligible measurement
  for (const idx of eligibleIndices) {
    const m = allMeasurements[idx];
    const cal = calibrations[m.pageIndex];
    const pageW = cal?.pageWidthPx ?? defaultPageWidthPx;
    const pageH = cal?.pageHeightPx ?? defaultPageHeightPx;
    const aspect = pageW / Math.max(1, pageH);
    const mmPerH = getMmPerHeight(cal);
    const vecs = vectorSegmentsByPage?.[m.pageIndex] ?? [];
    const curves = curvePrimitivesByPage?.[m.pageIndex] ?? [];
    const layers = layersByPage?.[m.pageIndex] ?? [];
    const hidden = hiddenLayerIndicesByPage?.[m.pageIndex];
    const spatial = spatialIndexByPage?.[m.pageIndex];

    const grpFb = m.groupMeta?.groupId ? groupSpecFallback.get(m.groupMeta.groupId) : undefined;
    const bundle = extractMeasurementHvacSpecsForDuctConversion(m, {
      calibration: cal,
      pageWidthPx: pageW,
      pageHeightPx: pageH,
      language,
      displayUnit,
      dimUnit,
      defaultWidthMm: defaultWidthMm ?? grpFb?.widthMm,
      defaultHeightMm: defaultHeightMm ?? grpFb?.heightMm,
      defaultDiameterMm: defaultDiameterMm ?? grpFb?.diameterMm,
      defaultShape: defaultShape ?? grpFb?.shape,
      defaultSystem: defaultSystem ?? grpFb?.system,
    });

    const explicitW = getEffectiveElbowWidthMm({
      shape: bundle.shape,
      widthMm: bundle.widthMm,
      diameterMm: bundle.diameterMm,
    });

    const sideInfo = detectInwardOffsetSideFromCad({
      sourcePoints: bundle.sourcePoints,
      sourceCurves: bundle.sourceCurves,
      aspectRatio: aspect,
      mmPerHeight: mmPerH,
      expectedWidthMm: explicitW,
      vectorSegments: vecs,
      curvePrimitives: curves,
      hiddenLayerIndices: hidden,
      spatialIndex: spatial,
    });

    if (sideChoice !== 'AUTO') {
      sideInfo.sign = sideChoice === 'LEFT' ? 1 : -1;
      sideInfo.source = 'USER';
      sideInfo.confidence = 10;
    }

    if (!explicitW && sideInfo.detectedWidthMm) {
      detectedCadWidthsCount++;
    }

    pending.push({
      idx,
      item: m,
      bundle,
      sideInfo,
      effWidthMm: explicitW ?? sideInfo.detectedWidthMm,
      lineNum: allocLineNumber(m.pageIndex),
      pageW,
      pageH,
      cal,
      vecs,
      curves,
      layers,
      hidden,
      spatial,
    });
  }

  // Pass 2: Neighbor chain propagation when sideChoice === 'AUTO' and lineMode === 'OUTER_EDGE'
  // So straight segments connected to curved elbows (or CAD-confirmed ducts) inherit consistent inward side!
  if (sideChoice === 'AUTO' && lineMode === 'OUTER_EDGE' && pending.length > 1) {
    const resolvedEndShift = (p: PendingConversion): { startShift: { x: number; y: number }; endShift: { x: number; y: number }; startPt: NormalizedPoint; endPt: NormalizedPoint } | null => {
      const mmPerH = getMmPerHeight(p.cal);
      if (!mmPerH || !p.effWidthMm) return null;
      const aspect = p.pageW / Math.max(1, p.pageH);
      const widths = getSegmentWidthsForOffset(
        p.bundle.sourcePoints,
        p.bundle.sourceCurves,
        p.bundle.segments,
        p.bundle.shape,
        p.effWidthMm,
        p.effWidthMm
      );
      const shifted = offsetPolylineFromEdgeToCenterline({
        sourcePoints: p.bundle.sourcePoints,
        sourceCurves: p.bundle.sourceCurves,
        startWidthsMm: widths.startWidthsMm,
        endWidthsMm: widths.endWidthsMm,
        side: p.sideInfo.sign,
        aspectRatio: aspect,
        mmPerHeight: mmPerH,
        lineMode: 'OUTER_EDGE',
      });
      const sp0 = p.bundle.sourcePoints[0];
      const spN = p.bundle.sourcePoints[p.bundle.sourcePoints.length - 1];
      const cp0 = shifted.points[0];
      const cpN = shifted.points[shifted.points.length - 1];
      return {
        startPt: sp0,
        endPt: spN,
        startShift: { x: (cp0.x - sp0.x) * aspect, y: cp0.y - sp0.y },
        endShift: { x: (cpN.x - spN.x) * aspect, y: cpN.y - spN.y },
      };
    };

    for (let pass = 0; pass < 3; pass++) {
      let changed = false;
      for (const p of pending) {
        if (p.sideInfo.source !== 'GEOMETRY_DEFAULT') continue;
        const aspect = p.pageW / Math.max(1, p.pageH);
        const mmPerH = getMmPerHeight(p.cal);
        const touchTolIso = mmPerH && p.effWidthMm ? Math.max(0.012, (p.effWidthMm * 0.4) / mmPerH) : 0.018;
        const pts = p.bundle.sourcePoints;
        if (pts.length < 2) continue;

        let bestShiftMatch: { sign: 1 | -1; score: number } | null = null;
        for (const anchor of pending) {
          if (anchor.idx === p.idx || anchor.item.pageIndex !== p.item.pageIndex) continue;
          if (anchor.sideInfo.source === 'GEOMETRY_DEFAULT') continue;
          const ash = resolvedEndShift(anchor);
          if (!ash) continue;

          // Check all 4 endpoint combinations (pStart/pEnd vs anchorStart/anchorEnd)
          const checks: Array<{
            pIdx: 0 | 1;
            pEnd: NormalizedPoint;
            aEnd: NormalizedPoint;
            aShift: { x: number; y: number };
          }> = [
            { pIdx: 0, pEnd: pts[0], aEnd: ash.startPt, aShift: ash.startShift },
            { pIdx: 0, pEnd: pts[0], aEnd: ash.endPt, aShift: ash.endShift },
            { pIdx: 1, pEnd: pts[pts.length - 1], aEnd: ash.startPt, aShift: ash.startShift },
            { pIdx: 1, pEnd: pts[pts.length - 1], aEnd: ash.endPt, aShift: ash.endShift },
          ];

          for (const chk of checks) {
            const dist = isotropicDistance(chk.pEnd, chk.aEnd, aspect);
            if (dist > touchTolIso) continue;
            const segA = chk.pIdx === 0 ? pts[0] : pts[pts.length - 2];
            const segB = chk.pIdx === 0 ? pts[1] : pts[pts.length - 1];
            const sdx = (segB.x - segA.x) * aspect;
            const sdy = segB.y - segA.y;
            const sLen = Math.hypot(sdx, sdy);
            if (sLen < 1e-6) continue;
            const nxPos = -sdy / sLen;
            const nyPos = sdx / sLen;
            const dotVal = nxPos * chk.aShift.x + nyPos * chk.aShift.y;
            const aShiftLen = Math.hypot(chk.aShift.x, chk.aShift.y);
            if (aShiftLen < 1e-6) continue;
            const cosAlign = dotVal / aShiftLen;
            if (Math.abs(cosAlign) > 0.45) {
              const candSign: 1 | -1 = cosAlign >= 0 ? 1 : -1;
              const score = Math.abs(cosAlign) * 3 - dist * 10;
              if (!bestShiftMatch || score > bestShiftMatch.score) {
                bestShiftMatch = { sign: candSign, score };
              }
            }
          }
        }

        if (bestShiftMatch) {
          p.sideInfo = {
            sign: bestShiftMatch.sign,
            source: 'NEIGHBOR_CHAIN',
            confidence: bestShiftMatch.score,
            ...(p.sideInfo.detectedWidthMm ? { detectedWidthMm: p.sideInfo.detectedWidthMm } : {}),
          };
          changed = true;
        }
      }
      if (!changed) break;
    }
  }

  // Pass 3: Materialize converted measurements
  const resultMap = new Map<string, MeasurementItem>();
  const convertedIds: string[] = [];

  for (const p of pending) {
    const grpFb = p.item.groupMeta?.groupId ? groupSpecFallback.get(p.item.groupMeta.groupId) : undefined;
    const conv = convertSingleMeasurementToDuct(p.item, {
      calibration: p.cal,
      pageWidthPx: p.pageW,
      pageHeightPx: p.pageH,
      language,
      displayUnit,
      dimUnit,
      lineMode,
      sideChoice,
      defaultWidthMm: defaultWidthMm ?? grpFb?.widthMm ?? p.sideInfo.detectedWidthMm,
      defaultHeightMm: defaultHeightMm ?? grpFb?.heightMm,
      defaultDiameterMm: defaultDiameterMm ?? grpFb?.diameterMm ?? p.sideInfo.detectedWidthMm,
      defaultShape: defaultShape ?? grpFb?.shape,
      defaultSystem: defaultSystem ?? grpFb?.system,
      ductColor,
      lineNumber: p.lineNum,
      vectorSegments: p.vecs,
      curvePrimitives: p.curves,
      layers: p.layers,
      hiddenLayerIndices: p.hidden,
      spatialIndex: p.spatial,
      overrideSign: p.sideInfo.sign,
      overrideSideSource: p.sideInfo.source,
    });
    if (conv) {
      resultMap.set(p.item.id, conv.item);
      convertedIds.push(p.item.id);
    }
  }

  const nextMeasurements = allMeasurements.map((m) => resultMap.get(m.id) ?? m);
  return {
    measurements: nextMeasurements,
    convertedIds,
    convertedCount: convertedIds.length,
    skippedCount: eligibleIndices.length - convertedIds.length,
    detectedCadWidthsCount,
  };
}
