import {
  AppLanguage,
  CadCurvePrimitive,
  CadGpuBlockInstances,
  CadLayerInfo,
  DuctBuySummary,
  DuctLayerOrderRow,
  DuctSegmentCurve,
  DuctVertexEvent,
  DuctWallMode,
  FastRecognizedLineResult,
  GiantDuctTraceResult,
  HvacSystemCategory,
  MeasurementUnit,
  NormalizedPoint,
  NormalizedRect,
  PageCalibration,
  PdfVectorSegment,
  ProjectLayerRole,
  ProjectLayerRolesMap,
  SpatialIndexLike,
} from '../types/scalemeter';
import { TRANSLATIONS } from '../i18n/translations';
import {
  convertLength,
  formatNumeric,
  getScaleFactorPerHeight,
  isotropicDistance,
  resolveMinorCadArcAngles,
  solveCircularArcFromThreePoints,
} from './geometry';
import {
  analyzeCorridorTransverseBoundaries,
  hasSolidTransverseStopAtTip,
} from './hvacCorridorBoundaryEngine';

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

const DIFFUSER_GRILLE_LAYER_RE =
  /(CDFF|DIFF|GRILL|REGIST|\bSAD\b|\bRAD\b|\bFAD\b|\bEAD\b|SWIRL|SLOT)/i;

export function isLikelyDuctLayer(layerName: string): boolean {
  const upper = (layerName || '').toUpperCase();
  if (!upper) return false;
  if (NON_DUCT_ACCESSORY_RE.test(upper)) return false;
  const sys = classifyHvacLayerSystem(upper);
  if (sys !== 'OTHER') return true;
  return /\bM-(SA|RA|EA|FA|OA|HVAC)\b/.test(upper);
}

/**
 * Classifies a CAD layer name into one of the four project layer roles:
 * Duct, Flex duct, Diffuser/Grille, or Ignore (using `isLikelyDuctLayer` for duct detection).
 */
export function autoClassifyProjectLayerRole(layerName: string): ProjectLayerRole {
  const trimmed = (layerName || '').trim();
  if (!trimmed) return 'IGNORE';
  if (DIFFUSER_GRILLE_LAYER_RE.test(trimmed)) return 'DIFFUSER';
  if (isLikelyDuctLayer(trimmed)) {
    return classifyHvacLayerSystem(trimmed) === 'FLEX' ? 'FLEX' : 'DUCT';
  }
  return 'IGNORE';
}

/**
 * Populates missing entries in `existing` from CAD `layers` without overwriting user overrides.
 */
export function autoFillProjectLayerRoles(
  layers: readonly CadLayerInfo[],
  existing?: ProjectLayerRolesMap
): { layerRoles: ProjectLayerRolesMap; changed: boolean } {
  const next: ProjectLayerRolesMap = existing ? { ...existing } : {};
  let changed = false;
  for (const layer of layers) {
    if (!layer || !layer.name) continue;
    if (next[layer.name] === undefined) {
      next[layer.name] = autoClassifyProjectLayerRole(layer.name);
      changed = true;
    }
  }
  return { layerRoles: next, changed };
}

let activeDuctLayersContext: readonly CadLayerInfo[] = [];
let activeProjectLayerRolesContext: ProjectLayerRolesMap = {};

export function setActiveDuctLayerContext(
  layers: readonly CadLayerInfo[],
  layerRoles: ProjectLayerRolesMap = {}
): void {
  activeDuctLayersContext = layers;
  activeProjectLayerRolesContext = layerRoles;
}

export function getActiveDuctLayersContext(): readonly CadLayerInfo[] {
  return activeDuctLayersContext;
}

export function getActiveProjectLayerRolesContext(): ProjectLayerRolesMap {
  return activeProjectLayerRolesContext;
}

export function getLayerRole(
  layerIndex: number | undefined,
  layers?: readonly CadLayerInfo[],
  layerRoles?: ProjectLayerRolesMap
): ProjectLayerRole | null {
  if (layerIndex === undefined || layerIndex < 0) return null;
  const resolvedLayers = layers ?? activeDuctLayersContext;
  const resolvedRoles = layerRoles ?? activeProjectLayerRolesContext;
  const meta = resolvedLayers.find((l) => l.index === layerIndex);
  if (!meta) {
    return resolvedRoles?.[String(layerIndex)] ?? null;
  }
  const explicit = resolvedRoles?.[meta.name] ?? resolvedRoles?.[String(layerIndex)];
  return explicit ?? autoClassifyProjectLayerRole(meta.name);
}

/**
 * Canonical check returning true ONLY when `layerIndex` is classified as a rigid `Duct` layer
 * in the active project setting (or provided `layers` + `layerRoles`).
 */
export function isDuctLayer(
  layerIndex: number | undefined,
  layers?: readonly CadLayerInfo[],
  layerRoles?: ProjectLayerRolesMap
): boolean {
  return getLayerRole(layerIndex, layers, layerRoles) === 'DUCT';
}

export function isFlexDuctLayer(
  layerIndex: number | undefined,
  layers?: readonly CadLayerInfo[],
  layerRoles?: ProjectLayerRolesMap
): boolean {
  return getLayerRole(layerIndex, layers, layerRoles) === 'FLEX';
}

export function isDiffuserGrilleLayer(
  layerIndex: number | undefined,
  layers?: readonly CadLayerInfo[],
  layerRoles?: ProjectLayerRolesMap
): boolean {
  return getLayerRole(layerIndex, layers, layerRoles) === 'DIFFUSER';
}

export function isDuctOrFlexLayer(
  layerIndex: number | undefined,
  layers?: readonly CadLayerInfo[],
  layerRoles?: ProjectLayerRolesMap
): boolean {
  const role = getLayerRole(layerIndex, layers, layerRoles);
  return role === 'DUCT' || role === 'FLEX';
}

export function hasConfiguredDuctLayers(
  layers?: readonly CadLayerInfo[],
  layerRoles?: ProjectLayerRolesMap
): boolean {
  const resolvedLayers = layers ?? activeDuctLayersContext;
  for (let i = 0; i < resolvedLayers.length; i++) {
    if (isDuctLayer(resolvedLayers[i].index, resolvedLayers, layerRoles)) return true;
  }
  return false;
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
  curvePrimitives?: CadCurvePrimitive[];
  calibration?: PageCalibration;
  preferCenterline?: boolean;
  maxPickDistIso?: number;
  maxGapIso?: number;
  maxSteps?: number;
  /** Stop cleanly at horizontal/transverse cross-lines (end caps, dampers, offset transitions) instead of bridging past them. Default true. */
  stopAtCrossLines?: boolean;
  layers?: readonly CadLayerInfo[];
  layerRoles?: ProjectLayerRolesMap;
}

interface IndexedArcInfo {
  index: number;
  curve: CadCurvePrimitive;
  rIso: number;
  sweepRad: number;
  sweepDeg: number;
  startPt: NormalizedPoint;
  midPt: NormalizedPoint;
  endPt: NormalizedPoint;
  startDirIso: { x: number; y: number }; // tangent going CCW from startPt into arc
  endDirIso: { x: number; y: number };   // tangent going CCW out of endPt
  concentricMateIdx: number;
}

interface CachedCurveGrid {
  cellSize: number;
  arcs: IndexedArcInfo[];
  endpointBuckets: Map<string, { arcIdx: number; endIdx: 0 | 1 }[]>;
}

const CURVE_GRID_CACHE = new WeakMap<CadCurvePrimitive[], Map<string, CachedCurveGrid>>();

function sampleArcEndpointLocal(
  c: CadCurvePrimitive,
  aspect: number
): Omit<IndexedArcInfo, 'index' | 'concentricMateIdx'> | null {
  if (c.kind !== 'ARC') return null;
  const rIso = (c.rx * aspect + c.ry) * 0.5;
  if (rIso < 0.00045 || rIso > 0.18) return null;
  const resolved = resolveMinorCadArcAngles(c.startAngle, c.endAngle);
  const sweepRad = resolved.sweepRad;
  const sweepDeg = Math.round((sweepRad * 180) / Math.PI);
  if (sweepDeg < 12 || sweepDeg > 150) return null;

  const ptAt = (a: number): NormalizedPoint => ({
    x: Math.max(0, Math.min(1, c.cx + Math.cos(a) * c.rx)),
    y: Math.max(0, Math.min(1, c.cy - Math.sin(a) * c.ry)),
  });
  const dirAt = (a: number) => {
    const dx = -Math.sin(a) * c.rx * aspect;
    const dy = -Math.cos(a) * c.ry;
    const len = Math.hypot(dx, dy) || 1;
    return { x: dx / len, y: dy / len };
  };

  return {
    curve: c,
    rIso,
    sweepRad,
    sweepDeg,
    startPt: ptAt(resolved.startAngle),
    midPt: ptAt(resolved.startAngle + sweepRad * 0.5),
    endPt: ptAt(resolved.endAngle),
    startDirIso: dirAt(resolved.startAngle),
    endDirIso: dirAt(resolved.endAngle),
  };
}

function getCachedCurveGrid(
  curvePrimitives: CadCurvePrimitive[],
  aspectRatio: number
): CachedCurveGrid {
  let byAspect = CURVE_GRID_CACHE.get(curvePrimitives);
  if (!byAspect) {
    byAspect = new Map();
    CURVE_GRID_CACHE.set(curvePrimitives, byAspect);
  }
  const key = aspectRatio.toFixed(3);
  const existing = byAspect.get(key);
  if (existing) return existing;

  const arcs: IndexedArcInfo[] = [];
  const cellSize = 0.015;
  const endpointBuckets = new Map<string, { arcIdx: number; endIdx: 0 | 1 }[]>();
  const centerBuckets = new Map<string, number[]>();

  const addEp = (pt: NormalizedPoint, arcIdx: number, endIdx: 0 | 1) => {
    const cx = Math.floor((pt.x * aspectRatio) / cellSize);
    const cy = Math.floor(pt.y / cellSize);
    const k = `${cx},${cy}`;
    let list = endpointBuckets.get(k);
    if (!list) {
      list = [];
      endpointBuckets.set(k, list);
    }
    list.push({ arcIdx, endIdx });
  };

  for (let i = 0; i < curvePrimitives.length; i++) {
    const sampled = sampleArcEndpointLocal(curvePrimitives[i], aspectRatio);
    if (!sampled) continue;
    const arcIdx = arcs.length;
    const info: IndexedArcInfo = {
      index: arcIdx,
      ...sampled,
      concentricMateIdx: -1,
    };
    arcs.push(info);
    addEp(info.startPt, arcIdx, 0);
    addEp(info.endPt, arcIdx, 1);

    const ccx = Math.floor((info.curve.cx * aspectRatio) / cellSize);
    const ccy = Math.floor(info.curve.cy / cellSize);
    const ck = `${ccx},${ccy}`;
    let cl = centerBuckets.get(ck);
    if (!cl) {
      cl = [];
      centerBuckets.set(ck, cl);
    }
    cl.push(arcIdx);
  }

  // Pair concentric inner/outer arc elbows
  for (let i = 0; i < arcs.length; i++) {
    if (arcs[i].concentricMateIdx >= 0) continue;
    const a = arcs[i];
    const centerTol = Math.max(0.0024, a.rIso * 0.16);
    const centerCellSpan = Math.max(1, Math.ceil(centerTol / cellSize));
    const ccx = Math.floor((a.curve.cx * aspectRatio) / cellSize);
    const ccy = Math.floor(a.curve.cy / cellSize);
    let bestMate = -1;
    let bestDiff = Infinity;
    for (let dx = -centerCellSpan; dx <= centerCellSpan; dx++) {
      for (let dy = -centerCellSpan; dy <= centerCellSpan; dy++) {
        const cl = centerBuckets.get(`${ccx + dx},${ccy + dy}`);
        if (!cl) continue;
        for (let k = 0; k < cl.length; k++) {
          const j = cl[k];
          if (j <= i) continue;
          const b = arcs[j];
          if (
            a.curve.layerIndex !== undefined &&
            b.curve.layerIndex !== undefined &&
            a.curve.layerIndex !== b.curve.layerIndex
          ) {
            continue;
          }
          const cDist = Math.hypot((b.curve.cx - a.curve.cx) * aspectRatio, b.curve.cy - a.curve.cy);
          if (cDist > centerTol) continue;
          const dr = Math.abs(b.rIso - a.rIso);
          if (dr < 0.00018 || dr > 0.068) continue;
          if (Math.abs(b.sweepDeg - a.sweepDeg) > 18) continue;
          if (dr < bestDiff) {
            bestDiff = dr;
            bestMate = j;
          }
        }
      }
    }
    if (bestMate >= 0) {
      arcs[i].concentricMateIdx = bestMate;
      arcs[bestMate].concentricMateIdx = i;
    }
  }

  const grid: CachedCurveGrid = { cellSize, arcs, endpointBuckets };
  byAspect.set(key, grid);
  return grid;
}

