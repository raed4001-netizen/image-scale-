import {
  AppLanguage,
  CadCurvePrimitive,
  CadLayerInfo,
  CadTextAnnotation,
  DuctRunMetadata,
  DuctSegmentCurve,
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
  convertLength,
  getScaleFactorPerHeight,
  isotropicDistance,
  solveCircularArcFromThreePoints,
} from './geometry';
import { classifyHvacLayerSystem } from './hvacDuctTakeoff';
import { detectVectorDuctCenterline } from './ductCenterlineEngine';
import { getSmacnaGaugeLabel, parseDuctSizeTag } from './hvacFittingsAndSizesEngine';

export interface CadArcElbowHit {
  curve: CadCurvePrimitive;
  sweepDeg: number;
  radiusIso: number;
  radiusMm?: number;
  midPoint: NormalizedPoint;
  startPoint: NormalizedPoint;
  endPoint: NormalizedPoint;
  arcSamples: NormalizedPoint[];
  snapPoint: NormalizedPoint;
  distIso: number;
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
}

function normalizeAngleSweep(startAngle: number, endAngle: number): number {
  let sweep = endAngle - startAngle;
  while (sweep < 0) sweep += Math.PI * 2;
  while (sweep > Math.PI * 2) sweep -= Math.PI * 2;
  if (sweep > Math.PI) sweep = Math.PI * 2 - sweep;
  return sweep;
}

function sampleCadArcPoints(
  curve: CadCurvePrimitive,
  steps = 7
): {
  midPoint: NormalizedPoint;
  startPoint: NormalizedPoint;
  endPoint: NormalizedPoint;
  samples: NormalizedPoint[];
  sweepRad: number;
} {
  let delta = curve.endAngle - curve.startAngle;
  while (delta < -Math.PI) delta += Math.PI * 2;
  while (delta > Math.PI) delta -= Math.PI * 2;
  if (Math.abs(delta) < 1e-4) {
    delta = normalizeAngleSweep(curve.startAngle, curve.endAngle);
  }
  const samples: NormalizedPoint[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = curve.startAngle + (delta * i) / steps;
    samples.push({
      x: Math.max(0, Math.min(1, curve.cx + Math.cos(a) * curve.rx)),
      y: Math.max(0, Math.min(1, curve.cy + Math.sin(a) * curve.ry)),
    });
  }
  return {
    startPoint: samples[0],
    endPoint: samples[samples.length - 1],
    midPoint: samples[Math.floor(samples.length / 2)],
    samples,
    sweepRad: Math.abs(delta),
  };
}

/**
 * Finds the nearest CAD `ARC` primitive around a cursor or vertex — ideal for detecting
 * curved HVAC elbow arcs (`كوع آرك`) and reading their sweep angle and centerline radius.
 */
