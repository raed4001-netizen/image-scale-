import {
  CadLayerInfo,
  DuctCenterlineSnapResult,
  NormalizedPoint,
  NormalizedRect,
  PdfVectorSegment,
  ProjectLayerRolesMap,
  SpatialIndexLike,
} from '../types/scalemeter';
import { isotropicDistance } from './geometry';
import { analyzeCorridorTransverseBoundaries } from './hvacCorridorBoundaryEngine';
import {
  getActiveDuctLayersContext,
  getActiveProjectLayerRolesContext,
  hasConfiguredDuctLayers,
  isDuctLayer,
} from './hvacDuctTakeoff';

export interface DetectVectorCenterlineOptions {
  aspectRatio: number;
  hiddenLayerIndices?: ReadonlySet<number>;
  spatialIndex?: SpatialIndexLike;
  maxSearchIso?: number;
  minWidthIso?: number;
  maxWidthIso?: number;
  disableBoundaryTrim?: boolean;
  layers?: readonly CadLayerInfo[];
  layerRoles?: ProjectLayerRolesMap;
  ductLayersOnly?: boolean;
}

interface CachedCenterlineSegGrid {
  cellSize: number;
  cells: Map<string, PdfVectorSegment[]>;
  longSegs: PdfVectorSegment[];
}

const CENTERLINE_GRID_CACHE = new WeakMap<
  PdfVectorSegment[],
  Map<string, CachedCenterlineSegGrid>
>();

