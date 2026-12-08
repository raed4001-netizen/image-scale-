import {
  CadCurvePrimitive,
  CadDetectedShape,
  CadLayerInfo,
  MeasurementItem,
  NormalizedPoint,
  PageCalibration,
  PdfDimensionTextHint,
  PdfVectorSegment,
  ProjectLayerRolesMap,
  SnapResult,
  SpatialIndexLike,
} from '../types/scalemeter';
import {
  isPointInPolygonNorm,
  pointToSegmentDistancePx,
  solveCircularArcFromThreePoints,
} from './geometry';
import { resolveSnapToGeometryCenterline } from './ductCenterlineEngine';

export const HVAC_POLAR_ANGLES_DEG: readonly number[] = [
  0, 30, 45, 60, 90, 120, 135, 150, 180, -30, -45, -60, -90, -120, -135, -150, -180,
];

/**
 * Snaps `raw` relative to `anchor` to the nearest angle increment (default 45° multiples, or
 * customAnglesDeg such as `HVAC_POLAR_ANGLES_DEG` for 0°/30°/45°/60°/90°) in isotropic page coordinates
 * so angles on screen are true to the blueprint.
 */
export function applyOrthoLock(
  anchor: NormalizedPoint,
  raw: NormalizedPoint,
  aspectRatio: number,
  customAnglesDeg?: readonly number[]
): NormalizedPoint {
  const dxIso = (raw.x - anchor.x) * aspectRatio;
  const dyIso = raw.y - anchor.y;
  const dist = Math.hypot(dxIso, dyIso);
  if (dist < 1e-6) return raw;

  const angle = Math.atan2(dyIso, dxIso);
  let snappedAngle: number;
  if (customAnglesDeg && customAnglesDeg.length > 0) {
    let bestRad = angle;
    let bestDiff = Infinity;
    for (const deg of customAnglesDeg) {
      const candRad = (deg * Math.PI) / 180;
      const diff = Math.abs(Math.atan2(Math.sin(angle - candRad), Math.cos(angle - candRad)));
      if (diff < bestDiff) {
        bestDiff = diff;
        bestRad = candRad;
      }
    }
    snappedAngle = bestRad;
  } else {
    const step = Math.PI / 4;
    snappedAngle = Math.round(angle / step) * step;
  }

  const nextX = anchor.x + (Math.cos(snappedAngle) * dist) / aspectRatio;
  const nextY = anchor.y + Math.sin(snappedAngle) * dist;

  return {
    x: Math.max(0, Math.min(1, nextX)),
    y: Math.max(0, Math.min(1, nextY)),
  };
}

export const DEFAULT_COMMON_ANGLE_THRESHOLD_90_DEG = 5;
export const DEFAULT_COMMON_ANGLE_THRESHOLD_45_DEG = 4;
export const MIN_COMMON_ANGLE_THRESHOLD_DEG = 0;
export const MAX_COMMON_ANGLE_THRESHOLD_DEG = 15;

export type CommonAngleIncrementKind = '90' | '45';

export interface CommonAngleSnapOptions {
  /** Angular sensitivity threshold in degrees around 90° cardinal angles (0°, 90°, 180°, 270°). Default 5°. */
  threshold90Deg?: number;
  /** Angular sensitivity threshold in degrees around 45° diagonal angles (45°, 135°, 225°, 315°). Default 4°. */
  threshold45Deg?: number;
  /** Optional sliding CAD edge segment to intersect along the snapped common-angle ray. */
  edgeSegment?: { p1: NormalizedPoint; p2: NormalizedPoint };
  /** Maximum isotropic distance from the ray-snapped point to accept the edge intersection (default 0.025). */
  maxEdgeAlignIso?: number;
}

export interface CommonAngleSnapResult {
  point: NormalizedPoint;
  snapped: boolean;
  /** Raw isotropic angle in canonical [0, 360) normalized canvas space, or null when degenerate. */
  rawAngleDeg: number | null;
  /** Exact snapped canonical angle in [0, 360) normalized canvas space, or null if outside thresholds. */
  snappedAngleDeg: number | null;
  incrementKind: CommonAngleIncrementKind | null;
  /** Signed angular offset (raw - snapped) in degrees in [-180, 180). */
  deltaDeg: number;
}

const CARDINAL_90_ANGLES_DEG: readonly number[] = [0, 90, 180, 270];
const DIAGONAL_45_ANGLES_DEG: readonly number[] = [45, 135, 225, 315];

export function clampCommonAngleThresholdDeg(
  value: unknown,
  fallback: number
): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  const clamped = Math.max(
    MIN_COMMON_ANGLE_THRESHOLD_DEG,
    Math.min(MAX_COMMON_ANGLE_THRESHOLD_DEG, num)
  );
  return Math.round(clamped * 2) / 2;
}

/**
 * Converts a canonical normalized-canvas angle (0° right, 90° down, 270° up) into
 * standard visual counterclockwise screen degrees (0° right, 45° up-right, 90° up, etc.).
 */
export function formatVisualPolarAngleDeg(canvasAngleDeg: number): number {
  const norm = ((Math.round(canvasAngleDeg) % 360) + 360) % 360;
  if (norm === 0 || norm === 180) return norm;
  return (360 - norm) % 360;
}

