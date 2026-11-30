import {
  AppLanguage,
  CadGpuBlockInstances,
  CadLayerInfo,
  DuctBuySummary,
  DuctLayerOrderRow,
  DuctWallMode,
  FastRecognizedLineResult,
  GiantDuctTraceResult,
  HvacSystemCategory,
  MeasurementUnit,
  NormalizedPoint,
  NormalizedRect,
  PageCalibration,
  PdfVectorSegment,
  SpatialIndexLike,
} from '../types/scalemeter';
import { TRANSLATIONS } from '../i18n/translations';
import {
  convertLength,
  formatNumeric,
  getScaleFactorPerHeight,
  isotropicDistance,
} from './geometry';

export function classifyHvacLayerSystem(layerName: string): HvacSystemCategory {
  const upper = (layerName || '').toUpperCase();
  if (/DFLX|FLEX|FLX/.test(upper)) return 'FLEX';
  if (/SUPPLY|\bSA\b|SUPP|_SA\b|-SA\b|SA-|SA_/.test(upper)) return 'SUPPLY';
  if (/RETURN|\bRA\b|RET\b|_RA\b|-RA\b|RA-|RA_/.test(upper)) return 'RETURN';
  if (/EXHAUST|\bEA\b|EXH|_EA\b|-EA\b|EA-|EA_/.test(upper)) return 'EXHAUST';
  if (/FRESH|\bFA\b|\bOA\b|OUTSIDE|_FA\b|-FA\b|MAU/.test(upper)) return 'FRESH';
  if (/DUCT|HVAC/.test(upper)) return 'MAIN_DUCT';
  return 'OTHER';
}

const NON_DUCT_ACCESSORY_RE =
  /(CDFF|DIFF|GRILL|EQPT|EQUIP|\bTEXT\b|\bTXT\b|ANNO|NOTE|\bDIM\b|TAG|VAV|FCU|AHU|CHILLER|PUMP|VALVE|STAT|THERM|BORDER|TITLE|FRAME|DEFPOINTS|VIEWPORT|GRID|AXIS|FURN|ARCH|WALL|DOOR|WIND)/;

export function isLikelyDuctLayer(layerName: string): boolean {
  const upper = (layerName || '').toUpperCase();
  if (!upper) return false;
  if (NON_DUCT_ACCESSORY_RE.test(upper)) return false;
  const sys = classifyHvacLayerSystem(upper);
  if (sys !== 'OTHER') return true;
  return /\bM-(SA|RA|EA|FA|OA|HVAC)\b/.test(upper);
}

function pointToSegDistIso(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-14) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function hasParallelMateInList(
  segIdx: number,
  segs: PdfVectorSegment[],
  aspectRatio: number,
  bucketMap: Map<string, number[]>,
  cellSize: number
): boolean {
  const s = segs[segIdx];
  if (!s) return false;
  const ax = s.p1.x * aspectRatio;
  const ay = s.p1.y;
  const bx = s.p2.x * aspectRatio;
  const by = s.p2.y;
  const dx = bx - ax;
  const dy = by - ay;
  const len = Math.hypot(dx, dy);
  if (len < 1e-4) return false;
  const ux = dx / len;
  const uy = dy / len;
  const mx = (ax + bx) * 0.5;
  const my = (ay + by) * 0.5;

  const minCx = Math.floor(Math.min(ax, bx) / cellSize) - 1;
  const maxCx = Math.floor(Math.max(ax, bx) / cellSize) + 1;
  const minCy = Math.floor(Math.min(ay, by) / cellSize) - 1;
  const maxCy = Math.floor(Math.max(ay, by) / cellSize) + 1;

  const seen = new Set<number>();
  for (let cx = minCx; cx <= maxCx; cx++) {
    for (let cy = minCy; cy <= maxCy; cy++) {
      const list = bucketMap.get(`${cx},${cy}`);
      if (!list) continue;
      for (let k = 0; k < list.length; k++) {
        const j = list[k];
        if (j === segIdx || seen.has(j)) continue;
        seen.add(j);
        const o = segs[j];
        const oax = o.p1.x * aspectRatio;
        const oay = o.p1.y;
        const obx = o.p2.x * aspectRatio;
        const oby = o.p2.y;
        const odx = obx - oax;
        const ody = oby - oay;
        const olen = Math.hypot(odx, ody);
        if (olen < 1e-4) continue;
        const oux = odx / olen;
        const ouy = ody / olen;

        const cosTheta = Math.abs(ux * oux + uy * ouy);
        if (cosTheta < 0.95) continue;

        // Perpendicular distance between parallel lines
        const perpDist = Math.abs((oax - ax) * -uy + (oay - ay) * ux);
        if (perpDist < 0.00025 || perpDist > 0.055) continue;
        if (perpDist > Math.max(len, olen) * 2.5) continue;

        // Axial projection overlap
        const projA1 = 0;
        const projB1 = len;
        const p2a = (oax - ax) * ux + (oay - ay) * uy;
        const p2b = (obx - ax) * ux + (oby - ay) * uy;
        const min2 = Math.min(p2a, p2b);
        const max2 = Math.max(p2a, p2b);
        const overlap = Math.min(projB1, max2) - Math.max(projA1, min2);
        const minLen = Math.min(len, olen);
        if (overlap >= minLen * 0.35) {
          // Also check center-to-center distance isn't across the entire page
          const omx = (oax + obx) * 0.5;
          const omy = (oay + oby) * 0.5;
          if (Math.hypot(omx - mx, omy - my) <= Math.max(len, olen) * 1.4 + perpDist * 1.2) {
            return true;
          }
        }
      }
    }
  }
  return false;
}

function buildSpatialGrid(
  segs: PdfVectorSegment[],
  aspectRatio: number,
  cellSize: number
): Map<string, number[]> {
  const map = new Map<string, number[]>();
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    const ax = s.p1.x * aspectRatio;
    const ay = s.p1.y;
    const bx = s.p2.x * aspectRatio;
    const by = s.p2.y;
    const mx = (ax + bx) * 0.5;
    const my = (ay + by) * 0.5;
    const cx = Math.floor(mx / cellSize);
    const cy = Math.floor(my / cellSize);
    const key = `${cx},${cy}`;
    let arr = map.get(key);
    if (!arr) {
      arr = [];
      map.set(key, arr);
    }
    arr.push(i);
  }
  return map;
}

