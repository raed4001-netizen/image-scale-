import {
  AppLanguage,
  CadCurvePrimitive,
  CadLayerInfo,
  CadTextAnnotation,
  DuctElbowRadiusRef,
  DuctRunMetadata,
  DuctSectionSizingSegment,
  DuctSegmentCurve,
  DuctSegmentSpec,
  DuctVertexEvent,
  DuctVertexFittingType,
  HvacSystemCategory,
  MeasurementUnit,
  NormalizedPoint,
  PageCalibration,
  PdfVectorSegment,
  SpatialIndexLike,
} from '../types/scalemeter';
import {
  getScaleFactorPerHeight,
  isotropicDistance,
  solveCircularArcFromThreePoints,
} from './geometry';
import { classifyHvacLayerSystem } from './hvacDuctTakeoff';
import { detectVectorDuctCenterline } from './ductCenterlineEngine';
import { getSmacnaGaugeLabel, parseDuctSizeTag } from './hvacFittingsAndSizesEngine';
import { resolveRunSectionsWithElevations } from './hvacSectionSizingEngine';
import {
  remapDuctSegmentsOnDelete,
  remapDuctSegmentsOnInsert,
  summarizeMixedDuctGaugeLabel,
  summarizeMixedDuctSizeLabel,
} from './ductMainLineSegments';
import { formatMmForUnit } from './ductSnapAndReducer';
import {
  DuctDimUnit,
  resolveDuctSegmentDisplayNameAndInfo,
  resolveDuctVertexFittingDisplayNameAndInfo,
} from './hvacFittingAutoNameInfo';

export interface CadArcElbowHit {
  curve: CadCurvePrimitive;
  sweepDeg: number;
  radiusIso: number;
  radiusMm?: number;
  heelRadiusMm?: number;
  arcLengthMm?: number;
  heelArcLengthMm?: number;
  concentricMate?: CadCurvePrimitive;
  centerlineSamples?: NormalizedPoint[];
  midPoint: NormalizedPoint;
  startPoint: NormalizedPoint;
  endPoint: NormalizedPoint;
  arcSamples: NormalizedPoint[];
  snapPoint: NormalizedPoint;
  distIso: number;
}

export function computeElbowArcLengthMm(
  radiusMm: number | undefined,
  angleDeg: number | undefined
): number | undefined {
  if (!radiusMm || !Number.isFinite(radiusMm) || radiusMm <= 0) return undefined;
  const deg = angleDeg && Number.isFinite(angleDeg) && angleDeg > 0 ? angleDeg : 90;
  return Math.max(1, Math.round(radiusMm * ((deg * Math.PI) / 180)));
}

export interface SmartDuctDraftAnalysis {
  autoEvents: DuctVertexEvent[];
  branchHintVertices: number[];
  arcHitsByVertex: Map<number, CadArcElbowHit>;
  suggestedSize: {
    widthMm?: number;
    heightMm?: number;
    diameterMm?: number;
    shape: 'RECTANGULAR' | 'ROUND' | 'FLEX';
    system: HvacSystemCategory;
    sourceTag?: string;
  };
  netLengthMeters: number;
  netLengthDisplay: number;
  surfaceAreaSqM: number;
  gaugeLabel: string;
  sections?: DuctSectionSizingSegment[];
}

export function getEffectiveElbowWidthMm(meta: {
  shape?: 'RECTANGULAR' | 'ROUND' | 'FLEX';
  widthMm?: number;
  diameterMm?: number;
}): number | undefined {
  const isRound = meta.shape === 'ROUND' || meta.shape === 'FLEX';
  const w = isRound
    ? meta.diameterMm && meta.diameterMm > 0
      ? meta.diameterMm
      : meta.widthMm
    : meta.widthMm && meta.widthMm > 0
      ? meta.widthMm
      : meta.diameterMm;
  return w && w > 0 ? w : undefined;
}

export function centerlineToHeelRadiusMm(
  arcRadiusMm: number,
  ductWidthMm?: number
): number {
  if (ductWidthMm && ductWidthMm > 0) {
    return Math.round(arcRadiusMm + ductWidthMm * 0.5);
  }
  return Math.round(arcRadiusMm);
}

export function heelToCenterlineRadiusMm(
  heelRadiusMm: number,
  ductWidthMm?: number
): number {
  if (ductWidthMm && ductWidthMm > 0) {
    return Math.max(10, Math.round(heelRadiusMm - ductWidthMm * 0.5));
  }
  return Math.round(heelRadiusMm);
}

/**
 * Given chord endpoints `p1 -> p2` and a desired centerline arc radius in isotropic space (`targetRadiusIso`),
 * computes the unique minor-arc midpoint (`apex`) on the same bulge side as `hintApex` (or `turnSignFallback`).
 */
export function solveArcApexFromRadius(
  p1: NormalizedPoint,
  p2: NormalizedPoint,
  targetRadiusIso: number,
  aspectRatio: number,
  hintApex?: NormalizedPoint | null,
  turnSignFallback: 1 | -1 = 1
): NormalizedPoint {
  const aspect = Math.max(0.1, aspectRatio || 1);
  const x1 = p1.x * aspect;
  const y1 = p1.y;
  const x2 = p2.x * aspect;
  const y2 = p2.y;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const chord = Math.hypot(dx, dy);
  const mx = (x1 + x2) * 0.5;
  const my = (y1 + y2) * 0.5;
  if (chord < 1e-6 || !Number.isFinite(targetRadiusIso) || targetRadiusIso <= 0) {
    return hintApex ? { ...hintApex } : { x: mx / aspect, y: my };
  }

  const ux = dx / chord;
  const uy = dy / chord;
  const nx = -uy;
  const ny = ux;

  let side: 1 | -1 = turnSignFallback;
  if (hintApex) {
    const hx = hintApex.x * aspect - mx;
    const hy = hintApex.y - my;
    const dot = hx * nx + hy * ny;
    if (Math.abs(dot) > 1e-7) {
      side = dot >= 0 ? 1 : -1;
    }
  }

  const halfChord = chord * 0.5;
  const rClamped = Math.max(halfChord + 1e-6, targetRadiusIso);
  const centerDist = Math.sqrt(Math.max(0, rClamped * rClamped - halfChord * halfChord));
  const sagitta = Math.max(1e-5, rClamped - centerDist);
  const axIso = mx + nx * side * sagitta;
  const ayIso = my + ny * side * sagitta;

  return {
    x: Math.max(0, Math.min(1, axIso / aspect)),
    y: Math.max(0, Math.min(1, ayIso)),
  };
}

const TWO_PI = Math.PI * 2;

export function getCadArcSweepCCW(startAngle: number, endAngle: number): number {
  let sweep = ((endAngle - startAngle) % TWO_PI + TWO_PI) % TWO_PI;
  if (sweep < 1e-4) sweep = TWO_PI;
  return sweep;
}

/**
 * Samples points along a `CadCurvePrimitive` `'ARC'` using DWG world Y-up CCW angle convention:
 * `x = cx + cos(a) * rx`, `y = cy - sin(a) * ry`.
 */
export function sampleCadArcPoints(
  curve: CadCurvePrimitive,
  steps = 7
): {
  midPoint: NormalizedPoint;
  startPoint: NormalizedPoint;
  endPoint: NormalizedPoint;
  startWorldAngle: number;
  endWorldAngle: number;
  midWorldAngle: number;
  samples: NormalizedPoint[];
  sweepRad: number;
} {
  const sweep = getCadArcSweepCCW(curve.startAngle, curve.endAngle);
  const samples: NormalizedPoint[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = curve.startAngle + (sweep * i) / steps;
    samples.push({
      x: Math.max(0, Math.min(1, curve.cx + Math.cos(a) * curve.rx)),
      y: Math.max(0, Math.min(1, curve.cy - Math.sin(a) * curve.ry)),
    });
  }
  const midWorldAngle = curve.startAngle + sweep * 0.5;
  return {
    startPoint: samples[0],
    endPoint: samples[samples.length - 1],
    midPoint: samples[Math.floor(samples.length / 2)],
    startWorldAngle: curve.startAngle,
    endWorldAngle: curve.startAngle + sweep,
    midWorldAngle,
    samples,
    sweepRad: sweep,
  };
}

/**
 * Finds the nearest CAD `ARC` primitive around a cursor or vertex — ideal for detecting
 * curved HVAC elbow arcs (`كوع آرك`), matching concentric inner/outer arc pairs,
 * and reporting both Centerline Radius and Heel Radius (`R_Heel = R_CL + W/2`).
 */
