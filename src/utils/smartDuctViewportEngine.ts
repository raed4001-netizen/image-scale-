import {
  AppLanguage,
  CadCurvePrimitive,
  CadGpuBlockInstances,
  CadLayerInfo,
  CadTextAnnotation,
  DuctAttachedSymbol,
  DuctVertexEvent,
  DuctVertexFittingType,
  GiantDuctTraceResult,
  HvacSystemCategory,
  NormalizedPoint,
  NormalizedRect,
  PageCalibration,
  PdfVectorSegment,
  ProjectLayerRolesMap,
  SmartDetectedDuctLine,
  SmartDetectedHvacSymbol,
  SmartDuctAiAssistResponse,
  SmartDuctShapeSource,
  SmartDuctSymbolCategory,
  SmartViewportDuctScan,
  SpatialIndexLike,
} from '../types/scalemeter';
import { getScaleFactorPerHeight, isotropicDistance } from './geometry';
import {
  classifyHvacLayerSystem,
  isDuctOrFlexLayer,
  mergeSegmentsIntoGiantRuns,
  traceGiantDuctLine,
} from './hvacDuctTakeoff';
import {
  detectDuctFittings,
  parseDuctSizeTag,
} from './hvacFittingsAndSizesEngine';
import { parseCfmFromCadText } from './hvacSectionSizingEngine';
import { parseElevationMmFromCadText } from './ductLineInfoEngine';
import { computeTurnAngleSignedDeg } from './smartDuctPathEngine';

function countUniqueRunElbows(run: GiantDuctTraceResult, aspectRatio: number): number {
  const pts = run.points;
  if (!pts || pts.length < 2) return 0;

  const arcSegs = new Set<number>();
  for (const c of run.segmentCurves ?? []) {
    if (c.kind === 'ELBOW_ARC') arcSegs.add(c.segmentIndex);
  }

  let count = arcSegs.size;
  const coveredVertices = new Set<number>();
  for (const segIdx of arcSegs) {
    coveredVertices.add(segIdx);
    coveredVertices.add(segIdx + 1);
  }
  for (const c of run.segmentCurves ?? []) {
    if (c.kind === 'REDUCER' || c.kind === 'OFFSET') {
      coveredVertices.add(c.segmentIndex);
      coveredVertices.add(c.segmentIndex + 1);
    }
  }
  for (const ev of run.events ?? []) {
    if (
      ev.fittingType === 'REDUCER' ||
      ev.fittingType === 'OFFSET' ||
      ev.fittingType === 'TEE_CONNECTION' ||
      ev.fittingType === 'END_CAP' ||
      ev.fittingType === 'DAMPER' ||
      ev.fittingType === 'DIFFUSER' ||
      ev.fittingType === 'VAV_EQUIPMENT'
    ) {
      coveredVertices.add(ev.vertexIndex);
      continue;
    }
    if (ev.fittingType === 'ELBOW_ARC') {
      const segIdx = ev.segmentIndex ?? Math.max(0, ev.vertexIndex - 1);
      if (arcSegs.has(segIdx) || coveredVertices.has(ev.vertexIndex)) {
        coveredVertices.add(ev.vertexIndex);
        continue;
      }
      coveredVertices.add(ev.vertexIndex);
      count++;
      continue;
    }
    if (
      (ev.fittingType === 'ELBOW_90' ||
        ev.fittingType === 'ELBOW_60' ||
        ev.fittingType === 'ELBOW_45' ||
        ev.fittingType === 'ELBOW_30') &&
      !coveredVertices.has(ev.vertexIndex)
    ) {
      coveredVertices.add(ev.vertexIndex);
      count++;
    }
  }

  for (let v = 1; v < pts.length - 1; v++) {
    if (coveredVertices.has(v)) continue;
    const absDeg = Math.abs(
      computeTurnAngleSignedDeg(pts[v - 1], pts[v], pts[v + 1], aspectRatio)
    );
    if (absDeg >= 12 && absDeg <= 150) {
      count++;
    }
  }
  return count;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function hasParallelWallMate(
  seg: PdfVectorSegment,
  pool: PdfVectorSegment[],
  aspectRatio: number
): boolean {
  const ax = seg.p1.x * aspectRatio;
  const ay = seg.p1.y;
  const bx = seg.p2.x * aspectRatio;
  const by = seg.p2.y;
  const dx = bx - ax;
  const dy = by - ay;
  const len = Math.hypot(dx, dy);
  if (len < 0.006) return false;
  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy;
  const ny = ux;
  const aProj = ax * ux + ay * uy;
  const bProj = bx * ux + by * uy;
  const sMin = Math.min(aProj, bProj);
  const sMax = Math.max(aProj, bProj);

  for (let i = 0; i < pool.length; i++) {
    const o = pool[i];
    if (o === seg) continue;
    const oax = o.p1.x * aspectRatio;
    const oay = o.p1.y;
    const obx = o.p2.x * aspectRatio;
    const oby = o.p2.y;
    const odx = obx - oax;
    const ody = oby - oay;
    const olen = Math.hypot(odx, ody);
    if (olen < 0.006) continue;
    const oux = odx / olen;
    const ouy = ody / olen;
    if (Math.abs(ux * oux + uy * ouy) < 0.96) continue;

    const omx = (oax + obx) * 0.5 - ax;
    const omy = (oay + oby) * 0.5 - ay;
    const perp = Math.abs(omx * nx + omy * ny);
    if (perp < 0.0022 || perp > 0.058) continue;

    const oaProj = oax * ux + oay * uy;
    const obProj = obx * ux + oby * uy;
    const oMin = Math.min(oaProj, obProj);
    const oMax = Math.max(oaProj, obProj);
    const overlap = Math.min(sMax, oMax) - Math.max(sMin, oMin);
    if (overlap >= Math.min(len, olen) * 0.45) {
      return true;
    }
  }
  return false;
}

function pointToSegDistIso(
  p: NormalizedPoint,
  a: NormalizedPoint,
  b: NormalizedPoint,
  aspect: number
): { distIso: number; proj: NormalizedPoint; t: number } {
  const px = p.x * aspect;
  const py = p.y;
  const ax = a.x * aspect;
  const ay = a.y;
  const bx = b.x * aspect;
  const by = b.y;
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-12) {
    return { distIso: Math.hypot(px - ax, py - ay), proj: { ...a }, t: 0 };
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  const qx = ax + t * dx;
  const qy = ay + t * dy;
  return {
    distIso: Math.hypot(px - qx, py - qy),
    proj: { x: qx / aspect, y: qy },
    t,
  };
}

function segmentsIntersectIso(
  a1: NormalizedPoint,
  a2: NormalizedPoint,
  b1: NormalizedPoint,
  b2: NormalizedPoint,
  aspect: number
): NormalizedPoint | null {
  const x1 = a1.x * aspect;
  const y1 = a1.y;
  const x2 = a2.x * aspect;
  const y2 = a2.y;
  const x3 = b1.x * aspect;
  const y3 = b1.y;
  const x4 = b2.x * aspect;
  const y4 = b2.y;

  const denom = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4);
  if (Math.abs(denom) <= 1e-10) return null;
  const t = ((x1 - x3) * (y3 - y4) - (y1 - y3) * (x3 - x4)) / denom;
  const u = -((x1 - x2) * (y1 - y3) - (y1 - y2) * (x1 - x3)) / denom;
  if (t >= 0.08 && t <= 0.92 && u >= 0.08 && u <= 0.92) {
    return {
      x: (x1 + t * (x2 - x1)) / aspect,
      y: y1 + t * (y2 - y1),
    };
  }
  return null;
}