interface CachedLayerGraph {
  layerSegs: PdfVectorSegment[];
  segToIdx: WeakMap<PdfVectorSegment, number>;
  cellSize: number;
  endpointBuckets: Map<string, { segIdx: number; endIdx: 0 | 1 }[]>;
  spatialGrid: Map<string, number[]>;
}

interface CachedAllSegGrid {
  cellSize: number;
  cells: Map<string, PdfVectorSegment[]>;
  longSegs: PdfVectorSegment[];
}

interface CachedVectorGraphBundle {
  segsByLayer: Map<number, PdfVectorSegment[]>;
  layerGraphs: Map<string, CachedLayerGraph>;
  doubleWallByAspect: Map<string, { isDoubleWall: boolean; pairedRatio: number }>;
  allSegGridByAspect: Map<string, CachedAllSegGrid>;
}

const VECTOR_GRAPH_CACHE = new WeakMap<PdfVectorSegment[], CachedVectorGraphBundle>();

function getBundleForSegments(allSegments: PdfVectorSegment[]): CachedVectorGraphBundle {
  let bundle = VECTOR_GRAPH_CACHE.get(allSegments);
  if (bundle) return bundle;

  const segsByLayer = new Map<number, PdfVectorSegment[]>();
  for (let i = 0; i < allSegments.length; i++) {
    const s = allSegments[i];
    const key = s.layerIndex ?? -1;
    let arr = segsByLayer.get(key);
    if (!arr) {
      arr = [];
      segsByLayer.set(key, arr);
    }
    arr.push(s);
  }

  bundle = {
    segsByLayer,
    layerGraphs: new Map(),
    doubleWallByAspect: new Map(),
    allSegGridByAspect: new Map(),
  };
  VECTOR_GRAPH_CACHE.set(allSegments, bundle);
  return bundle;
}

function getCachedAllSegGrid(
  allSegments: PdfVectorSegment[],
  aspectRatio: number
): CachedAllSegGrid {
  const bundle = getBundleForSegments(allSegments);
  const aspectKey = aspectRatio.toFixed(3);
  const existing = bundle.allSegGridByAspect.get(aspectKey);
  if (existing) return existing;

  const cellSize = 0.025;
  const cells = new Map<string, PdfVectorSegment[]>();
  const longSegs: PdfVectorSegment[] = [];

  for (let i = 0; i < allSegments.length; i++) {
    const s = allSegments[i];
    const ax = s.p1.x * aspectRatio;
    const ay = s.p1.y;
    const bx = s.p2.x * aspectRatio;
    const by = s.p2.y;
    const minCx = Math.floor(Math.min(ax, bx) / cellSize);
    const maxCx = Math.floor(Math.max(ax, bx) / cellSize);
    const minCy = Math.floor(Math.min(ay, by) / cellSize);
    const maxCy = Math.floor(Math.max(ay, by) / cellSize);
    if ((maxCx - minCx + 1) * (maxCy - minCy + 1) > 16) {
      longSegs.push(s);
      continue;
    }
    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cy = minCy; cy <= maxCy; cy++) {
        const key = `${cx},${cy}`;
        let arr = cells.get(key);
        if (!arr) {
          arr = [];
          cells.set(key, arr);
        }
        arr.push(s);
      }
    }
  }

  const grid: CachedAllSegGrid = { cellSize, cells, longSegs };
  bundle.allSegGridByAspect.set(aspectKey, grid);
  return grid;
}

function getCachedLayerGraph(
  allSegments: PdfVectorSegment[],
  targetLayer: number | undefined,
  aspectRatio: number
): CachedLayerGraph {
  const bundle = getBundleForSegments(allSegments);
  const layerKey = targetLayer ?? -1;
  const aspectKey = aspectRatio.toFixed(3);
  const cacheKey = `${layerKey}:${aspectKey}`;
  const existing = bundle.layerGraphs.get(cacheKey);
  if (existing) return existing;

  const rawPool =
    targetLayer !== undefined
      ? bundle.segsByLayer.get(targetLayer) ?? []
      : allSegments;

  const layerSegs: PdfVectorSegment[] = [];
  const segToIdx = new WeakMap<PdfVectorSegment, number>();
  const maxSegs = 28000;
  for (let i = 0; i < rawPool.length; i++) {
    const s = rawPool[i];
    if (isotropicDistance(s.p1, s.p2, aspectRatio) < 1e-5) continue;
    segToIdx.set(s, layerSegs.length);
    layerSegs.push(s);
    if (layerSegs.length >= maxSegs) break;
  }

  const cellSize = 0.012;
  const endpointBuckets = new Map<string, { segIdx: number; endIdx: 0 | 1 }[]>();
  const addEndpoint = (pt: NormalizedPoint, segIdx: number, endIdx: 0 | 1) => {
    const cx = Math.floor((pt.x * aspectRatio) / cellSize);
    const cy = Math.floor(pt.y / cellSize);
    const key = `${cx},${cy}`;
    let arr = endpointBuckets.get(key);
    if (!arr) {
      arr = [];
      endpointBuckets.set(key, arr);
    }
    arr.push({ segIdx, endIdx });
  };

  for (let i = 0; i < layerSegs.length; i++) {
    addEndpoint(layerSegs[i].p1, i, 0);
    addEndpoint(layerSegs[i].p2, i, 1);
  }

  const spatialGrid = buildSpatialGrid(layerSegs, aspectRatio, 0.03);
  const graph: CachedLayerGraph = {
    layerSegs,
    segToIdx,
    cellSize,
    endpointBuckets,
    spatialGrid,
  };
  bundle.layerGraphs.set(cacheKey, graph);
  return graph;
}

/**
 * Estimates whether a layer's segments represent double-wall HVAC duct lines
 * (two parallel edges representing one duct centerline) vs single-line centerline schematics.
 */