export function findNearestCadArcElbow(
  pt: NormalizedPoint,
  curvePrimitives: CadCurvePrimitive[] | undefined,
  options: {
    aspectRatio: number;
    calibration?: PageCalibration;
    hiddenLayerIndices?: ReadonlySet<number>;
    maxDistIso?: number;
    ductWidthMm?: number;
    radiusRef?: DuctElbowRadiusRef;
  }
): CadArcElbowHit | null {
  if (!curvePrimitives || curvePrimitives.length === 0) return null;
  const aspect = Math.max(0.1, options.aspectRatio || 1);
  const maxDist = options.maxDistIso ?? 0.025;
  const hidden = options.hiddenLayerIndices;
  const mmPerHeight = options.calibration
    ? getScaleFactorPerHeight(options.calibration, 'mm')
    : null;

  let best: CadArcElbowHit | null = null;
  let bestDist = maxDist;

  for (let i = 0; i < curvePrimitives.length; i++) {
    const c = curvePrimitives[i];
    if (c.kind !== 'ARC') continue;
    if (hidden && c.layerIndex !== undefined && hidden.has(c.layerIndex)) continue;

    const rIso = (c.rx * aspect + c.ry) * 0.5;
    if (rIso < 0.0012 || rIso > 0.16) continue;

    const boundIso = rIso + bestDist;
    if (Math.abs(c.cy - pt.y) > boundIso) continue;
    const dxCenterIso = Math.abs(c.cx - pt.x) * aspect;
    if (dxCenterIso > boundIso) continue;
    const centerDist = Math.hypot(dxCenterIso, c.cy - pt.y);
    if (centerDist > boundIso) continue;

    const sweepRadPre = getCadArcSweepCCW(c.startAngle, c.endAngle);
    const sweepDeg = Math.round((sweepRadPre * 180) / Math.PI);
    if (sweepDeg < 18 || sweepDeg > 140) continue;

    const { midPoint, startPoint, endPoint, samples } = sampleCadArcPoints(c, 8);

    let closestPt = midPoint;
    let minD = isotropicDistance(pt, midPoint, aspect);
    for (let s = 0; s < samples.length; s++) {
      const d = isotropicDistance(pt, samples[s], aspect);
      if (d < minD) {
        minD = d;
        closestPt = samples[s];
      }
    }
    const effectiveDist = Math.min(minD, centerDist < rIso * 1.35 ? minD * 0.72 : minD);

    if (effectiveDist < bestDist) {
      bestDist = effectiveDist;

      // Search for a concentric inner/outer partner arc (double-wall elbow throat & heel)
      let concentricMate: CadCurvePrimitive | undefined;
      let mateR = rIso;
      let bestMateDiff = Infinity;
      const centerTol = Math.max(0.0022, rIso * 0.14);

      for (let j = 0; j < curvePrimitives.length; j++) {
        if (j === i) continue;
        const m = curvePrimitives[j];
        if (m.kind !== 'ARC') continue;
        if (
          c.layerIndex !== undefined &&
          m.layerIndex !== undefined &&
          c.layerIndex !== m.layerIndex
        ) {
          continue;
        }
        const mCenterDist = Math.hypot((m.cx - c.cx) * aspect, m.cy - c.cy);
        if (mCenterDist > centerTol) continue;
        const mRIso = (m.rx * aspect + m.ry) * 0.5;
        const dr = Math.abs(mRIso - rIso);
        if (dr < 0.0005 || dr > 0.065) continue;
        const mSweepDeg = Math.round((getCadArcSweepCCW(m.startAngle, m.endAngle) * 180) / Math.PI);
        if (Math.abs(mSweepDeg - sweepDeg) > 14) continue;
        if (dr < bestMateDiff) {
          bestMateDiff = dr;
          concentricMate = m;
          mateR = mRIso;
        }
      }

      let resolvedCenterlineRIso = rIso;
      let resolvedHeelRIso: number | undefined;
      let centerlineSamples: NormalizedPoint[] | undefined;

      if (concentricMate) {
        const rInner = Math.min(rIso, mateR);
        const rOuter = Math.max(rIso, mateR);
        resolvedCenterlineRIso = (rInner + rOuter) * 0.5;
        resolvedHeelRIso = rOuter;
        const avgCurve: CadCurvePrimitive = {
          kind: 'ARC',
          cx: (c.cx + concentricMate.cx) * 0.5,
          cy: (c.cy + concentricMate.cy) * 0.5,
          rx: resolvedCenterlineRIso / aspect,
          ry: resolvedCenterlineRIso,
          startAngle: c.startAngle,
          endAngle: c.endAngle,
          layerIndex: c.layerIndex,
        };
        const clSampled = sampleCadArcPoints(avgCurve, 8);
        centerlineSamples = clSampled.samples;
      }

      let radiusMm: number | undefined;
      let heelRadiusMm: number | undefined;

      if (mmPerHeight && mmPerHeight > 0) {
        if (concentricMate && resolvedHeelRIso !== undefined) {
          radiusMm = Math.round(resolvedCenterlineRIso * mmPerHeight);
          heelRadiusMm = Math.round(resolvedHeelRIso * mmPerHeight);
        } else {
          const rawMm = Math.round(rIso * mmPerHeight);
          if (options.radiusRef === 'HEEL' && options.ductWidthMm && options.ductWidthMm > 0) {
            heelRadiusMm = rawMm;
            radiusMm = heelToCenterlineRadiusMm(rawMm, options.ductWidthMm);
          } else {
            radiusMm = rawMm;
            heelRadiusMm = options.ductWidthMm && options.ductWidthMm > 0
              ? centerlineToHeelRadiusMm(rawMm, options.ductWidthMm)
              : undefined;
          }
        }
      }

      const arcLengthMm = computeElbowArcLengthMm(radiusMm, sweepDeg);
      const heelArcLengthMm = computeElbowArcLengthMm(heelRadiusMm, sweepDeg);

      const resolvedSamples = centerlineSamples ?? samples;
      best = {
        curve: c,
        sweepDeg,
        radiusIso: resolvedCenterlineRIso,
        radiusMm,
        heelRadiusMm,
        arcLengthMm,
        heelArcLengthMm,
        concentricMate,
        centerlineSamples,
        midPoint: resolvedSamples[Math.floor(resolvedSamples.length / 2)],
        startPoint: resolvedSamples[0],
        endPoint: resolvedSamples[resolvedSamples.length - 1],
        arcSamples: resolvedSamples,
        snapPoint: centerlineSamples ? resolvedSamples[Math.floor(resolvedSamples.length / 2)] : closestPt,
        distIso: effectiveDist,
      };
    }
  }

  return best;
}

/**
 * Signed turn angle in degrees (-180..+180) from segment (a->b) to (b->c) in isotropic sheet coordinates.
 */
export function computeTurnAngleSignedDeg(
  a: NormalizedPoint,
  b: NormalizedPoint,
  c: NormalizedPoint,
  aspectRatio: number
): number {
  const aspect = Math.max(0.1, aspectRatio || 1);
  const v1x = (b.x - a.x) * aspect;
  const v1y = b.y - a.y;
  const v2x = (c.x - b.x) * aspect;
  const v2y = c.y - b.y;
  const l1 = Math.hypot(v1x, v1y);
  const l2 = Math.hypot(v2x, v2y);
  if (l1 < 1e-7 || l2 < 1e-7) return 0;
  const cross = (v1x * v2y - v1y * v2x) / (l1 * l2);
  const dot = (v1x * v2x + v1y * v2y) / (l1 * l2);
  return (Math.atan2(cross, dot) * 180) / Math.PI;
}

/**
 * Computes total centerline length (honoring `ELBOW_ARC` circular arcs) and exact
 * GI sheet-metal surface area (honoring `REDUCER` conical frustum tapers) in meters / m².
 */
export function computeDuctRunLengthAndGiArea(
  points: NormalizedPoint[],
  meta: {
    shape: 'RECTANGULAR' | 'ROUND' | 'FLEX';
    widthMm?: number;
    heightMm?: number;
    diameterMm?: number;
    elevationMm?: number;
    cfm?: number;
    segmentCurves?: DuctSegmentCurve[];
    events?: DuctVertexEvent[];
    segments?: DuctSegmentSpec[];
  },
  calibration: PageCalibration | undefined,
  aspectRatio: number
): { netLengthMeters: number; surfaceAreaSqM: number } {
  const res = resolveRunSectionsWithElevations(points, meta, calibration, aspectRatio);
  return {
    netLengthMeters: res.totalLengthMeters,
    surfaceAreaSqM: res.totalSurfaceAreaSqM,
  };
}

/**
 * Inserts a new vertex at `insertAtIndex` (splitting segment `insertAtIndex - 1`) and
 * remaps `events`, `segmentCurves`, and `segments` cleanly.
 */
