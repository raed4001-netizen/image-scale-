import {
  CadTraceGap,
  CadTraceHypothesis,
  NormalizedPoint,
  PdfVectorSegment,
} from '../types/scalemeter';

export interface CollectTraceSegmentsParams {
  vectorSegments?: PdfVectorSegment[];
  hiddenLayerIndices?: ReadonlySet<number>;
  gpuLineCoords?: Float32Array;
  gpuLineLayers?: Uint16Array;
  gpuLineVertexCount?: number;
  seedNorm?: NormalizedPoint;
  localRadiusNorm?: number;
  maxSegments?: number;
}

export interface TracePathOptions {
  maxGapNorm?: number;
  maxSteps?: number;
  seedSnapRadiusNorm?: number;
}

export interface TraceDisjointedResult {
  seedPoint: NormalizedPoint;
  seedSegment: PdfVectorSegment;
  primaryHypothesis: CadTraceHypothesis;
  hypotheses: CadTraceHypothesis[];
}

interface IsoPoint {
  x: number;
  y: number;
}

interface InternalSeg {
  idx: number;
  p1: IsoPoint;
  p2: IsoPoint;
  n1: NormalizedPoint;
  n2: NormalizedPoint;
  lenIso: number;
  dir: IsoPoint;
  layerIndex?: number;
  raw: PdfVectorSegment;
}

interface EndpointRef {
  segIdx: number;
  fromStart: boolean; // true: start=p1 -> end=p2; false: start=p2 -> end=p1
}

function distIso(a: IsoPoint, b: IsoPoint): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

function pointToSegDistSq(p: IsoPoint, a: IsoPoint, b: IsoPoint): { distSq: number; proj: IsoPoint } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  if (l2 <= 1e-14) {
    return { distSq: (p.x - a.x) ** 2 + (p.y - a.y) ** 2, proj: a };
  }
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  const proj = { x: a.x + t * dx, y: a.y + t * dy };
  return {
    distSq: (p.x - proj.x) ** 2 + (p.y - proj.y) ** 2,
    proj,
  };
}