export function estimateDoubleWallFactor(
  segments: PdfVectorSegment[],
  aspectRatio: number
): { isDoubleWall: boolean; pairedRatio: number } {
  if (segments.length < 2) {
    return { isDoubleWall: false, pairedRatio: 0 };
  }

  const bundle = getBundleForSegments(segments);
  const aspectKey = aspectRatio.toFixed(3);
  const cached = bundle.doubleWallByAspect.get(aspectKey);
  if (cached) return cached;

  // Filter meaningful segments to avoid arrowheads/tiny ticks skewing analysis
  const candidates: { seg: PdfVectorSegment; len: number }[] = [];
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const len = isotropicDistance(seg.p1, seg.p2, aspectRatio);
    if (len >= 0.0005) {
      candidates.push({ seg, len });
    }
  }
  if (candidates.length < 2) {
    const res = { isDoubleWall: false, pairedRatio: 0 };
    bundle.doubleWallByAspect.set(aspectKey, res);
    return res;
  }

  // Cap at top 1200 longest segments if huge for <3ms runtime
  let workingSegs: PdfVectorSegment[];
  if (candidates.length > 1200) {
    candidates.sort((a, b) => b.len - a.len);
    workingSegs = candidates.slice(0, 1200).map((c) => c.seg);
  } else {
    workingSegs = candidates.map((c) => c.seg);
  }

  const cellSize = 0.03;
  const grid = buildSpatialGrid(workingSegs, aspectRatio, cellSize);

  const sampleStep = Math.max(1, Math.floor(workingSegs.length / 320));
  let sampledLen = 0;
  let pairedLen = 0;
  for (let i = 0; i < workingSegs.length; i += sampleStep) {
    const len = isotropicDistance(workingSegs[i].p1, workingSegs[i].p2, aspectRatio);
    sampledLen += len;
    if (hasParallelMateInList(i, workingSegs, aspectRatio, grid, cellSize)) {
      pairedLen += len;
    }
  }

  const pairedRatio = sampledLen > 0 ? pairedLen / sampledLen : 0;
  const res = {
    isDoubleWall: pairedRatio >= 0.36,
    pairedRatio,
  };
  bundle.doubleWallByAspect.set(aspectKey, res);
  return res;
}

export interface TraceGiantDuctOptions {
  aspectRatio: number;
  hiddenLayerIndices?: ReadonlySet<number>;
  spatialIndex?: SpatialIndexLike;
  maxPickDistIso?: number;
  maxGapIso?: number;
  maxSteps?: number;
}

function findNearestVisibleSegment(
  allSegments: PdfVectorSegment[],
  seedNorm: NormalizedPoint,
  aspect: number,
  maxPickDistIso: number,
  hidden?: ReadonlySet<number>,
  spatialIndex?: SpatialIndexLike
): PdfVectorSegment | null {
  const seedIsoX = seedNorm.x * aspect;
  const seedIsoY = seedNorm.y;

  let searchPool: PdfVectorSegment[];
  if (spatialIndex) {
    searchPool = spatialIndex.querySegmentsNear(
      seedNorm,
      maxPickDistIso / aspect + 0.02,
      maxPickDistIso + 0.02
    );
  } else if (allSegments.length > 400) {
    const grid = getCachedAllSegGrid(allSegments, aspect);
    const span = Math.max(1, Math.ceil(maxPickDistIso / grid.cellSize));
    const cx = Math.floor(seedIsoX / grid.cellSize);
    const cy = Math.floor(seedIsoY / grid.cellSize);
    const localPool: PdfVectorSegment[] = grid.longSegs.slice();
    for (let dx = -span; dx <= span; dx++) {
      for (let dy = -span; dy <= span; dy++) {
        const list = grid.cells.get(`${cx + dx},${cy + dy}`);
        if (list) {
          for (let i = 0; i < list.length; i++) localPool.push(list[i]);
        }
      }
    }
    searchPool = localPool;
  } else {
    searchPool = allSegments;
  }

  let bestSeg: PdfVectorSegment | null = null;
  let bestDist = maxPickDistIso;
  for (let i = 0; i < searchPool.length; i++) {
    const s = searchPool[i];
    if (hidden && s.layerIndex !== undefined && hidden.has(s.layerIndex)) continue;
    const d = pointToSegDistIso(
      seedIsoX,
      seedIsoY,
      s.p1.x * aspect,
      s.p1.y,
      s.p2.x * aspect,
      s.p2.y
    );
    if (d < bestDist) {
      bestDist = d;
      bestSeg = s;
    }
  }
  return bestSeg;
}

/**
 * Traces a continuous giant duct run starting from the CAD segment nearest `seedNorm`.
 * Stays on the same layer, bridges small fitting/damper breaks, and prefers smooth continuations.
 */
