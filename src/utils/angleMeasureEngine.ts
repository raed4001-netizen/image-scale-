import {
  AngleMeasureSpanMode,
  AngleMeasurementMeta,
  CadLayerInfo,
  MeasurementItem,
  NormalizedPoint,
  PdfVectorSegment,
  SpatialIndexLike,
} from '../types/scalemeter';
import { computeAngleDegrees } from './geometry';

export interface AngleTargetLineCandidate {
  p1: NormalizedPoint;
  p2: NormalizedPoint;
  snapPoint: NormalizedPoint;
  distPx: number;
  layerIndex?: number;
  sourceKind: 'CAD_SEGMENT' | 'MEASUREMENT_EDGE';
  label?: string;
}

export interface ResolvedAngleSectorGeometry {
  interiorDeg: number;
  reflexDeg: number;
  supplementDeg: number;
  displayDeg: number;
  precisionDecimals: 1 | 2;
  spanMode: AngleMeasureSpanMode;
  formattedDeg: string;
  slopePct?: number;
  slopeText?: string;
  pitchRatioText?: string;
  formattedSummary: string;
  effectiveRay1: NormalizedPoint;
  effectiveVertex: NormalizedPoint;
  effectiveRay2: NormalizedPoint;
  startAngleRad: number;
  sweepAngleRad: number;
  midAngleRad: number;
  svgLargeArc: 0 | 1;
  svgSweepFlag: 0 | 1;
  canvasAnticlockwise: boolean;
  isFullCircle: boolean;
  nearCardinalDeg: number | null;
}

export interface TwoLineAngleIntersectionResult {
  status: 'OK' | 'PARALLEL';
  p1?: NormalizedPoint;
  vertex?: NormalizedPoint;
  p2?: NormalizedPoint;
  interiorDeg?: number;
}

const ANGLE_NOISY_LAYER_RE =
  /(?:^|[^a-z0-9])(text|mtext|txt|anno|annot|annotation|dim|dims|dimension|hatch|patt|pattern|fill|grid|axis|axes|leader|tag|symb|symbol|note|notes|title|border|viewport|defpoints|t-blk|revcloud)(?:$|[^a-z0-9])/i;

function normalizeSignedRad(rad: number): number {
  let r = rad;
  while (r > Math.PI) r -= 2 * Math.PI;
  while (r <= -Math.PI) r += 2 * Math.PI;
  return r;
}

function closestPointOnSegmentPx(
  p: NormalizedPoint,
  a: NormalizedPoint,
  b: NormalizedPoint,
  pageW: number,
  pageH: number
): { point: NormalizedPoint; distPx: number; t: number } {
  const px = p.x * pageW;
  const py = p.y * pageH;
  const ax = a.x * pageW;
  const ay = a.y * pageH;
  const bx = b.x * pageW;
  const by = b.y * pageH;
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-6) {
    return {
      point: { x: a.x, y: a.y },
      distPx: Math.hypot(px - ax, py - ay),
      t: 0,
    };
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  const cx = ax + dx * t;
  const cy = ay + dy * t;
  return {
    point: {
      x: cx / Math.max(1, pageW),
      y: cy / Math.max(1, pageH),
    },
    distPx: Math.hypot(px - cx, py - cy),
    t,
  };
}

function isLikelySheetGridOrBorderLine(p1: NormalizedPoint, p2: NormalizedPoint): boolean {
  const dx = Math.abs(p2.x - p1.x);
  const dy = Math.abs(p2.y - p1.y);
  const isHorizSpan = dy < 0.0025 && dx > 0.72;
  const isVertSpan = dx < 0.0025 && dy > 0.72;
  return isHorizSpan || isVertSpan;
}

/**
 * Resolves full protractor geometry, span mode (INTERIOR / REFLEX / SUPPLEMENT),
 * slope grade %, pitch ratio (x:12), and SVG/Canvas2D sweep parameters in screen space.
 */