export function findNearestCadArcElbow(
  pt: NormalizedPoint,
  curvePrimitives: CadCurvePrimitive[] | undefined,
  options: {
    aspectRatio: number;
    calibration?: PageCalibration;
    hiddenLayerIndices?: ReadonlySet<number>;
    maxDistIso?: number;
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
    if (rIso < 0.0015 || rIso > 0.14) continue;

    const { midPoint, startPoint, endPoint, samples, sweepRad } = sampleCadArcPoints(c, 8);
    const sweepDeg = Math.round((sweepRad * 180) / Math.PI);
    if (sweepDeg < 20 || sweepDeg > 135) continue;

    // Measure closest distance to any sampled point on arc OR arc center bounding region
    let closestPt = midPoint;
    let minD = isotropicDistance(pt, midPoint, aspect);
    for (let s = 0; s < samples.length; s++) {
      const d = isotropicDistance(pt, samples[s], aspect);
      if (d < minD) {
        minD = d;
        closestPt = samples[s];
      }
    }
    const centerDist = isotropicDistance(pt, { x: c.cx, y: c.cy }, aspect);
    // Also catch clicks near the elbow corner intersection (between center and rim)
    const effectiveDist = Math.min(minD, centerDist < rIso * 1.35 ? minD * 0.7 : minD);

    if (effectiveDist < bestDist) {
      bestDist = effectiveDist;
      const radiusMm =
        mmPerHeight && mmPerHeight > 0 ? Math.round(rIso * mmPerHeight) : undefined;
      best = {
        curve: c,
        sweepDeg,
        radiusIso: rIso,
        radiusMm,
        midPoint,
        startPoint,
        endPoint,
        arcSamples: samples,
        snapPoint: closestPt,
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
    segmentCurves?: DuctSegmentCurve[];
    events?: DuctVertexEvent[];
  },
  calibration: PageCalibration | undefined,
  aspectRatio: number
): { netLengthMeters: number; surfaceAreaSqM: number } {
  if (points.length < 2 || !calibration) {
    return { netLengthMeters: 0, surfaceAreaSqM: 0 };
  }
  const mmPerHeight = getScaleFactorPerHeight(calibration, 'mm');
  if (!mmPerHeight || mmPerHeight <= 0) {
    return { netLengthMeters: 0, surfaceAreaSqM: 0 };
  }
  const aspect = Math.max(0.1, aspectRatio || 1);
  const curveBySeg = new Map<number, DuctSegmentCurve>();
  if (meta.segmentCurves) {
    for (const c of meta.segmentCurves) curveBySeg.set(c.segmentIndex, c);
  }
  const reducerEventBySeg = new Map<number, DuctVertexEvent>();
  if (meta.events) {
    for (const ev of meta.events) {
      if (ev.fittingType === 'REDUCER') {
        const segIdx = ev.segmentIndex ?? Math.max(0, ev.vertexIndex - 1);
        reducerEventBySeg.set(segIdx, ev);
      }
    }
  }

  const calcPerimeterM = (
    shape: 'RECTANGULAR' | 'ROUND' | 'FLEX',
    wMm?: number,
    hMm?: number,
    dMm?: number
  ): number => {
    if (shape === 'ROUND' && dMm && dMm > 0) {
      return (Math.PI * dMm) / 1000;
    }
    if (wMm && wMm > 0) {
      const h = hMm && hMm > 0 ? hMm : wMm;
      return (2 * (wMm + h)) / 1000;
    }
    return 0;
  };

  let currW = meta.widthMm;
  let currH = meta.heightMm;
  let currD = meta.diameterMm;
  let netLengthMeters = 0;
  let surfaceAreaSqM = 0;

  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const curve = curveBySeg.get(i);
    const iso =
      curve?.kind === 'ELBOW_ARC' && curve.apex
        ? solveCircularArcFromThreePoints(a, curve.apex, b, aspect).arcLengthIso
        : isotropicDistance(a, b, aspect);
    const segMeters = (iso * mmPerHeight) / 1000;
    netLengthMeters += segMeters;

    const pStartM = calcPerimeterM(meta.shape, currW, currH, currD);
    const redSource =
      curve?.kind === 'REDUCER' ? curve : reducerEventBySeg.get(i);
    if (
      redSource &&
      (redSource.endWidthMm || redSource.endHeightMm || redSource.endDiameterMm)
    ) {
      const nextW = redSource.endWidthMm ?? currW;
      const nextH = redSource.endHeightMm ?? currH;
      const nextD = redSource.endDiameterMm ?? currD;
      const pEndM = calcPerimeterM(meta.shape, nextW, nextH, nextD);
      const avgPerimM =
        pStartM > 0 && pEndM > 0
          ? (pStartM + pEndM) * 0.5
          : Math.max(pStartM, pEndM);
      surfaceAreaSqM += segMeters * avgPerimM;
      currW = nextW;
      currH = nextH;
      currD = nextD;
    } else if (pStartM > 0) {
      surfaceAreaSqM += segMeters * pStartM;
    }
  }

  return { netLengthMeters, surfaceAreaSqM };
}

/**
 * Inserts a new vertex at `insertAtIndex` (splitting segment `insertAtIndex - 1`) and
 * remaps `events` and `segmentCurves` cleanly.
 */
export function insertVertexInDuctRun(
  points: NormalizedPoint[],
  insertAtIndex: number,
  newPoint: NormalizedPoint,
  events: DuctVertexEvent[] = [],
  segmentCurves: DuctSegmentCurve[] = []
): {
  points: NormalizedPoint[];
  events: DuctVertexEvent[];
  segmentCurves: DuctSegmentCurve[];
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
  return { points: nextPoints, events: nextEvents, segmentCurves: nextCurves };
}

/**
 * Deletes vertex at `removeIndex` if `points.length > minVertices`, remapping `events` and `segmentCurves`.
 */
export function deleteVertexFromDuctRun(
  points: NormalizedPoint[],
  removeIndex: number,
  minVertices = 2,
  events: DuctVertexEvent[] = [],
  segmentCurves: DuctSegmentCurve[] = []
): {
  points: NormalizedPoint[];
  events: DuctVertexEvent[];
  segmentCurves: DuctSegmentCurve[];
  deleted: boolean;
} {
  if (points.length <= minVertices || removeIndex < 0 || removeIndex >= points.length) {
    return { points, events, segmentCurves, deleted: false };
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
  return { points: nextPoints, events: nextEvents, segmentCurves: nextCurves, deleted: true };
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

    // Check CAD Arc Elbow near interior vertex (or between prev and curr)
    if (i > 0 && i < points.length - 1) {
      const arcHit = findNearestCadArcElbow(pt, curvePrimitives, {
        aspectRatio: aspect,
        calibration,
        hiddenLayerIndices,
        maxDistIso: 0.032,
      });
      if (arcHit) {
        arcHitsByVertex.set(i, arcHit);
        autoEvents.push({
          vertexIndex: i,
          fittingType: 'ELBOW_ARC',
          angleDeg: arcHit.sweepDeg,
          arcRadiusMm: arcHit.radiusMm,
          detectedFromCad: true,
        });
        continue;
      }

      if (offsetConsumed.has(i)) {
        continue;
      }

      const ang = turnAngles[i];
      const absAng = Math.abs(ang);

      // Check for Z/S-Offset across vertex i and i+1
      if (i + 1 < points.length - 1) {
        const nextAng = turnAngles[i + 1];
        const absNext = Math.abs(nextAng);
        const jogIso = isotropicDistance(points[i], points[i + 1], aspect);
        if (
          ang * nextAng < 0 &&
          absAng >= 20 &&
          absAng <= 72 &&
          absNext >= 20 &&
          absNext <= 72 &&
          Math.abs(absAng - absNext) <= 18 &&
          jogIso <= 0.12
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

      if (absAng >= 68 && absAng <= 115) {
        autoEvents.push({
          vertexIndex: i,
          fittingType: 'ELBOW_90',
          angleDeg: Math.round(absAng),
          detectedFromCad: false,
        });
      } else if (absAng >= 22 && absAng < 68) {
        autoEvents.push({
          vertexIndex: i,
          fittingType: 'ELBOW_45',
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

  // 3. Calculate total centerline length (with ELBOW_ARC circular lengths) & GI sheet metal area (with REDUCER frustums)
  const curveBySeg = new Map<number, DuctSegmentCurve>();
  for (const c of segmentCurves) curveBySeg.set(c.segmentIndex, c);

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

  const { netLengthMeters, surfaceAreaSqM } = computeDuctRunLengthAndGiArea(
    points,
    {
      shape,
      widthMm,
      heightMm,
      diameterMm,
      segmentCurves,
      events: autoEvents,
    },
    calibration,
    aspect
  );

  let maxSideMm = 0;
  if (shape === 'ROUND' && diameterMm && diameterMm > 0) {
    maxSideMm = diameterMm;
  } else if (widthMm && widthMm > 0) {
    const h = heightMm && heightMm > 0 ? heightMm : widthMm;
    maxSideMm = Math.max(widthMm, h);
  }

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
    gaugeLabel: getSmacnaGaugeLabel(maxSideMm),
  };
}

export function summarizeDuctVertexEvents(events: DuctVertexEvent[]): {
  elbows90: number;
  elbows45: number;
  elbowsArc: number;
  offsets: number;
  connections: number;
  reducers: number;
  dampers: number;
  endCaps: number;
} {
  let elbows90 = 0;
  let elbows45 = 0;
  let elbowsArc = 0;
  let offsets = 0;
  let connections = 0;
  let reducers = 0;
  let dampers = 0;
  let endCaps = 0;
  for (const e of events) {
    switch (e.fittingType) {
      case 'ELBOW_90':
        elbows90++;
        break;
      case 'ELBOW_45':
        elbows45++;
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
      case 'END_CAP':
        endCaps++;
        break;
      default:
        break;
    }
  }
  return { elbows90, elbows45, elbowsArc, offsets, connections, reducers, dampers, endCaps };
}

export function getDuctFittingEventShortLabel(
  ev: DuctVertexEvent,
  language: AppLanguage
): string {
  const ar = language === 'ar';
  switch (ev.fittingType) {
    case 'ELBOW_90':
      return ar
        ? `كوع ${ev.angleDeg ?? 90}°`
        : `${ev.angleDeg ?? 90}° Elbow`;
    case 'ELBOW_45':
      return ar
        ? `كوع ${ev.angleDeg ?? 45}°`
        : `${ev.angleDeg ?? 45}° Elbow`;
    case 'ELBOW_ARC':
      return ar
        ? `كوع آرك ${ev.angleDeg ?? 90}°${ev.arcRadiusMm ? ` R${ev.arcRadiusMm}` : ''}`
        : `Arc ${ev.angleDeg ?? 90}°${ev.arcRadiusMm ? ` R${ev.arcRadiusMm}` : ''}`;
    case 'OFFSET':
      return ar
        ? `أوفست${ev.offsetDepthMm ? ` ${ev.offsetDepthMm}mm` : ''}`
        : `Offset${ev.offsetDepthMm ? ` ${ev.offsetDepthMm}mm` : ''}`;
    case 'TEE_CONNECTION':
      return ar
        ? `كونيكشن${ev.connectionSize ? ` (${ev.connectionSize})` : ''}`
        : `Conn${ev.connectionSize ? ` (${ev.connectionSize})` : ''}`;
    case 'REDUCER':
      return ar
        ? `نقّاص${ev.connectionSize ? ` →${ev.connectionSize}` : ''}`
        : `Reducer${ev.connectionSize ? ` →${ev.connectionSize}` : ''}`;
    case 'DAMPER':
      return ar ? 'دنبر' : 'Damper';
    case 'END_CAP':
      return ar ? 'طبة نهاية' : 'End Cap';
    default:
      return '';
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

  const parts: string[] = [sysNames[meta.system] || (ar ? 'دكت' : 'Duct')];

  if (meta.shape === 'ROUND' && meta.diameterMm) {
    parts.push(`Ø${meta.diameterMm}`);
  } else if (meta.widthMm && meta.heightMm) {
    parts.push(`${meta.widthMm}×${meta.heightMm}`);
  } else if (meta.widthMm) {
    parts.push(`${meta.widthMm}mm`);
  }

  if (meta.elevationMm) {
    parts.push(ar ? `ارتفاع ${meta.elevationMm}` : `H:${meta.elevationMm}`);
  }

  const c = summarizeDuctVertexEvents(meta.events);
  const totalElbows = c.elbows90 + c.elbows45 + c.elbowsArc;
  if (c.elbowsArc > 0) {
    parts.push(ar ? `${c.elbowsArc} كوع آرك` : `${c.elbowsArc} Arc`);
  }
  if (c.elbows90 + c.elbows45 > 0) {
    parts.push(
      ar ? `${c.elbows90 + c.elbows45} كوع` : `${c.elbows90 + c.elbows45} Elbow`
    );
  } else if (totalElbows === 0 && c.offsets === 0 && c.connections === 0 && lengthMeters) {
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

  if (meta.notes?.trim()) {
    parts.push(meta.notes.trim());
  }

  return parts.join(' · ');
}

export function buildQuantitiesDuctCsvSection(
  items: Array<{ label: string; points?: NormalizedPoint[]; ductMeta?: DuctRunMetadata }>,
  computeMeters: (idx: number) => number,
  language: AppLanguage,
  computeGiAreaSqM?: (idx: number) => number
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
    'Run Label,System,Shape,Width (mm),Height/Dia (mm),Elevation (mm),Length (m),GI Area (m2),Elbows 90/45,Arc Elbows,Offsets,Connections,Reducers,Dampers,Notes'
  );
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
    const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
    rows.push(
      [
        esc(item.label),
        dm.system,
        dm.shape,
        dm.widthMm ?? '',
        dm.shape === 'ROUND' ? (dm.diameterMm ?? '') : (dm.heightMm ?? ''),
        dm.elevationMm ?? '',
        lenM > 0 ? lenM.toFixed(2) : '',
        areaSqM,
        c.elbows90 + c.elbows45,
        c.elbowsArc,
        c.offsets,
        c.connections,
        c.reducers,
        c.dampers,
        esc(dm.notes ?? ''),
      ].join(',')
    );
  });
  return rows.join('\r\n');
}