export function insertVertexInDuctRun(
  points: NormalizedPoint[],
  insertAtIndex: number,
  newPoint: NormalizedPoint,
  events: DuctVertexEvent[] = [],
  segmentCurves: DuctSegmentCurve[] = [],
  segments: DuctSegmentSpec[] = []
): {
  points: NormalizedPoint[];
  events: DuctVertexEvent[];
  segmentCurves: DuctSegmentCurve[];
  segments: DuctSegmentSpec[];
} {
  const clampedIdx = Math.max(0, Math.min(points.length, insertAtIndex));
  const nextPoints = [
    ...points.slice(0, clampedIdx),
    newPoint,
    ...points.slice(clampedIdx),
  ];
  const splitSeg = clampedIdx - 1;
  const nextEvents = events.map((ev) => ({
    ...ev,
    vertexIndex: ev.vertexIndex >= clampedIdx ? ev.vertexIndex + 1 : ev.vertexIndex,
    segmentIndex:
      ev.segmentIndex !== undefined && ev.segmentIndex > splitSeg
        ? ev.segmentIndex + 1
        : ev.segmentIndex,
  }));
  const nextCurves = segmentCurves
    .filter((c) => c.segmentIndex !== splitSeg || c.kind !== 'ELBOW_ARC')
    .map((c) => ({
      ...c,
      segmentIndex: c.segmentIndex > splitSeg ? c.segmentIndex + 1 : c.segmentIndex,
    }));
  const nextSegments = remapDuctSegmentsOnInsert(segments, clampedIdx);
  return { points: nextPoints, events: nextEvents, segmentCurves: nextCurves, segments: nextSegments };
}

/**
 * Deletes vertex at `removeIndex` if `points.length > minVertices`, remapping `events`, `segmentCurves`, and `segments`.
 */
export function deleteVertexFromDuctRun(
  points: NormalizedPoint[],
  removeIndex: number,
  minVertices = 2,
  events: DuctVertexEvent[] = [],
  segmentCurves: DuctSegmentCurve[] = [],
  segments: DuctSegmentSpec[] = []
): {
  points: NormalizedPoint[];
  events: DuctVertexEvent[];
  segmentCurves: DuctSegmentCurve[];
  segments: DuctSegmentSpec[];
  deleted: boolean;
} {
  if (points.length <= minVertices || removeIndex < 0 || removeIndex >= points.length) {
    return { points, events, segmentCurves, segments, deleted: false };
  }
  const nextPoints = points.filter((_, idx) => idx !== removeIndex);
  const nextEvents = events
    .filter((ev) => ev.vertexIndex !== removeIndex)
    .map((ev) => ({
      ...ev,
      vertexIndex: ev.vertexIndex > removeIndex ? ev.vertexIndex - 1 : ev.vertexIndex,
      segmentIndex:
        ev.segmentIndex !== undefined && ev.segmentIndex >= removeIndex
          ? Math.max(0, ev.segmentIndex - 1)
          : ev.segmentIndex,
    }));
  const nextCurves = segmentCurves
    .filter(
      (c) =>
        c.segmentIndex !== removeIndex - 1 &&
        c.segmentIndex !== removeIndex
    )
    .map((c) => ({
      ...c,
      segmentIndex: c.segmentIndex > removeIndex ? c.segmentIndex - 1 : c.segmentIndex,
    }))
    .filter((c) => c.segmentIndex >= 0 && c.segmentIndex < Math.max(0, nextPoints.length - 1));
  const nextSegments = remapDuctSegmentsOnDelete(segments, removeIndex, nextPoints.length);
  return { points: nextPoints, events: nextEvents, segmentCurves: nextCurves, segments: nextSegments, deleted: true };
}

/**
 * Analyzes a manual point-to-point duct path against CAD arcs, parallel duct walls, branch lines,
 * and nearby size tags to auto-detect elbows (90°/45°/Arc), Z-offsets, connections, and duct size.
 */