export function resolveAngleSectorGeometry(
  p1: NormalizedPoint,
  vertex: NormalizedPoint,
  p2: NormalizedPoint,
  aspectRatio: number,
  angleMeta?: AngleMeasurementMeta
): ResolvedAngleSectorGeometry {
  const safeAspect = Number.isFinite(aspectRatio) && aspectRatio > 0 ? aspectRatio : 1;
  const interiorDeg = computeAngleDegrees(p1, vertex, p2, safeAspect);
  const reflexDeg = Math.max(180, 360 - interiorDeg);
  const supplementDeg = Math.max(0, 180 - interiorDeg);

  const spanMode: AngleMeasureSpanMode = angleMeta?.spanMode ?? 'INTERIOR';
  const precisionDecimals: 1 | 2 = angleMeta?.precisionDecimals === 2 ? 2 : 1;

  const v1x = (p1.x - vertex.x) * safeAspect;
  const v1y = p1.y - vertex.y;
  const v2x = (p2.x - vertex.x) * safeAspect;
  const v2y = p2.y - vertex.y;

  const a1 = Math.atan2(v1y, v1x);
  const a2 = Math.atan2(v2y, v2x);
  const diffShort = normalizeSignedRad(a2 - a1);

  let effectiveRay1 = p1;
  let startAngleRad = a1;
  let sweepAngleRad = diffShort;
  let displayDeg = interiorDeg;

  if (spanMode === 'REFLEX') {
    displayDeg = reflexDeg;
    sweepAngleRad =
      diffShort >= 0 ? diffShort - Math.PI * 2 : diffShort + Math.PI * 2;
  } else if (spanMode === 'SUPPLEMENT') {
    displayDeg = supplementDeg;
    effectiveRay1 = {
      x: vertex.x * 2 - p1.x,
      y: vertex.y * 2 - p1.y,
    };
    startAngleRad = normalizeSignedRad(a1 + Math.PI);
    sweepAngleRad = normalizeSignedRad(a2 - startAngleRad);
  }

  const absSweep = Math.abs(sweepAngleRad);
  const isFullCircle = absSweep >= Math.PI * 2 - 1e-3;
  const svgLargeArc: 0 | 1 = absSweep > Math.PI + 1e-5 ? 1 : 0;
  const svgSweepFlag: 0 | 1 = sweepAngleRad >= 0 ? 1 : 0;
  const canvasAnticlockwise = sweepAngleRad < 0;
  const midAngleRad = startAngleRad + sweepAngleRad * 0.5;

  const formattedDeg = `${displayDeg.toFixed(precisionDecimals)}°`;

  // Acute inclination for slope/grade calculation
  const acuteDeg =
    displayDeg <= 90
      ? displayDeg
      : displayDeg <= 180
        ? 180 - displayDeg
        : displayDeg <= 270
          ? displayDeg - 180
          : 360 - displayDeg;

  let slopePct: number | undefined;
  let slopeText: string | undefined;
  let pitchRatioText: string | undefined;
  if (acuteDeg < 89.9 && acuteDeg >= 0.01) {
    const tanVal = Math.tan((acuteDeg * Math.PI) / 180);
    slopePct = tanVal * 100;
    slopeText =
      slopePct >= 100
        ? `${Math.round(slopePct)}%`
        : `${slopePct.toFixed(1)}%`;
    const pitch12 = tanVal * 12;
    pitchRatioText =
      pitch12 >= 10
        ? `${Math.round(pitch12)}:12`
        : `${pitch12.toFixed(1)}:12`;
  } else if (acuteDeg < 0.01) {
    slopePct = 0;
    slopeText = '0.0%';
    pitchRatioText = '0.0:12';
  } else if (spanMode === 'INTERIOR') {
    slopeText = '90° ⊥';
  }

  const summaryBits = [formattedDeg];
  if (spanMode === 'REFLEX') summaryBits[0] = `${formattedDeg} (↻)`;
  if (angleMeta?.showSlopePct && slopeText) {
    summaryBits.push(pitchRatioText ? `${slopeText} (${pitchRatioText})` : slopeText);
  }

  // Detect proximity to standard cardinal / miter angles (0, 30, 45, 60, 90, 120, 135, 150, 180, 270)
  const cardinalTargets = [0, 30, 45, 60, 90, 120, 135, 150, 180, 225, 270, 315];
  let nearCardinalDeg: number | null = null;
  for (const c of cardinalTargets) {
    if (Math.abs(displayDeg - c) <= 0.35) {
      nearCardinalDeg = c;
      break;
    }
  }

  return {
    interiorDeg,
    reflexDeg,
    supplementDeg,
    displayDeg,
    precisionDecimals,
    spanMode,
    formattedDeg,
    slopePct,
    slopeText,
    pitchRatioText,
    formattedSummary: summaryBits.join(' · '),
    effectiveRay1,
    effectiveVertex: vertex,
    effectiveRay2: p2,
    startAngleRad,
    sweepAngleRad,
    midAngleRad,
    svgLargeArc,
    svgSweepFlag,
    canvasAnticlockwise,
    isFullCircle,
    nearCardinalDeg,
  };
}