function normalizeAngleDeg360(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

function signedAngleDeltaDeg(rawDeg: number, targetDeg: number): number {
  return ((((rawDeg - targetDeg) % 360) + 540) % 360) - 180;
}

/**
 * Soft magnetic snap to common drawing angles (90° cardinal increments and 45° diagonal increments)
 * governed by independent sensitivity thresholds. Unlike `applyOrthoLock`, angles outside both
 * sensitivity thresholds remain completely free for smooth multi-angle drawing.
 */
export function applyCommonAngleSnap(
  anchor: NormalizedPoint,
  raw: NormalizedPoint,
  aspectRatio: number,
  options?: CommonAngleSnapOptions
): CommonAngleSnapResult {
  const safeAspect = Number.isFinite(aspectRatio) && aspectRatio > 1e-4 ? aspectRatio : 1;
  const dxIso = (raw.x - anchor.x) * safeAspect;
  const dyIso = raw.y - anchor.y;
  const dist = Math.hypot(dxIso, dyIso);

  if (!Number.isFinite(dist) || dist < 1e-6) {
    return {
      point: raw,
      snapped: false,
      rawAngleDeg: null,
      snappedAngleDeg: null,
      incrementKind: null,
      deltaDeg: 0,
    };
  }

  const threshold90 = clampCommonAngleThresholdDeg(
    options?.threshold90Deg,
    DEFAULT_COMMON_ANGLE_THRESHOLD_90_DEG
  );
  const threshold45 = clampCommonAngleThresholdDeg(
    options?.threshold45Deg,
    DEFAULT_COMMON_ANGLE_THRESHOLD_45_DEG
  );

  const rawAngleDeg = normalizeAngleDeg360((Math.atan2(dyIso, dxIso) * 180) / Math.PI);

  let bestCandDeg: number | null = null;
  let bestKind: CommonAngleIncrementKind | null = null;
  let bestAbsDelta = Infinity;
  let bestSignedDelta = 0;

  if (threshold90 > 0) {
    for (const cand of CARDINAL_90_ANGLES_DEG) {
      const signedDelta = signedAngleDeltaDeg(rawAngleDeg, cand);
      const absDelta = Math.abs(signedDelta);
      if (absDelta <= threshold90 + 1e-9 && absDelta < bestAbsDelta) {
        bestAbsDelta = absDelta;
        bestSignedDelta = signedDelta;
        bestCandDeg = cand;
        bestKind = '90';
      }
    }
  }

  if (threshold45 > 0) {
    for (const cand of DIAGONAL_45_ANGLES_DEG) {
      const signedDelta = signedAngleDeltaDeg(rawAngleDeg, cand);
      const absDelta = Math.abs(signedDelta);
      if (absDelta <= threshold45 + 1e-9 && absDelta < bestAbsDelta - 1e-9) {
        bestAbsDelta = absDelta;
        bestSignedDelta = signedDelta;
        bestCandDeg = cand;
        bestKind = '45';
      }
    }
  }

  if (bestCandDeg === null || bestKind === null) {
    return {
      point: raw,
      snapped: false,
      rawAngleDeg,
      snappedAngleDeg: null,
      incrementKind: null,
      deltaDeg: 0,
    };
  }

  const snappedRad = (bestCandDeg * Math.PI) / 180;
  const ux = Math.cos(snappedRad);
  const uy = Math.sin(snappedRad);
  let nextX = anchor.x + (ux * dist) / safeAspect;
  let nextY = anchor.y + uy * dist;

  // If cursor was sliding on a CAD edge, intersect the snapped polar ray with that edge when close
  if (options?.edgeSegment) {
    const { p1, p2 } = options.edgeSegment;
    const axIso = anchor.x * safeAspect;
    const ayIso = anchor.y;
    const s1x = p1.x * safeAspect;
    const s1y = p1.y;
    const sx = (p2.x - p1.x) * safeAspect;
    const sy = p2.y - p1.y;
    const denom = ux * sy - uy * sx;
    if (Math.abs(denom) > 1e-6) {
      const qpx = s1x - axIso;
      const qpy = s1y - ayIso;
      const tRay = (qpx * sy - qpy * sx) / denom;
      const uSeg = (qpx * uy - qpy * ux) / denom;
      const maxAlign = options.maxEdgeAlignIso ?? 0.025;
      if (tRay > 1e-5 && uSeg >= -1e-4 && uSeg <= 1 + 1e-4) {
        const hitX = anchor.x + (ux * tRay) / safeAspect;
        const hitY = anchor.y + uy * tRay;
        const adjIso = Math.hypot((hitX - nextX) * safeAspect, hitY - nextY);
        if (adjIso <= maxAlign) {
          nextX = hitX;
          nextY = hitY;
        }
      }
    }
  }

  return {
    point: {
      x: Math.max(0, Math.min(1, nextX)),
      y: Math.max(0, Math.min(1, nextY)),
    },
    snapped: true,
    rawAngleDeg,
    snappedAngleDeg: bestCandDeg,
    incrementKind: bestKind,
    deltaDeg: bestSignedDelta,
  };
}

function closestPointOnSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): { x: number; y: number; t: number; dist: number } {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) {
    return { x: ax, y: ay, t: 0, dist: Math.hypot(px - ax, py - ay) };
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  const cx = ax + t * dx;
  const cy = ay + t * dy;
  return { x: cx, y: cy, t, dist: Math.hypot(px - cx, py - cy) };
}

interface CachedCurveGrid {
  gridSize: number;
  cells: Map<number, number[]>;
  oversized: number[];
}

const curveGridCache = new WeakMap<CadCurvePrimitive[], CachedCurveGrid>();

function getCurveSpatialGrid(curves: CadCurvePrimitive[]): CachedCurveGrid {
  const cached = curveGridCache.get(curves);
  if (cached) return cached;

  const gridSize = 32;
  const cells = new Map<number, number[]>();
  const oversized: number[] = [];
  const clampCell = (v: number) =>
    !Number.isFinite(v) ? 0 : Math.max(0, Math.min(gridSize - 1, Math.floor(v * gridSize)));

  for (let i = 0; i < curves.length; i++) {
    const c = curves[i];
    const minCx = clampCell(c.cx - c.rx);
    const maxCx = clampCell(c.cx + c.rx);
    const minCy = clampCell(c.cy - c.ry);
    const maxCy = clampCell(c.cy + c.ry);
    if ((maxCx - minCx + 1) * (maxCy - minCy + 1) > 81) {
      oversized.push(i);
      continue;
    }
    for (let cy = minCy; cy <= maxCy; cy++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const key = cy * gridSize + cx;
        let bucket = cells.get(key);
        if (!bucket) {
          bucket = [];
          cells.set(key, bucket);
        }
        bucket.push(i);
      }
    }
  }

  const built = { gridSize, cells, oversized };
  curveGridCache.set(curves, built);
  return built;
}

function queryCandidateCurves(
  curves: CadCurvePrimitive[],
  rawNorm: NormalizedPoint,
  marginX: number,
  marginY: number
): CadCurvePrimitive[] {
  if (curves.length < 32) return curves;
  const grid = getCurveSpatialGrid(curves);
  const gs = grid.gridSize;
  const clampCell = (v: number) =>
    !Number.isFinite(v) ? 0 : Math.max(0, Math.min(gs - 1, Math.floor(v * gs)));
  const minCx = clampCell(rawNorm.x - marginX);
  const maxCx = clampCell(rawNorm.x + marginX);
  const minCy = clampCell(rawNorm.y - marginY);
  const maxCy = clampCell(rawNorm.y + marginY);

  const seen = new Set<number>();
  const out: CadCurvePrimitive[] = [];
  for (let cy = minCy; cy <= maxCy; cy++) {
    for (let cx = minCx; cx <= maxCx; cx++) {
      const bucket = grid.cells.get(cy * gs + cx);
      if (!bucket) continue;
      for (let i = 0; i < bucket.length; i++) {
        const idx = bucket[i];
        if (!seen.has(idx)) {
          seen.add(idx);
          out.push(curves[idx]);
        }
      }
    }
  }
  for (let i = 0; i < grid.oversized.length; i++) {
    const idx = grid.oversized[i];
    if (!seen.has(idx)) {
      seen.add(idx);
      out.push(curves[idx]);
    }
  }
  return out;
}

function isWorldAngleOnArc(angle: number, startAngle: number, endAngle: number): boolean {
  const twoPi = Math.PI * 2;
  const norm = (a: number) => ((a % twoPi) + twoPi) % twoPi;
  const a = norm(angle);
  const s = norm(startAngle);
  const e = norm(endAngle);
  const eps = 1e-3;
  if (Math.abs(endAngle - startAngle) >= twoPi - eps) return true;
  if (s <= e) return a >= s - eps && a <= e + eps;
  return a >= s - eps || a <= e + eps;
}

function computeLocalSegmentCrossing(
  a1x: number,
  a1y: number,
  a2x: number,
  a2y: number,
  b1x: number,
  b1y: number,
  b2x: number,
  b2y: number
): { x: number; y: number } | null {
  const dax = a2x - a1x;
  const day = a2y - a1y;
  const dbx = b2x - b1x;
  const dby = b2y - b1y;
  const denom = dax * dby - day * dbx;
  if (Math.abs(denom) < 1e-6) return null;
  const t = ((b1x - a1x) * dby - (b1y - a1y) * dbx) / denom;
  const u = ((b1x - a1x) * day - (b1y - a1y) * dax) / denom;
  if (t >= 0.004 && t <= 0.996 && u >= 0.004 && u <= 0.996) {
    return { x: a1x + t * dax, y: a1y + t * day };
  }
  return null;
}