const FLEX_TAG_RE = /\b(?:FLEX|F\.?D\.?|FCD|SA\s*FLEX|RA\s*FLEX|EA\s*FLEX)\b/i;

export function classifyDuctGeometryShape(input: {
  layerName?: string;
  textTags?: string[];
  isDoubleWall?: boolean;
  points?: NormalizedPoint[];
  aspectRatio: number;
}): {
  shape: 'RECTANGULAR' | 'ROUND' | 'FLEX';
  source: SmartDuctShapeSource;
  confidence: number;
} {
  const { layerName, textTags = [], isDoubleWall = false, points = [], aspectRatio } = input;

  for (const raw of textTags) {
    if (!raw) continue;
    if (FLEX_TAG_RE.test(raw)) {
      return { shape: 'FLEX', source: 'TAG', confidence: 0.94 };
    }
    const parsed = parseDuctSizeTag(raw);
    if (parsed) {
      return {
        shape: parsed.shape,
        source: 'TAG',
        confidence: 0.95,
      };
    }
  }

  if (layerName && classifyHvacLayerSystem(layerName) === 'FLEX') {
    return { shape: 'FLEX', source: 'LAYER', confidence: 0.9 };
  }

  // Oscillating sinusoidal / zig-zag short chord check for flex duct
  if (points.length >= 5) {
    let alternatingTurns = 0;
    let shortChords = 0;
    let prevSign = 0;
    for (let i = 1; i < points.length - 1; i++) {
      const d1x = (points[i].x - points[i - 1].x) * aspectRatio;
      const d1y = points[i].y - points[i - 1].y;
      const d2x = (points[i + 1].x - points[i].x) * aspectRatio;
      const d2y = points[i + 1].y - points[i].y;
      const l1 = Math.hypot(d1x, d1y);
      const l2 = Math.hypot(d2x, d2y);
      if (l1 > 1e-5 && l2 > 1e-5 && l1 <= 0.025 && l2 <= 0.025) {
        shortChords++;
        const cross = (d1x * d2y - d1y * d2x) / (l1 * l2);
        const sign = Math.abs(cross) > 0.14 ? Math.sign(cross) : 0;
        if (sign !== 0) {
          if (prevSign !== 0 && sign !== prevSign) alternatingTurns++;
          prevSign = sign;
        }
      }
    }
    if (alternatingTurns >= 3 && shortChords >= 4) {
      return { shape: 'FLEX', source: 'FLEX_WAVE', confidence: 0.86 };
    }
  }

  if (isDoubleWall) {
    return { shape: 'RECTANGULAR', source: 'DOUBLE_WALL', confidence: 0.85 };
  }

  return { shape: 'ROUND', source: 'SINGLE_LINE', confidence: 0.72 };
}

function getSymbolShortCode(
  cat: SmartDuctSymbolCategory
): 'DIFF' | 'VAV' | 'FCU' | 'DMP' | 'RED' | 'TEE' {
  switch (cat) {
    case 'DIFFUSER':
      return 'DIFF';
    case 'VAV':
      return 'VAV';
    case 'FCU':
      return 'FCU';
    case 'DAMPER':
      return 'DMP';
    case 'REDUCER':
      return 'RED';
    case 'TEE':
      return 'TEE';
  }
}

function mapFittingKindToSymbolCategory(
  kind: string,
  label: string
): SmartDuctSymbolCategory | null {
  switch (kind) {
    case 'DIFFUSER':
      return 'DIFFUSER';
    case 'VAV_EQUIPMENT':
      return /\bFCU|FAN\s*COIL|AHU|PAU\b/i.test(label) ? 'FCU' : 'VAV';
    case 'DAMPER':
      return 'DAMPER';
    case 'REDUCER':
      return 'REDUCER';
    case 'TEE':
      return 'TEE';
    default:
      return null;
  }
}

/**
 * Blockless Geometric Vector Symbol Detector:
 * Finds HVAC diffusers (box/circle + crossing X or + strokes), dampers (short duct cross collar + blade slash),
 * and VAV/FCU units even when the drawing is a flattened/crowded PDF with zero CAD block names.
 */