/**
 * Finds the nearest clean CAD vector edge or saved measurement segment around `cursorNorm`
 * for 2-Edge Auto Intersection (`TWO_LINES`) or 1-Click Baseline (`BASELINE_H` / `BASELINE_V`).
 */
export function findAngleTargetLineAtPoint(params: {
  cursorNorm: NormalizedPoint;
  vectorSegments: PdfVectorSegment[];
  spatialIndex?: SpatialIndexLike;
  hiddenLayerIndices?: ReadonlySet<number>;
  layers?: readonly CadLayerInfo[];
  savedMeasurements?: readonly MeasurementItem[];
  pageWidthPx: number;
  pageHeightPx: number;
  isCoarsePointer?: boolean;
  excludeLine?: { p1: NormalizedPoint; p2: NormalizedPoint } | null;
}): AngleTargetLineCandidate | null {
  const {
    cursorNorm,
    vectorSegments,
    spatialIndex,
    hiddenLayerIndices,
    layers,
    savedMeasurements,
    pageWidthPx,
    pageHeightPx,
    isCoarsePointer = false,
    excludeLine,
  } = params;

  const w = Math.max(1, pageWidthPx);
  const h = Math.max(1, pageHeightPx);
  const maxDistPx = isCoarsePointer ? 26 : 16;

  const isExcludedSameLine = (a: NormalizedPoint, b: NormalizedPoint): boolean => {
    if (!excludeLine) return false;
    const dDirect =
      Math.hypot((a.x - excludeLine.p1.x) * w, (a.y - excludeLine.p1.y) * h) +
      Math.hypot((b.x - excludeLine.p2.x) * w, (b.y - excludeLine.p2.y) * h);
    const dSwap =
      Math.hypot((a.x - excludeLine.p2.x) * w, (a.y - excludeLine.p2.y) * h) +
      Math.hypot((b.x - excludeLine.p1.x) * w, (b.y - excludeLine.p1.y) * h);
    return Math.min(dDirect, dSwap) < 6;
  };

  let best: AngleTargetLineCandidate | null = null;

  // 1. Saved Measurement Edges (Distance, Duct, Area)
  if (savedMeasurements && savedMeasurements.length > 0) {
    for (const item of savedMeasurements) {
      if (item.type === 'ANGLE' || item.type === 'NOTE' || item.points.length < 2) continue;
      const segCount =
        item.type === 'AREA' && item.points.length >= 3
          ? item.points.length
          : item.points.length - 1;
      for (let i = 0; i < segCount; i++) {
        const a = item.points[i];
        const b = item.points[(i + 1) % item.points.length];
        if (Math.hypot((b.x - a.x) * w, (b.y - a.y) * h) < 4) continue;
        if (isExcludedSameLine(a, b)) continue;
        const hit = closestPointOnSegmentPx(cursorNorm, a, b, w, h);
        if (hit.distPx <= maxDistPx) {
          // Slight bias toward user's drawn measurements when equidistant
          const scoreDist = hit.distPx * 0.85;
          if (!best || scoreDist < best.distPx) {
            best = {
              p1: { ...a },
              p2: { ...b },
              snapPoint: hit.point,
              distPx: hit.distPx,
              sourceKind: 'MEASUREMENT_EDGE',
              label: item.label || undefined,
            };
          }
        }
      }
    }
  }

  // 2. CAD Vector Segments (skipping hidden / noisy / border grid lines)
  const noisyLayers = new Set<number>();
  if (layers) {
    for (const l of layers) {
      if (ANGLE_NOISY_LAYER_RE.test(l.name)) {
        noisyLayers.add(l.index);
      }
    }
  }

  const candidates: readonly PdfVectorSegment[] = spatialIndex
    ? spatialIndex.querySegmentsNear(
        cursorNorm,
        (maxDistPx / w) * 1.4,
        (maxDistPx / h) * 1.4
      )
    : vectorSegments;

  for (let i = 0; i < candidates.length; i++) {
    const seg = candidates[i];
    if (seg.layerIndex !== undefined) {
      if (hiddenLayerIndices?.has(seg.layerIndex)) continue;
      if (noisyLayers.has(seg.layerIndex)) continue;
    }
    const lenPx = Math.hypot((seg.p2.x - seg.p1.x) * w, (seg.p2.y - seg.p1.y) * h);
    if (lenPx < 4) continue;
    if (isLikelySheetGridOrBorderLine(seg.p1, seg.p2)) continue;
    if (isExcludedSameLine(seg.p1, seg.p2)) continue;
    const hit = closestPointOnSegmentPx(cursorNorm, seg.p1, seg.p2, w, h);
    if (hit.distPx <= maxDistPx && (!best || hit.distPx < best.distPx)) {
      best = {
        p1: { ...seg.p1 },
        p2: { ...seg.p2 },
        snapPoint: hit.point,
        distPx: hit.distPx,
        layerIndex: seg.layerIndex,
        sourceKind: 'CAD_SEGMENT',
      };
    }
  }

  return best;
}