function getCenterlineGrid(
  segments: PdfVectorSegment[],
  aspect: number
): CachedCenterlineSegGrid {
  let byAspect = CENTERLINE_GRID_CACHE.get(segments);
  if (!byAspect) {
    byAspect = new Map();
    CENTERLINE_GRID_CACHE.set(segments, byAspect);
  }
  const key = aspect.toFixed(3);
  const cached = byAspect.get(key);
  if (cached) return cached;

  const cellSize = 0.03;
  const cells = new Map<string, PdfVectorSegment[]>();
  const longSegs: PdfVectorSegment[] = [];

  for (let i = 0; i < segments.length; i++) {
    const s = segments[i];
    const ax = s.p1.x * aspect;
    const ay = s.p1.y;
    const bx = s.p2.x * aspect;
    const by = s.p2.y;
    const minCx = Math.floor(Math.min(ax, bx) / cellSize);
    const maxCx = Math.floor(Math.max(ax, bx) / cellSize);
    const minCy = Math.floor(Math.min(ay, by) / cellSize);
    const maxCy = Math.floor(Math.max(ay, by) / cellSize);
    if ((maxCx - minCx + 1) * (maxCy - minCy + 1) > 18) {
      longSegs.push(s);
      continue;
    }
    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cy = minCy; cy <= maxCy; cy++) {
        const ck = `${cx},${cy}`;
        let bucket = cells.get(ck);
        if (!bucket) {
          bucket = [];
          cells.set(ck, bucket);
        }
        bucket.push(s);
      }
    }
  }

  const built: CachedCenterlineSegGrid = { cellSize, cells, longSegs };
  byAspect.set(key, built);
  return built;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function closestPointIso(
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
  if (lenSq <= 1e-14) {
    return { x: ax, y: ay, t: 0, dist: Math.hypot(px - ax, py - ay) };
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  const cx = ax + t * dx;
  const cy = ay + t * dy;
  return { x: cx, y: cy, t, dist: Math.hypot(px - cx, py - cy) };
}

/**
 * Computes the true HVAC duct centerline between parallel opposing vector walls
 * near `seedNorm`, projects the cursor onto the centerline, and reports calibrated width.
 */
export function detectVectorDuctCenterline(
  allSegments: PdfVectorSegment[],
  seedNorm: NormalizedPoint,
  options: DetectVectorCenterlineOptions
): DuctCenterlineSnapResult | null {
  if (!allSegments || allSegments.length < 2) return null;
  const aspect = Math.max(0.05, options.aspectRatio || 1);
  const maxSearchIso = options.maxSearchIso ?? 0.045;
  const minWidthIso = options.minWidthIso ?? 0.00035;
  const maxWidthIso = options.maxWidthIso ?? 0.045;
  const hidden = options.hiddenLayerIndices;

  let pool: PdfVectorSegment[];
  if (options.spatialIndex) {
    pool = options.spatialIndex.querySegmentsNear(
      seedNorm,
      maxSearchIso / aspect + 0.02,
      maxSearchIso + 0.02
    );
  } else if (allSegments.length > 260) {
    const grid = getCenterlineGrid(allSegments, aspect);
    const span = Math.max(1, Math.ceil(maxSearchIso / grid.cellSize));
    const cx = Math.floor((seedNorm.x * aspect) / grid.cellSize);
    const cy = Math.floor(seedNorm.y / grid.cellSize);
    const seen = new Set<PdfVectorSegment>();
    pool = [];
    for (let i = 0; i < grid.longSegs.length; i++) {
      pool.push(grid.longSegs[i]);
      seen.add(grid.longSegs[i]);
    }
    for (let dx = -span; dx <= span; dx++) {
      for (let dy = -span; dy <= span; dy++) {
        const bucket = grid.cells.get(`${cx + dx},${cy + dy}`);
        if (!bucket) continue;
        for (let k = 0; k < bucket.length; k++) {
          const seg = bucket[k];
          if (!seen.has(seg)) {
            seen.add(seg);
            pool.push(seg);
          }
        }
      }
    }
  } else {
    pool = allSegments;
  }

  const seedX = seedNorm.x * aspect;
  const seedY = seedNorm.y;

  interface LocalSeg {
    seg: PdfVectorSegment;
    ax: number;
    ay: number;
    bx: number;
    by: number;
    len: number;
    ux: number;
    uy: number;
    seedDist: number;
  }

  const resolvedLayers = options.layers ?? getActiveDuctLayersContext();
  const resolvedLayerRoles = options.layerRoles ?? getActiveProjectLayerRolesContext();
  const enforceDuctLayersOnly =
    Boolean(options.ductLayersOnly) &&
    hasConfiguredDuctLayers(resolvedLayers, resolvedLayerRoles);
  const knownLayerIndices = enforceDuctLayersOnly
    ? new Set<number>(resolvedLayers.map((l) => l.index))
    : null;

  const localSegs: LocalSeg[] = [];
  for (let i = 0; i < pool.length; i++) {
    const seg = pool[i];
    if (hidden && seg.layerIndex !== undefined && hidden.has(seg.layerIndex)) continue;
    if (
      enforceDuctLayersOnly &&
      seg.layerIndex !== undefined &&
      knownLayerIndices!.has(seg.layerIndex) &&
      !isDuctLayer(seg.layerIndex, resolvedLayers, resolvedLayerRoles)
    ) {
      continue;
    }
    const ax = seg.p1.x * aspect;
    const ay = seg.p1.y;
    const bx = seg.p2.x * aspect;
    const by = seg.p2.y;
    const dx = bx - ax;
    const dy = by - ay;
    const len = Math.hypot(dx, dy);
    if (len < 0.0008) continue;
    const closest = closestPointIso(seedX, seedY, ax, ay, bx, by);
    if (closest.dist > maxSearchIso) continue;
    localSegs.push({
      seg,
      ax,
      ay,
      bx,
      by,
      len,
      ux: dx / len,
      uy: dy / len,
      seedDist: closest.dist,
    });
    if (localSegs.length >= 160) break;
  }

  if (localSegs.length < 2) return null;
  localSegs.sort((a, b) => a.seedDist - b.seedDist);

  let bestScore = Infinity;
  let bestResult: DuctCenterlineSnapResult | null = null;

  const limit = Math.min(localSegs.length, 48);
  for (let i = 0; i < limit; i++) {
    const a = localSegs[i];
    // Unit normal of segment A
    const anx = -a.uy;
    const any = a.ux;

    for (let j = i + 1; j < limit; j++) {
      const b = localSegs[j];
      // Require same CAD layer when layer metadata is present
      if (
        a.seg.layerIndex !== undefined &&
        b.seg.layerIndex !== undefined &&
        a.seg.layerIndex !== b.seg.layerIndex
      ) {
        continue;
      }

      const dot = a.ux * b.ux + a.uy * b.uy;
      const absDot = Math.abs(dot);
      if (absDot < 0.96) continue;

      // Signed perpendicular offset of B's midpoint from line A
      const bmx = (b.ax + b.bx) * 0.5;
      const bmy = (b.ay + b.by) * 0.5;
      const signedPerpB = (bmx - a.ax) * anx + (bmy - a.ay) * any;
      const widthIso = Math.abs(signedPerpB);
      if (widthIso < minWidthIso || widthIso > maxWidthIso) continue;
      if (widthIso > Math.max(a.len, b.len) * 2.2) continue;

      // Longitudinal overlap along A's axis
      const pb1 = (b.ax - a.ax) * a.ux + (b.ay - a.ay) * a.uy;
      const pb2 = (b.bx - a.ax) * a.ux + (b.by - a.ay) * a.uy;
      const minB = Math.min(pb1, pb2);
      const maxB = Math.max(pb1, pb2);
      const overlapStart = Math.max(0, minB);
      const overlapEnd = Math.min(a.len, maxB);
      const overlap = overlapEnd - overlapStart;
      const minLen = Math.min(a.len, b.len);
      if (overlap < Math.max(minLen * 0.45, widthIso * 0.6)) continue;

      const miterMargin = widthIso * 1.35;
      const seedAlongA = (seedX - a.ax) * a.ux + (seedY - a.ay) * a.uy;
      if (seedAlongA < overlapStart - miterMargin || seedAlongA > overlapEnd + miterMargin) {
        continue;
      }

      // Clamp both walls to the shared duct corridor (+ miter margin for elbow cuts)
      const spanA0 = Math.max(0, overlapStart - miterMargin);
      const spanA1 = Math.min(a.len, overlapEnd + miterMargin);
      const aC0x = a.ax + a.ux * spanA0;
      const aC0y = a.ay + a.uy * spanA0;
      const aC1x = a.ax + a.ux * spanA1;
      const aC1y = a.ay + a.uy * spanA1;

      // Orient B endpoints consistently with A so mitered elbows bisect cleanly and polygons never twist
      const bStart = dot >= 0 ? { x: b.ax, y: b.ay } : { x: b.bx, y: b.by };
      const bEnd = dot >= 0 ? { x: b.bx, y: b.by } : { x: b.ax, y: b.ay };
      const bSpanLen = Math.max(1e-9, maxB - minB);
      const sB0 = Math.max(minB, overlapStart - miterMargin);
      const sB1 = Math.min(maxB, overlapEnd + miterMargin);
      const fB0 = Math.max(0, Math.min(1, (sB0 - minB) / bSpanLen));
      const fB1 = Math.max(0, Math.min(1, (sB1 - minB) / bSpanLen));
      const bC0x = bStart.x + (bEnd.x - bStart.x) * fB0;
      const bC0y = bStart.y + (bEnd.y - bStart.y) * fB0;
      const bC1x = bStart.x + (bEnd.x - bStart.x) * fB1;
      const bC1y = bStart.y + (bEnd.y - bStart.y) * fB1;

      const c1IsoX = (aC0x + bC0x) * 0.5;
      const c1IsoY = (aC0y + bC0y) * 0.5;
      const c2IsoX = (aC1x + bC1x) * 0.5;
      const c2IsoY = (aC1y + bC1y) * 0.5;
      const cLen = Math.hypot(c2IsoX - c1IsoX, c2IsoY - c1IsoY);
      if (cLen < 0.0008) continue;

      const cClosest = closestPointIso(seedX, seedY, c1IsoX, c1IsoY, c2IsoX, c2IsoY);
      // Seed must lie inside or close to the duct corridor
      const corridorReach = widthIso * 0.72 + Math.min(0.014, maxSearchIso * 0.55);
      if (cClosest.dist > corridorReach) continue;

      // Bonus if seed lies strictly between the two walls
      const signedSeedFromA = (seedX - a.ax) * anx + (seedY - a.ay) * any;
      const betweenWalls =
        signedPerpB >= 0
          ? signedSeedFromA >= -widthIso * 0.15 && signedSeedFromA <= widthIso * 1.15
          : signedSeedFromA <= widthIso * 0.15 && signedSeedFromA >= -widthIso * 1.15;

      const anglePenalty = (1 - absDot) * 2.5;
      const lenRatioPenalty = (Math.abs(a.len - b.len) / Math.max(a.len, b.len)) * 0.004;
      const score =
        cClosest.dist * (betweenWalls ? 0.55 : 1.15) +
        widthIso * 0.12 +
        anglePenalty +
        lenRatioPenalty;

      if (score < bestScore) {
        bestScore = score;
        const c1: NormalizedPoint = { x: clamp01(c1IsoX / aspect), y: clamp01(c1IsoY) };
        const c2: NormalizedPoint = { x: clamp01(c2IsoX / aspect), y: clamp01(c2IsoY) };
        const snappedPoint: NormalizedPoint = {
          x: clamp01(cClosest.x / aspect),
          y: clamp01(cClosest.y),
        };
        const confidence = Math.max(
          0.6,
          Math.min(0.99, 0.96 - (1 - absDot) * 4 - (cClosest.dist / Math.max(1e-4, corridorReach)) * 0.15)
        );
        bestResult = {
          centerline: [c1, c2],
          polylinePoints: [c1, c2],
          snappedPoint,
          widthNormIso: widthIso,
          source: 'VECTOR_CENTERLINE',
          confidence,
          edgeContrastScore: 1,
          layerIndex: a.seg.layerIndex ?? b.seg.layerIndex,
          segmentCount: 2,
          wall1: [
            { x: clamp01(aC0x / aspect), y: clamp01(aC0y) },
            { x: clamp01(aC1x / aspect), y: clamp01(aC1y) },
          ],
          wall2: [
            { x: clamp01(bC0x / aspect), y: clamp01(bC0y) },
            { x: clamp01(bC1x / aspect), y: clamp01(bC1y) },
          ],
        };
      }
    }
  }

  if (bestResult && !options.disableBoundaryTrim && bestResult.wall1 && bestResult.wall2) {
    const boundaryRes = analyzeCorridorTransverseBoundaries({
      allSegments,
      centerline: bestResult.centerline,
      wall1: bestResult.wall1,
      wall2: bestResult.wall2,
      seedNorm,
      widthIso: bestResult.widthNormIso,
      aspectRatio: aspect,
      layerIndex: bestResult.layerIndex,
      hiddenLayerIndices: hidden,
      spatialIndex: options.spatialIndex,
    });
    if (boundaryRes.startBoundary || boundaryRes.endBoundary) {
      const [tc1, tc2] = boundaryRes.trimmedCenterline;
      const reSnapped = closestPointIso(
        seedX,
        seedY,
        tc1.x * aspect,
        tc1.y,
        tc2.x * aspect,
        tc2.y
      );
      bestResult = {
        ...bestResult,
        centerline: boundaryRes.trimmedCenterline,
        polylinePoints: boundaryRes.trimmedCenterline,
        wall1: boundaryRes.trimmedWall1,
        wall2: boundaryRes.trimmedWall2,
        snappedPoint: {
          x: clamp01(reSnapped.x / aspect),
          y: clamp01(reSnapped.y),
        },
        ...(boundaryRes.startBoundary ? { startBoundary: boundaryRes.startBoundary } : {}),
        ...(boundaryRes.endBoundary ? { endBoundary: boundaryRes.endBoundary } : {}),
        stopClipped: boundaryRes.stopClipped,
      };
    }
  }

  return bestResult;
}

/**
 * High-contrast Sobel edge detection + opposing-wall centerline extraction on an RGBA pixel patch.
 * Works equally on light blueprints (dark lines on white) and dark CAD blueprints (bright lines on dark).
 * Pure function (no DOM required) so unit tests run directly in Node.
 */
export function detectRasterEdgeCenterline(
  rgbaPixels: Uint8ClampedArray,
  patchW: number,
  patchH: number,
  seedLocalX: number,
  seedLocalY: number,
  patchBoundsNorm: NormalizedRect,
  aspectRatio: number
): DuctCenterlineSnapResult | null {
  if (patchW < 12 || patchH < 12 || rgbaPixels.length < patchW * patchH * 4) {
    return null;
  }

  const aspect = Math.max(0.05, aspectRatio || 1);
  const count = patchW * patchH;
  const lum = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const o = i * 4;
    lum[i] = 0.299 * rgbaPixels[o] + 0.587 * rgbaPixels[o + 1] + 0.114 * rgbaPixels[o + 2];
  }

  // 3x3 Sobel gradient field
  const gxField = new Float32Array(count);
  const gyField = new Float32Array(count);
  const magField = new Float32Array(count);

  let sumMag = 0;
  let sumMagSq = 0;
  let interiorCount = 0;

  for (let y = 1; y < patchH - 1; y++) {
    const row = y * patchW;
    const prevRow = row - patchW;
    const nextRow = row + patchW;
    for (let x = 1; x < patchW - 1; x++) {
      const idx = row + x;
      const gx =
        -lum[prevRow + x - 1] +
        lum[prevRow + x + 1] -
        2 * lum[row + x - 1] +
        2 * lum[row + x + 1] -
        lum[nextRow + x - 1] +
        lum[nextRow + x + 1];
      const gy =
        -lum[prevRow + x - 1] -
        2 * lum[prevRow + x] -
        lum[prevRow + x + 1] +
        lum[nextRow + x - 1] +
        2 * lum[nextRow + x] +
        lum[nextRow + x + 1];
      const mag = Math.hypot(gx, gy);
      gxField[idx] = gx;
      gyField[idx] = gy;
      magField[idx] = mag;
      sumMag += mag;
      sumMagSq += mag * mag;
      interiorCount++;
    }
  }

  if (interiorCount === 0) return null;
  const meanMag = sumMag / interiorCount;
  const variance = Math.max(0, sumMagSq / interiorCount - meanMag * meanMag);
  const stdMag = Math.sqrt(variance);
  // Adaptive high-contrast threshold filters paper grain while catching crisp duct lines
  const edgeThresh = Math.max(75, meanMag + stdMag * 1.15);

  const maxHalfSearch = Math.min(44, Math.floor(Math.min(patchW, patchH) * 0.44));
  const minHalfWidth = 2.5;
  const minTotalWidth = 5;

  const sampleEdgeAlongNormal = (
    ox: number,
    oy: number,
    nx: number,
    ny: number,
    dir: 1 | -1,
    minDist: number,
    maxDist: number
  ): { x: number; y: number; dist: number; mag: number; gx: number; gy: number } | null => {
    let bestPeak: {
      x: number;
      y: number;
      dist: number;
      mag: number;
      gx: number;
      gy: number;
    } | null = null;

    for (let step = minDist; step <= maxDist; step += 1) {
      const px = Math.round(ox + nx * dir * step);
      const py = Math.round(oy + ny * dir * step);
      if (px < 1 || px >= patchW - 1 || py < 1 || py >= patchH - 1) break;
      const idx = py * patchW + px;
      const mag = magField[idx];
      if (mag < edgeThresh) continue;

      const gx = gxField[idx];
      const gy = gyField[idx];
      // Gradient must be aligned with the normal axis (wall perpendicular to scan ray)
      const normalAlign = Math.abs(gx * nx + gy * ny) / Math.max(1e-5, mag);
      if (normalAlign < 0.62) continue;

      if (!bestPeak) {
        bestPeak = { x: px, y: py, dist: step, mag, gx, gy };
      } else if (step <= bestPeak.dist + 2.5 && mag > bestPeak.mag) {
        // Refine sub-line crest within 2.5px of the first encountered wall edge
        bestPeak = { x: px, y: py, dist: step, mag, gx, gy };
      } else if (step > bestPeak.dist + 2.5) {
        // Stop at the first solid wall peak so we don't jump across to an unrelated outer line
        break;
      }
    }
    return bestPeak;
  };

  interface OrientationMatch {
    score: number;
    midpoints: Array<{ x: number; y: number }>;
    avgWidthPx: number;
    avgContrast: number;
    nx: number;
    ny: number;
    tx: number;
    ty: number;
  }

  let bestMatch: OrientationMatch | null = null;
  const NUM_ANGLES = 8; // 0°, 22.5°, 45°, ..., 157.5°

  for (let a = 0; a < NUM_ANGLES; a++) {
    const theta = (a * Math.PI) / NUM_ANGLES;
    const nx = Math.cos(theta);
    const ny = Math.sin(theta);
    const tx = -ny;
    const ty = nx;

    // Probe near seed (0, ±3px along tangent) to avoid falling through a single gap
    let anchorPair: {
      mx: number;
      my: number;
      width: number;
      contrast: number;
    } | null = null;

    for (const tOff of [0, -3, 3]) {
      const sx = seedLocalX + tx * tOff;
      const sy = seedLocalY + ty * tOff;
      const pPlus = sampleEdgeAlongNormal(sx, sy, nx, ny, 1, minHalfWidth, maxHalfSearch);
      const pMinus = sampleEdgeAlongNormal(sx, sy, nx, ny, -1, minHalfWidth, maxHalfSearch);
      if (!pPlus || !pMinus) continue;

      const totalWidth = pPlus.dist + pMinus.dist;
      if (totalWidth < minTotalWidth || totalWidth > maxHalfSearch * 1.9) continue;

      // Require opposing edge gradients OR consistent parallel ridge boundaries
      // (a single solid stroke of width 1-3px produces opposite gradients on each side;
      //  ignore ultra-thin < 4.5px single stroke interiors)
      const gradDot =
        (pPlus.gx * pMinus.gx + pPlus.gy * pMinus.gy) /
        Math.max(1e-5, pPlus.mag * pMinus.mag);
      if (totalWidth < 7 && gradDot > -0.45) continue;

      const contrast = (pPlus.mag + pMinus.mag) * 0.5;
      if (!anchorPair || contrast > anchorPair.contrast) {
        anchorPair = {
          mx: (pPlus.x + pMinus.x) * 0.5,
          my: (pPlus.y + pMinus.y) * 0.5,
          width: totalWidth,
          contrast,
        };
      }
    }

    if (!anchorPair) continue;

    // Walk along +t and -t verifying that both parallel duct walls hold high contrast
    const halfW = anchorPair.width * 0.5;
    const trackMin = Math.max(2, halfW - 3.5);
    const trackMax = halfW + 4.5;

    const trackedForward: Array<{ x: number; y: number; width: number; contrast: number }> = [];
    const trackedBackward: Array<{ x: number; y: number; width: number; contrast: number }> = [];

    for (const dir of [1, -1] as const) {
      let curX = anchorPair.mx;
      let curY = anchorPair.my;
      let misses = 0;
      const maxSteps = Math.floor(Math.max(patchW, patchH) * 0.55);

      for (let s = 2; s <= maxSteps; s += 2) {
        const probeX = curX + tx * dir * 2;
        const probeY = curY + ty * dir * 2;
        if (probeX < 2 || probeX >= patchW - 2 || probeY < 2 || probeY >= patchH - 2) {
          break;
        }
        const wp = sampleEdgeAlongNormal(probeX, probeY, nx, ny, 1, trackMin, trackMax);
        const wm = sampleEdgeAlongNormal(probeX, probeY, nx, ny, -1, trackMin, trackMax);
        if (wp && wm) {
          const w = wp.dist + wm.dist;
          if (Math.abs(w - anchorPair.width) <= Math.max(4, anchorPair.width * 0.35)) {
            const mx = (wp.x + wm.x) * 0.5;
            const my = (wp.y + wm.y) * 0.5;
            const entry = { x: mx, y: my, width: w, contrast: (wp.mag + wm.mag) * 0.5 };
            if (dir === 1) trackedForward.push(entry);
            else trackedBackward.push(entry);
            curX = mx;
            curY = my;
            misses = 0;
            continue;
          }
        }
        curX = probeX;
        curY = probeY;
        misses++;
        if (misses >= 3) break;
      }
    }

    const allTracked = [
      ...trackedBackward.reverse(),
      { x: anchorPair.mx, y: anchorPair.my, width: anchorPair.width, contrast: anchorPair.contrast },
      ...trackedForward,
    ];
    if (allTracked.length < 4) continue;

    const firstPt = allTracked[0];
    const lastPt = allTracked[allTracked.length - 1];
    const spanPx = Math.hypot(lastPt.x - firstPt.x, lastPt.y - firstPt.y);
    if (spanPx < 10) continue;

    let sumW = 0;
    let sumC = 0;
    for (const p of allTracked) {
      sumW += p.width;
      sumC += p.contrast;
    }
    const avgWidthPx = sumW / allTracked.length;
    const avgContrast = sumC / allTracked.length;

    let widthVar = 0;
    for (const p of allTracked) {
      widthVar += (p.width - avgWidthPx) ** 2;
    }
    const widthStd = Math.sqrt(widthVar / allTracked.length);

    // Reward long continuous parallel walls with high edge contrast and uniform width
    const score = (spanPx * Math.min(480, avgContrast)) / (1 + widthStd * 0.65);

    if (!bestMatch || score > bestMatch.score) {
      bestMatch = {
        score,
        midpoints: allTracked.map((p) => ({ x: p.x, y: p.y })),
        avgWidthPx,
        avgContrast,
        nx,
        ny,
        tx,
        ty,
      };
    }
  }

  if (!bestMatch || bestMatch.midpoints.length < 2) return null;

  // Weighted mean + tangent projection fit over tracked midpoints
  let meanX = 0;
  let meanY = 0;
  for (const m of bestMatch.midpoints) {
    meanX += m.x;
    meanY += m.y;
  }
  meanX /= bestMatch.midpoints.length;
  meanY /= bestMatch.midpoints.length;

  let minProj = Infinity;
  let maxProj = -Infinity;
  for (const m of bestMatch.midpoints) {
    const proj = (m.x - meanX) * bestMatch.tx + (m.y - meanY) * bestMatch.ty;
    if (proj < minProj) minProj = proj;
    if (proj > maxProj) maxProj = proj;
  }

  const p1LocalX = meanX + bestMatch.tx * minProj;
  const p1LocalY = meanY + bestMatch.ty * minProj;
  const p2LocalX = meanX + bestMatch.tx * maxProj;
  const p2LocalY = meanY + bestMatch.ty * maxProj;

  const seedProj = (seedLocalX - meanX) * bestMatch.tx + (seedLocalY - meanY) * bestMatch.ty;
  const clampedSeedProj = Math.max(minProj, Math.min(maxProj, seedProj));
  const snapLocalX = meanX + bestMatch.tx * clampedSeedProj;
  const snapLocalY = meanY + bestMatch.ty * clampedSeedProj;

  const localToNorm = (lx: number, ly: number): NormalizedPoint => ({
    x: clamp01(patchBoundsNorm.x + (lx / patchW) * patchBoundsNorm.w),
    y: clamp01(patchBoundsNorm.y + (ly / patchH) * patchBoundsNorm.h),
  });

  const c1 = localToNorm(p1LocalX, p1LocalY);
  const c2 = localToNorm(p2LocalX, p2LocalY);
  const snappedPoint = localToNorm(snapLocalX, snapLocalY);

  const halfW = bestMatch.avgWidthPx * 0.5;
  const wall1: [NormalizedPoint, NormalizedPoint] = [
    localToNorm(p1LocalX + bestMatch.nx * halfW, p1LocalY + bestMatch.ny * halfW),
    localToNorm(p2LocalX + bestMatch.nx * halfW, p2LocalY + bestMatch.ny * halfW),
  ];
  const wall2: [NormalizedPoint, NormalizedPoint] = [
    localToNorm(p1LocalX - bestMatch.nx * halfW, p1LocalY - bestMatch.ny * halfW),
    localToNorm(p2LocalX - bestMatch.nx * halfW, p2LocalY - bestMatch.ny * halfW),
  ];

  const widthNormIso = isotropicDistance(
    localToNorm(meanX + bestMatch.nx * halfW, meanY + bestMatch.ny * halfW),
    localToNorm(meanX - bestMatch.nx * halfW, meanY - bestMatch.ny * halfW),
    aspect
  );

  const edgeContrastScore = Math.min(1, bestMatch.avgContrast / 360);
  const confidence = Math.max(0.55, Math.min(0.95, 0.58 + edgeContrastScore * 0.36));

  return {
    centerline: [c1, c2],
    polylinePoints: [c1, c2],
    snappedPoint,
    widthNormIso,
    source: 'EDGE_CONTRAST',
    confidence,
    edgeContrastScore,
    segmentCount: 2,
    wall1,
    wall2,
  };
}