/**
 * Full CAD Magnetic Snap Engine (with on-demand local intersections + analytical curve OSNAP):
 * Priority order:
 * 1. VERTEX: Existing measurement vertices & calibration endpoints
 * 2. INTERSECTION: Precomputed + real-time local crossings of visible CAD/PDF segments
 * 3. CORNER / QUADRANT: Extracted vector endpoints & 0°/90°/180°/270° circle/arc quadrants
 * 4. CENTER: Geometric centers of CAD circles and arcs
 * 5. MIDPOINT: Exact midpoints of vector segments
 * 6. TANGENT: Analytical tangent points from `anchor` onto CAD circles and arcs
 * 7. PERPENDICULAR: Orthogonal foot from `anchor` onto a nearby vector line
 * 8. EDGE: Closest point along a vector line or circle/arc circumference
 * 9. Fallback raster Sobel corner/edge detector for scanned PDFs and photos
 */
export function findMagneticSnap(
  rawNorm: NormalizedPoint,
  sourceCanvas: HTMLCanvasElement | null,
  measurements: MeasurementItem[],
  calibration: PageCalibration | undefined,
  vectorSegments: PdfVectorSegment[],
  intersections: NormalizedPoint[],
  anchor: NormalizedPoint | null,
  pageWidthScreenPx: number,
  pageHeightScreenPx: number,
  screenTolerancePx = 15,
  spatialIndex?: SpatialIndexLike,
  hiddenLayerIndices?: ReadonlySet<number>,
  curvePrimitives?: CadCurvePrimitive[],
  geometrySnapEnabled = false,
  centerlineSegmentsPool?: PdfVectorSegment[],
  stopAtCrossLines = true,
  centerlineMaxSearchIso?: number,
  ductLayerOptions?: {
    ductLayersOnly?: boolean;
    layers?: readonly CadLayerInfo[];
    layerRoles?: ProjectLayerRolesMap;
  }
): SnapResult | null {
  const rawScreenX = rawNorm.x * pageWidthScreenPx;
  const rawScreenY = rawNorm.y * pageHeightScreenPx;
  const hasHiddenLayers = Boolean(hiddenLayerIndices && hiddenLayerIndices.size > 0);

  // 1. Existing measurement & calibration vertices (measurement vertices preferred on tight ties)
  let bestMeasVertex: NormalizedPoint | null = null;
  let bestMeasDist = screenTolerancePx;
  let bestCalVertex: NormalizedPoint | null = null;
  let bestCalDist = screenTolerancePx;

  for (const m of measurements) {
    for (const p of m.points) {
      const d = Math.hypot(
        rawScreenX - p.x * pageWidthScreenPx,
        rawScreenY - p.y * pageHeightScreenPx
      );
      if (d < bestMeasDist) {
        bestMeasDist = d;
        bestMeasVertex = p;
      }
    }
  }

  if (calibration) {
    for (const p of [calibration.p1, calibration.p2]) {
      const d = Math.hypot(
        rawScreenX - p.x * pageWidthScreenPx,
        rawScreenY - p.y * pageHeightScreenPx
      );
      if (d < bestCalDist) {
        bestCalDist = d;
        bestCalVertex = p;
      }
    }
  }

  let bestVertex: NormalizedPoint | null = bestMeasVertex;
  let bestVertexDist = bestMeasDist;
  if (bestCalVertex && (!bestMeasVertex || bestCalDist + 1.5 < bestMeasDist)) {
    bestVertex = bestCalVertex;
    bestVertexDist = bestCalDist;
  }

  const vertexPriorityTol = Math.min(screenTolerancePx * 0.65, 9);
  if (bestVertex && (!geometrySnapEnabled || bestVertexDist <= vertexPriorityTol)) {
    return { point: bestVertex, kind: 'VERTEX' };
  }

  if (geometrySnapEnabled) {
    const aspect = pageWidthScreenPx / Math.max(1, pageHeightScreenPx);
    const pool =
      centerlineSegmentsPool && centerlineSegmentsPool.length > 0
        ? centerlineSegmentsPool
        : vectorSegments;
    const clResult = resolveSnapToGeometryCenterline(pool, rawNorm, {
      aspectRatio: aspect,
      hiddenLayerIndices,
      layers: ductLayerOptions?.layers,
      layerRoles: ductLayerOptions?.layerRoles,
      ductLayersOnly: ductLayerOptions?.ductLayersOnly,
      spatialIndex: pool === vectorSegments ? spatialIndex : undefined,
      sourceCanvas,
      maxSearchIso:
        centerlineMaxSearchIso ??
        Math.min(0.02, (screenTolerancePx * 1.8) / Math.max(1, pageHeightScreenPx)),
      disableBoundaryTrim: !stopAtCrossLines,
    });
    if (clResult) {
      let finalPoint = clResult.snappedPoint;
      let stopBoundary = undefined;
      if (stopAtCrossLines) {
        const stopTolPx = Math.max(16, screenTolerancePx * 1.15);
        const candidates = [clResult.startBoundary, clResult.endBoundary].filter(
          (b): b is NonNullable<typeof b> => Boolean(b)
        );
        let bestStopDist = stopTolPx;
        for (const b of candidates) {
          const d = Math.hypot(
            rawScreenX - b.stopPoint.x * pageWidthScreenPx,
            rawScreenY - b.stopPoint.y * pageHeightScreenPx
          );
          if (d <= bestStopDist) {
            bestStopDist = d;
            finalPoint = b.stopPoint;
            stopBoundary = b;
          }
        }
      }
      return {
        point: finalPoint,
        kind: 'CENTERLINE',
        centerlineResult: clResult,
        ...(stopBoundary ? { stopBoundary } : {}),
      };
    }
  }

  if (bestVertex) {
    return { point: bestVertex, kind: 'VERTEX' };
  }

  // 1b. Existing measurement segments (closest point & midpoint along any drawn line/duct/polygon)
  // so users can branch/continue seamlessly from ANY point on an existing line even without CAD vectors underneath.
  let bestMeasMid: NormalizedPoint | null = null;
  let bestMeasMidDist = Math.min(screenTolerancePx * 0.72, 11);
  let bestMeasEdge: NormalizedPoint | null = null;
  let bestMeasEdgeDist = Math.min(screenTolerancePx * 0.85, 13);
  const measAspect = pageWidthScreenPx / Math.max(1, pageHeightScreenPx);

  for (const m of measurements) {
    if (m.points.length < 2 || m.type === 'NOTE') continue;
    const isClosed = m.type === 'AREA' || Boolean(m.curveMeta?.closed);
    const segTotal = isClosed ? m.points.length : m.points.length - 1;
    for (let i = 0; i < segTotal; i++) {
      const a = m.points[i];
      const b = m.points[(i + 1) % m.points.length];
      const mx = (a.x + b.x) * 0.5;
      const my = (a.y + b.y) * 0.5;
      const dm = Math.hypot(
        rawScreenX - mx * pageWidthScreenPx,
        rawScreenY - my * pageHeightScreenPx
      );
      if (dm < bestMeasMidDist) {
        bestMeasMidDist = dm;
        bestMeasMid = { x: mx, y: my };
      }

      const segCurve = m.ductMeta?.segmentCurves?.find((c) => c.segmentIndex === i);
      if (segCurve?.kind === 'ELBOW_ARC' && segCurve.apex) {
        const arcSamples = solveCircularArcFromThreePoints(
          a,
          segCurve.apex,
          b,
          measAspect
        ).samplePoints(12);
        for (let k = 0; k < arcSamples.length - 1; k++) {
          const cl = closestPointOnSegment(
            rawScreenX,
            rawScreenY,
            arcSamples[k].x * pageWidthScreenPx,
            arcSamples[k].y * pageHeightScreenPx,
            arcSamples[k + 1].x * pageWidthScreenPx,
            arcSamples[k + 1].y * pageHeightScreenPx
          );
          if (cl.dist < bestMeasEdgeDist) {
            bestMeasEdgeDist = cl.dist;
            bestMeasEdge = {
              x: cl.x / pageWidthScreenPx,
              y: cl.y / pageHeightScreenPx,
            };
          }
        }
      } else {
        const cl = closestPointOnSegment(
          rawScreenX,
          rawScreenY,
          a.x * pageWidthScreenPx,
          a.y * pageHeightScreenPx,
          b.x * pageWidthScreenPx,
          b.y * pageHeightScreenPx
        );
        if (cl.dist < bestMeasEdgeDist) {
          bestMeasEdgeDist = cl.dist;
          bestMeasEdge = {
            x: cl.x / pageWidthScreenPx,
            y: cl.y / pageHeightScreenPx,
          };
        }
      }
    }
  }

  const radNormX = (screenTolerancePx * 1.35) / Math.max(1, pageWidthScreenPx);
  const radNormY = (screenTolerancePx * 1.35) / Math.max(1, pageHeightScreenPx);

  const rawCandidateSegments = spatialIndex
    ? spatialIndex.querySegmentsNear(rawNorm, radNormX, radNormY)
    : vectorSegments;

  const candidateSegments = hasHiddenLayers
    ? rawCandidateSegments.filter(
        (seg) => seg.layerIndex === undefined || !hiddenLayerIndices!.has(seg.layerIndex)
      )
    : rawCandidateSegments;

  const candidateIntersections = spatialIndex
    ? spatialIndex.queryIntersectionsNear(rawNorm, radNormX, radNormY)
    : intersections;

  // 2. Vector Intersections: combine precomputed hits + real-time local grid intersection solver
  //    so 100k+ vector DWG sheets snap at EVERY crossing, respecting hidden layers.
  let bestInter: NormalizedPoint | null = null;
  let bestInterDist = screenTolerancePx;

  if (candidateIntersections.length > 0 && (!hasHiddenLayers || candidateSegments.length > 0)) {
    for (const pt of candidateIntersections) {
      const px = pt.x * pageWidthScreenPx;
      const py = pt.y * pageHeightScreenPx;
      const d = Math.hypot(rawScreenX - px, rawScreenY - py);
      if (d >= bestInterDist) continue;
      if (hasHiddenLayers) {
        let onVisibleSeg = false;
        for (const seg of candidateSegments) {
          const distToSeg = pointToSegmentDistancePx(
            px,
            py,
            seg.p1.x * pageWidthScreenPx,
            seg.p1.y * pageHeightScreenPx,
            seg.p2.x * pageWidthScreenPx,
            seg.p2.y * pageHeightScreenPx
          );
          if (distToSeg <= 3) {
            onVisibleSeg = true;
            break;
          }
        }
        if (!onVisibleSeg) continue;
      }
      bestInterDist = d;
      bestInter = pt;
    }
  }

  // Real-time local pairwise crossing check among nearest visible candidate segments
  if (candidateSegments.length >= 2) {
    interface NearbyCrossSeg {
      a1x: number;
      a1y: number;
      a2x: number;
      a2y: number;
      distSq: number;
    }
    const nearbyCross: NearbyCrossSeg[] = [];
    for (let i = 0; i < candidateSegments.length; i++) {
      const a = candidateSegments[i];
      const a1x = a.p1.x * pageWidthScreenPx;
      const a1y = a.p1.y * pageHeightScreenPx;
      const a2x = a.p2.x * pageWidthScreenPx;
      const a2y = a.p2.y * pageHeightScreenPx;
      const aMinX = Math.min(a1x, a2x) - screenTolerancePx;
      const aMaxX = Math.max(a1x, a2x) + screenTolerancePx;
      const aMinY = Math.min(a1y, a2y) - screenTolerancePx;
      const aMaxY = Math.max(a1y, a2y) + screenTolerancePx;
      if (rawScreenX < aMinX || rawScreenX > aMaxX || rawScreenY < aMinY || rawScreenY > aMaxY) {
        continue;
      }
      const d = pointToSegmentDistancePx(rawScreenX, rawScreenY, a1x, a1y, a2x, a2y);
      nearbyCross.push({ a1x, a1y, a2x, a2y, distSq: d });
    }
    if (nearbyCross.length > 48) {
      nearbyCross.sort((x, y) => x.distSq - y.distSq);
    }
    const localCap = Math.min(nearbyCross.length, 48);
    for (let i = 0; i < localCap; i++) {
      const a = nearbyCross[i];
      for (let j = i + 1; j < localCap; j++) {
        const b = nearbyCross[j];
        if (
          Math.max(a.a1x, a.a2x) < Math.min(b.a1x, b.a2x) ||
          Math.max(b.a1x, b.a2x) < Math.min(a.a1x, a.a2x) ||
          Math.max(a.a1y, a.a2y) < Math.min(b.a1y, b.a2y) ||
          Math.max(b.a1y, b.a2y) < Math.min(a.a1y, a.a2y)
        ) {
          continue;
        }
        const crossing = computeLocalSegmentCrossing(
          a.a1x,
          a.a1y,
          a.a2x,
          a.a2y,
          b.a1x,
          b.a1y,
          b.a2x,
          b.a2y
        );
        if (!crossing) continue;
        const d = Math.hypot(rawScreenX - crossing.x, rawScreenY - crossing.y);
        if (d < bestInterDist) {
          bestInterDist = d;
          bestInter = {
            x: crossing.x / pageWidthScreenPx,
            y: crossing.y / pageHeightScreenPx,
          };
        }
      }
    }
  }

  if (bestInter) {
    return { point: bestInter, kind: 'INTERSECTION' };
  }

  // Filter nearby analytical CAD circles/arcs if present
  const visibleCurves =
    curvePrimitives && curvePrimitives.length > 0
      ? queryCandidateCurves(curvePrimitives, rawNorm, radNormX * 4 + 0.05, radNormY * 4 + 0.05).filter(
          (c) => !hasHiddenLayers || c.layerIndex === undefined || !hiddenLayerIndices!.has(c.layerIndex)
        )
      : [];

  // 2b. Analytical Circle/Arc CENTER when cursor is directly over the center
  let bestCenter: NormalizedPoint | null = null;
  let bestCenterDist = screenTolerancePx;
  let bestQuadrant: NormalizedPoint | null = null;
  let bestQuadrantDist = screenTolerancePx;
  let bestTangent: NormalizedPoint | null = null;
  let bestTangentDist = screenTolerancePx;
  let bestCurveEdge: NormalizedPoint | null = null;
  let bestCurveEdgeDist = screenTolerancePx * 0.9;

  if (visibleCurves.length > 0) {
    const QUAD_ANGLES = [0, Math.PI * 0.5, Math.PI, Math.PI * 1.5];
    for (const c of visibleCurves) {
      const cxS = c.cx * pageWidthScreenPx;
      const cyS = c.cy * pageHeightScreenPx;
      const rxS = c.rx * pageWidthScreenPx;
      const ryS = c.ry * pageHeightScreenPx;
      const rS = (rxS + ryS) * 0.5;
      if (rS < 2) continue;

      const distToCenter = Math.hypot(rawScreenX - cxS, rawScreenY - cyS);
      if (distToCenter < bestCenterDist) {
        bestCenterDist = distToCenter;
        bestCenter = { x: c.cx, y: c.cy };
      }

      // Skip curve perimeter checks if cursor is far outside bounding ring
      if (distToCenter > Math.max(rxS, ryS) + screenTolerancePx * 1.4) continue;

      // Cardinal quadrants (0°, 90°, 180°, 270°) in world angle (screen Y-down => -sin)
      for (const qa of QUAD_ANGLES) {
        if (c.kind === 'ARC' && !isWorldAngleOnArc(qa, c.startAngle, c.endAngle)) continue;
        const qxS = cxS + Math.cos(qa) * rxS;
        const qyS = cyS - Math.sin(qa) * ryS;
        const dq = Math.hypot(rawScreenX - qxS, rawScreenY - qyS);
        if (dq < bestQuadrantDist) {
          bestQuadrantDist = dq;
          bestQuadrant = {
            x: c.cx + Math.cos(qa) * c.rx,
            y: c.cy - Math.sin(qa) * c.ry,
          };
        }
      }

      // Tangent snap from anchor point onto circle/arc
      if (anchor) {
        const axS = anchor.x * pageWidthScreenPx;
        const ayS = anchor.y * pageHeightScreenPx;
        const dx = axS - cxS;
        const dy = ayS - cyS;
        const d = Math.hypot(dx, dy);
        if (d > rS + 1) {
          const baseAng = Math.atan2(-dy, dx); // world Y-up angle from center to anchor
          const alpha = Math.acos(Math.min(1, rS / d));
          for (const tangWorldAng of [baseAng + alpha, baseAng - alpha]) {
            if (c.kind === 'ARC' && !isWorldAngleOnArc(tangWorldAng, c.startAngle, c.endAngle)) {
              continue;
            }
            const txS = cxS + Math.cos(tangWorldAng) * rxS;
            const tyS = cyS - Math.sin(tangWorldAng) * ryS;
            const dt = Math.hypot(rawScreenX - txS, rawScreenY - tyS);
            if (dt < bestTangentDist) {
              bestTangentDist = dt;
              bestTangent = {
                x: c.cx + Math.cos(tangWorldAng) * c.rx,
                y: c.cy - Math.sin(tangWorldAng) * c.ry,
              };
            }
          }
        }
      }

      // True analytical perimeter edge snap on circle/arc
      if (distToCenter > 1e-3) {
        const worldAng = Math.atan2(-(rawScreenY - cyS), rawScreenX - cxS);
        if (c.kind === 'CIRCLE' || isWorldAngleOnArc(worldAng, c.startAngle, c.endAngle)) {
          const exS = cxS + Math.cos(worldAng) * rxS;
          const eyS = cyS - Math.sin(worldAng) * ryS;
          const de = Math.hypot(rawScreenX - exS, rawScreenY - eyS);
          if (de < bestCurveEdgeDist) {
            bestCurveEdgeDist = de;
            bestCurveEdge = {
              x: c.cx + Math.cos(worldAng) * c.rx,
              y: c.cy - Math.sin(worldAng) * c.ry,
            };
          }
        }
      }
    }
  }

  if (bestCenter) {
    return { point: bestCenter, kind: 'CENTER' };
  }

  // 3. Vector Endpoints (Corners), Circle/Arc Quadrants, & Midpoints
  if (candidateSegments.length > 0 || bestQuadrant) {
    let bestCorner: NormalizedPoint | null = null;
    let bestCornerSeg: PdfVectorSegment | undefined;
    let bestCornerDist = screenTolerancePx;

    let bestMid: NormalizedPoint | null = null;
    let bestMidSeg: PdfVectorSegment | undefined;
    let bestMidDist = screenTolerancePx * 0.85;

    for (const seg of candidateSegments) {
      const d1 = Math.hypot(
        rawScreenX - seg.p1.x * pageWidthScreenPx,
        rawScreenY - seg.p1.y * pageHeightScreenPx
      );
      if (d1 < bestCornerDist) {
        bestCornerDist = d1;
        bestCorner = seg.p1;
        bestCornerSeg = seg;
      }

      const d2 = Math.hypot(
        rawScreenX - seg.p2.x * pageWidthScreenPx,
        rawScreenY - seg.p2.y * pageHeightScreenPx
      );
      if (d2 < bestCornerDist) {
        bestCornerDist = d2;
        bestCorner = seg.p2;
        bestCornerSeg = seg;
      }

      const mx = (seg.p1.x + seg.p2.x) / 2;
      const my = (seg.p1.y + seg.p2.y) / 2;
      const dm = Math.hypot(
        rawScreenX - mx * pageWidthScreenPx,
        rawScreenY - my * pageHeightScreenPx
      );
      if (dm < bestMidDist) {
        bestMidDist = dm;
        bestMid = { x: mx, y: my };
        bestMidSeg = seg;
      }
    }

    const preferDirectMidpoint =
      Boolean(bestMid) &&
      bestMidDist <= 4 &&
      (!bestCorner || bestCornerDist > Math.max(5.5, bestMidDist + 2.5)) &&
      (!bestQuadrant || bestQuadrantDist > Math.max(5.5, bestMidDist + 2.5));
    if (preferDirectMidpoint && bestMid) {
      return { point: bestMid, kind: 'MIDPOINT', snappedSegment: bestMidSeg };
    }

    if (bestCorner && (!bestQuadrant || bestCornerDist <= bestQuadrantDist)) {
      return { point: bestCorner, kind: 'CORNER', snappedSegment: bestCornerSeg };
    }

    if (bestQuadrant) {
      return { point: bestQuadrant, kind: 'QUADRANT' };
    }

    if (bestMid) {
      return { point: bestMid, kind: 'MIDPOINT', snappedSegment: bestMidSeg };
    }

    if (bestTangent) {
      return { point: bestTangent, kind: 'TANGENT' };
    }

    // 4. Perpendicular foot from anchor onto vector segment
    if (anchor) {
      const axS = anchor.x * pageWidthScreenPx;
      const ayS = anchor.y * pageHeightScreenPx;
      let bestPerp: NormalizedPoint | null = null;
      let bestPerpSeg: PdfVectorSegment | undefined;
      let bestPerpDist = screenTolerancePx;

      for (const seg of candidateSegments) {
        const s1x = seg.p1.x * pageWidthScreenPx;
        const s1y = seg.p1.y * pageHeightScreenPx;
        const s2x = seg.p2.x * pageWidthScreenPx;
        const s2y = seg.p2.y * pageHeightScreenPx;
        const foot = closestPointOnSegment(axS, ayS, s1x, s1y, s2x, s2y);
        if (foot.t > 0.02 && foot.t < 0.98) {
          const cursorDistToFoot = Math.hypot(rawScreenX - foot.x, rawScreenY - foot.y);
          if (cursorDistToFoot < bestPerpDist) {
            bestPerpDist = cursorDistToFoot;
            bestPerp = {
              x: foot.x / pageWidthScreenPx,
              y: foot.y / pageHeightScreenPx,
            };
            bestPerpSeg = seg;
          }
        }
      }
      if (bestPerp) {
        return { point: bestPerp, kind: 'PERPENDICULAR', snappedSegment: bestPerpSeg };
      }
    }

    // 5. Closest point along PDF/CAD vector line edge or analytical curve circumference
    let bestEdge: NormalizedPoint | null = bestCurveEdge;
    let bestEdgeSeg: PdfVectorSegment | undefined;
    let bestEdgeDist = bestCurveEdge ? bestCurveEdgeDist : screenTolerancePx * 0.85;

    for (const seg of candidateSegments) {
      const closest = closestPointOnSegment(
        rawScreenX,
        rawScreenY,
        seg.p1.x * pageWidthScreenPx,
        seg.p1.y * pageHeightScreenPx,
        seg.p2.x * pageWidthScreenPx,
        seg.p2.y * pageHeightScreenPx
      );
      if (closest.dist < bestEdgeDist) {
        bestEdgeDist = closest.dist;
        bestEdge = {
          x: closest.x / pageWidthScreenPx,
          y: closest.y / pageHeightScreenPx,
        };
        bestEdgeSeg = seg;
      }
    }
    if (bestEdge) {
      return { point: bestEdge, kind: 'EDGE', snappedSegment: bestEdgeSeg };
    }
  } else if (bestTangent) {
    return { point: bestTangent, kind: 'TANGENT' };
  } else if (bestCurveEdge) {
    return { point: bestCurveEdge, kind: 'EDGE' };
  }

  if (bestMeasMid) {
    return { point: bestMeasMid, kind: 'MIDPOINT' };
  }
  if (bestMeasEdge) {
    return { point: bestMeasEdge, kind: 'EDGE' };
  }

  // 6. Raster pixel corner/edge fallback ONLY for scanned PDFs and photos (no vector CAD geometry)
  if (vectorSegments.length > 0 || !sourceCanvas) return null;
  const ctx = sourceCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  const cw = sourceCanvas.width;
  const ch = sourceCanvas.height;
  const cx = Math.round(rawNorm.x * cw);
  const cy = Math.round(rawNorm.y * ch);

  const scaleToCanvas = cw / Math.max(1, pageWidthScreenPx);
  const radius = Math.max(8, Math.min(20, Math.round(screenTolerancePx * scaleToCanvas)));
  const x0 = Math.max(1, cx - radius);
  const y0 = Math.max(1, cy - radius);
  const x1 = Math.min(cw - 2, cx + radius);
  const y1 = Math.min(ch - 2, cy + radius);
  const pw = x1 - x0 + 1;
  const ph = y1 - y0 + 1;
  if (pw < 5 || ph < 5) return null;

  let imgData: ImageData;
  try {
    imgData = ctx.getImageData(x0 - 1, y0 - 1, pw + 2, ph + 2);
  } catch {
    return null;
  }

  const data = imgData.data;
  const stride = pw + 2;
  const lum = new Float32Array((pw + 2) * (ph + 2));
  for (let i = 0; i < lum.length; i++) {
    const o = i * 4;
    lum[i] = 0.299 * data[o] + 0.587 * data[o + 1] + 0.114 * data[o + 2];
  }

  let bestCornerScore = 0;
  let bestCornerX = cx;
  let bestCornerY = cy;

  let bestEdgeScore = 0;
  let bestEdgeX = cx;
  let bestEdgeY = cy;

  for (let ly = 1; ly <= ph; ly++) {
    for (let lx = 1; lx <= pw; lx++) {
      const idx = ly * stride + lx;
      const gx = Math.abs(lum[idx + 1] - lum[idx - 1]);
      const gy = Math.abs(lum[idx + stride] - lum[idx - stride]);
      const gradMag = gx + gy;
      if (gradMag < 40) continue;

      const worldX = x0 - 1 + lx;
      const worldY = y0 - 1 + ly;
      const distCanvas = Math.hypot(worldX - cx, worldY - cy);
      if (distCanvas > radius) continue;

      const proximityWeight = 1 - (distCanvas / (radius + 1)) * 0.45;
      const cornerResponse = Math.min(gx, gy) * 2.2 * proximityWeight;
      if (cornerResponse > bestCornerScore) {
        bestCornerScore = cornerResponse;
        bestCornerX = worldX;
        bestCornerY = worldY;
      }

      const edgeResponse = gradMag * proximityWeight;
      if (edgeResponse > bestEdgeScore) {
        bestEdgeScore = edgeResponse;
        bestEdgeX = worldX;
        bestEdgeY = worldY;
      }
    }
  }

  if (bestCornerScore > 70) {
    return {
      point: { x: bestCornerX / cw, y: bestCornerY / ch },
      kind: 'CORNER',
    };
  }

  if (bestEdgeScore > 56) {
    return {
      point: { x: bestEdgeX / cw, y: bestEdgeY / ch },
      kind: 'EDGE',
    };
  }

  return null;
}