export function analyzeDuctDraftPath(input: {
  points: NormalizedPoint[];
  segments: PdfVectorSegment[];
  curvePrimitives?: CadCurvePrimitive[];
  textAnnotations?: CadTextAnnotation[];
  layers?: CadLayerInfo[];
  hiddenLayerIndices?: ReadonlySet<number>;
  spatialIndex?: SpatialIndexLike;
  calibration?: PageCalibration;
  displayUnit: MeasurementUnit;
  aspectRatio: number;
  manualEvents?: DuctVertexEvent[];
  manualMeta?: Partial<DuctRunMetadata>;
  segmentCurves?: DuctSegmentCurve[];
}): SmartDuctDraftAnalysis {
  const {
    points,
    segments,
    curvePrimitives = [],
    textAnnotations = [],
    layers = [],
    hiddenLayerIndices,
    spatialIndex,
    calibration,
    displayUnit,
    aspectRatio,
    manualEvents = [],
    manualMeta,
    segmentCurves = manualMeta?.segmentCurves ?? [],
  } = input;

  const aspect = Math.max(0.1, aspectRatio || 1);
  const mmPerHeight = calibration ? getScaleFactorPerHeight(calibration, 'mm') : null;
  const unitPerHeight = calibration ? getScaleFactorPerHeight(calibration, displayUnit) : null;

  const layerByIndex = new Map<number, CadLayerInfo>();
  for (const l of layers) layerByIndex.set(l.index, l);

  const manualByVertex = new Map<number, DuctVertexEvent>();
  for (const ev of manualEvents) {
    manualByVertex.set(ev.vertexIndex, ev);
  }

  const autoEvents: DuctVertexEvent[] = [];
  const arcHitsByVertex = new Map<number, CadArcElbowHit>();
  const branchHintVertices: number[] = [];

  const curveBySeg = new Map<number, DuctSegmentCurve>();
  for (const c of segmentCurves) curveBySeg.set(c.segmentIndex, c);

  // 1. Scan vertices for CAD Arc Elbows, Miter Elbows, Z/S-Offsets, and Perpendicular Branches
  const turnAngles: number[] = new Array(points.length).fill(0);
  for (let i = 1; i < points.length - 1; i++) {
    turnAngles[i] = computeTurnAngleSignedDeg(points[i - 1], points[i], points[i + 1], aspect);
  }

  const offsetConsumed = new Set<number>();

  for (let i = 0; i < points.length; i++) {
    const manual = manualByVertex.get(i);
    if (manual) {
      autoEvents.push(manual);
      continue;
    }

    const pt = points[i];

    // Check explicit ELBOW_ARC segment curve ending at vertex i (covers 1-click CAD arcs & 3-pt arcs)
    const incomingCurve = i > 0 ? curveBySeg.get(i - 1) : undefined;
    if (incomingCurve?.kind === 'ELBOW_ARC' && i > 0) {
      const arcSol = incomingCurve.apex
        ? solveCircularArcFromThreePoints(points[i - 1], incomingCurve.apex, pt, aspect)
        : null;
      const deg =
        incomingCurve.angleDeg ??
        (arcSol && !arcSol.isCollinear ? Math.round(arcSol.sweepDeg) : 90);
      const rCl =
        incomingCurve.arcRadiusMm ??
        (arcSol && !arcSol.isCollinear && mmPerHeight && mmPerHeight > 0 && arcSol.radiusIso > 0
          ? Math.round(arcSol.radiusIso * mmPerHeight)
          : undefined);
      const preW = getEffectiveElbowWidthMm({
        shape: manualMeta?.shape ?? 'RECTANGULAR',
        widthMm: manualMeta?.widthMm,
        diameterMm: manualMeta?.diameterMm,
      });
      const rHeel =
        incomingCurve.heelRadiusMm ??
        (rCl && preW ? centerlineToHeelRadiusMm(rCl, preW) : undefined);
      const lenMm =
        incomingCurve.arcLengthMm ??
        (arcSol && !arcSol.isCollinear && mmPerHeight && mmPerHeight > 0
          ? Math.round(arcSol.arcLengthIso * mmPerHeight)
          : computeElbowArcLengthMm(rCl, deg));
      const heelLenMm =
        incomingCurve.heelArcLengthMm ?? computeElbowArcLengthMm(rHeel, deg);
      autoEvents.push({
        vertexIndex: i,
        segmentIndex: i - 1,
        fittingType: 'ELBOW_ARC',
        angleDeg: deg,
        arcRadiusMm: rCl,
        heelRadiusMm: rHeel,
        arcLengthMm: lenMm,
        heelArcLengthMm: heelLenMm,
        detectedFromCad: true,
      });
      continue;
    }

    // Check CAD Arc Elbow near interior vertex (or between prev and curr)
    if (i > 0 && i < points.length - 1) {
      const preEffectiveW = getEffectiveElbowWidthMm({
        shape: manualMeta?.shape ?? 'RECTANGULAR',
        widthMm: manualMeta?.widthMm,
        diameterMm: manualMeta?.diameterMm,
      });
      const arcHit = findNearestCadArcElbow(pt, curvePrimitives, {
        aspectRatio: aspect,
        calibration,
        hiddenLayerIndices,
        maxDistIso: 0.032,
        ductWidthMm: preEffectiveW,
        radiusRef: manualMeta?.elbowRadiusMode,
      });
      if (arcHit) {
        arcHitsByVertex.set(i, arcHit);
        autoEvents.push({
          vertexIndex: i,
          fittingType: 'ELBOW_ARC',
          angleDeg: arcHit.sweepDeg,
          arcRadiusMm: arcHit.radiusMm,
          heelRadiusMm: arcHit.heelRadiusMm,
          arcLengthMm: arcHit.arcLengthMm,
          heelArcLengthMm: arcHit.heelArcLengthMm,
          detectedFromCad: true,
        });
        continue;
      }

      if (offsetConsumed.has(i)) {
        continue;
      }

      const ang = turnAngles[i];
      const absAng = Math.abs(ang);

      // Check for Z/S-Offset across vertex i and i+1 (tight jog length guard so real 30°/45°/60° runs aren't absorbed)
      if (i + 1 < points.length - 1) {
        const nextAng = turnAngles[i + 1];
        const absNext = Math.abs(nextAng);
        const jogIso = isotropicDistance(points[i], points[i + 1], aspect);
        const prevLegIso = i > 0 ? isotropicDistance(points[i - 1], points[i], aspect) : 0;
        const nextLegIso = i + 2 < points.length ? isotropicDistance(points[i + 1], points[i + 2], aspect) : 0;
        const maxAdjLegIso = Math.max(prevLegIso, nextLegIso);
        if (
          ang * nextAng < 0 &&
          absAng >= 20 &&
          absAng <= 72 &&
          absNext >= 20 &&
          absNext <= 72 &&
          Math.abs(absAng - absNext) <= 12 &&
          jogIso <= 0.075 &&
          (maxAdjLegIso <= 1e-6 || jogIso <= maxAdjLegIso * 0.72)
        ) {
          const avgDeg = Math.round((absAng + absNext) * 0.5);
          const depthIso = jogIso * Math.sin((avgDeg * Math.PI) / 180);
          const offsetDepthMm =
            mmPerHeight && mmPerHeight > 0 ? Math.round(depthIso * mmPerHeight) : undefined;
          offsetConsumed.add(i + 1);
          autoEvents.push({
            vertexIndex: i,
            fittingType: 'OFFSET',
            angleDeg: avgDeg,
            offsetDepthMm,
            detectedFromCad: true,
          });
          continue;
        }
      }

      const elbowType = classifyElbowFittingTypeFromAngleDeg(absAng);
      if (elbowType) {
        autoEvents.push({
          vertexIndex: i,
          fittingType: elbowType,
          angleDeg: Math.round(absAng),
          detectedFromCad: false,
        });
      }
    }

    // Check for perpendicular CAD branch lines touching pt (potential Tee / Connection)
    if (segments.length > 0 && points.length >= 2) {
      const refPrev = i > 0 ? points[i - 1] : points[i];
      const refNext = i < points.length - 1 ? points[i + 1] : points[i];
      const rdx = (refNext.x - refPrev.x) * aspect;
      const rdy = refNext.y - refPrev.y;
      const rLen = Math.hypot(rdx, rdy);
      if (rLen > 1e-6) {
        const ux = rdx / rLen;
        const uy = rdy / rLen;
        const localSegs = spatialIndex
          ? spatialIndex.querySegmentsNear(pt, 0.025, 0.025)
          : segments;
        let perpTouchCount = 0;
        for (let sIdx = 0; sIdx < localSegs.length; sIdx++) {
          const seg = localSegs[sIdx];
          if (hiddenLayerIndices && seg.layerIndex !== undefined && hiddenLayerIndices.has(seg.layerIndex)) {
            continue;
          }
          const d1 = isotropicDistance(pt, seg.p1, aspect);
          const d2 = isotropicDistance(pt, seg.p2, aspect);
          if (Math.min(d1, d2) > 0.014) continue;
          const sdx = (seg.p2.x - seg.p1.x) * aspect;
          const sdy = seg.p2.y - seg.p1.y;
          const sLen = Math.hypot(sdx, sdy);
          if (sLen < 0.004) continue;
          const dot = Math.abs((sdx / sLen) * ux + (sdy / sLen) * uy);
          if (dot <= 0.35) {
            perpTouchCount++;
            if (perpTouchCount >= 2) break;
          }
        }
        if (perpTouchCount >= 2) {
          branchHintVertices.push(i);
        }
      }
    }
  }

  // 2. Auto-detect Duct Size & HVAC System from CAD Text Annotations & Double-Wall Width
  let detectedSizeTag: ReturnType<typeof parseDuctSizeTag> = null;
  let sourceTag: string | undefined;
  let bestTagDist = 0.055;

  if (textAnnotations.length > 0 && points.length > 0) {
    for (let i = 0; i < textAnnotations.length; i++) {
      const a = textAnnotations[i];
      const parsed = parseDuctSizeTag(a.text);
      if (!parsed) continue;
      for (let p = 0; p < points.length; p++) {
        const d = isotropicDistance(points[p], { x: a.x, y: a.y }, aspect);
        if (d < bestTagDist) {
          bestTagDist = d;
          detectedSizeTag = parsed;
          sourceTag = a.text;
        }
      }
      // Also check segment midpoints
      for (let p = 0; p < points.length - 1; p++) {
        const mid = {
          x: (points[p].x + points[p + 1].x) * 0.5,
          y: (points[p].y + points[p + 1].y) * 0.5,
        };
        const d = isotropicDistance(mid, { x: a.x, y: a.y }, aspect);
        if (d < bestTagDist) {
          bestTagDist = d;
          detectedSizeTag = parsed;
          sourceTag = a.text;
        }
      }
    }
  }

  let detectedSystem: HvacSystemCategory = manualMeta?.system ?? 'SUPPLY';
  let inferredWidthMm: number | undefined;
  if (points.length > 0 && segments.length > 0) {
    const probe =
      points.length >= 2
        ? { x: (points[0].x + points[1].x) * 0.5, y: (points[0].y + points[1].y) * 0.5 }
        : points[0];
    const cl = detectVectorDuctCenterline(segments, probe, {
      aspectRatio: aspect,
      hiddenLayerIndices,
      spatialIndex,
      maxSearchIso: 0.04,
    });
    if (cl) {
      if (cl.layerIndex !== undefined && !manualMeta?.system) {
        const lName = layerByIndex.get(cl.layerIndex)?.name ?? '';
        const sys = classifyHvacLayerSystem(lName);
        if (sys !== 'OTHER') detectedSystem = sys;
      }
      if (mmPerHeight && mmPerHeight > 0 && cl.widthNormIso > 0) {
        const rawW = Math.round((cl.widthNormIso * mmPerHeight) / 25) * 25;
        if (rawW >= 100 && rawW <= 3000) {
          inferredWidthMm = rawW;
        }
      }
    }
  }

  const shape: 'RECTANGULAR' | 'ROUND' | 'FLEX' =
    manualMeta?.shape ??
    (detectedSizeTag?.shape === 'ROUND' ? 'ROUND' : 'RECTANGULAR');

  const widthMm =
    manualMeta?.widthMm ??
    (detectedSizeTag?.shape === 'RECTANGULAR' ? detectedSizeTag.widthMm : inferredWidthMm);
  const heightMm =
    manualMeta?.heightMm ??
    (detectedSizeTag?.shape === 'RECTANGULAR' ? detectedSizeTag.heightMm : undefined);
  const diameterMm =
    manualMeta?.diameterMm ??
    (detectedSizeTag?.shape === 'ROUND' ? detectedSizeTag.widthMm : undefined);

  const effectiveWForHeel = getEffectiveElbowWidthMm({
    shape,
    widthMm,
    diameterMm,
  });

  // Backfill heelRadiusMm / arcRadiusMm / arcLengthMm on ELBOW_ARC events when resolved duct width is available
  for (let idx = 0; idx < autoEvents.length; idx++) {
    const ev = autoEvents[idx];
    if (ev.fittingType === 'ELBOW_ARC') {
      const nextRCl =
        ev.arcRadiusMm ??
        (ev.heelRadiusMm && effectiveWForHeel
          ? heelToCenterlineRadiusMm(ev.heelRadiusMm, effectiveWForHeel)
          : undefined);
      const nextRHeel =
        ev.heelRadiusMm ??
        (nextRCl && effectiveWForHeel
          ? centerlineToHeelRadiusMm(nextRCl, effectiveWForHeel)
          : undefined);
      const segCurve = curveBySeg.get(ev.segmentIndex ?? Math.max(0, ev.vertexIndex - 1));
      const deg = ev.angleDeg ?? segCurve?.angleDeg ?? 90;
      const nextArcLenMm =
        ev.arcLengthMm ??
        segCurve?.arcLengthMm ??
        computeElbowArcLengthMm(nextRCl, deg);
      const nextHeelArcLenMm =
        ev.heelArcLengthMm ??
        segCurve?.heelArcLengthMm ??
        computeElbowArcLengthMm(nextRHeel, deg);
      autoEvents[idx] = {
        ...ev,
        ...(nextRCl ? { arcRadiusMm: nextRCl } : {}),
        ...(nextRHeel ? { heelRadiusMm: nextRHeel } : {}),
        ...(nextArcLenMm ? { arcLengthMm: nextArcLenMm } : {}),
        ...(nextHeelArcLenMm ? { heelArcLengthMm: nextHeelArcLenMm } : {}),
      };
    }
  }

  // 3. Calculate total centerline length (with ELBOW_ARC circular lengths) & GI sheet metal area (with REDUCER frustums)

  let totalIso = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const curve = curveBySeg.get(i);
    if (curve?.kind === 'ELBOW_ARC' && curve.apex) {
      totalIso += solveCircularArcFromThreePoints(points[i], curve.apex, points[i + 1], aspect).arcLengthIso;
    } else {
      totalIso += isotropicDistance(points[i], points[i + 1], aspect);
    }
  }
  const netLengthDisplay =
    unitPerHeight && unitPerHeight > 0 ? totalIso * unitPerHeight : 0;

  const sectionsRes = resolveRunSectionsWithElevations(
    points,
    {
      shape,
      widthMm,
      heightMm,
      diameterMm,
      elevationMm: manualMeta?.elevationMm,
      elevationRef: manualMeta?.elevationRef,
      cfm: manualMeta?.cfm,
      segmentCurves,
      events: autoEvents,
      segments: manualMeta?.segments,
    },
    calibration,
    aspect
  );

  const netLengthMeters = sectionsRes.totalLengthMeters;
  const surfaceAreaSqM = sectionsRes.totalSurfaceAreaSqM;

  let maxSideMm = 0;
  if (shape === 'ROUND' && diameterMm && diameterMm > 0) {
    maxSideMm = diameterMm;
  } else if (widthMm && widthMm > 0) {
    const h = heightMm && heightMm > 0 ? heightMm : widthMm;
    maxSideMm = Math.max(widthMm, h);
  }
  const baseGauge = getSmacnaGaugeLabel(maxSideMm);
  const resolvedGaugeLabel =
    sectionsRes.sections.length > 0
      ? summarizeMixedDuctGaugeLabel(sectionsRes.sections, baseGauge)
      : baseGauge;

  return {
    autoEvents,
    branchHintVertices,
    arcHitsByVertex,
    suggestedSize: {
      widthMm,
      heightMm,
      diameterMm,
      shape,
      system: detectedSystem,
      sourceTag,
    },
    netLengthMeters,
    netLengthDisplay,
    surfaceAreaSqM,
    gaugeLabel: resolvedGaugeLabel,
    sections: sectionsRes.sections,
  };
}