function detectBlocklessGeometricSymbolsInViewport(input: {
  viewportSegments: PdfVectorSegment[];
  curvePrimitives: CadCurvePrimitive[];
  textAnnotations: CadTextAnnotation[];
  layers: CadLayerInfo[];
  hiddenLayerIndices?: ReadonlySet<number>;
  aspectRatio: number;
  language: AppLanguage;
}): SmartDetectedHvacSymbol[] {
  const {
    viewportSegments,
    curvePrimitives,
    textAnnotations,
    layers,
    hiddenLayerIndices,
    aspectRatio,
    language,
  } = input;

  const ar = language === 'ar';
  const layerMap = new Map<number, CadLayerInfo>();
  for (const l of layers) layerMap.set(l.index, l);

  const visibleSegs = viewportSegments.filter(
    (s) => s.layerIndex === undefined || !hiddenLayerIndices?.has(s.layerIndex)
  );
  if (visibleSegs.length === 0) return [];

  const results: SmartDetectedHvacSymbol[] = [];

  // 1. Detect X-cross / + diffuser cores (two intersecting diagonal or orthogonal short segments 0.005..0.048 iso)
  const shortSegs: Array<{
    seg: PdfVectorSegment;
    lenIso: number;
    midX: number;
    midY: number;
    ux: number;
    uy: number;
  }> = [];

  for (const s of visibleSegs) {
    if (s.lengthNorm < 0.0045 || s.lengthNorm > 0.055) continue;
    const dx = (s.p2.x - s.p1.x) * aspectRatio;
    const dy = s.p2.y - s.p1.y;
    const len = Math.hypot(dx, dy);
    if (len < 0.0045 || len > 0.055) continue;
    shortSegs.push({
      seg: s,
      lenIso: len,
      midX: (s.p1.x + s.p2.x) * 0.5,
      midY: (s.p1.y + s.p2.y) * 0.5,
      ux: dx / len,
      uy: dy / len,
    });
  }

  // Grid index shortSegs for fast O(N) pair matching
  const cellSize = 0.028;
  const grid = new Map<string, number[]>();
  const keyOf = (x: number, y: number) =>
    `${Math.floor(x / cellSize)}_${Math.floor(y / cellSize)}`;

  for (let i = 0; i < shortSegs.length; i++) {
    const k = keyOf(shortSegs[i].midX, shortSegs[i].midY);
    const arr = grid.get(k);
    if (arr) arr.push(i);
    else grid.set(k, [i]);
  }

  const usedSegIdx = new Set<number>();

  for (let i = 0; i < shortSegs.length && results.length < 160; i++) {
    if (usedSegIdx.has(i)) continue;
    const a = shortSegs[i];
    const gx = Math.floor(a.midX / cellSize);
    const gy = Math.floor(a.midY / cellSize);

    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const bucket = grid.get(`${gx + dx}_${gy + dy}`);
        if (!bucket) continue;
        for (const j of bucket) {
          if (j <= i || usedSegIdx.has(j)) continue;
          const b = shortSegs[j];
          if (
            a.seg.layerIndex !== undefined &&
            b.seg.layerIndex !== undefined &&
            a.seg.layerIndex !== b.seg.layerIndex
          ) {
            continue;
          }
          // Lengths must be similar for symmetric X-diffuser or +-diffuser
          const lenRatio = Math.min(a.lenIso, b.lenIso) / Math.max(a.lenIso, b.lenIso);
          if (lenRatio < 0.68) continue;

          // Nearly orthogonal crossing near both midpoints
          const dot = Math.abs(a.ux * b.ux + a.uy * b.uy);
          if (dot > 0.25) continue;

          const crossPt = segmentsIntersectIso(
            a.seg.p1,
            a.seg.p2,
            b.seg.p1,
            b.seg.p2,
            aspectRatio
          );
          if (!crossPt) continue;

          const distMidA = isotropicDistance(crossPt, { x: a.midX, y: a.midY }, aspectRatio);
          const distMidB = isotropicDistance(crossPt, { x: b.midX, y: b.midY }, aspectRatio);
          if (distMidA > a.lenIso * 0.24 || distMidB > b.lenIso * 0.24) continue;

          // Confirm enclosing square box OR circle OR diffuser tag nearby so stray grid crosses aren't miscounted
          const rSearch = a.lenIso * 0.85;
          let frameHits = 0;
          const cGx = Math.floor(crossPt.x / cellSize);
          const cGy = Math.floor(crossPt.y / cellSize);
          for (let fx = -1; fx <= 1; fx++) {
            for (let fy = -1; fy <= 1; fy++) {
              const fb = grid.get(`${cGx + fx}_${cGy + fy}`);
              if (!fb) continue;
              for (const k of fb) {
                if (k === i || k === j) continue;
                const sK = shortSegs[k];
                const dCenter = isotropicDistance(
                  crossPt,
                  { x: sK.midX, y: sK.midY },
                  aspectRatio
                );
                if (dCenter <= rSearch && sK.lenIso >= a.lenIso * 0.45 && sK.lenIso <= a.lenIso * 1.4) {
                  frameHits++;
                }
              }
            }
          }
          const hasCircle = curvePrimitives.some(
            (c) =>
              (c.layerIndex === undefined || !hiddenLayerIndices?.has(c.layerIndex)) &&
              c.kind === 'CIRCLE' &&
              c.rx <= 0.032 &&
              isotropicDistance(crossPt, { x: c.cx, y: c.cy }, aspectRatio) <= rSearch * 0.7
          );
          if (frameHits < 2 && !hasCircle) continue;

          usedSegIdx.add(i);
          usedSegIdx.add(j);

          const layerIdx = a.seg.layerIndex ?? b.seg.layerIndex;
          const lName = layerIdx !== undefined ? layerMap.get(layerIdx)?.name : undefined;
          const sys = lName ? classifyHvacLayerSystem(lName) : 'SUPPLY';
          const nearbyTexts = textAnnotations.filter(
            (tx) => isotropicDistance(crossPt, { x: tx.x, y: tx.y }, aspectRatio) <= 0.035
          );
          let cfm: number | undefined;
          let sizeTag: string | undefined;
          for (const tx of nearbyTexts) {
            if (!cfm) cfm = parseCfmFromCadText(tx.text) ?? undefined;
            if (!sizeTag) {
              const sz = parseDuctSizeTag(tx.text);
              if (sz) sizeTag = sz.sizeKey;
            }
          }

          const halfW = Math.max(0.004, a.lenIso * 0.48 / aspectRatio);
          const halfH = Math.max(0.004, a.lenIso * 0.48);

          results.push({
            id: `geom-diff-${results.length}`,
            category: 'DIFFUSER',
            shortCode: 'DIFF',
            label: ar ? 'ديفيوزر' : 'Diffuser',
            sizeTag,
            cfm,
            system: sys === 'OTHER' ? 'SUPPLY' : sys,
            layerIndex: layerIdx,
            layerName: lName,
            center: crossPt,
            radiusNorm: Math.max(0.008, a.lenIso * 0.52),
            boundsNorm: {
              x: clamp01(crossPt.x - halfW),
              y: clamp01(crossPt.y - halfH),
              w: Math.min(0.08, halfW * 2),
              h: Math.min(0.08, halfH * 2),
            },
            source: 'GEOMETRY_TOPOLOGY',
            confidence: frameHits >= 3 || hasCircle ? 0.91 : 0.8,
          });
          break;
        }
      }
    }
  }

  // 2. Detect Geometric Dampers (short segment intersecting another slanted slash segment near a tag or duct collar)
  for (let i = 0; i < shortSegs.length && results.length < 180; i++) {
    if (usedSegIdx.has(i)) continue;
    const blade = shortSegs[i];
    if (blade.lenIso > 0.032) continue;
    const gx = Math.floor(blade.midX / cellSize);
    const gy = Math.floor(blade.midY / cellSize);

    let nearDampTag = false;
    for (const tx of textAnnotations) {
      if (
        isotropicDistance({ x: blade.midX, y: blade.midY }, { x: tx.x, y: tx.y }, aspectRatio) <=
          0.025 &&
        /\b(?:VCD|FD|MD|FSD|BD|NRD|DAMP(?:ER)?)\b/i.test(tx.text)
      ) {
        nearDampTag = true;
        break;
      }
    }
    if (!nearDampTag) continue;

    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const bucket = grid.get(`${gx + dx}_${gy + dy}`);
        if (!bucket) continue;
        let matched = false;
        for (const j of bucket) {
          if (j === i || usedSegIdx.has(j)) continue;
          const collar = shortSegs[j];
          const dot = Math.abs(blade.ux * collar.ux + blade.uy * collar.uy);
          // Slanted damper blade across duct collar (~20° to ~75°)
          if (dot < 0.25 || dot > 0.88) continue;
          const xPt = segmentsIntersectIso(
            blade.seg.p1,
            blade.seg.p2,
            collar.seg.p1,
            collar.seg.p2,
            aspectRatio
          );
          if (!xPt) continue;
          usedSegIdx.add(i);
          const layerIdx = blade.seg.layerIndex ?? collar.seg.layerIndex;
          const lName = layerIdx !== undefined ? layerMap.get(layerIdx)?.name : undefined;
          const sys = lName ? classifyHvacLayerSystem(lName) : 'MAIN_DUCT';
          results.push({
            id: `geom-dmp-${results.length}`,
            category: 'DAMPER',
            shortCode: 'DMP',
            label: ar ? 'دنبر' : 'Damper',
            system: sys === 'OTHER' ? 'MAIN_DUCT' : sys,
            layerIndex: layerIdx,
            layerName: lName,
            center: xPt,
            radiusNorm: Math.max(0.007, collar.lenIso * 0.55),
            source: 'GEOMETRY_TOPOLOGY',
            confidence: 0.84,
          });
          matched = true;
          break;
        }
        if (matched) break;
      }
    }
  }

  return results;
}