/**
 * Intersects two infinite lines (defined by segments A and B) in isotropic space,
 * choosing the ray directions corresponding to the halves where clickA and clickB landed
 * so the user measures the exact corner/quadrant they clicked.
 */
export function intersectTwoLinesAsAngle(
  lineA: { p1: NormalizedPoint; p2: NormalizedPoint },
  lineB: { p1: NormalizedPoint; p2: NormalizedPoint },
  clickA: NormalizedPoint,
  clickB: NormalizedPoint,
  aspectRatio: number
): TwoLineAngleIntersectionResult {
  const aspect = Number.isFinite(aspectRatio) && aspectRatio > 0 ? aspectRatio : 1;

  const ax1 = lineA.p1.x * aspect;
  const ay1 = lineA.p1.y;
  const ax2 = lineA.p2.x * aspect;
  const ay2 = lineA.p2.y;

  const bx1 = lineB.p1.x * aspect;
  const by1 = lineB.p1.y;
  const bx2 = lineB.p2.x * aspect;
  const by2 = lineB.p2.y;

  const dax = ax2 - ax1;
  const day = ay2 - ay1;
  const dbx = bx2 - bx1;
  const dby = by2 - by1;

  const lenA = Math.hypot(dax, day);
  const lenB = Math.hypot(dbx, dby);
  if (lenA <= 1e-6 || lenB <= 1e-6) {
    return { status: 'PARALLEL' };
  }

  const det = dax * dby - day * dbx;
  const sinTheta = Math.abs(det) / (lenA * lenB);
  // Reject nearly parallel lines (< 0.25 degrees apart)
  if (sinTheta < Math.sin((0.25 * Math.PI) / 180)) {
    return { status: 'PARALLEL' };
  }

  const diffx = bx1 - ax1;
  const diffy = by1 - ay1;
  const t = (diffx * dby - diffy * dbx) / det;

  const vxIso = ax1 + t * dax;
  const vyIso = ay1 + t * day;
  const vertex: NormalizedPoint = {
    x: vxIso / aspect,
    y: vyIso,
  };

  // Reject absurdly distant intersections (nearly collinear lines meeting way off-sheet)
  if (
    !Number.isFinite(vertex.x) ||
    !Number.isFinite(vertex.y) ||
    vertex.x < -3 ||
    vertex.x > 4 ||
    vertex.y < -3 ||
    vertex.y > 4
  ) {
    return { status: 'PARALLEL' };
  }

  const chooseRayEnd = (
    p1x: number,
    p1y: number,
    p2x: number,
    p2y: number,
    dx: number,
    dy: number,
    segLen: number,
    clickPt: NormalizedPoint
  ): NormalizedPoint => {
    let ux = dx / segLen;
    let uy = dy / segLen;
    const cxIso = clickPt.x * aspect;
    const cyIso = clickPt.y;
    const clickProj = (cxIso - vxIso) * ux + (cyIso - vyIso) * uy;

    if (Math.abs(clickProj) > 1e-4) {
      if (clickProj < 0) {
        ux = -ux;
        uy = -uy;
      }
    } else {
      // Clicked almost right on the intersection; orient toward the longer visible arm
      const d1 = Math.hypot(p1x - vxIso, p1y - vyIso);
      const d2 = Math.hypot(p2x - vxIso, p2y - vyIso);
      const farX = d2 >= d1 ? p2x : p1x;
      const farY = d2 >= d1 ? p2y : p1y;
      if ((farX - vxIso) * ux + (farY - vyIso) * uy < 0) {
        ux = -ux;
        uy = -uy;
      }
    }

    const p1Proj = (p1x - vxIso) * ux + (p1y - vyIso) * uy;
    const p2Proj = (p2x - vxIso) * ux + (p2y - vyIso) * uy;
    const clickPos = Math.abs(clickProj);
    const maxSegProj = Math.max(0, p1Proj, p2Proj);
    const armLen = Math.max(maxSegProj, clickPos, 0.045);

    return {
      x: (vxIso + ux * armLen) / aspect,
      y: vyIso + uy * armLen,
    };
  };

  const ray1End = chooseRayEnd(ax1, ay1, ax2, ay2, dax, day, lenA, clickA);
  const ray2End = chooseRayEnd(bx1, by1, bx2, by2, dbx, dby, lenB, clickB);
  const interiorDeg = computeAngleDegrees(ray1End, vertex, ray2End, aspect);

  return {
    status: 'OK',
    p1: ray1End,
    vertex,
    p2: ray2End,
    interiorDeg,
  };
}