let cachedPatchCanvas: HTMLCanvasElement | null = null;
let cachedPatchCtx: CanvasRenderingContext2D | null = null;

function getScratchPatchContext(w: number, h: number): CanvasRenderingContext2D | null {
  if (typeof document === 'undefined') return null;
  if (!cachedPatchCanvas) {
    cachedPatchCanvas = document.createElement('canvas');
    cachedPatchCanvas.width = Math.max(128, w);
    cachedPatchCanvas.height = Math.max(128, h);
    cachedPatchCtx = cachedPatchCanvas.getContext('2d', { willReadFrequently: true });
  }
  if (cachedPatchCanvas && (cachedPatchCanvas.width < w || cachedPatchCanvas.height < h)) {
    cachedPatchCanvas.width = Math.max(cachedPatchCanvas.width, w);
    cachedPatchCanvas.height = Math.max(cachedPatchCanvas.height, h);
  }
  return cachedPatchCtx;
}

/**
 * Extracts a centered local RGBA patch from an HTMLCanvasElement around `seedNorm`
 * and runs high-contrast Sobel centerline detection.
 */
export function detectCanvasEdgeCenterline(
  sourceCanvas: HTMLCanvasElement | null,
  seedNorm: NormalizedPoint,
  aspectRatio: number,
  patchSizePx = 112
): DuctCenterlineSnapResult | null {
  if (!sourceCanvas || sourceCanvas.width < 16 || sourceCanvas.height < 16) {
    return null;
  }

  const cw = sourceCanvas.width;
  const ch = sourceCanvas.height;
  const cx = Math.round(clamp01(seedNorm.x) * cw);
  const cy = Math.round(clamp01(seedNorm.y) * ch);
  const half = Math.floor(patchSizePx / 2);

  const x0 = Math.max(0, cx - half);
  const y0 = Math.max(0, cy - half);
  const x1 = Math.min(cw, cx + half);
  const y1 = Math.min(ch, cy + half);
  const pw = x1 - x0;
  const ph = y1 - y0;
  if (pw < 14 || ph < 14) return null;

  let imgData: ImageData;
  try {
    const scratchCtx = getScratchPatchContext(pw, ph);
    if (scratchCtx) {
      scratchCtx.clearRect(0, 0, pw, ph);
      scratchCtx.drawImage(sourceCanvas, x0, y0, pw, ph, 0, 0, pw, ph);
      imgData = scratchCtx.getImageData(0, 0, pw, ph);
    } else {
      const ctx = sourceCanvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return null;
      imgData = ctx.getImageData(x0, y0, pw, ph);
    }
  } catch {
    return null;
  }

  return detectRasterEdgeCenterline(
    imgData.data,
    pw,
    ph,
    cx - x0,
    cy - y0,
    {
      x: x0 / cw,
      y: y0 / ch,
      w: pw / cw,
      h: ph / ch,
    },
    aspectRatio
  );
}