/**
 * Fast, viewport-scoped Smart Duct & HVAC Symbol Scanner.
 * Scans only vectors, CAD blocks, curves, and text tags inside the visible viewport bounds.
 */
export function scanViewportSmartDuctsAndSymbols(input: {
  viewportBounds: { minX: number; minY: number; maxX: number; maxY: number };
  vectorSegments: PdfVectorSegment[];
  spatialIndex?: SpatialIndexLike;
  curvePrimitives?: CadCurvePrimitive[];
  blockInstances?: CadGpuBlockInstances;
  layers?: CadLayerInfo[];
  layerRoles?: ProjectLayerRolesMap;
  textAnnotations?: CadTextAnnotation[];
  hiddenLayerIndices?: ReadonlySet<number>;
  calibration?: PageCalibration;
  aspectRatio: number;
  language: AppLanguage;
  maxDuctLines?: number;
  maxSymbols?: number;
}): SmartViewportDuctScan {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const {
    viewportBounds,
    vectorSegments,
    spatialIndex,
    curvePrimitives = [],
    blockInstances,
    layers = [],
    layerRoles,
    textAnnotations = [],
    hiddenLayerIndices,
    calibration,
    aspectRatio,
    language,
    maxDuctLines = 45,
    maxSymbols = 140,
  } = input;

  const pad = 0.04;
  const minX = clamp01(viewportBounds.minX - pad);
  const minY = clamp01(viewportBounds.minY - pad);
  const maxX = clamp01(viewportBounds.maxX + pad);
  const maxY = clamp01(viewportBounds.maxY + pad);

  const centerPt: NormalizedPoint = {
    x: (minX + maxX) * 0.5,
    y: (minY + maxY) * 0.5,
  };
  const rx = Math.max(0.05, (maxX - minX) * 0.5);
  const ry = Math.max(0.05, (maxY - minY) * 0.5);

  const candidatePool = spatialIndex
    ? spatialIndex.querySegmentsNear(centerPt, rx, ry)
    : vectorSegments;

  const viewportSegments: PdfVectorSegment[] = [];
  for (let i = 0; i < candidatePool.length && viewportSegments.length < 4800; i++) {
    const s = candidatePool[i];
    if (s.layerIndex !== undefined && hiddenLayerIndices?.has(s.layerIndex)) continue;
    const sxMin = Math.min(s.p1.x, s.p2.x);
    const sxMax = Math.max(s.p1.x, s.p2.x);
    const syMin = Math.min(s.p1.y, s.p2.y);
    const syMax = Math.max(s.p1.y, s.p2.y);
    if (sxMax >= minX && sxMin <= maxX && syMax >= minY && syMin <= maxY) {
      viewportSegments.push(s);
    }
  }

  const viewportTexts = textAnnotations.filter(
    (tx) =>
      tx.x >= minX &&
      tx.x <= maxX &&
      tx.y >= minY &&
      tx.y <= maxY &&
      (tx.layerIndex === undefined || !hiddenLayerIndices?.has(tx.layerIndex))
  );

  const viewportCurves = curvePrimitives.filter(
    (c) =>
      c.cx >= minX - c.rx &&
      c.cx <= maxX + c.rx &&
      c.cy >= minY - c.ry &&
      c.cy <= maxY + c.ry &&
      (c.layerIndex === undefined || !hiddenLayerIndices?.has(c.layerIndex))
  );

  const layerMap = new Map<number, CadLayerInfo>();
  for (const l of layers) layerMap.set(l.index, l);
  const mmPerHeight = calibration ? getScaleFactorPerHeight(calibration, 'mm') : null;

  // Determine whether drawing has explicit HVAC layers
  const hasExplicitDuctLayers = layers.some(
    (l) => !hiddenLayerIndices?.has(l.index) && isDuctOrFlexLayer(l.index, layers, layerRoles)
  );

  // Build clean viewport duct segment pool:
  // If explicit HVAC layers exist, filter to them (+ double wall pairs). Otherwise allow parallel double walls or flex waves!
  const ductSegs: PdfVectorSegment[] = [];
  if (hasExplicitDuctLayers) {
    for (const s of viewportSegments) {
      if (s.layerIndex !== undefined && isDuctOrFlexLayer(s.layerIndex, layers, layerRoles)) {
        ductSegs.push(s);
      }
    }
  }
  if (ductSegs.length === 0) {
    // Fallback for layerless PDFs or non-standard layer names: take paired parallel double-wall segments
    const capped = viewportSegments.slice(0, 1200);
    for (let i = 0; i < capped.length; i++) {
      const seg = capped[i];
      if (seg.lengthNorm < 0.008) continue;
      if (hasParallelWallMate(seg, capped, aspectRatio)) {
        ductSegs.push(seg);
      }
    }
    // If still sparse, include short oscillating segments near HVAC text tags
    if (ductSegs.length < 10 && viewportTexts.length > 0) {
      for (const s of capped) {
        if (s.lengthNorm <= 0.025) ductSegs.push(s);
      }
    }
  }

  const tracedRuns: GiantDuctTraceResult[] = [];
  const isPointCoveredByRuns = (pt: NormalizedPoint, tolIso: number): boolean => {
    for (const run of tracedRuns) {
      const rTol = Math.max(tolIso, (run.widthNormIso ?? 0.012) * 0.95);
      for (let i = 0; i < run.points.length - 1; i++) {
        if (pointToSegDistIso(pt, run.points[i], run.points[i + 1], aspectRatio).distIso <= rTol) {
          return true;
        }
      }
    }
    return false;
  };

  // Trace longest duct segments first via traceGiantDuctLine (handles double-wall, elbows, arcs, reducers, flex waves)
  const sortedSeeds = [...ductSegs]
    .filter((s) => s.lengthNorm >= 0.008)
    .sort((a, b) => b.lengthNorm - a.lengthNorm);

  const maxProbes = Math.min(sortedSeeds.length, 160);
  for (let i = 0; i < maxProbes && tracedRuns.length < maxDuctLines; i++) {
    const s = sortedSeeds[i];
    const mid: NormalizedPoint = {
      x: (s.p1.x + s.p2.x) * 0.5,
      y: (s.p1.y + s.p2.y) * 0.5,
    };
    if (isPointCoveredByRuns(mid, 0.012)) continue;

    const traced = traceGiantDuctLine(viewportSegments, mid, {
      aspectRatio,
      calibration,
      curvePrimitives: viewportCurves,
      layers,
      layerRoles,
      hiddenLayerIndices,
      preferCenterline: true,
      stopAtCrossLines: true,
      maxPickDistIso: 0.012,
    });
    if (traced && traced.points.length >= 2 && traced.normLengthIso >= 0.02) {
      tracedRuns.push(traced);
    }
  }

  // Fallback for uncovered single-line runs on explicit HVAC layers
  if (hasExplicitDuctLayers && tracedRuns.length < maxDuctLines) {
    const seenLayers = new Set<number>();
    for (const s of ductSegs) {
      if (s.layerIndex !== undefined) seenLayers.add(s.layerIndex);
    }
    for (const lIdx of seenLayers) {
      if (tracedRuns.length >= maxDuctLines) break;
      const lName = layerMap.get(lIdx)?.name ?? `Layer ${lIdx}`;
      const merged = mergeSegmentsIntoGiantRuns(ductSegs, lIdx, aspectRatio, lName, 15);
      for (const m of merged) {
        if (tracedRuns.length >= maxDuctLines) break;
        if (m.points.length < 2) continue;
        const mMid = m.points[Math.floor(m.points.length / 2)];
        if (isPointCoveredByRuns(mMid, 0.012)) continue;
        let normLen = 0;
        for (let k = 0; k < m.points.length - 1; k++) {
          normLen += isotropicDistance(m.points[k], m.points[k + 1], aspectRatio);
        }
        if (normLen < 0.024) continue;
        tracedRuns.push({
          points: m.points,
          normLengthIso: normLen,
          segmentCount: m.segmentCount,
          layerIndex: lIdx,
          isDoubleWallHint: false,
          events: [],
          bridgedGaps: 0,
        });
      }
    }
  }

  const ductLines: SmartDetectedDuctLine[] = [];
  const shapeCounts = { RECTANGULAR: 0, ROUND: 0, FLEX: 0 };

  for (let idx = 0; idx < tracedRuns.length && ductLines.length < maxDuctLines; idx++) {
    const run = tracedRuns[idx];
    if (run.points.length < 2) continue;
    const lName = run.layerIndex !== undefined ? layerMap.get(run.layerIndex)?.name : undefined;
    const midPt = run.points[Math.floor(run.points.length / 2)];

    // Find nearby text annotations along run points
    const nearbyTags: string[] = [];
    let bestSize: ReturnType<typeof parseDuctSizeTag> = null;
    let bestCfm: number | undefined;
    let bestEl: number | undefined;

    const textSearchTol = Math.max(0.042, (run.widthNormIso ?? 0.015) * 1.4 + 0.025);
    for (const tx of viewportTexts) {
      let minDist = Infinity;
      for (let i = 0; i < run.points.length - 1; i++) {
        const d = pointToSegDistIso(tx, run.points[i], run.points[i + 1], aspectRatio).distIso;
        if (d < minDist) minDist = d;
      }
      if (minDist <= textSearchTol) {
        nearbyTags.push(tx.text);
        if (!bestSize) bestSize = parseDuctSizeTag(tx.text);
        if (bestCfm === undefined) bestCfm = parseCfmFromCadText(tx.text) ?? undefined;
        if (bestEl === undefined) bestEl = parseElevationMmFromCadText(tx.text) ?? undefined;
      }
    }

    const classified = classifyDuctGeometryShape({
      layerName: lName,
      textTags: nearbyTags,
      isDoubleWall: run.isDoubleWallHint,
      points: run.points,
      aspectRatio,
    });

    const sysRaw = lName ? classifyHvacLayerSystem(lName) : 'MAIN_DUCT';
    const system: HvacSystemCategory =
      classified.shape === 'FLEX' && sysRaw === 'OTHER'
        ? 'FLEX'
        : sysRaw === 'OTHER'
          ? 'MAIN_DUCT'
          : sysRaw;

    let widthMm = bestSize?.shape === 'RECTANGULAR' ? bestSize.widthMm : undefined;
    const heightMm = bestSize?.shape === 'RECTANGULAR' ? bestSize.heightMm : undefined;
    const diameterMm =
      bestSize?.shape === 'ROUND'
        ? bestSize.widthMm
        : undefined;

    if (!widthMm && !diameterMm && run.widthNormIso && mmPerHeight && mmPerHeight > 0) {
      const est = Math.round((run.widthNormIso * mmPerHeight) / 25) * 25;
      if (est >= 100 && est <= 3000) widthMm = est;
    }

    const sizeLabel = bestSize
      ? bestSize.sizeKey
      : diameterMm
        ? `Ø${diameterMm}`
        : widthMm
          ? `${widthMm} mm`
          : undefined;

    const elbowsCount = countUniqueRunElbows(run, aspectRatio);
    const reducersCount = run.reducersCount ?? 0;

    shapeCounts[classified.shape]++;
    ductLines.push({
      id: `smart-line-${idx}-${Math.round(midPt.x * 1000)}`,
      points: run.points,
      shape: classified.shape,
      shapeSource: classified.source,
      shapeConfidence: classified.confidence,
      system,
      layerIndex: run.layerIndex,
      layerName: lName,
      widthNormIso: run.widthNormIso,
      sizeLabel,
      widthMm,
      heightMm,
      diameterMm,
      cfm: bestCfm,
      elevationMm: bestEl,
      isDoubleWall: run.isDoubleWallHint,
      elbowsCount,
      reducersCount,
      teesCount: 0,
      segmentCurves: run.segmentCurves,
      events: run.events,
      source: 'CAD_VECTOR',
    });
  }

  // Scan HVAC symbols from CAD fittings + blocks + blockless geometric clusters
  const cadSchedule = detectDuctFittings({
    vectorSegments: viewportSegments,
    curvePrimitives: viewportCurves,
    blockInstances,
    layers,
    layerRoles,
    textAnnotations: viewportTexts,
    hiddenLayerIndices,
    pageWidthPx: Math.max(100, Math.round(aspectRatio * 1000)),
    pageHeightPx: 1000,
    language,
  });

  const blocklessGeom = detectBlocklessGeometricSymbolsInViewport({
    viewportSegments,
    curvePrimitives: viewportCurves,
    textAnnotations: viewportTexts,
    layers,
    hiddenLayerIndices,
    aspectRatio,
    language,
  });

  // Deduplicate symbols spatially (CAD_BLOCK > GEOMETRY_TOPOLOGY > TEXT_TAG)
  const sourceWeight = (s: SmartDetectedHvacSymbol['source']) =>
    s === 'CAD_BLOCK' ? 3 : s === 'GEOMETRY_TOPOLOGY' ? 2 : 1;

  const rawSymbols: SmartDetectedHvacSymbol[] = [];

  for (const f of cadSchedule.fittings) {
    if (
      f.center.x < minX ||
      f.center.x > maxX ||
      f.center.y < minY ||
      f.center.y > maxY
    ) {
      continue;
    }
    const cat = mapFittingKindToSymbolCategory(f.kind, f.label);
    if (!cat) continue;
    let cfm: number | undefined;
    for (const tx of viewportTexts) {
      if (isotropicDistance(f.center, tx, aspectRatio) <= 0.03) {
        const parsed = parseCfmFromCadText(tx.text);
        if (parsed) {
          cfm = parsed;
          break;
        }
      }
    }
    rawSymbols.push({
      id: f.id,
      category: cat,
      shortCode: getSymbolShortCode(cat),
      label: f.label,
      sizeTag: f.sizeTag,
      cfm,
      system: f.system,
      layerIndex: f.layerIndex,
      layerName: f.layerName,
      center: f.center,
      radiusNorm: f.radiusNorm,
      boundsNorm: f.boundsNorm,
      source:
        f.source === 'SYMBOL_MATCH'
          ? 'GEOMETRY_TOPOLOGY'
          : f.source === 'AI_VISION'
            ? 'AI_VISION'
            : f.source,
      confidence: f.confidence,
    });
  }

  for (const g of blocklessGeom) {
    rawSymbols.push(g);
  }

  rawSymbols.sort(
    (a, b) => sourceWeight(b.source) - sourceWeight(a.source) || b.confidence - a.confidence
  );

  const dedupedSymbols: SmartDetectedHvacSymbol[] = [];
  const symCell = 0.012;
  const symGrid = new Set<string>();

  for (const s of rawSymbols) {
    if (dedupedSymbols.length >= maxSymbols) break;
    const gx = Math.round(s.center.x / symCell);
    const gy = Math.round(s.center.y / symCell);
    const key = `${s.category}::${gx}_${gy}`;
    let dup = symGrid.has(key);
    if (!dup) {
      for (const prev of dedupedSymbols) {
        if (
          prev.category === s.category &&
          isotropicDistance(prev.center, s.center, aspectRatio) <= 0.014
        ) {
          dup = true;
          break;
        }
      }
    }
    if (dup) continue;
    symGrid.add(key);
    dedupedSymbols.push(s);
  }

  const symbolCounts: Record<SmartDuctSymbolCategory, number> = {
    DIFFUSER: 0,
    VAV: 0,
    FCU: 0,
    DAMPER: 0,
    REDUCER: 0,
    TEE: 0,
  };
  for (const sym of dedupedSymbols) {
    symbolCounts[sym.category]++;
  }

  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  return {
    ductLines,
    symbols: dedupedSymbols,
    shapeCounts,
    symbolCounts,
    scanMs: Math.max(0, Math.round(t1 - t0)),
  };
}