export function classifyElbowFittingTypeFromAngleDeg(
  absDeg: number
): 'ELBOW_30' | 'ELBOW_45' | 'ELBOW_60' | 'ELBOW_90' | null {
  if (!Number.isFinite(absDeg)) return null;
  if (absDeg >= 70 && absDeg <= 120) return 'ELBOW_90';
  if (absDeg >= 52.5 && absDeg < 70) return 'ELBOW_60';
  if (absDeg >= 37.5 && absDeg < 52.5) return 'ELBOW_45';
  if (absDeg >= 18 && absDeg < 37.5) return 'ELBOW_30';
  return null;
}

export function summarizeDuctVertexEvents(events: DuctVertexEvent[]): {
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
} {
  let elbows90 = 0;
  let elbows60 = 0;
  let elbows45 = 0;
  let elbows30 = 0;
  let elbowsArc = 0;
  let offsets = 0;
  let connections = 0;
  let reducers = 0;
  let dampers = 0;
  let diffusers = 0;
  let vavUnits = 0;
  let endCaps = 0;
  for (const e of events) {
    switch (e.fittingType) {
      case 'ELBOW_90':
        elbows90++;
        break;
      case 'ELBOW_60':
        elbows60++;
        break;
      case 'ELBOW_45':
        elbows45++;
        break;
      case 'ELBOW_30':
        elbows30++;
        break;
      case 'ELBOW_ARC':
        elbowsArc++;
        break;
      case 'OFFSET':
        offsets++;
        break;
      case 'TEE_CONNECTION':
        connections++;
        break;
      case 'REDUCER':
        reducers++;
        break;
      case 'DAMPER':
        dampers++;
        break;
      case 'DIFFUSER':
        diffusers++;
        break;
      case 'VAV_EQUIPMENT':
        vavUnits++;
        break;
      case 'END_CAP':
        endCaps++;
        break;
      default:
        break;
    }
  }
  return {
    elbows90,
    elbows60,
    elbows45,
    elbows30,
    elbowsArc,
    offsets,
    connections,
    reducers,
    dampers,
    diffusers,
    vavUnits,
    endCaps,
  };
}

export function getDuctFittingEventShortLabel(
  ev: DuctVertexEvent,
  language: AppLanguage,
  elbowRadiusMode: DuctElbowRadiusRef = 'CENTERLINE',
  dimUnit: DuctDimUnit = 'mm',
  contextMeta?: {
    shape?: 'RECTANGULAR' | 'ROUND' | 'FLEX';
    widthMm?: number;
    heightMm?: number;
    diameterMm?: number;
    defaultElbowRadiusMm?: number;
  }
): string {
  const ar = language === 'ar';
  const unitTag = ar ? (dimUnit === 'cm' ? 'سم' : 'مم') : dimUnit;
  const elTag =
    ev.downstreamElevationMm !== undefined
      ? ` ΔEL${formatMmForUnit(ev.downstreamElevationMm, dimUnit)}`
      : '';
  if (contextMeta) {
    const resolved = resolveDuctVertexFittingDisplayNameAndInfo({
      event: ev,
      baseMeta: {
        shape: contextMeta.shape ?? 'RECTANGULAR',
        widthMm: contextMeta.widthMm,
        heightMm: contextMeta.heightMm,
        diameterMm: contextMeta.diameterMm,
        elbowRadiusMode,
        defaultElbowRadiusMm: contextMeta.defaultElbowRadiusMm,
      },
      language,
      dimUnit,
    });
    if (resolved.displayName && resolved.displayInfo) {
      return `${resolved.displayName} · ${resolved.displayInfo}`;
    }
    if (resolved.displayName) return resolved.displayName;
    if (resolved.displayInfo) return resolved.displayInfo;
  }
  switch (ev.fittingType) {
    case 'ELBOW_90':
      return (ar
        ? `كوع ${ev.angleDeg ?? 90}°`
        : `${ev.angleDeg ?? 90}° Elbow`) + elTag;
    case 'ELBOW_60':
      return (ar
        ? `كوع ${ev.angleDeg ?? 60}°`
        : `${ev.angleDeg ?? 60}° Elbow`) + elTag;
    case 'ELBOW_45':
      return (ar
        ? `كوع ${ev.angleDeg ?? 45}°`
        : `${ev.angleDeg ?? 45}° Elbow`) + elTag;
    case 'ELBOW_30':
      return (ar
        ? `كوع ${ev.angleDeg ?? 30}°`
        : `${ev.angleDeg ?? 30}° Elbow`) + elTag;
    case 'ELBOW_ARC': {
      const activeR =
        elbowRadiusMode === 'HEEL' && ev.heelRadiusMm
          ? ev.heelRadiusMm
          : ev.arcRadiusMm ?? ev.heelRadiusMm;
      const radiusSuffix =
        elbowRadiusMode === 'HEEL' && ev.heelRadiusMm
          ? ` RH${formatMmForUnit(ev.heelRadiusMm, dimUnit)}`
          : ev.arcRadiusMm
            ? ` R${formatMmForUnit(ev.arcRadiusMm, dimUnit)}`
            : ev.heelRadiusMm
              ? ` RH${formatMmForUnit(ev.heelRadiusMm, dimUnit)}`
              : '';
      const arcLenMm =
        (elbowRadiusMode === 'HEEL' && ev.heelArcLengthMm
          ? ev.heelArcLengthMm
          : ev.arcLengthMm) ??
        computeElbowArcLengthMm(activeR, ev.angleDeg);
      const lenSuffix = arcLenMm
        ? ar
          ? ` قوس ${formatMmForUnit(arcLenMm, dimUnit)}${unitTag}`
          : ` L${formatMmForUnit(arcLenMm, dimUnit)}${unitTag}`
        : '';
      return (ar
        ? `كوع آرك ${ev.angleDeg ?? 90}°${lenSuffix}${radiusSuffix}`
        : `Arc ${ev.angleDeg ?? 90}°${lenSuffix}${radiusSuffix}`) + elTag;
    }
    case 'OFFSET': {
      const dirSym =
        ev.offsetDirection === 'DROP'
          ? ' ↓'
          : ev.offsetDirection === 'RISE'
            ? ' ↑'
            : '';
      return (ar
        ? `أوفست${ev.offsetDepthMm ? ` ${formatMmForUnit(ev.offsetDepthMm, dimUnit)}${unitTag}` : ''}${dirSym}`
        : `Offset${ev.offsetDepthMm ? ` ${formatMmForUnit(ev.offsetDepthMm, dimUnit)}${unitTag}` : ''}${dirSym}`) + elTag;
    }
    case 'TEE_CONNECTION':
      return (ar
        ? `كونيكشن${ev.connectionSize ? ` (${ev.connectionSize})` : ''}`
        : `Conn${ev.connectionSize ? ` (${ev.connectionSize})` : ''}`) + elTag;
    case 'REDUCER': {
      const alignTag =
        ev.reducerAlignment === 'FLAT_TOP'
          ? ' FOT'
          : ev.reducerAlignment === 'FLAT_BOTTOM'
            ? ' FOB'
            : '';
      return (ar
        ? `نقّاص${ev.connectionSize ? ` →${ev.connectionSize}` : ''}${alignTag}`
        : `Reducer${ev.connectionSize ? ` →${ev.connectionSize}` : ''}${alignTag}`) + elTag;
    }
    case 'DAMPER':
      return (ar ? 'دنبر' : 'Damper') + elTag;
    case 'DIFFUSER':
      return (ar
        ? `ديفيوزر${ev.connectionSize ? ` (${ev.connectionSize})` : ''}`
        : `Diffuser${ev.connectionSize ? ` (${ev.connectionSize})` : ''}`) + elTag;
    case 'VAV_EQUIPMENT':
      return (ar
        ? `وحدة${ev.connectionSize ? ` ${ev.connectionSize}` : ' VAV/FCU'}`
        : `Unit${ev.connectionSize ? ` ${ev.connectionSize}` : ' VAV/FCU'}`) + elTag;
    case 'END_CAP':
      return (ar ? 'طبة نهاية' : 'End Cap') + elTag;
    case 'NONE':
      return elTag.trim();
    default:
      return elTag.trim();
  }
}

