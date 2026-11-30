import {
  DuctCorridorBoundary,
  DuctCorridorBoundaryKind,
  NormalizedPoint,
  PdfVectorSegment,
  SpatialIndexLike,
} from '../types/scalemeter';
import { isotropicDistance } from './geometry';

export interface AnalyzeCorridorBoundariesInput {
  allSegments: PdfVectorSegment[];
  centerline: [NormalizedPoint, NormalizedPoint];
  wall1: [NormalizedPoint, NormalizedPoint];
  wall2: [NormalizedPoint, NormalizedPoint];
  seedNorm: NormalizedPoint;
  widthIso: number;
  aspectRatio: number;
  layerIndex?: number;
  hiddenLayerIndices?: ReadonlySet<number>;
  spatialIndex?: SpatialIndexLike;
  /** Allow horizontal/transverse stop lines from other visible layers (e.g. architectural walls/zone dividers). Default true. */
  allowCrossLayerStops?: boolean;
}

export interface AnalyzeCorridorBoundariesResult {
  trimmedCenterline: [NormalizedPoint, NormalizedPoint];
  trimmedWall1: [NormalizedPoint, NormalizedPoint];
  trimmedWall2: [NormalizedPoint, NormalizedPoint];
  startBoundary: DuctCorridorBoundary | null;
  endBoundary: DuctCorridorBoundary | null;
  allBoundaries: DuctCorridorBoundary[];
  stopClipped: boolean;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function queryLocalPool(
  allSegments: PdfVectorSegment[],
  spatialIndex: SpatialIndexLike | undefined,
  minNormX: number,
  minNormY: number,
  maxNormX: number,
  maxNormY: number
): PdfVectorSegment[] {
  if (!spatialIndex) return allSegments;
  const cx = (minNormX + maxNormX) * 0.5;
  const cy = (minNormY + maxNormY) * 0.5;
  const rx = Math.max(0.02, (maxNormX - minNormX) * 0.55);
  const ry = Math.max(0.02, (maxNormY - minNormY) * 0.55);
  return spatialIndex.querySegmentsNear({ x: cx, y: cy }, rx, ry);
}

/**
 * Inspects vector segments past a transverse boundary along `outDir` (`+u` or `-u`)
 * to determine whether the duct ends (END_CAP), hits a damper/seam, necks down (REDUCER_NECK),
 * or steps laterally into a Z/S-offset corridor (OFFSET_STEP).
 */
function classifyBoundaryAndOffset(
  boundaryAlong: number,
  outSign: 1 | -1,
  corridorLen: number,
  sameLayerHit: boolean,
  pool: PdfVectorSegment[],
  originX: number,
  originY: number,
  ux: number,
  uy: number,
  nx: number,
  ny: number,
  widthIso: number,
  aspect: number,
  layerIndex: number | undefined,
  hidden: ReadonlySet<number> | undefined
): {
  kind: DuctCorridorBoundaryKind;
  offsetShiftIso?: number;
  offsetNextCenterline?: [NormalizedPoint, NormalizedPoint];
  nextWidthNormIso?: number;
} {
  const outUx = ux * outSign;
  const outUy = uy * outSign;

  // Check if either wall continues meaningfully beyond the boundary
  let wallContinuesPast = false;
  const lookAheadMax = Math.max(widthIso * 5.5, 0.08);
  const searchMinAlong = -widthIso * 0.25;
  const searchMaxAlong = lookAheadMax;

  interface AheadSeg {
    seg: PdfVectorSegment;
    aMin: number;
    aMax: number;
    lMid: number;
    lMin: number;
    lMax: number;
    parDot: number;
  }

  const aheadParallel: AheadSeg[] = [];
  let hasAngledOffsetLeg = false;

  for (let i = 0; i < pool.length; i++) {
    const s = pool[i];
    if (hidden && s.layerIndex !== undefined && hidden.has(s.layerIndex)) continue;
    if (layerIndex !== undefined && s.layerIndex !== undefined && s.layerIndex !== layerIndex) {
      continue;
    }

    const p1x = s.p1.x * aspect - originX;
    const p1y = s.p1.y - originY;
    const p2x = s.p2.x * aspect - originX;
    const p2y = s.p2.y - originY;
    const len = Math.hypot(p2x - p1x, p2y - p1y);
    if (len < Math.max(0.0005, widthIso * 0.15)) continue;

    // Coordinates relative to boundary along outDir
    const relA1 = (p1x * ux + p1y * uy - boundaryAlong) * outSign;
    const relA2 = (p2x * ux + p2y * uy - boundaryAlong) * outSign;
    const aMin = Math.min(relA1, relA2);
    const aMax = Math.max(relA1, relA2);
    if (aMax < searchMinAlong || aMin > searchMaxAlong) continue;

    const l1 = p1x * nx + p1y * ny;
    const l2 = p2x * nx + p2y * ny;
    const lMid = (l1 + l2) * 0.5;
    const lMin = Math.min(l1, l2);
    const lMax = Math.max(l1, l2);

    const sdx = (p2x - p1x) / len;
    const sdy = (p2y - p1y) / len;
    const parDot = Math.abs(sdx * outUx + sdy * outUy);

    // Wall segment extending straight past boundary at ±W0/2
    if (
      parDot >= 0.94 &&
      aMin <= widthIso * 0.35 &&
      aMax > widthIso * 0.38 &&
      Math.abs(Math.abs(lMid) - widthIso * 0.5) <= Math.max(0.0018, widthIso * 0.25)
    ) {
      wallContinuesPast = true;
    }

    // Angled offset jog leg (e.g. 30°–65° diagonal transition connecting at/after boundary)
    if (
      parDot > 0.42 &&
      parDot < 0.92 &&
      aMin <= widthIso * 1.4 &&
      aMax >= widthIso * 0.25 &&
      Math.min(Math.abs(l1), Math.abs(l2)) <= widthIso * 1.5
    ) {
      hasAngledOffsetLeg = true;
    }

    if (parDot >= 0.94 && aMax > widthIso * 0.25) {
      aheadParallel.push({ seg: s, aMin, aMax, lMid, lMin, lMax, parDot });
    }
  }

  // Look for a shifted parallel pair (Z/S-offset corridor) or reducer neck right past the boundary
  let bestShift: {
    shiftIso: number;
    nextCl: [NormalizedPoint, NormalizedPoint];
    nextWidth: number;
    gap: number;
  } | null = null;
  let bestReducer: { nextWidth: number } | null = null;

  for (let i = 0; i < aheadParallel.length; i++) {
    const a = aheadParallel[i];
    for (let j = i + 1; j < aheadParallel.length; j++) {
      const b = aheadParallel[j];
      const wPair = Math.abs(a.lMid - b.lMid);
      if (wPair < widthIso * 0.35 || wPair > widthIso * 2.2) continue;

      const overlapStart = Math.max(0, a.aMin, b.aMin);
      const overlapEnd = Math.min(a.aMax, b.aMax);
      if (overlapEnd - overlapStart < Math.max(0.001, widthIso * 0.4)) continue;

      const latCenter = (a.lMid + b.lMid) * 0.5;
      const absLatShift = Math.abs(latCenter);

      // Shifted parallel duct corridor (offset)
      if (absLatShift >= widthIso * 0.25 && absLatShift <= widthIso * 6.5) {
        const gap = Math.max(0, Math.min(a.aMin, b.aMin));
        if (!bestShift || gap < bestShift.gap) {
          const cStartAlong = boundaryAlong + outSign * Math.max(0, overlapStart);
          const cEndAlong = boundaryAlong + outSign * overlapEnd;
          const pA: NormalizedPoint = {
            x: clamp01((originX + ux * cStartAlong + nx * latCenter) / aspect),
            y: clamp01(originY + uy * cStartAlong + ny * latCenter),
          };
          const pB: NormalizedPoint = {
            x: clamp01((originX + ux * cEndAlong + nx * latCenter) / aspect),
            y: clamp01(originY + uy * cEndAlong + ny * latCenter),
          };
          bestShift = {
            shiftIso: absLatShift,
            nextCl: [pA, pB],
            nextWidth: wPair,
            gap,
          };
        }
      } else if (
        absLatShift < widthIso * 0.25 &&
        Math.abs(wPair - widthIso) >= widthIso * 0.16 &&
        Math.min(a.aMin, b.aMin) >= -widthIso * 0.3 &&
        Math.min(a.aMin, b.aMin) <= widthIso * 2.0
      ) {
        bestReducer = { nextWidth: wPair };
      }
    }
  }

  if (bestShift && (!wallContinuesPast || hasAngledOffsetLeg || bestShift.gap <= widthIso * 3.0)) {
    return {
      kind: 'OFFSET_STEP',
      offsetShiftIso: bestShift.shiftIso,
      offsetNextCenterline: bestShift.nextCl,
      nextWidthNormIso: bestShift.nextWidth,
    };
  }

  if (hasAngledOffsetLeg) {
    return { kind: 'OFFSET_STEP' };
  }

  if (bestReducer) {
    return { kind: 'REDUCER_NECK', nextWidthNormIso: bestReducer.nextWidth };
  }

  const nearCorridorEnd =
    outSign === 1
      ? boundaryAlong >= corridorLen - widthIso * 0.55
      : boundaryAlong <= widthIso * 0.55;

  if (!wallContinuesPast && nearCorridorEnd) {
    return { kind: 'END_CAP' };
  }

  return {
    kind: sameLayerHit ? 'DAMPER_OR_SEAM' : 'CROSS_WALL',
  };
}

/**
 * Analyzes transverse / horizontal crossing lines inside a double-wall duct corridor,
 * trims the centerline cleanly to the nearest stop lines bracketing `seedNorm`,
 * and detects whether each stop boundary marks an End Cap, Offset Step, Reducer Neck, Damper, or Cross Wall.
 */
export function analyzeCorridorTransverseBoundaries(
  input: AnalyzeCorridorBoundariesInput
): AnalyzeCorridorBoundariesResult {
  const {
    allSegments,
    centerline,
    wall1,
    wall2,
    seedNorm,
    widthIso,
    aspectRatio,
    layerIndex,
    hiddenLayerIndices,
    spatialIndex,
    allowCrossLayerStops = true,
  } = input;

  const aspect = Math.max(0.05, aspectRatio || 1);
  const c1x = centerline[0].x * aspect;
  const c1y = centerline[0].y;
  const c2x = centerline[1].x * aspect;
  const c2y = centerline[1].y;
  const dx = c2x - c1x;
  const dy = c2y - c1y;
  const len = Math.hypot(dx, dy);

  if (len < 1e-5 || widthIso < 1e-5 || allSegments.length === 0) {
    return {
      trimmedCenterline: centerline,
      trimmedWall1: wall1,
      trimmedWall2: wall2,
      startBoundary: null,
      endBoundary: null,
      allBoundaries: [],
      stopClipped: false,
    };
  }

  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy;
  const ny = ux;
  const seedAlong = (seedNorm.x * aspect - c1x) * ux + (seedNorm.y - c1y) * uy;

  const padNormX = (widthIso * 4.5) / aspect;
  const padNormY = widthIso * 4.5;
  const minNx = Math.min(centerline[0].x, centerline[1].x, wall1[0].x, wall2[1].x) - padNormX;
  const maxNx = Math.max(centerline[0].x, centerline[1].x, wall1[0].x, wall2[1].x) + padNormX;
  const minNy = Math.min(centerline[0].y, centerline[1].y, wall1[0].y, wall2[1].y) - padNormY;
  const maxNy = Math.max(centerline[0].y, centerline[1].y, wall1[0].y, wall2[1].y) + padNormY;

  const pool = queryLocalPool(allSegments, spatialIndex, minNx, minNy, maxNx, maxNy);

  interface RawCandidate {
    along: number;
    spanRatio: number;
    sameLayer: boolean;
    seg: PdfVectorSegment;
    stopPoint: NormalizedPoint;
  }

  const candidates: RawCandidate[] = [];
  const halfW = widthIso * 0.5;
  const alongPad = Math.max(widthIso * 0.14, 0.0012);

  for (let i = 0; i < pool.length; i++) {
    const seg = pool[i];
    if (hiddenLayerIndices && seg.layerIndex !== undefined && hiddenLayerIndices.has(seg.layerIndex)) {
      continue;
    }
    const sameLayer =
      layerIndex === undefined ||
      seg.layerIndex === undefined ||
      seg.layerIndex === layerIndex;
    if (!sameLayer && !allowCrossLayerStops) continue;

    const p1x = seg.p1.x * aspect - c1x;
    const p1y = seg.p1.y - c1y;
    const p2x = seg.p2.x * aspect - c1x;
    const p2y = seg.p2.y - c1y;
    const sLen = Math.hypot(p2x - p1x, p2y - p1y);
    if (sLen < Math.max(0.0004, widthIso * 0.25)) continue;

    const sUx = (p2x - p1x) / sLen;
    const sUy = (p2y - p1y) / sLen;
    // Must be transverse (horizontal relative to vertical duct, vertical relative to horizontal duct, or mitered cross-bar)
    const parallelDot = Math.abs(sUx * ux + sUy * uy);
    if (parallelDot > 0.42) continue;

    const a1 = p1x * ux + p1y * uy;
    const a2 = p2x * ux + p2y * uy;
    const l1 = p1x * nx + p1y * ny;
    const l2 = p2x * nx + p2y * ny;

    const lMin = Math.min(l1, l2);
    const lMax = Math.max(l1, l2);
    // Measure lateral overlap inside the duct corridor [-0.55*W0, +0.55*W0]
    const overlapLat = Math.min(halfW * 1.1, lMax) - Math.max(-halfW * 1.1, lMin);
    const spanRatio = overlapLat / widthIso;
    if (spanRatio < 0.42) continue;

    // Exact crossing along-station at centerline lat = 0 (or midpoint if partial)
    let alongAtCl = (a1 + a2) * 0.5;
    if ((l1 <= 0 && l2 >= 0) || (l2 <= 0 && l1 >= 0)) {
      const denom = l2 - l1;
      if (Math.abs(denom) > 1e-7) {
        const t = Math.max(0, Math.min(1, -l1 / denom));
        alongAtCl = a1 + (a2 - a1) * t;
      }
    }

    if (alongAtCl < -alongPad || alongAtCl > len + alongPad) continue;

    const stopPoint: NormalizedPoint = {
      x: clamp01((c1x + ux * alongAtCl) / aspect),
      y: clamp01(c1y + uy * alongAtCl),
    };

    candidates.push({
      along: alongAtCl,
      spanRatio,
      sameLayer,
      seg,
      stopPoint,
    });
  }

  if (candidates.length === 0) {
    return {
      trimmedCenterline: centerline,
      trimmedWall1: wall1,
      trimmedWall2: wall2,
      startBoundary: null,
      endBoundary: null,
      allBoundaries: [],
      stopClipped: false,
    };
  }

  // Merge duplicate crossing lines at the same longitudinal station (keep strongest coverage / same-layer)
  candidates.sort((a, b) => a.along - b.along);
  const merged: RawCandidate[] = [];
  const dedupTol = Math.max(0.001, widthIso * 0.14);
  for (const cand of candidates) {
    const prev = merged[merged.length - 1];
    if (prev && Math.abs(cand.along - prev.along) <= dedupTol) {
      const prevScore = (prev.sameLayer ? 2 : 0) + Math.min(1.2, prev.spanRatio);
      const candScore = (cand.sameLayer ? 2 : 0) + Math.min(1.2, cand.spanRatio);
      if (candScore > prevScore) {
        merged[merged.length - 1] = cand;
      }
    } else {
      merged.push(cand);
    }
  }

  const allBoundaries: DuctCorridorBoundary[] = merged.map((cand) => {
    const outSign: 1 | -1 = cand.along >= seedAlong ? 1 : -1;
    const info = classifyBoundaryAndOffset(
      cand.along,
      outSign,
      len,
      cand.sameLayer,
      pool,
      c1x,
      c1y,
      ux,
      uy,
      nx,
      ny,
      widthIso,
      aspect,
      layerIndex,
      hiddenLayerIndices
    );
    return {
      kind: info.kind,
      stopPoint: cand.stopPoint,
      lineSegment: [{ ...cand.seg.p1 }, { ...cand.seg.p2 }],
      alongIso: cand.along,
      spanRatio: Math.min(1.5, cand.spanRatio),
      ...(info.offsetShiftIso !== undefined ? { offsetShiftIso: info.offsetShiftIso } : {}),
      ...(info.offsetNextCenterline ? { offsetNextCenterline: info.offsetNextCenterline } : {}),
      ...(info.nextWidthNormIso !== undefined ? { nextWidthNormIso: info.nextWidthNormIso } : {}),
    };
  });

  // Partition into closest boundary strictly behind seed and closest strictly ahead of seed
  const seedEps = Math.max(0.0006, widthIso * 0.08);
  let startBoundary: DuctCorridorBoundary | null = null;
  let endBoundary: DuctCorridorBoundary | null = null;

  for (const b of allBoundaries) {
    if (b.alongIso < seedAlong - seedEps) {
      if (!startBoundary || b.alongIso > startBoundary.alongIso) {
        startBoundary = b;
      }
    } else if (b.alongIso > seedAlong + seedEps) {
      if (!endBoundary || b.alongIso < endBoundary.alongIso) {
        endBoundary = b;
      }
    }
  }

  // Trim centerline & wall endpoints cleanly to the bracketed boundaries
  const interpWallPt = (w: [NormalizedPoint, NormalizedPoint], targetAlong: number): NormalizedPoint => {
    const pAx = w[0].x * aspect - c1x;
    const pAy = w[0].y - c1y;
    const pBx = w[1].x * aspect - c1x;
    const pBy = w[1].y - c1y;
    const aA = pAx * ux + pAy * uy;
    const aB = pBx * ux + pBy * uy;
    const span = aB - aA;
    if (Math.abs(span) < 1e-7) return w[0];
    const t = Math.max(0, Math.min(1, (targetAlong - aA) / span));
    return {
      x: clamp01(w[0].x + (w[1].x - w[0].x) * t),
      y: clamp01(w[0].y + (w[1].y - w[0].y) * t),
    };
  };

  let outC1 = centerline[0];
  let outC2 = centerline[1];
  let outW1a = wall1[0];
  let outW1b = wall1[1];
  let outW2a = wall2[0];
  let outW2b = wall2[1];
  let stopClipped = false;

  if (startBoundary && startBoundary.alongIso >= -0.0005 && startBoundary.alongIso < len) {
    outC1 = startBoundary.stopPoint;
    if (startBoundary.alongIso > 0.0002) {
      outW1a = interpWallPt(wall1, startBoundary.alongIso);
      outW2a = interpWallPt(wall2, startBoundary.alongIso);
    }
    stopClipped = true;
  }

  if (endBoundary && endBoundary.alongIso <= len + 0.0005 && endBoundary.alongIso > 0) {
    outC2 = endBoundary.stopPoint;
    if (endBoundary.alongIso < len - 0.0002) {
      outW1b = interpWallPt(wall1, endBoundary.alongIso);
      outW2b = interpWallPt(wall2, endBoundary.alongIso);
    }
    stopClipped = true;
  }

  // Ensure trimmed centerline remains non-degenerate
  if (isotropicDistance(outC1, outC2, aspect) < 0.0006) {
    return {
      trimmedCenterline: centerline,
      trimmedWall1: wall1,
      trimmedWall2: wall2,
      startBoundary,
      endBoundary,
      allBoundaries,
      stopClipped: false,
    };
  }

  return {
    trimmedCenterline: [outC1, outC2],
    trimmedWall1: [outW1a, outW1b],
    trimmedWall2: [outW2a, outW2b],
    startBoundary,
    endBoundary,
    allBoundaries,
    stopClipped,
  };
}

/**
 * Fast barrier check used by `traceGiantDuctLine`: detects if a solid horizontal/transverse line
 * bridges across `tipA <-> tipB` (`spanRatio >= 0.58`) so auto-tracing stops cleanly on the line
 * instead of jumping across air gaps into another duct.
 */
export function hasSolidTransverseStopAtTip(input: {
  allSegments: PdfVectorSegment[];
  tipA: NormalizedPoint;
  tipB: NormalizedPoint;
  dir: { x: number; y: number };
  widthIso: number;
  aspectRatio: number;
  layerIndex?: number;
  hiddenLayerIndices?: ReadonlySet<number>;
  spatialIndex?: SpatialIndexLike;
}): {
  stopMidPoint: NormalizedPoint;
  lineSegment: [NormalizedPoint, NormalizedPoint];
  kind: DuctCorridorBoundaryKind;
} | null {
  const {
    allSegments,
    tipA,
    tipB,
    dir,
    widthIso,
    aspectRatio,
    layerIndex,
    hiddenLayerIndices,
    spatialIndex,
  } = input;

  if (!allSegments || allSegments.length === 0 || widthIso < 1e-5) return null;
  const aspect = Math.max(0.05, aspectRatio || 1);
  const midX = ((tipA.x + tipB.x) * 0.5) * aspect;
  const midY = (tipA.y + tipB.y) * 0.5;
  const ux = dir.x;
  const uy = dir.y;
  const nx = -uy;
  const ny = ux;

  const padX = (widthIso * 2.5) / aspect;
  const padY = widthIso * 2.5;
  const midNorm = { x: clamp01(midX / aspect), y: clamp01(midY) };
  const pool = queryLocalPool(
    allSegments,
    spatialIndex,
    midNorm.x - padX,
    midNorm.y - padY,
    midNorm.x + padX,
    midNorm.y + padY
  );

  const alongTol = Math.max(0.0022, widthIso * 0.55);
  let best: {
    distAlong: number;
    spanRatio: number;
    stopMidPoint: NormalizedPoint;
    lineSegment: [NormalizedPoint, NormalizedPoint];
    sameLayer: boolean;
  } | null = null;

  for (let i = 0; i < pool.length; i++) {
    const s = pool[i];
    if (hiddenLayerIndices && s.layerIndex !== undefined && hiddenLayerIndices.has(s.layerIndex)) {
      continue;
    }
    const sameLayer =
      layerIndex === undefined ||
      s.layerIndex === undefined ||
      s.layerIndex === layerIndex;

    const p1x = s.p1.x * aspect - midX;
    const p1y = s.p1.y - midY;
    const p2x = s.p2.x * aspect - midX;
    const p2y = s.p2.y - midY;
    const sLen = Math.hypot(p2x - p1x, p2y - p1y);
    if (sLen < widthIso * 0.45) continue;

    const sUx = (p2x - p1x) / sLen;
    const sUy = (p2y - p1y) / sLen;
    if (Math.abs(sUx * ux + sUy * uy) > 0.38) continue;

    const a1 = p1x * ux + p1y * uy;
    const a2 = p2x * ux + p2y * uy;
    const avgAlong = (a1 + a2) * 0.5;
    if (Math.abs(avgAlong) > alongTol) continue;

    const l1 = p1x * nx + p1y * ny;
    const l2 = p2x * nx + p2y * ny;
    const lMin = Math.min(l1, l2);
    const lMax = Math.max(l1, l2);
    const overlapLat = Math.min(widthIso * 0.55, lMax) - Math.max(-widthIso * 0.55, lMin);
    const spanRatio = overlapLat / widthIso;
    if (spanRatio < 0.58) continue;

    const distAlong = Math.abs(avgAlong);
    if (
      !best ||
      (sameLayer && !best.sameLayer) ||
      (sameLayer === best.sameLayer && spanRatio > best.spanRatio)
    ) {
      best = {
        distAlong,
        spanRatio,
        sameLayer,
        stopMidPoint: {
          x: clamp01((midX + ux * avgAlong) / aspect),
          y: clamp01(midY + uy * avgAlong),
        },
        lineSegment: [{ ...s.p1 }, { ...s.p2 }],
      };
    }
  }

  if (!best) return null;
  return {
    stopMidPoint: best.stopMidPoint,
    lineSegment: best.lineSegment,
    kind: best.sameLayer ? 'END_CAP' : 'CROSS_WALL',
  };
}