export function findClosestPdfHint(
  p1: NormalizedPoint,
  p2: NormalizedPoint,
  hints: PdfDimensionTextHint[]
): PdfDimensionTextHint | null {
  if (!hints || hints.length === 0) return null;
  const mx = (p1.x + p2.x) / 2;
  const my = (p1.y + p2.y) / 2;

  let best: PdfDimensionTextHint | null = null;
  let bestDist = 0.22;

  for (const h of hints) {
    const d = Math.hypot(h.x - mx, h.y - my);
    if (d < bestDist) {
      bestDist = d;
      best = h;
    }
  }
  return best;
}

/**
 * Finds the closest extracted PDF vector segment under the pointer for live hover length preview
 * and 1-tap line selection (returns null if pointer is outside tolerancePx).
 */
export function findHoveredVectorSegment(
  rawNorm: NormalizedPoint,
  vectorSegments: PdfVectorSegment[],
  pageWidthScreenPx: number,
  pageHeightScreenPx: number,
  tolerancePx = 12,
  spatialIndex?: SpatialIndexLike,
  hiddenLayerIndices?: ReadonlySet<number>
): { segment: PdfVectorSegment; distPx: number; t: number } | null {
  if (!vectorSegments || vectorSegments.length === 0) return null;
  const sx = rawNorm.x * pageWidthScreenPx;
  const sy = rawNorm.y * pageHeightScreenPx;
  const hasHiddenLayers = Boolean(hiddenLayerIndices && hiddenLayerIndices.size > 0);

  const radNormX = (tolerancePx * 1.35) / Math.max(1, pageWidthScreenPx);
  const radNormY = (tolerancePx * 1.35) / Math.max(1, pageHeightScreenPx);
  const candidates = spatialIndex
    ? spatialIndex.querySegmentsNear(rawNorm, radNormX, radNormY)
    : vectorSegments;

  let bestSeg: PdfVectorSegment | null = null;
  let bestDist = tolerancePx;
  let bestT = 0.5;

  for (const seg of candidates) {
    if (hasHiddenLayers && seg.layerIndex !== undefined && hiddenLayerIndices!.has(seg.layerIndex)) {
      continue;
    }
    const ax = seg.p1.x * pageWidthScreenPx;
    const ay = seg.p1.y * pageHeightScreenPx;
    const bx = seg.p2.x * pageWidthScreenPx;
    const by = seg.p2.y * pageHeightScreenPx;
    const segLen = Math.hypot(bx - ax, by - ay);
    if (segLen < 2) continue;
    const res = closestPointOnSegment(sx, sy, ax, ay, bx, by);
    if (res.dist < bestDist) {
      bestDist = res.dist;
      bestSeg = seg;
      bestT = res.t;
    }
  }

  return bestSeg ? { segment: bestSeg, distPx: bestDist, t: bestT } : null;
}

