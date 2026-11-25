import {
  CadDetectedShape,
  MeasurementItem,
  NormalizedPoint,
  PageCalibration,
  PdfDimensionTextHint,
  PdfVectorSegment,
  SnapResult,
  SpatialIndexLike,
} from '../types/scalemeter';
import { isPointInPolygonNorm, pointToSegmentDistancePx } from './geometry';

/**
 * Snaps `raw` relative to `anchor` to the nearest 45-degree increment (0°, 45°, 90°, 135°, 180°...)
 * in isotropic page coordinates so 90° on screen is true orthogonal on the blueprint.
 */
export function applyOrthoLock(
  anchor: NormalizedPoint,
  raw: NormalizedPoint,
  aspectRatio: number
): NormalizedPoint {
  const dxIso = (raw.x - anchor.x) * aspectRatio;
  const dyIso = raw.y - anchor.y;
  const dist = Math.hypot(dxIso, dyIso);
  if (dist < 1e-6) return raw;

  const angle = Math.atan2(dyIso, dxIso);
  const step = Math.PI / 4;
  const snappedAngle = Math.round(angle / step) * step;

  const nextX = anchor.x + (Math.cos(snappedAngle) * dist) / aspectRatio;
  const nextY = anchor.y + Math.sin(snappedAngle) * dist;

  return {
    x: Math.max(0, Math.min(1, nextX)),
    y: Math.max(0, Math.min(1, nextY)),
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

/**
 * Full CAD Magnetic Snap Engine:
 * Priority order:
 * 1. VERTEX: Existing measurement vertices & calibration endpoints
 * 2. INTERSECTION: Crossings of extracted PDF vector lines
 * 3. CORNER: Extracted PDF vector endpoints
 * 4. MIDPOINT: Exact midpoints of PDF vector segments
 * 5. PERPENDICULAR: Orthogonal foot from `anchor` onto a nearby PDF vector line
 * 6. EDGE: Closest point along a nearby PDF vector line
 * 7. Fallback raster Sobel corner/edge detector for scanned PDFs and photos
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
  hiddenLayerIndices?: ReadonlySet<number>
): SnapResult | null {
  const rawScreenX = rawNorm.x * pageWidthScreenPx;
  const rawScreenY = rawNorm.y * pageHeightScreenPx;
  const hasHiddenLayers = Boolean(hiddenLayerIndices && hiddenLayerIndices.size > 0);

  // 1. Existing measurement & calibration vertices
  let bestVertex: NormalizedPoint | null = null;
  let bestVertexDist = screenTolerancePx;

  for (const m of measurements) {
    for (const p of m.points) {
      const d = Math.hypot(
        rawScreenX - p.x * pageWidthScreenPx,
        rawScreenY - p.y * pageHeightScreenPx
      );
      if (d < bestVertexDist) {
        bestVertexDist = d;
        bestVertex = p;
      }
    }
  }

  if (calibration) {
    for (const p of [calibration.p1, calibration.p2]) {
      const d = Math.hypot(
        rawScreenX - p.x * pageWidthScreenPx,
        rawScreenY - p.y * pageHeightScreenPx
      );
      if (d < bestVertexDist) {
        bestVertexDist = d;
        bestVertex = p;
      }
    }
  }

  if (bestVertex) {
    return { point: bestVertex, kind: 'VERTEX' };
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

  // 2. PDF Vector Intersections (skip intersections belonging solely to hidden layers)
  if (candidateIntersections.length > 0 && (!hasHiddenLayers || candidateSegments.length > 0)) {
    let bestInter: NormalizedPoint | null = null;
    let bestInterDist = screenTolerancePx;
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
    if (bestInter) {
      return { point: bestInter, kind: 'INTERSECTION' };
    }
  }

  // 3. PDF Vector Endpoints (Corners) & Midpoints
  if (candidateSegments.length > 0) {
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

    if (bestCorner) {
      return { point: bestCorner, kind: 'CORNER', snappedSegment: bestCornerSeg };
    }

    if (bestMid) {
      return { point: bestMid, kind: 'MIDPOINT', snappedSegment: bestMidSeg };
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

    // 5. Closest point along PDF vector line edge
    let bestEdge: NormalizedPoint | null = null;
    let bestEdgeSeg: PdfVectorSegment | undefined;
    let bestEdgeDist = screenTolerancePx * 0.85;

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
      bboxArea < 0.88 &&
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


