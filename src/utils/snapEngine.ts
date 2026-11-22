import {
  MeasurementItem,
  NormalizedPoint,
  PageCalibration,
  PdfDimensionTextHint,
  PdfVectorSegment,
  SnapResult,
  SpatialIndexLike,
} from '../types/scalemeter';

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
  spatialIndex?: SpatialIndexLike
): SnapResult | null {
  const rawScreenX = rawNorm.x * pageWidthScreenPx;
  const rawScreenY = rawNorm.y * pageHeightScreenPx;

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

  const candidateIntersections = spatialIndex
    ? spatialIndex.queryIntersectionsNear(rawNorm, radNormX, radNormY)
    : intersections;

  // 2. PDF Vector Intersections
  if (candidateIntersections.length > 0) {
    let bestInter: NormalizedPoint | null = null;
    let bestInterDist = screenTolerancePx;
    for (const pt of candidateIntersections) {
      const d = Math.hypot(
        rawScreenX - pt.x * pageWidthScreenPx,
        rawScreenY - pt.y * pageHeightScreenPx
      );
      if (d < bestInterDist) {
        bestInterDist = d;
        bestInter = pt;
      }
    }
    if (bestInter) {
      return { point: bestInter, kind: 'INTERSECTION' };
    }
  }

  const candidateSegments = spatialIndex
    ? spatialIndex.querySegmentsNear(rawNorm, radNormX, radNormY)
    : vectorSegments;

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
  spatialIndex?: SpatialIndexLike
): { segment: PdfVectorSegment; distPx: number; t: number } | null {
  if (!vectorSegments || vectorSegments.length === 0) return null;
  const sx = rawNorm.x * pageWidthScreenPx;
  const sy = rawNorm.y * pageHeightScreenPx;

  const radNormX = (tolerancePx * 1.35) / Math.max(1, pageWidthScreenPx);
  const radNormY = (tolerancePx * 1.35) / Math.max(1, pageHeightScreenPx);
  const candidates = spatialIndex
    ? spatialIndex.querySegmentsNear(rawNorm, radNormX, radNormY)
    : vectorSegments;

  let bestSeg: PdfVectorSegment | null = null;
  let bestDist = tolerancePx;
  let bestT = 0.5;

  for (const seg of candidates) {
    const ax = seg.p1.x * pageWidthScreenPx;
    const ay = seg.p1.y * pageHeightScreenPx;
    const bx = seg.p2.x * pageWidthScreenPx;
    const by = seg.p2.y * pageHeightScreenPx;
    const segLen = Math.hypot(bx - ax, by - ay);
    if (segLen < 12) continue;
    const res = closestPointOnSegment(sx, sy, ax, ay, bx, by);
    if (res.dist < bestDist) {
      bestDist = res.dist;
      bestSeg = seg;
      bestT = res.t;
    }
  }

  return bestSeg ? { segment: bestSeg, distPx: bestDist, t: bestT } : null;
}