function mapSymbolCategoryToVertexFittingType(
  cat: SmartDuctSymbolCategory
): DuctVertexFittingType {
  switch (cat) {
    case 'DIFFUSER':
      return 'DIFFUSER';
    case 'VAV':
    case 'FCU':
      return 'VAV_EQUIPMENT';
    case 'DAMPER':
      return 'DAMPER';
    case 'REDUCER':
      return 'REDUCER';
    case 'TEE':
      return 'TEE_CONNECTION';
  }
}

/**
 * Matches detected HVAC symbols (`DIFFUSER`, `DAMPER`, `VAV`, `FCU`, `REDUCER`, `TEE`)
 * lying along or near a duct polyline, generating `DuctAttachedSymbol[]` + vertex events.
 */
export function findNearbySymbolsForDuctPath(input: {
  points: NormalizedPoint[];
  symbols: SmartDetectedHvacSymbol[];
  aspectRatio: number;
  widthNormIso?: number;
  maxDistIso?: number;
}): {
  attachedSymbols: DuctAttachedSymbol[];
  suggestedEvents: DuctVertexEvent[];
  counts: {
    diffusers: number;
    dampers: number;
    vavFcu: number;
    reducers: number;
    tees: number;
    total: number;
  };
} {
  const { points, symbols, aspectRatio, widthNormIso = 0.012, maxDistIso } = input;
  if (points.length < 2 || symbols.length === 0) {
    return {
      attachedSymbols: [],
      suggestedEvents: [],
      counts: { diffusers: 0, dampers: 0, vavFcu: 0, reducers: 0, tees: 0, total: 0 },
    };
  }

  const tol = maxDistIso ?? Math.max(widthNormIso * 1.35, 0.024);
  const attachedSymbols: DuctAttachedSymbol[] = [];
  const eventByVertex = new Map<number, DuctVertexEvent>();
  const counts = { diffusers: 0, dampers: 0, vavFcu: 0, reducers: 0, tees: 0, total: 0 };

  for (const sym of symbols) {
    let bestDist = Infinity;
    let bestVertexIdx = 0;

    for (let i = 0; i < points.length - 1; i++) {
      const seg = pointToSegDistIso(sym.center, points[i], points[i + 1], aspectRatio);
      if (seg.distIso < bestDist) {
        bestDist = seg.distIso;
        bestVertexIdx = seg.t >= 0.5 ? i + 1 : i;
      }
    }

    if (bestDist <= tol) {
      attachedSymbols.push({
        id: sym.id,
        category: sym.category,
        label: sym.label,
        sizeTag: sym.sizeTag,
        cfm: sym.cfm,
        center: sym.center,
        vertexIndex: bestVertexIdx,
        source: sym.source,
      });

      counts.total++;
      if (sym.category === 'DIFFUSER') counts.diffusers++;
      else if (sym.category === 'DAMPER') counts.dampers++;
      else if (sym.category === 'VAV' || sym.category === 'FCU') counts.vavFcu++;
      else if (sym.category === 'REDUCER') counts.reducers++;
      else if (sym.category === 'TEE') counts.tees++;

      if (!eventByVertex.has(bestVertexIdx)) {
        eventByVertex.set(bestVertexIdx, {
          vertexIndex: bestVertexIdx,
          segmentIndex: Math.max(0, bestVertexIdx - 1),
          fittingType: mapSymbolCategoryToVertexFittingType(sym.category),
          connectionSize: sym.sizeTag ?? (sym.category === 'FCU' || sym.category === 'VAV' ? sym.shortCode : undefined),
          downstreamCfm: sym.cfm,
          note: sym.label,
          detectedFromCad: true,
        });
      }
    }
  }

  return {
    attachedSymbols,
    suggestedEvents: Array.from(eventByVertex.values()),
    counts,
  };
}