export function traceGiantDuctLine(
  allSegments: PdfVectorSegment[],
  seedNorm: NormalizedPoint,
  options: TraceGiantDuctOptions
): GiantDuctTraceResult | null {
  if (!allSegments || allSegments.length === 0) return null;
  const aspect = Math.max(0.05, options.aspectRatio || 1);
  const maxPickDistIso = options.maxPickDistIso ?? 0.018;
  const maxGapIso = options.maxGapIso ?? 0.008;
  const maxSteps = options.maxSteps ?? 180;
  const hidden = options.hiddenLayerIndices;

  const bestSeg = findNearestVisibleSegment(
    allSegments,
    seedNorm,
    aspect,
    maxPickDistIso,
    hidden,
    options.spatialIndex
  );
  if (!bestSeg) return null;

  const targetLayer = bestSeg.layerIndex;
  if (hidden && targetLayer !== undefined && hidden.has(targetLayer)) return null;

  const graph = getCachedLayerGraph(allSegments, targetLayer, aspect);
  const layerSegs = graph.layerSegs;
  const seedIndex = graph.segToIdx.get(bestSeg) ?? -1;

  if (seedIndex < 0) {
    // Fallback if segment was tiny or beyond cap
    const normLen = isotropicDistance(bestSeg.p1, bestSeg.p2, aspect);
    return normLen > 1e-6
      ? {
          points: [{ ...bestSeg.p1 }, { ...bestSeg.p2 }],
          segmentCount: 1,
          bridgedGaps: 0,
          layerIndex: targetLayer,
          normLengthIso: normLen,
          isDoubleWallHint: false,
        }
      : null;
  }

  const isDoubleWallHint = hasParallelMateInList(
    seedIndex,
    layerSegs,
    aspect,
    graph.spatialGrid,
    0.03
  );

  const visited = new Set<number>([seedIndex]);
  let bridgedGaps = 0;
  const cellSpan = Math.max(1, Math.ceil(maxGapIso / graph.cellSize));

  const dirVec = (from: NormalizedPoint, to: NormalizedPoint) => {
    const dx = (to.x - from.x) * aspect;
    const dy = to.y - from.y;
    const len = Math.hypot(dx, dy) || 1;
    return { x: dx / len, y: dy / len };
  };

  const findNextSegment = (
    tip: NormalizedPoint,
    prevDir: { x: number; y: number }
  ): { segIdx: number; nearEnd: 0 | 1; farPt: NormalizedPoint; gap: number } | null => {
    const tipX = tip.x * aspect;
    const tipY = tip.y;
    const cx = Math.floor(tipX / graph.cellSize);
    const cy = Math.floor(tipY / graph.cellSize);

    let bestChoice: {
      segIdx: number;
      nearEnd: 0 | 1;
      farPt: NormalizedPoint;
      gap: number;
      score: number;
    } | null = null;

    for (let dx = -cellSpan; dx <= cellSpan; dx++) {
      for (let dy = -cellSpan; dy <= cellSpan; dy++) {
        const list = graph.endpointBuckets.get(`${cx + dx},${cy + dy}`);
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          const item = list[i];
          if (visited.has(item.segIdx)) continue;
          const cand = layerSegs[item.segIdx];
          if (hidden && cand.layerIndex !== undefined && hidden.has(cand.layerIndex)) continue;
          const nearPt = item.endIdx === 0 ? cand.p1 : cand.p2;
          const farPt = item.endIdx === 0 ? cand.p2 : cand.p1;
          const gap = Math.hypot((nearPt.x - tip.x) * aspect, nearPt.y - tip.y);
          if (gap > maxGapIso) continue;

          const candDir = dirVec(nearPt, farPt);
          const dot = prevDir.x * candDir.x + prevDir.y * candDir.y;
          // Reject sharp U-turns (likely adjacent parallel duct wall!)
          if (dot < -0.25) continue;

          const gapPenalty = gap > 0.0006 ? gap * 120 : 0;
          const turnPenalty = (1 - Math.max(0, dot)) * 1.4;
          const score = gapPenalty + turnPenalty;
          if (!bestChoice || score < bestChoice.score) {
            bestChoice = { segIdx: item.segIdx, nearEnd: item.endIdx, farPt, gap, score };
          }
        }
      }
    }
    return bestChoice;
  };

  // Walk forward from seed.p2
  const forwardPts: NormalizedPoint[] = [];
  let fTip = bestSeg.p2;
  let fDir = dirVec(bestSeg.p1, bestSeg.p2);
  let steps = 1;
  while (steps < maxSteps) {
    const next = findNextSegment(fTip, fDir);
    if (!next) break;
    visited.add(next.segIdx);
    const cand = layerSegs[next.segIdx];
    const nearPt = next.nearEnd === 0 ? cand.p1 : cand.p2;
    if (next.gap > 0.0005) {
      bridgedGaps++;
      forwardPts.push({ ...nearPt });
    }
    forwardPts.push({ ...next.farPt });
    fDir = dirVec(nearPt, next.farPt);
    fTip = next.farPt;
    steps++;
  }

  // Walk backward from seed.p1
  const backwardPts: NormalizedPoint[] = [];
  let bTip = bestSeg.p1;
  let bDir = dirVec(bestSeg.p2, bestSeg.p1);
  while (steps < maxSteps) {
    const next = findNextSegment(bTip, bDir);
    if (!next) break;
    visited.add(next.segIdx);
    const cand = layerSegs[next.segIdx];
    const nearPt = next.nearEnd === 0 ? cand.p1 : cand.p2;
    if (next.gap > 0.0005) {
      bridgedGaps++;
      backwardPts.push({ ...nearPt });
    }
    backwardPts.push({ ...next.farPt });
    bDir = dirVec(nearPt, next.farPt);
    bTip = next.farPt;
    steps++;
  }

  const rawPoints: NormalizedPoint[] = [
    ...backwardPts.reverse(),
    { ...bestSeg.p1 },
    { ...bestSeg.p2 },
    ...forwardPts,
  ];

  // Deduplicate near-identical consecutive points
  const points: NormalizedPoint[] = [];
  for (let i = 0; i < rawPoints.length; i++) {
    const p = rawPoints[i];
    const prev = points[points.length - 1];
    if (!prev || isotropicDistance(prev, p, aspect) > 1e-5) {
      points.push(p);
    }
  }
  if (points.length < 2) return null;

  let normLengthIso = 0;
  for (let i = 0; i < points.length - 1; i++) {
    normLengthIso += isotropicDistance(points[i], points[i + 1], aspect);
  }

  return {
    points,
    segmentCount: visited.size,
    bridgedGaps,
    layerIndex: targetLayer,
    normLengthIso,
    isDoubleWallHint,
  };
}

export interface RecognizeFastLineOptions {
  aspectRatio: number;
  seedSegment?: PdfVectorSegment;
  hiddenLayerIndices?: ReadonlySet<number>;
  spatialIndex?: SpatialIndexLike;
  maxPickDistIso?: number;
  maxGapIso?: number;
  maxTransverseIso?: number;
  minCollinearCos?: number;
  maxSteps?: number;
}

/**
 * Rapid CAD straight-line & collinear-chain recognizer.
 * Automatically merges collinear CAD segments split by dimensions, dampers, ticks,
 * or grid crossings on the same layer into a single clean [p1, p2] span in <0.2ms.
 */