function findNearestVisibleSegment(
  allSegments: PdfVectorSegment[],
  seedNorm: NormalizedPoint,
  aspect: number,
  maxPickDistIso: number,
  hidden?: ReadonlySet<number>,
  spatialIndex?: SpatialIndexLike,
  allowedLayerFilter?: (layerIndex: number | undefined) => boolean
): { seg: PdfVectorSegment; dist: number } | null {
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
    if (allowedLayerFilter && !allowedLayerFilter(s.layerIndex)) continue;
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
  return bestSeg ? { seg: bestSeg, dist: bestDist } : null;
}

function findOpposingWallPairIndex(
  segIdx: number,
  segs: PdfVectorSegment[],
  aspectRatio: number,
  bucketMap: Map<string, number[]>,
  cellSize: number,
  seedNorm?: NormalizedPoint
): { mateIdx: number; widthIso: number; enclosingSeed: boolean } | null {
  const s = segs[segIdx];
  if (!s) return null;
  const ax = s.p1.x * aspectRatio;
  const ay = s.p1.y;
  const bx = s.p2.x * aspectRatio;
  const by = s.p2.y;
  const dx = bx - ax;
  const dy = by - ay;
  const len = Math.hypot(dx, dy);
  if (len < 0.0005) return null;
  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy;
  const ny = ux;
  const mx = (ax + bx) * 0.5;
  const my = (ay + by) * 0.5;

  const padCells = Math.max(2, Math.ceil(0.058 / Math.max(0.005, cellSize)));
  const minCx = Math.floor(Math.min(ax, bx) / cellSize) - padCells;
  const maxCx = Math.floor(Math.max(ax, bx) / cellSize) + padCells;
  const minCy = Math.floor(Math.min(ay, by) / cellSize) - padCells;
  const maxCy = Math.floor(Math.max(ay, by) / cellSize) + padCells;

  let bestMate = -1;
  let bestWidth = 0;
  let bestEnclosing = false;
  let bestScore = Infinity;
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
        if (olen < 0.0005) continue;
        const oux = odx / olen;
        const ouy = ody / olen;

        const cosTheta = Math.abs(ux * oux + uy * ouy);
        if (cosTheta < 0.96) continue;

        const omx = (oax + obx) * 0.5;
        const omy = (oay + oby) * 0.5;
        const signedPerp = (omx - ax) * nx + (omy - ay) * ny;
        const perpDist = Math.abs(signedPerp);
        if (perpDist < 0.0004 || perpDist > 0.055) continue;
        if (perpDist > Math.max(len, olen) * 2.5) continue;

        const p2a = (oax - ax) * ux + (oay - ay) * uy;
        const p2b = (obx - ax) * ux + (oby - ay) * uy;
        const overlap = Math.min(len, Math.max(p2a, p2b)) - Math.max(0, Math.min(p2a, p2b));
        const minLen = Math.min(len, olen);
        if (overlap < Math.max(minLen * 0.35, perpDist * 0.45)) continue;

        if (Math.hypot(omx - mx, omy - my) > Math.max(len, olen) * 1.45 + perpDist * 1.25) {
          continue;
        }

        let enclosing = false;
        if (seedNorm) {
          const sx = seedNorm.x * aspectRatio;
          const sy = seedNorm.y;
          const sPerp = (sx - ax) * nx + (sy - ay) * ny;
          enclosing =
            signedPerp >= 0
              ? sPerp >= -perpDist * 0.25 && sPerp <= perpDist * 1.25
              : sPerp <= perpDist * 0.25 && sPerp >= -perpDist * 1.25;
        }

        const lenDiff = Math.abs(len - olen) / Math.max(len, olen);
        const score = (enclosing ? 0 : 1) + perpDist * 12 + lenDiff * 0.4 + (1 - cosTheta) * 10;
        if (score < bestScore) {
          bestScore = score;
          bestMate = j;
          bestWidth = perpDist;
          bestEnclosing = enclosing;
        }
      }
    }
  }

  return bestMate >= 0
    ? { mateIdx: bestMate, widthIso: bestWidth, enclosingSeed: bestEnclosing }
    : null;
}

export interface TraceGiantDuctOptions {
  aspectRatio: number;
  hiddenLayerIndices?: ReadonlySet<number>;
  spatialIndex?: SpatialIndexLike;
  maxPickDistIso?: number;
  maxGapIso?: number;
  maxSteps?: number;
  curvePrimitives?: CadCurvePrimitive[];
  calibration?: PageCalibration;
  preferCenterline?: boolean;
  stopAtCrossLines?: boolean;
  layers?: readonly CadLayerInfo[];
  layerRoles?: ProjectLayerRolesMap;
}