/**
 * Traces the full hovered duct line (with elbows & tapered reducers) AND discovers
 * perpendicular branch lines tapping off along the main trunk in 1 click.
 */
export function traceLineWithConnectedBranches(input: {
  segments: PdfVectorSegment[];
  seedPoint: NormalizedPoint;
  aspectRatio: number;
  layers?: readonly CadLayerInfo[];
  layerRoles?: ProjectLayerRolesMap;
  hiddenLayerIndices?: ReadonlySet<number>;
  spatialIndex?: SpatialIndexLike;
  curvePrimitives?: CadCurvePrimitive[];
  calibration?: PageCalibration;
  stopAtCrossLines?: boolean;
  maxBranches?: number;
}): {
  mainRun: GiantDuctTraceResult;
  branches: Array<{
    trace: GiantDuctTraceResult;
    branchVertexIndex: number;
    branchLabel: string;
  }>;
  teesLinkedCount: number;
} | null {
  const {
    segments,
    seedPoint,
    aspectRatio,
    layers,
    layerRoles,
    hiddenLayerIndices,
    spatialIndex,
    curvePrimitives,
    calibration,
    stopAtCrossLines = true,
    maxBranches = 16,
  } = input;

  const mainRun = traceGiantDuctLine(segments, seedPoint, {
    aspectRatio,
    layers,
    layerRoles,
    hiddenLayerIndices,
    spatialIndex,
    curvePrimitives,
    calibration,
    preferCenterline: true,
    stopAtCrossLines,
    maxPickDistIso: 0.018,
  });
  if (!mainRun || mainRun.points.length < 2) return null;

  const branchTolIso = Math.max((mainRun.widthNormIso ?? 0.01) * 1.4, 0.016);
  const branches: Array<{
    trace: GiantDuctTraceResult;
    branchVertexIndex: number;
    branchLabel: string;
  }> = [];

  const mainPoints = mainRun.points;
  const isPointNearMain = (p: NormalizedPoint, tol: number): { near: boolean; vertexIndex: number } => {
    let bestD = Infinity;
    let bestV = 0;
    for (let i = 0; i < mainPoints.length - 1; i++) {
      const seg = pointToSegDistIso(p, mainPoints[i], mainPoints[i + 1], aspectRatio);
      if (seg.distIso < bestD) {
        bestD = seg.distIso;
        bestV = seg.t >= 0.5 ? i + 1 : i;
      }
    }
    return { near: bestD <= tol, vertexIndex: bestV };
  };

  // Sample candidate junction points along each main trunk segment
  const probeAnchors: Array<{ pt: NormalizedPoint; dirX: number; dirY: number; vIdx: number }> = [];
  for (let i = 0; i < mainPoints.length - 1; i++) {
    const p1 = mainPoints[i];
    const p2 = mainPoints[i + 1];
    const dx = (p2.x - p1.x) * aspectRatio;
    const dy = p2.y - p1.y;
    const segLen = Math.hypot(dx, dy);
    if (segLen < 0.01) continue;
    const ux = dx / segLen;
    const uy = dy / segLen;
    const steps = Math.min(8, Math.max(2, Math.floor(segLen / 0.035)));
    for (let s = 1; s < steps; s++) {
      const t = s / steps;
      probeAnchors.push({
        pt: {
          x: p1.x + (p2.x - p1.x) * t,
          y: p1.y + (p2.y - p1.y) * t,
        },
        dirX: ux,
        dirY: uy,
        vIdx: t >= 0.5 ? i + 1 : i,
      });
    }
  }

  const seenBranchCenters: NormalizedPoint[] = [];

  for (const probe of probeAnchors) {
    if (branches.length >= maxBranches) break;
    const localSegs = spatialIndex
      ? spatialIndex.querySegmentsNear(probe.pt, branchTolIso * 2.2, branchTolIso * 2.2)
      : segments;

    for (const seg of localSegs) {
      if (branches.length >= maxBranches) break;
      if (seg.layerIndex !== undefined && hiddenLayerIndices?.has(seg.layerIndex)) continue;
      if (
        mainRun.layerIndex !== undefined &&
        seg.layerIndex !== undefined &&
        seg.layerIndex !== mainRun.layerIndex
      ) {
        continue;
      }
      if (seg.lengthNorm < 0.008) continue;

      const sdx = (seg.p2.x - seg.p1.x) * aspectRatio;
      const sdy = seg.p2.y - seg.p1.y;
      const slen = Math.hypot(sdx, sdy);
      if (slen < 0.008) continue;
      const sux = sdx / slen;
      const suy = sdy / slen;

      // Must branch off significantly (>= ~40 deg from trunk axis)
      const dot = Math.abs(sux * probe.dirX + suy * probe.dirY);
      if (dot > 0.72) continue;

      // One endpoint near the main trunk corridor, other endpoint extending away
      const d1 = pointToSegDistIso(seg.p1, mainPoints[Math.max(0, probe.vIdx - 1)], mainPoints[Math.min(mainPoints.length - 1, probe.vIdx + 1)], aspectRatio).distIso;
      const d2 = pointToSegDistIso(seg.p2, mainPoints[Math.max(0, probe.vIdx - 1)], mainPoints[Math.min(mainPoints.length - 1, probe.vIdx + 1)], aspectRatio).distIso;
      const nearEndDist = Math.min(d1, d2);
      const farEndDist = Math.max(d1, d2);
      if (nearEndDist > branchTolIso || farEndDist <= branchTolIso * 0.9) continue;

      const midSeg: NormalizedPoint = {
        x: (seg.p1.x + seg.p2.x) * 0.5,
        y: (seg.p1.y + seg.p2.y) * 0.5,
      };
      if (seenBranchCenters.some((c) => isotropicDistance(c, midSeg, aspectRatio) < branchTolIso * 1.4)) {
        continue;
      }

      const bTrace = traceGiantDuctLine(segments, midSeg, {
        aspectRatio,
        layers,
        layerRoles,
        hiddenLayerIndices,
        spatialIndex,
        curvePrimitives,
        calibration,
        preferCenterline: true,
        stopAtCrossLines,
        maxPickDistIso: 0.012,
      });
      if (!bTrace || bTrace.points.length < 2 || bTrace.normLengthIso < 0.015) continue;

      // Avoid duplicating main run itself
      const mainMid = mainPoints[Math.floor(mainPoints.length / 2)];
      const bMid = bTrace.points[Math.floor(bTrace.points.length / 2)];
      if (
        isotropicDistance(mainMid, bMid, aspectRatio) < 0.015 &&
        Math.abs(bTrace.normLengthIso - mainRun.normLengthIso) < 0.02
      ) {
        continue;
      }

      const bHeadNear = isPointNearMain(bTrace.points[0], branchTolIso);
      const bTailNear = isPointNearMain(bTrace.points[bTrace.points.length - 1], branchTolIso);
      const attachVertex = bHeadNear.near ? bHeadNear.vertexIndex : bTailNear.vertexIndex;

      seenBranchCenters.push(bMid);
      branches.push({
        trace: bTrace,
        branchVertexIndex: attachVertex,
        branchLabel: `B${branches.length + 1}`,
      });
    }
  }

  return {
    mainRun: {
      ...mainRun,
      branchTeesCount: branches.length,
    },
    branches,
    teesLinkedCount: branches.length,
  };
}