export function buildSmartDuctMeasurementLabel(
  meta: DuctRunMetadata,
  language: AppLanguage,
  lengthMeters?: number
): string {
  const ar = language === 'ar';
  const sysNames: Record<HvacSystemCategory, string> = ar
    ? {
        SUPPLY: 'تغذية',
        RETURN: 'راجع',
        EXHAUST: 'عادي/سحب',
        FRESH: 'هواء نقي',
        FLEX: 'فلكسبل',
        MAIN_DUCT: 'رئيسي',
        OTHER: 'دكت',
      }
    : {
        SUPPLY: 'Supply',
        RETURN: 'Return',
        EXHAUST: 'Exhaust',
        FRESH: 'Fresh',
        FLEX: 'Flex',
        MAIN_DUCT: 'Main',
        OTHER: 'Duct',
      };

  const primaryTitle =
    meta.mainLineName?.trim() || sysNames[meta.system] || (ar ? 'دكت' : 'Duct');
  const parts: string[] = [primaryTitle];

  const baseSizeText =
    meta.shape === 'ROUND' && meta.diameterMm
      ? `Ø${meta.diameterMm}`
      : meta.widthMm && meta.heightMm
        ? `${meta.widthMm}×${meta.heightMm}`
        : meta.widthMm
          ? `${meta.widthMm}mm`
          : '—';

  if (meta.segments && meta.segments.length > 0) {
    const maxSegIdx = Math.max(...meta.segments.map((s) => s.segmentIndex), 0);
    const segByIdx = new Map(meta.segments.map((s) => [s.segmentIndex, s]));
    const secPreviews: Array<{ sizeText: string }> = [];
    for (let i = 0; i <= maxSegIdx; i++) {
      const ov = segByIdx.get(i);
      const effShape = ov?.shape ?? meta.shape;
      let st = baseSizeText;
      if (ov && (ov.shape || ov.widthMm || ov.heightMm || ov.diameterMm)) {
        if ((effShape === 'ROUND' || effShape === 'FLEX') && (ov.diameterMm || ov.widthMm)) {
          st = `Ø${ov.diameterMm ?? ov.widthMm}`;
        } else if (ov.widthMm) {
          const h = ov.heightMm ?? (meta.shape === 'RECTANGULAR' ? meta.heightMm : undefined) ?? ov.widthMm;
          st = `${ov.widthMm}×${h}`;
        } else if (effShape === 'RECTANGULAR' && meta.widthMm) {
          st = `${meta.widthMm}×${ov.heightMm ?? meta.heightMm ?? meta.widthMm}`;
        }
      }
      secPreviews.push({ sizeText: st });
    }
    const mixedSize = summarizeMixedDuctSizeLabel(secPreviews, baseSizeText);
    if (mixedSize !== '—') {
      parts.push(mixedSize);
    }
  } else if (baseSizeText !== '—') {
    parts.push(baseSizeText);
  }

  if (meta.elevationMm) {
    parts.push(ar ? `ارتفاع ${meta.elevationMm}` : `H:${meta.elevationMm}`);
  }

  const c = summarizeDuctVertexEvents(meta.events);
  const totalElbows = c.elbows90 + c.elbows60 + c.elbows45 + c.elbows30 + c.elbowsArc;
  if (c.elbowsArc > 0) {
    parts.push(ar ? `${c.elbowsArc} كوع آرك` : `${c.elbowsArc} Arc`);
  }
  if (c.elbows90 > 0) {
    parts.push(ar ? `${c.elbows90} كوع 90°` : `${c.elbows90} Elbow 90°`);
  }
  if (c.elbows60 > 0) {
    parts.push(ar ? `${c.elbows60} كوع 60°` : `${c.elbows60} Elbow 60°`);
  }
  if (c.elbows45 > 0) {
    parts.push(ar ? `${c.elbows45} كوع 45°` : `${c.elbows45} Elbow 45°`);
  }
  if (c.elbows30 > 0) {
    parts.push(ar ? `${c.elbows30} كوع 30°` : `${c.elbows30} Elbow 30°`);
  }
  if (totalElbows === 0 && c.offsets === 0 && c.connections === 0 && lengthMeters) {
    parts.push(`${lengthMeters.toFixed(1)}m`);
  }
  if (c.offsets > 0) {
    parts.push(ar ? `${c.offsets} أوفست` : `${c.offsets} Offset`);
  }
  if (c.connections > 0) {
    parts.push(ar ? `${c.connections} كونيكشن` : `${c.connections} Conn`);
  }
  if (c.reducers > 0) {
    parts.push(ar ? `${c.reducers} نقّاص` : `${c.reducers} Red`);
  }
  if (c.dampers > 0) {
    parts.push(ar ? `${c.dampers} دنبر` : `${c.dampers} Damper`);
  }
  if (c.diffusers > 0) {
    parts.push(ar ? `${c.diffusers} ديفيوزر` : `${c.diffusers} Diff`);
  }
  if (c.vavUnits > 0) {
    parts.push(ar ? `${c.vavUnits} وحدة` : `${c.vavUnits} Unit`);
  }

  if (meta.notes?.trim()) {
    parts.push(meta.notes.trim());
  }

  return parts.join(' · ');
}

export interface QuantitiesCsvSegmentRowInput {
  segmentIndex: number;
  name?: string;
  shape: 'RECTANGULAR' | 'ROUND' | 'FLEX';
  widthMm?: number;
  heightMm?: number;
  diameterMm?: number;
  elevationMm?: number;
  cfm?: number;
  lengthMeters: number;
  giAreaSqM: number;
  gaugeLabel?: string;
  source?: string;
  info?: string;
}