/**
 * Traces a continuous giant duct run starting from the CAD duct nearest `seedNorm`.
 * Follows double-wall centerlines, concentric/single CAD `ARC` elbows, and tessellated curves,
 * while strictly preventing lateral jumping across air gaps onto adjacent parallel duct lines.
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
  const resolvedLayers = options.layers ?? activeDuctLayersContext;
  const resolvedLayerRoles = options.layerRoles ?? activeProjectLayerRolesContext;
  const knownLayerIndices = new Set<number>(resolvedLayers.map((l) => l.index));
  const preferCenterline = options.preferCenterline !== false;
  const stopAtCrossLines = options.stopAtCrossLines !== false;
  const mmPerHeight = options.calibration
    ? getScaleFactorPerHeight(options.calibration, 'mm')
    : null;

  const curveGrid =
    options.curvePrimitives && options.curvePrimitives.length > 0
      ? getCachedCurveGrid(options.curvePrimitives, aspect)
      : null;

  const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
  const dirVec = (from: NormalizedPoint, to: NormalizedPoint) => {
    const dx = (to.x - from.x) * aspect;
    const dy = to.y - from.y;
    const len = Math.hypot(dx, dy) || 1;
    return { x: dx / len, y: dy / len };
  };

  const enforceConfiguredDuctLayer =
    knownLayerIndices.size > 0 && hasConfiguredDuctLayers(resolvedLayers, resolvedLayerRoles);
  const allowedSeedLayerFilter = enforceConfiguredDuctLayer
    ? (layerIdx: number | undefined): boolean =>
        layerIdx === undefined ||
        !knownLayerIndices.has(layerIdx) ||
        isDuctOrFlexLayer(layerIdx, resolvedLayers, resolvedLayerRoles)
    : undefined;

  let segHit = findNearestVisibleSegment(
    allSegments,
    seedNorm,
    aspect,
    maxPickDistIso,
    hidden,
    options.spatialIndex,
    allowedSeedLayerFilter
  );

  // If clicking dead-center inside a wide double-wall duct, widen search to catch its enclosing walls
  if (!segHit && preferCenterline) {
    const wideHit = findNearestVisibleSegment(
      allSegments,
      seedNorm,
      aspect,
      Math.max(maxPickDistIso * 2.4, 0.042),
      hidden,
      options.spatialIndex,
      allowedSeedLayerFilter
    );
    if (wideHit) {
      const wg = getCachedLayerGraph(allSegments, wideHit.seg.layerIndex, aspect);
      const wi = wg.segToIdx.get(wideHit.seg) ?? -1;
      if (wi >= 0) {
        const pair = findOpposingWallPairIndex(
          wi,
          wg.layerSegs,
          aspect,
          wg.spatialGrid,
          0.03,
          seedNorm
        );
        if (pair && pair.enclosingSeed) {
          segHit = wideHit;
        }
      }
    }
  }

  // Also check if cursor is hovering directly on a CAD ARC elbow or its outer heel arc (Duct layers only)
  let seedArc: { info: IndexedArcInfo; dist: number } | null = null;
  if (curveGrid && curveGrid.arcs.length > 0) {
    const arcSearchTol = Math.max(maxPickDistIso * 1.4, 0.024);
    for (let i = 0; i < curveGrid.arcs.length; i++) {
      const a = curveGrid.arcs[i];
      if (hidden && a.curve.layerIndex !== undefined && hidden.has(a.curve.layerIndex)) continue;
      if (
        knownLayerIndices.size > 0 &&
        a.curve.layerIndex !== undefined &&
        knownLayerIndices.has(a.curve.layerIndex) &&
        !isDuctLayer(a.curve.layerIndex, resolvedLayers, resolvedLayerRoles)
      ) {
        continue;
      }
      let d = Math.min(
        isotropicDistance(seedNorm, a.midPt, aspect),
        isotropicDistance(seedNorm, a.startPt, aspect),
        isotropicDistance(seedNorm, a.endPt, aspect)
      );
      if (a.concentricMateIdx >= 0) {
        const mate = curveGrid.arcs[a.concentricMateIdx];
        const rIn = Math.min(a.rIso, mate.rIso);
        const rOut = Math.max(a.rIso, mate.rIso);
        const cd = Math.hypot((seedNorm.x - a.curve.cx) * aspect, seedNorm.y - a.curve.cy);
        if (cd >= rIn - 0.003 && cd <= rOut + 0.003) {
          const minBand = Math.min(Math.abs(cd - rOut), Math.abs(cd - rIn), Math.abs(cd - (rIn + rOut) * 0.5));
          d = Math.min(d, minBand);
        }
      }
      if (d < arcSearchTol && (!seedArc || d < seedArc.dist)) {
        seedArc = { info: a, dist: d };
      }
    }
  }

  if (!segHit && !seedArc) return null;

  // If seeded directly on a CAD ARC (or concentric double-wall elbow arc is closer than a straight chord), probe tangent straight legs
  if (seedArc && (!segHit || (seedArc.info.concentricMateIdx >= 0 && seedArc.dist < segHit.dist * 1.15))) {
    const a = seedArc.info;
    const gArc = getCachedLayerGraph(allSegments, a.curve.layerIndex, aspect);
    const probeEnds = [a.startPt, a.endPt];
    let tangentSegHit: { seg: PdfVectorSegment; dist: number } | null = null;
    for (const ep of probeEnds) {
      const hit = findNearestVisibleSegment(
        gArc.layerSegs,
        ep,
        aspect,
        Math.max(maxPickDistIso, a.rIso * 0.45),
        hidden
      );
      if (hit && (!tangentSegHit || hit.dist < tangentSegHit.dist)) {
        tangentSegHit = hit;
      }
    }
    if (tangentSegHit) {
      segHit = tangentSegHit;
    }
    if (!segHit) {
      // Pure curved arc with no vector wall chords yet: return clean 1-segment ELBOW_ARC
      const mate = a.concentricMateIdx >= 0 ? curveGrid!.arcs[a.concentricMateIdx] : null;
      let clCurve = a;
      let widthNormIso: number | undefined;
      let arcRadiusMm: number | undefined;
      let heelRadiusMm: number | undefined;
      if (mate) {
        const rIn = Math.min(a.rIso, mate.rIso);
        const rOut = Math.max(a.rIso, mate.rIso);
        const rMid = (rIn + rOut) * 0.5;
        widthNormIso = rOut - rIn;
        const avg = sampleArcEndpointLocal(
          {
            kind: 'ARC',
            cx: (a.curve.cx + mate.curve.cx) * 0.5,
            cy: (a.curve.cy + mate.curve.cy) * 0.5,
            rx: rMid / aspect,
            ry: rMid,
            startAngle: a.curve.startAngle,
            endAngle: a.curve.endAngle,
            layerIndex: a.curve.layerIndex,
          },
          aspect
        );
        if (avg) {
          clCurve = { index: a.index, concentricMateIdx: mate.index, ...avg };
        }
        if (mmPerHeight && mmPerHeight > 0) {
          arcRadiusMm = Math.round(rMid * mmPerHeight);
          heelRadiusMm = Math.round(rOut * mmPerHeight);
        }
      } else if (mmPerHeight && mmPerHeight > 0) {
        arcRadiusMm = Math.round(a.rIso * mmPerHeight);
      }
      const arcSol = solveCircularArcFromThreePoints(clCurve.startPt, clCurve.midPt, clCurve.endPt, aspect);
      const arcLengthMm = arcRadiusMm
        ? Math.max(1, Math.round(arcRadiusMm * ((clCurve.sweepDeg * Math.PI) / 180)))
        : undefined;
      const heelArcLengthMm = heelRadiusMm
        ? Math.max(1, Math.round(heelRadiusMm * ((clCurve.sweepDeg * Math.PI) / 180)))
        : undefined;
      return {
        points: [clCurve.startPt, clCurve.endPt],
        segmentCount: mate ? 2 : 1,
        bridgedGaps: 0,
        layerIndex: a.curve.layerIndex,
        normLengthIso: arcSol.arcLengthIso,
        isDoubleWallHint: Boolean(mate),
        widthNormIso,
        segmentCurves: [
          {
            segmentIndex: 0,
            kind: 'ELBOW_ARC',
            apex: clCurve.midPt,
            angleDeg: clCurve.sweepDeg,
            arcRadiusMm,
            heelRadiusMm,
            arcLengthMm,
            heelArcLengthMm,
          },
        ],
        events: [
          {
            vertexIndex: 1,
            segmentIndex: 0,
            fittingType: 'ELBOW_ARC',
            angleDeg: clCurve.sweepDeg,
            arcRadiusMm,
            heelRadiusMm,
            arcLengthMm,
            heelArcLengthMm,
            detectedFromCad: true,
          },
        ],
      };
    }
  }

  if (!segHit) return null;
  const bestSeg = segHit.seg;
  const targetLayer = bestSeg.layerIndex;
  if (hidden && targetLayer !== undefined && hidden.has(targetLayer)) return null;

  const graph = getCachedLayerGraph(allSegments, targetLayer, aspect);
  const layerSegs = graph.layerSegs;
  const seedIndex = graph.segToIdx.get(bestSeg) ?? -1;

  if (seedIndex < 0) {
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

  const wallPair = findOpposingWallPairIndex(
    seedIndex,
    layerSegs,
    aspect,
    graph.spatialGrid,
    0.03,
    seedNorm
  );
  const isDoubleWallHint = wallPair !== null;
  const cellSpan = Math.max(1, Math.ceil(maxGapIso / graph.cellSize));
  const CONNECTED_GAP = 0.00075;

  // Shared helper: find CAD ARC matching tip and incoming direction on the target layer
  const usedArcIndices = new Set<number>();
  const findMatchingCadArc = (
    tip: NormalizedPoint,
    inDir: { x: number; y: number },
    searchTol: number
  ): {
    arc: IndexedArcInfo;
    mate: IndexedArcInfo | null;
    fromEnd: 0 | 1;
    entryPt: NormalizedPoint;
    exitPt: NormalizedPoint;
    exitDir: { x: number; y: number };
    dist: number;
  } | null => {
    if (!curveGrid || curveGrid.arcs.length === 0) return null;
    const cx = Math.floor((tip.x * aspect) / curveGrid.cellSize);
    const cy = Math.floor(tip.y / curveGrid.cellSize);
    const span = Math.max(1, Math.ceil(searchTol / curveGrid.cellSize));
    let bestHit: {
      arc: IndexedArcInfo;
      mate: IndexedArcInfo | null;
      fromEnd: 0 | 1;
      entryPt: NormalizedPoint;
      exitPt: NormalizedPoint;
      exitDir: { x: number; y: number };
      dist: number;
    } | null = null;

    for (let dx = -span; dx <= span; dx++) {
      for (let dy = -span; dy <= span; dy++) {
        const list = curveGrid.endpointBuckets.get(`${cx + dx},${cy + dy}`);
        if (!list) continue;
        for (let k = 0; k < list.length; k++) {
          const item = list[k];
          if (usedArcIndices.has(item.arcIdx)) continue;
          const a = curveGrid.arcs[item.arcIdx];
          if (
            targetLayer !== undefined &&
            a.curve.layerIndex !== undefined &&
            a.curve.layerIndex !== targetLayer
          ) {
            continue;
          }
          if (hidden && a.curve.layerIndex !== undefined && hidden.has(a.curve.layerIndex)) {
            continue;
          }
          const entryPt = item.endIdx === 0 ? a.startPt : a.endPt;
          const exitPt = item.endIdx === 0 ? a.endPt : a.startPt;
          const dist = isotropicDistance(tip, entryPt, aspect);
          if (dist > searchTol) continue;

          // Tangent entering arc must align forward with incoming leg
          const tangentIn =
            item.endIdx === 0
              ? a.startDirIso
              : { x: -a.endDirIso.x, y: -a.endDirIso.y };
          const align = inDir.x * tangentIn.x + inDir.y * tangentIn.y;
          if (align < 0.78) continue;

          const exitDir =
            item.endIdx === 0
              ? a.endDirIso
              : { x: -a.startDirIso.x, y: -a.startDirIso.y };
          const mate =
            a.concentricMateIdx >= 0 ? curveGrid.arcs[a.concentricMateIdx] : null;
          if (!bestHit || dist < bestHit.dist) {
            bestHit = { arc: a, mate, fromEnd: item.endIdx, entryPt, exitPt, exitDir, dist };
          }
        }
      }
    }
    return bestHit;
  };

  // Mark short vector chord segments lying along an arc curve visited so they aren't re-walked
  const markArcChordsVisited = (
    arc: IndexedArcInfo,
    visitedSet: Set<number>
  ) => {
    const cxIso = arc.curve.cx * aspect;
    const cyIso = arc.curve.cy;
    const tol = Math.max(0.0018, arc.rIso * 0.12);
    const minCx = Math.floor((cxIso - arc.rIso - tol) / 0.03);
    const maxCx = Math.floor((cxIso + arc.rIso + tol) / 0.03);
    const minCy = Math.floor((cyIso - arc.rIso - tol) / 0.03);
    const maxCy = Math.floor((cyIso + arc.rIso + tol) / 0.03);
    for (let gx = minCx; gx <= maxCx; gx++) {
      for (let gy = minCy; gy <= maxCy; gy++) {
        const list = graph.spatialGrid.get(`${gx},${gy}`);
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          const sIdx = list[i];
          if (visitedSet.has(sIdx)) continue;
          const s = layerSegs[sIdx];
          const mx = ((s.p1.x + s.p2.x) * 0.5) * aspect;
          const my = (s.p1.y + s.p2.y) * 0.5;
          const rDist = Math.abs(Math.hypot(mx - cxIso, my - cyIso) - arc.rIso);
          if (rDist <= tol && isotropicDistance(s.p1, s.p2, aspect) <= arc.rIso * 1.45) {
            visitedSet.add(sIdx);
          }
        }
      }
    }
  };

  // Forward-guarded continuation finder: prevents sideways jumps onto parallel neighbor ducts
  const findNextSegment = (
    tip: NormalizedPoint,
    prevDir: { x: number; y: number },
    visitedSet: Set<number>,
    excludeSet: Set<number> | null,
    bendSignHint: number,
    lockedWidthIso?: number,
    oppositeWallTip?: NormalizedPoint | null
  ): {
    segIdx: number;
    nearEnd: 0 | 1;
    farPt: NormalizedPoint;
    gap: number;
    dot: number;
    cross: number;
  } | null => {
    const tipX = tip.x * aspect;
    const tipY = tip.y;
    const cx = Math.floor(tipX / graph.cellSize);
    const cy = Math.floor(tipY / graph.cellSize);
    const maxTransForGap = lockedWidthIso
      ? Math.min(0.0022, Math.max(0.0009, lockedWidthIso * 0.25))
      : 0.0018;

    let bestChoice: {
      segIdx: number;
      nearEnd: 0 | 1;
      farPt: NormalizedPoint;
      gap: number;
      dot: number;
      cross: number;
      score: number;
    } | null = null;

    for (let dx = -cellSpan; dx <= cellSpan; dx++) {
      for (let dy = -cellSpan; dy <= cellSpan; dy++) {
        const list = graph.endpointBuckets.get(`${cx + dx},${cy + dy}`);
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          const item = list[i];
          if (visitedSet.has(item.segIdx)) continue;
          if (excludeSet && excludeSet.has(item.segIdx)) continue;
          const cand = layerSegs[item.segIdx];
          if (hidden && cand.layerIndex !== undefined && hidden.has(cand.layerIndex)) continue;
          const nearPt = item.endIdx === 0 ? cand.p1 : cand.p2;
          const farPt = item.endIdx === 0 ? cand.p2 : cand.p1;
          const gapDx = (nearPt.x - tip.x) * aspect;
          const gapDy = nearPt.y - tip.y;
          const gap = Math.hypot(gapDx, gapDy);
          if (gap > maxGapIso) continue;

          const candDir = dirVec(nearPt, farPt);
          const dot = prevDir.x * candDir.x + prevDir.y * candDir.y;
          // Reject U-turns (>145° at touching joints, or >98° across gaps)
          if (gap <= CONNECTED_GAP ? dot < -0.82 : dot < -0.15) continue;

          const cross = prevDir.x * candDir.y - prevDir.y * candDir.x;

          if (gap > CONNECTED_GAP) {
            // Bridging an air gap (damper/branch break): MUST lie strictly forward along incoming ray!
            // Never jump sideways onto an adjacent parallel or staggered neighbor duct line.
            const gapForward = (gapDx * prevDir.x + gapDy * prevDir.y) / gap;
            const gapTransverse = Math.abs(gapDx * -prevDir.y + gapDy * prevDir.x);
            if (gapForward < 0.80) continue;
            if (gapTransverse > maxTransForGap) continue;
            if (dot < 0.82) continue;

            const farDx = (farPt.x - tip.x) * aspect;
            const farDy = farPt.y - tip.y;
            if (farDx * prevDir.x + farDy * prevDir.y <= gap * 0.9) continue;

            // Tier +10 guarantees any connected joint/elbow beats jumping an air gap!
            const score = 10 + gap * 120 + gapTransverse * 220 + (1 - dot) * 3;
            if (!bestChoice || score < bestChoice.score) {
              bestChoice = {
                segIdx: item.segIdx,
                nearEnd: item.endIdx,
                farPt,
                gap,
                dot,
                cross,
                score,
              };
            }
          } else {
            // Directly connected vertex
            const isSmoothCurve =
              bendSignHint !== 0 && dot >= 0.65 && dot <= 0.996 && cross * bendSignHint > 0;
            const curveBonus = isSmoothCurve ? -0.35 : 0;
            // Avoid clamping negative dot so obtuse >90° elbows (e.g. 105°/135°) rank properly without tying 90° flanges
            const turnPenalty = (1 - dot) * 1.45;
            // Penalize transverse flange/cap bars bridging directly to the opposite duct wall when a continuation leg exists
            let flangeBridgePenalty = 0;
            if (oppositeWallTip && lockedWidthIso && lockedWidthIso > 0) {
              const distToOpposite = isotropicDistance(farPt, oppositeWallTip, aspect);
              if (distToOpposite <= Math.max(0.0022, lockedWidthIso * 0.32)) {
                flangeBridgePenalty = 4.5;
              }
            }
            const score = gap * 20 + turnPenalty + curveBonus + flangeBridgePenalty;
            if (!bestChoice || score < bestChoice.score) {
              bestChoice = {
                segIdx: item.segIdx,
                nearEnd: item.endIdx,
                farPt,
                gap,
                dot,
                cross,
                score,
              };
            }
          }
        }
      }
    }
    return bestChoice;
  };

  // =========================================================================================
  // PATH 1: DOUBLE-WALL CORRIDOR CENTERLINE TRACER (when paired parallel duct walls detected)
  // =========================================================================================
  if (preferCenterline && wallPair) {
    const W0 = wallPair.widthIso;
    const visited = new Set<number>([seedIndex, wallPair.mateIdx]);
    let bridgedGaps = 0;

    // Orient seedA & seedB in same +u0 direction
    const segA0 = layerSegs[seedIndex];
    const segB0 = layerSegs[wallPair.mateIdx];
    const u0 = dirVec(segA0.p1, segA0.p2);
    const bDot = ((segB0.p2.x - segB0.p1.x) * aspect * u0.x + (segB0.p2.y - segB0.p1.y) * u0.y);
    const aStart0 = segA0.p1;
    const aEnd0 = segA0.p2;
    const bStart0 = bDot >= 0 ? segB0.p1 : segB0.p2;
    const bEnd0 = bDot >= 0 ? segB0.p2 : segB0.p1;

    // Helper: extend one wall strictly through directly connected collinear pieces first (no premature gap jump past elbows/arcs)
    const extendWallCollinear = (
      startTip: NormalizedPoint,
      dir: { x: number; y: number },
      wingVisited: Set<number>,
      corridorW: number = W0
    ): { tip: NormalizedPoint; steps: number; gaps: number } => {
      let curTip = startTip;
      const curDir = dir;
      let st = 0;
      const maxTrans = Math.min(0.002, Math.max(0.0008, corridorW * 0.22));
      const nx = -dir.y;
      const ny = dir.x;
      const ox = startTip.x * aspect;
      const oy = startTip.y;

      while (st < 60) {
        const next = findNextSegment(curTip, curDir, wingVisited, null, 0, corridorW);
        if (!next || next.gap > CONNECTED_GAP || next.dot < 0.985) break;
        const fx = next.farPt.x * aspect;
        const fy = next.farPt.y;
        if (Math.abs((fx - ox) * nx + (fy - oy) * ny) > maxTrans) break;
        wingVisited.add(next.segIdx);
        curTip = next.farPt;
        st++;
      }
      return { tip: curTip, steps: st, gaps: 0 };
    };

    // Walk corridor in one direction starting from (tipA, tipB) with initial unit direction dir
    const walkCorridorHalf = (
      initTipA: NormalizedPoint,
      initTipB: NormalizedPoint,
      initDir: { x: number; y: number }
    ): {
      points: NormalizedPoint[];
      curves: Array<{ segmentOffset: number; apex: NormalizedPoint; angleDeg: number; arcRadiusMm?: number; heelRadiusMm?: number; arcLengthMm?: number; heelArcLengthMm?: number }>;
      reducers: Array<{ pointOffset: number; startWidthIso: number; endWidthIso: number }>;
      gaps: number;
    } => {
      const outPts: NormalizedPoint[] = [];
      const outCurves: Array<{
        segmentOffset: number;
        apex: NormalizedPoint;
        angleDeg: number;
        arcRadiusMm?: number;
        heelRadiusMm?: number;
        arcLengthMm?: number;
        heelArcLengthMm?: number;
      }> = [];
      const outReducers: Array<{
        pointOffset: number;
        startWidthIso: number;
        endWidthIso: number;
      }> = [];
      let curTipA = initTipA;
      let curTipB = initTipB;
      let curDir = initDir;
      let workingW = W0;
      let gaps = 0;
      let iter = 0;

      while (visited.size < maxSteps && iter++ < 80) {
        const extA = extendWallCollinear(curTipA, curDir, visited, workingW);
        const extB = extendWallCollinear(curTipB, curDir, visited, workingW);
        gaps += extA.gaps + extB.gaps;
        curTipA = extA.tip;
        curTipB = extB.tip;

        const midEnd: NormalizedPoint = {
          x: clamp01((curTipA.x + curTipB.x) * 0.5),
          y: clamp01((curTipA.y + curTipB.y) * 0.5),
        };

        // 1. Check CAD ARC elbow attached to curTipA or curTipB in curDir
        const arcSearchTol = Math.max(maxGapIso * 0.85, W0 * 0.65);
        const arcHitA = findMatchingCadArc(curTipA, curDir, arcSearchTol);
        const arcHitB = findMatchingCadArc(curTipB, curDir, arcSearchTol);
        const arcHit = arcHitA ?? arcHitB;

        if (arcHit) {
          usedArcIndices.add(arcHit.arc.index);
          if (arcHit.mate) usedArcIndices.add(arcHit.mate.index);
          markArcChordsVisited(arcHit.arc, visited);
          if (arcHit.mate) markArcChordsVisited(arcHit.mate, visited);

          // Compute exact centerline entry, apex, exit & exit corridor points
          let clEntry: NormalizedPoint;
          let clApex: NormalizedPoint;
          let clExit: NormalizedPoint;
          let rCenterIso: number;
          let rHeelIso: number;
          let nextWallTipA: NormalizedPoint;
          let nextWallTipB: NormalizedPoint;

          const matchedArc = arcHit.arc;
          const mateArc = arcHit.mate;
          const otherWallTip = arcHitA ? curTipB : curTipA;
          const matchedTip = arcHitA ? curTipA : curTipB;

          const resolvedArc = resolveMinorCadArcAngles(
            matchedArc.curve.startAngle,
            matchedArc.curve.endAngle
          );
          const sweep = resolvedArc.sweepRad;
          const startAng = resolvedArc.startAngle;
          const midAng = startAng + sweep * 0.5;
          const endAng = resolvedArc.endAngle;

          if (mateArc) {
            const rIn = Math.min(matchedArc.rIso, mateArc.rIso);
            const rOut = Math.max(matchedArc.rIso, mateArc.rIso);
            rCenterIso = (rIn + rOut) * 0.5;
            rHeelIso = rOut;
            const cx = (matchedArc.curve.cx + mateArc.curve.cx) * 0.5;
            const cy = (matchedArc.curve.cy + mateArc.curve.cy) * 0.5;
            const ptOnCenter = (a: number): NormalizedPoint => ({
              x: clamp01(cx + Math.cos(a) * (rCenterIso / aspect)),
              y: clamp01(cy - Math.sin(a) * rCenterIso),
            });
            const pStartCL = ptOnCenter(startAng);
            const pExitCL = ptOnCenter(endAng);
            clEntry = arcHit.fromEnd === 0 ? pStartCL : pExitCL;
            clExit = arcHit.fromEnd === 0 ? pExitCL : pStartCL;
            clApex = ptOnCenter(midAng);
            nextWallTipA = arcHit.exitPt;
            nextWallTipB =
              arcHit.fromEnd === 0 ? mateArc.endPt : mateArc.startPt;
          } else {
            // Single CAD arc on one wall: determine if inner throat or outer heel
            const cxIso = matchedArc.curve.cx * aspect;
            const cyIso = matchedArc.curve.cy;
            const dMatchCenter = Math.hypot(matchedTip.x * aspect - cxIso, matchedTip.y - cyIso);
            const dOtherCenter = Math.hypot(otherWallTip.x * aspect - cxIso, otherWallTip.y - cyIso);
            const isOuterArc = dMatchCenter > dOtherCenter;
            rCenterIso = isOuterArc
              ? Math.max(W0 * 0.55, matchedArc.rIso - W0 * 0.5)
              : matchedArc.rIso + W0 * 0.5;
            rHeelIso = isOuterArc ? matchedArc.rIso : matchedArc.rIso + W0;

            const ptOnCenter = (a: number): NormalizedPoint => ({
              x: clamp01(matchedArc.curve.cx + Math.cos(a) * (rCenterIso / aspect)),
              y: clamp01(matchedArc.curve.cy - Math.sin(a) * rCenterIso),
            });
            const pStartCL = ptOnCenter(startAng);
            const pExitCL = ptOnCenter(endAng);
            clEntry = arcHit.fromEnd === 0 ? pStartCL : pExitCL;
            clExit = arcHit.fromEnd === 0 ? pExitCL : pStartCL;
            clApex = ptOnCenter(midAng);

            // Derive second wall exit across exitNormal
            const exitN = { x: -arcHit.exitDir.y, y: arcHit.exitDir.x };
            const toOther = {
              x: (otherWallTip.x - matchedTip.x) * aspect,
              y: otherWallTip.y - matchedTip.y,
            };
            const inN = { x: -curDir.y, y: curDir.x };
            const sideSign = toOther.x * inN.x + toOther.y * inN.y >= 0 ? 1 : -1;
            nextWallTipA = arcHit.exitPt;
            nextWallTipB = {
              x: clamp01(arcHit.exitPt.x + (exitN.x * sideSign * W0) / aspect),
              y: clamp01(arcHit.exitPt.y + exitN.y * sideSign * W0),
            };
          }

          if (
            outPts.length === 0 ||
            isotropicDistance(outPts[outPts.length - 1], clEntry, aspect) > 1e-4
          ) {
            outPts.push(clEntry);
          }
          const segOffset = outPts.length - 1;
          outPts.push(clExit);
          const rClMm =
            mmPerHeight && mmPerHeight > 0 ? Math.round(rCenterIso * mmPerHeight) : undefined;
          const rHeelMm =
            mmPerHeight && mmPerHeight > 0 ? Math.round(rHeelIso * mmPerHeight) : undefined;
          const arcLenMm = rClMm
            ? Math.max(1, Math.round(rClMm * ((matchedArc.sweepDeg * Math.PI) / 180)))
            : undefined;
          const heelLenMm = rHeelMm
            ? Math.max(1, Math.round(rHeelMm * ((matchedArc.sweepDeg * Math.PI) / 180)))
            : undefined;
          outCurves.push({
            segmentOffset: segOffset,
            apex: clApex,
            angleDeg: matchedArc.sweepDeg,
            arcRadiusMm: rClMm,
            heelRadiusMm: rHeelMm,
            arcLengthMm: arcLenMm,
            heelArcLengthMm: heelLenMm,
          });

          curDir = arcHit.exitDir;
          // Find outgoing straight wall pair near (nextWallTipA, nextWallTipB) along curDir
          const nextSegA = findNextSegment(nextWallTipA, curDir, visited, null, 0, W0);
          const nextSegB = findNextSegment(nextWallTipB, curDir, visited, null, 0, W0);
          if (
            nextSegA &&
            nextSegB &&
            nextSegA.segIdx !== nextSegB.segIdx &&
            nextSegA.dot >= 0.85 &&
            nextSegB.dot >= 0.85
          ) {
            visited.add(nextSegA.segIdx);
            visited.add(nextSegB.segIdx);
            curTipA = nextSegA.farPt;
            curTipB = nextSegB.farPt;
            curDir = dirVec(nextWallTipA, nextSegA.farPt);
            continue;
          }
          // Even if only one wall segment continues right after the arc
          if (nextSegA && nextSegA.dot >= 0.85) {
            visited.add(nextSegA.segIdx);
            const mateAfter = findOpposingWallPairIndex(
              nextSegA.segIdx,
              layerSegs,
              aspect,
              graph.spatialGrid,
              0.03
            );
            if (mateAfter) {
              visited.add(mateAfter.mateIdx);
              curTipA = nextSegA.farPt;
              const mb = layerSegs[mateAfter.mateIdx];
              curTipB =
                isotropicDistance(nextWallTipB, mb.p1, aspect) >
                isotropicDistance(nextWallTipB, mb.p2, aspect)
                  ? mb.p1
                  : mb.p2;
              curDir = dirVec(nextWallTipA, nextSegA.farPt);
              continue;
            }
          }
          break;
        }

        // 2. Check paired tessellated curve chords or symmetric/unequal-leg mitered turn on BOTH walls
        const nextA = findNextSegment(curTipA, curDir, visited, null, 0, workingW, curTipB);
        const nextB = findNextSegment(curTipB, curDir, visited, null, 0, workingW, curTipA);
        if (nextA && nextB && nextA.segIdx !== nextB.segIdx) {
          const dirA = dirVec(
            nextA.nearEnd === 0 ? layerSegs[nextA.segIdx].p1 : layerSegs[nextA.segIdx].p2,
            nextA.farPt
          );
          const dirB = dirVec(
            nextB.nearEnd === 0 ? layerSegs[nextB.segIdx].p1 : layerSegs[nextB.segIdx].p2,
            nextB.farPt
          );
          const parallelTurnDot = dirA.x * dirB.x + dirA.y * dirB.y;
          const farDist = isotropicDistance(nextA.farPt, nextB.farPt, aspect);
          const avgDx = dirA.x + dirB.x;
          const avgDy = dirA.y + dirB.y;
          const avgDLen = Math.hypot(avgDx, avgDy) || 1;
          const dAvg = { x: avgDx / avgDLen, y: avgDy / avgDLen };
          const abDx = (nextA.farPt.x - nextB.farPt.x) * aspect;
          const abDy = nextA.farPt.y - nextB.farPt.y;
          const perpW = Math.abs(abDx * -dAvg.y + abDy * dAvg.x);
          const alongStagger = Math.abs(abDx * dAvg.x + abDy * dAvg.y);
          const crossA = curDir.x * dirA.y - curDir.y * dirA.x;
          const crossB = curDir.x * dirB.y - curDir.y * dirB.x;
          const sameTurnSide = crossA * crossB > 0;
          const isConvergingOrDivergingReducer =
            Math.abs(farDist - workingW) >= Math.max(0.0008, workingW * 0.14) &&
            crossA * crossB <= 0.01 &&
            (Math.abs(crossA) >= 0.05 || Math.abs(crossB) >= 0.05);
          const corridorWidthMatch =
            !isConvergingOrDivergingReducer &&
            (Math.abs(farDist - workingW) <= Math.max(0.0035, workingW * 0.55) ||
              (sameTurnSide &&
                parallelTurnDot >= 0.88 &&
                Math.abs(perpW - workingW) <= Math.max(0.0035, workingW * 0.48)));

          if (parallelTurnDot >= 0.82 && corridorWidthMatch) {
            // Check if this is genuinely the start of a smooth tessellated curve (>=2 short curve chords),
            // never swallowing long straight legs of sharp 15°/30°/40°/45° mitered elbows!
            const aTurnDot = curDir.x * dirA.x + curDir.y * dirA.y;
            const lenA0 = isotropicDistance(
              nextA.nearEnd === 0 ? layerSegs[nextA.segIdx].p1 : layerSegs[nextA.segIdx].p2,
              nextA.farPt,
              aspect
            );
            const lenB0 = isotropicDistance(
              nextB.nearEnd === 0 ? layerSegs[nextB.segIdx].p1 : layerSegs[nextB.segIdx].p2,
              nextB.farPt,
              aspect
            );
            const maxCurveChord = Math.max(workingW * 1.4, 0.032);
            const bendSign = Math.sign(curDir.x * dirA.y - curDir.y * dirA.x) || 1;
            let hasSecondShortCurveChord = false;
            if (
              aTurnDot < 0.992 &&
              aTurnDot >= 0.65 &&
              Math.max(lenA0, lenB0) <= maxCurveChord
            ) {
              const peekVisited = new Set(visited);
              peekVisited.add(nextA.segIdx);
              peekVisited.add(nextB.segIdx);
              const pNextA = findNextSegment(nextA.farPt, dirA, peekVisited, null, bendSign, workingW);
              const pNextB = findNextSegment(nextB.farPt, dirA, peekVisited, null, bendSign, workingW);
              if (pNextA && pNextB && pNextA.segIdx !== pNextB.segIdx) {
                const pDirA = dirVec(nextA.farPt, pNextA.farPt);
                const pDirB = dirVec(nextB.farPt, pNextB.farPt);
                const pTurn = dirA.x * pDirA.x + dirA.y * pDirA.y;
                const pLenA = isotropicDistance(nextA.farPt, pNextA.farPt, aspect);
                const pLenB = isotropicDistance(nextB.farPt, pNextB.farPt, aspect);
                const pW = isotropicDistance(pNextA.farPt, pNextB.farPt, aspect);
                if (
                  pDirA.x * pDirB.x + pDirA.y * pDirB.y >= 0.80 &&
                  pTurn >= 0.62 &&
                  pTurn <= 0.993 &&
                  Math.max(pLenA, pLenB) <= maxCurveChord &&
                  Math.abs(pW - workingW) <= Math.max(0.0035, workingW * 0.55)
                ) {
                  hasSecondShortCurveChord = true;
                }
              }
            }

            if (hasSecondShortCurveChord) {
              // Walk smooth tessellated double-wall curve chords!
              const curvePts: NormalizedPoint[] = [midEnd];
              visited.add(nextA.segIdx);
              visited.add(nextB.segIdx);
              let tA = nextA.farPt;
              let tB = nextB.farPt;
              let d = dirA;
              curvePts.push({ x: clamp01((tA.x + tB.x) * 0.5), y: clamp01((tA.y + tB.y) * 0.5) });
              let chordSteps = 1;

              while (chordSteps < 28 && visited.size < maxSteps) {
                const cNextA = findNextSegment(tA, d, visited, null, bendSign, workingW);
                const cNextB = findNextSegment(tB, d, visited, null, bendSign, workingW);
                if (!cNextA || !cNextB || cNextA.segIdx === cNextB.segIdx) break;
                const cdA = dirVec(tA, cNextA.farPt);
                const cdB = dirVec(tB, cNextB.farPt);
                if (cdA.x * cdB.x + cdA.y * cdB.y < 0.80) break;
                const turn = d.x * cdA.x + d.y * cdA.y;
                if (turn < 0.62) break;
                const stepLenA = isotropicDistance(tA, cNextA.farPt, aspect);
                const stepLenB = isotropicDistance(tB, cNextB.farPt, aspect);
                // Stop curve fitting BEFORE absorbing a long outgoing straight leg
                if (Math.max(stepLenA, stepLenB) > maxCurveChord || (turn > 0.994 && stepLenA > workingW * 1.4)) {
                  break;
                }
                const wDist = isotropicDistance(cNextA.farPt, cNextB.farPt, aspect);
                if (Math.abs(wDist - workingW) > Math.max(0.0035, workingW * 0.55)) break;

                visited.add(cNextA.segIdx);
                visited.add(cNextB.segIdx);
                tA = cNextA.farPt;
                tB = cNextB.farPt;
                d = cdA;
                curvePts.push({
                  x: clamp01((tA.x + tB.x) * 0.5),
                  y: clamp01((tA.y + tB.y) * 0.5),
                });
                chordSteps++;
              }

              if (curvePts.length >= 3) {
                const pCStart = curvePts[0];
                const pCMid = curvePts[Math.floor(curvePts.length / 2)];
                const pCEnd = curvePts[curvePts.length - 1];
                const arcSol = solveCircularArcFromThreePoints(pCStart, pCMid, pCEnd, aspect);
                if (
                  !arcSol.isCollinear &&
                  arcSol.sweepDeg >= 12 &&
                  arcSol.sweepDeg <= 150 &&
                  arcSol.radiusIso >= W0 * 0.4
                ) {
                  if (
                    outPts.length === 0 ||
                    isotropicDistance(outPts[outPts.length - 1], pCStart, aspect) > 1e-4
                  ) {
                    outPts.push(pCStart);
                  }
                  const segOffset = outPts.length - 1;
                  outPts.push(pCEnd);
                  const rClMm =
                    mmPerHeight && mmPerHeight > 0
                      ? Math.round(arcSol.radiusIso * mmPerHeight)
                      : undefined;
                  const rHeelMm =
                    mmPerHeight && mmPerHeight > 0
                      ? Math.round((arcSol.radiusIso + W0 * 0.5) * mmPerHeight)
                      : undefined;
                  const arcLenMm = rClMm
                    ? Math.max(1, Math.round(rClMm * ((arcSol.sweepDeg * Math.PI) / 180)))
                    : undefined;
                  const heelLenMm = rHeelMm
                    ? Math.max(1, Math.round(rHeelMm * ((arcSol.sweepDeg * Math.PI) / 180)))
                    : undefined;
                  outCurves.push({
                    segmentOffset: segOffset,
                    apex: arcSol.midPoint,
                    angleDeg: arcSol.sweepDeg,
                    arcRadiusMm: rClMm,
                    heelRadiusMm: rHeelMm,
                    arcLengthMm: arcLenMm,
                    heelArcLengthMm: heelLenMm,
                  });
                } else {
                  for (const cp of curvePts) outPts.push(cp);
                }
              } else {
                for (const cp of curvePts) outPts.push(cp);
              }
              curTipA = tA;
              curTipB = tB;
              curDir = d;
              continue;
            }

            // Mitered bend (e.g. 15°/30°/40°/45°/75°/90°/135° elbow), including unequal-leg inner/outer wall segments:
            // never swallow collinear air-gap jumps before the 2.8 transverse stop-line barrier check.
            const isCollinearGapJump =
              aTurnDot >= 0.96 && (nextA.gap > CONNECTED_GAP || nextB.gap > CONNECTED_GAP);
            if (!isCollinearGapJump) {
              visited.add(nextA.segIdx);
              visited.add(nextB.segIdx);
              if (alongStagger > workingW * 0.35 && aTurnDot < 0.985) {
                // Pull the longer endpoint back along dAvg to sit squarely opposite the shorter tip so the centerline apex stays true
                const projA = (nextA.farPt.x * aspect) * dAvg.x + nextA.farPt.y * dAvg.y;
                const projB = (nextB.farPt.x * aspect) * dAvg.x + nextB.farPt.y * dAvg.y;
                const minProj = Math.min(projA, projB);
                const diffA = projA - minProj;
                const diffB = projB - minProj;
                const sqA = {
                  x: nextA.farPt.x - (dAvg.x * diffA) / aspect,
                  y: nextA.farPt.y - dAvg.y * diffA,
                };
                const sqB = {
                  x: nextB.farPt.x - (dAvg.x * diffB) / aspect,
                  y: nextB.farPt.y - dAvg.y * diffB,
                };
                const alignedMid: NormalizedPoint = {
                  x: clamp01((sqA.x + sqB.x) * 0.5),
                  y: clamp01((sqA.y + sqB.y) * 0.5),
                };
                const ax = midEnd.x * aspect;
                const ay = midEnd.y;
                const bx = alignedMid.x * aspect;
                const by = alignedMid.y;
                const denom = curDir.x * dAvg.y - curDir.y * dAvg.x;
                let miterPt: NormalizedPoint = midEnd;
                if (Math.abs(denom) > 0.08) {
                  const tMiter = ((bx - ax) * dAvg.y - (by - ay) * dAvg.x) / denom;
                  if (tMiter >= -W0 * 1.5 && tMiter <= W0 * 2.8) {
                    miterPt = {
                      x: clamp01((ax + curDir.x * tMiter) / aspect),
                      y: clamp01(ay + curDir.y * tMiter),
                    };
                  }
                }
                if (
                  outPts.length === 0 ||
                  isotropicDistance(outPts[outPts.length - 1], miterPt, aspect) > 1e-4
                ) {
                  outPts.push(miterPt);
                }
                outPts.push(alignedMid);
                curTipA = nextA.farPt;
                curTipB = nextB.farPt;
                curDir = dAvg;
              } else {
                if (
                  outPts.length === 0 ||
                  isotropicDistance(outPts[outPts.length - 1], midEnd, aspect) > 1e-4
                ) {
                  outPts.push(midEnd);
                }
                const nextMid = {
                  x: clamp01((nextA.farPt.x + nextB.farPt.x) * 0.5),
                  y: clamp01((nextA.farPt.y + nextB.farPt.y) * 0.5),
                };
                outPts.push(nextMid);
                curTipA = nextA.farPt;
                curTipB = nextB.farPt;
                curDir = dirVec(midEnd, nextMid);
              }
              continue;
            }
          }
        }

        // 2.5 Staggered Inner/Outer Corner or Beveled-Heel Recovery:
        // In CAD 15°..135° elbows or beveled outer-heel bends, the inner throat wall terminates differently from the outer heel.
        const tipStaggerAlong =
          ((curTipA.x - curTipB.x) * aspect * curDir.x + (curTipA.y - curTipB.y) * curDir.y);
        if (
          Math.abs(tipStaggerAlong) >= W0 * 0.08 &&
          Math.abs(tipStaggerAlong) <= W0 * 2.1
        ) {
          const innerIsA = tipStaggerAlong < 0;
          const innerTip = innerIsA ? curTipA : curTipB;
          const nextInner = findNextSegment(innerTip, curDir, visited, null, 0, W0);
          if (nextInner && nextInner.gap <= CONNECTED_GAP && nextInner.dot >= -0.82 && nextInner.dot <= 0.978) {
            const innerStart =
              nextInner.nearEnd === 0
                ? layerSegs[nextInner.segIdx].p1
                : layerSegs[nextInner.segIdx].p2;
            const outDir = dirVec(innerStart, nextInner.farPt);
            const turnMate = findOpposingWallPairIndex(
              nextInner.segIdx,
              layerSegs,
              aspect,
              graph.spatialGrid,
              Math.max(0.03, W0 * 2.2),
              nextInner.farPt
            );
            if (turnMate && !visited.has(turnMate.mateIdx)) {
              const mateSeg = layerSegs[turnMate.mateIdx];
              const mDot =
                (mateSeg.p2.x - mateSeg.p1.x) * aspect * outDir.x +
                (mateSeg.p2.y - mateSeg.p1.y) * outDir.y;
              const farInner = nextInner.farPt;
              const farOuter = mDot >= 0 ? mateSeg.p2 : mateSeg.p1;
              const outMidEnd: NormalizedPoint = {
                x: clamp01((farInner.x + farOuter.x) * 0.5),
                y: clamp01((farInner.y + farOuter.y) * 0.5),
              };

              // Intersect incoming centerline ray (through midEnd along curDir) with outgoing centerline ray (through outMidEnd along outDir)
              const ax = midEnd.x * aspect;
              const ay = midEnd.y;
              const bx = outMidEnd.x * aspect;
              const by = outMidEnd.y;
              const denom = curDir.x * outDir.y - curDir.y * outDir.x;
              let miterPt: NormalizedPoint = midEnd;
              if (Math.abs(denom) > 0.08) {
                const tMiter = ((bx - ax) * outDir.y - (by - ay) * outDir.x) / denom;
                if (tMiter >= -W0 * 1.5 && tMiter <= W0 * 2.8) {
                  miterPt = {
                    x: clamp01((ax + curDir.x * tMiter) / aspect),
                    y: clamp01(ay + curDir.y * tMiter),
                  };
                }
              }

              visited.add(nextInner.segIdx);
              visited.add(turnMate.mateIdx);
              if (
                outPts.length === 0 ||
                isotropicDistance(outPts[outPts.length - 1], miterPt, aspect) > 1e-4
              ) {
                outPts.push(miterPt);
              }
              outPts.push(outMidEnd);
              curTipA = farInner;
              curTipB = farOuter;
              curDir = outDir;
              continue;
            }
          }
        }

        // 2.5b Flush Beveled-Heel Recovery (inner throat turns sharply while outer wall takes 1 short bevel chord)
        if (nextA && nextB && nextA.segIdx !== nextB.segIdx) {
          const dirA = dirVec(
            nextA.nearEnd === 0 ? layerSegs[nextA.segIdx].p1 : layerSegs[nextA.segIdx].p2,
            nextA.farPt
          );
          const dirB = dirVec(
            nextB.nearEnd === 0 ? layerSegs[nextB.segIdx].p1 : layerSegs[nextB.segIdx].p2,
            nextB.farPt
          );
          const lenA = isotropicDistance(curTipA, nextA.farPt, aspect);
          const lenB = isotropicDistance(curTipB, nextB.farPt, aspect);
          const tryBevelSide = (
            sharpSeg: typeof nextA,
            sharpDir: { x: number; y: number },
            bevelSeg: typeof nextB,
            bevelLen: number
          ) => {
            if (bevelLen > Math.max(workingW * 2.1, 0.048)) return null;
            if (sharpSeg.dot >= 0.94 || sharpSeg.dot < -0.82) return null;
            const bSign = Math.sign(curDir.x * sharpDir.y - curDir.y * sharpDir.x) || 1;
            const postBevel = findNextSegment(
              bevelSeg.farPt,
              sharpDir,
              visited,
              new Set([bevelSeg.segIdx]),
              bSign,
              workingW
            );
            if (!postBevel || postBevel.segIdx === sharpSeg.segIdx || postBevel.gap > CONNECTED_GAP * 2) {
              return null;
            }
            const postDir = dirVec(bevelSeg.farPt, postBevel.farPt);
            if (postDir.x * sharpDir.x + postDir.y * sharpDir.y < 0.82) return null;
            const outMid: NormalizedPoint = {
              x: clamp01((sharpSeg.farPt.x + postBevel.farPt.x) * 0.5),
              y: clamp01((sharpSeg.farPt.y + postBevel.farPt.y) * 0.5),
            };
            const ax = midEnd.x * aspect;
            const ay = midEnd.y;
            const bx = outMid.x * aspect;
            const by = outMid.y;
            const denom = curDir.x * sharpDir.y - curDir.y * sharpDir.x;
            let miterPt: NormalizedPoint = midEnd;
            if (Math.abs(denom) > 0.08) {
              const tM = ((bx - ax) * sharpDir.y - (by - ay) * sharpDir.x) / denom;
              if (tM >= -W0 * 1.5 && tM <= W0 * 2.8) {
                miterPt = {
                  x: clamp01((ax + curDir.x * tM) / aspect),
                  y: clamp01(ay + curDir.y * tM),
                };
              }
            }
            visited.add(sharpSeg.segIdx);
            visited.add(bevelSeg.segIdx);
            visited.add(postBevel.segIdx);
            return { miterPt, outMid, tipA: sharpSeg.farPt, tipB: postBevel.farPt, outDir: sharpDir };
          };

          const bevelMatch =
            tryBevelSide(nextA, dirA, nextB, lenB) ?? tryBevelSide(nextB, dirB, nextA, lenA);
          if (bevelMatch) {
            if (
              outPts.length === 0 ||
              isotropicDistance(outPts[outPts.length - 1], bevelMatch.miterPt, aspect) > 1e-4
            ) {
              outPts.push(bevelMatch.miterPt);
            }
            outPts.push(bevelMatch.outMid);
            curTipA = bevelMatch.tipA;
            curTipB = bevelMatch.tipB;
            curDir = bevelMatch.outDir;
            continue;
          }
        }

        // 2.6 Tapered Reducer / Concentric or Eccentric Transition Recovery:
        // Bridge across two converging/diverging taper cheeks connecting W0 -> W1 and continue downstream!
        const redSearchMaxLen = Math.max(workingW * 4.5, 0.025);
        const redCandA = nextA && nextA.segIdx !== nextB?.segIdx ? nextA : findNextSegment(curTipA, curDir, visited, null, 0, workingW);
        const redCandB = nextB && nextB.segIdx !== redCandA?.segIdx ? nextB : findNextSegment(curTipB, curDir, visited, null, 0, workingW);
        if (
          redCandA &&
          redCandB &&
          redCandA.segIdx !== redCandB.segIdx &&
          redCandA.gap <= CONNECTED_GAP * 2.5 &&
          redCandB.gap <= CONNECTED_GAP * 2.5
        ) {
          const segRA = layerSegs[redCandA.segIdx];
          const segRB = layerSegs[redCandB.segIdx];
          const startRA = redCandA.nearEnd === 0 ? segRA.p1 : segRA.p2;
          const startRB = redCandB.nearEnd === 0 ? segRB.p1 : segRB.p2;
          const lenRA = isotropicDistance(startRA, redCandA.farPt, aspect);
          const lenRB = isotropicDistance(startRB, redCandB.farPt, aspect);
          const dirRA = dirVec(startRA, redCandA.farPt);
          const dirRB = dirVec(startRB, redCandB.farPt);
          const fwdDotA = curDir.x * dirRA.x + curDir.y * dirRA.y;
          const fwdDotB = curDir.x * dirRB.x + curDir.y * dirRB.y;
          const hasSlant = fwdDotA < 0.992 || fwdDotB < 0.992;
          const bothForward = fwdDotA >= 0.42 && fwdDotB >= 0.42;
          const oppCross =
            (curDir.x * dirRA.y - curDir.y * dirRA.x) *
              (curDir.x * dirRB.y - curDir.y * dirRB.x) <=
            0.03;
          const newW = isotropicDistance(redCandA.farPt, redCandB.farPt, aspect);
          const widthChanged =
            Math.abs(newW - workingW) >= Math.max(0.0008, workingW * 0.12) &&
            newW >= workingW * 0.25 &&
            newW <= workingW * 2.6;

          if (
            hasSlant &&
            bothForward &&
            oppCross &&
            widthChanged &&
            lenRA >= 0.0012 &&
            lenRB >= 0.0012 &&
            lenRA <= redSearchMaxLen &&
            lenRB <= redSearchMaxLen
          ) {
            // Confirm walls stay parallel (or meet a continuing corridor) after the reducer
            const afterVisited = new Set(visited);
            afterVisited.add(redCandA.segIdx);
            afterVisited.add(redCandB.segIdx);
            const postA = findNextSegment(redCandA.farPt, curDir, afterVisited, null, 0, newW);
            const postB = findNextSegment(redCandB.farPt, curDir, afterVisited, null, 0, newW);
            const hasDownstream =
              (postA && postA.dot >= 0.85) || (postB && postB.dot >= 0.85);
            if (hasDownstream || Math.abs(lenRA - lenRB) <= Math.max(0.003, workingW * 0.8)) {
              visited.add(redCandA.segIdx);
              visited.add(redCandB.segIdx);
              if (
                outPts.length === 0 ||
                isotropicDistance(outPts[outPts.length - 1], midEnd, aspect) > 1e-4
              ) {
                outPts.push(midEnd);
              }
              const redMidEnd: NormalizedPoint = {
                x: clamp01((redCandA.farPt.x + redCandB.farPt.x) * 0.5),
                y: clamp01((redCandA.farPt.y + redCandB.farPt.y) * 0.5),
              };
              const pointOffset = outPts.length;
              outPts.push(redMidEnd);
              outReducers.push({
                pointOffset,
                startWidthIso: workingW,
                endWidthIso: newW,
              });
              workingW = newW;
              curTipA = redCandA.farPt;
              curTipB = redCandB.farPt;
              continue;
            }
          }
        }

        // 2.8 Hard Transverse Stop-Line / End-Cap Check before bridging any air gap
        if (stopAtCrossLines) {
          const barrier = hasSolidTransverseStopAtTip({
            allSegments,
            tipA: curTipA,
            tipB: curTipB,
            dir: curDir,
            widthIso: workingW,
            aspectRatio: aspect,
            layerIndex: targetLayer,
            hiddenLayerIndices: hidden,
            spatialIndex: options.spatialIndex,
          });
          if (barrier) {
            if (
              outPts.length === 0 ||
              isotropicDistance(outPts[outPts.length - 1], barrier.stopMidPoint, aspect) > 1e-4
            ) {
              outPts.push(barrier.stopMidPoint);
            }
            break;
          }
        }

        // 3. No connected arc or connected elbow found: allow forward collinear air-gap bridge on BOTH walls (e.g., damper break)
        if (nextA && nextB && nextA.segIdx !== nextB.segIdx && nextA.dot >= 0.96 && nextB.dot >= 0.96) {
          const adx = (nextB.farPt.x - nextA.farPt.x) * aspect;
          const ady = nextB.farPt.y - nextA.farPt.y;
          const gapCorridorW = Math.abs(adx * -curDir.y + ady * curDir.x);
          if (Math.abs(gapCorridorW - workingW) <= Math.max(0.003, workingW * 0.4)) {
            visited.add(nextA.segIdx);
            visited.add(nextB.segIdx);
            if (nextA.gap > CONNECTED_GAP || nextB.gap > CONNECTED_GAP) gaps++;
            if (
              outPts.length === 0 ||
              isotropicDistance(outPts[outPts.length - 1], midEnd, aspect) > 1e-4
            ) {
              outPts.push(midEnd);
            }
            curTipA = nextA.farPt;
            curTipB = nextB.farPt;
            continue;
          }
        }

        // End of double-wall corridor leg
        if (
          outPts.length === 0 ||
          isotropicDistance(outPts[outPts.length - 1], midEnd, aspect) > 1e-4
        ) {
          outPts.push(midEnd);
        }
        break;
      }

      return { points: outPts, curves: outCurves, reducers: outReducers, gaps };
    };

    const seedMid: NormalizedPoint = {
      x: clamp01((aStart0.x + bStart0.x + aEnd0.x + bEnd0.x) * 0.25),
      y: clamp01((aStart0.y + bStart0.y + aEnd0.y + bEnd0.y) * 0.25),
    };

    const fwdRes = walkCorridorHalf(aEnd0, bEnd0, u0);
    const bwdRes = walkCorridorHalf(aStart0, bStart0, { x: -u0.x, y: -u0.y });
    bridgedGaps = fwdRes.gaps + bwdRes.gaps;

    const backwardReversed = [...bwdRes.points].reverse();
    const rawPts: NormalizedPoint[] = [
      ...backwardReversed,
      ...(fwdRes.points.length === 0 && bwdRes.points.length === 0 ? [seedMid] : []),
      ...fwdRes.points,
    ];

    // Deduplicate while tracking segment index map for curves
    const points: NormalizedPoint[] = [];
    const rawToCleanIdx: number[] = [];
    for (let i = 0; i < rawPts.length; i++) {
      const p = rawPts[i];
      const prev = points[points.length - 1];
      if (!prev || isotropicDistance(prev, p, aspect) > 1e-4) {
        points.push(p);
      }
      rawToCleanIdx[i] = points.length - 1;
    }

    const bwdOffset = backwardReversed.length;
    const rawBwdCount = bwdRes.points.length;
    const segmentCurves: DuctSegmentCurve[] = [];
    const events: DuctVertexEvent[] = [];

    for (const c of bwdRes.curves) {
      // Backward points reversed: segment [k -> k+1] becomes [rawBwdCount - 2 - k -> rawBwdCount - 1 - k]
      const cleanStart = rawToCleanIdx[rawBwdCount - 1 - (c.segmentOffset + 1)];
      const cleanEnd = rawToCleanIdx[rawBwdCount - 1 - c.segmentOffset];
      if (cleanStart !== undefined && cleanEnd !== undefined && cleanEnd === cleanStart + 1) {
        segmentCurves.push({
          segmentIndex: cleanStart,
          kind: 'ELBOW_ARC',
          apex: c.apex,
          angleDeg: c.angleDeg,
          arcRadiusMm: c.arcRadiusMm,
          heelRadiusMm: c.heelRadiusMm,
          arcLengthMm: c.arcLengthMm,
          heelArcLengthMm: c.heelArcLengthMm,
        });
        events.push({
          vertexIndex: cleanEnd,
          segmentIndex: cleanStart,
          fittingType: 'ELBOW_ARC',
          angleDeg: c.angleDeg,
          arcRadiusMm: c.arcRadiusMm,
          heelRadiusMm: c.heelRadiusMm,
          arcLengthMm: c.arcLengthMm,
          heelArcLengthMm: c.heelArcLengthMm,
          detectedFromCad: true,
        });
      }
    }

    const fwdBaseIdx = bwdOffset + (fwdRes.points.length === 0 && bwdRes.points.length === 0 ? 1 : 0);
    for (const c of fwdRes.curves) {
      const cleanStart = rawToCleanIdx[fwdBaseIdx + c.segmentOffset];
      const cleanEnd = rawToCleanIdx[fwdBaseIdx + c.segmentOffset + 1];
      if (cleanStart !== undefined && cleanEnd !== undefined && cleanEnd === cleanStart + 1) {
        segmentCurves.push({
          segmentIndex: cleanStart,
          kind: 'ELBOW_ARC',
          apex: c.apex,
          angleDeg: c.angleDeg,
          arcRadiusMm: c.arcRadiusMm,
          heelRadiusMm: c.heelRadiusMm,
          arcLengthMm: c.arcLengthMm,
          heelArcLengthMm: c.heelArcLengthMm,
        });
        events.push({
          vertexIndex: cleanEnd,
          segmentIndex: cleanStart,
          fittingType: 'ELBOW_ARC',
          angleDeg: c.angleDeg,
          arcRadiusMm: c.arcRadiusMm,
          heelRadiusMm: c.heelRadiusMm,
          arcLengthMm: c.arcLengthMm,
          heelArcLengthMm: c.heelArcLengthMm,
          detectedFromCad: true,
        });
      }
    }

    for (const r of bwdRes.reducers) {
      const cleanIdx = rawToCleanIdx[rawBwdCount - 1 - r.pointOffset];
      if (cleanIdx !== undefined && cleanIdx >= 0 && cleanIdx < points.length) {
        const endWidthMm =
          mmPerHeight && mmPerHeight > 0
            ? Math.max(50, Math.round((r.endWidthIso * mmPerHeight) / 25) * 25)
            : undefined;
        events.push({
          vertexIndex: cleanIdx,
          segmentIndex: Math.max(0, cleanIdx - 1),
          fittingType: 'REDUCER',
          endWidthMm,
          detectedFromCad: true,
        });
      }
    }
    for (const r of fwdRes.reducers) {
      const cleanIdx = rawToCleanIdx[fwdBaseIdx + r.pointOffset];
      if (cleanIdx !== undefined && cleanIdx >= 0 && cleanIdx < points.length) {
        const endWidthMm =
          mmPerHeight && mmPerHeight > 0
            ? Math.max(50, Math.round((r.endWidthIso * mmPerHeight) / 25) * 25)
            : undefined;
        events.push({
          vertexIndex: cleanIdx,
          segmentIndex: Math.max(0, cleanIdx - 1),
          fittingType: 'REDUCER',
          endWidthMm,
          detectedFromCad: true,
        });
      }
    }

    const reducersCount = events.filter((ev) => ev.fittingType === 'REDUCER').length;

    // If a straight single-leg run (no arcs/turns/reducers yet) crosses horizontal/transverse stop lines, clip cleanly to bracketed boundaries
    if (stopAtCrossLines && points.length === 2 && segmentCurves.length === 0 && reducersCount === 0) {
      const boundTrim = analyzeCorridorTransverseBoundaries({
        allSegments,
        centerline: [points[0], points[1]],
        wall1: [aStart0, aEnd0],
        wall2: [bStart0, bEnd0],
        seedNorm,
        widthIso: W0,
        aspectRatio: aspect,
        layerIndex: targetLayer,
        hiddenLayerIndices: hidden,
        spatialIndex: options.spatialIndex,
      });
      if (boundTrim.stopClipped) {
        points[0] = boundTrim.trimmedCenterline[0];
        points[1] = boundTrim.trimmedCenterline[1];
        if (boundTrim.endBoundary?.kind === 'END_CAP') {
          events.push({
            vertexIndex: 1,
            fittingType: 'END_CAP',
            detectedFromCad: true,
          });
        } else if (boundTrim.endBoundary?.kind === 'OFFSET_STEP') {
          events.push({
            vertexIndex: 1,
            fittingType: 'OFFSET',
            detectedFromCad: true,
          });
        }
      }
    }

    if (points.length >= 2) {
      const curveBySeg = new Map<number, DuctSegmentCurve>();
      for (const sc of segmentCurves) curveBySeg.set(sc.segmentIndex, sc);
      let normLengthIso = 0;
      for (let i = 0; i < points.length - 1; i++) {
        const sc = curveBySeg.get(i);
        if (sc?.kind === 'ELBOW_ARC' && sc.apex) {
          normLengthIso += solveCircularArcFromThreePoints(
            points[i],
            sc.apex,
            points[i + 1],
            aspect
          ).arcLengthIso;
        } else {
          normLengthIso += isotropicDistance(points[i], points[i + 1], aspect);
        }
      }
      if (normLengthIso > 1e-5) {
        return {
          points,
          segmentCount: visited.size,
          bridgedGaps,
          layerIndex: targetLayer,
          normLengthIso,
          isDoubleWallHint,
          widthNormIso: W0,
          detectedShape: 'RECTANGULAR',
          shapeSource: 'DOUBLE_WALL',
          ...(reducersCount > 0 ? { reducersCount } : {}),
          ...(segmentCurves.length > 0 ? { segmentCurves } : {}),
          ...(events.length > 0 ? { events } : {}),
        };
      }
    }
  }

  // =========================================================================================
  // PATH 2: SINGLE-LINE / FALLBACK WALKER (anti-jump + CAD ARC elbow following)
  // =========================================================================================
  const visited = new Set<number>([seedIndex]);
  let bridgedGaps = 0;

  const walkSingleSide = (
    initTip: NormalizedPoint,
    initDir: { x: number; y: number }
  ): {
    pts: NormalizedPoint[];
    curves: Array<{ segmentOffset: number; apex: NormalizedPoint; angleDeg: number; arcRadiusMm?: number; arcLengthMm?: number }>;
  } => {
    const outPts: NormalizedPoint[] = [];
    const outCurves: Array<{
      segmentOffset: number;
      apex: NormalizedPoint;
      angleDeg: number;
      arcRadiusMm?: number;
      arcLengthMm?: number;
    }> = [];
    let tip = initTip;
    let dir = initDir;
    let bendSignHint = 0;

    while (visited.size < maxSteps) {
      // Check if a CAD ARC attaches right at tip moving in `dir`
      const arcHit = findMatchingCadArc(tip, dir, Math.max(0.0018, maxGapIso * 0.45));
      if (arcHit) {
        usedArcIndices.add(arcHit.arc.index);
        markArcChordsVisited(arcHit.arc, visited);
        if (
          outPts.length === 0 ||
          isotropicDistance(outPts[outPts.length - 1], arcHit.entryPt, aspect) > 1e-4
        ) {
          outPts.push({ ...arcHit.entryPt });
        }
        const entryIdx = outPts.length - 1;
        outPts.push({ ...arcHit.exitPt });
        const rClMm =
          mmPerHeight && mmPerHeight > 0
            ? Math.round(arcHit.arc.rIso * mmPerHeight)
            : undefined;
        const arcLenMm = rClMm
          ? Math.max(1, Math.round(rClMm * ((arcHit.arc.sweepDeg * Math.PI) / 180)))
          : undefined;
        outCurves.push({
          segmentOffset: entryIdx,
          apex: { ...arcHit.arc.midPt },
          angleDeg: arcHit.arc.sweepDeg,
          arcRadiusMm: rClMm,
          arcLengthMm: arcLenMm,
        });
        tip = arcHit.exitPt;
        dir = arcHit.exitDir;
        bendSignHint = 0;
        continue;
      }

      const next = findNextSegment(tip, dir, visited, null, bendSignHint);
      if (!next) break;
      visited.add(next.segIdx);
      const cand = layerSegs[next.segIdx];
      const nearPt = next.nearEnd === 0 ? cand.p1 : cand.p2;
      if (next.gap > CONNECTED_GAP) {
        bridgedGaps++;
        outPts.push({ ...nearPt });
      }
      outPts.push({ ...next.farPt });
      if (next.dot < 0.995 && next.dot >= 0.6) {
        bendSignHint = Math.sign(next.cross) || bendSignHint;
      } else if (next.dot >= 0.995) {
        bendSignHint = 0;
      }
      dir = dirVec(nearPt, next.farPt);
      tip = next.farPt;
    }

    return { pts: outPts, curves: outCurves };
  };

  const fwdSide = walkSingleSide(bestSeg.p2, dirVec(bestSeg.p1, bestSeg.p2));
  const bwdSide = walkSingleSide(bestSeg.p1, dirVec(bestSeg.p2, bestSeg.p1));

  const bwdRev = [...bwdSide.pts].reverse();
  const rawPoints: NormalizedPoint[] = [
    ...bwdRev,
    { ...bestSeg.p1 },
    { ...bestSeg.p2 },
    ...fwdSide.pts,
  ];

  // Deduplicate near-identical consecutive points and map curve indices cleanly
  const points: NormalizedPoint[] = [];
  const rawToClean: number[] = [];
  for (let i = 0; i < rawPoints.length; i++) {
    const p = rawPoints[i];
    const prev = points[points.length - 1];
    if (!prev || isotropicDistance(prev, p, aspect) > 1e-5) {
      points.push(p);
    }
    rawToClean[i] = points.length - 1;
  }
  if (points.length < 2) return null;

  const segmentCurves: DuctSegmentCurve[] = [];
  const events: DuctVertexEvent[] = [];

  const bwdRawLast = bwdRev.length;
  for (const c of bwdSide.curves) {
    // In bwdSide.pts, segment goes from c.segmentOffset to c.segmentOffset + 1; reversed into bwdRev:
    const rawFromBwd = c.segmentOffset + 1;
    const rawToBwd = c.segmentOffset;
    const idxStart = rawToClean[bwdRawLast - 1 - rawFromBwd];
    const idxEnd = rawToClean[bwdRawLast - 1 - rawToBwd];
    if (idxStart !== undefined && idxEnd !== undefined && idxEnd === idxStart + 1) {
      segmentCurves.push({
        segmentIndex: idxStart,
        kind: 'ELBOW_ARC',
        apex: c.apex,
        angleDeg: c.angleDeg,
        arcRadiusMm: c.arcRadiusMm,
        arcLengthMm: c.arcLengthMm,
      });
      events.push({
        vertexIndex: idxEnd,
        segmentIndex: idxStart,
        fittingType: 'ELBOW_ARC',
        angleDeg: c.angleDeg,
        arcRadiusMm: c.arcRadiusMm,
        arcLengthMm: c.arcLengthMm,
        detectedFromCad: true,
      });
    }
  }

  const fwdRawStart = bwdRev.length + 2; // index of fwdSide.pts[0] in rawPoints
  for (const c of fwdSide.curves) {
    const idxStart = rawToClean[fwdRawStart + c.segmentOffset];
    const idxEnd = rawToClean[fwdRawStart + c.segmentOffset + 1];
    if (idxStart !== undefined && idxEnd !== undefined && idxEnd === idxStart + 1) {
      segmentCurves.push({
        segmentIndex: idxStart,
        kind: 'ELBOW_ARC',
        apex: c.apex,
        angleDeg: c.angleDeg,
        arcRadiusMm: c.arcRadiusMm,
        arcLengthMm: c.arcLengthMm,
      });
      events.push({
        vertexIndex: idxEnd,
        segmentIndex: idxStart,
        fittingType: 'ELBOW_ARC',
        angleDeg: c.angleDeg,
        arcRadiusMm: c.arcRadiusMm,
        arcLengthMm: c.arcLengthMm,
        detectedFromCad: true,
      });
    }
  }

  const curveBySeg = new Map<number, DuctSegmentCurve>();
  for (const sc of segmentCurves) curveBySeg.set(sc.segmentIndex, sc);

  let normLengthIso = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const sc = curveBySeg.get(i);
    if (sc?.kind === 'ELBOW_ARC' && sc.apex) {
      normLengthIso += solveCircularArcFromThreePoints(
        points[i],
        sc.apex,
        points[i + 1],
        aspect
      ).arcLengthIso;
    } else {
      normLengthIso += isotropicDistance(points[i], points[i + 1], aspect);
    }
  }

  // Classify oscillating flex waveform vs round single-line duct
  let alternatingTurns = 0;
  let shortFlexChords = 0;
  if (points.length >= 5) {
    let prevSign = 0;
    for (let i = 1; i < points.length - 1; i++) {
      const d1x = (points[i].x - points[i - 1].x) * aspect;
      const d1y = points[i].y - points[i - 1].y;
      const d2x = (points[i + 1].x - points[i].x) * aspect;
      const d2y = points[i + 1].y - points[i].y;
      const l1 = Math.hypot(d1x, d1y);
      const l2 = Math.hypot(d2x, d2y);
      if (l1 > 1e-5 && l2 > 1e-5 && l1 <= 0.025 && l2 <= 0.025) {
        shortFlexChords++;
        const cross = (d1x * d2y - d1y * d2x) / (l1 * l2);
        const sign = Math.abs(cross) > 0.14 ? Math.sign(cross) : 0;
        if (sign !== 0) {
          if (prevSign !== 0 && sign !== prevSign) alternatingTurns++;
          prevSign = sign;
        }
      }
    }
  }
  const isFlexWave = alternatingTurns >= 3 && shortFlexChords >= 4;

  return {
    points,
    segmentCount: visited.size,
    bridgedGaps,
    layerIndex: targetLayer,
    normLengthIso,
    isDoubleWallHint,
    detectedShape: isFlexWave ? 'FLEX' : 'ROUND',
    shapeSource: isFlexWave ? 'FLEX_WAVE' : 'SINGLE_LINE',
    ...(segmentCurves.length > 0 ? { segmentCurves } : {}),
    ...(events.length > 0 ? { events } : {}),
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
    )?.seg ??
    null;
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
  layerRoles?: ProjectLayerRolesMap;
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
    layerRoles,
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

    if (!includeAllLayers && lIdx !== -1 && !isDuctOrFlexLayer(lIdx, layers, layerRoles)) {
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