export function recognizeFastLineChain(
  allSegments: PdfVectorSegment[],
  seedNorm: NormalizedPoint,
  options: RecognizeFastLineOptions
): FastRecognizedLineResult | null {
  if (!allSegments || allSegments.length === 0) return null;
  const aspect = Math.max(0.05, options.aspectRatio || 1);
  const maxPickDistIso = options.maxPickDistIso ?? 0.018;
  const maxGapIso = options.maxGapIso ?? 0.008;
  const maxTransverseIso = options.maxTransverseIso ?? 0.0025;
  const minCollinearCos = options.minCollinearCos ?? 0.992;
  const maxSteps = options.maxSteps ?? 120;
  const hidden = options.hiddenLayerIndices;

  const bestSeg =
    options.seedSegment ??
    findNearestVisibleSegment(
      allSegments,
      seedNorm,
      aspect,
      maxPickDistIso,
      hidden,
      options.spatialIndex
    );
  if (!bestSeg) return null;
  if (hidden && bestSeg.layerIndex !== undefined && hidden.has(bestSeg.layerIndex)) {
    return null;
  }

  const sdx = (bestSeg.p2.x - bestSeg.p1.x) * aspect;
  const sdy = bestSeg.p2.y - bestSeg.p1.y;
  const slen = Math.hypot(sdx, sdy);
  if (slen < 1e-6) return null;
  const ux = sdx / slen;
  const uy = sdy / slen;
  // Unit normal in isotropic space
  const nx = -uy;
  const ny = ux;
  const originX = bestSeg.p1.x * aspect;
  const originY = bestSeg.p1.y;

  const targetLayer = bestSeg.layerIndex;
  const graph = getCachedLayerGraph(allSegments, targetLayer, aspect);
  const layerSegs = graph.layerSegs;
  const seedIndex = graph.segToIdx.get(bestSeg) ?? -1;

  if (seedIndex < 0) {
    return {
      points: [{ ...bestSeg.p1 }, { ...bestSeg.p2 }],
      p1: { ...bestSeg.p1 },
      p2: { ...bestSeg.p2 },
      segmentCount: 1,
      bridgedGaps: 0,
      layerIndex: targetLayer,
      isCollinearChain: false,
      normLengthIso: slen,
      isDoubleWallHint: false,
    };
  }

  const isDoubleWallHint = hasParallelMateInList(
    seedIndex,
    layerSegs,
    aspect,
    graph.spatialGrid,
    0.03
  );

  const visited = new Set<number>([seedIndex]);
  let bridgedGaps = 0;
  const cellSpan = Math.max(1, Math.ceil(maxGapIso / graph.cellSize));

  const projectAlongAxis = (pt: NormalizedPoint) =>
    (pt.x * aspect - originX) * ux + (pt.y - originY) * uy;

  const findNextCollinear = (
    tip: NormalizedPoint,
    walkDirSign: 1 | -1
  ): { segIdx: number; farPt: NormalizedPoint; gap: number } | null => {
    const tipX = tip.x * aspect;
    const tipY = tip.y;
    const cx = Math.floor(tipX / graph.cellSize);
    const cy = Math.floor(tipY / graph.cellSize);
    const tipProj = (tipX - originX) * ux + (tipY - originY) * uy;

    let bestChoice: {
      segIdx: number;
      farPt: NormalizedPoint;
      gap: number;
      score: number;
    } | null = null;

    for (let dx = -cellSpan; dx <= cellSpan; dx++) {
      for (let dy = -cellSpan; dy <= cellSpan; dy++) {
        const list = graph.endpointBuckets.get(`${cx + dx},${cy + dy}`);
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          const item = list[i];
          if (visited.has(item.segIdx)) continue;
          const cand = layerSegs[item.segIdx];
          if (hidden && cand.layerIndex !== undefined && hidden.has(cand.layerIndex)) continue;

          const nearPt = item.endIdx === 0 ? cand.p1 : cand.p2;
          const farPt = item.endIdx === 0 ? cand.p2 : cand.p1;
          const nearX = nearPt.x * aspect;
          const nearY = nearPt.y;
          const farX = farPt.x * aspect;
          const farY = farPt.y;

          const gap = Math.hypot(nearX - tipX, nearY - tipY);
          if (gap > maxGapIso) continue;

          // Transverse deviation of candidate endpoints from seed infinite line
          const nearTrans = Math.abs((nearX - originX) * nx + (nearY - originY) * ny);
          const farTrans = Math.abs((farX - originX) * nx + (farY - originY) * ny);
          if (nearTrans > maxTransverseIso || farTrans > maxTransverseIso) continue;

          const cdx = farX - nearX;
          const cdy = farY - nearY;
          const clen = Math.hypot(cdx, cdy);
          if (clen < 1e-5) continue;

          // Must point along walkDirSign * u
          const dirDot = ((cdx / clen) * ux + (cdy / clen) * uy) * walkDirSign;
          if (dirDot < minCollinearCos) continue;

          // Must advance along walk direction rather than doubling back
          const farProj = (farX - originX) * ux + (farY - originY) * uy;
          const progress = (farProj - tipProj) * walkDirSign;
          if (progress <= 0.0001) continue;

          const score = gap * 100 + (nearTrans + farTrans) * 40 + (1 - dirDot) * 20;
          if (!bestChoice || score < bestChoice.score) {
            bestChoice = { segIdx: item.segIdx, farPt, gap, score };
          }
        }
      }
    }
    return bestChoice;
  };

  let minProj = Math.min(0, slen);
  let maxProj = Math.max(0, slen);
  let minPt: NormalizedPoint = projectAlongAxis(bestSeg.p1) <= projectAlongAxis(bestSeg.p2)
    ? bestSeg.p1
    : bestSeg.p2;
  let maxPt: NormalizedPoint = projectAlongAxis(bestSeg.p1) <= projectAlongAxis(bestSeg.p2)
    ? bestSeg.p2
    : bestSeg.p1;

  // Walk in +u direction from maxPt
  let fTip = maxPt;
  let steps = 1;
  while (steps < maxSteps) {
    const next = findNextCollinear(fTip, 1);
    if (!next) break;
    visited.add(next.segIdx);
    if (next.gap > 0.0004) bridgedGaps++;
    const p = projectAlongAxis(next.farPt);
    if (p > maxProj) {
      maxProj = p;
      maxPt = next.farPt;
    }
    fTip = next.farPt;
    steps++;
  }

  // Walk in -u direction from minPt
  let bTip = minPt;
  while (steps < maxSteps) {
    const next = findNextCollinear(bTip, -1);
    if (!next) break;
    visited.add(next.segIdx);
    if (next.gap > 0.0004) bridgedGaps++;
    const p = projectAlongAxis(next.farPt);
    if (p < minProj) {
      minProj = p;
      minPt = next.farPt;
    }
    bTip = next.farPt;
    steps++;
  }

  const p1 = { ...minPt };
  const p2 = { ...maxPt };
  const normLengthIso = isotropicDistance(p1, p2, aspect);
  if (normLengthIso < 1e-6) return null;

  return {
    points: [p1, p2],
    p1,
    p2,
    segmentCount: visited.size,
    bridgedGaps,
    layerIndex: targetLayer,
    isCollinearChain: visited.size >= 2,
    normLengthIso,
    isDoubleWallHint,
  };
}