/**
 * Merges Gemini AI Vision Smart Duct Scan results into viewport overlays (supporting cropRoi unmapping).
 */
export function mergeAiSmartScanIntoViewport(input: {
  aiResponse: SmartDuctAiAssistResponse;
  cropRoi?: NormalizedRect | null;
  language: AppLanguage;
}): {
  ductLines: SmartDetectedDuctLine[];
  symbols: SmartDetectedHvacSymbol[];
} {
  const { aiResponse, cropRoi } = input;
  const mapPt = (p: NormalizedPoint): NormalizedPoint => {
    if (!cropRoi) {
      return { x: clamp01(p.x), y: clamp01(p.y) };
    }
    return {
      x: clamp01(cropRoi.x + p.x * cropRoi.w),
      y: clamp01(cropRoi.y + p.y * cropRoi.h),
    };
  };

  const ductLines: SmartDetectedDuctLine[] = [];
  (aiResponse.ductLines ?? []).forEach((line, idx) => {
    if (!Array.isArray(line.points) || line.points.length < 2) return;
    const pts = line.points.map(mapPt);
    const parsedSize = line.sizeTag ? parseDuctSizeTag(line.sizeTag) : null;
    ductLines.push({
      id: `ai-line-${idx}-${Date.now()}`,
      points: pts,
      shape: line.shape,
      shapeSource: 'AI_VISION',
      shapeConfidence: Number.isFinite(line.confidence) ? line.confidence : 0.85,
      system: line.system || 'MAIN_DUCT',
      sizeLabel: parsedSize?.sizeKey ?? line.sizeTag,
      widthMm: parsedSize?.shape === 'RECTANGULAR' ? parsedSize.widthMm : undefined,
      heightMm: parsedSize?.shape === 'RECTANGULAR' ? parsedSize.heightMm : undefined,
      diameterMm: parsedSize?.shape === 'ROUND' ? parsedSize.widthMm : undefined,
      cfm: line.cfm,
      elevationMm: line.elevationMm,
      isDoubleWall: line.shape === 'RECTANGULAR',
      elbowsCount: Math.max(0, pts.length - 2),
      reducersCount: 0,
      teesCount: 0,
      source: 'AI_VISION',
    });
  });

  const symbols: SmartDetectedHvacSymbol[] = [];
  (aiResponse.symbols ?? []).forEach((sym, idx) => {
    if (!sym.center) return;
    const cat: SmartDuctSymbolCategory = sym.category || 'DIFFUSER';
    symbols.push({
      id: `ai-sym-${idx}-${Date.now()}`,
      category: cat,
      shortCode: getSymbolShortCode(cat),
      label: sym.label || cat,
      sizeTag: sym.sizeTag,
      cfm: sym.cfm,
      system: 'SUPPLY',
      center: mapPt(sym.center),
      radiusNorm: 0.015,
      source: 'AI_VISION',
      confidence: Number.isFinite(sym.confidence) ? sym.confidence : 0.85,
    });
  });

  return { ductLines, symbols };
}