export interface HoveredVectorShapeHit {
  shape: CadDetectedShape;
  distPx: number;
  hitKind: 'EDGE' | 'INTERIOR';
}

interface CachedShapeGrid {
  gridSize: number;
  cells: Map<number, number[]>;
  oversized: number[];
}

const shapeGridCache = new WeakMap<CadDetectedShape[], CachedShapeGrid>();

function getShapeSpatialGrid(vectorShapes: CadDetectedShape[]): CachedShapeGrid {
  const cached = shapeGridCache.get(vectorShapes);
  if (cached) return cached;

  const gridSize = 64;
  const cells = new Map<number, number[]>();
  const oversized: number[] = [];

  const clampCell = (v: number) =>
    !Number.isFinite(v) ? 0 : Math.max(0, Math.min(gridSize - 1, Math.floor(v * gridSize)));

  for (let i = 0; i < vectorShapes.length; i++) {
    const s = vectorShapes[i];
    const minCx = clampCell(s.minX);
    const maxCx = clampCell(s.maxX);
    const minCy = clampCell(s.minY);
    const maxCy = clampCell(s.maxY);
    const spanCells = (maxCx - minCx + 1) * (maxCy - minCy + 1);
    if (spanCells > 196) {
      oversized.push(i);
      continue;
    }
    for (let cy = minCy; cy <= maxCy; cy++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const key = cy * gridSize + cx;
        let bucket = cells.get(key);
        if (!bucket) {
          bucket = [];
          cells.set(key, bucket);
        }
        bucket.push(i);
      }
    }
  }

  const built: CachedShapeGrid = { gridSize, cells, oversized };
  shapeGridCache.set(vectorShapes, built);
  return built;
}