function polygonAreaIso(pts: IsoPoint[]): number {
  if (pts.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.abs(sum) * 0.5;
}

function arePathsSimilar(a: NormalizedPoint[], b: NormalizedPoint[], tol = 0.008): boolean {
  if (Math.abs(a.length - b.length) > 2) return false;
  if (a.length === 0 || b.length === 0) return a.length === b.length;

  let matchedA = 0;
  for (const pa of a) {
    let best = Infinity;
    for (const pb of b) {
      const d = Math.hypot(pa.x - pb.x, pa.y - pb.y);
      if (d < best) best = d;
    }
    if (best <= tol) matchedA++;
  }
  if (matchedA < a.length * 0.85) return false;

  let matchedB = 0;
  for (const pb of b) {
    let best = Infinity;
    for (const pa of a) {
      const d = Math.hypot(pa.x - pb.x, pa.y - pb.y);
      if (d < best) best = d;
    }
    if (best <= tol) matchedB++;
  }
  return matchedB >= b.length * 0.85;
}

/**
 * Collects visible normalized segments from `vectorSegments` (or extracts local visible segments
 * directly from GPU line buffers when CAD snap/shape hydration is still running in the background).
 */
export function collectTraceSegments(params: CollectTraceSegmentsParams): PdfVectorSegment[] {
  const {
    vectorSegments = [],
    hiddenLayerIndices,
    gpuLineCoords,
    gpuLineLayers,
    gpuLineVertexCount = 0,
    seedNorm,
    localRadiusNorm = 0.45,
    maxSegments = 24000,
  } = params;

  const isHidden = (layerIdx?: number) =>
    Boolean(hiddenLayerIndices && layerIdx !== undefined && hiddenLayerIndices.has(layerIdx));

  const hasGpuLines = Boolean(gpuLineCoords && gpuLineVertexCount >= 2);
  if (!hasGpuLines) {
    if (vectorSegments.length === 0) return [];
    if (!hiddenLayerIndices || hiddenLayerIndices.size === 0) {
      return vectorSegments;
    }
    return vectorSegments.filter((s) => !isHidden(s.layerIndex));
  }

  const out: PdfVectorSegment[] = [];
  const seenSegKey = new Set<string>();
  const segCount = gpuLineVertexCount >> 1;
  const hasSeed = Boolean(seedNorm);
  const rLimit = localRadiusNorm;

  const pushUnique = (
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    lenNorm: number,
    layerIdx?: number
  ) => {
    const k1 = `${Math.round(x1 * 4000)},${Math.round(y1 * 4000)}`;
    const k2 = `${Math.round(x2 * 4000)},${Math.round(y2 * 4000)}`;
    const key = k1 <= k2 ? `${k1}|${k2}|${layerIdx ?? -1}` : `${k2}|${k1}|${layerIdx ?? -1}`;
    if (seenSegKey.has(key)) return;
    seenSegKey.add(key);
    out.push({
      p1: { x: x1, y: y1 },
      p2: { x: x2, y: y2 },
      lengthNorm: lenNorm,
      layerIndex: layerIdx,
    });
  };

  for (let s = 0; s < segCount; s++) {
    if (out.length >= maxSegments) break;
    const layerIdx = gpuLineLayers && s < gpuLineLayers.length ? gpuLineLayers[s] : undefined;
    if (isHidden(layerIdx)) continue;
    const o = s * 4;
    const x1 = gpuLineCoords![o];
    const y1 = gpuLineCoords![o + 1];
    const x2 = gpuLineCoords![o + 2];
    const y2 = gpuLineCoords![o + 3];
    if (hasSeed && seedNorm) {
      const minX = Math.min(x1, x2);
      const maxX = Math.max(x1, x2);
      const minY = Math.min(y1, y2);
      const maxY = Math.max(y1, y2);
      if (
        maxX < seedNorm.x - rLimit ||
        minX > seedNorm.x + rLimit ||
        maxY < seedNorm.y - rLimit ||
        minY > seedNorm.y + rLimit
      ) {
        continue;
      }
    }
    const lenNorm = Math.hypot(x2 - x1, y2 - y1);
    if (lenNorm < 0.00025) continue;
    pushUnique(x1, y1, x2, y2, lenNorm, layerIdx);
  }

  // Merge local visible vectorSegments (includes instanced block geometry not present in flat gpuLineCoords)
  for (let i = 0; i < vectorSegments.length; i++) {
    if (out.length >= maxSegments) break;
    const seg = vectorSegments[i];
    if (isHidden(seg.layerIndex)) continue;
    if (hasSeed && seedNorm) {
      const minX = Math.min(seg.p1.x, seg.p2.x);
      const maxX = Math.max(seg.p1.x, seg.p2.x);
      const minY = Math.min(seg.p1.y, seg.p2.y);
      const maxY = Math.max(seg.p1.y, seg.p2.y);
      if (
        maxX < seedNorm.x - rLimit ||
        minX > seedNorm.x + rLimit ||
        maxY < seedNorm.y - rLimit ||
        minY > seedNorm.y + rLimit
      ) {
        continue;
      }
    }
    if (seg.lengthNorm < 0.00025) continue;
    pushUnique(seg.p1.x, seg.p1.y, seg.p2.x, seg.p2.y, seg.lengthNorm, seg.layerIndex);
  }

  return out;
}

/**
 * Spatial-bucketed bidirectional pathfinder with balanced gap bridging & smart corner priority.
 * Infers open continuous chains, closed polygon loops, and top alternative branches around a tap.
 */
export function traceDisjointedPolyline(
  seedNorm: NormalizedPoint,
  aspectRatio: number,
  segments: PdfVectorSegment[],
  options?: TracePathOptions
): TraceDisjointedResult | null {
  if (!segments || segments.length === 0) return null;

  const safeAspect = Math.max(0.15, Math.min(8, Number.isFinite(aspectRatio) ? aspectRatio : 1));
  const maxGapIso = options?.maxGapNorm ?? 0.022;
  const maxSteps = options?.maxSteps ?? 72;
  const snapRadiusIso = options?.seedSnapRadiusNorm ?? 0.036;
  const connectTolIso = 0.0018;

  const toIso = (p: NormalizedPoint): IsoPoint => ({ x: p.x * safeAspect, y: p.y });
  const toNorm = (p: IsoPoint): NormalizedPoint => ({
    x: Math.max(0, Math.min(1, p.x / safeAspect)),
    y: Math.max(0, Math.min(1, p.y)),
  });

  // Deduplicate exact overlapping duplicates and precompute isotropic geometry
  const internalSegs: InternalSeg[] = [];
  const seenKey = new Set<string>();
  for (let i = 0; i < segments.length; i++) {
    const raw = segments[i];
    const p1 = toIso(raw.p1);
    const p2 = toIso(raw.p2);
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    const lenIso = Math.hypot(dx, dy);
    if (lenIso < 0.0002) continue;

    const kA = `${Math.round(p1.x * 2000)},${Math.round(p1.y * 2000)}`;
    const kB = `${Math.round(p2.x * 2000)},${Math.round(p2.y * 2000)}`;
    const canon = kA < kB ? `${kA}|${kB}|${raw.layerIndex ?? -1}` : `${kB}|${kA}|${raw.layerIndex ?? -1}`;
    if (seenKey.has(canon)) continue;
    seenKey.add(canon);

    internalSegs.push({
      idx: internalSegs.length,
      p1,
      p2,
      n1: raw.p1,
      n2: raw.p2,
      lenIso,
      dir: { x: dx / lenIso, y: dy / lenIso },
      layerIndex: raw.layerIndex,
      raw,
    });
  }

  if (internalSegs.length === 0) return null;

  const seedIso = toIso(seedNorm);
  let bestSeedIdx = -1;
  let bestSeedDistSq = snapRadiusIso * snapRadiusIso;
  let bestSeedProj = seedIso;

  for (let i = 0; i < internalSegs.length; i++) {
    const s = internalSegs[i];
    const { distSq, proj } = pointToSegDistSq(seedIso, s.p1, s.p2);
    if (distSq < bestSeedDistSq) {
      bestSeedDistSq = distSq;
      bestSeedIdx = i;
      bestSeedProj = proj;
    }
  }

  if (bestSeedIdx < 0) return null;

  const seedSeg = internalSegs[bestSeedIdx];

  // Build spatial grid over endpoints for O(1) candidate lookup within maxGapIso
  const cellSize = Math.max(0.012, maxGapIso * 1.15);
  const endpointGrid = new Map<string, EndpointRef[]>();
  const addEndpoint = (pt: IsoPoint, ref: EndpointRef) => {
    const cx = Math.floor(pt.x / cellSize);
    const cy = Math.floor(pt.y / cellSize);
    const key = `${cx},${cy}`;
    let bucket = endpointGrid.get(key);
    if (!bucket) {
      bucket = [];
      endpointGrid.set(key, bucket);
    }
    bucket.push(ref);
  };

  for (let i = 0; i < internalSegs.length; i++) {
    const s = internalSegs[i];
    addEndpoint(s.p1, { segIdx: i, fromStart: true });
    addEndpoint(s.p2, { segIdx: i, fromStart: false });
  }

  const queryEndpointsNear = (pt: IsoPoint, radius: number): EndpointRef[] => {
    const rCells = Math.ceil(radius / cellSize);
    const cx = Math.floor(pt.x / cellSize);
    const cy = Math.floor(pt.y / cellSize);
    const hits: EndpointRef[] = [];
    for (let dx = -rCells; dx <= rCells; dx++) {
      for (let dy = -rCells; dy <= rCells; dy++) {
        const list = endpointGrid.get(`${cx + dx},${cy + dy}`);
        if (list) {
          for (const item of list) hits.push(item);
        }
      }
    }
    return hits;
  };

  interface RankedMove {
    ref: EndpointRef;
    startPt: IsoPoint;
    endPt: IsoPoint;
    outDir: IsoPoint;
    gapDist: number;
    stepCost: number;
  }

  const getRankedContinuations = (
    tip: IsoPoint,
    inDir: IsoPoint,
    visited: Set<number>,
    seedLayer: number | undefined,
    searchRadius: number
  ): RankedMove[] => {
    const rawRefs = queryEndpointsNear(tip, searchRadius);
    const moves: RankedMove[] = [];

    for (const ref of rawRefs) {
      if (visited.has(ref.segIdx)) continue;
      const cand = internalSegs[ref.segIdx];
      const startPt = ref.fromStart ? cand.p1 : cand.p2;
      const endPt = ref.fromStart ? cand.p2 : cand.p1;
      const outDir = ref.fromStart ? cand.dir : { x: -cand.dir.x, y: -cand.dir.y };

      const gapDist = distIso(tip, startPt);
      if (gapDist > searchRadius) continue;

      const dotTurn = Math.max(-1, Math.min(1, inDir.x * outDir.x + inDir.y * outDir.y));
      const turnDeg = (Math.acos(dotTurn) * 180) / Math.PI;
      // Reject hairpin self-reversals across double-lines/ticks
      if (turnDeg > 152) continue;

      // Smart corner priority: collinear continuations and clean 90deg / 45deg CAD corners beat oblique stubs
      let turnPenalty: number;
      if (turnDeg <= 14) {
        turnPenalty = 0.0;
      } else if (Math.abs(turnDeg - 90) <= 12) {
        turnPenalty = 0.055;
      } else if (Math.abs(turnDeg - 45) <= 10 || Math.abs(turnDeg - 135) <= 10) {
        turnPenalty = 0.13;
      } else {
        turnPenalty = 0.24 + (turnDeg / 180) * 0.42;
      }

      // Balanced gap bridging heuristic
      let gapPenalty = 0;
      if (gapDist > connectTolIso) {
        const gdx = (startPt.x - tip.x) / gapDist;
        const gdy = (startPt.y - tip.y) / gapDist;
        const alignForward = inDir.x * gdx + inDir.y * gdy;
        const ratio = gapDist / Math.max(1e-6, searchRadius);

        // Allow clean corner intersection jump if turning ~90deg onto a perpendicular wall
        const isTrimmedCornerJump =
          Math.abs(turnDeg - 90) <= 14 && gapDist <= searchRadius * 0.72 && alignForward >= -0.15;

        let lateralPenalty = 0;
        if (!isTrimmedCornerJump && gapDist > connectTolIso * 1.8 && alignForward < 0.45) {
          // Jumping sideways onto a parallel adjacent line is heavily penalized
          lateralPenalty = 0.85 * (1 - Math.max(0, alignForward));
        }

        // Tiny bonus penalty favoring longer structural lines over tiny hatch/tick stubs
        const stubPenalty = cand.lenIso < 0.008 ? 0.18 : 0;
        gapPenalty = 0.3 * Math.pow(ratio, 1.25) + lateralPenalty + stubPenalty;
      }

      const layerPenalty =
        seedLayer !== undefined && cand.layerIndex !== undefined && cand.layerIndex !== seedLayer
          ? 0.24
          : 0;

      moves.push({
        ref,
        startPt,
        endPt,
        outDir,
        gapDist,
        stepCost: turnPenalty + gapPenalty + layerPenalty,
      });
    }

    moves.sort((a, b) => a.stepCost - b.stepCost);
    return moves;
  };

  interface WalkDirectionResult {
    vertices: IsoPoint[];
    gaps: CadTraceGap[];
    usedSegIds: number[];
    totalCost: number;
    firstFork?: {
      stepIndex: number;
      altMove: RankedMove;
    };
  }

  const walkOneWay = (
    startTip: IsoPoint,
    startDir: IsoPoint,
    initialVisited: Set<number>,
    forcedFirstStep?: { atStep: number; move: RankedMove }
  ): WalkDirectionResult => {
    const visited = new Set<number>(initialVisited);
    const vertices: IsoPoint[] = [];
    const gaps: CadTraceGap[] = [];
    const usedSegIds: number[] = [];
    let totalCost = 0;
    let tip = startTip;
    let dir = startDir;
    let firstFork: WalkDirectionResult['firstFork'];

    for (let step = 0; step < maxSteps; step++) {
      let chosen: RankedMove | undefined;
      if (forcedFirstStep && step === forcedFirstStep.atStep && !visited.has(forcedFirstStep.move.ref.segIdx)) {
        chosen = forcedFirstStep.move;
      } else {
        const moves = getRankedContinuations(tip, dir, visited, seedSeg.layerIndex, maxGapIso);
        if (moves.length === 0) break;
        chosen = moves[0];
        // Disallow bridging a massive low-confidence lateral jump
        if (chosen.stepCost > 0.92) break;
        if (!firstFork && moves.length >= 2 && moves[1].stepCost - moves[0].stepCost <= 0.42 && moves[1].stepCost <= 0.78) {
          firstFork = { stepIndex: step, altMove: moves[1] };
        }
      }

      visited.add(chosen.ref.segIdx);
      usedSegIds.push(chosen.ref.segIdx);
      totalCost += chosen.stepCost;

      if (chosen.gapDist > connectTolIso) {
        gaps.push({
          p1: toNorm(tip),
          p2: toNorm(chosen.startPt),
          distanceNorm: distIso(tip, chosen.startPt) / safeAspect,
        });
        vertices.push(chosen.startPt);
      }

      vertices.push(chosen.endPt);
      tip = chosen.endPt;
      dir = chosen.outDir;

      // Stop if chain naturally looped back onto seed opposite endpoint
      if (usedSegIds.length >= 2 && distIso(tip, seedSeg.p1) <= connectTolIso) {
        break;
      }
    }

    return { vertices, gaps, usedSegIds, totalCost, firstFork };
  };

  // 1. Open chain bidirectional walk from seed
  const seedVisited = new Set<number>([seedSeg.idx]);
  const fwdWalk = walkOneWay(seedSeg.p2, seedSeg.dir, seedVisited);
  const visitedWithFwd = new Set<number>(seedVisited);
  for (const id of fwdWalk.usedSegIds) visitedWithFwd.add(id);

  // Check if forward walk already reached near seedSeg.p1 -> don't double-walk back over the loop
  const fwdEnd = fwdWalk.vertices.length > 0 ? fwdWalk.vertices[fwdWalk.vertices.length - 1] : seedSeg.p2;
  const fwdClosedToSeed = fwdWalk.usedSegIds.length >= 2 && distIso(fwdEnd, seedSeg.p1) <= maxGapIso * 1.15;

  const bwdWalk = fwdClosedToSeed
    ? { vertices: [], gaps: [], usedSegIds: [], totalCost: 0 }
    : walkOneWay(seedSeg.p1, { x: -seedSeg.dir.x, y: -seedSeg.dir.y }, visitedWithFwd);

  const openIsoPts: IsoPoint[] = [
    ...bwdWalk.vertices.slice().reverse(),
    seedSeg.p1,
    seedSeg.p2,
    ...fwdWalk.vertices,
  ];
  const openGaps: CadTraceGap[] = [
    ...bwdWalk.gaps.map((g) => ({ p1: g.p2, p2: g.p1, distanceNorm: g.distanceNorm })),
    ...fwdWalk.gaps,
  ];
  const openMatchedSegs = 1 + fwdWalk.usedSegIds.length + bwdWalk.usedSegIds.length;
  const openNormPts = deduplicateNormPath(openIsoPts.map(toNorm), openGaps);

  const openAvgStep =
    openMatchedSegs > 1 ? (fwdWalk.totalCost + bwdWalk.totalCost) / (openMatchedSegs - 1) : 0.15;
  const openHypothesis: CadTraceHypothesis = {
    id: 'trace-open',
    label: 'Open Chain',
    points: openNormPts,
    closed: false,
    bridgedGaps: openGaps,
    matchedSegmentsCount: openMatchedSegs,
    layerIndex: seedSeg.layerIndex,
    score: Math.max(0.1, Math.min(0.98, 0.88 - openAvgStep * 0.45 + Math.min(0.1, openMatchedSegs * 0.015))),
  };

  // 2. Goal-directed A* loop search from seed.p2 back to seed.p1
  interface LoopNode {
    tip: IsoPoint;
    dir: IsoPoint;
    gCost: number;
    fCost: number;
    pts: IsoPoint[];
    gaps: CadTraceGap[];
    used: Set<number>;
  }

  const loopQueue: LoopNode[] = [
    {
      tip: seedSeg.p2,
      dir: seedSeg.dir,
      gCost: 0,
      fCost: distIso(seedSeg.p2, seedSeg.p1),
      pts: [seedSeg.p1, seedSeg.p2],
      gaps: [],
      used: new Set([seedSeg.idx]),
    },
  ];

  let bestClosedHypothesis: CadTraceHypothesis | null = null;
  let bestLoopScore = Infinity;
  let expansions = 0;
  const loopMaxGap = maxGapIso * 1.15;

  while (loopQueue.length > 0 && expansions < 320) {
    // Pop lowest fCost
    let minIdx = 0;
    for (let q = 1; q < loopQueue.length; q++) {
      if (loopQueue[q].fCost < loopQueue[minIdx].fCost) minIdx = q;
    }
    const curr = loopQueue[minIdx];
    loopQueue[minIdx] = loopQueue[loopQueue.length - 1];
    loopQueue.pop();
    expansions++;

    const depth = curr.used.size - 1;
    // Check direct closure back to seed.p1
    if (depth >= 2) {
      const closeDist = distIso(curr.tip, seedSeg.p1);
      if (closeDist <= loopMaxGap) {
        const dotClose = Math.max(-1, Math.min(1, curr.dir.x * seedSeg.dir.x + curr.dir.y * seedSeg.dir.y));
        const closeTurnDeg = (Math.acos(dotClose) * 180) / Math.PI;
        if (closeTurnDeg <= 145) {
          const area = polygonAreaIso(curr.pts);
          if (area >= 1e-5) {
            const closeGapCost = closeDist > connectTolIso ? 0.25 * (closeDist / loopMaxGap) : 0;
            const totalLoopCost = (curr.gCost + closeGapCost) / Math.max(2, depth);
            if (totalLoopCost < bestLoopScore) {
              bestLoopScore = totalLoopCost;
              const loopGaps = [...curr.gaps];
              if (closeDist > connectTolIso) {
                loopGaps.push({
                  p1: toNorm(curr.tip),
                  p2: toNorm(seedSeg.p1),
                  distanceNorm: closeDist / safeAspect,
                });
              }
              const loopNormPts = deduplicateNormPath(curr.pts.map(toNorm), loopGaps);
              if (loopNormPts.length >= 3) {
                bestClosedHypothesis = {
                  id: 'trace-closed',
                  label: 'Closed Loop',
                  points: loopNormPts,
                  closed: true,
                  bridgedGaps: loopGaps,
                  matchedSegmentsCount: curr.used.size,
                  layerIndex: seedSeg.layerIndex,
                  score: Math.max(0.15, Math.min(0.99, 0.94 - totalLoopCost * 0.48)),
                };
              }
            }
          }
        }
      }
    }

    if (depth >= Math.min(44, maxSteps)) continue;

    const moves = getRankedContinuations(curr.tip, curr.dir, curr.used, seedSeg.layerIndex, loopMaxGap);
    const branchCap = Math.min(3, moves.length);
    for (let m = 0; m < branchCap; m++) {
      const mv = moves[m];
      if (mv.stepCost > 0.88) break;
      const nextUsed = new Set(curr.used);
      nextUsed.add(mv.ref.segIdx);
      const nextPts = [...curr.pts];
      const nextGaps = [...curr.gaps];
      if (mv.gapDist > connectTolIso) {
        nextGaps.push({
          p1: toNorm(curr.tip),
          p2: toNorm(mv.startPt),
          distanceNorm: mv.gapDist / safeAspect,
        });
        nextPts.push(mv.startPt);
      }
      nextPts.push(mv.endPt);
      const nextG = curr.gCost + mv.stepCost;
      const heuristic = distIso(mv.endPt, seedSeg.p1) * 4.5;
      loopQueue.push({
        tip: mv.endPt,
        dir: mv.outDir,
        gCost: nextG,
        fCost: nextG + heuristic,
        pts: nextPts,
        gaps: nextGaps,
        used: nextUsed,
      });
    }
    if (loopQueue.length > 180) {
      loopQueue.sort((a, b) => a.fCost - b.fCost);
      loopQueue.length = 120;
    }
  }

  // Fallback closed inference if the open chain's outer ends naturally come close to each other
  if (!bestClosedHypothesis && openIsoPts.length >= 3) {
    const firstIso = openIsoPts[0];
    const lastIso = openIsoPts[openIsoPts.length - 1];
    const endDist = distIso(lastIso, firstIso);
    if (endDist <= maxGapIso * 1.45 && polygonAreaIso(openIsoPts) >= 1e-5) {
      const closedGaps = [...openGaps];
      if (endDist > connectTolIso) {
        closedGaps.push({
          p1: toNorm(lastIso),
          p2: toNorm(firstIso),
          distanceNorm: endDist / safeAspect,
        });
      }
      const pts = deduplicateNormPath(openIsoPts.map(toNorm), closedGaps);
      if (pts.length >= 3) {
        bestClosedHypothesis = {
          id: 'trace-closed',
          label: 'Closed Loop',
          points: pts,
          closed: true,
          bridgedGaps: closedGaps,
          matchedSegmentsCount: openMatchedSegs,
          layerIndex: seedSeg.layerIndex,
          score: Math.max(0.2, openHypothesis.score - 0.04),
        };
      }
    }
  }

  // 3. Alternative branch at primary junction fork (if distinct)
  let altHypothesis: CadTraceHypothesis | null = null;
  if (fwdWalk.firstFork) {
    const altFwd = walkOneWay(seedSeg.p2, seedSeg.dir, seedVisited, {
      atStep: fwdWalk.firstFork.stepIndex,
      move: fwdWalk.firstFork.altMove,
    });
    const altIsoPts = [...bwdWalk.vertices.slice().reverse(), seedSeg.p1, seedSeg.p2, ...altFwd.vertices];
    const altGaps = [
      ...bwdWalk.gaps.map((g) => ({ p1: g.p2, p2: g.p1, distanceNorm: g.distanceNorm })),
      ...altFwd.gaps,
    ];
    const altNormPts = deduplicateNormPath(altIsoPts.map(toNorm), altGaps);
    if (altNormPts.length >= 2 && !arePathsSimilar(altNormPts, openNormPts)) {
      const matched = 1 + bwdWalk.usedSegIds.length + altFwd.usedSegIds.length;
      altHypothesis = {
        id: 'trace-alt',
        label: 'Alternative Branch',
        points: altNormPts,
        closed: false,
        bridgedGaps: altGaps,
        matchedSegmentsCount: matched,
        layerIndex: seedSeg.layerIndex,
        score: Math.max(0.1, openHypothesis.score - 0.14),
      };
    }
  }

  // Auto-decide whether closed loop or open wall chain is the stronger primary geometry
  const rawHypotheses: CadTraceHypothesis[] = [];
  if (bestClosedHypothesis && bestClosedHypothesis.score >= openHypothesis.score - 0.06) {
    rawHypotheses.push(bestClosedHypothesis, openHypothesis);
  } else {
    rawHypotheses.push(openHypothesis);
    if (bestClosedHypothesis) rawHypotheses.push(bestClosedHypothesis);
  }
  if (altHypothesis && !rawHypotheses.some((h) => arePathsSimilar(h.points, altHypothesis!.points) && h.closed === altHypothesis!.closed)) {
    rawHypotheses.push(altHypothesis);
  }

  // Deduplicate exact matches if open and closed share identical points + closure (never happens since closed differs)
  const hypotheses = rawHypotheses.slice(0, 3);
  if (hypotheses.length === 0) return null;

  return {
    seedPoint: toNorm(bestSeedProj),
    seedSegment: seedSeg.raw,
    primaryHypothesis: hypotheses[0],
    hypotheses,
  };
}

function deduplicateNormPath(
  pts: NormalizedPoint[],
  protectedGaps: CadTraceGap[]
): NormalizedPoint[] {
  if (pts.length <= 2) return pts;

  const isGapEndpoint = (p: NormalizedPoint) =>
    protectedGaps.some(
      (g) =>
        Math.hypot(p.x - g.p1.x, p.y - g.p1.y) < 1e-4 ||
        Math.hypot(p.x - g.p2.x, p.y - g.p2.y) < 1e-4
    );

  // Pass 1: collapse consecutive duplicate vertices
  const deduped: NormalizedPoint[] = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const prev = deduped[deduped.length - 1];
    if (Math.hypot(pts[i].x - prev.x, pts[i].y - prev.y) > 1e-5) {
      deduped.push(pts[i]);
    }
  }
  if (deduped.length <= 2) return deduped;

  // Pass 2: remove strictly redundant collinear interior vertices unless touching a bridged gap
  const simplified: NormalizedPoint[] = [deduped[0]];
  for (let i = 1; i < deduped.length - 1; i++) {
    const a = simplified[simplified.length - 1];
    const b = deduped[i];
    const c = deduped[i + 1];
    if (isGapEndpoint(b)) {
      simplified.push(b);
      continue;
    }
    const abx = b.x - a.x;
    const aby = b.y - a.y;
    const bcx = c.x - b.x;
    const bcy = c.y - b.y;
    const lenAb = Math.hypot(abx, aby);
    const lenBc = Math.hypot(bcx, bcy);
    if (lenAb > 1e-6 && lenBc > 1e-6) {
      const cross = Math.abs(abx * bcy - aby * bcx) / (lenAb * lenBc);
      const dot = (abx * bcx + aby * bcy) / (lenAb * lenBc);
      if (cross < 0.008 && dot > 0.995) {
        continue;
      }
    }
    simplified.push(b);
  }
  simplified.push(deduped[deduped.length - 1]);
  return simplified;
}