export function buildQuantitiesDuctCsvSection(
  items: Array<{ label: string; points?: NormalizedPoint[]; ductMeta?: DuctRunMetadata }>,
  computeMeters: (idx: number) => number,
  language: AppLanguage,
  computeGiAreaSqM?: (idx: number) => number,
  getSegments?: (idx: number) => QuantitiesCsvSegmentRowInput[],
  dimUnit: DuctDimUnit = 'mm'
): string {
  const ductItems = items.filter((m) => m.ductMeta);
  if (ductItems.length === 0) return '';
  const rows: string[] = [];
  rows.push('');
  rows.push(
    language === 'ar'
      ? '=== مسارات الدكت المقاسة يدوياً ==='
      : '=== SMART POINT-TO-POINT DUCT RUNS ==='
  );
  rows.push(
    'Run Label,System,Shape,Width (mm),Height/Dia (mm),Elevation (mm),Length (m),GI Area (m2),Elbows 90°,Elbows 60°,Elbows 45°,Elbows 30°,Arc Elbows,Offsets,Connections,Reducers,Dampers,Diffusers,VAV/FCU,Notes'
  );
  const esc = (v: string) => `"${String(v ?? '').replace(/"/g, '""')}"`;

  items.forEach((item, idx) => {
    const dm = item.ductMeta;
    if (!dm) return;
    const lenM = computeMeters(idx);
    let computedArea = computeGiAreaSqM ? computeGiAreaSqM(idx) : 0;
    if (computedArea <= 0) {
      const perimM =
        dm.shape === 'ROUND' && dm.diameterMm
          ? (Math.PI * dm.diameterMm) / 1000
          : dm.widthMm
            ? (2 * (dm.widthMm + (dm.heightMm || dm.widthMm))) / 1000
            : 0;
      computedArea = lenM > 0 && perimM > 0 ? lenM * perimM : 0;
    }
    const areaSqM = computedArea > 0 ? computedArea.toFixed(2) : '';
    const c = summarizeDuctVertexEvents(dm.events);
    const mainTitle = dm.mainLineName?.trim()
      ? `${dm.mainLineName.trim()} (${item.label})`
      : item.label;
    rows.push(
      [
        esc(mainTitle),
        dm.system,
        dm.shape,
        dm.widthMm ?? '',
        dm.shape === 'ROUND' ? (dm.diameterMm ?? '') : (dm.heightMm ?? ''),
        dm.elevationMm ?? '',
        lenM > 0 ? lenM.toFixed(2) : '',
        areaSqM,
        c.elbows90,
        c.elbows60,
        c.elbows45,
        c.elbows30,
        c.elbowsArc,
        c.offsets,
        c.connections,
        c.reducers,
        c.dampers,
        c.diffusers,
        c.vavUnits,
        esc(dm.notes ?? ''),
      ].join(',')
    );

    const segRows = getSegments ? getSegments(idx) : [];
    const segCount = segRows.length > 0 ? segRows.length : Math.max(0, (item.points?.length ?? 0) - 1);
    if (segRows.length > 0 && (segRows.length > 1 || segRows.some((s) => s.name || s.info || s.source))) {
      for (const sec of segRows) {
        const segNoteParts: string[] = [];
        if (sec.gaugeLabel && sec.gaugeLabel !== '—') segNoteParts.push(sec.gaugeLabel);
        if (sec.cfm) segNoteParts.push(`${sec.cfm} CFM`);
        if (sec.source) segNoteParts.push(sec.source);
        if (sec.info) segNoteParts.push(sec.info);
        rows.push(
          [
            esc(`  -> S${sec.segmentIndex + 1}${sec.name ? `: ${sec.name}` : ''}`),
            dm.system,
            sec.shape,
            sec.shape === 'RECTANGULAR' ? (sec.widthMm ?? '') : '',
            sec.shape === 'RECTANGULAR' ? (sec.heightMm ?? '') : (sec.diameterMm ?? ''),
            sec.elevationMm ?? '',
            sec.lengthMeters > 0 ? sec.lengthMeters.toFixed(2) : '',
            sec.giAreaSqM > 0 ? sec.giAreaSqM.toFixed(2) : '',
            '',
            '',
            '',
            '',
            '',
            '',
            '',
            '',
            '',
            '',
            '',
            esc(segNoteParts.join(' | ')),
          ].join(',')
        );
      }
    } else if (segCount > 1 && dm.segments && dm.segments.length > 0) {
      for (const spec of dm.segments) {
        const curve = dm.segmentCurves?.find((sc) => sc.segmentIndex === spec.segmentIndex);
        const resolvedSeg = resolveDuctSegmentDisplayNameAndInfo({
          segmentIndex: spec.segmentIndex,
          spec,
          curve,
          language,
          dimUnit,
        });
        const segDisplayTitle =
          spec.name?.trim() || (resolvedSeg.isAutoName ? resolvedSeg.displayName : '');
        const segDisplayInfo = resolvedSeg.displayInfo;
        rows.push(
          [
            esc(`  -> S${spec.segmentIndex + 1}${segDisplayTitle ? `: ${segDisplayTitle}` : ''}`),
            dm.system,
            spec.shape ?? dm.shape,
            spec.widthMm ?? '',
            (spec.shape ?? dm.shape) === 'ROUND' ? (spec.diameterMm ?? '') : (spec.heightMm ?? ''),
            spec.elevationMm ?? '',
            '',
            '',
            '',
            '',
            '',
            '',
            '',
            '',
            '',
            '',
            '',
            '',
            '',
            esc([spec.cfm ? `${spec.cfm} CFM` : '', spec.source ?? '', segDisplayInfo].filter(Boolean).join(' | ')),
          ].join(',')
        );
      }
    }

    const sortedEvents = [...(dm.events ?? [])]
      .filter(
        (ev) =>
          ev.fittingType !== 'NONE' ||
          Boolean(ev.note?.trim()) ||
          ev.downstreamElevationMm !== undefined ||
          ev.downstreamCfm !== undefined
      )
      .sort((a, b) => a.vertexIndex - b.vertexIndex);

    for (const ev of sortedEvents) {
      const segIdxForEv = ev.segmentIndex ?? Math.max(0, ev.vertexIndex - 1);
      const matchingSegRow = segRows.find((s) => s.segmentIndex === segIdxForEv);
      const resolvedEv = resolveDuctVertexFittingDisplayNameAndInfo({
        event: ev,
        section: matchingSegRow
          ? {
              shape: matchingSegRow.shape,
              widthMm: matchingSegRow.widthMm,
              heightMm: matchingSegRow.heightMm,
              diameterMm: matchingSegRow.diameterMm,
              totalLengthMeters: matchingSegRow.lengthMeters,
            }
          : undefined,
        baseMeta: dm,
        language,
        dimUnit,
      });
      const evDetail =
        resolvedEv.displayName && resolvedEv.autoInfo
          ? `${resolvedEv.displayName} · ${resolvedEv.autoInfo}`
          : getDuctFittingEventShortLabel(ev, language, dm.elbowRadiusMode, dimUnit, dm);
      const extraNoteParts = [
        evDetail,
        ev.downstreamElevationMm !== undefined ? `ΔEL:${ev.downstreamElevationMm}mm` : '',
        ev.downstreamCfm !== undefined && ev.downstreamCfm > 0 ? `${ev.downstreamCfm} CFM` : '',
        ev.note?.trim() ?? '',
      ].filter(Boolean);
      rows.push(
        [
          esc(`  -> P${ev.vertexIndex + 1}: ${ev.fittingType}`),
          dm.system,
          '',
          ev.endWidthMm ?? '',
          ev.endDiameterMm ?? ev.endHeightMm ?? '',
          ev.downstreamElevationMm ?? '',
          ev.arcLengthMm ? (ev.arcLengthMm / 1000).toFixed(2) : '',
          '',
          ev.fittingType === 'ELBOW_90' ? 1 : '',
          ev.fittingType === 'ELBOW_60' ? 1 : '',
          ev.fittingType === 'ELBOW_45' ? 1 : '',
          ev.fittingType === 'ELBOW_30' ? 1 : '',
          ev.fittingType === 'ELBOW_ARC' ? 1 : '',
          ev.fittingType === 'OFFSET' ? 1 : '',
          ev.fittingType === 'TEE_CONNECTION' ? 1 : '',
          ev.fittingType === 'REDUCER' ? 1 : '',
          ev.fittingType === 'DAMPER' ? 1 : '',
          ev.fittingType === 'DIFFUSER' ? 1 : '',
          ev.fittingType === 'VAV_EQUIPMENT' ? 1 : '',
          esc(extraNoteParts.join(' | ')),
        ].join(',')
      );
    }
  });
  return rows.join('\r\n');
}

/**
 * Aligns & enhances an existing traced duct run against CAD geometry (centerlines + CAD ARC elbows):
 * - Snaps slightly crooked vertices cleanly onto detected double-wall duct centerlines,
 * - Converts bent corners resting near CAD `ARC` primitives into true curved `ELBOW_ARC` segments
 *   with entry/apex/exit points, centerline + heel radii, and total elbow arc lengths.
 */