/**
 * Merges fragmented segments on a single layer into continuous giant polylines
 * so bulk duct capture produces clean whole-branch measurements instead of thousands of tiny lines.
 */
export function mergeSegmentsIntoGiantRuns(
  segments: PdfVectorSegment[],
  layerIndex: number,
  aspectRatio: number,
  layerName: string,
  maxRuns = 250
): { points: NormalizedPoint[]; label: string; segmentCount: number }[] {
  const layerSegs: PdfVectorSegment[] = [];
  for (let i = 0; i < segments.length; i++) {
    const s = segments[i];
    if (s.layerIndex !== layerIndex) continue;
    if (isotropicDistance(s.p1, s.p2, aspectRatio) < 1e-5) continue;
    layerSegs.push(s);
    if (layerSegs.length >= 6000) break;
  }
  if (layerSegs.length === 0) return [];

  const tol = 0.0008;
  const cellSize = 0.004;
  const endpointBuckets = new Map<string, { segIdx: number; endIdx: 0 | 1 }[]>();
  const addEp = (pt: NormalizedPoint, segIdx: number, endIdx: 0 | 1) => {
    const key = `${Math.floor((pt.x * aspectRatio) / cellSize)},${Math.floor(pt.y / cellSize)}`;
    let list = endpointBuckets.get(key);
    if (!list) {
      list = [];
      endpointBuckets.set(key, list);
    }
    list.push({ segIdx, endIdx });
  };
  for (let i = 0; i < layerSegs.length; i++) {
    addEp(layerSegs[i].p1, i, 0);
    addEp(layerSegs[i].p2, i, 1);
  }

  const used = new Uint8Array(layerSegs.length);
  const runs: { points: NormalizedPoint[]; lengthIso: number; segmentCount: number }[] = [];

  const findUnusedNeighbor = (tip: NormalizedPoint) => {
    const cx = Math.floor((tip.x * aspectRatio) / cellSize);
    const cy = Math.floor(tip.y / cellSize);
    let bestIdx = -1;
    let bestEnd: 0 | 1 = 0;
    let bestDist = tol;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const list = endpointBuckets.get(`${cx + dx},${cy + dy}`);
        if (!list) continue;
        for (let k = 0; k < list.length; k++) {
          const item = list[k];
          if (used[item.segIdx]) continue;
          const cand = layerSegs[item.segIdx];
          const nearPt = item.endIdx === 0 ? cand.p1 : cand.p2;
          const d = isotropicDistance(tip, nearPt, aspectRatio);
          if (d <= bestDist) {
            bestDist = d;
            bestIdx = item.segIdx;
            bestEnd = item.endIdx;
          }
        }
      }
    }
    return bestIdx >= 0 ? { segIdx: bestIdx, nearEnd: bestEnd } : null;
  };

  for (let i = 0; i < layerSegs.length; i++) {
    if (used[i]) continue;
    used[i] = 1;
    const seed = layerSegs[i];
    let segCount = 1;

    const fwd: NormalizedPoint[] = [];
    let tipF = seed.p2;
    let safety = 0;
    while (safety++ < 250) {
      const n = findUnusedNeighbor(tipF);
      if (!n) break;
      used[n.segIdx] = 1;
      segCount++;
      const s = layerSegs[n.segIdx];
      tipF = n.nearEnd === 0 ? s.p2 : s.p1;
      fwd.push({ ...tipF });
    }

    const bwd: NormalizedPoint[] = [];
    let tipB = seed.p1;
    safety = 0;
    while (safety++ < 250) {
      const n = findUnusedNeighbor(tipB);
      if (!n) break;
      used[n.segIdx] = 1;
      segCount++;
      const s = layerSegs[n.segIdx];
      tipB = n.nearEnd === 0 ? s.p2 : s.p1;
      bwd.push({ ...tipB });
    }

    const pts = [...bwd.reverse(), { ...seed.p1 }, { ...seed.p2 }, ...fwd];
    let lengthIso = 0;
    for (let j = 0; j < pts.length - 1; j++) {
      lengthIso += isotropicDistance(pts[j], pts[j + 1], aspectRatio);
    }
    if (lengthIso > 1e-4) {
      runs.push({ points: pts, lengthIso, segmentCount: segCount });
    }
  }

  runs.sort((a, b) => b.lengthIso - a.lengthIso);
  return runs.slice(0, maxRuns).map((r, idx) => ({
    points: r.points,
    segmentCount: r.segmentCount,
    label: `${layerName} · Run #${idx + 1}`,
  }));
}

export interface ComputeDuctBuySummaryInput {
  layers: CadLayerInfo[];
  vectorSegments: PdfVectorSegment[];
  shapeCountByLayer?: ReadonlyMap<number, number>;
  pageWidthPx: number;
  pageHeightPx: number;
  calibration: PageCalibration | undefined;
  displayUnit: MeasurementUnit;
  language: AppLanguage;
  wallMode: DuctWallMode;
  wastePercent: number;
  stickLengthMeters: number;
  includeAllLayers: boolean;
  selectedLayerIndices?: ReadonlySet<number>;
}