/**
 * Builds 3-point angle `[refRay, vertex, slopeEnd]` from any two points (or a 1-click CAD line)
 * relative to Horizontal (`BASELINE_H`) or Vertical (`BASELINE_V`) so the acute slope/plumb
 * angle [0..90°] is measured cleanly on the clicked side.
 */
export function buildBaselineAnglePoints(
  pStart: NormalizedPoint,
  pEnd: NormalizedPoint,
  axis: 'H' | 'V',
  aspectRatio: number
): { p1: NormalizedPoint; vertex: NormalizedPoint; p2: NormalizedPoint } {
  const aspect = Number.isFinite(aspectRatio) && aspectRatio > 0 ? aspectRatio : 1;
  const dx = (pEnd.x - pStart.x) * aspect;
  const dy = pEnd.y - pStart.y;
  const len = Math.max(0.045, Math.hypot(dx, dy));

  const vertex: NormalizedPoint = { ...pStart };
  const p2: NormalizedPoint = { ...pEnd };

  let p1: NormalizedPoint;
  if (axis === 'H') {
    const dirX = dx >= 0 ? 1 : -1;
    p1 = {
      x: vertex.x + (dirX * len) / aspect,
      y: vertex.y,
    };
  } else {
    const dirY = dy >= 0 ? 1 : -1;
    p1 = {
      x: vertex.x,
      y: vertex.y + dirY * len,
    };
  }

  return { p1, vertex, p2 };
}

/**
 * Builds protractor graduation tick marks along a circular SVG arc radius around `vertex`.
 */
export function buildProtractorTickSegments(params: {
  vx: number;
  vy: number;
  radiusPx: number;
  startAngleRad: number;
  sweepAngleRad: number;
  minorStepDeg?: number;
  majorStepDeg?: number;
}): Array<{ x1: number; y1: number; x2: number; y2: number; major: boolean }> {
  const {
    vx,
    vy,
    radiusPx,
    startAngleRad,
    sweepAngleRad,
    minorStepDeg = 5,
    majorStepDeg = 15,
  } = params;
  if (radiusPx < 16) return [];
  const totalDeg = (Math.abs(sweepAngleRad) * 180) / Math.PI;
  if (totalDeg < 3) return [];
  const dir = sweepAngleRad >= 0 ? 1 : -1;
  const out: Array<{ x1: number; y1: number; x2: number; y2: number; major: boolean }> = [];
  for (let d = minorStepDeg; d < totalDeg - 0.5; d += minorStepDeg) {
    const major = d % majorStepDeg === 0;
    const rad = startAngleRad + (dir * d * Math.PI) / 180;
    const innerR = radiusPx - (major ? 6 : 3);
    out.push({
      x1: vx + Math.cos(rad) * innerR,
      y1: vy + Math.sin(rad) * innerR,
      x2: vx + Math.cos(rad) * radiusPx,
      y2: vy + Math.sin(rad) * radiusPx,
      major,
    });
  }
  return out;
}