export function refineDuctRunWithCadGeometry(input: {
  points: NormalizedPoint[];
  segmentCurves?: DuctSegmentCurve[];
  events?: DuctVertexEvent[];
  segments: PdfVectorSegment[];
  curvePrimitives?: CadCurvePrimitive[];
  hiddenLayerIndices?: ReadonlySet<number>;
  spatialIndex?: SpatialIndexLike;
  calibration?: PageCalibration;
  aspectRatio: number;
  ductWidthMm?: number;
  radiusRef?: DuctElbowRadiusRef;
}): {
  points: NormalizedPoint[];
  segmentCurves: DuctSegmentCurve[];
  events: DuctVertexEvent[];
  snappedVerticesCount: number;
  detectedArcsCount: number;
  inferredWidthMm?: number;
} {
  const {
    points,
    segmentCurves = [],
    events = [],
    segments,
    curvePrimitives = [],
    hiddenLayerIndices,
    spatialIndex,
    calibration,
    aspectRatio,
    ductWidthMm,
    radiusRef = 'CENTERLINE',
  } = input;

  if (points.length < 2) {
    return {
      points: points.map((p) => ({ ...p })),
      segmentCurves: [...segmentCurves],
      events: [...events],
      snappedVerticesCount: 0,
      detectedArcsCount: 0,
    };
  }

  const aspect = Math.max(0.1, aspectRatio || 1);
  const mmPerHeight = calibration ? getScaleFactorPerHeight(calibration, 'mm') : null;
  const curveByInSeg = new Map<number, DuctSegmentCurve>();
  for (const c of segmentCurves) curveByInSeg.set(c.segmentIndex, c);
  const eventByVertex = new Map<number, DuctVertexEvent>();
  for (const ev of events) eventByVertex.set(ev.vertexIndex, ev);

  const outPts: NormalizedPoint[] = [];
  const outCurves: DuctSegmentCurve[] = [];
  const outEventsMap = new Map<number, DuctVertexEvent>();

  let snappedVerticesCount = 0;
  let detectedArcsCount = 0;
  let inferredWidthMm: number | undefined;
  let workingWidthMm = ductWidthMm;

  const resolveSnappedCenterlinePt = (pt: NormalizedPoint): NormalizedPoint => {
    if (segments.length === 0) return pt;
    const cl = detectVectorDuctCenterline(segments, pt, {
      aspectRatio: aspect,
      hiddenLayerIndices,
      spatialIndex,
      maxSearchIso: 0.045,
    });
    if (!cl) return pt;
    if (!inferredWidthMm && mmPerHeight && mmPerHeight > 0 && cl.widthNormIso > 0) {
      const estW = Math.round((cl.widthNormIso * mmPerHeight) / 25) * 25;
      if (estW >= 100 && estW <= 3000) {
        inferredWidthMm = estW;
        if (!workingWidthMm) workingWidthMm = estW;
      }
    }
    const moveIso = isotropicDistance(pt, cl.snappedPoint, aspect);
    if (moveIso > 0.0004 && moveIso <= 0.018) {
      snappedVerticesCount++;
      return cl.snappedPoint;
    }
    return pt;
  };

  for (let i = 0; i < points.length; i++) {
    const rawPt = points[i];
    const inCurve = i > 0 ? curveByInSeg.get(i - 1) : undefined;
    const outCurve = curveByInSeg.get(i);
    const ev = eventByVertex.get(i);

    const touchesArcCurve =
      inCurve?.kind === 'ELBOW_ARC' || outCurve?.kind === 'ELBOW_ARC';

    // Convert corner bends near a CAD ARC elbow (that aren't already an explicit ELBOW_ARC curve) into a full curved arc
    if (
      i > 0 &&
      i < points.length - 1 &&
      !touchesArcCurve &&
      curvePrimitives.length > 0
    ) {
      const arcHit = findNearestCadArcElbow(rawPt, curvePrimitives, {
        aspectRatio: aspect,
        calibration,
        hiddenLayerIndices,
        maxDistIso: 0.028,
        ductWidthMm: workingWidthMm,
        radiusRef,
      });
      if (arcHit && arcHit.arcSamples.length >= 2) {
        const prevAnchor = outPts[outPts.length - 1] ?? points[i - 1];
        const dStart = isotropicDistance(prevAnchor, arcHit.startPoint, aspect);
        const dEnd = isotropicDistance(prevAnchor, arcHit.endPoint, aspect);
        const nearEnd = dStart <= dEnd ? arcHit.startPoint : arcHit.endPoint;
        const farEnd = dStart <= dEnd ? arcHit.endPoint : arcHit.startPoint;
        const chordIso = isotropicDistance(nearEnd, farEnd, aspect);
        if (chordIso > 0.002) {
          const skipNear =
            outPts.length > 0 &&
            isotropicDistance(outPts[outPts.length - 1], nearEnd, aspect) <= 0.003;
          const entryIdx = skipNear ? outPts.length - 1 : outPts.length;
          if (!skipNear) {
            outPts.push({ ...nearEnd });
          }
          const exitIdx = entryIdx + 1;
          outPts.push({ ...farEnd });
          outCurves.push({
            segmentIndex: entryIdx,
            kind: 'ELBOW_ARC',
            apex: { ...arcHit.snapPoint },
            angleDeg: arcHit.sweepDeg,
            arcRadiusMm: arcHit.radiusMm,
            heelRadiusMm: arcHit.heelRadiusMm,
            arcLengthMm: arcHit.arcLengthMm,
            heelArcLengthMm: arcHit.heelArcLengthMm,
          });
          outEventsMap.set(exitIdx, {
            vertexIndex: exitIdx,
            segmentIndex: entryIdx,
            fittingType: 'ELBOW_ARC',
            angleDeg: arcHit.sweepDeg,
            arcRadiusMm: arcHit.radiusMm,
            heelRadiusMm: arcHit.heelRadiusMm,
            arcLengthMm: arcHit.arcLengthMm,
            heelArcLengthMm: arcHit.heelArcLengthMm,
            detectedFromCad: true,
          });
          snappedVerticesCount++;
          detectedArcsCount++;
          continue;
        }
      }
    }

    const alignedPt = touchesArcCurve ? { ...rawPt } : resolveSnappedCenterlinePt(rawPt);
    const outIdx = outPts.length;
    outPts.push(alignedPt);

    if (inCurve && outIdx > 0) {
      const segIdx = outIdx - 1;
      if (inCurve.kind === 'ELBOW_ARC' && inCurve.apex) {
        const sol = solveCircularArcFromThreePoints(
          outPts[outIdx - 1],
          inCurve.apex,
          alignedPt,
          aspect
        );
        const deg =
          inCurve.angleDeg ?? (!sol.isCollinear ? Math.round(sol.sweepDeg) : 90);
        const rCl =
          inCurve.arcRadiusMm ??
          (!sol.isCollinear && mmPerHeight && mmPerHeight > 0 && sol.radiusIso > 0
            ? Math.round(sol.radiusIso * mmPerHeight)
            : undefined);
        const rHeel =
          inCurve.heelRadiusMm ??
          (rCl && workingWidthMm ? centerlineToHeelRadiusMm(rCl, workingWidthMm) : undefined);
        const arcLenMm =
          inCurve.arcLengthMm ??
          (!sol.isCollinear && mmPerHeight && mmPerHeight > 0
            ? Math.round(sol.arcLengthIso * mmPerHeight)
            : computeElbowArcLengthMm(rCl, deg));
        const heelLenMm =
          inCurve.heelArcLengthMm ?? computeElbowArcLengthMm(rHeel, deg);
        outCurves.push({
          ...inCurve,
          segmentIndex: segIdx,
          angleDeg: deg,
          arcRadiusMm: rCl,
          heelRadiusMm: rHeel,
          arcLengthMm: arcLenMm,
          heelArcLengthMm: heelLenMm,
        });
      } else {
        outCurves.push({ ...inCurve, segmentIndex: segIdx });
      }
    }

    if (ev && ev.fittingType !== 'NONE') {
      outEventsMap.set(outIdx, {
        ...ev,
        vertexIndex: outIdx,
        segmentIndex: ev.segmentIndex !== undefined && outIdx > 0 ? outIdx - 1 : ev.segmentIndex,
      });
    }
  }

  return {
    points: outPts,
    segmentCurves: outCurves,
    events: Array.from(outEventsMap.values()),
    snappedVerticesCount,
    detectedArcsCount,
    ...(inferredWidthMm ? { inferredWidthMm } : {}),
  };
}