function queryCandidateShapeIndices(
  vectorShapes: CadDetectedShape[],
  rawNorm: NormalizedPoint,
  marginX: number,
  marginY: number
): number[] | null {
  if (vectorShapes.length < 48) return null;
  const grid = getShapeSpatialGrid(vectorShapes);
  const gs = grid.gridSize;
  const clampCell = (v: number) =>
    !Number.isFinite(v) ? 0 : Math.max(0, Math.min(gs - 1, Math.floor(v * gs)));
  const minCx = clampCell(rawNorm.x - marginX);
  const maxCx = clampCell(rawNorm.x + marginX);
  const minCy = clampCell(rawNorm.y - marginY);
  const maxCy = clampCell(rawNorm.y + marginY);

  const seen = new Set<number>();
  const out: number[] = [];
  for (let cy = minCy; cy <= maxCy; cy++) {
    for (let cx = minCx; cx <= maxCx; cx++) {
      const bucket = grid.cells.get(cy * gs + cx);
      if (!bucket) continue;
      for (let b = 0; b < bucket.length; b++) {
        const idx = bucket[b];
        if (!seen.has(idx)) {
          seen.add(idx);
          out.push(idx);
        }
      }
    }
  }
  for (let i = 0; i < grid.oversized.length; i++) {
    const idx = grid.oversized[i];
    if (!seen.has(idx)) {
      seen.add(idx);
      out.push(idx);
    }
  }
  return out;
}