export function computeDuctBuySummary(input: ComputeDuctBuySummaryInput): DuctBuySummary {
  const {
    layers,
    vectorSegments,
    shapeCountByLayer,
    pageWidthPx,
    pageHeightPx,
    calibration,
    displayUnit,
    language,
    wallMode,
    wastePercent,
    stickLengthMeters,
    includeAllLayers,
    selectedLayerIndices,
  } = input;

  const aspect = pageWidthPx / Math.max(1, pageHeightPx);
  const scalePerHeight = calibration
    ? getScaleFactorPerHeight(calibration, displayUnit)
    : null;
  const calibrated = scalePerHeight !== null && scalePerHeight > 0;
  const unitShort = calibrated ? TRANSLATIONS[language].units[displayUnit].short : 'px';

  const stickLengthInUnit = calibrated
    ? convertLength(Math.max(0.1, stickLengthMeters), 'm', displayUnit)
    : Math.max(0.1, stickLengthMeters) * 100;

  // Group segments by layerIndex (use -1 for layerless PDF/vector lines)
  const segsByLayer = new Map<number, PdfVectorSegment[]>();
  const lenIsoByLayer = new Map<number, number>();
  for (let i = 0; i < vectorSegments.length; i++) {
    const s = vectorSegments[i];
    const lIdx = s.layerIndex ?? -1;
    let arr = segsByLayer.get(lIdx);
    if (!arr) {
      arr = [];
      segsByLayer.set(lIdx, arr);
    }
    arr.push(s);
    const iso = isotropicDistance(s.p1, s.p2, aspect);
    lenIsoByLayer.set(lIdx, (lenIsoByLayer.get(lIdx) ?? 0) + iso);
  }

  const layerMetaByIndex = new Map<number, CadLayerInfo>();
  for (const l of layers) {
    layerMetaByIndex.set(l.index, l);
  }

  const wasteMultiplier = 1 + Math.max(0, wastePercent) / 100;
  const rows: DuctLayerOrderRow[] = [];

  for (const [lIdx, segs] of segsByLayer.entries()) {
    const meta = layerMetaByIndex.get(lIdx);
    const layerName =
      meta?.name ?? (lIdx === -1 ? (language === 'ar' ? 'خطوط المخطط' : 'Drawing Vectors') : `Layer ${lIdx}`);
    const system = classifyHvacLayerSystem(layerName);

    if (!includeAllLayers && lIdx !== -1 && !isLikelyDuctLayer(layerName)) {
      continue;
    }

    const rawNormIso = lenIsoByLayer.get(lIdx) ?? 0;
    if (rawNormIso <= 1e-6) continue;

    const dw = estimateDoubleWallFactor(segs, aspect);
    const wallDivisor: 1 | 2 =
      wallMode === 'CENTERLINE'
        ? 2
        : wallMode === 'RAW'
          ? 1
          : dw.isDoubleWall
            ? 2
            : 1;

    const effectiveNormIso = rawNormIso / wallDivisor;
    const netValue = calibrated
      ? effectiveNormIso * (scalePerHeight as number)
      : effectiveNormIso * pageHeightPx;
    const buyValue = netValue * wasteMultiplier;
    const stickCount = calibrated
      ? Math.max(1, Math.ceil(buyValue / Math.max(1e-6, stickLengthInUnit)))
      : 0;

    rows.push({
      layerIndex: lIdx,
      layerName,
      color: meta?.color ?? '#F59E0B',
      system,
      segmentCount: segs.length,
      shapeCount: shapeCountByLayer?.get(lIdx) ?? 0,
      isDoubleWallDetected: dw.isDoubleWall,
      wallDivisor,
      rawNormIso,
      netValue,
      buyValue,
      stickCount,
      giantRunCount: Math.max(1, Math.round(segs.length / 8)),
    });
  }

  rows.sort((a, b) => b.buyValue - a.buyValue);

  let totalNetValue = 0;
  let totalBuyValue = 0;
  let totalStickCount = 0;
  let totalGiantRunCount = 0;

  for (const row of rows) {
    if (selectedLayerIndices && !selectedLayerIndices.has(row.layerIndex)) {
      continue;
    }
    totalNetValue += row.netValue;
    totalBuyValue += row.buyValue;
    totalStickCount += row.stickCount;
    totalGiantRunCount += row.giantRunCount;
  }

  return {
    rows,
    totalNetValue,
    totalBuyValue,
    totalStickCount,
    totalGiantRunCount,
    calibrated,
    unitShort,
    stickLengthInUnit,
    wastePercent,
  };
}