export interface ResolveCenterlineOptions extends DetectVectorCenterlineOptions {
  rgbaPatch?: {
    pixels: Uint8ClampedArray;
    width: number;
    height: number;
    seedLocalX: number;
    seedLocalY: number;
    boundsNorm: NormalizedRect;
  };
  sourceCanvas?: HTMLCanvasElement | null;
}

/**
 * Unified 'Snap to Geometry' HVAC centerline resolver:
 * 1. Exact CAD/PDF parallel vector wall bisection (highest precision)
 * 2. High-contrast Sobel edge + opposing-wall centerline detection fallback
 */
export function resolveSnapToGeometryCenterline(
  allSegments: PdfVectorSegment[],
  seedNorm: NormalizedPoint,
  options: ResolveCenterlineOptions
): DuctCenterlineSnapResult | null {
  const vecHit = detectVectorDuctCenterline(allSegments, seedNorm, options);
  if (vecHit) return vecHit;

  if (options.rgbaPatch) {
    const p = options.rgbaPatch;
    return detectRasterEdgeCenterline(
      p.pixels,
      p.width,
      p.height,
      p.seedLocalX,
      p.seedLocalY,
      p.boundsNorm,
      options.aspectRatio
    );
  }

  if (options.sourceCanvas) {
    return detectCanvasEdgeCenterline(
      options.sourceCanvas,
      seedNorm,
      options.aspectRatio
    );
  }

  return null;
}