/**
 * Finds the best detected multi-segment polyline or closed polygon under the pointer/crosshair.
 * Edge hits within `tolerancePx` take precedence over interior containment; among interior hits,
 * the tightest enclosing polygon wins.
 */
export function findHoveredVectorShape(
  rawNorm: NormalizedPoint,
  vectorShapes: CadDetectedShape[] | undefined,
  pageWidthScreenPx: number,
  pageHeightScreenPx: number,
  tolerancePx = 12,
  hiddenLayerIndices?: ReadonlySet<number>,
  preferInterior = true
): HoveredVectorShapeHit | null {
  if (!vectorShapes || vectorShapes.length === 0) return null;

  const sx = rawNorm.x * pageWidthScreenPx;
  const sy = rawNorm.y * pageHeightScreenPx;
  const marginX = (tolerancePx + 4) / Math.max(1, pageWidthScreenPx);
  const marginY = (tolerancePx + 4) / Math.max(1, pageHeightScreenPx);
  const hasHiddenLayers = Boolean(hiddenLayerIndices && hiddenLayerIndices.size > 0);

  let bestEdgeShape: CadDetectedShape | null = null;
  let bestEdgeDist = tolerancePx;
  let bestEdgeBBoxArea = Infinity;

  let bestInteriorShape: CadDetectedShape | null = null;
  let bestInteriorArea = Infinity;

  const candidateIndices = queryCandidateShapeIndices(vectorShapes, rawNorm, marginX, marginY);
  const loopCount = candidateIndices ? candidateIndices.length : vectorShapes.length;

  for (let k = 0; k < loopCount; k++) {
    const shape = candidateIndices ? vectorShapes[candidateIndices[k]] : vectorShapes[k];
    if (
      hasHiddenLayers &&
      shape.layerIndex !== undefined &&
      hiddenLayerIndices!.has(shape.layerIndex)
    ) {
      continue;
    }

    if (
      rawNorm.x < shape.minX - marginX ||
      rawNorm.x > shape.maxX + marginX ||
      rawNorm.y < shape.minY - marginY ||
      rawNorm.y > shape.maxY + marginY
    ) {
      continue;
    }

    const pts = shape.points;
    const segCount = shape.closed ? pts.length : pts.length - 1;
    let minDist = Infinity;
    let minXScreen = Infinity;
    let maxXScreen = -Infinity;
    let minYScreen = Infinity;
    let maxYScreen = -Infinity;

    for (let i = 0; i < pts.length; i++) {
      const px = pts[i].x * pageWidthScreenPx;
      const py = pts[i].y * pageHeightScreenPx;
      if (px < minXScreen) minXScreen = px;
      if (px > maxXScreen) maxXScreen = px;
      if (py < minYScreen) minYScreen = py;
      if (py > maxYScreen) maxYScreen = py;
    }

    // Skip sub-pixel shapes only when tiny (< 4px screen span)
    if (Math.hypot(maxXScreen - minXScreen, maxYScreen - minYScreen) < 4) {
      continue;
    }

    for (let i = 0; i < segCount; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      const d = pointToSegmentDistancePx(
        sx,
        sy,
        a.x * pageWidthScreenPx,
        a.y * pageHeightScreenPx,
        b.x * pageWidthScreenPx,
        b.y * pageHeightScreenPx
      );
      if (d < minDist) minDist = d;
    }

    const bboxArea = Math.max(1e-8, (shape.maxX - shape.minX) * (shape.maxY - shape.minY));

    if (minDist <= tolerancePx) {
      const significantlyCloser = minDist + 1.5 < bestEdgeDist;
      const comparable = Math.abs(minDist - bestEdgeDist) <= 1.5;
      if (
        !bestEdgeShape ||
        significantlyCloser ||
        (comparable &&
          ((shape.closed && !bestEdgeShape.closed) ||
            (shape.closed === bestEdgeShape.closed && bboxArea < bestEdgeBBoxArea)))
      ) {
        bestEdgeShape = shape;
        bestEdgeDist = minDist;
        bestEdgeBBoxArea = bboxArea;
      }
      continue;
    }

    if (
      preferInterior &&
      shape.closed &&
      pts.length >= 3 &&
      rawNorm.x >= shape.minX &&
      rawNorm.x <= shape.maxX &&
      rawNorm.y >= shape.minY &&
      rawNorm.y <= shape.maxY &&
      (bboxArea < 0.88 || vectorShapes.length < 6) &&
      isPointInPolygonNorm(rawNorm, pts)
    ) {
      if (bboxArea < bestInteriorArea) {
        bestInteriorArea = bboxArea;
        bestInteriorShape = shape;
      }
    }
  }

  if (bestEdgeShape) {
    return { shape: bestEdgeShape, distPx: bestEdgeDist, hitKind: 'EDGE' };
  }
  if (bestInteriorShape) {
    return { shape: bestInteriorShape, distPx: 0, hitKind: 'INTERIOR' };
  }
  return null;
}