function escapeCsv(val: string | number): string {
  const s = String(val);
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function buildDuctOrderCsv(
  projectTitle: string,
  summary: DuctBuySummary,
  language: AppLanguage,
  selectedLayerIndices?: ReadonlySet<number>
): { csvContent: string; filename: string } {
  const t = TRANSLATIONS[language];
  const header = [
    'Project',
    'Layer',
    'HVAC System',
    'Segments',
    'Double-Wall Divisor',
    `Net Length (${summary.unitShort})`,
    `Waste (%)`,
    `Buy Length (${summary.unitShort})`,
    `Sections (${formatNumeric(summary.stickLengthInUnit)} ${summary.unitShort})`,
  ];

  const lines: string[] = [header.map(escapeCsv).join(',')];
  const chosenRows = selectedLayerIndices
    ? summary.rows.filter((r) => selectedLayerIndices.has(r.layerIndex))
    : summary.rows;

  for (const r of chosenRows) {
    lines.push(
      [
        projectTitle,
        r.layerName,
        t.ductSystems[r.system],
        r.segmentCount,
        `÷${r.wallDivisor}`,
        formatNumeric(r.netValue),
        `${summary.wastePercent}%`,
        formatNumeric(r.buyValue),
        r.stickCount,
      ]
        .map(escapeCsv)
        .join(',')
    );
  }

  lines.push(
    [
      projectTitle,
      'TOTAL',
      'All Selected',
      chosenRows.reduce((acc, r) => acc + r.segmentCount, 0),
      '',
      formatNumeric(summary.totalNetValue),
      `${summary.wastePercent}%`,
      formatNumeric(summary.totalBuyValue),
      summary.totalStickCount,
    ]
      .map(escapeCsv)
      .join(',')
  );

  const safeTitle = (projectTitle || 'blueprint')
    .replace(/[^\w\u0600-\u06FF-]+/g, '_')
    .slice(0, 48);
  return {
    csvContent: '\uFEFF' + lines.join('\r\n'),
    filename: `${safeTitle}_HVAC_Duct_Order.csv`,
  };
}

/**
 * Extracts vector segments directly from full-resolution DWG GPU line buffers and
 * instanced blocks (bypassing the 16k snap-index cap), filtered by optional box bounds and layers.
 */
export function extractVectorSegmentsFromGpuBuffers(input: {
  gpuLineCoords?: Float32Array;
  gpuLineLayers?: Uint16Array;
  gpuLineVertexCount?: number;
  gpuBlockInstances?: CadGpuBlockInstances;
  hiddenLayerIndices?: ReadonlySet<number>;
  targetLayerIndices?: ReadonlySet<number>;
  boundsRect?: NormalizedRect;
  aspectRatio: number;
  maxSegments?: number;
  fallbackSegments?: PdfVectorSegment[];
}): { segments: PdfVectorSegment[]; totalScannedVectors: number } {
  const {
    gpuLineCoords,
    gpuLineLayers,
    gpuLineVertexCount,
    gpuBlockInstances,
    hiddenLayerIndices,
    targetLayerIndices,
    boundsRect,
    aspectRatio,
    maxSegments = 60000,
    fallbackSegments = [],
  } = input;

  const aspect = Math.max(0.1, aspectRatio || 1);
  const bxMin = boundsRect ? boundsRect.x : -0.05;
  const byMin = boundsRect ? boundsRect.y : -0.05;
  const bxMax = boundsRect ? boundsRect.x + boundsRect.w : 1.05;
  const byMax = boundsRect ? boundsRect.y + boundsRect.h : 1.05;

  const out: PdfVectorSegment[] = [];
  let totalScannedVectors = 0;

  const pushIfValid = (
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    layerIndex: number | undefined
  ) => {
    totalScannedVectors++;
    if (out.length >= maxSegments) return;
    if (layerIndex !== undefined) {
      if (hiddenLayerIndices && hiddenLayerIndices.has(layerIndex)) return;
      if (targetLayerIndices && !targetLayerIndices.has(layerIndex)) return;
    } else if (targetLayerIndices && targetLayerIndices.size > 0) {
      return;
    }
    if (boundsRect) {
      const segMinX = Math.min(x1, x2);
      const segMaxX = Math.max(x1, x2);
      const segMinY = Math.min(y1, y2);
      const segMaxY = Math.max(y1, y2);
      if (segMaxX < bxMin || segMinX > bxMax || segMaxY < byMin || segMinY > byMax) {
        return;
      }
    }
    const dxIso = (x2 - x1) * aspect;
    const dyIso = y2 - y1;
    const lenIso = Math.hypot(dxIso, dyIso);
    if (lenIso < 1e-5 || !Number.isFinite(lenIso)) return;
    out.push({
      p1: { x: x1, y: y1 },
      p2: { x: x2, y: y2 },
      lengthNorm: lenIso,
      layerIndex,
    });
  };

  if (gpuLineCoords && gpuLineCoords.length >= 4) {
    const segCount = Math.min(
      Math.floor(gpuLineCoords.length / 4),
      gpuLineVertexCount !== undefined ? Math.floor(gpuLineVertexCount / 2) : Infinity
    );
    for (let s = 0; s < segCount; s++) {
      const base = s * 4;
      const layerIdx = gpuLineLayers ? gpuLineLayers[s] : undefined;
      pushIfValid(
        gpuLineCoords[base],
        gpuLineCoords[base + 1],
        gpuLineCoords[base + 2],
        gpuLineCoords[base + 3],
        layerIdx
      );
    }

    if (gpuBlockInstances && gpuBlockInstances.instanceCount > 0 && out.length < maxSegments) {
      const {
        templates,
        templateLineCoords,
        instanceMatrices,
        instanceTemplateIdx,
        instanceLayerIdx,
        instanceCount,
      } = gpuBlockInstances;
      for (let i = 0; i < instanceCount && out.length < maxSegments; i++) {
        const layerIdx = instanceLayerIdx[i];
        if (hiddenLayerIndices && hiddenLayerIndices.has(layerIdx)) continue;
        if (targetLayerIndices && !targetLayerIndices.has(layerIdx)) continue;
        const tIdx = instanceTemplateIdx[i];
        const tpl = templates[tIdx];
        if (!tpl || tpl.lineSegCount <= 0) continue;
        const mOff = i * 6;
        const a = instanceMatrices[mOff];
        const b = instanceMatrices[mOff + 1];
        const c = instanceMatrices[mOff + 2];
        const d = instanceMatrices[mOff + 3];
        const tx = instanceMatrices[mOff + 4];
        const ty = instanceMatrices[mOff + 5];

        const start = tpl.lineStartSeg;
        const end = start + tpl.lineSegCount;
        for (let s = start; s < end && out.length < maxSegments; s++) {
          const coordBase = s * 4;
          const lx1 = templateLineCoords[coordBase];
          const ly1 = templateLineCoords[coordBase + 1];
          const lx2 = templateLineCoords[coordBase + 2];
          const ly2 = templateLineCoords[coordBase + 3];
          const wx1 = a * lx1 + c * ly1 + tx;
          const wy1 = b * lx1 + d * ly1 + ty;
          const wx2 = a * lx2 + c * ly2 + tx;
          const wy2 = b * lx2 + d * ly2 + ty;
          pushIfValid(wx1, wy1, wx2, wy2, layerIdx);
        }
      }
    }

    return { segments: out, totalScannedVectors };
  }

  // Fallback for PDF / image documents without GPU buffers
  for (let i = 0; i < fallbackSegments.length; i++) {
    const seg = fallbackSegments[i];
    pushIfValid(seg.p1.x, seg.p1.y, seg.p2.x, seg.p2.y, seg.layerIndex);
  }
  return { segments: out, totalScannedVectors };
}