export interface CanvasLayerPickResult {
  layerIndex: number;
  distPx: number;
  source: 'SHAPE' | 'SEGMENT' | 'GPU_LINE' | 'GPU_FILL';
}

/**
 * Resolves the closest visible CAD layer under a tapped normalized canvas point.
 * Checks detected shapes first, then vector segments (including short lines >= 2px),
 * and optionally scans DWG GPU line/fill buffers so every entity type can be picked.
 */
export function findLayerAtCanvasPoint(
  rawNorm: NormalizedPoint,
  pageWidthScreenPx: number,
  pageHeightScreenPx: number,
  options: {
    vectorSegments?: PdfVectorSegment[];
    vectorShapes?: CadDetectedShape[];
    spatialIndex?: SpatialIndexLike;
    hiddenLayerIndices?: ReadonlySet<number>;
    tolerancePx?: number;
    gpuLineCoords?: Float32Array;
    gpuLineLayers?: Uint16Array;
    gpuLineVertexCount?: number;
    gpuFillCoords?: Float32Array;
    gpuFillLayers?: Uint16Array;
    gpuFillVertexCount?: number;
  }
): CanvasLayerPickResult | null {
  const tol = options.tolerancePx ?? 16;
  const hidden = options.hiddenLayerIndices;
  const hasHidden = Boolean(hidden && hidden.size > 0);
  const safeW = Math.max(1, pageWidthScreenPx);
  const safeH = Math.max(1, pageHeightScreenPx);
  const sx = rawNorm.x * safeW;
  const sy = rawNorm.y * safeH;

  let bestSegLayer: number | undefined;
  let bestSegDist = tol;

  if (options.vectorSegments && options.vectorSegments.length > 0) {
    const radNormX = (tol * 1.4) / safeW;
    const radNormY = (tol * 1.4) / safeH;
    const candidates = options.spatialIndex
      ? options.spatialIndex.querySegmentsNear(rawNorm, radNormX, radNormY)
      : options.vectorSegments;

    for (const seg of candidates) {
      if (seg.layerIndex === undefined) continue;
      if (hasHidden && hidden!.has(seg.layerIndex)) continue;
      const ax = seg.p1.x * safeW;
      const ay = seg.p1.y * safeH;
      const bx = seg.p2.x * safeW;
      const by = seg.p2.y * safeH;
      if (Math.hypot(bx - ax, by - ay) < 2) continue;
      const res = closestPointOnSegment(sx, sy, ax, ay, bx, by);
      if (res.dist < bestSegDist) {
        bestSegDist = res.dist;
        bestSegLayer = seg.layerIndex;
      }
    }
  }

  // Also check GPU line buffer when available (captures short hatches, text frames, blocks missed by snap sampling)
  if (
    options.gpuLineCoords &&
    options.gpuLineLayers &&
    (options.gpuLineVertexCount ?? 0) >= 2
  ) {
    const segCount = Math.min(options.gpuLineLayers.length, (options.gpuLineVertexCount ?? 0) >> 1);
    const padX = (tol + 2) / safeW;
    const padY = (tol + 2) / safeH;
    const lc = options.gpuLineCoords;
    const ll = options.gpuLineLayers;
    for (let s = 0; s < segCount; s++) {
      const layerIdx = ll[s];
      if (hasHidden && hidden!.has(layerIdx)) continue;
      const o = s * 4;
      const x1 = lc[o];
      const y1 = lc[o + 1];
      const x2 = lc[o + 2];
      const y2 = lc[o + 3];
      const minX = x1 < x2 ? x1 : x2;
      const maxX = x1 > x2 ? x1 : x2;
      const minY = y1 < y2 ? y1 : y2;
      const maxY = y1 > y2 ? y1 : y2;
      if (
        rawNorm.x < minX - padX ||
        rawNorm.x > maxX + padX ||
        rawNorm.y < minY - padY ||
        rawNorm.y > maxY + padY
      ) {
        continue;
      }
      const d = pointToSegmentDistancePx(sx, sy, x1 * safeW, y1 * safeH, x2 * safeW, y2 * safeH);
      if (d < bestSegDist) {
        bestSegDist = d;
        bestSegLayer = layerIdx;
      }
    }
  }

  const shapeHit = findHoveredVectorShape(
    rawNorm,
    options.vectorShapes,
    safeW,
    safeH,
    tol,
    hidden,
    true
  );

  if (bestSegLayer !== undefined && (!shapeHit || bestSegDist <= shapeHit.distPx + 2)) {
    return {
      layerIndex: bestSegLayer,
      distPx: bestSegDist,
      source: options.vectorSegments?.some((s) => s.layerIndex === bestSegLayer) ? 'SEGMENT' : 'GPU_LINE',
    };
  }

  if (shapeHit && shapeHit.shape.layerIndex !== undefined) {
    return {
      layerIndex: shapeHit.shape.layerIndex,
      distPx: shapeHit.distPx,
      source: 'SHAPE',
    };
  }

  // Fallback: solid fills (SOLID/HATCH triangles)
  if (
    options.gpuFillCoords &&
    options.gpuFillLayers &&
    (options.gpuFillVertexCount ?? 0) >= 3
  ) {
    const triCount = Math.min(options.gpuFillLayers.length, Math.floor((options.gpuFillVertexCount ?? 0) / 3));
    const fc = options.gpuFillCoords;
    const fl = options.gpuFillLayers;
    for (let t = 0; t < triCount; t++) {
      const layerIdx = fl[t];
      if (hasHidden && hidden!.has(layerIdx)) continue;
      const o = t * 6;
      const ax = fc[o];
      const ay = fc[o + 1];
      const bx = fc[o + 2];
      const by = fc[o + 3];
      const cx = fc[o + 4];
      const cy = fc[o + 5];
      if (
        rawNorm.x < Math.min(ax, bx, cx) ||
        rawNorm.x > Math.max(ax, bx, cx) ||
        rawNorm.y < Math.min(ay, by, cy) ||
        rawNorm.y > Math.max(ay, by, cy)
      ) {
        continue;
      }
      const c1 = (bx - ax) * (rawNorm.y - ay) - (by - ay) * (rawNorm.x - ax);
      const c2 = (cx - bx) * (rawNorm.y - by) - (cy - by) * (rawNorm.x - bx);
      const c3 = (ax - cx) * (rawNorm.y - cy) - (ay - cy) * (rawNorm.x - cx);
      if ((c1 >= 0 && c2 >= 0 && c3 >= 0) || (c1 <= 0 && c2 <= 0 && c3 <= 0)) {
        return { layerIndex: layerIdx, distPx: 0, source: 'GPU_FILL' };
      }
    }
  }

  return bestSegLayer !== undefined
    ? { layerIndex: bestSegLayer, distPx: bestSegDist, source: 'SEGMENT' }
    : null;
}


